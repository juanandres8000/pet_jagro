'use client';

import { useEffect, useMemo, useState } from 'react';
import { PageHeader, SectionTitle, KpiCard, Card, Th, EmptyState, FilterButton, Badge } from '@/components/ui';
import { formatPrice } from '@/lib/format';

/**
 * Disponibilidad por canal (docs/DISPONIBILIDAD.md): lo que Jotagro puede ofrecer
 * a las tiendas de Kanu y Tierragro, con precio, código de barras y vencimiento.
 * Todo llega resuelto de /api/disponibilidad; aquí sólo se filtra y se muestra.
 *
 * Por defecto, las reglas de Jotagro (22-dic-2026): Precio 2, sólo la bodega 01
 * (negativo en la 01 = no hay) y sin unidades vencidas. Bodegas y lista quedan
 * editables para uso interno; los mismos defaults viven en lib/hgi/disponibilidad/armar.ts.
 */

interface Fila {
  codigo: string;
  nombre: string;
  proveedor: string;
  codigoBarras: string;
  codigoBarrasReal: boolean;
  precio: number | null;
  disponibles: number;
  saldo: number;
  porBodega: Record<string, number>;
  bodegasNegativas: string[];
  vencimientoProximo: string | null;
  unidadesVencidas: number;
}

interface Resp {
  ok: boolean;
  mensaje?: string;
  filas: Fila[];
  resumen: {
    productos: number;
    unidades: number;
    conSaldoNegativo: number;
    sinCodigoBarrasReal: number;
    sinPrecio: number;
    conLotesVencidos: number;
    saldosNegativosBodega: number;
  };
  listasDisponibles: number[];
  bodegas: Array<{ id: string; nombre: string }>;
  bodegasElegidas: string[] | null;
  lista: number;
  existenciasTomadasEn: string | null;
  catalogoConstruidoEn: string | null;
  hoy: string;
}

type Filtro = 'todos' | 'negativos' | 'sin_barras' | 'vencidos' | 'por_vencer';
const FILTROS: Array<[Filtro, string]> = [
  ['todos', 'Todos'],
  ['por_vencer', 'Vencen en menos de 90 días'],
  ['vencidos', 'Con lotes vencidos'],
  ['negativos', 'Saldo negativo en HGI'],
  ['sin_barras', 'Sin código de barras real'],
];

// pr-9: deja sitio a la flecha global de select (globals.css); px-2 la tapaba.
const SELECT = 'rounded border border-line bg-surface py-1.5 pl-2 pr-9 text-sm text-ink';
const SOLO_MD = 'hidden md:table-cell';
const SOLO_LG = 'hidden lg:table-cell';
const PAGINA = 150;
const miles = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 0 });
const fecha = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
const diasHasta = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

export default function DisponibilidadView() {
  // Mismos defaults que la API (BODEGAS_VENDIBLES_DEFAULT, LISTA_PRECIO_DEFAULT). null = todas.
  const [bodegas, setBodegas] = useState<string[] | null>(['01']);
  const [lista, setLista] = useState(2);
  const [data, setData] = useState<Resp | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [limite, setLimite] = useState(PAGINA);

  const query = `bodegas=${bodegas === null ? 'todas' : bodegas.join(',')}&lista=${lista}`;

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    fetch(`/api/disponibilidad?${query}`)
      .then((r) => r.json())
      .catch(() => null)
      .then((j: Resp | null) => {
        if (!vigente) return;
        if (!j) setError('No se pudo contactar al servidor');
        else if (!j.ok) setError(j.mensaje ?? 'Error desconocido');
        else {
          setError(null);
          setData(j);
        }
        setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [query]);

  useEffect(() => setLimite(PAGINA), [busqueda, filtro, data]);

  const todas = data?.bodegas.map((b) => b.id) ?? [];
  const elegida = (id: string) => bodegas === null || bodegas.includes(id);
  const alternar = (id: string) => {
    const actual = bodegas ?? todas;
    const nueva = actual.includes(id) ? actual.filter((b) => b !== id) : [...actual, id];
    if (nueva.length === 0) return; // al menos una bodega
    setBodegas(nueva.length === todas.length ? null : nueva.sort());
  };

  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const hoy = data?.hoy ?? '';
    return (data?.filas ?? []).filter((f) => {
      if (q && !f.nombre.toLowerCase().includes(q) && !f.codigo.includes(q) && !f.codigoBarras.includes(q)) return false;
      if (filtro === 'negativos') return f.saldo < 0 || f.bodegasNegativas.length > 0;
      if (filtro === 'sin_barras') return !f.codigoBarrasReal;
      if (filtro === 'vencidos') return f.unidadesVencidas > 0;
      if (filtro === 'por_vencer') return f.vencimientoProximo !== null && diasHasta(hoy, f.vencimientoProximo) < 90;
      return true;
    });
  }, [data, busqueda, filtro]);

  const r = data?.resumen;
  const nombreBodega = (id: string) => data?.bodegas.find((b) => b.id === id)?.nombre ?? `Bodega ${id}`;
  const csv = `/api/disponibilidad?${query}&formato=csv`;

  const subtitle = (
    <>
      {cargando && <span className="block">Cargando disponibilidad…</span>}
      {error && <span className="block text-danger">No se pudo cargar: {error}</span>}
      {data && (
        <span className="tabular block text-xs text-ink-faint">
          Unidades de HGI
          {data.existenciasTomadasEn && ` · existencia al ${fechaHora(data.existenciasTomadasEn)}`}
          {data.catalogoConstruidoEn && ` · precios y códigos al ${fechaHora(data.catalogoConstruidoEn)}`}
        </span>
      )}
    </>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Disponibilidad para tiendas"
        subtitle={subtitle}
        actions={
          data && (
            <a
              href={csv}
              className="inline-flex items-center rounded border border-accent bg-accent px-3 py-1.5 text-xs font-medium text-ink-inverse transition-colors hover:bg-accent-dark"
            >
              Descargar CSV
            </a>
          )
        }
      />

      <Card className="p-4">
        <p className="text-sm text-ink">
          <strong className="font-medium">Reglas de Jotagro (22 de diciembre):</strong> Precio 2 para todos los canales y sólo
          la bodega 01. Si un producto está en negativo en la 01, no hay, aunque otra bodega tenga. Las unidades vencidas no
          cuentan.
          {(lista !== 2 || bodegas === null || bodegas.join(',') !== '01') && (
            <span className="mt-1 block text-warn">
              Está viendo otra combinación: lista {lista} y {bodegas === null ? 'todas las bodegas' : `bodegas ${bodegas.join(', ')}`}.
            </span>
          )}
        </p>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-muted">Bodegas:</span>
        {data?.bodegas.map((b) => (
          <FilterButton key={b.id} active={elegida(b.id)} onClick={() => alternar(b.id)}>
            {b.nombre}
          </FilterButton>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-line sm:inline-block" />
        <label className="flex items-center gap-2 text-sm text-ink-muted" htmlFor="disp-lista">
          Lista de precio
          <select id="disp-lista" className={SELECT} value={lista} onChange={(e) => setLista(Number(e.target.value))}>
            {[1, 2].map((l) => (
              <option key={l} value={l} disabled={!!data && !data.listasDisponibles.includes(l)}>
                Lista {l}
                {data && !data.listasDisponibles.includes(l) ? ' (llega con la próxima carga del catálogo)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {r && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Productos disponibles" value={miles(r.productos)} tone="accent" hint={`${miles(r.unidades)} unidades en total`} />
          <KpiCard
            label="Vencen en menos de 90 días"
            value={miles(data!.filas.filter((f) => f.vencimientoProximo && diasHasta(data!.hoy, f.vencimientoProximo) < 90).length)}
            tone="warn"
            hint={`${miles(r.conLotesVencidos)} productos tienen además lotes ya vencidos`}
          />
          <KpiCard
            label="Saldos negativos en HGI"
            value={miles(r.saldosNegativosBodega)}
            tone={r.saldosNegativosBodega ? 'danger' : 'neutral'}
            hint="Producto y bodega con saldo bajo cero; se muestran como 0 y no se corrigen aquí"
          />
          <KpiCard
            label="Sin código de barras real"
            value={miles(r.sinCodigoBarrasReal)}
            tone={r.sinCodigoBarrasReal ? 'warn' : 'neutral'}
            hint="HGI no tiene EAN; va el código alterno o el interno"
          />
        </div>
      )}

      {data && (
        <section className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <SectionTitle>Productos</SectionTitle>
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar producto, código o barras"
              aria-label="Buscar producto, código o código de barras"
              className="w-64 rounded border border-line bg-surface px-3 py-1.5 text-sm text-ink placeholder:text-ink-faint"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {FILTROS.map(([id, texto]) => (
              <FilterButton key={id} active={filtro === id} onClick={() => setFiltro(id)}>
                {texto}
              </FilterButton>
            ))}
          </div>
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="bg-surface-muted">
                  <tr>
                    <Th>Producto</Th>
                    <Th className={SOLO_MD}>Código de barras</Th>
                    <Th align="right">Disponibles</Th>
                    <Th align="right">Precio lista {data.lista}</Th>
                    <Th className={SOLO_MD}>Vence</Th>
                    <Th className={SOLO_LG}>Por bodega</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filas.slice(0, limite).map((f) => {
                    const dias = f.vencimientoProximo ? diasHasta(data.hoy, f.vencimientoProximo) : null;
                    const negativo = f.saldo < 0 || f.bodegasNegativas.length > 0;
                    return (
                      <tr key={f.codigo} className="hover:bg-surface-hover">
                        <td className="px-4 py-2.5">
                          <div className="text-ink">{f.nombre}</div>
                          <div className="tabular text-[11px] text-ink-faint">
                            {f.codigo}
                            {f.proveedor ? ` · ${f.proveedor}` : ''}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {negativo && (
                              <Badge tone="danger">
                                Saldo negativo{f.bodegasNegativas.length ? ` en ${f.bodegasNegativas.join(', ')}` : ''}
                              </Badge>
                            )}
                            {f.unidadesVencidas > 0 && <Badge tone="danger">{miles(f.unidadesVencidas)} u. vencidas, no cuentan</Badge>}
                          </div>
                        </td>
                        <td className={`tabular px-4 py-2.5 ${SOLO_MD}`}>
                          <span className={f.codigoBarrasReal ? 'text-ink' : 'text-ink-faint'}>{f.codigoBarras || '—'}</span>
                          {!f.codigoBarrasReal && <div className="text-[11px] text-warn">sin EAN en HGI</div>}
                        </td>
                        <td className="tabular px-4 py-2.5 text-right font-medium text-ink" title={negativo ? `Saldo en HGI: ${miles(f.saldo)}` : undefined}>
                          {miles(f.disponibles)}
                        </td>
                        <td className="tabular px-4 py-2.5 text-right text-ink">
                          {f.precio === null || f.precio <= 0 ? <span className="text-ink-faint">Sin precio</span> : formatPrice(f.precio)}
                        </td>
                        <td className={`tabular px-4 py-2.5 ${SOLO_MD} ${dias !== null && dias < 90 ? 'text-warn' : 'text-ink-muted'}`}>
                          {f.vencimientoProximo ? fecha(f.vencimientoProximo) : '—'}
                        </td>
                        <td className={`tabular px-4 py-2.5 text-[11px] text-ink-muted ${SOLO_LG}`}>
                          {Object.entries(f.porBodega)
                            .sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }))
                            .map(([b, q]) => (
                              <span key={b} className={`mr-2 whitespace-nowrap ${q < 0 ? 'text-danger' : ''}`} title={nombreBodega(b)}>
                                {b}: {miles(q)}
                              </span>
                            ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filas.length === 0 && <EmptyState title="Ningún producto coincide" />}
            </div>
          </Card>
          {filas.length > limite && (
            <div className="flex items-center gap-3">
              <FilterButton active={false} onClick={() => setLimite(limite + PAGINA)}>Mostrar más</FilterButton>
              <span className="text-xs text-ink-faint">{miles(limite)} de {miles(filas.length)} productos</span>
            </div>
          )}
          <p className="text-xs leading-relaxed text-ink-faint">
            <strong className="font-medium">Disponibles</strong> = existencia de HGI en las bodegas elegidas (por defecto sólo la
            01) menos las unidades de lotes vencidos; si da negativo se muestra 0 y el producto no aparece. Un saldo negativo en
            HGI se marca pero no se corrige aquí.{' '}
            <strong className="font-medium">Vence</strong> = el lote real más próximo a vencer entre los que aún no vencen. Los
            productos sin lote (no manejan lote) no tienen fecha. El CSV trae el mismo listado con las bodegas y la lista elegidas.
          </p>
        </section>
      )}
    </div>
  );
}
