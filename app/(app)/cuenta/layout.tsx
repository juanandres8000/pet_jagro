import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { connection } from 'next/server';
import { EnvolturaTema } from '@/components/Temporada';
import { hoyBogota, temaDe } from '@/lib/temporada';

/**
 * Pantallas de cuenta (/cuenta/*) con el mismo look JumpLight que el login:
 * scope .jl-login + Geist, igual que app/(auth)/layout.tsx. Viven en (app), no
 * en (auth), para heredar la sesión obligatoria y el cierre por inactividad.
 */
export default async function CuentaLayout({ children }: { children: React.ReactNode }) {
  // La fecha se evalúa en cada petición, no al compilar: el look de temporada
  // se apaga solo el 1 de enero (lib/temporada.ts).
  await connection();
  return <EnvolturaTema tema={temaDe(hoyBogota())}><div className={`jl-login ${GeistSans.variable} ${GeistMono.variable}`}>{children}</div></EnvolturaTema>;
}
