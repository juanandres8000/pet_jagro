'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { VentaPorClave } from '@/lib/hgi/mappers/ventas';
import { PageHeader, SectionTitle, KpiCard, Card, Th, EmptyState, FilterButton, Tone } from '@/components/ui';
import { formatPrice, formatMillones, kpiMoney } from '@/lib/format';

/**
 * Vista Gerencia con dos lecturas: AÑO y MES.
 *
 * No calcula nada de negocio. Todos los agregados llegan ya resueltos de
 * /api/gerencia, que los computa en el lambda sobre el snapshot — la vista nunca
 * baja las 18k líneas de ventas para agrupar en el browser. Las reglas de margen
 * viven en lib/hgi/mappers/ventas.ts.
 */

const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGO = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/**
 * "Margen por línea de producto" se reemplazó por "Margen por proveedor". La
 * sección se conserva sin renderizar y d.porLinea sigue llegando de la API.
 */
const MOSTRAR_MARGEN_POR_LINEA = false;

const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;
/** Margen sobre las barras: "15,2%", con coma decimal. */
const pctCorto = (v: number) => `${(v * 100).toFixed(1).replace('.', ',')}%`;
const miles = (n: number) => n.toLocaleString('es-CO');

/** 'YYYY-MM' → "julio 2026". */
const mesLargo = (mes: string) => {
  const [y, m] = mes.split('-');
  return `${MESES_LARGO[Number(m) - 1] ?? mes} ${y}`;
};

/** 'YYYY-MM' → "sep 2026". */
const mesCorto = (mes: string) => {
  const [y, m] = mes.split('-');
  return `${MESES_CORTO[Number(m) - 1] ?? mes} ${y}`;
};

/** Rango de meses del mismo año → "ene–sep 2026" (o "ene 2026" si es uno solo). */
const rangoCorto = (r: Rango) => {
  if (r.desde === r.hasta) return mesCorto(r.desde);
  return `${MESES_CORTO[Number(r.desde.slice(5, 7)) - 1]}–${mesCorto(r.hasta)}`;
};

/** Desplaza un 'YYYY-MM' en n meses. */
function desplazarMes(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

// ---- Tipos de la respuesta de /api/gerencia ----

interface Kpis {
  venta: number;
  costo: number;
  margen: number;
  margenPct: number;
  documentos: number;
  lineas: number;
  pedidos: number;
  ticketPromedio: number;
  clientesActivos: number;
}

interface PuntoMes {
  mes: string;
  venta: number;
  costo: number;
  margen: number;
  /** margen / venta neta; null en meses sin construir. */
  margenPct: number | null;
  documentos: number;
  parcial: boolean;
  sinDatos: boolean;
}

interface PuntoDia {
  fecha: string;
  venta: number;
  costo: number;
  margen: number;
  documentos: number;
}

interface DocFila {
  documento: string;
  fecha: string;
  tercero: string;
  nitTercero: string;
  vendedor: string;
  transaccion: string;
  esNotaCredito: boolean;
  numeroPedido: string;
  lineas: number;
  venta: number;
  margen: number;
  margenPct: number;
}

/** Rango de meses 'YYYY-MM', inclusive en ambos extremos. */
interface Rango {
  desde: string;
  hasta: string;
}

interface OtrosProveedores {
  n: number;
  venta: number;
  costo: number;
  margen: number;
  margenPct: number;
}

interface ProveedoresPeriodo {
  filas: VentaPorClave[];
  otros: OtrosProveedores | null;
  total: number;
  mesesSinDato: string[];
}

interface ClienteZona {
  nit: string;
  nombre: string;
  venta: number;
  pct: number;
  pctAcum: number;
  porMes: number[];
}

/** Resumen de zonas que viaja en la respuesta principal (sin clientes). */
interface ClientesPorZona {
  meses: string[];
  zonas: Array<{ zona: string; venta: number; clientes80: number; clientes: number }>;
  mostradorExcluido: number;
  mesesSinDato: string[];
}

/** Detalle de UNA zona, pedido aparte con `parte=zona`. */
interface ZonaDetalle {
  meses: string[];
  zona: { zona: string; venta: number; clientes80: number; clientes: ClienteZona[] } | null;
}

interface CarteraKpis {
  totalAbierto: number;
  totalVencido: number;
  pct90: number;
  terceros: number;
}

interface Respuesta {
  ok: boolean;
  vista: 'anio' | 'mes';
  mensaje?: string;
  avisos?: string[];
  kpis?: Kpis;
  cartera?: CarteraKpis | null;
  topClientes?: VentaPorClave[];
  topProductos?: VentaPorClave[];
  porLinea?: VentaPorClave[];
  porVendedor?: VentaPorClave[];
  porProveedor?: ProveedoresPeriodo;
  clientesPorZona?: ClientesPorZona;
  // año
  anio?: string;
  serie?: PuntoMes[];
  /** Meses que cubren los KPIs del año: ene → mes en curso, o ene–dic si es pasado. */
  rango?: Rango;
  /** Mismos meses del año anterior (mes cerrado, sin corte al día). */
  anioAnterior?: { anio: string; kpis: Kpis; mesesConDatos: number; mesesEsperados: number; rango: Rango } | null;
  variacion?: { venta: number | null; margen: number | null; margenPctPuntos: number | null } | null;
  mesesConDatos?: number;
  // mes
  mes?: string;
  detalle?: boolean;
  serieDia?: PuntoDia[];
  filtros?: { vendedores: string[]; lineas: string[]; grupos: string[] };
  documentos?: { page: number; pageSize: number; total: number; filas: DocFila[] };
  mesActual?: string;
  builtAt?: string;
  /** Horizonte de meses que el backfill mantiene, para el selector. */
  mesesDisponibles?: string[];
}

/** Variación con signo explícito, o texto neutro si no hay base comparable. */
function delta(v: number | null | undefined, sufijo: string, base: string): { texto: string; tone: Tone } {
  if (v === null || v === undefined || !Number.isFinite(v)) {
    return { texto: `sin ${base} comparable`, tone: 'neutral' };
  }
  return {
    texto: `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}${sufijo} vs ${base}`,
    tone: v >= 0 ? 'accent' : 'danger',
  };
}

// ---- Gráficos ----

/**
 * Barras apiladas costo + margen = venta, sobre 12 meses o sobre los días del
 * mes. Un mes sin construir se dibuja como hueco rayado, NO como cero: cero
 * significaría "no vendió nada", que es una afirmación distinta.
 */
function GraficoBarras({
  puntos,
  alto = 200,
  mostrarPct = false,
}: {
  puntos: Array<{ clave: string; etiqueta: string; venta: number; costo: number; margen: number; documentos: number; sinDatos?: boolean; parcial?: boolean }>;
  alto?: number;
  /** % de margen encima de cada barra construida. Sólo en la serie mensual. */
  mostrarPct?: boolean;
}) {
  if (!puntos.length) return <EmptyState title="Sin datos en el periodo" />;
  const max = Math.max(1, ...puntos.map((p) => Math.abs(p.venta)));

  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-full items-end gap-1.5 px-4 pb-2 pt-6" style={{ height: alto + (mostrarPct ? 66 : 50) }}>
        {puntos.map((p) => {
          const hVenta = (Math.abs(p.venta) / max) * alto;
          const hCosto = (Math.abs(p.costo) / max) * alto;
          const margenPct = p.venta === 0 ? 0 : p.margen / p.venta;
          return (
            <div key={p.clave} className="group flex flex-1 flex-col items-center justify-end" style={{ minWidth: 18 }}>
              {p.sinDatos ? (
                <div
                  className="w-full max-w-[34px] rounded-t border border-dashed border-line-strong bg-surface-muted"
                  style={{ height: 10 }}
                  title={`${p.etiqueta} · sin construir`}
                />
              ) : (
                <>
                  {mostrarPct && (
                    <div className="mb-1 tabular text-[10px] text-ink-muted">{pctCorto(margenPct)}</div>
                  )}
                  <div
                    className="relative flex w-full max-w-[34px] flex-col justify-end rounded-t"
                    style={{ height: Math.max(2, hVenta) }}
                    title={`${p.etiqueta} · venta ${formatPrice(p.venta)} · costo ${formatPrice(p.costo)} · margen ${formatPrice(p.margen)} (${pctCorto(margenPct)}) · ${miles(p.documentos)} doc.${p.parcial ? ' · mes en curso (parcial)' : ''}`}
                  >
                    <div
                      className={`w-full rounded-t ${p.parcial ? 'bg-accent-light opacity-70' : 'bg-accent-light'}`}
                      style={{ height: Math.max(0, hVenta - hCosto) }}
                    />
                    <div className={`w-full ${p.parcial ? 'bg-accent opacity-70' : 'bg-accent'}`} style={{ height: hCosto }} />
                  </div>
                </>
              )}
              <div className="mt-1.5 tabular text-[10px] text-ink-faint">{p.etiqueta}</div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-line px-4 py-2 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-accent" /> Costo
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-accent-light" /> Margen
        </span>
        {puntos.some((p) => p.sinDatos) && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-line-strong bg-surface-muted" />
            Sin construir
          </span>
        )}
        <span className="text-ink-faint">La altura total es la venta</span>
      </div>
    </div>
  );
}

/** Ranking con barra de proporción sobre la venta. */
function Ranking({
  filas,
  etiqueta,
  vacio,
  otros,
}: {
  filas: VentaPorClave[];
  etiqueta: string;
  vacio: string;
  /** Fila final que agrupa el resto del ranking (p. ej. "Otros (N proveedores)"). */
  otros?: { nombre: string; venta: number; margen: number; margenPct: number } | null;
}) {
  if (!filas.length) return <EmptyState title={vacio} />;
  const todas = otros ? [...filas, { clave: '__otros__', costo: otros.venta - otros.margen, documentos: 0, ...otros }] : filas;
  const max = Math.max(1, ...todas.map((f) => Math.abs(f.venta)));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-surface-muted">
          <tr>
            <Th>{etiqueta}</Th>
            <Th align="right">Venta</Th>
            <Th align="right">Margen</Th>
            <Th align="right">%</Th>
          </tr>
        </thead>
        <tbody>
          {todas.map((f) => (
            <tr key={f.clave} className="border-t border-line hover:bg-surface-hover">
              <td className="px-4 py-2.5">
                <div className={`truncate ${f.clave === '__otros__' ? 'italic text-ink-muted' : 'text-ink'}`} title={f.nombre}>
                  {f.nombre}
                </div>
                <div className="mt-1 h-1 w-full rounded bg-surface-muted">
                  <div
                    className="h-1 rounded bg-accent"
                    style={{ width: `${Math.max(2, (Math.abs(f.venta) / max) * 100)}%` }}
                  />
                </div>
              </td>
              <td className="tabular whitespace-nowrap px-4 py-2.5 text-right text-ink">{formatPrice(f.venta)}</td>
              <td className="tabular whitespace-nowrap px-4 py-2.5 text-right text-ink-muted">{formatPrice(f.margen)}</td>
              <td
                className={`tabular whitespace-nowrap px-4 py-2.5 text-right font-medium ${
                  f.margenPct < 0 ? 'text-danger' : 'text-accent'
                }`}
              >
                {pctFmt(f.margenPct)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Pareto de clientes de una zona (o del consolidado "Todas las zonas", que la
 * API manda primero y es la selección por defecto): venta, participación y
 * acumulado, con una
 * columna por mes cuando el periodo tiene más de uno. Las filas que hacen el
 * 80 % van marcadas y una línea separa el corte.
 */
function ParetoZonas({ data, urlBase }: { data: ClientesPorZona; urlBase: string }) {
  const [zonaSel, setZonaSel] = useState('');
  const resumen = data.zonas.find((z) => z.zona === zonaSel) ?? data.zonas[0];
  const [detalle, setDetalle] = useState<ZonaDetalle | null>(null);
  const [cargando, setCargando] = useState(false);

  // El detalle de la zona se pide aparte: con todos sus clientes y la columna por
  // mes es el grueso del peso, y no debe viajar con cada página de documentos.
  const zonaPedida = resumen?.zona ?? '';
  useEffect(() => {
    if (!zonaPedida) return;
    let vigente = true;
    setCargando(true);
    fetch(`${urlBase}&parte=zona&zona=${encodeURIComponent(zonaPedida)}`)
      .then((r) => r.json())
      .then((j: { zonaDetalle?: ZonaDetalle }) => {
        if (vigente) setDetalle(j.zonaDetalle ?? null);
      })
      .catch(() => {
        if (vigente) setDetalle(null);
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [urlBase, zonaPedida]);

  if (!resumen) return <EmptyState title="Sin clientes por zona en el periodo" />;
  // Mientras llega el detalle de otra zona, la tabla anterior se atenúa en vez
  // de desaparecer.
  const zona = detalle?.zona ?? null;
  const meses = detalle?.meses ?? data.meses;
  const porMes = meses.length > 1;

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3 border-b border-line px-4 py-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Zona</span>
          <select
            value={resumen.zona}
            onChange={(e) => setZonaSel(e.target.value)}
            className="min-w-[14rem] rounded border border-line bg-surface px-3 py-2 text-sm text-ink"
          >
            {data.zonas.map((z) => (
              <option key={z.zona} value={z.zona}>
                {z.zona} · {formatMillones(z.venta)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-muted">Clientes</div>
            <div className="tabular font-semibold text-ink">{miles(resumen.clientes)}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-muted">Venta de la zona</div>
            <div className="tabular font-semibold text-ink" title={formatPrice(resumen.venta)}>
              {kpiMoney(resumen.venta).value}
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wider text-ink-muted">Hacen el 80 %</div>
            <div className="tabular font-semibold text-accent">
              {miles(resumen.clientes80)} {resumen.clientes80 === 1 ? 'cliente' : 'clientes'}
            </div>
          </div>
        </div>
      </div>

      {!zona ? (
        <div className="px-4 py-8 text-center text-sm text-ink-muted">
          {cargando ? 'Cargando clientes de la zona…' : 'No se pudo cargar el detalle de la zona'}
        </div>
      ) : (
        <div className={`max-h-[560px] overflow-auto transition-opacity ${cargando ? 'opacity-50' : ''}`}>
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-surface-muted">
              <tr>
                <Th>#</Th>
                <Th>Cliente</Th>
                <Th align="right">Venta neta</Th>
                <Th align="right">
                  <span title="Qué parte de la venta de la zona compró este cliente">% zona</span>
                </Th>
                <Th align="right">
                  <span title="Suma del % zona de este cliente y de todos los que están por encima en la lista">% acum.</span>
                </Th>
                {porMes &&
                  meses.map((m) => (
                    <Th key={m} align="right">
                      {MESES_CORTO[Number(m.slice(5, 7)) - 1]}
                    </Th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {zona.clientes.map((c, i) => {
                const en80 = i < zona.clientes80;
                return (
                  <tr
                    key={c.nit || `sin-nit-${i}`}
                    className={`border-t hover:bg-surface-hover ${
                      i === zona.clientes80 ? 'border-t-2 border-t-accent' : 'border-line'
                    }`}
                  >
                    <td className={`tabular whitespace-nowrap px-4 py-2 text-ink-faint ${en80 ? 'border-l-2 border-l-accent' : ''}`}>
                      {i + 1}
                    </td>
                    <td className="px-4 py-2">
                      <div className={`min-w-[10rem] max-w-[18rem] break-words ${en80 ? 'text-ink' : 'text-ink-muted'}`} title={`${c.nombre} · ${c.nit}`}>
                        {c.nombre}
                      </div>
                    </td>
                    <td className="tabular whitespace-nowrap px-4 py-2 text-right text-ink">{formatPrice(c.venta)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-2 text-right text-ink-muted">{pctFmt(c.pct)}</td>
                    <td className={`tabular whitespace-nowrap px-4 py-2 text-right ${en80 ? 'font-medium text-accent' : 'text-ink-muted'}`}>
                      {pctFmt(c.pctAcum)}
                    </td>
                    {porMes &&
                      c.porMes.map((v, j) => (
                        <td key={j} className="tabular whitespace-nowrap px-4 py-2 text-right text-ink-muted">
                          {v === 0 ? <span className="text-ink-faint">—</span> : formatPrice(v)}
                        </td>
                      ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-1 border-t border-line px-4 py-3 text-xs text-ink-faint">
        <p>
          <span className="mr-1 inline-block h-2.5 w-0.5 bg-accent align-middle" /> Clientes que hacen el 80 % de la venta de la
          zona; la línea marca el corte. La zona es la del vendedor que facturó: un cliente atendido por dos vendedores
          aparece en ambas zonas y una sola vez en Todas las zonas.
        </p>
        {data.mostradorExcluido !== 0 && (
          <p>Excluye VENTAS MOSTRADOR (NIT 22222222): {formatPrice(data.mostradorExcluido)} en el periodo, todas las zonas.</p>
        )}
        {data.mesesSinDato.length > 0 && (
          <p className="text-warn">⚠ Sin datos de zona para {data.mesesSinDato.map(mesCorto).join(', ')}.</p>
        )}
      </div>
    </div>
  );
}

/** Bloque de KPIs común a las dos vistas. */
function BloqueKpis({
  k,
  cartera,
  base,
  variacion,
  etiquetaVenta,
  mostrarDocumentos,
  hintClientes,
}: {
  k: Kpis | undefined;
  cartera: CarteraKpis | null | undefined;
  base: string;
  variacion: Respuesta['variacion'];
  etiquetaVenta: string;
  /** La vista año no la muestra; `k.documentos` se sigue calculando (ticket). */
  mostrarDocumentos: boolean;
  hintClientes: string;
}) {
  const dVenta = delta(variacion?.venta, '%', base);
  const pts = variacion?.margenPctPuntos;
  const pct90 = cartera?.pct90 ?? null;

  return (
    <>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard label={etiquetaVenta} {...kpiMoney(k?.venta ?? 0)} delta={dVenta.texto} tone={dVenta.tone} />
        <KpiCard
          label="Margen"
          value={k ? pctFmt(k.margenPct) : '—'}
          tone={(k?.margen ?? 0) >= 0 ? 'accent' : 'danger'}
          delta={
            pts === null || pts === undefined
              ? `sin ${base} comparable`
              : `${pts >= 0 ? '+' : ''}${(pts * 100).toFixed(1)} pp vs ${base}`
          }
          hint={k ? `${formatPrice(k.margen)} sobre ${formatPrice(k.costo)} de costo` : undefined}
        />
        {mostrarDocumentos && (
          <KpiCard label="Documentos" value={k ? miles(k.documentos) : '—'} hint={k ? `${miles(k.lineas)} líneas` : undefined} />
        )}
        <KpiCard
          label="Pedidos"
          value={k ? miles(k.pedidos) : '—'}
          hint="Pedidos distintos detrás de esos documentos; la venta de mostrador no lleva pedido"
        />
        <KpiCard label="Ticket promedio" {...kpiMoney(k?.ticketPromedio ?? 0)} hint="Venta ÷ documentos" />
        <KpiCard
          label="Clientes activos"
          value={k ? miles(k.clientesActivos) : '—'}
          hint={hintClientes}
        />
        <KpiCard
          label="Cartera abierta"
          {...kpiMoney(cartera?.totalAbierto ?? 0)}
          tone={pct90 !== null && pct90 > 0.2 ? 'danger' : pct90 !== null && pct90 > 0.1 ? 'warn' : 'neutral'}
          delta={pct90 !== null ? `${pctFmt(pct90)} con más de 90 días` : undefined}
          hint={cartera ? `${miles(cartera.terceros)} terceros · foto de hoy, no del periodo` : undefined}
        />
      </section>
    </>
  );
}

// ---- Vista ----

export default function GerenciaView() {
  const hoyMes = useMemo(() => new Date().toISOString().slice(0, 7), []);

  const [vista, setVista] = useState<'anio' | 'mes'>('anio');
  const [anio, setAnio] = useState(() => hoyMes.slice(0, 4));
  const [mes, setMes] = useState(hoyMes);

  const [vendedor, setVendedor] = useState('');
  const [linea, setLinea] = useState('');
  const [grupo, setGrupo] = useState('');
  const [clienteInput, setClienteInput] = useState('');
  const [cliente, setCliente] = useState('');
  const [page, setPage] = useState(1);

  const [d, setD] = useState<Respuesta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // El texto de cliente se debouncea: cada tecla dispararía un recálculo del mes.
  useEffect(() => {
    const t = setTimeout(() => setCliente(clienteInput.trim()), 350);
    return () => clearTimeout(t);
  }, [clienteInput]);

  // Cambiar de mes o de filtro vuelve a la primera página.
  useEffect(() => setPage(1), [mes, vendedor, linea, grupo, cliente]);

  // Periodo y filtros, SIN página: es la base del detalle de zona, que no debe
  // re-pedirse al paginar la tabla de documentos.
  const urlBase = useMemo(() => {
    const p = new URLSearchParams({ vista });
    if (vista === 'anio') {
      p.set('anio', anio);
    } else {
      p.set('mes', mes);
      if (vendedor) p.set('vendedor', vendedor);
      if (linea) p.set('linea', linea);
      if (grupo) p.set('grupo', grupo);
      if (cliente) p.set('cliente', cliente);
    }
    return `/api/gerencia?${p}`;
  }, [vista, anio, mes, vendedor, linea, grupo, cliente]);

  const url = vista === 'anio' ? urlBase : `${urlBase}&page=${page}`;

  const cargar = useCallback(async () => {
    setLoading(true);
    // .catch(() => null) sobre el FETCH, no sólo sobre el .json(): un fetch que
    // rechaza (504 que corta la conexión, red caída) no debe tumbar la vista.
    const res = await fetch(url).catch(() => null);
    if (!res) {
      setError('No se pudo contactar al servidor');
      setLoading(false);
      return;
    }
    const json = (await res.json().catch(() => null)) as Respuesta | null;
    if (!json) {
      setError(`Respuesta ilegible (HTTP ${res.status})`);
    } else {
      setError(json.ok === false ? json.mensaje ?? 'Error desconocido' : null);
      setD(json);
    }
    setLoading(false);
  }, [url]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!cancelled) await cargar();
    })();
    return () => {
      cancelled = true;
    };
  }, [cargar]);

  const k = d?.kpis;
  const detalle = d?.vista === 'mes' && d?.detalle === true;
  const hayFiltro = !!(vendedor || linea || grupo || cliente);

  const puntosAnio = (d?.serie ?? []).map((s) => ({
    clave: s.mes,
    etiqueta: MESES_CORTO[Number(s.mes.split('-')[1]) - 1] ?? s.mes,
    venta: s.venta,
    costo: s.costo,
    margen: s.margen,
    documentos: s.documentos,
    sinDatos: s.sinDatos,
    parcial: s.parcial,
  }));

  const puntosMes = (d?.serieDia ?? []).map((s) => ({
    clave: s.fecha,
    etiqueta: s.fecha.slice(8),
    venta: s.venta,
    costo: s.costo,
    margen: s.margen,
    documentos: s.documentos,
  }));

  const subtitle = (
    <>
      {loading && <span className="block">Calculando indicadores…</span>}
      {error && <span className="block text-danger">No se pudo cargar: {error}</span>}
      {(d?.avisos ?? []).map((a) => (
        <span key={a} className="block text-warn">
          ⚠ {a}
        </span>
      ))}
      {!loading && !error && d && (
        <span className="tabular block text-xs text-ink-faint">
          {d.vista === 'anio'
            ? `Año ${d.anio} · ${d.mesesConDatos ?? 0} de 12 meses construidos`
            : `${mesLargo(d.mes ?? mes)}${detalle ? ' · mes en curso' : ' · mes cerrado'}`}
          {k ? ` · ${miles(k.documentos)} documentos · ${miles(k.lineas)} líneas` : ''}
        </span>
      )}
    </>
  );

  const totalPaginas = d?.documentos ? Math.max(1, Math.ceil(d.documentos.total / d.documentos.pageSize)) : 1;

  return (
    <div className="space-y-8">
      <PageHeader title="Gerencia" subtitle={subtitle} />

      {/* Toggle Año / Mes */}
      <div className="flex flex-wrap items-center gap-2">
        <FilterButton active={vista === 'anio'} onClick={() => setVista('anio')}>
          Año
        </FilterButton>
        <FilterButton active={vista === 'mes'} onClick={() => setVista('mes')}>
          Mes
        </FilterButton>

        <span className="mx-2 h-6 w-px bg-line" />

        {vista === 'anio' ? (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setAnio(String(Number(anio) - 1))}
              className="rounded border border-line px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              aria-label="Año anterior"
            >
              ←
            </button>
            <span className="tabular min-w-[4rem] text-center font-serif text-base font-semibold text-ink">{anio}</span>
            <button
              onClick={() => setAnio(String(Number(anio) + 1))}
              className="rounded border border-line px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              aria-label="Año siguiente"
            >
              →
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setMes(desplazarMes(mes, -1))}
              className="rounded border border-line px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              aria-label="Mes anterior"
            >
              ←
            </button>
            <select
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              className="rounded border border-line bg-surface px-3 py-1.5 text-sm text-ink"
            >
              {(d?.mesesDisponibles ?? [mes]).map((m) => (
                <option key={m} value={m}>
                  {mesLargo(m)}
                </option>
              ))}
            </select>
            <button
              onClick={() => setMes(desplazarMes(mes, 1))}
              className="rounded border border-line px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              aria-label="Mes siguiente"
            >
              →
            </button>
          </div>
        )}
      </div>

      {/* Filtros: sólo cuando hay detalle de línea (mes en curso) */}
      {vista === 'mes' && detalle && d?.filtros && (
        <Card>
          <div className="flex flex-wrap items-end gap-3 p-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Vendedor</span>
              <select
                value={vendedor}
                onChange={(e) => setVendedor(e.target.value)}
                className="min-w-[12rem] rounded border border-line bg-surface px-3 py-2 text-sm text-ink"
              >
                <option value="">Todos</option>
                {d.filtros.vendedores.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Línea</span>
              <select
                value={linea}
                onChange={(e) => setLinea(e.target.value)}
                className="min-w-[12rem] rounded border border-line bg-surface px-3 py-2 text-sm text-ink"
              >
                <option value="">Todas</option>
                {d.filtros.lineas.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Grupo</span>
              <select
                value={grupo}
                onChange={(e) => setGrupo(e.target.value)}
                className="min-w-[12rem] rounded border border-line bg-surface px-3 py-2 text-sm text-ink"
              >
                <option value="">Todos</option>
                {d.filtros.grupos.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Cliente</span>
              <input
                type="text"
                value={clienteInput}
                onChange={(e) => setClienteInput(e.target.value)}
                placeholder="Nombre o NIT…"
                className="min-w-[14rem] rounded border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint"
              />
            </label>

            {hayFiltro && (
              <button
                onClick={() => {
                  setVendedor('');
                  setLinea('');
                  setGrupo('');
                  setClienteInput('');
                }}
                className="rounded border border-line px-3 py-2 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        </Card>
      )}

      <BloqueKpis
        k={k}
        cartera={d?.cartera}
        base={
          vista === 'anio'
            ? d?.anioAnterior
              ? rangoCorto(d.anioAnterior.rango)
              : 'año anterior'
            : 'mes anterior'
        }
        variacion={d?.variacion}
        etiquetaVenta={vista === 'anio' ? 'Venta neta del año' : 'Venta neta del mes'}
        mostrarDocumentos={vista === 'mes'}
        hintClientes={
          vista === 'anio'
            ? `NITs con al menos un documento, ${d?.rango ? rangoCorto(d.rango) : anio}`
            : `NITs con al menos un documento en ${mesCorto(d?.mes ?? mes)}`
        }
      />

      {/* Gráfico principal */}
      <section className="space-y-3">
        <SectionTitle>{vista === 'anio' ? 'Venta y costo por mes' : 'Venta y costo por día'}</SectionTitle>
        <Card>
          {vista === 'anio' ? (
            <GraficoBarras puntos={puntosAnio} mostrarPct />
          ) : detalle ? (
            <GraficoBarras puntos={puntosMes} />
          ) : (
            <EmptyState
              title="Sin serie diaria"
              hint="El detalle día a día sólo se conserva del mes en curso"
            />
          )}
        </Card>
      </section>

      {/* Comparativo interanual */}
      {vista === 'anio' && d?.anioAnterior && (
        <section className="space-y-3">
          <SectionTitle>Comparativo con {d.anioAnterior.anio}</SectionTitle>
          <Card>
            <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">Venta {d.anioAnterior.anio}</div>
                <div className="tabular mt-2 font-serif text-2xl font-semibold text-ink" title={formatPrice(d.anioAnterior.kpis.venta)}>
                  {kpiMoney(d.anioAnterior.kpis.venta).value}
                </div>
                <div className="mt-1 text-xs text-ink-faint">{rangoCorto(d.anioAnterior.rango)}</div>
              </div>
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-ink-muted">Margen {d.anioAnterior.anio}</div>
                <div className="tabular mt-2 font-serif text-2xl font-semibold text-ink">
                  {pctFmt(d.anioAnterior.kpis.margenPct)}
                </div>
                <div className="mt-1 text-xs text-ink-faint" title={formatPrice(d.anioAnterior.kpis.margen)}>
                  {kpiMoney(d.anioAnterior.kpis.margen).value} · {rangoCorto(d.anioAnterior.rango)}
                </div>
              </div>
            </div>
            {d.anioAnterior.mesesConDatos < d.anioAnterior.mesesEsperados && (
              <p className="border-t border-line px-6 py-3 text-xs text-warn">
                ⚠ {rangoCorto(d.anioAnterior.rango)} tiene {d.anioAnterior.mesesConDatos} de{' '}
                {d.anioAnterior.mesesEsperados} meses construidos: la comparación no es de periodos completos.
              </p>
            )}
          </Card>
        </section>
      )}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        {MOSTRAR_MARGEN_POR_LINEA && (
          <section className="space-y-3">
            <SectionTitle>Margen por línea de producto</SectionTitle>
            <Card className="overflow-hidden">
              <Ranking filas={d?.porLinea ?? []} etiqueta="Línea" vacio="Sin líneas en el periodo" />
            </Card>
          </section>
        )}

        <section className="space-y-3">
          <SectionTitle>Margen por proveedor</SectionTitle>
          <Card className="overflow-hidden">
            <Ranking
              filas={d?.porProveedor?.filas ?? []}
              etiqueta="Proveedor"
              vacio="Sin proveedores en el periodo"
              otros={
                d?.porProveedor?.otros
                  ? { nombre: `Otros (${miles(d.porProveedor.otros.n)} proveedores)`, ...d.porProveedor.otros }
                  : null
              }
            />
            {!!d?.porProveedor?.mesesSinDato.length && (
              <p className="border-t border-line px-4 py-3 text-xs text-warn">
                ⚠ Sin datos de proveedor para {d.porProveedor.mesesSinDato.map(mesCorto).join(', ')}.
              </p>
            )}
          </Card>
        </section>

        <section className="space-y-3">
          <SectionTitle>Vendedores</SectionTitle>
          <Card className="overflow-hidden">
            <Ranking filas={d?.porVendedor ?? []} etiqueta="Vendedor" vacio="Sin vendedores en el periodo" />
          </Card>
        </section>
      </div>

      <section className="space-y-3">
        <SectionTitle>Clientes por zona</SectionTitle>
        <Card className="overflow-hidden">
          {d?.clientesPorZona ? (
            <ParetoZonas data={d.clientesPorZona} urlBase={urlBase} />
          ) : (
            <EmptyState title="Sin clientes por zona en el periodo" />
          )}
        </Card>
      </section>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        <section className="space-y-3">
          <SectionTitle>Top 10 clientes por valor</SectionTitle>
          <Card className="overflow-hidden">
            <Ranking filas={d?.topClientes ?? []} etiqueta="Cliente" vacio="Sin clientes en el periodo" />
          </Card>
        </section>

        <section className="space-y-3">
          <SectionTitle>Top 10 productos por valor</SectionTitle>
          <Card className="overflow-hidden">
            <Ranking filas={d?.topProductos ?? []} etiqueta="Producto" vacio="Sin productos en el periodo" />
          </Card>
        </section>
      </div>

      {/* Tabla de documentos del mes, paginada */}
      {vista === 'mes' && (
        <section className="space-y-3">
          <SectionTitle>Documentos del mes</SectionTitle>
          <Card className="overflow-hidden">
            {!detalle ? (
              <EmptyState
                title="Sin detalle de documentos"
                hint="Sólo el mes en curso conserva el detalle línea a línea"
              />
            ) : !d?.documentos?.filas.length ? (
              <EmptyState
                title="Sin documentos"
                hint={hayFiltro ? 'Ningún documento cumple los filtros' : undefined}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
                  <p className="text-xs text-ink-muted">
                    {miles(d.documentos.total)} documentos
                    {hayFiltro ? ' (filtrados)' : ''} · página {d.documentos.page} de {totalPaginas}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={d.documentos.page <= 1}
                      className="rounded border border-line px-2.5 py-1 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-40"
                    >
                      ←
                    </button>
                    <button
                      onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}
                      disabled={d.documentos.page >= totalPaginas}
                      className="rounded border border-line px-2.5 py-1 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-40"
                    >
                      →
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-sm">
                    <thead className="bg-surface-muted">
                      <tr>
                        <Th>Documento</Th>
                        <Th>Fecha</Th>
                        <Th>Cliente</Th>
                        <Th>Vendedor</Th>
                        <Th align="center">Líneas</Th>
                        <Th align="right">Venta</Th>
                        <Th align="right">Margen</Th>
                        <Th align="right">%</Th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {d.documentos.filas.map((f) => (
                        <tr key={f.documento} className="hover:bg-surface-hover">
                          <td className="px-4 py-2.5">
                            <div className="tabular font-mono text-xs text-ink">{f.documento}</div>
                            <div className="mt-0.5 text-[11px] text-ink-faint">
                              {f.esNotaCredito ? 'Nota crédito' : 'Factura'}
                              {f.numeroPedido ? ` · pedido ${f.numeroPedido}` : ''}
                            </div>
                          </td>
                          <td className="tabular whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted">{f.fecha}</td>
                          <td className="px-4 py-2.5">
                            <div className="max-w-[18rem] truncate text-ink" title={f.tercero}>
                              {f.tercero}
                            </div>
                            <div className="tabular mt-0.5 text-[11px] text-ink-faint">{f.nitTercero}</div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-ink-muted">{f.vendedor}</td>
                          <td className="tabular px-4 py-2.5 text-center text-ink-muted">{f.lineas}</td>
                          <td className="tabular whitespace-nowrap px-4 py-2.5 text-right text-ink">
                            {formatPrice(f.venta)}
                          </td>
                          <td className="tabular whitespace-nowrap px-4 py-2.5 text-right text-ink-muted">
                            {formatPrice(f.margen)}
                          </td>
                          <td
                            className={`tabular whitespace-nowrap px-4 py-2.5 text-right font-medium ${
                              f.margenPct < 0 ? 'text-danger' : 'text-accent'
                            }`}
                          >
                            {pctFmt(f.margenPct)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </section>
      )}
    </div>
  );
}
