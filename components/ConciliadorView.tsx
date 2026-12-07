'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { PageHeader, Card, Badge, Button, type Tone } from '@/components/ui';
import { ACTUALIZADO, ETAPAS, type EstadoEtapa } from '@/lib/conciliador/avance';

/**
 * Pestaña «Conciliador»: visible para todos con el aviso de obra. El contenido
 * sólo se abre con la clave (la valida /api/conciliador/acceso en el servidor).
 * El conciliador real vive en otro repo; con CONCILIADOR_URL definida, /conciliador lo sirve
 * esa app (multi-zona, lib/conciliador/zona.mjs) y aquí aparece «Abrir el conciliador».
 */

const ESTADO: Record<EstadoEtapa, { texto: string; tono: Tone }> = {
  hecho: { texto: 'Hecho', tono: 'accent' },
  en_curso: { texto: 'En curso', tono: 'warn' },
  pendiente: { texto: 'Pendiente', tono: 'neutral' },
  espera: { texto: 'Espera accesos', tono: 'neutral' },
};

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
        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-serif text-lg font-semibold text-ink">Avance de la construcción</p>
                <p className="text-xs text-ink-muted">Actualizado {ACTUALIZADO} · plan de 50 loops</p>
              </div>
              <div className="flex gap-2">
                {zona && (
                  // Otra zona (multi-zona): navegación completa con <a>, no <Link>.
                  <a
                    href="/conciliador"
                    className="rounded border border-accent bg-accent px-4 py-2 text-sm font-medium text-ink-inverse hover:bg-accent-dark"
                  >
                    Abrir el conciliador
                  </a>
                )}
                {zona && (
                  // Portal de pagos de los clientes (vista previa con la clave 1127 hasta que se abra).
                  <a
                    href="/conciliador/clientes"
                    className="rounded border border-accent px-4 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
                  >
                    Portal de pagos
                  </a>
                )}
                <Button variant="secondary" onClick={cerrar}>
                  Cerrar acceso
                </Button>
              </div>
            </div>
            <ul className="mt-5 divide-y divide-line">
              {ETAPAS.map((e) => (
                <li key={e.loops} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-ink">
                      {e.nombre} <span className="text-ink-faint">· loops {e.loops}</span>
                    </p>
                    <p className="text-xs text-ink-muted">{e.nota}</p>
                  </div>
                  <Badge tone={ESTADO[e.estado].tono}>{ESTADO[e.estado].texto}</Badge>
                </li>
              ))}
            </ul>
          </Card>
          <p className="text-sm text-ink-muted">
            Cuando el conciliador esté desplegado, la bandeja y el tablero del día se abrirán aquí mismo.
          </p>
        </div>
      )}
    </div>
  );
}
