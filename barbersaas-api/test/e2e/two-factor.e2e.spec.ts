import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { stepAt, totpCode } from '../../src/modules/auth/totp';
import { createTestApp, type TestApp } from '../support/test-app';
import { TEST_OWNER_URL } from '../support/test-env';

let t: TestApp;
let owner: Client;
let token: string;
let secret: string;
let recovery: string[];
let usedStep: number;
const email = `mfa-${Date.now()}@test.pe`;
const password = 'Clave-2fa-segura';

const login = (body: Record<string, string>) =>
  request(t.http)
    .post('/v1/auth/login')
    .send({ email, password, ...body });
const me = (path: string) => ({
  get: () => request(t.http).get(`/v1/me/${path}`).set('Authorization', `Bearer ${token}`),
  post: (b: object = {}) =>
    request(t.http).post(`/v1/me/${path}`).set('Authorization', `Bearer ${token}`).send(b),
});

// Este archivo hace más de 10 logins por minuto: se sube el límite solo aquí.
const prevLimit = process.env.AUTH_RATE_LIMIT_PER_MINUTE;

beforeAll(async () => {
  process.env.AUTH_RATE_LIMIT_PER_MINUTE = '1000';
  t = await createTestApp();
  owner = new Client({ connectionString: TEST_OWNER_URL });
  await owner.connect();
  const r = await request(t.http)
    .post('/v1/auth/register')
    .send({ email, password, fullName: 'Admin 2FA', acceptTerms: true })
    .expect(201);
  token = r.body.accessToken as string;
});

afterAll(async () => {
  process.env.AUTH_RATE_LIMIT_PER_MINUTE = prevLimit;
  await t?.close();
  await owner?.end();
});

describe('verificación en dos pasos', () => {
  it('activar: QR, código incorrecto y luego correcto (entrega 10 códigos de respaldo)', async () => {
    expect((await me('2fa').get().expect(200)).body).toMatchObject({ enabled: false });
    const s = (await me('2fa/setup').post().expect(200)).body;
    expect(s.otpauthUri).toMatch(/^otpauth:\/\/totp\/.+secret=/);
    secret = s.secret as string;
    const bad = await me('2fa/enable').post({ code: '000000' }).expect(401);
    expect(bad.body.code).toBe('MFA_INVALID');
    usedStep = stepAt(Date.now());
    const ok = (
      await me('2fa/enable')
        .post({ code: totpCode(secret, usedStep) })
        .expect(200)
    ).body;
    recovery = ok.recoveryCodes as string[];
    expect(recovery).toHaveLength(10);
    expect((await me('2fa').get().expect(200)).body).toMatchObject({
      enabled: true,
      recoveryCodesLeft: 10,
    });
    await me('2fa/setup').post().expect(409);
    // El secreto no queda en claro en la base.
    const { rows } = await owner.query<{ enc: Buffer }>(
      `SELECT totp_secret_enc AS enc FROM users WHERE email = $1`,
      [email],
    );
    expect(rows[0]!.enc.toString('utf8')).not.toContain(secret);
  });

  it('login: pide el código solo con la contraseña correcta; un código no sirve dos veces', async () => {
    expect((await login({}).expect(401)).body.code).toBe('MFA_REQUIRED');
    const wrongPass = await request(t.http)
      .post('/v1/auth/login')
      .send({ email, password: 'otra-clave' })
      .expect(401);
    expect(wrongPass.body.code).toBe('UNAUTHENTICATED');
    expect((await login({ code: totpCode(secret, usedStep) }).expect(401)).body.code).toBe(
      'MFA_INVALID',
    );
    const r = await login({ code: totpCode(secret, usedStep + 1) }).expect(200);
    expect(r.body.user.email).toBe(email);
  });

  it('código de respaldo: sirve una sola vez', async () => {
    await login({ code: recovery[0]!.toUpperCase() }).expect(200);
    expect((await login({ code: recovery[0]! }).expect(401)).body.code).toBe('MFA_INVALID');
    expect((await me('2fa').get().expect(200)).body.recoveryCodesLeft).toBe(9);
  });

  it('5 códigos incorrectos bloquean la cuenta 15 minutos (aunque luego llegue uno válido)', async () => {
    for (let i = 0; i < 4; i++) await login({ code: '111111' }).expect(401);
    const locked = await login({ code: '111111' }).expect(401);
    expect(locked.body.detail ?? locked.body.title).toMatch(/15 minutos/);
    await login({ code: recovery[1]! }).expect(401);
    const { rows } = await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_logs a JOIN users u ON u.id::text = a.entity_id
        WHERE u.email = $1 AND a.action = 'auth.2fa.locked'`,
      [email],
    );
    expect(rows[0]!.n).toBe(1);
    await owner.query(`UPDATE users SET totp_locked_until = NULL WHERE email = $1`, [email]);
    await login({ code: recovery[1]! }).expect(200);
  });

  it('códigos nuevos anulan los anteriores; apagar pide contraseña y código', async () => {
    const fresh = (await me('2fa/recovery-codes').post({ code: recovery[2]! }).expect(200)).body
      .recoveryCodes as string[];
    await login({ code: recovery[3]! }).expect(401);
    await me('2fa/disable').post({ password: 'mala-clave', code: fresh[0]! }).expect(401);
    await me('2fa/disable').post({ password, code: fresh[0]! }).expect(204);
    expect((await me('2fa').get().expect(200)).body).toMatchObject({
      enabled: false,
      recoveryCodesLeft: 0,
    });
    await login({}).expect(200);
  });
});
