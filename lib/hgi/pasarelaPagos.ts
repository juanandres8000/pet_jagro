/**
 * Pasarela del Conciliador hacia HGINet: lee formas de pago, bancos e historial de pagos y, con el interruptor
 * HGI_PAGOS_ESCRITURA=1, crea pagos (DocumentosPagos/Crear). Usa la sesión compartida de esta app: el conciliador
 * nunca ve el token ni las credenciales, y no hay un segundo login que tumbe el de J Agro.
 * Se autentica con la cabecera x-conciliador-secreto (CONCILIADOR_HGI_SECRETO, Sensitive en Vercel).
 * Respuestas: 200 ok · 401/403 acceso · 400 petición mala · 422 HGI rechazó con certeza · 502/504 duda (pudo crearse).
 * Logs sin datos personales: solo texto fijo y estado HTTP.
 */
import { timingSafeEqual } from 'node:crypto';

export interface DepsPasarela {
  env: Record<string, string | undefined>;
  get: (recurso: string, metodo: string, params: Record<string, string>) => Promise<unknown>;
  post: (recurso: string, metodo: string, cuerpo: unknown) => Promise<{ status: number; data: unknown }>;
}

const json = (status: number, cuerpo: object) =>
  Response.json(cuerpo, { status, headers: { 'cache-control': 'no-store' } });
const mal = (status: number, codigo: string, extra: object = {}) => json(status, { ok: false, codigo, ...extra });

function autorizado(req: Request, env: DepsPasarela['env']): 'ok' | 'sin_config' | 'no' {
  const esperado = env.CONCILIADOR_HGI_SECRETO ?? '';
  if (esperado.length < 32) return 'sin_config';
  const dado = req.headers.get('x-conciliador-secreto') ?? '';
  const a = Buffer.from(dado);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b) ? 'ok' : 'no';
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const COD = /^(\*|[0-9A-Za-z]{1,10})$/;

/** Parámetros de consulta permitidos: nada más pasa a HGINet. */
function paramsConsulta(u: URL): Record<string, string> | null {
  const p = {
    codigo_transaccion: u.searchParams.get('codigo_transaccion') ?? '*',
    numero_documento: u.searchParams.get('numero_documento') ?? '*',
    tercero: u.searchParams.get('tercero') ?? '*',
    fecha_inicial: u.searchParams.get('fecha_inicial') ?? '',
    fecha_final: u.searchParams.get('fecha_final') ?? '',
    tipo_pago: '1', // solo cuentas por cobrar
  };
  if (!FECHA.test(p.fecha_inicial) || !FECHA.test(p.fecha_final)) return null;
  if (!COD.test(p.codigo_transaccion) || !/^(\*|\d{1,10})$/.test(p.numero_documento) || !/^(\*|\d{5,15})$/.test(p.tercero))
    return null;
  const dias = (Date.parse(p.fecha_final) - Date.parse(p.fecha_inicial)) / 86_400_000;
  if (!(dias >= 0 && dias <= 31)) return null;
  return p;
}

export async function pasarelaGet(req: Request, d: DepsPasarela): Promise<Response> {
  const a = autorizado(req, d.env);
  if (a !== 'ok') return mal(a === 'sin_config' ? 503 : 401, a === 'sin_config' ? 'sin_config' : 'acceso');
  const u = new URL(req.url);
  const op = u.searchParams.get('op');
  try {
    if (op === 'formas') return json(200, { ok: true, data: await d.get('FormasPago', 'Obtener', { codigo: '*' }) });
    if (op === 'bancos') return json(200, { ok: true, data: await d.get('Bancos', 'Obtener', { codigo_banco: '*' }) });
    if (op === 'historial' || op === 'detallado') {
      const p = paramsConsulta(u);
      if (!p) return mal(400, 'parametros');
      const metodo = op === 'historial' ? 'HistorialPagos' : 'ObtenerDetallado';
      return json(200, { ok: true, data: await d.get('DocumentosPagos', metodo, p) });
    }
    return mal(400, 'op');
  } catch {
    console.error('pasarela pagos: HGINet no respondió a una consulta');
    return mal(502, 'hgi');
  }
}

type Doc = Record<string, unknown>;
const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);

/** Forma mínima de un DocumentoPagos que se deja pasar. El conciliador ya validó a fondo; esto es la segunda puerta. */
export function documentoValido(doc: unknown, empresa: number): doc is Doc {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false;
  const x = doc as Doc;
  const det = x.PagoDetalle;
  const formas = x.PagoForma;
  return (
    x.Empresa === empresa &&
    typeof x.Transaccion === 'string' &&
    /^\d{2}$/.test(x.Transaccion) &&
    x.Documento === 0 &&
    typeof x.Tercero === 'string' &&
    /^\d{5,15}$/.test(x.Tercero) &&
    num(x.Recibido) &&
    (x.Recibido as number) > 0 &&
    x.Estado === 0 &&
    typeof x.Observaciones === 'string' &&
    x.Observaciones.startsWith('Conciliador ') &&
    Array.isArray(det) &&
    det.length >= 1 &&
    det.length <= 200 &&
    det.every((r) => r && typeof r === 'object' && (r as Doc).Tercero === x.Tercero && num((r as Doc).Pago)) &&
    Array.isArray(formas) &&
    formas.length >= 1 &&
    formas.length <= 5 &&
    formas.every((r) => r && typeof r === 'object' && num((r as Doc).Valor))
  );
}

export async function pasarelaPost(req: Request, d: DepsPasarela): Promise<Response> {
  const a = autorizado(req, d.env);
  if (a !== 'ok') return mal(a === 'sin_config' ? 503 : 401, a === 'sin_config' ? 'sin_config' : 'acceso');
  if (d.env.HGI_PAGOS_ESCRITURA !== '1') return mal(403, 'escritura_apagada');
  const empresa = Number(d.env.HGI_COD_EMPRESA);
  const texto = await req.text();
  if (texto.length > 128 * 1024) return mal(413, 'tamano');
  let c: { op?: unknown; documento?: unknown };
  try {
    c = JSON.parse(texto) as typeof c;
  } catch {
    return mal(400, 'json');
  }
  if (c?.op !== 'crear' || !documentoValido(c.documento, empresa)) return mal(400, 'forma');
  let r: { status: number; data: unknown };
  try {
    r = await d.post('DocumentosPagos', 'Crear', [c.documento]);
  } catch {
    // Red caída o tiempo agotado: el pago pudo quedar creado. El conciliador lo busca antes de reintentar.
    console.error('pasarela pagos: sin respuesta de HGINet al crear');
    return mal(504, 'duda');
  }
  if (r.status >= 500 || r.status === 408) {
    console.error('pasarela pagos: HGINet falló al crear', r.status);
    return mal(502, 'duda');
  }
  const primero = Array.isArray(r.data) ? (r.data[0] as Doc | undefined) : undefined;
  const err = (primero?.Error ?? (r.data as Doc | null)?.Error) as Doc | undefined;
  if (r.status >= 400 || err) {
    console.error('pasarela pagos: HGINet rechazó un pago', r.status);
    return mal(422, 'rechazo', { mensaje: typeof err?.Mensaje === 'string' ? err.Mensaje.slice(0, 300) : null });
  }
  if (!primero || !num(primero.Documento) || (primero.Documento as number) <= 0) {
    console.error('pasarela pagos: HGINet respondió sin número de documento');
    return mal(502, 'duda');
  }
  return json(200, { ok: true, data: r.data });
}
