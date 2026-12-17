/**
 * Look de temporada (navidad). PURO, sin BD ni React: lo leen los layouts en el
 * servidor (app/(app)/layout.tsx, app/(auth)/layout.tsx, app/(app)/cuenta/layout.tsx)
 * para poner `data-tema="navidad"` desde el primer HTML, sin parpadeo.
 *
 * Mismo patrón que Liberty Funding (src/lib/theme.ts): del 1 al 31 de diciembre,
 * hora de Colombia, todos ven la navidad; desde el 1 de enero vuelve el look
 * normal solo, sin desplegar nada. Los estilos viven en app/globals.css bajo
 * [data-tema="navidad"] y la decoración en public/navidad (los mismos SVG de Liberty).
 */

export type Tema = 'navidad';

const FECHA_BOGOTA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Hoy en Colombia, YYYY-MM-DD. */
export function hoyBogota(ahora: Date = new Date()): string {
  return FECHA_BOGOTA.format(ahora); // en-CA da YYYY-MM-DD
}

/** 'navidad' del 1 al 31 de diciembre (día en Colombia); null el resto del año. */
export function temaDe(dia: string): Tema | null {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(dia);
  if (!m) return null;
  return Number(m[1]) === 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31 ? 'navidad' : null;
}

/**
 * Chip junto al título: «Faltan N días para Navidad» hasta el 24, «¡Feliz
 * Navidad!» el 25 y «¡Feliz año nuevo!» del 26 al 31. null fuera de diciembre.
 */
export function chipTemporada(dia: string): string | null {
  if (temaDe(dia) !== 'navidad') return null;
  const d = Number(dia.slice(8, 10));
  if (d === 25) return '¡Feliz Navidad!';
  if (d > 25) return '¡Feliz año nuevo!';
  const faltan = 25 - d;
  return faltan === 1 ? 'Mañana es Navidad' : `Faltan ${faltan} días para Navidad`;
}
