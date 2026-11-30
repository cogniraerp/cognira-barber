import { useSyncExternalStore } from 'react';

/**
 * Instalación de la app (PWA). Chrome/Edge en Android avisan con `beforeinstallprompt`: se guarda
 * para mostrar NUESTRO botón "Instalar app" cuando la persona quiera (aunque antes haya cerrado el
 * aviso del navegador). iPhone no tiene ese evento: se muestran los pasos de Safari.
 */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallEvent | null = null;
let installed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Se llama una vez al arrancar (antes de pintar): el evento llega muy temprano. */
export function listenInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // sin el mini-aviso del navegador: lo ofrece nuestro botón
    deferred = e as InstallEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });
}

const standalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

export type Platform = 'ios' | 'android' | 'desktop';
export function detectPlatform(ua = navigator.userAgent, touch = navigator.maxTouchPoints): Platform {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}
/** Navegadores dentro de Instagram, Facebook, TikTok…: no permiten instalar. */
export const isInAppBrowser = (ua = navigator.userAgent) => /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly/i.test(ua);
/** En iPhone solo Safari (y desde iOS 16.4 también otros) ofrecen "Agregar a inicio"; Safari es lo seguro. */
export const isIosNonSafari = (ua = navigator.userAgent) => /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);

const snapshot = () => (installed || standalone() ? 'installed' : deferred ? 'prompt' : 'manual');

/** 'installed' (ya es app), 'prompt' (se puede instalar con un toque) o 'manual' (hay que seguir pasos). */
export function useInstallState(): 'installed' | 'prompt' | 'manual' {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    snapshot,
    () => 'manual',
  );
}

/** Abre el diálogo de instalación del navegador. true si la persona aceptó. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  emit();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome === 'accepted';
}
