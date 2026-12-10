'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useUsuario } from '@/components/UsuarioContext';
import { formatMonto, formatPct, formatPrice } from '@/lib/format';
import type { DatosInicio } from '@/lib/inicio/armar';
import { ETIQUETA_URGENCIA, nombreSaludo, type Urgencia } from '@/lib/inicio/reglas';

/**
 * Inicio: resumen del día. Todo llega armado de /api/inicio, que sólo lee lo que
 * ya está en Supabase (nunca dispara HGINet). Cada tarjeta enlaza a la vista de
 * la que sale su cifra.
 */

const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const num = (n: number, d = 0) => n.toLocaleString('es-CO', { maximumFractionDigits: d });
/** Cifra sobre cada barra de "Ventas por mes": millones sin decimales (1.234). */
const millones = (v: number) => num(Math.round(v / 1e6));

const CHIP: Record<Urgencia, string> = {
  urgente: 'bg-rojo-suave text-rojo-chip',
  semana: 'bg-ambar-suave text-ambar-texto',
  saber: 'bg-azul-suave text-azul-texto',
};

function saludo(): string {
  const h = Number(new Intl.DateTimeFormat('es-CO', { hour: 'numeric', hour12: false, timeZone: 'America/Bogota' }).format(new Date()));
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

const fechaLarga = () =>
  new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date());

const Flecha = () => (
  <svg aria-hidden="true" className="h-4 w-4 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-5-5 5 5-5 5" />
  </svg>
);

function Tarjeta({
  href,
  titulo,
  valor,
  valorTitle,
  children,
  enlace,
  ayuda,
}: {
  href: string;
  titulo: string;
  valor: string;
  valorTitle?: string;
  children: ReactNode;
  enlace: string;
  /** Detalle que no cabe en la tarjeta: lo lee el lector de pantalla y aparece al pasar el puntero por el ícono. */
  ayuda?: string;
}) {
  const idAyuda = useId();
  return (
    <Link
      href={href}
      aria-describedby={ayuda ? idAyuda : undefined}
      className="group flex flex-col rounded-tarjeta border border-borde bg-tarjeta p-5 transition-colors hover:border-verde focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-verde"
    >
      <span className="flex items-center gap-1.5 text-sm font-medium text-texto-2">
        {titulo}
        {ayuda && (
          <span title={ayuda} className="inline-flex text-texto-2" aria-hidden="true">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9" />
              <path strokeLinecap="round" d="M12 11v5M12 8h.01" />
            </svg>
          </span>
        )}
      </span>
      {ayuda && (
        <span id={idAyuda} className="sr-only">
          {ayuda}
        </span>
      )}
      <span className="mt-2 font-display text-3xl font-semibold tracking-tight text-texto tabular" title={valorTitle}>
        {valor}
      </span>
      <div className="mt-3 flex-1 space-y-1.5 text-sm text-texto-2">{children}</div>
      <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-verde group-hover:underline">
        {enlace} <Flecha />
      </span>
    </Link>
  );
}

function SinDato({ texto = 'Sin dato disponible' }: { texto?: string }) {
  return <p className="text-sm text-texto-2">{texto}</p>;
}

function Seccion({ titulo, subtitulo, children, id }: { titulo: string; subtitulo?: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="rounded-tarjeta border border-borde bg-tarjeta p-5">
      <h2 id={id} className="font-display text-lg font-semibold tracking-tight text-texto">
        {titulo}
      </h2>
      {subtitulo && <p className="mt-0.5 text-sm text-texto-2">{subtitulo}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function VentasPorMes({ s }: { s: DatosInicio['serieAnio'] }) {
  const max = Math.max(1, ...s.meses.map((m) => m.venta));
  const enCurso = s.meses.find((m) => m.enCurso);
  return (
    <>
      {/*
        UNA rejilla de 12 columnas iguales (minmax(0,1fr), así ninguna crece por su
        texto): cada columna apila su cifra, su barra y su mes, y quedan alineados.
        La zona de barras reserva 2,25rem arriba para la cifra: la barra más alta
        mide el resto, así nada se sale de la tarjeta. «parcial» no cabe en una
        columna (~25 px a 390 px) sin volverse ilegible: va como leyenda, con la
        misma muestra punteada que la barra del mes en curso.
      */}
      {enCurso && (
        <p className="mb-2 flex items-center justify-end gap-1.5 text-xs text-texto-2" aria-hidden="true">
          <span className="inline-block h-3 w-3 rounded-sm border border-dashed border-verde bg-verde-suave" />
          parcial: {MESES_CORTO[Number(enCurso.mes.slice(5, 7)) - 1]}, mes en curso
        </p>
      )}
      {/*
        Tamaños relativos al ANCHO DEL GRÁFICO (container query, unidad cqw), no al
        de la ventana: a 1024 px la tarjeta va a media pantalla y los tamaños de `lg`
        hacían que las cifras se pisaran. clamp: se achica antes de desbordar.
      */}
      <div className="[container-type:inline-size]">
      <div className="grid grid-cols-12 gap-x-[clamp(2px,1cqw,8px)]" aria-hidden="true" data-grafico="ventas-por-mes">
        {s.meses.map((m) => {
          const i = Number(m.mes.slice(5, 7)) - 1;
          const etiqueta = `${MESES_CORTO[i]}: ${m.sinDatos ? 'sin datos' : formatPrice(m.venta)}${m.enCurso ? ' (parcial, mes en curso)' : m.parcial ? ' (incompleto)' : ''}`;
          const fraccion = m.sinDatos ? 0 : Math.max(0.01, m.venta / max);
          return (
            <div key={m.mes} className="flex min-w-0 flex-col items-center" title={etiqueta} data-mes={m.mes}>
              <div className="flex h-48 w-full min-w-0 flex-col items-center justify-end gap-0.5">
                {!m.sinDatos && (
                  <span className="max-w-full whitespace-nowrap font-display text-[clamp(6px,2.5cqw,11px)] font-medium leading-none tracking-tight text-texto tabular">
                    {millones(m.venta)}
                  </span>
                )}
                <div
                  className={`w-full max-w-[36px] rounded-t ${m.enCurso ? 'border border-dashed border-verde bg-verde-suave' : 'bg-verde'}`}
                  style={{ height: `calc((100% - 2.25rem) * ${fraccion.toFixed(4)})` }}
                />
              </div>
              <span className="mt-1.5 w-full whitespace-nowrap text-center text-[clamp(7px,2.9cqw,11px)] text-texto-2">{MESES_CORTO[i]}</span>
            </div>
          );
        })}
      </div>
      </div>
      {enCurso && (
        <p className="mt-3 text-xs text-texto-2">
          {MESES_CORTO[Number(enCurso.mes.slice(5, 7)) - 1]} va en curso: {formatMonto(enCurso.venta)} hasta hoy. Venta neta, sin IVA.
        </p>
      )}
      {/* sr-only va en un <div>: una <table> ignora el alto de 1 px y sus filas alargaban la página bajo el menú. */}
      <div className="sr-only">
        <table>
          <caption>Venta neta por mes de {s.anio}</caption>
          <thead>
            <tr>
              <th scope="col">Mes</th>
              <th scope="col">Venta</th>
            </tr>
          </thead>
          <tbody>
            {s.meses.map((m) => (
              <tr key={m.mes}>
                <th scope="row">
                  {MESES_CORTO[Number(m.mes.slice(5, 7)) - 1]}
                  {m.enCurso ? ' (parcial)' : ''}
                </th>
                <td>{m.sinDatos ? 'Sin datos' : formatPrice(m.venta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function VentaPorZona({ zonas }: { zonas: DatosInicio['zonasAnio'] }) {
  if (!zonas.length) return <SinDato />;
  const max = Math.max(1, ...zonas.map((z) => z.venta));
  return (
    <ul className="space-y-3">
      {zonas.map((z) => (
        <li key={z.zona} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm" title={`${z.zona}: ${formatPrice(z.venta)}`}>
          <span className="text-texto">{z.zona}</span>
          <span className="h-3 rounded-full bg-fondo" aria-hidden="true">
            <span className="block h-3 rounded-full bg-verde" style={{ width: `${Math.max(1, (z.venta / max) * 100)}%` }} />
          </span>
          <span className="font-display font-medium text-texto tabular">{formatMonto(z.venta)}</span>
        </li>
      ))}
    </ul>
  );
}

const ACCESOS = [
  { pregunta: '¿Qué debo comprar esta semana?', href: '/rotacion' },
  { pregunta: '¿Quién me debe y desde cuándo?', href: '/cobros' },
  { pregunta: '¿Cómo va cada zona este mes?', href: '/comercial' },
];

export default function InicioView() {
  const usuario = useUsuario();
  const [d, setD] = useState<DatosInicio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cabecera, setCabecera] = useState<{ saludo: string; fecha: string } | null>(null);

  useEffect(() => {
    // En el cliente: la hora y la fecha son las del momento de abrir la vista.
    setCabecera({ saludo: saludo(), fecha: fechaLarga() });
    let vivo = true;
    fetch('/api/inicio')
      .then((r) => r.json())
      .then((j) => {
        if (!vivo) return;
        if (j?.ok) setD(j);
        else setError(j?.mensaje ?? 'No se pudo cargar Inicio.');
      })
      .catch(() => vivo && setError('No se pudo cargar Inicio.'));
    return () => {
      vivo = false;
    };
  }, []);

  const quien = nombreSaludo(usuario?.nombre, usuario?.email);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-texto sm:text-3xl">
          {cabecera?.saludo ?? 'Hola'}
          {quien ? `, ${quien}` : ''}
        </h1>
        {cabecera && <p className="mt-1 text-sm first-letter:uppercase text-texto-2">{cabecera.fecha}</p>}
      </header>

      {error && (
        <p role="alert" className="rounded-tarjeta bg-rojo-suave px-4 py-3 text-sm text-rojo-chip">
          {error}
        </p>
      )}

      {!d && !error && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Cargando">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-48 animate-pulse rounded-tarjeta border border-borde bg-tarjeta" />
          ))}
        </div>
      )}

      {d && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {d.ventas ? (
              <Tarjeta href="/ventas" titulo={`Ventas de ${d.ventas.nombreMes}`} valor={formatMonto(d.ventas.venta)} valorTitle={formatPrice(d.ventas.venta)} enlace="Ver ventas">
                {d.ventas.pctDelAnterior !== null ? (
                  <>
                    <div
                      className="h-2 rounded-full bg-verde-suave"
                      role="progressbar"
                      aria-label={`Avance contra ${d.ventas.nombreMesAnterior}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(Math.min(1, d.ventas.pctDelAnterior) * 100)}
                    >
                      <div className="h-2 rounded-full bg-verde" style={{ width: `${Math.min(1, d.ventas.pctDelAnterior) * 100}%` }} />
                    </div>
                    <p>
                      {formatPct(d.ventas.pctDelAnterior, 0)} de lo vendido en {d.ventas.nombreMesAnterior}, con {d.ventas.dia} de {d.ventas.diasMes} días.
                    </p>
                  </>
                ) : (
                  <p>
                    Sin dato de {d.ventas.nombreMesAnterior} para comparar. Día {d.ventas.dia} de {d.ventas.diasMes}.
                  </p>
                )}
                <p className="text-xs">Incluye mostrador, igual que Resumen.</p>
              </Tarjeta>
            ) : (
              <Tarjeta href="/ventas" titulo="Ventas del mes" valor="—" enlace="Ver ventas">
                <SinDato />
              </Tarjeta>
            )}

            {d.margen ? (
              <Tarjeta href="/ventas" titulo="Margen del mes" valor={formatPct(d.margen.pct)} enlace="Ver ventas">
                {d.margen.puntos !== null && (
                  <p>
                    <span className={`font-medium ${d.margen.puntos < 0 ? 'text-rojo' : 'text-verde'}`}>
                      {d.margen.puntos >= 0 ? '+' : '−'}
                      {num(Math.abs(d.margen.puntos * 100), 1)} puntos
                    </span>{' '}
                    frente a {d.ventas?.nombreMesAnterior ?? 'el mes anterior'}
                  </p>
                )}
                <p>
                  Utilidad bruta <span className="font-medium text-texto tabular">{formatMonto(d.margen.utilidad)}</span>
                </p>
              </Tarjeta>
            ) : (
              <Tarjeta href="/ventas" titulo="Margen del mes" valor="—" enlace="Ver ventas">
                <SinDato />
              </Tarjeta>
            )}

            {d.cobros ? (
              <Tarjeta href="/cobros" titulo="Por cobrar vencido" valor={formatMonto(d.cobros.vencido)} valorTitle={formatPrice(d.cobros.vencido)} enlace="Ver cobros">
                <p>
                  {formatPct(d.cobros.pctVencido)} de la cartera abierta ({formatMonto(d.cobros.abierto)}).
                </p>
              </Tarjeta>
            ) : (
              <Tarjeta href="/cobros" titulo="Por cobrar vencido" valor="—" enlace="Ver cobros">
                <SinDato />
              </Tarjeta>
            )}

            {d.inventario ? (
              <Tarjeta
                href="/rotacion"
                titulo="Inventario"
                valor={d.inventario.diasInventario === null ? '—' : `${num(d.inventario.diasInventario, 1)} días`}
                enlace="Ver inventario"
                ayuda={`Días en inventario de la bodega ${d.inventario.bodegaNombre}, ${MESES_CORTO[Number(d.inventario.desde.slice(5, 7)) - 1]}–${
                  MESES_CORTO[Number(d.inventario.hasta.slice(5, 7)) - 1]
                }. Valor con la existencia de todas las bodegas. ${
                  d.inventario.pedidosPendientes === null
                    ? 'Pedidos pendientes: sin dato.'
                    : `${num(d.inventario.pedidosPendientes)} pedidos pendientes.`
                }`}
              >
                <p>
                  Valor a costo <span className="font-medium text-texto tabular">{formatMonto(d.inventario.valorCosto)}</span>
                </p>
              </Tarjeta>
            ) : (
              <Tarjeta href="/rotacion" titulo="Inventario" valor="—" enlace="Ver inventario">
                <SinDato />
              </Tarjeta>
            )}
          </div>

          <Seccion titulo="Requiere su atención" id="inicio-atencion">
            {d.atencion.length === 0 ? (
              <SinDato texto="Nada pendiente por ahora." />
            ) : (
              <ul className="divide-y divide-borde">
                {d.atencion.map((a) => (
                  <li key={a.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4">
                    <span className={`inline-flex w-fit flex-shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${CHIP[a.urgencia]}`}>
                      {ETIQUETA_URGENCIA[a.urgencia]}
                    </span>
                    <div className="flex-1">
                      <p className="text-sm text-texto">{a.frase}</p>
                      {a.nota && <p className="mt-0.5 text-xs text-texto-2">{a.nota}</p>}
                    </div>
                    <Link
                      href={a.href}
                      className="inline-flex min-h-toque flex-shrink-0 items-center gap-1 rounded-campo text-sm font-medium text-verde hover:underline sm:px-2"
                    >
                      {a.enlace} <Flecha />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          <div className="grid gap-4 lg:grid-cols-2">
            <Seccion titulo={`Ventas por mes, ${d.serieAnio.anio}`} subtitulo="En millones de pesos, venta neta" id="inicio-serie">
              <VentasPorMes s={d.serieAnio} />
            </Seccion>
            <Seccion titulo={`Venta del año por zona, ${d.serieAnio.anio}`} subtitulo="Sin mostrador, como en Ventas por zona" id="inicio-zonas">
              <VentaPorZona zonas={d.zonasAnio} />
            </Seccion>
          </div>

          <nav aria-label="Accesos rápidos" className="grid gap-3 sm:grid-cols-3">
            {ACCESOS.map((a) => (
              <Link
                key={a.pregunta}
                href={a.href}
                className="flex min-h-toque items-center justify-between gap-3 rounded-tarjeta border border-borde bg-tarjeta px-4 py-3 text-sm font-medium text-texto transition-colors hover:border-verde hover:text-verde-oscuro"
              >
                {a.pregunta} <Flecha />
              </Link>
            ))}
          </nav>

          {d.avisos.length > 0 && (
            <ul className="space-y-1 text-xs text-texto-2">
              {d.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
