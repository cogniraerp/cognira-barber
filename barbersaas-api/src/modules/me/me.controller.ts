import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentUser } from '../../common/auth/decorators';
import type { AuthUser } from '../../common/auth/auth.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { normalizePhone } from '../appointments/phone';
import { badRequest } from '../shop/shop-helpers';
import { AccountRecoveryService } from '../auth/account-recovery.service';
import {
  RecoveryCodesDto,
  TwoFactorCodeDto,
  TwoFactorDisableDto,
  TwoFactorSetupDto,
  TwoFactorStatusDto,
} from '../auth/dto/auth.dto';
import { TwoFactorService } from '../auth/two-factor.service';
import {
  CreateMyBarbershopDto,
  CreatedBarbershopDto,
  MeDto,
  MyBarbershopsDto,
  PushStatusDto,
  PushStatusQueryDto,
  PushSubscribeDto,
  PushUnsubscribeDto,
  UpdateMeDto,
} from './me.dto';
import { PushService } from '../notifications/push.service';
import { SignupService } from './signup.service';

const meSelect = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  avatarUrl: true,
  locale: true,
  platformRole: true,
  emailVerifiedAt: true,
} as const;

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signup: SignupService,
    private readonly recovery: AccountRecoveryService,
    private readonly twoFactor: TwoFactorService,
    private readonly push: PushService,
  ) {}

  // ── Notificaciones push en mis teléfonos ──
  @Get('push')
  @ZodResponse({ type: PushStatusDto })
  pushStatus(@CurrentUser() user: AuthUser, @Query() q: PushStatusQueryDto) {
    return this.push.status(user.userId, q.endpoint);
  }

  @Post('push/subscriptions')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  @ApiNoContentResponse()
  async pushSubscribe(
    @CurrentUser() user: AuthUser,
    @Body() dto: PushSubscribeDto,
    @Headers('user-agent') ua?: string,
  ): Promise<void> {
    if (!this.push.publicKey) throw AppError.conflict('Las notificaciones no están disponibles');
    await this.push.subscribe(user.userId, { endpoint: dto.endpoint, ...dto.keys }, ua);
  }

  @Post('push/unsubscribe')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async pushUnsubscribe(
    @CurrentUser() user: AuthUser,
    @Body() dto: PushUnsubscribeDto,
  ): Promise<void> {
    await this.push.unsubscribe(user.userId, dto.endpoint);
  }

  /** Manda una notificación de prueba a todos mis teléfonos. */
  @Post('push/test')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @ApiNoContentResponse()
  async pushTest(@CurrentUser() user: AuthUser): Promise<void> {
    try {
      await this.push.test(user.userId);
    } catch (e) {
      throw AppError.conflict((e as Error).message);
    }
  }

  // ── Verificación en dos pasos (TOTP) de la propia cuenta ──
  @Get('2fa')
  @ZodResponse({ type: TwoFactorStatusDto })
  twoFactorStatus(@CurrentUser() user: AuthUser) {
    return this.twoFactor.status(user.userId);
  }

  /** Genera la clave y el enlace del QR (aún no activa nada). */
  @Post('2fa/setup')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @ZodResponse({ type: TwoFactorSetupDto, status: 200 })
  twoFactorSetup(@CurrentUser() user: AuthUser) {
    return this.twoFactor.setup(user.userId);
  }

  /** Confirma el primer código y devuelve los códigos de respaldo (se muestran una sola vez). */
  @Post('2fa/enable')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodResponse({ type: RecoveryCodesDto, status: 200 })
  twoFactorEnable(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorCodeDto) {
    return this.twoFactor.enable(user.userId, dto.code);
  }

  @Post('2fa/disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiNoContentResponse()
  async twoFactorDisable(
    @CurrentUser() user: AuthUser,
    @Body() dto: TwoFactorDisableDto,
  ): Promise<void> {
    await this.twoFactor.disable(user.userId, dto.password, dto.code);
  }

  @Post('2fa/recovery-codes')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodResponse({ type: RecoveryCodesDto, status: 200 })
  twoFactorRecovery(@CurrentUser() user: AuthUser, @Body() dto: TwoFactorCodeDto) {
    return this.twoFactor.regenerateRecovery(user.userId, dto.code);
  }

  /** Reenvía el link para confirmar el correo (409 si ya está verificado; 429 si fue hace < 1 min). */
  @Post('email/resend-verification')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ApiNoContentResponse()
  async resendVerification(@CurrentUser() user: AuthUser): Promise<void> {
    await this.recovery.sendVerification(user.userId, true);
  }

  /** Alta self-service: crea la barbería con el plan por defecto en prueba y te deja como owner. */
  @Post('barbershops')
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ZodResponse({ type: CreatedBarbershopDto, status: 201 })
  createBarbershop(@CurrentUser() user: AuthUser, @Body() dto: CreateMyBarbershopDto) {
    return this.signup.create(user.userId, dto);
  }

  @Get()
  @ZodResponse({ type: MeDto })
  get(@CurrentUser() user: AuthUser) {
    return this.prisma.run({ kind: 'user', userId: user.userId }, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: user.userId }, select: meSelect }),
    );
  }

  @Patch()
  @ZodResponse({ type: MeDto })
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto) {
    // El teléfono se guarda en formato internacional: así le llegan los avisos por WhatsApp.
    let phone = dto.phone;
    if (phone) {
      phone = normalizePhone(phone);
      if (!phone) throw badRequest('phone', 'Número de celular inválido (ej. 987 654 321)');
    }
    const data = dto.phone === undefined ? dto : { ...dto, phone: phone || null };
    return this.prisma.run({ kind: 'user', userId: user.userId }, (tx) =>
      tx.user.update({ where: { id: user.userId }, data, select: meSelect }),
    );
  }

  /** Barberías en las que el usuario es miembro activo (selector de barbería del panel). */
  @Get('barbershops')
  @ZodResponse({ type: MyBarbershopsDto })
  async barbershops(@CurrentUser() user: AuthUser) {
    const rows = await this.prisma.run({ kind: 'user', userId: user.userId }, (tx) =>
      tx.membership.findMany({
        where: {
          userId: user.userId,
          status: 'active',
          deletedAt: null,
          barbershop: { deletedAt: null },
        },
        select: {
          role: true,
          barbershop: {
            select: { id: true, slug: true, name: true, status: true, branding: true },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return rows.map(({ role, barbershop: b }) => ({
      id: b.id,
      slug: b.slug,
      name: b.name,
      status: b.status,
      role,
      logoUrl: readLogo(b.branding),
    }));
  }
}

function readLogo(branding: unknown): string | null {
  if (branding && typeof branding === 'object' && 'logoUrl' in branding) {
    const v = branding.logoUrl;
    return typeof v === 'string' ? v : null;
  }
  return null;
}
