'use client';

import { InstalarApp } from '@/components/InstalarApp';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useUsuario } from '@/components/UsuarioContext';
import { useTemporada } from '@/components/Temporada';
import { InactivityCountdown } from '@/components/inactivity-guard';
import { logout } from '@/app/(auth)/login/actions';
import InicioView from '@/components/InicioView';
import GerenciaView from '@/components/GerenciaView';
import PygView from '@/components/PygView';
import PickingView from '@/components/PickingView';
import InventarioView from '@/components/InventarioView';
import CatalogoView from '@/components/CatalogoView';
import ClientesView from '@/components/ClientesView';
import CarteraView from '@/components/CarteraView';
import ComposicionView from '@/components/ComposicionView';
import VendedoresView from '@/components/VendedoresView';
import ComercialView from '@/components/ComercialView';
import DescuentosView from '@/components/DescuentosView';
import RotacionView from '@/components/RotacionView';
import DisponibilidadView from '@/components/DisponibilidadView';
import ConciliadorView from '@/components/ConciliadorView';
import type { Frescura, Seccion } from '@/lib/inicio/frescura';

/**
 * Shell con navegación POR TAREAS (Inicio · Ventas · Cobros · Inventario ·
 * Clientes · Resultados + "Más"). Las vistas no cambian: cada sección monta las
 * mismas de siempre, y Ventas y Cobros agrupan dos como pestañas.
 *
 * Cada sección tiene su ruta (app/(app)/…/page.tsx) que monta este mismo shell
 * con su pestaña: los ítems del menú son enlaces reales.
 *
 * OPERACIÓN (picking, inventario, catálogo) y COMPOSICIÓN siguen ocultas: sin
 * entrada de menú, pero con su rama de render montada abajo (CLAUDE.md).
 */

export type Tab =
  | 'inicio'
  | 'gerencia'
  | 'pyg'
  | 'comercial'
  | 'descuentos'
  | 'rotacion'
  | 'disponibilidad'
  | 'conciliador'
  | 'picking'
  | 'inventario'
  | 'catalogo'
  | 'clientes'
  | 'cartera'
  | 'composicion'
  | 'vendedores';

const SECCION_DE: Record<Tab, Seccion> = {
  inicio: 'inicio',
  gerencia: 'ventas',
  comercial: 'ventas',
  cartera: 'cobros',
  vendedores: 'cobros',
  composicion: 'cobros',
  rotacion: 'inventario',
  disponibilidad: 'inventario',
  picking: 'inventario',
  inventario: 'inventario',
  catalogo: 'inventario',
  clientes: 'clientes',
  pyg: 'resultados',
  descuentos: 'descuentos',
  conciliador: 'conciliacion',
};

interface ItemNav {
  seccion: Seccion;
  label: string;
  href: string;
  icono: ReactNode;
  pronto?: boolean;
}

const ic = (d: string) => (
  <svg aria-hidden="true" className="h-5 w-5 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);

const ICONOS = {
  inicio: ic('M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20'),
  ventas: ic('M4 20V10m6 10V4m6 16v-7m4 7H2'),
  cobros: ic('M3 7h18v12H3zM3 11h18M7 15h3'),
  inventario: ic('M3 8l9-4 9 4-9 4-9-4zm0 0v8l9 4 9-4V8M12 12v8'),
  clientes: ic('M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a4 4 0 0 0-3-3.9M15.5 4.1a3 3 0 0 1 0 5.8'),
  resultados: ic('M5 3h10l4 4v14H5zM9 13h6M9 17h6M9 9h2'),
  descuentos: ic('M19 5 5 19M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm9 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z'),
  conciliacion: ic('M4 7h12l-3-3m7 13H8l3 3'),
  mas: ic('M5 12h.01M12 12h.01M19 12h.01'),
};

const PRINCIPALES: ItemNav[] = [
  { seccion: 'inicio', label: 'Inicio', href: '/', icono: ICONOS.inicio },
  { seccion: 'ventas', label: 'Ventas', href: '/ventas', icono: ICONOS.ventas },
  { seccion: 'cobros', label: 'Cobros', href: '/cobros', icono: ICONOS.cobros },
  { seccion: 'inventario', label: 'Inventario', href: '/rotacion', icono: ICONOS.inventario },
  { seccion: 'clientes', label: 'Clientes', href: '/clientes', icono: ICONOS.clientes },
  { seccion: 'resultados', label: 'Resultados', href: '/pyg', icono: ICONOS.resultados },
];

const MAS: ItemNav[] = [
  { seccion: 'descuentos', label: 'Descuentos de laboratorios', href: '/descuentos', icono: ICONOS.descuentos },
  // Se abre con clave (lib/conciliador/acceso.ts); "Pronto" reemplaza al 🚧.
  { seccion: 'conciliacion', label: 'Conciliación bancaria', href: '/conciliador', icono: ICONOS.conciliacion, pronto: true },
];

/** Barra inferior (< md): 4 secciones + "Más", que abre el resto. */
const BARRA: Seccion[] = ['inicio', 'ventas', 'cobros', 'inventario'];
const EN_MAS_MOVIL: ItemNav[] = [...PRINCIPALES.filter((i) => !BARRA.includes(i.seccion)), ...MAS];

const TITULO: Record<Seccion, string> = {
  inicio: 'Inicio',
  ventas: 'Ventas',
  cobros: 'Cobros',
  inventario: 'Inventario',
  clientes: 'Clientes',
  resultados: 'Resultados',
  descuentos: 'Descuentos de laboratorios',
  conciliacion: 'Conciliación bancaria',
};

/** Pestañas internas de las secciones que agrupan dos vistas. */
const PESTANAS: Partial<Record<Seccion, Array<{ tab: Tab; label: string }>>> = {
  ventas: [
    { tab: 'gerencia', label: 'Resumen' },
    { tab: 'comercial', label: 'Ventas por zona' },
  ],
  cobros: [
    { tab: 'cartera', label: 'Cartera' },
    { tab: 'vendedores', label: 'Vendedores' },
  ],
  inventario: [
    { tab: 'rotacion', label: 'Rotación' },
    { tab: 'disponibilidad', label: 'Disponibilidad para tiendas' },
  ],
};

const Pronto = () => (
  <span className="ml-auto rounded-full bg-azul-suave px-2 py-0.5 text-xs font-medium text-azul-texto">Pronto</span>
);

/** Indicador de frescura del encabezado. */
function ChipFrescura({ f }: { f: Frescura | null | undefined }) {
  if (!f || !f.texto) return null;
  return (
    <p
      className={`inline-flex items-center gap-2 self-start rounded-full px-3 py-1.5 text-xs font-medium md:self-auto ${
        f.alerta ? 'bg-ambar-suave text-ambar-texto' : 'bg-verde-suave text-verde-oscuro'
      }`}
      title={f.alerta && f.horasMasViejo !== null ? `El dato más viejo de esta vista tiene ${Math.round(f.horasMasViejo)} h` : undefined}
    >
      <span aria-hidden="true" className={`h-2 w-2 flex-shrink-0 rounded-full ${f.alerta ? 'bg-ambar-texto' : 'bg-verde'}`} />
      {f.texto}
    </p>
  );
}

/**
 * `frescura` llega calculada en el servidor (lib/inicio/armar.ts → frescuraSecciones,
 * desde cada page.tsx) y NO con un fetch del cliente: un fetch del shell correría
 * a la vez que el de la vista, y dos rutas consultando en paralelo sobre el
 * cliente Postgres max: 1 cuelgan (CLAUDE.md § Trampas del pooler #2).
 */
export default function AppShell({
  initialTab = 'inicio',
  frescura = null,
}: {
  initialTab?: Tab;
  frescura?: Record<Seccion, Frescura> | null;
}) {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const usuario = useUsuario();
  const [masAbierto, setMasAbierto] = useState(false);
  // Búsqueda prefijada al saltar de Cartera → Clientes (link "Ver cliente").
  const [clientesSearch, setClientesSearch] = useState('');
  const hojaRef = useRef<HTMLDivElement>(null);

  const seccion = SECCION_DE[activeTab];

  // Hoja "Más" (móvil): Escape la cierra y el foco entra en ella.
  useEffect(() => {
    if (!masAbierto) return;
    hojaRef.current?.querySelector<HTMLElement>('a,button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMasAbierto(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [masAbierto]);

  const verClienteDesdeCartera = (codigoTercero: string) => {
    setClientesSearch(codigoTercero);
    setActiveTab('clientes');
  };

  const pestanas = PESTANAS[seccion];
  // Navidad (lib/temporada.ts): chip y guirnalda; fuera de temporada, null.
  const temporada = useTemporada();
  const masActivo = EN_MAS_MOVIL.some((i) => i.seccion === seccion);

  const enlaceLateral = (item: ItemNav) => {
    const activo = item.seccion === seccion;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={activo ? 'page' : undefined}
        className={`flex min-h-toque items-center gap-3 rounded-campo px-3 text-sm transition-colors ${
          activo ? 'bg-verde-suave font-semibold text-verde-oscuro' : 'text-texto-2 hover:bg-fondo hover:text-texto'
        }`}
      >
        {item.icono}
        <span>{item.label}</span>
        {item.pronto && <Pronto />}
      </Link>
    );
  };

  const cuenta = (
    <div className="space-y-3">
      <InstalarApp variante="menu" />
      <p className="truncate text-sm font-medium text-texto" title={usuario?.email}>
        {usuario?.email || 'Sesión activa'}
      </p>
      <div className="flex items-center gap-2 text-xs text-texto-2">
        <span>Cierre por inactividad en</span>
        <InactivityCountdown />
      </div>
      <div className="flex items-center gap-1">
        <Link
          href="/cuenta/contrasena"
          className="inline-flex min-h-toque items-center rounded-campo px-2 text-xs text-texto-2 underline-offset-2 hover:text-texto hover:underline"
        >
          Cambiar contraseña
        </Link>
        <form action={logout} className="flex">
          <button
            type="submit"
            className="inline-flex min-h-toque items-center rounded-campo px-2 text-xs text-texto-2 underline-offset-2 hover:text-texto hover:underline"
          >
            Cerrar sesión
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-fondo text-texto">
      {/*
        Menú lateral: md en adelante. El <aside> se estira a todo el alto de la
        página (fondo y borde llegan siempre al fondo, también en una página más
        alta que la ventana); el contenido va en un bloque sticky de h-screen para
        que el menú y la cuenta sigan a la vista al desplazarse.
      */}
      <aside data-menu-lateral className="hidden w-60 flex-shrink-0 self-stretch border-r border-borde bg-tarjeta md:block">
        <div className="sticky top-0 flex h-screen flex-col overflow-y-auto">
          <div className="flex items-center gap-3 px-5 py-5">
            <Image src="/jotagro-logo.png" alt="" width={36} height={24} className="object-contain" />
            <span className="font-display text-lg font-semibold tracking-tight text-texto">J Agro</span>
          </div>

          <nav aria-label="Principal" className="flex-1 px-3 pb-6">
            <div className="space-y-1">{PRINCIPALES.map(enlaceLateral)}</div>
            <p className="mt-6 px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-texto-2">Más</p>
            <div className="space-y-1">{MAS.map(enlaceLateral)}</div>
          </nav>

          {temporada.tema && <div data-ramas-menu aria-hidden="true" />}
          <div className="border-t border-borde px-5 py-4">{cuenta}</div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col pb-24 md:pb-0">
        <header data-encabezado className="sticky top-0 z-30 border-b border-borde bg-fondo">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:px-8 md:flex-row md:items-center md:justify-between lg:px-12">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Image src="/jotagro-logo.png" alt="J Agro" width={30} height={20} className="object-contain md:hidden" />
                {/* Un solo título por pantalla: éste es el H1, salvo en Inicio, donde lo es el saludo. */}
                {seccion === 'inicio' ? (
                  <span className="font-display text-lg font-semibold tracking-tight text-texto">{TITULO[seccion]}</span>
                ) : (
                  <h1 className="font-display text-lg font-semibold tracking-tight text-texto">{TITULO[seccion]}</h1>
                )}
                {temporada.chip && (
                  <span data-chip-temporada className="hidden sm:inline-flex">
                    <svg width="12" height="12" viewBox="-10 -10 20 20" aria-hidden="true">
                      <path d="M0-10C1-3 3-1 10 0 3 1 1 3 0 10-1 3-3 1-10 0-3-1-1-3 0-10Z" fill="#B58526" />
                    </svg>
                    {temporada.chip}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 md:hidden">
                <InstalarApp variante="barra" />
                <InactivityCountdown />
              </div>
            </div>
            {temporada.tema && <span data-guirnalda aria-hidden="true" />}
            <ChipFrescura f={frescura?.[seccion]} />
          </div>
          {pestanas && (
            <div className="mx-auto max-w-6xl px-4 sm:px-8 lg:px-12">
              <div role="tablist" aria-label={TITULO[seccion]} className="-mb-px flex gap-1">
                {pestanas.map((p) => {
                  const sel = activeTab === p.tab;
                  return (
                    <button
                      key={p.tab}
                      role="tab"
                      type="button"
                      aria-selected={sel}
                      onClick={() => setActiveTab(p.tab)}
                      className={`min-h-toque border-b-2 px-3 text-sm transition-colors ${
                        sel ? 'border-verde font-semibold text-verde-oscuro' : 'border-transparent text-texto-2 hover:text-texto'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        <div className="flex-1 px-4 py-6 sm:px-8 md:py-8 lg:px-12">
          <div className="mx-auto max-w-6xl" role={pestanas ? 'tabpanel' : undefined}>
            {activeTab === 'inicio' && <InicioView />}
            {activeTab === 'gerencia' && <GerenciaView />}
            {activeTab === 'pyg' && <PygView />}
            {activeTab === 'comercial' && <ComercialView />}
            {activeTab === 'descuentos' && <DescuentosView />}
            {activeTab === 'rotacion' && <RotacionView />}
            {activeTab === 'disponibilidad' && <DisponibilidadView />}
            {activeTab === 'conciliador' && <ConciliadorView />}
            {activeTab === 'picking' && <PickingView />}
            {activeTab === 'inventario' && <InventarioView />}
            {activeTab === 'catalogo' && <CatalogoView />}
            {activeTab === 'clientes' && <ClientesView initialSearch={clientesSearch} />}
            {activeTab === 'cartera' && <CarteraView onVerCliente={verClienteDesdeCartera} />}
            {activeTab === 'composicion' && <ComposicionView />}
            {activeTab === 'vendedores' && <VendedoresView />}
          </div>
        </div>
      </main>

      {/* Barra inferior: menos de md. */}
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-borde bg-tarjeta pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid grid-cols-5">
          {PRINCIPALES.filter((i) => BARRA.includes(i.seccion)).map((item) => {
            const activo = item.seccion === seccion;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={activo ? 'page' : undefined}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-xs ${
                    activo ? 'font-semibold text-verde-oscuro' : 'text-texto-2'
                  }`}
                >
                  <span className={`rounded-full px-3 py-0.5 ${activo ? 'bg-verde-suave' : ''}`}>{item.icono}</span>
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMasAbierto(true)}
              aria-haspopup="dialog"
              aria-expanded={masAbierto}
              className={`flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-xs ${
                masActivo ? 'font-semibold text-verde-oscuro' : 'text-texto-2'
              }`}
            >
              <span className={`rounded-full px-3 py-0.5 ${masActivo ? 'bg-verde-suave' : ''}`}>{ICONOS.mas}</span>
              Más
            </button>
          </li>
        </ul>
      </nav>

      {masAbierto && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button type="button" aria-label="Cerrar menú" className="absolute inset-0 bg-texto/30" onClick={() => setMasAbierto(false)} />
          <div
            ref={hojaRef}
            role="dialog"
            aria-modal="true"
            aria-label="Más secciones"
            className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-tarjeta bg-tarjeta px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-base font-semibold">Más</span>
              <button
                type="button"
                onClick={() => setMasAbierto(false)}
                className="inline-flex min-h-toque min-w-toque items-center justify-center rounded-campo text-texto-2 hover:bg-fondo"
                aria-label="Cerrar"
              >
                {ic('M6 6l12 12M18 6 6 18')}
              </button>
            </div>
            <nav aria-label="Más secciones" className="mt-1 space-y-1">
              {EN_MAS_MOVIL.map(enlaceLateral)}
            </nav>
            <div className="mt-4 border-t border-borde pt-4">{cuenta}</div>
          </div>
        </div>
      )}
    </div>
  );
}
