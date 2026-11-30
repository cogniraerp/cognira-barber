import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { getMeControllerGetQueryKey, useMeControllerGet, useMeControllerUpdate } from '@/api/generated/endpoints';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Skeleton } from '@/components/ui/misc';
import { errorMessage } from '@/lib/errors';
import { formatPhone } from '@/lib/phone';
import { cn } from '@/lib/utils';

/** Mi WhatsApp: el número al que llegan los avisos de citas nuevas, cambios y cancelaciones. */
export function MyWhatsApp({ className }: { className?: string }) {
  const me = useMeControllerGet();
  if (!me.data) return <Skeleton className={cn('h-28', className)} />;
  return <MyWhatsAppForm initial={me.data.phone ?? ''} className={className} />;
}

function MyWhatsAppForm({ initial, className }: { initial: string; className?: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const update = useMeControllerUpdate();
  const [phone, setPhone] = useState(initial);
  const [ok, setOk] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setOk(false);
    const r = await update.mutateAsync({ data: { phone: phone.trim() || null } }).catch(() => null);
    if (!r) return;
    setPhone(r.phone ?? '');
    setOk(true);
    await qc.invalidateQueries({ queryKey: getMeControllerGetQueryKey() });
  };
  return (
    <form onSubmit={submit} className={cn('grid gap-3 rounded-2xl border border-slate-200/80 bg-white p-4', className)}>
      <div className="flex items-start gap-3">
        <MessageCircle className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
        <div className="grid gap-0.5">
          <h2 className="font-medium text-slate-900">Mi WhatsApp para avisos</h2>
          <p className="text-sm text-slate-500">
            Aquí te avisamos de citas nuevas, cambios y cancelaciones.{' '}
            {initial ? <>Ahora: <strong className="text-slate-700">{formatPhone(initial)}</strong>.</> : 'Aún no tienes número.'}
          </p>
        </div>
      </div>
      {update.error ? <Alert title={errorMessage(update.error, t)} /> : null}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field label="Celular">
            {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel" placeholder="987 654 321" maxLength={20} value={phone} onChange={(e) => { setPhone(e.target.value); setOk(false); }} />}
          </Field>
        </div>
        <Button type="submit" loading={update.isPending} disabled={phone.trim() === initial}>Guardar número</Button>
      </div>
      {ok && <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-700"><CheckCircle2 className="size-4" aria-hidden /> Guardado</p>}
    </form>
  );
}
