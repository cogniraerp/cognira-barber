import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  hashRecovery,
  looksLikeRecovery,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  stepAt,
  totpCode,
  verifyTotp,
} from './totp';

// Secreto del RFC 6238 (ASCII "12345678901234567890").
const RFC = base32Encode(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('base32 ida y vuelta', () => {
    const b = Buffer.from([0, 1, 2, 250, 255, 7, 99]);
    expect(base32Decode(base32Encode(b))).toEqual(b);
    expect(RC()).toBe(true);
    function RC() {
      return base32Decode(newTotpSecret()).length === 20;
    }
  });

  it('vectores del RFC 6238 (SHA-1, 8 dígitos)', () => {
    expect(totpCode(RFC, stepAt(59_000), 8)).toBe('94287082');
    expect(totpCode(RFC, stepAt(1_111_111_109_000), 8)).toBe('07081804');
    expect(totpCode(RFC, stepAt(20_000_000_000_000), 8)).toBe('65353130');
  });

  it('acepta ±1 paso y rechaza reutilizar el mismo', () => {
    const now = 1_700_000_000_000;
    const s = stepAt(now);
    expect(verifyTotp(RFC, totpCode(RFC, s), now, null)).toBe(s);
    expect(verifyTotp(RFC, totpCode(RFC, s - 1), now, null)).toBe(s - 1);
    expect(verifyTotp(RFC, totpCode(RFC, s + 1), now, null)).toBe(s + 1);
    expect(verifyTotp(RFC, totpCode(RFC, s - 2), now, null)).toBeNull();
    expect(verifyTotp(RFC, totpCode(RFC, s), now, s)).toBeNull();
    expect(verifyTotp(RFC, '12345', now, null)).toBeNull();
    expect(
      verifyTotp(RFC, `${totpCode(RFC, s).slice(0, 3)} ${totpCode(RFC, s).slice(3)}`, now, null),
    ).toBe(s);
  });

  it('códigos de respaldo: únicos, con formato y hash normalizado', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(hashRecovery(codes[0]!)).toBe(
      hashRecovery(` ${codes[0]!.toUpperCase().replace('-', '')} `),
    );
    expect(looksLikeRecovery(codes[0]!)).toBe(true);
    expect(looksLikeRecovery('123456')).toBe(false);
  });

  it('URI otpauth', () => {
    const u = otpauthUri('ABC', 'a@b.pe', 'Cognira Barber');
    expect(u).toMatch(
      /^otpauth:\/\/totp\/Cognira%20Barber%3Aa%40b\.pe\?secret=ABC&issuer=Cognira\+Barber/,
    );
  });
});
