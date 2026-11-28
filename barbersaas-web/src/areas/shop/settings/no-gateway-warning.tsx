import { Link } from 'react-router';
import { useGatewayAccountsControllerOverview } from '@/api/generated/endpoints';
import { Alert } from '@/components/ui/misc';
import { useShop } from '../shop-context';

/** El adelanto está encendido pero no hay pasarela activa: las reservas se confirmarían sin cobrarlo. */
export function NoGatewayWarning() {
  const canManage = useShop().permissions.includes('payments.manage');
  const q = useGatewayAccountsControllerOverview({ query: { enabled: canManage, retry: false } });
  if (!canManage || !q.data) return null;
  if (q.data.accounts.some((a) => a.isActive && a.status === 'ok')) return null;
  return (
    <Alert title="Falta conectar tu pasarela de pago">
      Mientras no tengas una pasarela activa (Izipay o Mercado Pago), las reservas se confirman sin cobrar el adelanto.{' '}
      <Link to="../pagos" relative="path" className="font-medium underline">Conectarla en Pagos en línea</Link>
    </Alert>
  );
}
