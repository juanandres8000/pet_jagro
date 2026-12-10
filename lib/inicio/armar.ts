import vercel from '../../vercel.json';
import { getSql } from '../pg';
import type { MesAgregado } from '../hgi/ventasMensualStore';
import { hoyColombia } from '../hgi/ventas';
import { mesDe, desplazarMes } from '../hgi/ventasMensual';
import type { CarteraResumen } from '../hgi/mappers/cartera';
import { clientesPorZona } from '../hgi/comercial';
import { NIT_MOSTRADOR_GENERICO } from '../hgi/mappers/ventas';
import { ZONA_TODAS } from '../hgi/zonas';
import { armarInforme } from '../hgi/rotacion/consulta';
import { readLotesVenc } from '../hgi/rotacion/store';
import { BODEGAS, resumirVencimientos, type ResumenVenc } from '../hgi/rotacion/mappers';
import { calcularFrescura, horariosDe, FUENTES_DE, type Fuente, type Frescura, type Seccion } from './frescura';
import { avanceMes, docsQueVencen, nombreMes, reglasAtencion, sumarMeses, type Alerta } from './reglas';

/**
 * Datos de la página Inicio. SÓLO lee lo que ya está en Supabase (snapshots,
 * hgi_ventas_mensual, rot_*, pyg_ventana_control): nunca readThrough, así que
 * ninguna visita puede disparar un rebuild contra HGINet.
 *
 * Cada cifra sale de la MISMA fuente que la vista a la que enlaza:
 *  - Ventas y margen: igual que /api/gerencia vista Mes (snapshot `ventas`, y el
 *    mes anterior de hgi_ventas_mensual o, si falta, `mesAnterior` del snapshot).
 *  - Por cobrar: resumen del snapshot `cartera` (saldo del periodo vigente,
 *    nunca suma de periodos; ver CLAUDE.md § Cartera).
 *  - Inventario: armarInforme con los defaults de la vista Rotación (último
 *    trimestre cerrado, bodega 01 = Medellín, 30 días).
 *  - Vencimientos: TODAS las bodegas (resumirVencimientos de Rotación sobre
 *    rot_lote sin filtro de bodega).
 *  - P&G: sólo meses con ventana mensual ok, como /api/pyg.
 *
 * Conexión (CLAUDE.md § Trampas del pooler #2): el cliente es max: 1 y dos
 * lecturas concurrentes lo cuelgan. Por eso:
 *  - todo lo que no es rotación sale en UNA consulta (leerTodo), sin los
 *    ensureTable de los stores (las tablas ya existen; un CREATE por visita sobra);
 *  - la rotación (~10 consultas en serie dentro de armarInforme) se memoiza por la
 *    versión de rot_* y sólo se recalcula cuando hay data nueva;
 *  - TODA lectura de este módulo (Inicio y la frescura del encabezado) pasa por
 *    enSerie: nunca hay dos en vuelo a la vez desde aquí, ni siquiera si la página
 *    y /api/inicio coinciden en la misma lambda.
 */

const horarios = horariosDe(vercel.crons);

/** Defaults de RotacionView: trimestre cerrado, bodega 01, objetivo 30 días. */
export const ROT_BODEGA = '01';
export const ROT_DIAS = 30;
/** Nombre de la bodega por defecto ("Medellín"; en ventas llega como MEDELLIN). */
export const ROT_BODEGA_NOMBRE = BODEGAS[ROT_BODEGA] ?? `Bodega ${ROT_BODEGA}`;

/**
 * Cola de un solo carril para las lecturas de este módulo: cada tarea arranca
 * cuando terminó la anterior (bien o mal).
 */
let cola: Promise<unknown> = Promise.resolve();
function enSerie<T>(tarea: () => Promise<T>): Promise<T> {
  const p = cola.then(tarea, tarea);
  cola = p.catch(() => undefined);
  return p;
}

/** Ventana de "documentos que vencen pronto" (docsQueVencen). */
const DIAS_DOCS = 7;

const fecha = (v: unknown) => (v ? new Date(v as string | Date) : null);

interface FilaMarcas {
  snaps: Record<string, string> | null;
  pedidos: number | null;
  rot: unknown;
  rot_control: string | null;
  rot_lote: string | null;
  pyg: unknown;
  dd: unknown;
}

function marcasDe(r: FilaMarcas | undefined): { marcas: Partial<Record<Fuente, Date | null>>; pedidosPendientes: number | null; versionRot: string } {
  const marcas: Partial<Record<Fuente, Date | null>> = {};
  for (const [ds, t] of Object.entries(r?.snaps ?? {})) marcas[ds as Fuente] = fecha(t);
  // Inventario: la hora REAL de la última foto de existencias (rot_saldo.tomado_en).
  marcas.rotacion = fecha(r?.rot);
  marcas.pyg_dia = fecha(r?.pyg);
  marcas.descuentos = fecha(r?.dd);
  return {
    marcas,
    pedidosPendientes: r?.pedidos === null || r?.pedidos === undefined ? null : Number(r.pedidos),
    versionRot: `${String(r?.rot ?? '')}|${r?.rot_control ?? ''}|${r?.rot_lote ?? ''}`,
  };
}

/** Sólo las marcas de tiempo (para el encabezado de las demás vistas): UNA consulta liviana. */
async function leerMarcas(): Promise<ReturnType<typeof marcasDe>> {
  const sql = getSql();
  // Comentarios fuera del template: un // dentro viaja a Postgres.
  const [r] = (await sql`
    SELECT (SELECT jsonb_object_agg(dataset, built_at) FROM hgi_snapshot WHERE built_at IS NOT NULL) AS snaps,
           (SELECT max(tomado_en) FROM rot_saldo) AS rot,
           (SELECT max(ok_en) FROM dd_ventana_control) AS dd,
           (SELECT max(actualizado_en) FROM pyg_ventana_control WHERE estado = 'ok') AS pyg
  `) as unknown as FilaMarcas[];
  return marcasDe(r);
}

interface TotalesSnapshot {
  venta?: number;
  ventaBruta?: number;
  descuento?: number;
  costo?: number;
  margen?: number;
  margenPct?: number;
}
type MesLigero = Pick<MesAgregado, 'mes' | 'venta' | 'descuento' | 'parcial' | 'porZona'>;

interface Lectura extends ReturnType<typeof marcasDe> {
  ventas: { mesSnapshot: string | null; mesActual: { venta: number; costo: number } | null; mesAnterior: TotalesSnapshot | undefined } | null;
  cartera: Pick<CarteraResumen, 'totalVencido' | 'totalAbierto' | 'buckets' | 'proximos'> | null;
  mesAnterior: { venta: number; descuento: number; costo: number } | null;
  anio: MesLigero[];
  pygUltimoMes: string | null;
}

/**
 * TODO lo de Inicio que no es rotación, en UNA consulta (antes eran 8 más 4
 * CREATE TABLE IF NOT EXISTS de los stores). Mismas condiciones que las lecturas
 * que reemplaza:
 *  - ventas: source_counts del snapshot `ventas`, sin sus líneas;
 *  - cartera: como readSnapshot (data array y built_at), sólo las claves del resumen
 *    que usa Inicio: no el ~MB de documentos, y de `proximos` sólo los que vencen
 *    en DIAS_DOCS días (el mismo filtro que docsQueVencen; ~320 KB → unos KB);
 *  - mes anterior: la fila de hgi_ventas_mensual (readMes), sólo venta/descuento/costo;
 *  - año: venta, descuento, parcial y por_zona de hgi_ventas_mensual (readAnio).
 *    De por_zona viaja, por zona, UN cliente sintético con la suma de la venta de
 *    sus clientes sin el mostrador genérico: es exactamente lo que clientesPorZona
 *    suma para la venta de la zona, y Inicio no usa el detalle por cliente
 *    (~1,2 MB al año → unos KB). Un por_zona NULL sigue siendo "sin dato";
 *  - P&G: último mes con ventana MENSUAL ok (readMesesMensualOk(1)).
 */
async function leerTodo(mesAnt: string, anio: string): Promise<Lectura> {
  const sql = getSql();
  const [r] = (await sql`
    SELECT (SELECT jsonb_object_agg(dataset, built_at) FROM hgi_snapshot WHERE built_at IS NOT NULL) AS snaps,
           (SELECT jsonb_array_length(data) FROM hgi_snapshot WHERE dataset = 'pedidos' AND jsonb_typeof(data) = 'array') AS pedidos,
           (SELECT max(tomado_en) FROM rot_saldo) AS rot,
           (SELECT max(actualizado_en)::text FROM rot_ventana_control) AS rot_control,
           (SELECT max(tomado_en)::text FROM rot_lote) AS rot_lote,
           (SELECT max(actualizado_en) FROM pyg_ventana_control WHERE estado = 'ok') AS pyg,
           (SELECT max(ok_en) FROM dd_ventana_control) AS dd,
           (SELECT jsonb_build_object(
                     'actual', source_counts->'mesActual',
                     'anterior', source_counts->'mesAnterior',
                     'desde', source_counts->'rangoActual'->>'desde')
              FROM hgi_snapshot WHERE dataset = 'ventas' AND data IS NOT NULL) AS ventas,
           (SELECT jsonb_build_object(
                     'totalVencido', source_counts->'totalVencido',
                     'totalAbierto', source_counts->'totalAbierto',
                     'buckets', source_counts->'buckets',
                     'proximos', jsonb_path_query_array(source_counts->'proximos', '$[*] ? (@.diasParaVencer <= $d)', jsonb_build_object('d', ${DIAS_DOCS}::int)))
              FROM hgi_snapshot
             WHERE dataset = 'cartera' AND jsonb_typeof(data) = 'array' AND built_at IS NOT NULL
               AND source_counts IS NOT NULL AND source_counts <> 'null'::jsonb) AS cartera,
           (SELECT jsonb_build_object('venta', venta, 'descuento', descuento, 'costo', costo)
              FROM hgi_ventas_mensual WHERE mes = ${mesAnt}) AS mes_anterior,
           (SELECT coalesce(jsonb_agg(jsonb_build_object(
                     'mes', mes, 'venta', venta, 'descuento', descuento, 'parcial', parcial,
                     'por_zona', CASE WHEN jsonb_typeof(por_zona) = 'array' THEN (
                       SELECT coalesce(jsonb_agg(jsonb_build_object(
                                'zona', z->'zona', 'venta', 0, 'documentos', 0,
                                'clientes', jsonb_build_array(jsonb_build_object(
                                  'nit', '*', 'nombre', '*',
                                  'venta', (SELECT coalesce(sum((c->>'venta')::numeric), 0)
                                              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(z->'clientes') = 'array' THEN z->'clientes' ELSE '[]'::jsonb END) c
                                             WHERE c->>'nit' IS DISTINCT FROM ${NIT_MOSTRADOR_GENERICO}::text)))
                              ) ORDER BY ord), '[]'::jsonb)
                         FROM jsonb_array_elements(por_zona) WITH ORDINALITY AS e(z, ord))
                     END) ORDER BY mes), '[]'::jsonb)
              FROM hgi_ventas_mensual WHERE mes LIKE ${anio + '-%'}) AS anio,
           (SELECT to_char(ventana_desde, 'YYYY-MM')
              FROM pyg_ventana_control
             WHERE estado = 'ok'
               AND ventana_desde = date_trunc('month', ventana_desde)::date
               AND ventana_hasta = (date_trunc('month', ventana_desde) + interval '1 month - 1 day')::date
             ORDER BY ventana_desde DESC
             LIMIT 1) AS pyg_ultimo
  `) as unknown as Array<
    FilaMarcas & {
      ventas: { actual: TotalesSnapshot | null; anterior: TotalesSnapshot | null; desde: string | null } | null;
      cartera: Lectura['cartera'];
      mes_anterior: { venta: number; descuento: number | null; costo: number } | null;
      anio: Array<{ mes: string; venta: number; descuento: number | null; parcial: boolean | null; por_zona: MesAgregado['porZona'] }>;
      pyg_ultimo: string | null;
    }
  >;

  // Venta NETA: un resumen sin ventaBruta es anterior a la regla 3 y trae la bruta.
  const v = r?.ventas;
  const a = v?.actual;
  const ventas: Lectura['ventas'] = v
    ? {
        mesSnapshot: v.desde ? v.desde.slice(0, 7) : null,
        mesActual:
          a && typeof a.venta === 'number' && typeof a.costo === 'number'
            ? { venta: a.ventaBruta === undefined ? a.venta - (a.descuento ?? 0) : a.venta, costo: a.costo }
            : null,
        mesAnterior: v.anterior ?? undefined,
      }
    : null;
  const ma = r?.mes_anterior;
  return {
    ...marcasDe(r),
    ventas,
    cartera: r?.cartera && typeof r.cartera.totalAbierto === 'number' ? r.cartera : null,
    mesAnterior: ma ? { venta: Number(ma.venta), descuento: Number(ma.descuento ?? 0), costo: Number(ma.costo) } : null,
    anio: (r?.anio ?? []).map((m) => ({
      mes: m.mes,
      venta: Number(m.venta),
      descuento: Number(m.descuento ?? 0),
      parcial: !!m.parcial,
      porZona: Array.isArray(m.por_zona) ? m.por_zona : null,
    })),
    pygUltimoMes: r?.pyg_ultimo ?? null,
  };
}

/**
 * Frescura de todas las secciones del menú, para el encabezado del shell. La
 * llaman las page.tsx en el servidor. Best-effort: null si la BD no responde
 * (el shell simplemente no pinta el indicador).
 */
export async function frescuraSecciones(ahora = new Date()): Promise<Record<Seccion, Frescura> | null> {
  try {
    const { marcas } = await enSerie(leerMarcas);
    const out = {} as Record<Seccion, Frescura>;
    for (const s of Object.keys(FUENTES_DE) as Seccion[]) out[s] = calcularFrescura(FUENTES_DE[s], marcas, horarios, ahora);
    return out;
  } catch (err) {
    console.error(`[inicio] frescura no disponible: ${(err as Error).message}`);
    return null;
  }
}

/**
 * La rotación son ~10 consultas en serie (armarInforme) más los lotes de todas
 * las bodegas. Su resultado sólo cambia cuando cambia la data de rot_* (nueva
 * toma de existencias, ventana re-ingestada o lotes) o el día (vencimientos): se
 * memoiza en la lambda por esa versión. No es un TTL: con cualquier dato nuevo la
 * clave cambia y se recalcula con la MISMA función que usa /api/rotacion.
 */
interface Rotacion {
  informe: Awaited<ReturnType<typeof armarInforme>>;
  /** Vencimientos de TODAS las bodegas (el informe trae sólo los de la bodega 01). */
  vencTodas: ResumenVenc | null;
}
let memoRot: { clave: string; rot: Rotacion } | null = null;
async function rotacion(desde: string, hasta: string, hoy: string, version: string): Promise<Rotacion> {
  const clave = `${desde}|${hasta}|${hoy}|${version}`;
  if (memoRot?.clave === clave) return memoRot.rot;
  // Sin el detalle por producto/proveedor: Inicio sólo usa KPIs.
  const informe = { ...(await armarInforme({ desde, hasta, bodega: ROT_BODEGA, diasObjetivo: ROT_DIAS })), productos: [], proveedores: [] };
  // Sólo con informe completo: sin toma de existencias no hay lotes que contar.
  const vencTodas = informe.completo ? resumirVencimientos(await readLotesVenc(null), hoy).resumen : null;
  const rot = { informe, vencTodas };
  memoRot = { clave, rot };
  return rot;
}

const ventaNeta = (m: Pick<MesAgregado, 'venta' | 'descuento'>) => m.venta - m.descuento;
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
    /** "Medellín": los días en inventario son SÓLO de esta bodega. */
    bodegaNombre: string;
  } | null;
  atencion: Alerta[];
  serieAnio: { anio: string; meses: Array<{ mes: string; venta: number; enCurso: boolean; parcial: boolean; sinDatos: boolean }> };
  zonasAnio: Array<{ zona: string; venta: number }>;
  frescura: Frescura;
  avisos: string[];
}

/**
 * Llamadas concurrentes en la misma lambda comparten la MISMA promesa, y además
 * pasan por enSerie: ni dos armados ni un armado y la frescura del encabezado
 * consultan a la vez sobre el cliente max: 1.
 */
let enVuelo: Promise<DatosInicio> | null = null;
export function armarInicio(): Promise<DatosInicio> {
  if (!enVuelo) {
    enVuelo = enSerie(() => armar(new Date())).finally(() => {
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

  // UNA consulta para todo lo que no es rotación.
  const L = await leerTodo(mesAnt, anio);
  const { marcas, pedidosPendientes, versionRot } = L;

  // ---- Ventas y margen del mes (misma lógica que /api/gerencia vista Mes, sin filtros) ----
  // Gerencia suma las líneas del snapshot `ventas`; aquí se lee el total que el
  // MISMO build ya calculó sobre esas líneas (source_counts.mesActual, venta neta)
  // para no bajar ~1 MB de líneas en cada visita. Sólo vale si el snapshot es del
  // mes en curso: en el cambio de mes, antes del primer cron, Gerencia filtra por
  // mes y da 0, y aquí también.
  const rv = L.ventas;
  let ventas: DatosInicio['ventas'] = null;
  let margen: DatosInicio['margen'] = null;
  if (rv) {
    const delMes = rv.mesSnapshot === mes && rv.mesActual;
    const venta = delMes ? rv.mesActual!.venta : 0;
    const costo = delMes ? rv.mesActual!.costo : 0;
    const t = { venta, margen: venta - costo, margenPct: pct(venta - costo, venta) };
    const prev = L.mesAnterior;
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
  const rc = L.cartera;
  const cobros = rc ? { vencido: rc.totalVencido, abierto: rc.totalAbierto, pctVencido: pct(rc.totalVencido, rc.totalAbierto) } : null;
  if (!rc) avisos.push('Snapshot de cartera no disponible.');

  // ---- Inventario (defaults de la vista Rotación) ----
  const rotHasta = sumarMeses(mes, -1);
  const rotDesde = sumarMeses(rotHasta, -2);
  let rot: Rotacion | null = null;
  try {
    rot = await rotacion(rotDesde, rotHasta, hoy, versionRot);
    if (!rot.informe.completo) avisos.push(`Rotación sin cifras: faltan meses (${rot.informe.mesesSinDatos.join(', ')}).`);
  } catch (err) {
    avisos.push(`Rotación no disponible (${(err as Error).message}).`);
  }
  const k = rot?.informe.completo ? rot.informe.kpis : null;
  const inventario = k
    ? {
        diasInventario: k.diasInventario,
        valorCosto: k.valorExistencia,
        pedidosPendientes,
        desde: rotDesde,
        hasta: rotHasta,
        bodega: ROT_BODEGA,
        bodegaNombre: ROT_BODEGA_NOMBRE,
      }
    : null;

  const atencion = reglasAtencion({
    agotados: k?.agotados ?? null,
    porAgotarse: k?.porAgotarse ?? null,
    bodegaNombre: ROT_BODEGA_NOMBRE,
    cartera90: rc ? { saldo: rc.buckets['90+'].saldo, docs: rc.buckets['90+'].docs } : null,
    lotesVencidos: rot?.vencTodas?.vencidos ?? null,
    lotesPorVencer30: rot?.vencTodas?.menos30 ?? null,
    docsVencen7: rc ? docsQueVencen(rc.proximos ?? [], DIAS_DOCS) : null,
    pygUltimoMes: L.pygUltimoMes,
    mesActual: mes,
  });

  // ---- Año: serie mensual y zonas (misma fuente que Gerencia vista Año) ----
  const meses = L.anio;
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
