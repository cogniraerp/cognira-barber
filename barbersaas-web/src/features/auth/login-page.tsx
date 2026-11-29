import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useAuthControllerLogin } from '@/api/generated/endpoints';
import { AuthShell } from '@/components/layout/auth-shell';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { ApiError } from '@/api/errors';
import { env } from '@/lib/env';
import { errorMessage } from '@/lib/errors';
import { safeNext } from '@/lib/safe-next';
import { useAuth, type SessionUser } from '@/stores/auth';

const schema = z.object({ email: z.email(), password: z.string().min(1), code: z.string().trim().max(20).optional() });
type Form = z.infer<typeof schema>;

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, setSession } = useAuth();
  const login = useAuthControllerLogin();
  const form = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '', code: '' } });
  /** La cuenta tiene verificación en dos pasos: se pide el código de la app. */
  const [needCode, setNeedCode] = useState(false);

  if (user)
    return (
      <Navigate to={safeNext(params.get('next')) ?? (user.platformRole ? '/platform' : '/cuenta')} replace />
    );

  const onSubmit = form.handleSubmit(async (data) => {
    const res = await login
      .mutateAsync({ data: { email: data.email, password: data.password, ...(needCode && data.code ? { code: data.code } : {}) } })
      .catch((e: unknown) => {
        if (e instanceof ApiError && (e.code === 'MFA_REQUIRED' || e.code === 'MFA_INVALID')) setNeedCode(true);
        return null;
      });
    if (!res) return;
    setSession({ ...res, user: res.user as SessionUser });
    navigate(safeNext(params.get('next')) ?? (res.user.platformRole ? '/platform' : '/cuenta'), {
      replace: true,
    });
  });

  return (
    <AuthShell
      title={t('auth.loginTitle')}
      subtitle={t('auth.loginSubtitle')}
      footer={
        <>
          {t('auth.noAccount')}{' '}
          <Link to="/registro" className="text-foreground font-medium underline underline-offset-4">
            {t('auth.register')}
          </Link>
          <p className="mt-3 text-xs">{t('auth.demoHint')}</p>
        </>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        {env.movedTo && (
          <Alert tone="info" title="Este es el ambiente de pruebas">
            Si tu barbería ya trabaja con Cognira Barber, entra en{' '}
            <a href={`${env.movedTo}/login`} className="font-medium underline underline-offset-4">{env.movedTo.replace(/^https?:\/\//, '')}</a>.
          </Alert>
        )}
        {login.error && !(login.error instanceof ApiError && login.error.code === 'MFA_REQUIRED') ? (
          <Alert title={errorMessage(login.error, t)} />
        ) : null}
        <Field label={t('auth.email')} error={form.formState.errors.email && t('errors.VALIDATION_FAILED')}>
          {(p) => (
            <Input {...p} type="email" autoComplete="email" inputMode="email" {...form.register('email')} />
          )}
        </Field>
        <Field
          label={t('auth.password')}
          error={form.formState.errors.password && t('errors.VALIDATION_FAILED')}
        >
          {(p) => (
            <Input {...p} type="password" autoComplete="current-password" {...form.register('password')} />
          )}
        </Field>
        {needCode && (
          <Field label="Código de verificación" hint="Los 6 dígitos de tu app de autenticación, o uno de tus códigos de respaldo.">
            {(p) => (
              <Input {...p} autoFocus autoComplete="one-time-code" inputMode="text" maxLength={20} placeholder="123 456" {...form.register('code')} />
            )}
          </Field>
        )}
        <Button type="submit" loading={login.isPending} className="w-full">
          {t('auth.login')}
        </Button>
        <Link to="/recuperar" className="text-muted-foreground justify-self-center text-sm underline underline-offset-4">
          {t('auth.forgotLink')}
        </Link>
      </form>
    </AuthShell>
  );
}
