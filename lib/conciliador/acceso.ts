import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Acceso temporal a la pestaña «Conciliador» mientras se construye
 * (repo aparte: conciliador-jotagro, ver su PLAN.md).
 *
 * Todos los usuarios ven la pestaña con el aviso «Construcción en proceso».
 * Sólo quien tenga la clave la abre. La clave se compara en el servidor; el
 * navegador nunca la recibe. Al acertar queda una cookie httpOnly con un HMAC
 * del id del usuario firmado con la clave: no sirve para otro usuario y deja de
 * servir si la clave cambia.
 *
 * La clave sale de CONCILIADOR_CLAVE (Vercel). Sin la variable, '1127'.
 * Es un candado de obra, no un control de seguridad: el módulo además exige la
 * sesión de Supabase como todo el tablero.
 */

export const COOKIE_ACCESO = 'conc_acceso';
export const DURACION_ACCESO_S = 60 * 60 * 12; // 12 h

const CLAVE_POR_DEFECTO = '1127';

export function claveConciliador(env: Record<string, string | undefined> = process.env): string {
  const c = env.CONCILIADOR_CLAVE?.trim();
  return c ? c : CLAVE_POR_DEFECTO;
}

function igualSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) {
    // Compara igual para no filtrar la longitud por tiempo.
    timingSafeEqual(ba, ba);
    return false;
  }
  return timingSafeEqual(ba, bb);
}

/** ¿La clave escrita es la correcta? Acepta espacios alrededor. */
export function claveValida(escrita: unknown, esperada: string): boolean {
  if (typeof escrita !== 'string') return false;
  const limpia = escrita.trim();
  if (limpia.length === 0 || limpia.length > 64) return false;
  return igualSeguro(limpia, esperada);
}

/** Valor de la cookie para este usuario. */
export function firmaAcceso(userId: string, clave: string): string {
  return createHmac('sha256', `conciliador:${clave}`).update(userId).digest('base64url');
}

/** ¿La cookie que trae el navegador abre el conciliador para este usuario? */
export function accesoVigente(cookie: string | undefined, userId: string, clave: string): boolean {
  if (!cookie || !userId) return false;
  return igualSeguro(cookie, firmaAcceso(userId, clave));
}
