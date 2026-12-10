import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/**
 * Ruta propia de Descuentos diferenciados. Monta el MISMO shell que la home con
 * la pestaña activa, igual que /pyg y /comercial: enlazable sin duplicar el sidebar.
 */
export default async function DescuentosPage() {
  return <AppShell initialTab="descuentos" frescura={await frescuraSecciones()} />;
}
