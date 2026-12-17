'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { PageHeader, Card, Badge, Button } from '@/components/ui';

/**
 * Pestaña «Conciliador»: visible para todos con el aviso de obra. El contenido
 * sólo se abre con la clave (la valida /api/conciliador/acceso en el servidor).
 * El conciliador real vive en otro repo; con CONCILIADOR_URL definida, /conciliador lo sirve
 * esa app (multi-zona, lib/conciliador/zona.mjs) y aquí aparece «Abrir el conciliador».
 */

function AvisoObra() {
  return (
    <div
      role="alert"
      className="rounded-lg border border-warn/30 bg-warn-soft px-5 py-4 text-warn"
    >
      <p className="font-serif text-lg font-semibold">🚧 Construcción en proceso: no usar aún</p>
      <p className="mt-1 text-sm">
        Este módulo todavía se está construyendo. Sus cifras no son válidas para tomar decisiones.
      </p>
    </div>
  );
}

export default function ConciliadorView() {
  const [abierto, setAbierto] = useState<boolean | null>(null);
  const [zona, setZona] = useState(false);
  const [clave, setClave] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    fetch('/api/conciliador/acceso', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        setAbierto(Boolean(j?.abierto));
        setZona(Boolean(j?.zona));
      })
      .catch(() => setAbierto(false));
  }, []);

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setError('');
    try {
      const r = await fetch('/api/conciliador/acceso', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clave }),
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.abierto) {
        setAbierto(true);
        setClave('');
      } else {
        setError(j?.mensaje ?? 'No se pudo validar la clave');
      }
    } catch {
      setError('No se pudo validar la clave');
    } finally {
      setEnviando(false);
    }
  };

  const cerrar = async () => {
    await fetch('/api/conciliador/acceso', { method: 'DELETE' }).catch(() => null);
    setAbierto(false);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Conciliador"
        subtitle="Conciliación diaria de bancos contra recibos de caja y cartera de HGI"
        actions={<Badge tone="warn">En construcción</Badge>}
      />

      <AvisoObra />

      {abierto === null && <p className="text-sm text-ink-muted">Cargando…</p>}

      {abierto === false && (
        <Card className="max-w-md p-6">
          <form onSubmit={entrar} className="space-y-4">
            <div>
              <label htmlFor="clave-conciliador" className="block text-sm font-medium text-ink">
                Clave de acceso
              </label>
              <p className="mt-1 text-xs text-ink-muted">
                Solo el equipo que lo está construyendo puede abrirlo por ahora.
              </p>
            </div>
            <input
              id="clave-conciliador"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              className="w-full rounded border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              placeholder="••••"
            />
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button type="submit" disabled={enviando || clave.trim() === ''}>
              {enviando ? 'Validando…' : 'Entrar'}
            </Button>
          </form>
        </Card>
      )}

      {abierto === true && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card className="flex flex-col p-6">
              <p className="font-serif text-lg font-semibold text-ink">Conciliador</p>
              <p className="mt-1 flex-1 text-sm text-ink-muted">
                Tablero del día, bandeja de casos, alertas, estado de cuenta y carga de extractos.
              </p>
              {zona ? (
                // Otra zona (multi-zona): navegación completa con <a>, no <Link>.
                // A /conciliador/hoy: /conciliador a secas es esta misma pestaña (app/(app)/conciliador) y gana a la zona.
                <a
                  href="/conciliador/hoy"
                  className="mt-4 self-start rounded border border-accent bg-accent px-4 py-2 text-sm font-medium text-ink-inverse hover:bg-accent-dark"
                >
                  Abrir el conciliador
                </a>
              ) : (
                <p className="mt-4 text-xs text-ink-faint">Todavía no está conectado.</p>
              )}
            </Card>
            <Card className="flex flex-col p-6">
              <p className="font-serif text-lg font-semibold text-ink">Portal de pagos</p>
              <p className="mt-1 flex-1 text-sm text-ink-muted">
                Panel general: carteras de todos los clientes, comprobantes, alertas y «ver como cliente».
              </p>
              {zona ? (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <a
                    href="/conciliador/portal"
                    className="rounded border border-accent bg-accent px-4 py-2 text-sm font-medium text-ink-inverse hover:bg-accent-dark"
                  >
                    Abrir el panel
                  </a>
                  <a href="/conciliador/clientes" className="text-sm text-accent underline">
                    Ver el portal del cliente
                  </a>
                </div>
              ) : (
                <p className="mt-4 text-xs text-ink-faint">Todavía no está conectado.</p>
              )}
            </Card>
          </div>
          <Button variant="secondary" onClick={cerrar}>
            Cerrar acceso
          </Button>
        </div>
      )}
    </div>
  );
}
