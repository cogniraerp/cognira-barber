import { Inject, Injectable } from '@nestjs/common';
import webpush from 'web-push';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PushSender, type PushTarget, type WebPushSend } from './providers/push';

/** La función que envía (web-push); en pruebas se reemplaza. */
export const WEB_PUSH_SEND = Symbol('WEB_PUSH_SEND');
export const webPushSendDefault = webpush.sendNotification as unknown as WebPushSend;

/** Teléfonos suscritos a notificaciones push. Todo en contexto 'system', filtrado por usuario. */
@Injectable()
export class PushService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(WEB_PUSH_SEND) private readonly sendFn: WebPushSend,
  ) {}

  /** null si el servidor no tiene claves VAPID (la opción no se muestra). */
  get publicKey(): string | null {
    return this.env.VAPID_PUBLIC_KEY && this.env.VAPID_PRIVATE_KEY
      ? this.env.VAPID_PUBLIC_KEY
      : null;
  }

  async status(userId: string, endpoint?: string) {
    const rows = await this.prisma.run({ kind: 'system' }, (tx) =>
      tx.pushSubscription.findMany({
        where: { userId, revokedAt: null },
        select: { endpoint: true },
      }),
    );
    return {
      publicKey: this.publicKey,
      devices: rows.length,
      thisDevice: endpoint ? rows.some((r) => r.endpoint === endpoint) : false,
    };
  }

  /** Alta (o re-alta) de este teléfono. Un endpoint es de un solo usuario: si cambia de cuenta, pasa a la nueva. */
  async subscribe(
    userId: string,
    sub: { endpoint: string; p256dh: string; auth: string },
    userAgent?: string,
  ) {
    await this.prisma.run({ kind: 'system' }, (tx) =>
      tx.pushSubscription.upsert({
        where: { endpoint: sub.endpoint },
        create: { userId, ...sub, userAgent: userAgent?.slice(0, 300) ?? null },
        update: {
          userId,
          p256dh: sub.p256dh,
          auth: sub.auth,
          userAgent: userAgent?.slice(0, 300) ?? null,
          revokedAt: null,
        },
      }),
    );
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.run({ kind: 'system' }, (tx) =>
      tx.pushSubscription.updateMany({
        where: { userId, endpoint, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    );
  }

  /** ¿Quiénes de estos usuarios tienen al menos un teléfono activo? */
  async usersWithDevices(userIds: string[]): Promise<Set<string>> {
    if (!userIds.length || !this.publicKey) return new Set();
    // La tabla solo se lee en contexto 'system' (la reserva pública corre en otro contexto).
    const rows = await this.prisma.run({ kind: 'system' }, (tx) =>
      tx.pushSubscription.findMany({
        where: { userId: { in: userIds }, revokedAt: null },
        select: { userId: true },
        distinct: ['userId'],
      }),
    );
    return new Set(rows.map((r) => r.userId));
  }

  /** Sender para un usuario: a todos sus teléfonos; da de baja los que ya no existen. */
  async senderFor(userId: string): Promise<PushSender> {
    const targets: PushTarget[] = await this.prisma.run({ kind: 'system' }, (tx) =>
      tx.pushSubscription.findMany({
        where: { userId, revokedAt: null },
        select: { id: true, endpoint: true, p256dh: true, auth: true },
      }),
    );
    return new PushSender(
      {
        publicKey: this.env.VAPID_PUBLIC_KEY,
        privateKey: this.env.VAPID_PRIVATE_KEY,
        subject: this.env.VAPID_SUBJECT,
      },
      targets,
      async ({ ok, gone }) => {
        const now = new Date();
        await this.prisma.run({ kind: 'system' }, async (tx) => {
          if (ok.length)
            await tx.pushSubscription.updateMany({
              where: { id: { in: ok } },
              data: { lastSuccessAt: now },
            });
          if (gone.length)
            await tx.pushSubscription.updateMany({
              where: { id: { in: gone } },
              data: { revokedAt: now },
            });
        });
      },
      this.sendFn,
    );
  }

  /** "Probar": manda una notificación a todos los teléfonos de la persona. */
  async test(userId: string): Promise<{ sent: boolean }> {
    const sender = await this.senderFor(userId);
    await sender.send({
      to: userId,
      subject: '🔔 Notificaciones activadas',
      body: 'Así te avisaremos de citas nuevas, cambios y cancelaciones.',
      url: '/',
    });
    return { sent: true };
  }
}
