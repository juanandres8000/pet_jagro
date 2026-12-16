import { getSql as getDb } from '../../pg';
import { readSnapshot } from '../snapshotStore';
import { readProductos, verificarTablasRot } from '../rotacion/store';
import {
  armarDisponibilidad,
  hoyColombia,
  NOMBRE_BODEGA,
  type LoteDisp,
  type Parametros,
  type ProductoCatalogo,
  type ResultadoDisp,
  type SaldoBodega,
} from './armar';

/**
 * Lecturas de la Disponibilidad por canal. SÓLO LEE de Supabase, en serie (como
 * el resto de stores, por la cola de lib/pg.ts): nunca llama a HGINet ni
 * reconstruye el catálogo. Si el snapshot está viejo se usa igual y la vista
 * muestra su fecha; lo refresca el cron de siempre.
 */

const n = (v: unknown) => Number(v ?? 0);
const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

export interface InformeDisp extends ResultadoDisp {
  bodegas: Array<{ id: string; nombre: string }>;
  bodegasElegidas: string[] | null;
  lista: number;
  existenciasTomadasEn: string | null;
  catalogoConstruidoEn: string | null;
  hoy: string;
}

export async function armarInformeDisp(p: Parametros): Promise<InformeDisp> {
  await verificarTablasRot();
  const sql = getDb();

  const saldosRaw = (await sql`
    SELECT bodega, codigo_producto, cantidad, tomado_en FROM rot_saldo
  `) as unknown as Array<Record<string, unknown>>;
  const lotesRaw = (await sql`
    SELECT bodega, codigo_producto, cantidad, vencimiento, sin_lote
      FROM rot_lote
     WHERE NOT sin_lote AND cantidad > 0 AND vencimiento IS NOT NULL
  `) as unknown as Array<Record<string, unknown>>;
  const productos = await readProductos();
  const snap = await readSnapshot<ProductoCatalogo>('catalog');

  let tomadoEn: Date | null = null;
  const saldos: SaldoBodega[] = saldosRaw.map((r) => {
    const t = r.tomado_en ? new Date(r.tomado_en as string | Date) : null;
    if (t && (!tomadoEn || t > tomadoEn)) tomadoEn = t;
    return { bodega: String(r.bodega), codigo_producto: String(r.codigo_producto), cantidad: n(r.cantidad) };
  });
  const lotes: LoteDisp[] = lotesRaw.map((r) => ({
    bodega: String(r.bodega),
    codigo_producto: String(r.codigo_producto),
    cantidad: n(r.cantidad),
    vencimiento: iso(r.vencimiento),
    sin_lote: Boolean(r.sin_lote),
  }));
  const info = new Map(
    [...productos].map(([k, v]) => [k, { nombre: v.nombre, nombreProveedor: v.nombreProveedor }]),
  );

  const hoy = hoyColombia();
  const res = armarDisponibilidad(saldos, lotes, snap?.data ?? [], info, {
    bodegas: p.bodegas,
    lista: p.lista,
    hoy,
    soloConStock: p.soloConStock,
  });

  const ids = [...new Set(saldos.map((s) => s.bodega))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  return {
    ...res,
    bodegas: ids.map((id) => ({ id, nombre: NOMBRE_BODEGA[id] ?? `Bodega ${id}` })),
    bodegasElegidas: p.bodegas,
    lista: p.lista,
    existenciasTomadasEn: (tomadoEn as Date | null)?.toISOString() ?? null,
    catalogoConstruidoEn: snap?.builtAt.toISOString() ?? null,
    hoy,
  };
}
