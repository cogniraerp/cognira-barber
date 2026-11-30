import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import webpush from 'web-push';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DispatcherService } from '../../src/modules/notifications/dispatcher.service';
import { WEB_PUSH_SEND } from '../../src/modules/notifications/push.service';
import { createTenant, type TenantFixture } from '../support/fixtures';
import { createTestApp, type TestApp } from '../support/test-app';
import { TEST_OWNER_URL } from '../support/test-env';

/** Servicio de push simulado: registra los envíos; los endpoints "/gone" responden 410. */
const pushed: Array<{ endpoint: string; payload: { title: string; body: string; url: string } }> =
  [];
const fakeSend = (sub: { endpoint: string }, payload: string) => {
  if (sub.endpoint.includes('/gone'))
    return Promise.reject(Object.assign(new Error('Gone'), { statusCode: 410 }));
  pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  return Promise.resolve({ statusCode: 201 });
};

let t: TestApp;
let owner: Client;
let S: TenantFixture;
let token: string;
const keys = {
  p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
  auth: 'tBHItJI5svbpez7KI4CCXg',
};
const ep = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;
const me = (path: string, tk = token) => ({
  get: () => request(t.http).get(`/v1/me/${path}`).set('Authorization', `Bearer ${tk}`),
  post: (b: object = {}) =>
    request(t.http).post(`/v1/me/${path}`).set('Authorization', `Bearer ${tk}`).send(b),
});

function limaDate(minDays: number, dow: number): string {
  const lima = new Date(Date.now() - 5 * 3600_000);
  for (let i = minDays; i < minDays + 14; i++) {
    const d = new Date(Date.UTC(lima.getUTCFullYear(), lima.getUTCMonth(), lima.getUTCDate() + i));
    if (d.getUTCDay() === dow) return d.toISOString().slice(0, 10);
  }
  throw new Error('sin fecha');
}

beforeAll(async () => {
  const v = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = v.publicKey;
  process.env.VAPID_PRIVATE_KEY = v.privateKey;
  t = await createTestApp([], [{ provide: WEB_PUSH_SEND, useValue: fakeSend }]);
  owner = new Client({ connectionString: TEST_OWNER_URL });
  await owner.connect();
  S = await createTenant(owner, 'push');
  token = await t.tokenFor(S.ownerUserId);
  const shop = (u: string, b: object) =>
    request(t.http)
      .put(u)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Tenant-Slug', S.slug)
      .send(b)
      .expect(200);
  await shop(`/v1/shop/locations/${S.locationId}/hours`, {
    days: [1, 2, 3, 4, 5, 6].map((d) => ({
      dayOfWeek: d,
      blocks: [{ start: '09:00', end: '19:00' }],
    })),
  });
  await shop('/v1/shop/settings/booking-rules', {
    slotIntervalMinutes: 30,
    minNoticeMinutes: 60,
    maxAdvanceDays: 30,
  });
});

afterAll(async () => {
  await t?.close();
  await owner?.end();
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

describe('notificaciones push', () => {
  it('activar en este teléfono, probar y desactivar', async () => {
    const st = (await me('push').get().expect(200)).body;
    expect(st).toMatchObject({ publicKey: expect.any(String), devices: 0, thisDevice: false });
    await me('push/subscriptions').post({ endpoint: 'http://inseguro.pe/x', keys }).expect(400);
    await me('push/subscriptions')
      .post({ endpoint: ep('a1'), keys })
      .expect(204);
    await me('push/subscriptions')
      .post({ endpoint: ep('a1'), keys })
      .expect(204); // idempotente
    expect(
      (
        await me(`push?endpoint=${encodeURIComponent(ep('a1'))}`)
          .get()
          .expect(200)
      ).body,
    ).toMatchObject({
      devices: 1,
      thisDevice: true,
    });
    pushed.length = 0;
    await me('push/test').post().expect(204);
    expect(pushed).toEqual([
      {
        endpoint: ep('a1'),
        payload: expect.objectContaining({
          title: expect.stringMatching(/Notificaciones activadas/),
        }),
      },
    ]);
    await me('push/unsubscribe')
      .post({ endpoint: ep('a1') })
      .expect(204);
    expect((await me('push').get().expect(200)).body.devices).toBe(0);
    await me('push/test').post().expect(409);
  });

  it('cita nueva online: push a los teléfonos del equipo; al tocarla abre la agenda; los teléfonos que ya no existen se dan de baja', async () => {
    await me('push/subscriptions')
      .post({ endpoint: ep('b1'), keys })
      .expect(204);
    await me('push/subscriptions')
      .post({ endpoint: ep('gone/b2'), keys })
      .expect(204);
    // Otro usuario (sin relación con la barbería) no recibe nada.
    const otherId = randomUUID();
    await owner.query(
      `INSERT INTO users (id, email, full_name, updated_at) VALUES ($1, $2, 'Otro', now())`,
      [otherId, `${otherId}@test.pe`],
    );
    await me('push/subscriptions', await t.tokenFor(otherId))
      .post({ endpoint: ep('c1'), keys })
      .expect(204);

    const d = limaDate(7, 3);
    const appt = (
      await request(t.http)
        .post(`/v1/public/shops/${S.slug}/appointments`)
        .send({
          serviceIds: [S.serviceId],
          staffId: S.staffId,
          startAt: `${d}T11:00:00-05:00`,
          customer: { fullName: 'Lucía Push', phone: '987000123' },
        })
        .expect(201)
    ).body;
    const logs = (
      await owner.query(
        `SELECT channel, "to" FROM message_logs WHERE appointment_id = $1 AND recipient_kind = 'staff'`,
        [appt.id],
      )
    ).rows;
    expect(logs).toContainEqual({ channel: 'push', to: S.ownerUserId });

    pushed.length = 0;
    const dispatcher = t.app.get(DispatcherService);
    for (let i = 0; i < 20; i++) if ((await dispatcher.processBatch(50)).claimed === 0) break;
    const mine = pushed.filter((p) => p.endpoint === ep('b1'));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.payload.title).toMatch(/Nueva cita/);
    expect(mine[0]!.payload.body).toMatch(/Lucía Push/);
    expect(mine[0]!.payload.url).toMatch(new RegExp(`/s/${S.slug}/agenda\\?d=${d}$`));
    expect(pushed.some((p) => p.endpoint === ep('c1'))).toBe(false);
    const row = (
      await owner.query(
        `SELECT status, provider FROM message_logs WHERE appointment_id = $1 AND channel = 'push'`,
        [appt.id],
      )
    ).rows[0];
    expect(row).toEqual({ status: 'sent', provider: 'push' });
    const gone = (
      await owner.query(`SELECT revoked_at FROM push_subscriptions WHERE endpoint = $1`, [
        ep('gone/b2'),
      ])
    ).rows[0];
    expect(gone.revoked_at).not.toBeNull();
  });
});
