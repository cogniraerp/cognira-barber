import { Inject, Injectable } from '@nestjs/common';
import { CryptoService } from '../../common/crypto/crypto.service';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import type { MessagingProvider } from '../../generated/prisma/enums';
import { ConsoleSender, ResendSender, WaMeSender } from './providers/simple';
import { EvolutionClient, EvolutionSender, type EvolutionCredentials } from './providers/evolution';
import { SmtpSender } from './providers/smtp';
import { TwilioSender } from './providers/twilio';
import {
  HTTP_FETCH,
  ProviderError,
  type CloudApiCredentials,
  type Fetch,
  type Sender,
  type TwilioCredentials,
} from './providers/types';
import { WhatsAppCloudSender } from './providers/whatsapp-cloud';

export interface WhatsAppConfigRow {
  provider: MessagingProvider;
  credentialsEnc: Uint8Array | null;
  keyVersion: number;
}

/** Elige y construye el "sender" según la configuración de la barbería (o de la plataforma). */
@Injectable()
export class SenderRegistry {
  private smtp?: SmtpSender;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(HTTP_FETCH) private readonly fetchFn: Fetch,
    private readonly crypto: CryptoService,
  ) {}

  whatsapp(
    config: WhatsAppConfigRow | null,
  ): Sender & { verify?: () => Promise<{ displayPhone: string; name: string | null }> } {
    const provider = config?.provider ?? 'platform';
    switch (provider) {
      case 'wa_me':
        return new WaMeSender();
      case 'cloud_api':
        return new WhatsAppCloudSender(
          this.creds<CloudApiCredentials>(config),
          this.fetchFn,
          this.env.WHATSAPP_GRAPH_VERSION,
        );
      case 'twilio':
        return new TwilioSender(
          this.creds<TwilioCredentials>(config),
          this.fetchFn,
          `${this.env.PUBLIC_API_URL.replace(/\/$/, '')}/v1/webhooks/twilio`,
        );
      case 'evolution':
        return new EvolutionSender(
          this.evolution(),
          this.creds<EvolutionCredentials>(config).instanceName,
          {
            replyHint: this.env.EVOLUTION_REPLY_HINT,
          },
        );
      case 'platform':
        // Con Evolution, el número de Cognira NO envía por las barberías: todas desde un solo número no
        // oficial es lo que más rápido termina en bloqueo. Sin número propio, el envío es manual.
        return this.platformAvailableForShops() ? this.platform() : new WaMeSender();
    }
  }

  /** Número de la plataforma (planes sin API propia). Sin credenciales: consola en desarrollo, error en producción. */
  platform(): Sender {
    if (this.env.WHATSAPP_PLATFORM_PROVIDER === 'evolution')
      return new EvolutionSender(this.evolution(), this.env.EVOLUTION_PLATFORM_INSTANCE, {
        gapMs: [this.env.EVOLUTION_MIN_GAP_SEC * 1000, this.env.EVOLUTION_MAX_GAP_SEC * 1000],
      });
    if (this.env.WHATSAPP_PLATFORM_PHONE_NUMBER_ID && this.env.WHATSAPP_PLATFORM_ACCESS_TOKEN) {
      return new WhatsAppCloudSender(
        {
          phoneNumberId: this.env.WHATSAPP_PLATFORM_PHONE_NUMBER_ID,
          wabaId: this.env.WHATSAPP_PLATFORM_WABA_ID,
          accessToken: this.env.WHATSAPP_PLATFORM_ACCESS_TOKEN,
        },
        this.fetchFn,
        this.env.WHATSAPP_GRAPH_VERSION,
      );
    }
    if (this.env.NODE_ENV === 'production')
      throw new ProviderError('WhatsApp de la plataforma no configurado', false);
    return new ConsoleSender('whatsapp:platform');
  }

  email(): Sender {
    const e = this.env;
    if (e.SMTP_HOST) {
      // Un solo transporte por proceso (reutiliza la conexión).
      this.smtp ??= new SmtpSender({
        host: e.SMTP_HOST,
        port: e.SMTP_PORT,
        secure: e.SMTP_PORT === 465,
        user: e.SMTP_USER,
        pass: e.SMTP_PASS,
        from: e.EMAIL_FROM,
      });
      return this.smtp;
    }
    if (this.env.RESEND_API_KEY)
      return new ResendSender(this.env.RESEND_API_KEY, this.env.EMAIL_FROM, this.fetchFn);
    if (this.env.NODE_ENV === 'production')
      throw new ProviderError('Email no configurado (SMTP_HOST o RESEND_API_KEY)', false);
    return new ConsoleSender('email');
  }

  /** Los avisos al equipo salen desde el número de Cognira cuando es WhatsApp por QR (Evolution). */
  teamViaPlatform(): boolean {
    return this.env.WHATSAPP_PLATFORM_PROVIDER === 'evolution' && !!this.env.EVOLUTION_URL;
  }

  /** ¿Las barberías pueden usar el número de Cognira para escribir a sus clientes? (no con Evolution) */
  platformAvailableForShops(): boolean {
    return this.env.WHATSAPP_PLATFORM_PROVIDER !== 'evolution';
  }

  /** Cliente de Evolution API (WhatsApp por QR). */
  evolution(): EvolutionClient {
    return new EvolutionClient(this.env.EVOLUTION_URL, this.env.EVOLUTION_API_KEY, this.fetchFn);
  }

  creds<T>(config: WhatsAppConfigRow | null): T {
    if (!config?.credentialsEnc)
      throw new ProviderError('Faltan las credenciales del proveedor de WhatsApp', false);
    return this.crypto.decryptJson<T>(config.credentialsEnc, config.keyVersion);
  }
}
