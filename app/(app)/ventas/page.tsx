import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Ruta propia de Ventas (Gerencia + Ventas por zona como pestañas): mismo shell que la home con la pestaña activa. */
export default async function VentasPage() {
  return <AppShell initialTab="gerencia" frescura={await frescuraSecciones()} />;
}
