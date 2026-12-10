import AppShell from '@/components/AppShell';
import { frescuraSecciones } from '@/lib/inicio/armar';

export const dynamic = 'force-dynamic';

/** Home: el shell con Inicio activo (resumen del día). Gerencia vive en /ventas. */
export default async function Home() {
  return <AppShell initialTab="inicio" frescura={await frescuraSecciones()} />;
}
