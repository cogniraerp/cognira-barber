import { Download, EllipsisVertical, PlusSquare, Share, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { detectPlatform, isInAppBrowser, isIosNonSafari, promptInstall, useInstallState } from '@/lib/install-prompt';
import { cn } from '@/lib/utils';

/**
 * "Instalar app": en Android abre la instalación del navegador (aunque antes hayan dicho "No");
 * en iPhone, o si el navegador no la ofrece, muestra los pasos. No aparece si ya está instalada.
 */
export function InstallApp({ className, children }: { className?: string; children?: (open: () => void) => React.ReactNode }) {
  const state = useInstallState();
  const [help, setHelp] = useState(false);
  if (state === 'installed') return null;
  const open = () => {
    if (state === 'prompt') void promptInstall();
    else setHelp(true);
  };
  return (
    <>
      {children ? children(open) : (
        <Button variant="outline" className={className} onClick={open}>
          <Download aria-hidden /> Instalar app
        </Button>
      )}
      {help && <InstallHelp onClose={() => setHelp(false)} />}
    </>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-marca-700 text-sm font-semibold text-white">{n}</span>
      <span className="pt-0.5 text-sm text-slate-700">{children}</span>
    </li>
  );
}
const Key = ({ children }: { children: React.ReactNode }) => (
  <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-1.5 py-0.5 align-middle text-xs font-medium text-slate-800">{children}</span>
);

function InstallHelp({ onClose }: { onClose: () => void }) {
  const platform = detectPlatform();
  const inApp = isInAppBrowser();
  const url = window.location.origin;
  return (
    <Dialog open onClose={onClose} title="Instalar Cognira Barber" description="Queda como una app en tu pantalla de inicio: se abre al toque y a pantalla completa."
      footer={<Button onClick={onClose}>Entendido</Button>}>
      {inApp ? (
        <div className="grid gap-3 text-sm text-slate-700">
          <p>Estás dentro de Instagram, Facebook u otra app, y desde ahí no se puede instalar.</p>
          <ol className="grid gap-3">
            <Step n={1}>Toca <Key><EllipsisVertical className="size-3.5" aria-hidden /> menú</Key> (arriba a la derecha).</Step>
            <Step n={2}>Elige <Key>Abrir en el navegador</Key> ({platform === 'ios' ? 'Safari' : 'Chrome'}).</Step>
            <Step n={3}>Ahí vuelve a tocar <Key>Instalar app</Key>.</Step>
          </ol>
        </div>
      ) : platform === 'ios' ? (
        <div className="grid gap-4">
          {isIosNonSafari() && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              Ábrelo en <strong>Safari</strong> para instalarlo: copia <strong>{url}</strong> y pégalo en Safari.
            </p>
          )}
          <ol className="grid gap-3">
            <Step n={1}>Toca <Key><Share className="size-3.5" aria-hidden /> Compartir</Key> (el cuadrado con la flecha hacia arriba, abajo en la pantalla).</Step>
            <Step n={2}>Baja y elige <Key><PlusSquare className="size-3.5" aria-hidden /> Agregar a inicio</Key> (en algunos iPhone dice «Agregar a pantalla de inicio»).</Step>
            <Step n={3}>Toca <Key>Agregar</Key>. Listo: búscalo en tu pantalla de inicio.</Step>
          </ol>
          <p className="text-xs text-slate-500">Las notificaciones en iPhone solo funcionan con la app instalada así (iOS 16.4 o más nuevo).</p>
        </div>
      ) : platform === 'android' ? (
        <ol className="grid gap-3">
          <Step n={1}>Toca <Key><EllipsisVertical className="size-3.5" aria-hidden /> menú</Key> de Chrome (arriba a la derecha).</Step>
          <Step n={2}>Elige <Key>Instalar app</Key> o <Key>Agregar a la pantalla principal</Key>.</Step>
          <Step n={3}>Confirma con <Key>Instalar</Key>.</Step>
        </ol>
      ) : (
        <div className="grid gap-3 text-sm text-slate-700">
          <ol className="grid gap-3">
            <Step n={1}>En Chrome o Edge, toca el ícono <Key><Download className="size-3.5" aria-hidden /> Instalar</Key> en la barra de direcciones.</Step>
            <Step n={2}>Confirma con <Key>Instalar</Key>.</Step>
          </ol>
          <p className={cn('flex items-center gap-2 rounded-lg bg-slate-50 p-3')}>
            <Smartphone className="size-4 shrink-0 text-slate-500" aria-hidden /> En el celular: abre {url} y toca «Instalar app» en el menú.
          </p>
        </div>
      )}
    </Dialog>
  );
}
