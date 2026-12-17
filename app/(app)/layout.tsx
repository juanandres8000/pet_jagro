import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { UsuarioProvider } from '@/components/UsuarioContext';
import { InactivityGuard } from '@/components/inactivity-guard';
import { EnvolturaTema, TemporadaProvider } from '@/components/Temporada';
import { chipTemporada, hoyBogota, temaDe } from '@/lib/temporada';

/**
 * Layout de toda la app autenticada (/ y /pyg). El middleware ya bloquea sin
 * sesión; esto es la segunda barrera y además resuelve el usuario para el shell.
 */
/** Nombre para el saludo de Inicio, si la cuenta lo trae en sus metadatos. */
function nombreDe(meta: Record<string, unknown> | undefined): string | undefined {
  const v = meta?.full_name ?? meta?.name ?? meta?.nombre;
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Look de temporada (lib/temporada.ts): del 1 al 31 de diciembre, hora de Colombia.
  const hoy = hoyBogota();
  const tema = temaDe(hoy);

  return (
    <UsuarioProvider usuario={{ email: user.email ?? '', nombre: nombreDe(user.user_metadata) }}>
      <TemporadaProvider value={{ tema, chip: chipTemporada(hoy) }}>
        <EnvolturaTema tema={tema}>
          <InactivityGuard>{children}</InactivityGuard>
        </EnvolturaTema>
      </TemporadaProvider>
    </UsuarioProvider>
  );
}
