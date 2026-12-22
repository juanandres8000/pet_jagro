/**
 * Disponibilidad por canal (docs/DISPONIBILIDAD.md): qué puede ofrecer Jotagro a
 * las tiendas de Kanu y Tierragro. Funciones PURAS (sin BD): las lecturas viven
 * en ./leer.ts y los tests en tests/disponibilidad.test.ts.
 *
 * Fuentes, todas ya en Supabase (no hay llamadas nuevas a HGINet):
 *  - existencia por bodega: rot_saldo (la foto del cron de rotación)
 *  - vencimientos: rot_lote (la MISMA foto, por lote)
 *  - precio y código de barras: snapshot `catalog` (Productos/Obtener)
 *  - nombre y proveedor: rot_producto, con el catálogo como respaldo del nombre
 *
 * Reglas de Jotagro (Mariana, 22-dic-2026), que son los defaults:
 *  - Precio 2 para todos los canales (LISTA_PRECIO_DEFAULT).
 *  - Sólo la bodega 01 cuenta como vendible (BODEGAS_VENDIBLES_DEFAULT).
 *  - Negativo en la 01 = no hay, aunque otra bodega tenga: max(0, saldo de la 01),
 *    sin compensar con otras bodegas (sale solo al elegir sólo la 01).
 *  - Las unidades de lotes vencidos no cuentan como disponibles.
 * Bodegas y lista siguen siendo parámetros para uso interno (`?bodegas=todas`).
 */

/** Precio 2 para todos los canales (Jotagro, 22-dic-2026). */
export const LISTA_PRECIO_DEFAULT = 2;
/** Sólo la bodega 01 es vendible (Jotagro, 22-dic-2026). null = todas. */
export const BODEGAS_VENDIBLES_DEFAULT: string[] | null = ['01'];
export const LISTAS_PRECIO = [1, 2, 3, 4, 5, 6, 7, 8] as const;
/** Listas que se ofrecen en la vista: en HGI sólo existen la 1 y la 2 (3–8 vacías). */
export const LISTAS_OFRECIDAS = [1, 2] as const;
/**
 * Códigos de sistema de HGI que no son productos ("PRODUCTO IVA 19" / "IVA 5"):
 * la rotación los deja (HGI los incluye en su informe), pero a una tienda no se ofrecen.
 */
export const CODIGOS_NO_VENDIBLES = new Set(['999999980', '999999981']);

/** Nombres conocidos de bodega (los mismos de la Rotación). */
export const NOMBRE_BODEGA: Record<string, string> = {
  '01': 'Bodega 01 · Medellín',
  '02': 'Bodega 02 · Oriente',
  '03': 'Bodega 03 · Insumos',
  '0': 'Bodega 0 · Temporal remisiones',
};

export interface SaldoBodega {
  bodega: string;
  codigo_producto: string;
  cantidad: number;
}

export interface LoteDisp {
  bodega: string;
  codigo_producto: string;
  cantidad: number;
  vencimiento: string | null; // YYYY-MM-DD
  sin_lote: boolean;
}

/** Lo que se lee de cada producto del snapshot `catalog` (ProductoDTO). */
export interface ProductoCatalogo {
  id: string;
  name: string;
  price: number;
  barcode: string;
  precios?: number[];
  tieneEan?: boolean;
}

export interface InfoProductoDisp {
  nombre: string;
  nombreProveedor: string;
}

export interface OpcionesDisp {
  /** Bodegas que cuentan (null = todas). */
  bodegas: string[] | null;
  /** Lista de precio 1..8. */
  lista: number;
  /** Hoy en Colombia, YYYY-MM-DD: un lote que vence hoy aún no está vencido. */
  hoy: string;
  /** Sólo productos con unidades disponibles > 0. */
  soloConStock: boolean;
}

export interface FilaDisp {
  codigo: string;
  nombre: string;
  proveedor: string;
  codigoBarras: string;
  /** false si HGINet no tiene EAN y el código de barras es el alterno o el interno. */
  codigoBarrasReal: boolean;
  /** null si el producto no está en el catálogo o la lista no está disponible. */
  precio: number | null;
  /** max(0, Σ saldo de las bodegas elegidas − unidades vencidas). */
  disponibles: number;
  /** Σ saldo tal cual viene de HGI (puede ser negativo). */
  saldo: number;
  porBodega: Record<string, number>;
  /** Bodegas elegidas con saldo negativo en HGI. */
  bodegasNegativas: string[];
  /** Vencimiento más próximo entre los lotes reales con saldo > 0 aún no vencidos. */
  vencimientoProximo: string | null;
  /** Unidades en lotes ya vencidos (vencimiento < hoy). Ya están restadas de `disponibles`. */
  unidadesVencidas: number;
}

export interface ResumenDisp {
  productos: number;
  unidades: number;
  conSaldoNegativo: number;
  sinCodigoBarrasReal: number;
  sinPrecio: number;
  conLotesVencidos: number;
  /** (bodega, producto) con saldo negativo en las bodegas elegidas, se muestren o no. */
  saldosNegativosBodega: number;
}

export interface ResultadoDisp {
  filas: FilaDisp[];
  resumen: ResumenDisp;
  /** Listas que el snapshot de catálogo trae (sólo [1] si es anterior a `precios`). */
  listasDisponibles: number[];
}

/** Precio de la lista `lista` (1..8) o null si el snapshot no la trae. */
export function precioDeLista(p: ProductoCatalogo | undefined, lista: number): number | null {
  if (!p) return null;
  if (Array.isArray(p.precios) && p.precios.length >= lista) {
    const v = Number(p.precios[lista - 1]);
    return Number.isFinite(v) ? v : null;
  }
  // Snapshot anterior a `precios`: `price` es la lista 1 (lib/hgi/catalog.ts).
  return lista === 1 ? p.price : null;
}

export function listasDelCatalogo(catalogo: ProductoCatalogo[]): number[] {
  return catalogo.some((p) => Array.isArray(p.precios) && p.precios.length === 8) ? [...LISTAS_PRECIO] : [1];
}

export function armarDisponibilidad(
  saldos: SaldoBodega[],
  lotes: LoteDisp[],
  catalogo: ProductoCatalogo[],
  info: Map<string, InfoProductoDisp>,
  o: OpcionesDisp,
): ResultadoDisp {
  const cuenta = (b: string) => o.bodegas === null || o.bodegas.includes(b);
  const cat = new Map(catalogo.map((p) => [String(p.id), p]));

  const porProducto = new Map<string, Record<string, number>>();
  for (const s of saldos) {
    if (!cuenta(s.bodega)) continue;
    const pb = porProducto.get(s.codigo_producto) ?? {};
    pb[s.bodega] = (pb[s.bodega] ?? 0) + Number(s.cantidad);
    porProducto.set(s.codigo_producto, pb);
  }

  const venc = new Map<string, { proximo: string | null; vencidas: number }>();
  for (const l of lotes) {
    if (l.sin_lote || !l.vencimiento || !(l.cantidad > 0) || !cuenta(l.bodega)) continue;
    const v = venc.get(l.codigo_producto) ?? { proximo: null, vencidas: 0 };
    if (l.vencimiento < o.hoy) v.vencidas += l.cantidad;
    else if (v.proximo === null || l.vencimiento < v.proximo) v.proximo = l.vencimiento;
    venc.set(l.codigo_producto, v);
  }

  const filas: FilaDisp[] = [];
  for (const [codigo, porBodega] of porProducto) {
    if (CODIGOS_NO_VENDIBLES.has(codigo)) continue;
    const saldo = Object.values(porBodega).reduce((a, b) => a + b, 0);
    const v = venc.get(codigo);
    // Lo vencido no se vende: se resta, con tope en el saldo (nunca da negativo).
    const disponibles = Math.max(0, saldo - (v?.vencidas ?? 0));
    if (o.soloConStock && disponibles <= 0) continue;
    const p = cat.get(codigo);
    const i = info.get(codigo);
    const codigoBarras = p?.barcode ?? '';
    filas.push({
      codigo,
      nombre: i?.nombre || p?.name || codigo,
      proveedor: i?.nombreProveedor ?? '',
      codigoBarras,
      codigoBarrasReal: p ? (p.tieneEan ?? (codigoBarras !== '' && codigoBarras !== codigo)) : false,
      precio: precioDeLista(p, o.lista),
      disponibles,
      saldo,
      porBodega,
      bodegasNegativas: Object.keys(porBodega).filter((b) => porBodega[b] < 0).sort(),
      vencimientoProximo: v?.proximo ?? null,
      unidadesVencidas: v?.vencidas ?? 0,
    });
  }
  filas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.codigo.localeCompare(b.codigo));

  const resumen: ResumenDisp = {
    productos: filas.length,
    unidades: filas.reduce((a, f) => a + f.disponibles, 0),
    conSaldoNegativo: filas.filter((f) => f.saldo < 0 || f.bodegasNegativas.length > 0).length,
    sinCodigoBarrasReal: filas.filter((f) => !f.codigoBarrasReal).length,
    sinPrecio: filas.filter((f) => f.precio === null || f.precio <= 0).length,
    conLotesVencidos: filas.filter((f) => f.unidadesVencidas > 0).length,
    saldosNegativosBodega: [...porProducto.values()].reduce((a, pb) => a + Object.values(pb).filter((q) => q < 0).length, 0),
  };
  return { filas, resumen, listasDisponibles: listasDelCatalogo(catalogo) };
}

const celda = (v: string | number) => {
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * CSV para Excel en español: separador `;`, BOM UTF-8 y enteros sin separador de
 * miles (Excel es-CO toma la coma como decimal).
 */
export function aCsv(filas: FilaDisp[], lista: number): string {
  const enc = [
    'Código', 'Producto', 'Código de barras', 'Código de barras real', `Precio lista ${lista}`,
    'Unidades disponibles', 'Vencimiento más cercano', 'Unidades vencidas (no incluidas)', 'Proveedor',
  ];
  const lineas = filas.map((f) =>
    [
      f.codigo, f.nombre, f.codigoBarras, f.codigoBarrasReal ? 'Sí' : 'No', f.precio === null ? '' : Math.round(f.precio),
      Math.round(f.disponibles), f.vencimientoProximo ?? '', Math.round(f.unidadesVencidas), f.proveedor,
    ].map(celda).join(';'),
  );
  return '\uFEFF' + [enc.map(celda).join(';'), ...lineas].join('\r\n') + '\r\n';
}

export type Parametros = { bodegas: string[] | null; lista: number; soloConStock: boolean; formato: 'json' | 'csv' };

/** ?bodegas=01,02 | todas (sin parámetro = la 01) · ?lista=1..8 (sin parámetro = 2) · ?todos=1 · ?formato=csv */
export function validarParametros(url: URL): { ok: true; p: Parametros } | { ok: false; mensaje: string } {
  const b = (url.searchParams.get('bodegas') ?? '').trim();
  // `todas` es explícito (null) y distinto del default: con default ['01'], confundirlos
  // haría que «todas las bodegas» devolviera sólo la 01 sin avisar.
  let bodegas: string[] | null = b === 'todas' ? null : BODEGAS_VENDIBLES_DEFAULT;
  if (b && b !== 'todas') {
    bodegas = b.split(',').map((x) => x.trim()).filter(Boolean);
    if (!bodegas.length || bodegas.some((x) => !/^\d{1,3}$/.test(x))) return { ok: false, mensaje: 'bodegas inválidas' };
  }
  const l = url.searchParams.get('lista');
  const lista = l === null || l === '' ? LISTA_PRECIO_DEFAULT : Number(l);
  if (!LISTAS_PRECIO.includes(lista as (typeof LISTAS_PRECIO)[number])) return { ok: false, mensaje: 'lista debe ser de 1 a 8' };
  const f = url.searchParams.get('formato') ?? 'json';
  if (f !== 'json' && f !== 'csv') return { ok: false, mensaje: 'formato debe ser json o csv' };
  return { ok: true, p: { bodegas, lista, soloConStock: url.searchParams.get('todos') !== '1', formato: f } };
}

/** Hoy en Colombia (UTC-5 permanente). */
export const hoyColombia = (ahora = Date.now()) => new Date(ahora - 5 * 3_600_000).toISOString().slice(0, 10);
