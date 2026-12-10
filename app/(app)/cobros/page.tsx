import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Ruta propia de Cobros (Cartera + Vendedores como pestañas): mismo shell que la home con la pestaña activa. */
export default async function CobrosPage() {
  return <AppShell initialTab="cartera" frescura={await frescuraSecciones()} />;
}
