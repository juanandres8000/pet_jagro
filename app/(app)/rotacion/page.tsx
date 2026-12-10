import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Ruta propia de Rotación de inventario: mismo shell que la home con la pestaña activa. */
export default async function RotacionPage() {
  return <AppShell initialTab="rotacion" frescura={await frescuraSecciones()} />;
}
