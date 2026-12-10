/**
 * Indicador de frescura del encabezado: "Datos actualizados hoy, 7:13 p. m. ·
 * siguiente a las 11:07 p. m.". Funciones PURAS (sin BD): las lecturas viven en
 * lib/inicio/armar.ts y el horario sale de vercel.json, que se le pasa aquí.
 *
 * Colombia es UTC-5 permanente; los crons de Vercel corren en UTC.
 */

const TZ_MS = 5 * 3_600_000;
/** Pasado este umbral el dato más viejo de la vista se muestra en ámbar. */
export const HORAS_ALERTA = 13;

/** Fuentes de dato que alimentan las vistas. */
export type Fuente = 'ventas' | 'ventas_mensual' | 'cartera' | 'recaudo' | 'pedidos' | 'clients' | 'rotacion' | 'pyg_dia' | 'descuentos';

/** Secciones del menú nuevo. */
export type Seccion = 'inicio' | 'ventas' | 'cobros' | 'inventario' | 'clientes' | 'resultados' | 'descuentos' | 'conciliacion';

/** Qué fuentes lee cada sección (la más vieja manda). */
export const FUENTES_DE: Record<Seccion, Fuente[]> = {
  inicio: ['ventas', 'cartera', 'pedidos', 'rotacion'],
  ventas: ['ventas'],
  cobros: ['cartera', 'recaudo'],
  inventario: ['rotacion'],
  clientes: ['clients'],
  resultados: ['pyg_dia'],
  descuentos: ['descuentos'],
  conciliacion: [],
};

/**
 * Fuentes cuya próxima actualización NO se puede anunciar con certeza.
 *
 * `rotacion`: su marca es la hora de la última foto de existencias
 * (rot_saldo.tomado_en), y el cron (:02 y :32) no la toma en cada corrida.
 * refreshRotacion sólo toma la foto justo después de re-ingestar el mes en curso,
 * y eso ocurre cuando su ventana lleva más de 6 h sin ok (elegirVentanas), si la
 * ventana no está bloqueada (pendiente viva o reintentos agotados), si cabe en el
 * presupuesto de la lambda y si HGINet responde. Anunciar la próxima corrida del
 * cron como "siguiente" sería falso casi siempre, y estimar la próxima toma
 * (≈ ok del mes + 6 h) tampoco es seguro: se muestra sólo "Datos actualizados …".
 */
export const SIN_SIGUIENTE: ReadonlySet<Fuente> = new Set<Fuente>(['rotacion']);

// ---------------------------------------------------------------- cron ---

/** Expande un campo de cron (subconjunto: *, N, a-b, lista, paso). */
export function expandirCampo(campo: string, min: number, max: number): number[] {
  const out = new Set<number>();
  for (const parte of campo.split(',')) {
    const [rango, pasoTxt] = parte.split('/');
    const paso = pasoTxt ? Number(pasoTxt) : 1;
    let desde = min;
    let hasta = max;
    if (rango !== '*') {
      const [a, b] = rango.split('-').map(Number);
      desde = a;
      hasta = b === undefined ? (pasoTxt ? max : a) : b;
    }
    if (![desde, hasta, paso].every(Number.isFinite) || paso < 1) throw new Error(`Campo de cron no soportado: ${campo}`);
    for (let v = desde; v <= hasta; v += paso) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Próxima ejecución (estrictamente después de `desde`) de un cron de 5 campos en
 * UTC. Sólo minuto y hora: los crons del proyecto usan * en día, mes y semana.
 */
export function proximaEjecucion(schedule: string, desde: Date): Date {
  const [m, h, dom, mon, dow] = schedule.trim().split(/\s+/);
  if (dom !== '*' || mon !== '*' || dow !== '*') throw new Error(`Cron con día/mes no soportado: ${schedule}`);
  const minutos = expandirCampo(m, 0, 59);
  const horas = expandirCampo(h, 0, 23);
  const base = new Date(desde.getTime());
  base.setUTCSeconds(0, 0);
  for (let d = 0; d < 2; d++) {
    for (const hh of horas) {
      for (const mm of minutos) {
        const t = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + d, hh, mm);
        if (t > desde.getTime()) return new Date(t);
      }
    }
  }
  throw new Error(`Sin próxima ejecución para ${schedule}`);
}

/** Mapa fuente → expresión cron, leído de los crons de vercel.json. */
export function horariosDe(crons: Array<{ path: string; schedule: string }>): Partial<Record<Fuente, string>> {
  const out: Partial<Record<Fuente, string>> = {};
  for (const c of crons) {
    const ds = new URL(c.path, 'http://x').searchParams.get('dataset');
    if (ds) out[ds as Fuente] = c.schedule;
  }
  return out;
}

// ------------------------------------------------------------- formato ---

const diaCol = (d: Date) => new Date(d.getTime() - TZ_MS).toISOString().slice(0, 10);

/** "7:13 p. m." en hora de Colombia. */
export function horaCol(d: Date): string {
  const t = new Date(d.getTime() - TZ_MS);
  const h24 = t.getUTCHours();
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h24 < 12 ? 'a. m.' : 'p. m.'}`;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "hoy", "ayer" o "el 7 dic" relativo a `ahora`, en Colombia. */
export function diaRelativo(d: Date, ahora: Date): string {
  const a = diaCol(d);
  const hoy = diaCol(ahora);
  if (a === hoy) return 'hoy';
  if (a === diaCol(new Date(ahora.getTime() - 86_400_000))) return 'ayer';
  if (a === diaCol(new Date(ahora.getTime() + 86_400_000))) return 'mañana';
  return `el ${Number(a.slice(8, 10))} ${MESES[Number(a.slice(5, 7)) - 1]}`;
}

export interface Frescura {
  /** Texto listo para pintar. */
  texto: string;
  /** El dato más viejo supera HORAS_ALERTA. */
  alerta: boolean;
  /** ISO del dato más viejo (null si la sección no tiene fuentes con fecha). */
  masViejo: string | null;
  horasMasViejo: number | null;
  fuenteMasVieja: Fuente | null;
  siguiente: string | null;
}

/**
 * Frescura de una sección: manda el dato MÁS VIEJO de sus fuentes, y "siguiente"
 * es la próxima corrida del cron de esa misma fuente (la que lo va a renovar),
 * salvo las fuentes de SIN_SIGUIENTE, que no la anuncian.
 */
export function calcularFrescura(
  fuentes: Fuente[],
  builtAt: Partial<Record<Fuente, Date | null>>,
  horarios: Partial<Record<Fuente, string>>,
  ahora: Date,
): Frescura {
  let viejo: { f: Fuente; t: Date } | null = null;
  for (const f of fuentes) {
    const t = builtAt[f];
    if (t && (!viejo || t < viejo.t)) viejo = { f, t };
  }
  if (!viejo) {
    return { texto: fuentes.length ? 'Sin fecha de actualización' : '', alerta: fuentes.length > 0, masViejo: null, horasMasViejo: null, fuenteMasVieja: null, siguiente: null };
  }
  const horas = (ahora.getTime() - viejo.t.getTime()) / 3_600_000;
  const cron = SIN_SIGUIENTE.has(viejo.f) ? undefined : horarios[viejo.f];
  const sig = cron ? proximaEjecucion(cron, ahora) : null;
  const diaSig = sig ? diaRelativo(sig, ahora) : null;
  const textoSig = sig ? ` · siguiente ${diaSig === 'hoy' ? '' : `${diaSig} `}a las ${horaCol(sig)}` : '';
  return {
    texto: `Datos actualizados ${diaRelativo(viejo.t, ahora)}, ${horaCol(viejo.t)}${textoSig}`,
    alerta: horas > HORAS_ALERTA,
    masViejo: viejo.t.toISOString(),
    horasMasViejo: Math.round(horas * 10) / 10,
    fuenteMasVieja: viejo.f,
    siguiente: sig ? sig.toISOString() : null,
  };
}
