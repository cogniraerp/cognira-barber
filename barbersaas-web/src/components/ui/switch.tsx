import { cn } from '@/lib/utils';

/**
 * Interruptor de encendido/apagado (role="switch"): se activa con clic, Espacio o Enter y anuncia
 * su estado a los lectores de pantalla. Muestra siempre el texto, no solo el color.
 */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}) {
  const sid = id ?? `sw-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className={cn('flex items-start gap-3', disabled && 'opacity-60')}>
      <button
        type="button"
        role="switch"
        id={sid}
        aria-checked={checked}
        aria-describedby={description ? `${sid}-d` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-marca-300 focus-visible:outline-none disabled:cursor-not-allowed',
          checked ? 'bg-marca-700' : 'bg-slate-300',
        )}
      >
        <span className={cn('inline-block size-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5' : 'translate-x-0.5')} />
      </button>
      <label htmlFor={sid} className="grid cursor-pointer gap-0.5">
        <span className="text-sm font-medium text-slate-900">
          {label} <span className={cn('ml-1 text-xs font-semibold', checked ? 'text-marca-700' : 'text-slate-500')}>{checked ? 'Activado' : 'Desactivado'}</span>
        </span>
        {description && <span id={`${sid}-d`} className="text-sm text-slate-500">{description}</span>}
      </label>
    </div>
  );
}
