import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { connection } from 'next/server';
import { EnvolturaTema } from '@/components/Temporada';
import { hoyBogota, temaDe } from '@/lib/temporada';

/**
 * Layout de las pantallas de acceso JumpLight (/login y /auth/definir-contrasena).
 * Geist sólo vive aquí (paquete `geist`: Next 14.2
 * no trae Geist en next/font/google); el resto de la app sigue con
 * Inter/Fraunces del root layout.
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // La fecha se evalúa en cada petición, no al compilar: el look de temporada
  // se apaga solo el 1 de enero (lib/temporada.ts).
  await connection();
  return <EnvolturaTema tema={temaDe(hoyBogota())}><div className={`jl-login ${GeistSans.variable} ${GeistMono.variable}`}>{children}</div></EnvolturaTema>;
}
