'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Tema } from '@/lib/temporada';

/**
 * Tema de temporada calculado en el servidor (lib/temporada.ts) y pasado a los
 * componentes cliente (AppShell) para el chip y la guirnalda. Fuera de temporada
 * `tema` es null y no se pinta nada extra.
 */
interface Temporada {
  tema: Tema | null;
  chip: string | null;
}

const Ctx = createContext<Temporada>({ tema: null, chip: null });

export function TemporadaProvider({ value, children }: { value: Temporada; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useTemporada = () => useContext(Ctx);

/** Envoltorio sin caja (display: contents) que activa los estilos de temporada. */
export function EnvolturaTema({ tema, children }: { tema: Tema | null; children: ReactNode }) {
  return tema ? (
    <div data-tema={tema} className="contents">
      {children}
    </div>
  ) : (
    <>{children}</>
  );
}
