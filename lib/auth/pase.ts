// Copia de juanandres8000/jumplight → apps/web/lib/pase.ts. Si cambia allá, copiarla aquí.
/**
 * El "pase": así el panel (admin.jumplight.co) le dice a un producto "esta persona ya entró, ábrele sesión".
 *
 *   v1.<payload base64url>.<firma base64url>      firma = ECDSA P-256 / SHA-256 sobre "v1.<payload>"
 *   payload = { aud: id del producto, sub: correo, iat, exp }  (segundos Unix, vida de 60 s)
 *
 * Solo el panel tiene la llave privada. Los productos llevan la PÚBLICA en el código: no es secreta y
 * con ella no se pueden fabricar pases, así que un producto comprometido no abre los demás.
 * Este archivo se copia igual en cada producto. Protocolo completo: docs/ENTRADA-AUTOMATICA.md.
 */

export const VIDA_S = 60;
const TOLERANCIA_S = 30;
const ALGORITMO = { name: "ECDSA", namedCurve: "P-256" } as const;
const FIRMA = { name: "ECDSA", hash: "SHA-256" } as const;

/** Llave pública del panel. */
export const LLAVE_PANEL: JsonWebKey = {
  kty: "EC",
  crv: "P-256",
  x: "pL-ZmyxHB2D1iBsBk2mjA7e7PvzzEELwJIOYrIpFG2M",
  y: "tIW6HgiGZ61PcWevUiqLrywxJme5jREaoZ-peNQJ7y4",
};

export type Pase = { aud: string; sub: string; iat: number; exp: number };

const texto = new TextEncoder();

function aB64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deB64url(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** `privada`: llave PKCS8 en base64 (PASE_PRIVATE_KEY). Solo la usa el panel. */
export async function emitirPase(privada: string, aud: string, sub: string, ahora = Date.now()): Promise<string> {
  const der = deB64url(privada.trim().replace(/=+$/, ""));
  const llave = await crypto.subtle.importKey("pkcs8", der, ALGORITMO, false, ["sign"]);
  const iat = Math.floor(ahora / 1000);
  const datos: Pase = { aud, sub, iat, exp: iat + VIDA_S };
  const cuerpo = `v1.${aB64url(texto.encode(JSON.stringify(datos)))}`;
  return `${cuerpo}.${aB64url(new Uint8Array(await crypto.subtle.sign(FIRMA, llave, texto.encode(cuerpo))))}`;
}

/** Devuelve el correo si el pase es válido para `aud`; null en cualquier otro caso. */
export async function verificarPase(
  pase: unknown,
  aud: string,
  ahora = Date.now(),
  publica: JsonWebKey = LLAVE_PANEL,
): Promise<string | null> {
  if (typeof pase !== "string" || pase.length > 2000) return null;
  const [version, payload, firma, sobra] = pase.split(".");
  if (version !== "v1" || !payload || !firma || sobra !== undefined) return null;
  try {
    const llave = await crypto.subtle.importKey("jwk", publica, ALGORITMO, false, ["verify"]);
    if (!(await crypto.subtle.verify(FIRMA, llave, deB64url(firma), texto.encode(`v1.${payload}`)))) return null;
    const d = JSON.parse(new TextDecoder().decode(deB64url(payload))) as Partial<Pase>;
    const t = Math.floor(ahora / 1000);
    if (d.aud !== aud || typeof d.sub !== "string" || !d.sub) return null;
    if (!Number.isInteger(d.iat) || !Number.isInteger(d.exp)) return null;
    if (d.exp! < t || d.iat! > t + TOLERANCIA_S || d.exp! - d.iat! > VIDA_S) return null;
    return d.sub.toLowerCase();
  } catch {
    return null;
  }
}
