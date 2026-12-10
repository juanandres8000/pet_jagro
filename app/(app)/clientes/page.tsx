import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Ruta propia de Clientes: mismo shell que la home con la pestaña activa. */
export default async function ClientesPage() {
  return <AppShell initialTab="clientes" frescura={await frescuraSecciones()} />;
}
