import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Ruta propia de Disponibilidad por canal: mismo shell, sección Inventario. */
export default async function DisponibilidadPage() {
  return <AppShell initialTab="disponibilidad" frescura={await frescuraSecciones()} />;
}
