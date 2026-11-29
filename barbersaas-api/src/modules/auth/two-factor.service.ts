import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { AuditService } from '../../common/audit/audit.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AppError, ErrorCode } from '../../common/errors/app-error';
import { RequestContext } from '../../common/request-context/request-context';
import { PrismaService, type Tx } from '../../infra/prisma/prisma.service';
import { verifyPassword } from './password';
import {
  hashRecovery,
  looksLikeRecovery,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  verifyTotp,
} from './totp';

/** Fallos seguidos antes de bloquear y duración del bloqueo. */
export const MFA_MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

const mfaError = (code: ErrorCode, message: string) =>
  new AppError(code, HttpStatus.UNAUTHORIZED, message);

type Row = {
  id: string;
  email: string;
  totpSecretEnc: Uint8Array | null;
  totpKeyVersion: number | null;
  totpEnabledAt: Date | null;
  totpRecoveryHashes: string[];
  totpLastStep: bigint | null;
  totpFailedCount: number;
  totpLockedUntil: Date | null;
};
const rowSelect = {
  id: true,
  email: true,
  totpSecretEnc: true,
  totpKeyVersion: true,
  totpEnabledAt: true,
  totpRecoveryHashes: true,
  totpLastStep: true,
  totpFailedCount: true,
  totpLockedUntil: true,
} as const;

/**
 * Verificación en dos pasos (TOTP + códigos de respaldo). Corre en contexto 'system' como el resto
 * de la auth local. Los fallos se cuentan por cuenta (además del límite por IP del login).
 */
@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private load(tx: Tx, userId: string): Promise<Row> {
    return tx.user.findUniqueOrThrow({ where: { id: userId }, select: rowSelect });
  }

  private secret(r: Row): string {
    if (!r.totpSecretEnc || r.totpKeyVersion === null)
      throw AppError.conflict('Primero genera el código QR');
    return this.crypto.decryptJson<{ s: string }>(r.totpSecretEnc, r.totpKeyVersion).s;
  }

  async status(userId: string) {
    const r = await this.prisma.run({ kind: 'system' }, (tx) => this.load(tx, userId));
    return {
      enabled: !!r.totpEnabledAt,
      enabledAt: r.totpEnabledAt,
      recoveryCodesLeft: r.totpEnabledAt ? r.totpRecoveryHashes.length : 0,
    };
  }

  /** Genera (o regenera) el secreto pendiente. No activa nada hasta confirmar un código. */
  async setup(userId: string) {
    return this.prisma.run({ kind: 'system' }, async (tx) => {
      const r = await this.load(tx, userId);
      if (r.totpEnabledAt) throw AppError.conflict('La verificación en dos pasos ya está activa');
      const secret = newTotpSecret();
      const enc = this.crypto.encryptJson({ s: secret });
      await tx.user.update({
        where: { id: userId },
        data: {
          totpSecretEnc: Buffer.from(enc.data),
          totpKeyVersion: enc.keyVersion,
          totpLastStep: null,
        },
      });
      return { secret, otpauthUri: otpauthUri(secret, r.email, this.env.LEGAL_TRADE_NAME) };
    });
  }

  /** Confirma el primer código: activa la 2FA y entrega los códigos de respaldo (una sola vez). */
  async enable(userId: string, code: string) {
    return this.prisma.run({ kind: 'system' }, async (tx) => {
      const r = await this.load(tx, userId);
      if (r.totpEnabledAt) throw AppError.conflict('La verificación en dos pasos ya está activa');
      const step = verifyTotp(this.secret(r), code, Date.now(), null);
      if (step === null)
        throw mfaError(
          ErrorCode.MFA_INVALID,
          'El código no coincide. Revisa la hora del teléfono e inténtalo otra vez',
        );
      const codes = newRecoveryCodes();
      await tx.user.update({
        where: { id: userId },
        data: {
          totpEnabledAt: new Date(),
          totpLastStep: BigInt(step),
          totpRecoveryHashes: codes.map(hashRecovery),
          totpFailedCount: 0,
          totpLockedUntil: null,
        },
      });
      RequestContext.patch({ userId });
      await this.audit.record(tx, { action: 'auth.2fa.enabled', entity: 'user', entityId: userId });
      return { recoveryCodes: codes };
    });
  }

  /** Apagar pide la contraseña y un código (o uno de respaldo). */
  async disable(userId: string, password: string, code: string) {
    const ok = await this.prisma.run({ kind: 'system' }, async (tx) => {
      const u = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { passwordHash: true },
      });
      return !!u.passwordHash && (await verifyPassword(u.passwordHash, password));
    });
    if (!ok) throw AppError.unauthenticated('Contraseña incorrecta');
    await this.check(userId, code);
    await this.prisma.run({ kind: 'system' }, async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          totpSecretEnc: null,
          totpKeyVersion: null,
          totpEnabledAt: null,
          totpRecoveryHashes: [],
          totpLastStep: null,
          totpFailedCount: 0,
          totpLockedUntil: null,
        },
      });
      RequestContext.patch({ userId });
      await this.audit.record(tx, {
        action: 'auth.2fa.disabled',
        entity: 'user',
        entityId: userId,
      });
    });
  }

  /** Códigos de respaldo nuevos (anula los anteriores). Pide un código vigente. */
  async regenerateRecovery(userId: string, code: string) {
    await this.check(userId, code);
    const codes = newRecoveryCodes();
    await this.prisma.run({ kind: 'system' }, async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { totpRecoveryHashes: codes.map(hashRecovery) },
      });
      RequestContext.patch({ userId });
      await this.audit.record(tx, {
        action: 'auth.2fa.recovery_regenerated',
        entity: 'user',
        entityId: userId,
      });
    });
    return { recoveryCodes: codes };
  }

  /**
   * Comprueba el código de una cuenta con 2FA activa (TOTP o de respaldo, que se gasta).
   * Los fallos se guardan aunque la petición falle; con MFA_MAX_FAILS seguidos, 15 min de bloqueo.
   */
  async check(userId: string, code: string | undefined): Promise<void> {
    if (!code)
      throw mfaError(ErrorCode.MFA_REQUIRED, 'Ingresa el código de tu app de autenticación');
    const result = await this.prisma.run({ kind: 'system' }, async (tx) => {
      // Bloquea la fila: dos intentos simultáneos no pueden usar el mismo código ni saltar el contador.
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const r = await this.load(tx, userId);
      if (!r.totpEnabledAt) return 'ok' as const;
      const now = new Date();
      if (r.totpLockedUntil && r.totpLockedUntil > now) return 'locked' as const;

      let accepted: { step?: number; recovery?: string[] } | null = null;
      if (looksLikeRecovery(code)) {
        const h = hashRecovery(code);
        if (r.totpRecoveryHashes.includes(h))
          accepted = { recovery: r.totpRecoveryHashes.filter((x) => x !== h) };
      } else {
        const last = r.totpLastStep === null ? null : Number(r.totpLastStep);
        const step = verifyTotp(this.secret(r), code, now.getTime(), last);
        if (step !== null) accepted = { step };
      }

      if (!accepted) {
        const fails = r.totpFailedCount + 1;
        const lock = fails >= MFA_MAX_FAILS;
        await tx.user.update({
          where: { id: userId },
          data: {
            totpFailedCount: lock ? 0 : fails,
            totpLockedUntil: lock ? new Date(now.getTime() + LOCK_MS) : null,
          },
        });
        RequestContext.patch({ userId });
        await this.audit.record(tx, {
          action: lock ? 'auth.2fa.locked' : 'auth.2fa.failed',
          entity: 'user',
          entityId: userId,
        });
        return lock ? ('locked' as const) : ('invalid' as const);
      }
      await tx.user.update({
        where: { id: userId },
        data: {
          totpFailedCount: 0,
          totpLockedUntil: null,
          ...(accepted.step !== undefined ? { totpLastStep: BigInt(accepted.step) } : {}),
          ...(accepted.recovery ? { totpRecoveryHashes: accepted.recovery } : {}),
        },
      });
      if (accepted.recovery) {
        RequestContext.patch({ userId });
        await this.audit.record(tx, {
          action: 'auth.2fa.recovery_used',
          entity: 'user',
          entityId: userId,
        });
      }
      return 'ok' as const;
    });
    if (result === 'locked')
      throw mfaError(
        ErrorCode.MFA_INVALID,
        'Demasiados códigos incorrectos. Espera 15 minutos e inténtalo otra vez',
      );
    if (result === 'invalid') throw mfaError(ErrorCode.MFA_INVALID, 'Código incorrecto o ya usado');
  }
}
