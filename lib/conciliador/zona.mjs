/**
 * Multi-zona del Conciliador (L39 del plan del conciliador). El conciliador es otra app de Next con
 * basePath «/conciliador»; esta app reescribe /conciliador y /conciliador/:path* hacia ella, así todo vive
 * en el mismo dominio y la sesión de Supabase (cookies) se comparte sin volver a iniciar sesión.
 *
 * Mientras CONCILIADOR_URL no esté definida (o no sea válida), no hay reescritura y la pestaña
 * sigue mostrando solo el aviso de obra. JS plano para poder importarlo desde next.config.mjs.
 */

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string | null} origen del conciliador sin barra final, o null si no hay zona.
 */
export function urlZona(env = process.env) {
  const raw = (env.CONCILIADOR_URL ?? '').trim();
  if (!raw) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  const produccion = env.NODE_ENV === 'production' && env.VERCEL_ENV === 'production';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local && !produccion)) return null;
  if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return null;
  return u.origin;
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ source: string; destination: string }[]}
 */
export function rewritesConciliador(env = process.env) {
  const origen = urlZona(env);
  if (!origen) return [];
  return [
    { source: '/conciliador', destination: `${origen}/conciliador` },
    { source: '/conciliador/:path*', destination: `${origen}/conciliador/:path*` },
  ];
}
