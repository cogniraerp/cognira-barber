import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Download, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getMeControllerTwoFactorStatusQueryKey,
  useMeControllerTwoFactorDisable,
  useMeControllerTwoFactorEnable,
  useMeControllerTwoFactorRecovery,
  useMeControllerTwoFactorSetup,
  useMeControllerTwoFactorStatus,
} from '@/api/generated/endpoints';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, Skeleton } from '@/components/ui/misc';
import { PageHeader } from '@/components/ui/table';
import { errorMessage } from '@/lib/errors';
import { useAuth } from '@/stores/auth';

/** Plataforma → Seguridad: verificación en dos pasos (TOTP) de la propia cuenta. */
export function SecurityPage() {
  const status = useMeControllerTwoFactorStatus();
  const [codes, setCodes] = useState<string[] | null>(null);
  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-4 md:p-8">
      <PageHeader
        title="Seguridad"
        subtitle="Protege tu cuenta de plataforma con un segundo paso: además de la contraseña, un código de tu teléfono."
      />
      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}
      {status.isPending ? (
        <Skeleton className="h-40" />
      ) : status.data?.enabled ? (
        <EnabledCard left={status.data.recoveryCodesLeft} onCodes={setCodes} />
      ) : (
        <SetupCard onCodes={setCodes} />
      )}
    </div>
  );
}

function SetupCard({ onCodes }: { onCodes: (c: string[]) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const setup = useMeControllerTwoFactorSetup();
  const enable = useMeControllerTwoFactorEnable();
  const [code, setCode] = useState('');
  const uri = setup.data?.otpauthUri ?? '';
  const qr = useQuery({
    queryKey: ['totp-qr', uri],
    queryFn: () => QRCode.toDataURL(uri, { margin: 1, width: 400, color: { dark: '#060b1e' } }),
    enabled: !!uri,
    staleTime: Infinity,
  });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await enable.mutateAsync({ data: { code } }).catch(() => null);
    if (!r) return;
    onCodes(r.recoveryCodes);
    await qc.invalidateQueries({ queryKey: getMeControllerTwoFactorStatusQueryKey() });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldAlert className="size-5 text-amber-600" aria-hidden /> Verificación en dos pasos
          <Badge tone="warning">Desactivada</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!setup.data ? (
          <>
            <p className="text-sm text-slate-600">
              Necesitas una app de autenticación en tu teléfono: Google Authenticator, Microsoft Authenticator o 1Password.
            </p>
            {setup.error ? <Alert title={errorMessage(setup.error, t)} /> : null}
            <Button className="justify-self-start" loading={setup.isPending} onClick={() => setup.mutate()}>
              <KeyRound aria-hidden /> Configurar
            </Button>
          </>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <ol className="grid gap-1 text-sm text-slate-600 [&>li]:ml-5 [&>li]:list-decimal">
              <li>En la app, toca «Agregar» y escanea este código.</li>
              <li>Escribe abajo los 6 dígitos que muestra la app.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-4">
              {qr.data ? (
                <img src={qr.data} alt="Código QR para la app de autenticación" className="size-48 rounded-lg border border-slate-200" />
              ) : (
                <Skeleton className="size-48" />
              )}
              <div className="grid min-w-0 gap-1 text-sm">
                <span className="text-slate-500">¿No puedes escanear? Escribe esta clave:</span>
                <code className="rounded bg-slate-100 px-2 py-1 font-mono text-xs break-all text-slate-900">
                  {setup.data.secret.replace(/(.{4})/g, '$1 ').trim()}
                </code>
              </div>
            </div>
            {enable.error ? <Alert title={errorMessage(enable.error, t)} /> : null}
            <Field label="Código de la app">
              {(p) => (
                <Input
                  {...p}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={7}
                  placeholder="123456"
                  className="max-w-40"
                />
              )}
            </Field>
            <Button type="submit" className="justify-self-start" loading={enable.isPending} disabled={code.replace(/\s/g, '').length !== 6}>
              <ShieldCheck aria-hidden /> Activar
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function EnabledCard({ left, onCodes }: { left: number; onCodes: (c: string[]) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const regen = useMeControllerTwoFactorRecovery();
  const disable = useMeControllerTwoFactorDisable();
  const [mode, setMode] = useState<'none' | 'regen' | 'disable'>('none');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: getMeControllerTwoFactorStatusQueryKey() });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'regen') {
      const r = await regen.mutateAsync({ data: { code } }).catch(() => null);
      if (!r) return;
      onCodes(r.recoveryCodes);
    } else {
      const ok = await disable.mutateAsync({ data: { code, password } }).then(() => true).catch(() => false);
      if (!ok) return;
    }
    setMode('none');
    setCode('');
    setPassword('');
    await refresh();
  };
  const err: unknown = mode === 'regen' ? regen.error : disable.error;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-emerald-600" aria-hidden /> Verificación en dos pasos
          <Badge tone="success">Activada</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-slate-600">
          Al iniciar sesión te pediremos el código de tu app. Te quedan <strong>{left}</strong> códigos de respaldo.
        </p>
        {left <= 3 && (
          <Alert tone="info" title="Te quedan pocos códigos de respaldo">
            Genera unos nuevos y guárdalos en un lugar seguro.
          </Alert>
        )}
        {mode === 'none' ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setMode('regen')}>
              <KeyRound aria-hidden /> Nuevos códigos de respaldo
            </Button>
            <Button variant="ghost" className="text-red-700" onClick={() => setMode('disable')}>
              Desactivar
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-3">
            {err ? <Alert title={errorMessage(err, t)} /> : null}
            {mode === 'disable' && (
              <Field label="Contraseña">
                {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
              </Field>
            )}
            <Field label="Código de la app (o uno de respaldo)">
              {(p) => <Input {...p} autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} className="max-w-52" />}
            </Field>
            <div className="flex gap-2">
              <Button
                type="submit"
                variant={mode === 'disable' ? 'destructive' : 'default'}
                loading={regen.isPending || disable.isPending}
                disabled={code.trim().length < 6 || (mode === 'disable' && !password)}
              >
                {mode === 'disable' ? 'Desactivar la verificación' : 'Generar códigos'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setMode('none')}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const email = useAuth((s) => s.user?.email ?? '');
  const [copied, setCopied] = useState(false);
  const text = `Códigos de respaldo de Cognira Barber (${email}). Cada uno sirve una sola vez.\n\n${codes.join('\n')}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'cognira-codigos-de-respaldo.txt' });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Card className="border-amber-300 bg-amber-50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-5 text-amber-700" aria-hidden /> Guarda tus códigos de respaldo
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-slate-700">
          Si pierdes el teléfono, entra con uno de estos códigos (cada uno sirve una vez). <strong>No los volverás a ver.</strong>
        </p>
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5" aria-label="Códigos de respaldo">
          {codes.map((c) => (
            <li key={c} className="rounded bg-white px-2 py-1 text-center text-slate-900">{c}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
            {copied ? <CheckCircle2 aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copiados' : 'Copiar'}
          </Button>
          <Button variant="outline" onClick={download}>
            <Download aria-hidden /> Descargar
          </Button>
          <Button onClick={onDone}>Ya los guardé</Button>
        </div>
      </CardContent>
    </Card>
  );
}
