import { useEffect } from 'react';
import { Spinner } from '@/components/ui/misc';

/** Staging: la barbería ya está en producción. Lleva al cliente a la misma dirección allá. */
export function MovedRedirect({ to }: { to: string }) {
  const target = `${to}${window.location.pathname}${window.location.search}${window.location.hash}`;
  useEffect(() => {
    window.location.replace(target);
  }, [target]);
  return (
    <main className="grid min-h-dvh place-items-center gap-3 p-6 text-center">
      <Spinner label="Abriendo la página de la barbería…" />
      <a href={target} className="text-sm text-marca-700 underline underline-offset-4">
        Si no se abre sola, toca aquí
      </a>
    </main>
  );
}
