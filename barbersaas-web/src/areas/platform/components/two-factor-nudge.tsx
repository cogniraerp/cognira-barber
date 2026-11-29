import { ShieldAlert } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { useMeControllerTwoFactorStatus } from '@/api/generated/endpoints';
import { useAuth } from '@/stores/auth';

/** Aviso al superadmin sin verificación en dos pasos (su cuenta controla todas las barberías). */
export function TwoFactorNudge() {
  const role = useAuth((s) => s.user?.platformRole);
  const { pathname } = useLocation();
  const q = useMeControllerTwoFactorStatus({ query: { enabled: role === 'superadmin', staleTime: 60_000 } });
  if (role !== 'superadmin' || !q.data || q.data.enabled || pathname.endsWith('/seguridad')) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 md:px-8">
      <ShieldAlert className="size-4 shrink-0" aria-hidden />
      <span>Tu cuenta de superadmin no tiene verificación en dos pasos.</span>
      <Link to="/platform/seguridad" className="font-medium underline underline-offset-4">
        Activarla ahora
      </Link>
    </div>
  );
}
