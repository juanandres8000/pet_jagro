import { readToken, writeToken, clearToken, type StoredToken } from './tokenStore';

/**
 * Cliente de la API de HGINet (ApiRest) para J Agro.
 *
 * Contrato (validado, no re-descubrir):
 *  - Auth:  GET {BASE}/Api/Autenticar/?usuario=&clave=&cod_compania=&cod_empresa=
 *           → { JwtToken, PasswordExpiration, Error }
 *  - Datos: GET {BASE}/Api/{Recurso}/{Metodo}/   con header Authorization: Bearer {JwtToken}
 *
 * Reglas NO obvias:
 *  - Rutas case-sensitive: /Api/ con A mayúscula. /api/ NO emite token.
 *  - HGINet permite UN SOLO token vigente por usuario. Re-autenticar con uno
 *    vigente devuelve Error "El Token aún se encuentra vigente...". Por eso el
 *    token se comparte vía Neon (ver tokenStore) y se reusa hasta vencer.
 *  - HGINet responde 200 incluso en errores lógicos: el fallo viene en un
 *    objeto { Error: { Codigo, Mensaje, Fecha } } dentro del body.
 */

const AUTH_TIMEOUT_MS = 10_000;
const REQ_TIMEOUT_MS = 15_000;
/**
 * Tope para descargar el CUERPO una vez llegaron las cabeceras. Aparte del de
 * cabeceras porque respuestas legítimas tardan más en bajar que en empezar
 * (Productos/Obtener > 15 s). Muy por debajo del maxDuration de 300 s del cron.
 */
const BODY_TIMEOUT_MS = 120_000;
// Margen de seguridad: si al token le quedan menos de esto, lo renovamos.
const EXPIRY_SKEW_MS = 5 * 60 * 1000;

// ---- Tipos ----

interface HgiErrorPayload {
  Codigo?: number;
  Mensaje?: string;
  Fecha?: string;
}

/** Excepción tipada para errores devueltos por HGINet. */
export class HgiError extends Error {
  readonly codigo?: number;
  readonly fecha?: string;
  readonly httpStatus?: number;

  constructor(payload: HgiErrorPayload, httpStatus?: number) {
    super(payload.Mensaje || 'Error de HGINet');
    this.name = 'HgiError';
    this.codigo = payload.Codigo;
    this.fecha = payload.Fecha;
    this.httpStatus = httpStatus;
  }
}

interface AutenticacionRespuesta {
  JwtToken: string | null;
  PasswordExpiration?: string;
  Error?: HgiErrorPayload | null;
}

// ---- Config desde entorno (nunca hardcodear) ----

interface HgiConfig {
  baseUrl: string;
  usuario: string;
  clave: string;
  codCompania: string;
  codEmpresa: string;
}

function getConfig(): HgiConfig {
  const raw: Record<keyof HgiConfig, string | undefined> = {
    baseUrl: process.env.HGI_BASE_URL,
    usuario: process.env.HGI_USUARIO,
    clave: process.env.HGI_CLAVE,
    codCompania: process.env.HGI_COD_COMPANIA,
    codEmpresa: process.env.HGI_COD_EMPRESA,
  };
  for (const [k, v] of Object.entries(raw)) {
    if (!v) throw new Error(`Falta variable de entorno HGI para "${k}"`);
  }
  return {
    // baseUrl sin slash final para concatenar rutas de forma predecible.
    baseUrl: raw.baseUrl!.replace(/\/+$/, ''),
    usuario: raw.usuario!,
    clave: raw.clave!,
    codCompania: raw.codCompania!,
    codEmpresa: raw.codEmpresa!,
  };
}

// ---- Utilidades ----

// Colombia es UTC-5 permanente (sin horario de verano).
const HGI_TZ_OFFSET = '-05:00';
// Cotas de cordura para PasswordExpiration.
const FALLBACK_TTL_MS = 15 * 60 * 1000; // si no parsea
const MAX_TTL_MS = 12 * 60 * 60 * 1000; // techo defensivo
const MIN_TTL_MS = 60 * 1000; // piso

/**
 * Determina hasta cuándo confiar en el token, a partir de PasswordExpiration.
 *
 * PasswordExpiration es la vida de sesión que declara HGINet (varía: visto +20min
 * y +2h). Es la fuente correcta — el claim `exp` del JWT sobreestima (~5.8h) y no
 * refleja el rechazo real. Viene SIN zona horaria, en hora de Colombia (UTC-5).
 *
 * IMPORTANTE: no se acorta artificialmente. Acortarlo provocaba que nuestro reloj
 * marcara "vencido" mientras HGINet aún lo tenía vigente → re-auth → candado →
 * deadlock. El path de 401 (re-auth + reintento) cubre el caso de muerte temprana.
 */
function tokenExpiry(passwordExpiration?: string): Date {
  const now = Date.now();
  if (passwordExpiration) {
    const clean = passwordExpiration.replace(/(\.\d{3})\d+$/, '$1');
    const pwMs = Date.parse(`${clean}${HGI_TZ_OFFSET}`);
    if (Number.isFinite(pwMs) && pwMs > now) {
      // Acotar a [now+1min, now+12h] por defensa ante valores absurdos.
      return new Date(Math.min(pwMs, now + MAX_TTL_MS));
    }
  }
  return new Date(now + Math.max(FALLBACK_TTL_MS, MIN_TTL_MS));
}

/** Enmascara usuario/clave de una URL antes de loguear (la clave va en query). */
function maskAuthUrl(url: string): string {
  return url
    .replace(/(usuario=)[^&]*/i, '$1***')
    .replace(/(clave=)[^&]*/i, '$1***');
}

/**
 * Loguea el error que reportó HGINet y devuelve la excepción tipada para tirarla.
 * El log es imprescindible: el mensaje acaba en el body de un 502 y Vercel no
 * loguea response bodies, así que era la información que faltaba para diagnosticar.
 */
function logAndBuildHgiError(
  payload: HgiErrorPayload,
  httpStatus: number,
  recurso: string,
  metodo: string,
): HgiError {
  console.error(
    `[hgi] ${recurso}/${metodo} → error de HGINet (HTTP ${httpStatus}) ` +
      `codigo=${payload.Codigo ?? '?'} fecha=${payload.Fecha ?? '?'}: ${payload.Mensaje ?? '(sin mensaje)'}`,
  );
  return new HgiError(payload, httpStatus);
}

function isHgiErrorPayload(x: unknown): x is HgiErrorPayload {
  return (
    !!x &&
    typeof x === 'object' &&
    ('Codigo' in x || 'Mensaje' in x) &&
    typeof (x as HgiErrorPayload).Mensaje !== 'undefined'
  );
}

interface Respuesta {
  status: number;
  ok: boolean;
  /** Cuerpo completo, leído dentro del mismo timeout. */
  body: string;
}

/**
 * GET con timeout en las dos fases: `timeoutMs` hasta las cabeceras y
 * BODY_TIMEOUT_MS para descargar el cuerpo.
 *
 * Antes el timer se limpiaba en cuanto llegaban las cabeceras y `res.json()` /
 * `res.text()` quedaban sin límite: si HGINet mandaba cabeceras y se quedaba
 * callado, la lectura del cuerpo esperaba hasta el maxDuration del cron.
 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Respuesta> {
  const ctrl = new AbortController();
  let timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // cache: 'no-store' obligatorio: Next.js cachea fetch por defecto. Sin esto,
    // las respuestas de HGINet (auth y datos) se servirían obsoletas.
    const res = await fetch(url, { ...init, cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    // El mismo signal aborta también la lectura del stream del cuerpo.
    timer = setTimeout(() => ctrl.abort(), BODY_TIMEOUT_MS);
    const body = await res.text();
    return { status: res.status, ok: res.ok, body };
  } finally {
    clearTimeout(timer);
  }
}

// ---- L1: caché en memoria dentro del mismo lambda ----
let memoryToken: StoredToken | null = null;

function memValid(): StoredToken | null {
  if (memoryToken && memoryToken.expiresAt.getTime() - Date.now() > EXPIRY_SKEW_MS) {
    return memoryToken;
  }
  return null;
}

// ---- Autenticación ----

/**
 * Llama a /Api/Autenticar y guarda el token en Neon + memoria.
 * Devuelve el token nuevo, o null si HGINet rechazó por candado de token vigente.
 */
async function authenticate(): Promise<StoredToken | null> {
  const cfg = getConfig();
  const qs = new URLSearchParams({
    usuario: cfg.usuario,
    clave: cfg.clave,
    cod_compania: cfg.codCompania,
    cod_empresa: cfg.codEmpresa,
  }).toString();
  // Ruta case-sensitive: /Api/ con mayúscula.
  const url = `${cfg.baseUrl}/Api/Autenticar/?${qs}`;

  let res: Respuesta;
  try {
    res = await fetchWithTimeout(url, { method: 'GET', headers: { Accept: 'application/json' } }, AUTH_TIMEOUT_MS);
  } catch (err) {
    // Nunca logueamos la URL completa (la clave va en query string).
    console.error(`[hgi] fallo de red en Autenticar ${maskAuthUrl(url)}:`, (err as Error).message);
    throw new Error('No se pudo contactar a HGINet para autenticar');
  }

  let data: AutenticacionRespuesta | null = null;
  try {
    data = JSON.parse(res.body) as AutenticacionRespuesta;
  } catch {
    data = null;
  }

  if (data?.JwtToken) {
    const jwt = data.JwtToken;
    const expiresAt = tokenExpiry(data.PasswordExpiration);
    await writeToken(jwt, expiresAt);
    memoryToken = { jwt, expiresAt };
    return memoryToken;
  }

  // Candado: otra invocación ya tiene un token vigente.
  const mensaje = data?.Error?.Mensaje || '';
  if (/token a[uú]n se encuentra vigente/i.test(mensaje)) {
    return null;
  }

  // Otro error (credenciales, licencia, compañía...).
  if (data?.Error) throw new HgiError(data.Error, res.status);
  throw new Error(`Autenticación HGINet inesperada (HTTP ${res.status})`);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Invalida el token que ESTE lambda acabó de usar, vía compare-and-swap.
 *
 * Siempre limpia la caché L1 (nuestro JWT dejó de valer, sea quien sea el dueño
 * de la fila), pero la fila compartida sólo se toca si sigue conteniendo ese
 * mismo JWT — ver clearToken(). Cuando el CAS no afecta filas significa que otro
 * lambda ya rotó el token: el reintento leerá el nuevo desde el store y saldrá
 * adelante. Ese caso se loguea explícitamente porque es el bug que veníamos
 * persiguiendo: borrar el token ajeno dejaba el store vacío con HGINet aún
 * reteniendo el vigente, y nadie podía autenticar hasta que expirara.
 */
async function invalidateUsedToken(usedJwt: string, motivo: string): Promise<void> {
  memoryToken = null;
  const invalidado = await clearToken(usedJwt);
  if (invalidado) {
    console.warn(`[hgi] ${motivo}: token invalidado (CAS ok), se re-autentica y reintenta`);
  } else {
    console.warn(`[hgi] ${motivo}: token ya rotado por otro lambda, no se invalida`);
  }
}

/** Obtención/renovación en vuelo, compartida por las llamadas concurrentes. */
let enVuelo: Promise<string> | null = null;

/**
 * Devuelve un JWT válido, renovándolo si hace falta.
 * Orden: L1 memoria → Neon → autenticar (con manejo del candado).
 *
 * Single-flight: si ya hay una obtención en curso, se espera ESA en vez de
 * lanzar otra. Los builders llaman a HGINet en paralelo; cuando el token entra
 * en los últimos EXPIRY_SKEW_MS, la L1 deja de servirlo y cada llamada iba a
 * Postgres y a /Api/Autenticar a la vez — la lectura concurrente sobre la
 * conexión única del pooler colgaba el cron hasta el timeout de 300 s.
 */
export function getValidToken(): Promise<string> {
  const mem = memValid();
  if (mem) return Promise.resolve(mem.jwt);
  if (!enVuelo) {
    enVuelo = obtenerToken().finally(() => {
      enVuelo = null;
    });
  }
  return enVuelo;
}

async function obtenerToken(): Promise<string> {
  // a) L1 en memoria (otra llamada pudo renovarlo mientras se esperaba)
  const mem = memValid();
  if (mem) return mem.jwt;

  // a) Neon
  const cached = await readToken();
  if (cached && cached.expiresAt.getTime() - Date.now() > EXPIRY_SKEW_MS) {
    memoryToken = cached;
    return cached.jwt;
  }

  // b) Renovar
  const fresh = await authenticate();
  if (fresh) return fresh.jwt;

  // c) Candado: HGINet dice que hay un token vigente y rehúsa emitir otro.
  //    El token que tenemos cacheado ES ese vigente (o uno que otra invocación
  //    acaba de escribir). Lo usamos AUNQUE nuestro reloj lo crea vencido: HGINet
  //    afirma que sigue válido, y si estuviera muerto el path de 401 lo recupera.
  //    Solo gateamos en que exista un JWT (no en su expiración local).
  const reread = await readToken();
  if (reread) {
    memoryToken = reread;
    return reread.jwt;
  }

  // Esperar 1s y reintentar la relectura una vez (carrera entre lambdas).
  await sleep(1000);
  const retry = await readToken();
  if (retry) {
    memoryToken = retry;
    return retry.jwt;
  }

  throw new Error(
    'HGINet reporta un token vigente para el usuario pero no está en caché (Neon). ' +
      'Otro sistema retiene el token; esperar a que expire o liberarlo.',
  );
}

// ---- Llamadas a recursos ----

export interface HgiGetParams {
  [key: string]: string | number | boolean | undefined;
}

/**
 * GET genérico a un recurso de HGINet.
 * Construye {BASE}/Api/{recurso}/{metodo}/ (case-sensitive) con query params,
 * adjunta el Bearer, detecta el objeto Error de HGINet y reintenta una vez ante
 * token caducado: 401, o 400 con cuerpo vacío (otra cara del mismo fallo).
 */
export async function hgiGet<T = unknown>(
  recurso: string,
  metodo: string,
  params: HgiGetParams = {},
  opts: { timeoutMs?: number } = {},
): Promise<T> {
  return hgiGetInternal<T>(recurso, metodo, params, false, opts.timeoutMs ?? REQ_TIMEOUT_MS);
}

async function hgiGetInternal<T>(
  recurso: string,
  metodo: string,
  params: HgiGetParams,
  isRetry: boolean,
  timeoutMs: number = REQ_TIMEOUT_MS,
): Promise<T> {
  const cfg = getConfig();
  const token = await getValidToken();

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) qs.append(k, String(v));
  }
  const query = qs.toString();
  // Ruta case-sensitive con /Api/ y barra final.
  const url = `${cfg.baseUrl}/Api/${recurso}/${metodo}/${query ? `?${query}` : ''}`;

  let res: Respuesta;
  try {
    res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } },
      timeoutMs,
    );
  } catch (err) {
    console.error(`[hgi] fallo de red en ${recurso}/${metodo}:`, (err as Error).message);
    throw new Error(`No se pudo contactar a HGINet (${recurso}/${metodo})`);
  }

  // Token expiró server-side: invalidar caché, re-autenticar y reintentar UNA vez.
  if (res.status === 401 && !isRetry) {
    await invalidateUsedToken(token, `401 en ${recurso}/${metodo}`);
    return hgiGetInternal<T>(recurso, metodo, params, true, timeoutMs);
  }

  // Se lee el cuerpo como texto (una sola vez) para distinguir dos clases de 400:
  // el de token caducado y el de error real.
  const rawBody = res.body;

  // HGINet responde 400 con CUERPO VACÍO cuando el token caducó server-side
  // (síntoma distinto del 401, pero misma causa: el token dejó de valer). Se le
  // da el mismo trato que al 401: invalidar caché, re-autenticar y reintentar UNA
  // vez. Un 400 CON cuerpo (objeto de error de HGINet) es un fallo genuino y NO
  // entra aquí: cae al manejo normal de más abajo.
  if (res.status === 400 && rawBody.trim() === '' && !isRetry) {
    await invalidateUsedToken(token, `400 de cuerpo vacío en ${recurso}/${metodo}`);
    return hgiGetInternal<T>(recurso, metodo, params, true, timeoutMs);
  }

  let data: unknown = null;
  if (rawBody) {
    try {
      data = JSON.parse(rawBody);
    } catch {
      data = null;
    }
  }

  // Error lógico de HGINet (viene con HTTP 200 y objeto Error).
  // HGINet marca sus errores con $type "...Error.Error..." y/o un campo Error anidado.
  //
  // El mensaje se loguea ANTES de tirar: la excepción termina serializada en el
  // body del 502 de /api/hgi/refresh, y Vercel no loguea bodies de respuesta —
  // así que sin esta línea la razón real del fallo era invisible en los logs.
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as { Error?: unknown; $type?: unknown };
    if (isHgiErrorPayload(obj.Error)) {
      throw logAndBuildHgiError(obj.Error, res.status, recurso, metodo);
    }
    if (typeof obj.$type === 'string' && /\.Error\.Error/.test(obj.$type) && isHgiErrorPayload(obj)) {
      throw logAndBuildHgiError(obj as HgiErrorPayload, res.status, recurso, metodo);
    }
  }

  if (!res.ok) {
    // Cuerpo acotado: basta para identificar el fallo sin volcar payloads enteros.
    console.error(
      `[hgi] ${recurso}/${metodo} devolvió HTTP ${res.status}. Cuerpo: ${rawBody.slice(0, 500) || '(vacío)'}`,
    );
    throw new Error(`HGINet ${recurso}/${metodo} devolvió HTTP ${res.status}`);
  }

  return data as T;
}

// ---- Escritura ----

/** Respuesta de un POST a HGINet: el estado HTTP y el JSON tal cual (o null si no era JSON). */
export interface HgiPostRespuesta {
  status: number;
  data: unknown;
}

/**
 * POST a un recurso de HGINet con la misma sesión compartida que usa hgiGet.
 * Reintenta UNA vez solo si HGINet dijo que el token no vale (401 o 400 vacío): en ese caso no procesó nada.
 * Un fallo de red o un tiempo agotado NO se reintenta: el documento pudo quedar creado y lo decide quien llama.
 */
export async function hgiPost(
  recurso: string,
  metodo: string,
  cuerpo: unknown,
  opts: { timeoutMs?: number; isRetry?: boolean } = {},
): Promise<HgiPostRespuesta> {
  const cfg = getConfig();
  const token = await getValidToken();
  const url = `${cfg.baseUrl}/Api/${recurso}/${metodo}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
    },
    opts.timeoutMs ?? REQ_TIMEOUT_MS,
  );
  if (!opts.isRetry && (res.status === 401 || (res.status === 400 && res.body.trim() === ''))) {
    await invalidateUsedToken(token, `${res.status} en POST ${recurso}/${metodo}`);
    return hgiPost(recurso, metodo, cuerpo, { ...opts, isRetry: true });
  }
  let data: unknown = null;
  try {
    data = res.body ? JSON.parse(res.body) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data };
}
