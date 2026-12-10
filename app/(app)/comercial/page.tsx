import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/**
 * Ruta propia del apartado Comercial (vendedores). Monta el MISMO shell que la
 * home con la pestaña Comercial activa, igual que /pyg: enlazable sin duplicar
 * el sidebar.
 */
export default async function ComercialPage() {
  return <AppShell initialTab="comercial" frescura={await frescuraSecciones()} />;
}
