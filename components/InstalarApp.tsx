'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Botón «Descargar app» (PWA). Registra el service worker (public/sw.js) y abre
 * una ventana con los pasos para instalar el tablero en iPhone, Android o
 * computador. Si el navegador permite instalar con un clic (Chrome/Edge/Android,
 * evento beforeinstallprompt), la ventana trae además «Instalar ahora».
 * Abierta ya como app (standalone), no aparece.
 *
 * Variantes: `barra` (ícono en la barra superior del celular), `menu` (botón a lo
 * ancho en el menú lateral) y `enlace` (texto, en el login).
 */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

declare global {
  interface Window {
    /** Capturado por el script en línea de app/layout.tsx, por si el evento llega antes de hidratar. */
    __jagroInstall?: BeforeInstallPromptEvent | null;
  }
  interface Navigator {
    standalone?: boolean;
  }
}

type Equipo = 'iphone' | 'android' | 'computador';

const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-ink">{children}</b>;

const PASOS: Record<Equipo, { titulo: string; pasos: ReactNode[]; nota?: ReactNode }> = {
  iphone: {
    titulo: 'iPhone o iPad',
    pasos: [
      <>
        Abra <B>jagro.jumplight.co</B> en <B>Safari</B>.
      </>,
      <>
        Toque el botón <B>Compartir</B> (el cuadro con la flecha hacia arriba). En las versiones nuevas está dentro del
        menú <B>⋯</B> de la barra de abajo.
      </>,
      <>
        Baje y toque <B>Agregar a pantalla de inicio</B> (o <B>Agregar a inicio</B>).
      </>,
      <>
        Si aparece <B>Abrir como app web</B>, déjelo activado. Toque <B>Agregar</B>.
      </>,
    ],
    nota: (
      <>
        En Chrome para iPhone: toque <B>Compartir</B> junto a la barra de dirección y luego{' '}
        <B>Agregar a pantalla de inicio</B>.
      </>
    ),
  },
  android: {
    titulo: 'Android',
    pasos: [
      <>
        Abra <B>jagro.jumplight.co</B> en <B>Chrome</B>.
      </>,
      <>
        Toque el menú <B>⋮</B> (arriba a la derecha).
      </>,
      <>
        Toque <B>Agregar a la pantalla principal</B> (o <B>Instalar app</B>) y luego <B>Instalar</B>.
      </>,
    ],
    nota: (
      <>
        En Samsung Internet: menú <B>≡</B> → <B>Agregar página a</B> → <B>Pantalla de inicio</B>.
      </>
    ),
  },
  computador: {
    titulo: 'Computador',
    pasos: [
      <>
        En <B>Chrome</B>: toque el ícono de instalar en la barra de dirección, o el menú <B>⋮</B> →{' '}
        <B>Transmitir, guardar y compartir</B> → <B>Instalar página como app</B>.
      </>,
      <>
        En <B>Edge</B>: menú <B>…</B> → <B>Aplicaciones</B> → <B>Instalar este sitio como aplicación</B>.
      </>,
      <>
        En <B>Safari de Mac</B>: menú <B>Archivo</B> → <B>Agregar al Dock</B>.
      </>,
    ],
  },
};

const instalada = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function equipoActual(): Equipo {
  const ua = navigator.userAgent;
  // iPadOS se presenta como Mac: se distingue por la pantalla táctil.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/.test(ua)) return 'android';
  return 'computador';
}

function IconoDescargar({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={`${className} fill-current`}>
      <path d="M10 2a1 1 0 0 1 1 1v8.59l2.3-2.3a1 1 0 1 1 1.4 1.42l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.42L9 11.6V3a1 1 0 0 1 1-1ZM4 15a1 1 0 0 1 1 1h10a1 1 0 1 1 2 0 2 2 0 0 1-2 2H5a2 2 0 0 1-2-2 1 1 0 0 1 1-1Z" />
    </svg>
  );
}

export function InstalarApp({ variante }: { variante: 'barra' | 'menu' | 'enlace' }) {
  const [visible, setVisible] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [equipo, setEquipo] = useState<Equipo>('computador');
  const [conPrompt, setConPrompt] = useState(false);
  const evento = useRef<BeforeInstallPromptEvent | null>(null);
  const cerrar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (instalada()) return;
    setVisible(true);
    setEquipo(equipoActual());

    const tomar = (e: BeforeInstallPromptEvent) => {
      evento.current = e;
      setConPrompt(true);
    };
    if (window.__jagroInstall) tomar(window.__jagroInstall);
    const alPedir = (e: Event) => {
      e.preventDefault();
      tomar(e as BeforeInstallPromptEvent);
    };
    const alInstalar = () => {
      evento.current = null;
      window.__jagroInstall = null;
      setVisible(false);
      setAbierto(false);
    };
    window.addEventListener('beforeinstallprompt', alPedir);
    window.addEventListener('appinstalled', alInstalar);
    return () => {
      window.removeEventListener('beforeinstallprompt', alPedir);
      window.removeEventListener('appinstalled', alInstalar);
    };
  }, []);

  // Escape cierra; el foco entra a la ventana al abrir.
  useEffect(() => {
    if (!abierto) return;
    cerrar.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [abierto]);

  if (!visible) return null;

  const instalarYa = async () => {
    const e = evento.current;
    if (!e) return;
    await e.prompt();
    const { outcome } = await e.userChoice;
    // El evento sirve una sola vez; si lo rechazó, quedan los pasos manuales.
    evento.current = null;
    window.__jagroInstall = null;
    setConPrompt(false);
    if (outcome === 'accepted') {
      setAbierto(false);
      setVisible(false);
    }
  };

  const boton =
    variante === 'barra' ? (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Descargar app"
        title="Descargar app"
        className="flex items-center gap-1.5 rounded border border-accent px-2 py-1.5 text-xs font-medium text-accent transition-colors hover:bg-accent hover:text-ink-inverse"
      >
        <IconoDescargar className="h-3.5 w-3.5" />
        <span>App</span>
      </button>
    ) : variante === 'menu' ? (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="flex w-full items-center justify-center gap-2 rounded border border-accent px-3 py-2 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-ink-inverse"
      >
        <IconoDescargar className="h-4 w-4" />
        Descargar app
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-2 hover:underline"
      >
        <IconoDescargar className="h-4 w-4" />
        Descargar la app en su celular o computador
      </button>
    );

  const p = PASOS[equipo];
  return (
    <>
      {boton}
      {abierto && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-4"
          onClick={() => setAbierto(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="instalar-titulo"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full overflow-y-auto rounded-t-xl border border-line bg-surface p-5 text-left font-sans shadow-xl sm:max-w-md sm:rounded-xl"
          >
            <div className="flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-192.png" alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-lg border border-line" />
              <div className="min-w-0 flex-1">
                <h2 id="instalar-titulo" className="font-serif text-lg font-semibold text-ink">
                  Descargar la app
                </h2>
                <p className="mt-0.5 text-sm text-ink-muted">Queda con el ícono de J Agro y abre como una app.</p>
              </div>
              <button
                ref={cerrar}
                type="button"
                onClick={() => setAbierto(false)}
                aria-label="Cerrar"
                className="-mr-1 -mt-1 shrink-0 rounded p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 fill-current">
                  <path d="M5.3 5.3a1 1 0 0 1 1.4 0L10 8.6l3.3-3.3a1 1 0 1 1 1.4 1.4L11.4 10l3.3 3.3a1 1 0 0 1-1.4 1.4L10 11.4l-3.3 3.3a1 1 0 0 1-1.4-1.4L8.6 10 5.3 6.7a1 1 0 0 1 0-1.4Z" />
                </svg>
              </button>
            </div>

            {conPrompt && (
              <button
                type="button"
                onClick={instalarYa}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded bg-accent px-4 py-2.5 text-sm font-medium text-ink-inverse hover:bg-accent-dark"
              >
                <IconoDescargar className="h-4 w-4" />
                Instalar ahora
              </button>
            )}

            <div className="mt-4 grid grid-cols-3 gap-1 rounded bg-surface-muted p-1" role="tablist">
              {(Object.keys(PASOS) as Equipo[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={equipo === k}
                  onClick={() => setEquipo(k)}
                  className={`rounded px-2 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                    equipo === k ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {k === 'iphone' ? 'iPhone' : k === 'android' ? 'Android' : 'Computador'}
                </button>
              ))}
            </div>

            <ol className="mt-4 space-y-2.5 text-sm text-ink-muted" aria-label={`Pasos en ${p.titulo}`}>
              {p.pasos.map((paso, i) => (
                <li key={i} className="flex gap-3">
                  <span className="tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink-inverse">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{paso}</span>
                </li>
              ))}
            </ol>
            {p.nota && <p className="mt-3 rounded bg-cream px-3 py-2 text-xs text-ink-muted">{p.nota}</p>}

            <p className="mt-4 border-t border-line pt-3 text-xs text-ink-faint">
              La primera vez que abra la app, ingrese con su correo y contraseña. Las cifras siempre se consultan en línea:
              la app no guarda información en el teléfono.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
