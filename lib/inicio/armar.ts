import vercel from '../../vercel.json';
import { getSql } from '../pg';
import { readSnapshot } from '../hgi/snapshotStore';
import { readMes, type MesAgregado } from '../hgi/ventasMensualStore';
import { hoyColombia } from '../hgi/ventas';
import { mesDe, desplazarMes } from '../hgi/ventasMensual';
import type { CarteraResumen } from '../hgi/mappers/cartera';
import { clientesPorZona } from '../hgi/comercial';
import { ZONA_TODAS } from '../hgi/zonas';
import { armarInforme } from '../hgi/rotacion/consulta';
import { readMesesMensualOk } from '../hgi/pygStore';
import { calcularFrescura, horariosDe, FUENTES_DE, type Fuente, type Frescura, type Seccion } from './frescura';
import { avanceMes, docsQueVencen, nombreMes, reglasAtencion, sumarMeses, type Alerta } from './reglas';

/**
 * Datos de la página Inicio. SÓLO lee lo que ya está en Supabase (snapshots,
 * hgi_ventas_mensual, rot_*, pyg_ventana_control): nunca readThrough, así que
 * ninguna visita puede disparar un rebuild contra HGINet.
 *
 * Cada cifra sale de la MISMA lectura que la vista a la que enlaza:
 *  - Ventas y margen: igual que /api/gerencia vista Mes (snapshot `ventas`, y el
 *    mes anterior de hgi_ventas_mensual o, si falta, `mesAnterior` del snapshot).
 *  - Por cobrar: resumen del snapshot `cartera` (saldo del periodo vigente,
 *    nunca suma de periodos; ver CLAUDE.md § Cartera).
 *  - Inventario: armarInforme con los defaults de la vista Rotación (último
 *    trimestre cerrado, bodega 01, 30 días).
 *  - P&G: sólo meses con ventana mensual ok (readMesesMensualOk), como /api/pyg.
 *
 * Lecturas EN SERIE: el cliente de Postgres es max: 1 (CLAUDE.md § Trampas del pooler #2).
 */

const horarios = horariosDe(vercel.crons);

/** Defaults de RotacionView: trimestre cerrado, bodega 01, objetivo 30 días. */
export const ROT_BODEGA = '01';
export const ROT_DIAS = 30;

/**
 * Fechas de construcción de todas las fuentes y el conteo de pedidos pendientes,
 * en UNA consulta liviana (sin traer data): cada viaje a la BD cuenta.
 */
export async function leerMarcas(): Promise<{ marcas: Partial<Record<Fuente, Date | null>>; pedidosPendientes: number | null; versionRot: string }> {
  const sql = getSql();
  // Comentarios fuera del template: un // dentro viaja a Postgres.
  const [r] = (await sql`
    SELECT (SELECT jsonb_object_agg(dataset, built_at) FROM hgi_snapshot WHERE built_at IS NOT NULL) AS snaps,
           (SELECT jsonb_array_length(data) FROM hgi_snapshot WHERE dataset = 'pedidos' AND jsonb_typeof(data) = 'array') AS pedidos,
           (SELECT max(tomado_en) FROM rot_saldo) AS rot,
           (SELECT max(actualizado_en)::text FROM rot_ventana_control) AS rot_control,
           (SELECT max(tomado_en)::text FROM rot_lote) AS rot_lote,
           (SELECT max(actualizado_en) FROM pyg_ventana_control WHERE estado = 'ok') AS pyg,
           (SELECT max(ok_en) FROM dd_ventana_control) AS dd
  `) as unknown as Array<{
    snaps: Record<string, string> | null;
    pedidos: number | null;
    rot: unknown;
    rot_control: string | null;
    rot_lote: string | null;
    pyg: unknown;
    dd: unknown;
  }>;
  const fecha = (v: unknown) => (v ? new Date(v as string | Date) : null);
  const marcas: Partial<Record<Fuente, Date | null>> = {};
  for (const [ds, t] of Object.entries(r?.snaps ?? {})) marcas[ds as Fuente] = fecha(t);
  marcas.rotacion = fecha(r?.rot);
  marcas.pyg_dia = fecha(r?.pyg);
  marcas.descuentos = fecha(r?.dd);
  return {
    marcas,
    pedidosPendientes: r?.pedidos === null || r?.pedidos === undefined ? null : Number(r.pedidos),
    versionRot: `${String(r?.rot ?? '')}|${r?.rot_control ?? ''}|${r?.rot_lote ?? ''}`,
  };
}

/**
 * Frescura de todas las secciones del menú, para el encabezado del shell. La
 * llaman las page.tsx en el servidor. Best-effort: null si la BD no responde
 * (el shell simplemente no pinta el indicador).
 */
export async function frescuraSecciones(ahora = new Date()): Promise<Record<Seccion, Frescura> | null> {
  try {
    const { marcas } = await leerMarcas();
    const out = {} as Record<Seccion, Frescura>;
    for (const s of Object.keys(FUENTES_DE) as Seccion[]) out[s] = calcularFrescura(FUENTES_DE[s], marcas, horarios, ahora);
    return out;
  } catch (err) {
    console.error(`[inicio] frescura no disponible: ${(err as Error).message}`);
    return null;
  }
}

/**
 * La rotación son ~10 consultas en serie. Su resultado sólo cambia cuando cambia
 * la data de rot_* (nueva toma de existencias, ventana re-ingestada o lotes) o el
 * día (vencimientos): se memoiza en la lambda por esa versión. No es un TTL: con
 * cualquier dato nuevo la clave cambia y se recalcula con la MISMA función que usa
 * /api/rotacion.
 */
let memoRot: { clave: string; informe: Awaited<ReturnType<typeof armarInforme>> } | null = null;
async function informeRotacion(desde: string, hasta: string, hoy: string, version: string) {
  const clave = `${desde}|${hasta}|${hoy}|${version}`;
  if (memoRot?.clave === clave) return memoRot.informe;
  // Sin el detalle por producto/proveedor: Inicio sólo usa KPIs y vencimientos.
  const informe = { ...(await armarInforme({ desde, hasta, bodega: ROT_BODEGA, diasObjetivo: ROT_DIAS })), productos: [], proveedores: [] };
  memoRot = { clave, informe };
  return informe;
}

const ventaNeta = (m: Pick<MesAgregado, 'venta' | 'descuento'>) => m.venta - m.descuento;

interface TotalesSnapshot {
  venta?: number;
  ventaBruta?: number;
  descuento?: number;
  costo?: number;
  margen?: number;
  margenPct?: number;
}

/**
 * Totales del snapshot `ventas` sin traer sus líneas: sólo las tres claves de
 * source_counts que hacen falta (unos cientos de bytes en vez de ~1 MB).
 */
async function resumenVentas(): Promise<{ mesSnapshot: string | null; mesActual: { venta: number; costo: number } | null; mesAnterior: TotalesSnapshot | undefined } | null> {
  const sql = getSql();
  const [r] = (await sql`
    SELECT source_counts->'mesActual' AS actual, source_counts->'mesAnterior' AS anterior,
           source_counts->'rangoActual'->>'desde' AS desde
      FROM hgi_snapshot WHERE dataset = 'ventas' AND data IS NOT NULL
  `) as unknown as Array<{ actual: TotalesSnapshot | null; anterior: TotalesSnapshot | null; desde: string | null }>;
  if (!r) return null;
  const a = r.actual;
  return {
    mesSnapshot: r.desde ? r.desde.slice(0, 7) : null,
    // Venta NETA: un resumen sin ventaBruta es anterior a la regla 3 y trae la bruta.
    mesActual:
      a && typeof a.venta === 'number' && typeof a.costo === 'number'
        ? { venta: a.ventaBruta === undefined ? a.venta - (a.descuento ?? 0) : a.venta, costo: a.costo }
        : null,
    mesAnterior: r.anterior ?? undefined,
  };
}

/**
 * Meses del año con SÓLO las columnas que usa Inicio (venta, descuento, parcial,
 * por_zona). readAnio trae además rankings, NITs y pedidos (~0,4 MB más al año)
 * que aquí no se usan. Mismas filas, mismo orden.
 */
async function readAnioLigero(anio: string): Promise<Array<Pick<MesAgregado, 'mes' | 'venta' | 'descuento' | 'parcial' | 'porZona'>>> {
  const sql = getSql();
  const rows = (await sql`
    SELECT mes, venta, descuento, parcial, por_zona
      FROM hgi_ventas_mensual
     WHERE mes LIKE ${anio + '-%'}
     ORDER BY mes
  `) as unknown as Array<{ mes: string; venta: number; descuento: number; parcial: boolean; por_zona: MesAgregado['porZona'] }>;
  return rows.map((r) => ({ mes: r.mes, venta: Number(r.venta), descuento: Number(r.descuento ?? 0), parcial: !!r.parcial, porZona: Array.isArray(r.por_zona) ? r.por_zona : null }));
}
const pct = (a: number, b: number) => (b === 0 ? 0 : a / b);

export interface DatosInicio {
  ok: true;
  hoy: string;
  generadoEn: string;
  ventas: {
    mes: string;
    nombreMes: string;
    venta: number;
    mesAnterior: string;
    nombreMesAnterior: string;
    ventaAnterior: number | null;
    pctDelAnterior: number | null;
    dia: number;
    diasMes: number;
  } | null;
  margen: { pct: number; puntos: number | null; utilidad: number } | null;
  cobros: { vencido: number; abierto: number; pctVencido: number } | null;
  inventario: {
    diasInventario: number | null;
    valorCosto: number;
    pedidosPendientes: number | null;
    desde: string;
    hasta: string;
    bodega: string;
  } | null;
  atencion: Alerta[];
  serieAnio: { anio: string; meses: Array<{ mes: string; venta: number; enCurso: boolean; parcial: boolean; sinDatos: boolean }> };
  zonasAnio: Array<{ zona: string; venta: number }>;
  frescura: Frescura;
  avisos: string[];
}

/**
 * Llamadas concurrentes en la misma lambda comparten la MISMA promesa: dos
 * armados en paralelo sobre el cliente max: 1 cuelgan la conexión.
 */
let enVuelo: Promise<DatosInicio> | null = null;
export function armarInicio(): Promise<DatosInicio> {
  if (!enVuelo) {
    enVuelo = armar(new Date()).finally(() => {
      enVuelo = null;
    });
  }
  return enVuelo;
}

async function armar(ahora: Date): Promise<DatosInicio> {
  const hoy = hoyColombia();
  const mes = mesDe(hoy);
  const mesAnt = desplazarMes(mes, -1);
  const anio = hoy.slice(0, 4);
  const avisos: string[] = [];

  // ---- Ventas y margen del mes (misma lógica que /api/gerencia vista Mes, sin filtros) ----
  // Gerencia suma las líneas del snapshot `ventas`; aquí se lee el total que el
  // MISMO build ya calculó sobre esas líneas (source_counts.mesActual, venta neta)
  // para no bajar ~1 MB de líneas en cada visita. Sólo vale si el snapshot es del
  // mes en curso: en el cambio de mes, antes del primer cron, Gerencia filtra por
  // mes y da 0, y aquí también.
  const rv = await resumenVentas();
  let ventas: DatosInicio['ventas'] = null;
  let margen: DatosInicio['margen'] = null;
  if (rv) {
    const delMes = rv.mesSnapshot === mes && rv.mesActual;
    const venta = delMes ? rv.mesActual!.venta : 0;
    const costo = delMes ? rv.mesActual!.costo : 0;
    const t = { venta, margen: venta - costo, margenPct: pct(venta - costo, venta) };
    const prev = await readMes(mesAnt);
    // Respaldo de Gerencia: el mes anterior del propio snapshot, sólo si es ESE mes.
    const alt = rv.mesSnapshot === mes ? rv.mesAnterior : undefined;
    const altNeta =
      alt && typeof alt.venta === 'number' && alt.ventaBruta === undefined ? alt.venta - (alt.descuento ?? 0) : alt?.venta;
    const altMargen = alt && typeof altNeta === 'number' && typeof alt.costo === 'number' ? altNeta - alt.costo : alt?.margen;
    const ventaAnt = prev ? ventaNeta(prev) : altNeta;
    const margenPctAnt = prev
      ? pct(ventaNeta(prev) - prev.costo, ventaNeta(prev))
      : typeof altNeta === 'number' && typeof altMargen === 'number'
        ? pct(altMargen, altNeta)
        : alt?.margenPct;
    const av = avanceMes(t.venta, typeof ventaAnt === 'number' ? ventaAnt : null, hoy);
    ventas = {
      mes,
      nombreMes: nombreMes(mes),
      venta: t.venta,
      mesAnterior: mesAnt,
      nombreMesAnterior: nombreMes(mesAnt),
      ventaAnterior: typeof ventaAnt === 'number' ? ventaAnt : null,
      ...av,
    };
    margen = {
      pct: t.margenPct,
      puntos: typeof ventaAnt === 'number' && ventaAnt !== 0 && typeof margenPctAnt === 'number' ? t.margenPct - margenPctAnt : null,
      utilidad: t.margen,
    };
  } else {
    avisos.push('Snapshot de ventas no disponible.');
  }

  // ---- Cartera ----
  const snapCartera = await readSnapshot<unknown>('cartera');
  const rc = snapCartera?.sourceCounts as unknown as CarteraResumen | undefined;
  const cobros = rc ? { vencido: rc.totalVencido, abierto: rc.totalAbierto, pctVencido: pct(rc.totalVencido, rc.totalAbierto) } : null;
  if (!rc) avisos.push('Snapshot de cartera no disponible.');

  // ---- Pedidos pendientes ----
  // Pedidos pendientes (= pedidos.length del snapshot) y fechas de las fuentes, en un solo viaje.
  const { marcas, pedidosPendientes, versionRot } = await leerMarcas();

  // ---- Inventario (defaults de la vista Rotación) ----
  const rotHasta = sumarMeses(mes, -1);
  const rotDesde = sumarMeses(rotHasta, -2);
  let informe: Awaited<ReturnType<typeof armarInforme>> | null = null;
  try {
    informe = await informeRotacion(rotDesde, rotHasta, hoy, versionRot);
    if (!informe.completo) avisos.push(`Rotación sin cifras: faltan meses (${informe.mesesSinDatos.join(', ')}).`);
  } catch (err) {
    avisos.push(`Rotación no disponible (${(err as Error).message}).`);
  }
  const k = informe?.completo ? informe.kpis : null;
  const inventario = k
    ? {
        diasInventario: k.diasInventario,
        valorCosto: k.valorExistencia,
        pedidosPendientes,
        desde: rotDesde,
        hasta: rotHasta,
        bodega: ROT_BODEGA,
      }
    : null;

  // ---- P&G ----
  const [pygUltimoMes] = await readMesesMensualOk(1);

  const atencion = reglasAtencion({
    agotados: k?.agotados ?? null,
    porAgotarse: k?.porAgotarse ?? null,
    cartera90: rc ? { saldo: rc.buckets['90+'].saldo, docs: rc.buckets['90+'].docs } : null,
    lotesVencidos: informe?.vencimientos?.vencidos ?? null,
    lotesPorVencer30: informe?.vencimientos?.menos30 ?? null,
    docsVencen7: rc ? docsQueVencen(rc.proximos ?? [], 7) : null,
    pygUltimoMes: pygUltimoMes ?? null,
    mesActual: mes,
  });

  // ---- Año: serie mensual y zonas (misma fuente que Gerencia vista Año) ----
  const meses = await readAnioLigero(anio);
  const mesTope = Number(mes.slice(5, 7));
  const serie = Array.from({ length: 12 }, (_, i) => {
    const m = `${anio}-${String(i + 1).padStart(2, '0')}`;
    const fila = meses.find((x) => x.mes === m);
    const enCurso = m === mes;
    // El mes en curso sale del snapshot, igual que la tarjeta de ventas: así la
    // barra y la tarjeta no difieren entre una corrida y otra de ventas_mensual.
    const venta = enCurso && ventas ? ventas.venta : fila ? ventaNeta(fila) : 0;
    return { mes: m, venta, enCurso, parcial: enCurso || !!fila?.parcial, sinDatos: !fila && !(enCurso && ventas) };
  }).filter((s) => Number(s.mes.slice(5, 7)) <= mesTope);
  const zonas = clientesPorZona(
    Array.from({ length: mesTope }, (_, i) => {
      const m = `${anio}-${String(i + 1).padStart(2, '0')}`;
      return { mes: m, zonas: meses.find((x) => x.mes === m)?.porZona ?? null };
    }),
  );
  if (zonas.mesesSinDato.length) avisos.push(`Venta por zona sin dato para ${zonas.mesesSinDato.join(', ')}.`);

  return {
    ok: true,
    hoy,
    generadoEn: ahora.toISOString(),
    ventas,
    margen,
    cobros,
    inventario,
    atencion,
    serieAnio: { anio, meses: serie },
    zonasAnio: zonas.zonas.filter((z) => z.zona !== ZONA_TODAS && z.venta > 0).map((z) => ({ zona: z.zona, venta: z.venta })),
    frescura: calcularFrescura(FUENTES_DE.inicio, marcas, horarios, ahora),
    avisos,
  };
}
