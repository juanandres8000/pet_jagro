import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Ruta propia de Conciliación bancaria (se abre con clave): mismo shell que la home con la pestaña activa. */
export default async function ConciliadorPage() {
  return <AppShell initialTab="conciliador" frescura={await frescuraSecciones()} />;
}
