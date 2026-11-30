import webpush from 'web-push';
import { ProviderError, type OutgoingMessage, type SendResult, type Sender } from './types';

export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}
/** La librería, inyectable en pruebas. */
export type WebPushSend = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  opts: webpush.RequestOptions,
) => Promise<{ statusCode: number }>;

/**
 * Envía una notificación a todos los teléfonos de la persona. Los que ya no existen (404/410)
 * se dan de baja. Es "sent" si llegó al menos a uno.
 */
export class PushSender implements Sender {
  readonly name = 'push';

  constructor(
    private readonly vapid: VapidConfig,
    private readonly targets: PushTarget[],
    private readonly onResult: (r: { ok: string[]; gone: string[] }) => Promise<void>,
    private readonly send_: WebPushSend = webpush.sendNotification,
  ) {}

  async send(msg: OutgoingMessage): Promise<SendResult> {
    if (!this.targets.length)
      throw new ProviderError(
        'La persona no tiene notificaciones activadas en ningún teléfono',
        false,
        'NO_DEVICES',
      );
    const payload = JSON.stringify({
      title: msg.subject || 'Cognira Barber',
      body: msg.body,
      url: msg.url ?? '/',
    });
    const ok: string[] = [];
    const gone: string[] = [];
    let lastError = '';
    let retryable = false;
    await Promise.all(
      this.targets.map(async (t) => {
        try {
          await this.send_(
            { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
            payload,
            {
              vapidDetails: this.vapid,
              TTL: 6 * 3600,
              urgency: 'high',
              timeout: 10_000,
            },
          );
          ok.push(t.id);
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode ?? 0;
          if (status === 404 || status === 410) gone.push(t.id);
          else {
            lastError = `${status || 'red'}: ${(e as Error).message}`.slice(0, 200);
            retryable ||= status === 0 || status === 429 || status >= 500;
          }
        }
      }),
    );
    await this.onResult({ ok, gone });
    if (ok.length) return { status: 'sent', providerMessageId: null };
    if (gone.length && !lastError)
      throw new ProviderError(
        'Los teléfonos de esta persona ya no reciben notificaciones',
        false,
        'GONE',
      );
    throw new ProviderError(`No se pudo enviar la notificación (${lastError})`, retryable);
  }
}
