import { describe, expect, it } from 'vitest';
import { detectPlatform, isInAppBrowser, isIosNonSafari } from './install-prompt';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36';
const IG = `${IPHONE} Instagram 350.0.0.0`;
const CRIOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/129.0 Mobile/15E148 Safari/604.1';

describe('instalar la app', () => {
  it('reconoce iPhone, iPad con modo escritorio, Android y escritorio', () => {
    expect(detectPlatform(IPHONE, 5)).toBe('ios');
    expect(detectPlatform(IPAD_DESKTOP, 5)).toBe('ios');
    expect(detectPlatform(IPAD_DESKTOP, 0)).toBe('desktop');
    expect(detectPlatform(ANDROID, 5)).toBe('android');
  });
  it('navegadores dentro de apps y Chrome en iPhone', () => {
    expect(isInAppBrowser(IG)).toBe(true);
    expect(isInAppBrowser(ANDROID)).toBe(false);
    expect(isIosNonSafari(CRIOS)).toBe(true);
    expect(isIosNonSafari(IPHONE)).toBe(false);
  });
});
