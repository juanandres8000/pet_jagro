'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { PageHeader, SectionTitle, KpiCard, Card, Th, EmptyState, FilterButton, Button } from '@/components/ui';
import { formatPrice, kpiMoney } from '@/lib/format';

/**
 * Apartado Comercial (vendedores): venta acumulada del año en curso por zona,
 * pareto de clientes de la zona y consulta por cliente (compras por mes y
 * línea de producto × año).
 *
 * No calcula nada de negocio: todo llega resuelto de /api/comercial, que reusa
 * el mismo pareto por zona que Gerencia (lib/hgi/comercial.ts).
 */

const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;
const miles = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 0 });
const mesAbr = (mes: string) => MESES_CORTO[Number(mes.slice(5, 7)) - 1] ?? mes;
const mesCorto = (mes: string) => `${mesAbr(mes)} ${mes.slice(0, 4)}`;
/** Millones con un decimal y sin "$": "33,7". Para las columnas por mes, que no caben con el valor completo. */
const millones = (v: number) => (v / 1_000_000).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Responsive. El contenido tope es max-w-6xl y desde lg el sidebar come 256 px:
 * diez columnas de meses no caben hasta 2xl, ni siquiera en millones. Debajo de
 * 2xl los meses del pareto se ven en la ficha del cliente y los de línea × año
 * se despliegan tocando la fila. Clases literales: Tailwind purga las interpoladas.
 */
const SOLO_SM = 'hidden sm:table-cell';
const SOLO_2XL = 'hidden 2xl:table-cell';
/** 'YYYY-MM-DD' → "22 oct 2026". */
const fechaCorta = (iso: string) => `${Number(iso.slice(8, 10))} ${mesAbr(iso)} ${iso.slice(0, 4)}`;

// ---- Tipos de la respuesta de /api/comercial ----

interface Resumen {
  ok: boolean;
  mensaje?: string;
  anio: string;
  corte: string | null;
  meses: string[];
  zonas: Array<{ zona: string; venta: number; clientes80: number; clientes: number }>;
  mostradorExcluido: number;
  mesesSinDato: string[];
  avisos?: string[];
}

interface Tendencia {
  /** Índice en `meses` del último mes cerrado comparado. */
  mes: number;
  ultimo: number;
  promedio: number;
  variacion: number;
  baja: boolean;
}

interface ClienteZona {
  nit: string;
  nombre: string;
  venta: number;
  pct: number;
  pctAcum: number;
  porMes: number[];
  /** Último mes cerrado vs. promedio de los 3 anteriores (null = sin base). */
  tendencia?: Tendencia | null;
}

interface ZonaDetalle {
  meses: string[];
  zona: { zona: string; venta: number; clientes80: number; clientes: ClienteZona[]; porMes?: number[] } | null;
}

interface ClienteResp {
  ok: boolean;
  mensaje?: string;
  anio: string;
  corte: string | null;
  meses: string[];
  cliente: { nit: string; nombre: string; venta: number; porMes: number[]; zonas: Array<{ zona: string; venta: number }> };
  lineas: Array<{ linea: string; venta: number; unidades: number; porMes: number[] }>;
  totalLineas: number;
  lineaSinDato: string[];
  avisos: string[];
}

/** fetch → JSON que nunca rechaza: un 504 o la red caída no tumban la vista. */
async function pedir<T>(url: string): Promise<T | null> {
  const res = await fetch(url).catch(() => null);
  if (!res) return null;
  return (await res.json().catch(() => null)) as T | null;
}

// ---- Venta acumulada por zona ----

function ZonasResumen({ data, zonaSel, onZona }: { data: Resumen; zonaSel: string; onZona: (z: string) => void }) {
  const [todas, ...zonas] = data.zonas;
  const max = Math.max(...zonas.map((z) => z.venta), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-surface-muted">
          <tr>
            <Th>Zona</Th>
            <Th align="right">Venta neta</Th>
            <Th align="right">% del total</Th>
            <Th align="right" className={SOLO_SM}>
              Clientes
            </Th>
            <Th align="right" className={SOLO_SM}>
              Hacen el 80 %
            </Th>
            <Th className={`w-1/3 ${SOLO_SM}`} />
          </tr>
        </thead>
        <tbody>
          {zonas.map((z) => {
            const activa = z.zona === zonaSel;
            return (
              <tr
                key={z.zona}
                onClick={() => onZona(z.zona)}
                className={`cursor-pointer border-t border-line hover:bg-surface-hover ${activa ? 'bg-surface-hover' : ''}`}
              >
                <td className={`whitespace-nowrap px-4 py-2 ${activa ? 'border-l-2 border-l-accent font-medium text-accent' : 'text-ink'}`}>
                  {z.zona}
                </td>
                <td className="tabular whitespace-nowrap px-4 py-2 text-right text-ink">{formatPrice(z.venta)}</td>
                <td className="tabular whitespace-nowrap px-4 py-2 text-right text-ink-muted">
                  {todas ? pctFmt(todas.venta === 0 ? 0 : z.venta / todas.venta) : '—'}
                </td>
                <td className={`tabular whitespace-nowrap px-4 py-2 text-right text-ink-muted ${SOLO_SM}`}>{miles(z.clientes)}</td>
                <td className={`tabular whitespace-nowrap px-4 py-2 text-right text-ink-muted ${SOLO_SM}`}>{miles(z.clientes80)}</td>
                <td className={`px-4 py-2 ${SOLO_SM}`}>
                  <div className="h-2 rounded bg-surface-muted">
                    <div className="h-2 rounded bg-accent" style={{ width: `${Math.max(0, (z.venta / max) * 100)}%` }} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
        {todas && (
          <tfoot>
            <tr
              onClick={() => onZona(todas.zona)}
              className={`cursor-pointer border-t-2 border-line font-semibold hover:bg-surface-hover ${
                todas.zona === zonaSel ? 'bg-surface-hover text-accent' : 'text-ink'
              }`}
            >
              <td className="px-4 py-2">{todas.zona}</td>
              <td className="tabular whitespace-nowrap px-4 py-2 text-right">{formatPrice(todas.venta)}</td>
              <td className="tabular whitespace-nowrap px-4 py-2 text-right">100,0%</td>
              <td className={`tabular whitespace-nowrap px-4 py-2 text-right ${SOLO_SM}`}>{miles(todas.clientes)}</td>
              <td className={`tabular whitespace-nowrap px-4 py-2 text-right ${SOLO_SM}`}>{miles(todas.clientes80)}</td>
              <td className={SOLO_SM} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// ---- Barras por mes con valor exacto ----

/**
 * Barras horizontales, una por mes, con el valor COMPLETO al lado: en vertical
 * no cabe "$ 33.712.345" sobre diez barras en un celular. Sirve para la compra
 * de un cliente y para la venta de una zona. El último mes puede ir a medias
 * (`enCurso`) y se marca con asterisco. Con `variacion`, cada mes cerrado
 * muestra el cambio contra el anterior.
 */
function BarrasMes({
  meses,
  valores,
  enCurso,
  variacion = false,
}: {
  meses: string[];
  valores: number[];
  enCurso: boolean;
  variacion?: boolean;
}) {
  const max = Math.max(...valores.map(Math.abs), 1);
  return (
    <div className="grid grid-cols-[3rem_1fr_auto] items-center gap-x-3 gap-y-1.5 px-4 py-4 text-xs sm:text-sm">
      {valores.map((v, i) => {
        const actual = enCurso && i === valores.length - 1;
        const previo = i > 0 ? valores[i - 1] : 0;
        const delta = variacion && i > 0 && !actual && previo > 0 ? (v - previo) / previo : null;
        return (
          <div key={meses[i]} className="contents">
            <div className="text-ink-muted">
              {mesAbr(meses[i])}
              {actual ? '*' : ''}
            </div>
            <div className="h-3 rounded bg-surface-muted" title={`${mesCorto(meses[i])}: ${formatPrice(v)}`}>
              <div
                className={`h-3 rounded ${v < 0 ? 'bg-danger' : actual ? 'bg-accent/50' : 'bg-accent'}`}
                style={{ width: `${(Math.abs(v) / max) * 100}%`, minWidth: v === 0 ? 0 : 2 }}
              />
            </div>
            <div className="tabular whitespace-nowrap text-right text-ink">
              {v === 0 ? <span className="text-ink-faint">—</span> : formatPrice(v)}
              {variacion && (
                <span
                  className={`ml-2 inline-block w-14 text-right text-xs ${
                    delta === null ? 'text-ink-faint' : delta < 0 ? 'text-danger' : 'text-accent'
                  }`}
                  title={delta === null ? undefined : 'Contra el mes anterior'}
                >
                  {delta === null ? '' : `${delta < 0 ? '▼' : '▲'} ${pctFmt(Math.abs(delta))}`}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---- Clientes de la zona: pareto y compras por mes ----

/** Cabeceras compactas (px-2 en celular): el <Th> con px-4 fijo no cabe en 390 px. */
const TH_LINEA = 'px-2 py-3 text-xs font-semibold uppercase tracking-wider text-ink-muted sm:px-4';
const TH_MATRIZ = 'px-3 py-3 text-xs font-semibold uppercase tracking-wider text-ink-muted';

/** Variación de la tendencia: "▼ 40,0%" / "▲ 12,5%". */
function TextoTendencia({ t, meses }: { t: Tendencia | null | undefined; meses: string[] }) {
  if (!t) return <span className="text-ink-faint">—</span>;
  return (
    <span
      className={t.baja ? 'font-medium text-danger' : t.variacion < 0 ? 'text-ink-muted' : 'text-accent'}
      title={`${mesCorto(meses[t.mes])}: ${formatPrice(t.ultimo)} contra un promedio de ${formatPrice(
        Math.round(t.promedio),
      )} en los meses anteriores`}
    >
      {t.variacion < 0 ? '▼' : '▲'} {pctFmt(Math.abs(t.variacion))}
    </span>
  );
}

/** CSV para Excel en español: separador ";", BOM UTF-8 y decimales con coma. */
function descargarCsv(zona: string, anio: string, meses: string[], filas: Array<{ c: ClienteZona; i: number }>) {
  const celda = (x: string | number) => {
    const t = String(x);
    return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const pct = (v: number) => (v * 100).toFixed(1).replace('.', ',');
  const cab = ['#', 'NIT', 'Cliente', ...meses.map(mesCorto), 'Total', '% zona', '% acumulado', 'Variación último mes cerrado (%)'];
  const lineas = filas.map(({ c, i }) => [
    i + 1,
    c.nit,
    c.nombre,
    ...c.porMes.map((v) => Math.round(v)),
    Math.round(c.venta),
    pct(c.pct),
    pct(c.pctAcum),
    c.tendencia ? pct(c.tendencia.variacion) : '',
  ]);
  const csv = '﻿' + [cab, ...lineas].map((l) => l.map(celda).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `clientes-por-mes-${zona.toLowerCase().replace(/\s+/g, '-')}-${anio}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Vista = 'pareto' | 'meses';
type Orden = 'venta' | 'caida';

function ClientesZona({
  detalle,
  cargando,
  nitSel,
  onCliente,
  anio,
}: {
  detalle: ZonaDetalle | null;
  cargando: boolean;
  nitSel: string;
  onCliente: (nit: string) => void;
  anio: string;
}) {
  const [vista, setVista] = useState<Vista>('pareto');
  const [buscar, setBuscar] = useState('');
  const [orden, setOrden] = useState<Orden>('venta');
  const [soloBajan, setSoloBajan] = useState(false);
  const zona = detalle?.zona ?? null;
  const meses = detalle?.meses ?? [];
  const q = buscar.trim().toLowerCase();
  // Los filtros sólo ocultan filas: el # y el % acumulado siguen siendo los del pareto completo.
  const filas = useMemo(() => {
    const base = (zona?.clientes ?? [])
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => !q || c.nombre.toLowerCase().includes(q) || c.nit.toLowerCase().includes(q));
    if (vista === 'pareto') return base;
    const fil = soloBajan ? base.filter(({ c }) => c.tendencia?.baja) : base;
    if (orden === 'caida') {
      // Por pesos perdidos, no por %: un −100 % de un cliente de $ 200.000 no debe
      // tapar a uno grande que cayó 40 %.
      const caida = (t?: Tendencia | null) => (t ? t.promedio - t.ultimo : -Infinity);
      return [...fil].sort((a, b) => caida(b.c.tendencia) - caida(a.c.tendencia) || a.i - b.i);
    }
    return fil;
  }, [zona, q, vista, orden, soloBajan]);
  const bajan = useMemo(() => (zona?.clientes ?? []).filter((c) => c.tendencia?.baja).length, [zona]);

  if (!zona) {
    return (
      <div className="px-4 py-8 text-center text-sm text-ink-muted">
        {cargando ? 'Cargando clientes de la zona…' : 'No se pudo cargar el detalle de la zona'}
      </div>
    );
  }

  const mesComparado = zona.clientes.find((c) => c.tendencia)?.tendencia?.mes;
  const totalMes = zona.porMes ?? meses.map((_, j) => zona.clientes.reduce((s, c) => s + c.porMes[j], 0));

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-line px-4 py-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Buscar cliente</span>
          <input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder="Nombre o NIT"
            className="min-w-[16rem] rounded border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint"
          />
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Ver</span>
          <div className="flex gap-2">
            <FilterButton active={vista === 'pareto'} onClick={() => setVista('pareto')}>
              Ranking
            </FilterButton>
            <FilterButton active={vista === 'meses'} onClick={() => setVista('meses')}>
              Compras por mes
            </FilterButton>
          </div>
        </div>
        <p className="text-xs text-ink-faint">Haga clic en un cliente para ver sus compras por mes y por línea.</p>
      </div>

      {vista === 'meses' && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line bg-cream px-4 py-3 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">Ordenar por</span>
            <FilterButton active={orden === 'venta'} onClick={() => setOrden('venta')}>
              Venta
            </FilterButton>
            <FilterButton active={orden === 'caida'} onClick={() => setOrden('caida')}>
              Caída en $
            </FilterButton>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-ink">
            <input type="checkbox" checked={soloBajan} onChange={(e) => setSoloBajan(e.target.checked)} className="accent-accent" />
            Sólo los que bajan <span className="tabular text-danger">({miles(bajan)})</span>
          </label>
          <Button variant="secondary" onClick={() => descargarCsv(zona.zona, anio, meses, filas)}>
            Descargar Excel
          </Button>
        </div>
      )}

      <div className={`max-h-[560px] overflow-auto transition-opacity ${cargando ? 'opacity-50' : ''}`}>
        {vista === 'pareto' ? (
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-surface-muted">
              <tr>
                <th className={`${TH_LINEA} text-left`}>#</th>
                <th className={`${TH_LINEA} text-left`}>Cliente</th>
                <th className={`${TH_LINEA} text-right`}>Venta neta</th>
                <th className={`${TH_LINEA} text-right ${SOLO_SM}`} title="Qué parte de la venta de la zona compró este cliente">
                  % zona
                </th>
                <th
                  className={`${TH_LINEA} text-right ${SOLO_SM}`}
                  title="Suma del % zona de este cliente y de todos los que están por encima en la lista"
                >
                  % acum.
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.map(({ c, i }) => {
                const en80 = i < zona.clientes80;
                const activo = c.nit === nitSel;
                return (
                  <tr
                    key={c.nit || `sin-nit-${i}`}
                    onClick={() => c.nit && onCliente(c.nit)}
                    className={`cursor-pointer border-t hover:bg-surface-hover ${activo ? 'bg-surface-hover' : ''} ${
                      !q && i === zona.clientes80 ? 'border-t-2 border-t-accent' : 'border-line'
                    }`}
                  >
                    <td className={`tabular whitespace-nowrap px-2 py-2 sm:px-4 align-top text-ink-faint ${en80 ? 'border-l-2 border-l-accent' : ''}`}>
                      {i + 1}
                    </td>
                    <td className="px-2 py-2 sm:px-4">
                      <div
                        className={`min-w-[7rem] break-words ${activo ? 'font-medium text-accent' : en80 ? 'text-ink' : 'text-ink-muted'}`}
                        title={`${c.nombre} · ${c.nit}`}
                      >
                        {c.nombre}
                      </div>
                    </td>
                    <td className="tabular whitespace-nowrap px-2 py-2 sm:px-4 text-right align-top text-ink">{formatPrice(c.venta)}</td>
                    <td className={`tabular whitespace-nowrap px-2 py-2 sm:px-4 text-right align-top text-ink-muted ${SOLO_SM}`}>
                      {pctFmt(c.pct)}
                    </td>
                    <td
                      className={`tabular whitespace-nowrap px-2 py-2 sm:px-4 text-right align-top ${SOLO_SM} ${
                        en80 ? 'font-medium text-accent' : 'text-ink-muted'
                      }`}
                    >
                      {pctFmt(c.pctAcum)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className={`${TH_MATRIZ} sticky left-0 top-0 z-30 min-w-[10rem] bg-surface-muted text-left sm:min-w-[16rem]`}>
                  Cliente
                </th>
                <th
                  className={`${TH_MATRIZ} sticky top-0 z-20 whitespace-nowrap bg-surface-muted text-right`}
                  title="Último mes cerrado contra el promedio de los 3 meses anteriores"
                >
                  Tendencia
                </th>
                {meses.map((m, j) => (
                  <th
                    key={m}
                    className={`${TH_MATRIZ} sticky top-0 z-20 whitespace-nowrap bg-surface-muted text-right ${
                      j === mesComparado ? 'text-ink' : ''
                    }`}
                  >
                    {mesAbr(m)}
                    {j === meses.length - 1 ? '*' : ''}
                  </th>
                ))}
                <th className={`${TH_MATRIZ} sticky top-0 z-20 bg-surface-muted text-right`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(({ c, i }) => {
                const activo = c.nit === nitSel;
                const fondo = activo ? 'bg-surface-hover' : 'bg-surface';
                return (
                  <tr key={c.nit || `sin-nit-${i}`} onClick={() => c.nit && onCliente(c.nit)} className="group cursor-pointer">
                    <td
                      className={`sticky left-0 z-10 border-t border-line px-3 py-2 group-hover:bg-surface-hover ${fondo} ${
                        activo ? 'font-medium text-accent' : 'text-ink'
                      }`}
                      title={`${c.nombre} · ${c.nit}`}
                    >
                      <span className="tabular mr-1 text-xs text-ink-faint">{i + 1}</span> {c.nombre}
                    </td>
                    <td className={`tabular whitespace-nowrap border-t border-line px-3 py-2 text-right group-hover:bg-surface-hover ${fondo}`}>
                      <TextoTendencia t={c.tendencia} meses={meses} />
                    </td>
                    {c.porMes.map((v, j) => (
                      <td
                        key={j}
                        className={`tabular whitespace-nowrap border-t border-line px-3 py-2 text-right group-hover:bg-surface-hover ${fondo} ${
                          j === c.tendencia?.mes && c.tendencia.baja ? 'text-danger' : 'text-ink-muted'
                        }`}
                      >
                        {v === 0 ? <span className="text-ink-faint">—</span> : formatPrice(v)}
                      </td>
                    ))}
                    <td className={`tabular whitespace-nowrap border-t border-line px-3 py-2 text-right text-ink group-hover:bg-surface-hover ${fondo}`}>
                      {formatPrice(c.venta)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {!q && !soloBajan && (
              <tfoot>
                <tr className="font-semibold text-ink">
                  <td className="sticky left-0 z-10 border-t-2 border-line bg-surface px-3 py-2">Total {zona.zona}</td>
                  <td className="border-t-2 border-line bg-surface px-3 py-2" />
                  {totalMes.map((v, j) => (
                    <td key={j} className="tabular whitespace-nowrap border-t-2 border-line bg-surface px-3 py-2 text-right">
                      {formatPrice(v)}
                    </td>
                  ))}
                  <td className="tabular whitespace-nowrap border-t-2 border-line bg-surface px-3 py-2 text-right">
                    {formatPrice(zona.venta)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        )}
        {filas.length === 0 && (
          <EmptyState title={soloBajan && !q ? 'Ningún cliente bajó sus compras' : 'Ningún cliente coincide con la búsqueda'} />
        )}
      </div>
      <div className="space-y-1 border-t border-line px-4 py-3 text-xs text-ink-faint">
        {vista === 'pareto' ? (
          <>
            <p>
              <b className="font-medium text-ink-muted">% zona</b>: qué parte de la venta de la zona compró el cliente.{' '}
              <b className="font-medium text-ink-muted">% acum.</b>: el % zona de este cliente sumado al de todos los que
              están por encima en la lista. Cuando llega al 80 % se traza la línea: esos clientes hacen el 80 % de la venta.
            </p>
            <p>
              <span className="mr-1 inline-block h-2.5 w-0.5 bg-accent align-middle" /> La zona es la del vendedor que facturó:
              un cliente atendido por dos vendedores aparece en ambas zonas y una sola vez en Todas las zonas.
            </p>
          </>
        ) : (
          <>
            <p>
              <b className="font-medium text-ink-muted">Tendencia</b>: el último mes cerrado
              {mesComparado !== undefined ? ` (${mesCorto(meses[mesComparado])})` : ''} contra el promedio de los 3 meses
              anteriores. En rojo, los que bajaron 30 % o más. «Caída en $» pone primero a los que más pesos dejaron
              de comprar. Pase el cursor por la tendencia para ver los valores.
            </p>
            <p>* Mes en curso, todavía incompleto. Deslice la tabla a la derecha para ver todos los meses.</p>
          </>
        )}
      </div>
    </div>
  );
}

// ---- Consulta por cliente ----

/**
 * Cabecera de la tabla de líneas. No usa <Th>: su px-4 fijo no deja el padding
 * compacto que hace falta para caber en 390 px.
 */
const TD_LINEA = 'tabular whitespace-nowrap px-2 py-2 text-right sm:px-4';

/**
 * Línea de producto × año. Desde 2xl, una columna por mes (en millones). Debajo,
 * línea, venta, % y unidades; los meses se despliegan tocando la fila.
 */
function TablaLineas({ lineas, meses, total }: { lineas: ClienteResp['lineas']; meses: string[]; total: number }) {
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const alternar = (linea: string) =>
    setAbiertas((prev) => {
      const sig = new Set(prev);
      if (sig.has(linea)) sig.delete(linea);
      else sig.add(linea);
      return sig;
    });
  const columnas = 4;

  return (
    <table className="w-full text-xs sm:text-sm">
      <thead className="bg-surface-muted">
        <tr>
          <th className={`${TH_LINEA} text-left`}>Línea</th>
          <th className={`${TH_LINEA} text-right`}>Venta neta</th>
          <th className={`${TH_LINEA} text-right`}>%</th>
          <th className={`${TH_LINEA} text-right`}>
            <span className="sm:hidden">Unid.</span>
            <span className="hidden sm:inline">Unidades</span>
          </th>
          {meses.map((m) => (
            <th key={m} className={`${TH_LINEA} text-right ${SOLO_2XL}`}>
              {mesAbr(m)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lineas.map((l) => {
          const abierta = abiertas.has(l.linea);
          return (
            <Fragment key={l.linea}>
              <tr
                onClick={() => alternar(l.linea)}
                aria-expanded={abierta}
                className="cursor-pointer border-t border-line hover:bg-surface-hover 2xl:cursor-default"
              >
                <td className="px-2 py-2 text-ink sm:px-4">
                  <span className="mr-1 inline-block w-3 text-ink-faint 2xl:hidden">{abierta ? '▾' : '▸'}</span>
                  {l.linea}
                </td>
                <td className={`${TD_LINEA} text-ink`}>{formatPrice(l.venta)}</td>
                <td className={`${TD_LINEA} text-ink-muted`}>{pctFmt(total === 0 ? 0 : l.venta / total)}</td>
                <td className={`${TD_LINEA} text-ink-muted`}>{miles(l.unidades)}</td>
                {l.porMes.map((v, j) => (
                  <td key={j} title={formatPrice(v)} className={`${TD_LINEA} text-ink-muted ${SOLO_2XL}`}>
                    {v === 0 ? <span className="text-ink-faint">—</span> : millones(v)}
                  </td>
                ))}
              </tr>
              {abierta && (
                <tr className="bg-cream 2xl:hidden">
                  <td colSpan={columnas} className="px-2 py-3 sm:px-4">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-5">
                      {meses.map((m, j) => (
                        <div key={m} className="flex justify-between gap-2">
                          <dt className="text-ink-muted">{mesAbr(m)}</dt>
                          <dd className="tabular text-ink">
                            {l.porMes[j] === 0 ? <span className="text-ink-faint">—</span> : formatPrice(l.porMes[j])}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-line font-semibold text-ink">
          <td className="px-2 py-2 sm:px-4">Total</td>
          <td className={TD_LINEA}>{formatPrice(total)}</td>
          <td className={TD_LINEA}>100,0%</td>
          <td className={TD_LINEA}>{miles(lineas.reduce((s, l) => s + l.unidades, 0))}</td>
          {meses.map((m, j) => (
            <td key={m} className={`${TD_LINEA} ${SOLO_2XL}`}>
              {millones(lineas.reduce((s, l) => s + l.porMes[j], 0))}
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

function FichaCliente({ d, cargando }: { d: ClienteResp | null; cargando: boolean }) {
  if (!d) {
    return <EmptyState title={cargando ? 'Cargando cliente…' : 'No se pudo cargar el cliente'} />;
  }
  const { cliente, lineas, meses } = d;

  return (
    <div className={`space-y-6 transition-opacity ${cargando ? 'opacity-50' : ''}`}>
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label={`Compras ${d.anio}`} {...kpiMoney(cliente.venta)} tone="accent" />
        <KpiCard label="Meses con compra" value={`${cliente.porMes.filter((v) => v !== 0).length} de ${meses.length}`} />
        <KpiCard
          label="Zona"
          value={<span className="text-xl">{cliente.zonas.map((z) => z.zona).join(' · ') || '—'}</span>}
          hint={cliente.zonas.length > 1 ? 'Atendido por más de un vendedor' : undefined}
        />
      </div>

      <Card>
        <div className="border-b border-line px-4 py-3">
          <SectionTitle as="h3">Compras por mes</SectionTitle>
        </div>
        <BarrasMes meses={meses} valores={cliente.porMes} enCurso />
        <div className="border-t border-line px-4 py-2 text-xs text-ink-faint">
          Venta neta antes de IVA; las notas crédito restan. * Mes en curso, todavía incompleto.
        </div>
      </Card>

      <Card>
        <div className="border-b border-line px-4 py-3">
          <SectionTitle as="h3">Línea de producto × año</SectionTitle>
        </div>
        {lineas.length === 0 ? (
          <EmptyState title="Sin compras por línea en el año" />
        ) : (
          <div className="overflow-x-auto">
            <TablaLineas lineas={lineas} meses={meses} total={d.totalLineas} />
          </div>
        )}
        {lineas.length > 0 && (
          <div className="border-t border-line px-4 py-3 text-xs text-ink-faint">
            <span className="2xl:hidden">Toque una línea para ver sus compras por mes.</span>
            <span className="hidden 2xl:inline">Meses en millones; el valor completo aparece al pasar el cursor.</span>
          </div>
        )}
        {d.lineaSinDato.length > 0 && (
          <div className="border-t border-line px-4 py-3 text-xs text-warn">
            ⚠ Línea de producto sin construir para {d.lineaSinDato.map(mesCorto).join(', ')}: el total por línea no incluye
            esos meses.
          </div>
        )}
      </Card>
    </div>
  );
}

// ---- Vista ----

export default function ComercialView() {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [zonaSel, setZonaSel] = useState('');
  const [detalle, setDetalle] = useState<ZonaDetalle | null>(null);
  const [cargandoZona, setCargandoZona] = useState(false);

  const [nit, setNit] = useState('');
  const [cliente, setCliente] = useState<ClienteResp | null>(null);
  const [cargandoCliente, setCargandoCliente] = useState(false);

  useEffect(() => {
    let vigente = true;
    pedir<Resumen>('/api/comercial?parte=zonas').then((j) => {
      if (!vigente) return;
      if (!j) setError('No se pudo contactar al servidor');
      else if (j.ok === false) setError(j.mensaje ?? 'Error desconocido');
      else setResumen(j);
      setLoading(false);
    });
    return () => {
      vigente = false;
    };
  }, []);

  // "Todas las zonas" llega primero y es la selección por defecto.
  const zona = zonaSel || resumen?.zonas[0]?.zona || '';
  const resumenZona = resumen?.zonas.find((z) => z.zona === zona);

  useEffect(() => {
    if (!zona) return;
    let vigente = true;
    setCargandoZona(true);
    pedir<{ zonaDetalle?: ZonaDetalle }>(`/api/comercial?parte=zona&zona=${encodeURIComponent(zona)}`).then((j) => {
      if (!vigente) return;
      setDetalle(j?.zonaDetalle ?? null);
      setCargandoZona(false);
    });
    return () => {
      vigente = false;
    };
  }, [zona]);

  useEffect(() => {
    if (!nit) return;
    let vigente = true;
    setCargandoCliente(true);
    pedir<ClienteResp>(`/api/comercial?parte=cliente&nit=${encodeURIComponent(nit)}`).then((j) => {
      if (!vigente) return;
      setCliente(j && j.ok !== false ? j : null);
      setCargandoCliente(false);
    });
    return () => {
      vigente = false;
    };
  }, [nit]);

  const subtitle = (
    <>
      {loading && <span className="block">Calculando venta por zona…</span>}
      {error && <span className="block text-danger">No se pudo cargar: {error}</span>}
      {(resumen?.avisos ?? []).map((a) => (
        <span key={a} className="block text-warn">
          ⚠ {a}
        </span>
      ))}
      {resumen && (
        <span className="tabular block text-xs text-ink-faint">
          Año {resumen.anio} acumulado{resumen.corte ? ` · corte al ${fechaCorta(resumen.corte)}` : ''} · venta neta antes de
          IVA
        </span>
      )}
    </>
  );

  return (
    <div className="space-y-8">
      <PageHeader title="Comercial" subtitle={subtitle} />

      {resumen && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {resumen.zonas.map((z) => (
              <FilterButton key={z.zona} active={z.zona === zona} onClick={() => setZonaSel(z.zona)}>
                {z.zona}
              </FilterButton>
            ))}
          </div>

          {resumenZona && (
            <div className="grid gap-4 sm:grid-cols-3">
              <KpiCard label={`Venta ${resumen.anio} · ${resumenZona.zona}`} {...kpiMoney(resumenZona.venta)} tone="accent" />
              <KpiCard label="Clientes con compra" value={miles(resumenZona.clientes)} />
              <KpiCard
                label="Hacen el 80 %"
                value={`${miles(resumenZona.clientes80)} ${resumenZona.clientes80 === 1 ? 'cliente' : 'clientes'}`}
              />
            </div>
          )}

          <section className="space-y-3">
            <SectionTitle>Venta de {zona} por mes</SectionTitle>
            <Card>
              {detalle?.zona?.zona === zona && detalle.zona.porMes ? (
                <div className={`transition-opacity ${cargandoZona ? 'opacity-50' : ''}`}>
                  <BarrasMes meses={detalle.meses} valores={detalle.zona.porMes} enCurso variacion />
                  <div className="border-t border-line px-4 py-3 text-xs text-ink-faint">
                    Venta neta antes de IVA, mes a mes; al lado, el cambio contra el mes anterior.
                    {resumen.corte ? ` * Mes en curso, con corte al ${fechaCorta(resumen.corte)}.` : ' * Mes en curso.'}
                  </div>
                </div>
              ) : (
                <div className="px-4 py-8 text-center text-sm text-ink-muted">
                  {cargandoZona ? 'Cargando venta por mes…' : 'No se pudo cargar la venta por mes'}
                </div>
              )}
            </Card>
          </section>

          <section className="space-y-3">
            <SectionTitle>Venta acumulada por zona</SectionTitle>
            <Card>
              <ZonasResumen data={resumen} zonaSel={zona} onZona={setZonaSel} />
              {resumen.mostradorExcluido !== 0 && (
                <div className="border-t border-line px-4 py-3 text-xs text-ink-faint">
                  Excluye VENTAS MOSTRADOR (NIT 22222222): {formatPrice(resumen.mostradorExcluido)} en el año.
                </div>
              )}
            </Card>
          </section>

          <section className="space-y-3">
            <SectionTitle>Clientes de {zona}</SectionTitle>
            <Card>
              <ClientesZona detalle={detalle} cargando={cargandoZona} nitSel={nit} onCliente={setNit} anio={resumen.anio} />
            </Card>
          </section>

          <section className="space-y-3">
            <SectionTitle>{cliente && nit ? `${cliente.cliente.nombre} · ${cliente.cliente.nit}` : 'Consulta por cliente'}</SectionTitle>
            {nit ? (
              <FichaCliente d={cliente} cargando={cargandoCliente} />
            ) : (
              <Card>
                <EmptyState title="Seleccione un cliente en la tabla de arriba" hint="Se muestran sus compras por mes y por línea." />
              </Card>
            )}
          </section>
        </>
      )}
    </div>
  );
}
