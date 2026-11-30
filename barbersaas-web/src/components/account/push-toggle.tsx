import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, BellRing, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useMeControllerPushStatus,
  useMeControllerPushSubscribe,
  useMeControllerPushTest,
  useMeControllerPushUnsubscribe,
} from '@/api/generated/endpoints';
import { InstallApp } from '@/components/install/install-app';
import { Button } from '@/components/ui/button';
import { Alert, Skeleton } from '@/components/ui/misc';
import { errorMessage } from '@/lib/errors';
import { currentSubscription, permission, pushSupport, subscribe, unsubscribe } from '@/lib/push';
import { cn } from '@/lib/utils';

/** "Notificaciones en este teléfono": activar, probar y desactivar. */
export function PushToggle({ className }: { className?: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const support = pushSupport();
  const sub = useQuery({
    queryKey: ['push-subscription'],
    queryFn: async () => (await currentSubscription())?.endpoint ?? null,
    enabled: support === 'ok',
    staleTime: Infinity,
  });
  const st = useMeControllerPushStatus(sub.data ? { endpoint: sub.data } : undefined, {
    query: { enabled: support !== 'ok' || sub.isFetched },
  });
  const save = useMeControllerPushSubscribe();
  const drop = useMeControllerPushUnsubscribe();
  const test = useMeControllerPushTest();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (!st.data) return <Skeleton className={cn('h-24', className)} />;
  if (!st.data.publicKey) return null; // el servidor no tiene push configurado
  const on = !!sub.data && st.data.thisDevice;
  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['push-subscription'] }), qc.invalidateQueries({ queryKey: ['/v1/me/push'] }), st.refetch()]);

  const activate = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await subscribe(st.data!.publicKey!);
      if (!r.ok) {
        setNote(r.reason === 'denied' ? 'denied' : 'Recarga la página e inténtalo otra vez.');
        return;
      }
      await save.mutateAsync({ data: { endpoint: r.endpoint, keys: r.keys } });
      await refresh();
      await test.mutateAsync().catch(() => undefined);
    } catch (e) {
      // p. ej. el navegador no tiene servicio de push (modo incógnito, navegadores sin Google Play).
      setNote(`No se pudo activar en este navegador (${(e as Error).message}). Prueba con Chrome o con la app instalada.`);
    } finally {
      setBusy(false);
    }
  };
  const deactivate = async () => {
    setBusy(true);
    try {
      const endpoint = await unsubscribe();
      if (endpoint) await drop.mutateAsync({ data: { endpoint } }).catch(() => undefined);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const err: unknown = save.error ?? test.error;

  return (
    <div className={cn('grid gap-3 rounded-2xl border border-slate-200/80 bg-white p-4', className)}>
      <div className="flex items-start gap-3">
        {on ? <BellRing className="mt-0.5 size-5 shrink-0 text-marca-700" aria-hidden /> : <Bell className="mt-0.5 size-5 shrink-0 text-slate-400" aria-hidden />}
        <div className="grid gap-0.5">
          <h2 className="font-medium text-slate-900">Notificaciones en este teléfono</h2>
          <p className="text-sm text-slate-500">
            {on ? (
              <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-4" aria-hidden /> Activadas: te avisamos aquí de citas nuevas, cambios y cancelaciones.</span>
            ) : (
              'Recibe un aviso al instante aunque la app esté cerrada.'
            )}
            {st.data.devices > (on ? 1 : 0) && ` También en ${st.data.devices - (on ? 1 : 0)} dispositivo(s) más.`}
          </p>
        </div>
      </div>

      {support === 'ios-needs-install' ? (
        <div className="grid gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p>En iPhone, primero instala la app en tu pantalla de inicio y ábrela desde ahí. Luego activa las notificaciones.</p>
          <InstallApp className="justify-self-start bg-white" />
        </div>
      ) : support === 'unsupported' ? (
        <p className="text-sm text-slate-500">Este navegador no admite notificaciones. Usa Chrome en Android o la app instalada en iPhone.</p>
      ) : note === 'denied' || (!on && permission() === 'denied') ? (
        <Alert tone="info" title="Las notificaciones están bloqueadas en este navegador">
          Permítelas en los ajustes del sitio: toca el candado junto a la dirección → Notificaciones → Permitir. Luego vuelve a intentarlo.
        </Alert>
      ) : null}
      {note && note !== 'denied' && <p className="text-sm text-amber-800">{note}</p>}
      {err ? <Alert title={errorMessage(err, t)} /> : null}

      {support === 'ok' && (
        <div className="flex flex-wrap gap-2">
          {on ? (
            <>
              <Button variant="outline" loading={test.isPending} onClick={() => test.mutate()}>
                <BellRing aria-hidden /> Probar
              </Button>
              <Button variant="ghost" loading={busy} onClick={() => void deactivate()}>
                <BellOff aria-hidden /> Desactivar
              </Button>
            </>
          ) : (
            <Button loading={busy} onClick={() => void activate()}>
              <Bell aria-hidden /> Activar notificaciones
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
