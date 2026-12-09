import { getSql as getDb, conTimeout } from '../pg';

/**
 * Topes de las queries del snapshot (ver conTimeout en lib/pg.ts). Generosos:
 * el snapshot de ventas pesa ~2 MB. Existen para que un cuelgue de la conexión
 * falle en segundos y no a los 300 s del maxDuration del cron.
 */
const LECTURA_MS = 20_000;
const ESCRITURA_MS = 60_000;

/**
 * Caché read-through generalizada en Postgres (tabla keyed-by-dataset).
 * Equivale a migrations/003_hgi_snapshot.sql. Sirve para cachear distintos
 * datasets (catálogo, clientes, …) con el mismo patrón TTL + serve-stale.
 */

export type Dataset = 'catalog' | 'clients' | 'pedidos' | 'cartera' | 'ventas' | 'recaudo' | 'clases';
/** Datasets que no tienen builder propio: los escribe otro build con las mismas filas (p. ej. cartera_docs). */
export type DatasetDerivado = 'cartera_docs';

export interface Snapshot<T> {
  data: T[];
  builtAt: Date;
  sourceCounts: Record<string, unknown> | null;
}

/**
 * Se memoiza la PROMESA en vuelo, no un booleano — ver la nota extensa en
 * lib/hgi/ventasMensualStore.ts y CLAUDE.md § "Trampas del pooler".
 *
 * Con un flag, dos llamadas concurrentes ven `false` las dos y emiten dos
 * CREATE TABLE; cada uno pide ACCESS EXCLUSIVE y, sobre la única conexión del
 * cliente (max: 1), se bloquean entre sí hasta el timeout. Aquí está latente
 * porque hgi_snapshot ya existe y el IF NOT EXISTS sale barato por NOTICE, pero
 * revienta en cualquier entorno nuevo (Preview con otra BD, restore, Postgres
 * local).
 */
let tablePromise: Promise<void> | null = null;
function ensureSnapshotTable(): Promise<void> {
  if (!tablePromise) {
    tablePromise = crearTabla().catch((err) => {
      tablePromise = null; // permite reintentar si falló
      throw err;
    });
  }
  return tablePromise;
}

async function crearTabla(): Promise<void> {
  const sql = getDb();
  await sql`
    CREATE TABLE IF NOT EXISTS hgi_snapshot (
      dataset       TEXT PRIMARY KEY,
      data          JSONB,
      built_at      TIMESTAMPTZ,
      source_counts JSONB
    )
  `;
}

/** Lee el snapshot de un dataset. Devuelve null si no hay datos guardados. */
export async function readSnapshot<T>(dataset: Dataset | DatasetDerivado): Promise<Snapshot<T> | null> {
  await ensureSnapshotTable();
  const sql = getDb();
  // postgres.js decodifica timestamptz a Date (el driver de Neon devolvía string).
  // new Date(...) acepta ambos, pero el tipo refleja lo que llega de verdad.
  const rows = (await conTimeout(
    sql`SELECT data, built_at, source_counts FROM hgi_snapshot WHERE dataset = ${dataset}`,
    LECTURA_MS,
    `readSnapshot(${dataset})`,
  )) as unknown as Array<{ data: unknown; built_at: string | Date | null; source_counts: unknown }>;

  const row = rows[0];
  if (!row || !row.data || !row.built_at || !Array.isArray(row.data)) return null;
  return {
    data: row.data as T[],
    builtAt: new Date(row.built_at),
    sourceCounts: (row.source_counts as Record<string, unknown> | null) ?? null,
  };
}

/** Periodo 'YYYY-MM' que declara un build (sourceCounts.periodo.desde), o null. */
export function periodoDeSourceCounts(sc: Record<string, unknown> | null | undefined): string | null {
  const periodo = sc?.periodo as { desde?: unknown } | undefined;
  const desde = typeof periodo?.desde === 'string' ? periodo.desde : '';
  return /^\d{4}-\d{2}/.test(desde) ? desde.slice(0, 7) : null;
}

/**
 * true sólo si el build declara explícitamente que la descarga fue completa:
 * `respuestasNoArray === 0`. Ausente = no se sabe = no completa.
 */
export function descargaCompleta(sc: Record<string, unknown> | null | undefined): boolean {
  return sc?.respuestasNoArray === 0;
}

export interface LadoGuard {
  filas: number;
  periodo: string | null;
}

/** Espejo en JS del WHERE de writeSnapshot. Lo usan los tests; la BD decide. */
export function guardAcepta(prev: LadoGuard | null, nuevo: LadoGuard & { completo: boolean }, ratio: number): boolean {
  if (!prev || prev.filas === 0) return true;
  if (nuevo.periodo && prev.periodo && prev.periodo < nuevo.periodo && nuevo.filas > 0 && nuevo.completo) return true;
  return nuevo.filas >= ratio * prev.filas;
}

/** Ratio mínimo de filas nuevas / existentes para aceptar una escritura. */
const RATIO_DEFAULT = 0.5;

/**
 * Umbral del guard, configurable por `SNAPSHOT_MIN_RATIO`.
 * Acotado a (0, 1]: un valor >1 exigiría que todo dataset creciera siempre, y
 * <=0 desactivaría el guard sin decirlo.
 */
export function ratioMinimo(): number {
  const v = Number(process.env.SNAPSHOT_MIN_RATIO);
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : RATIO_DEFAULT;
}

/**
 * Guarda (upsert) el snapshot de un dataset con built_at = ahora.
 *
 * GUARD DE TAMAÑO — aplica a TODOS los datasets.
 * Un build no sobreescribe un snapshot existente si trae MENOS del
 * `SNAPSHOT_MIN_RATIO` (default 0.5) de las filas que ya había. Devuelve `null`
 * en ese caso, para que el llamador sirva el snapshot bueno.
 *
 * El caso de 0 filas es sólo el extremo: escribir 1 fila sobre 1.271 es la misma
 * clase de lectura degradada y pasaba limpio con un guard que sólo mirara el
 * vacío. Se distinguen en el log porque el diagnóstico es distinto (fuente que
 * devuelve nada contra fuente que devuelve una muestra).
 *
 * Un dataset que legítimamente colapsa se destraba subiendo SNAPSHOT_MIN_RATIO o
 * borrando el snapshot a mano. Eso es preferible a que una lectura degradada
 * vacíe una vista en producción: el falso positivo cuesta una intervención
 * manual, el falso negativo cuesta datos malos servidos a alguien que decide con
 * ellos.
 *
 * Por qué: un build puede vaciarse sin lanzar. Caso real (2026-07-25 03:50Z):
 * `Terceros/Obtener` falló, el fallback `ObtenerLista` devolvió los 6.160
 * terceros pero SIN CodigoTipoTercero, el filtro de tipos 1+7 los descartó todos
 * y `buildClientsSnapshot` retornó `data: []` tan campante. Se escribieron 0
 * filas encima de 4.001 buenas y la vista de Clientes quedó vacía en producción
 * ~19 min. El serve-stale de readThrough no pudo actuar porque no hubo
 * excepción: el build "tuvo éxito" devolviendo nada.
 *
 * Es la misma clase de bug que el clearToken incondicional: destruir estado
 * compartido bueno a partir de una lectura degradada. Y la solución es la misma
 * forma —una condición en el propio UPDATE— para que sea ATÓMICA: comprobar el
 * conteo antes en JS dejaría una ventana en la que otro lambda escribe data
 * buena y nosotros la pisamos igual.
 *
 * Un dataset legítimamente vacío (primer build, o tabla sin datos) sí se escribe:
 * la condición sólo protege cuando YA había filas.
 *
 * CAMBIO DE PERIODO (ventas, recaudo). El 50 % sólo tiene sentido entre periodos
 * equivalentes. Esos dos datasets guardan el MES EN CURSO (del día 1 a hoy): el
 * último build de noviembre trae el mes completo (19.687 filas de ventas) y el
 * primero de diciembre trae un día. Con el ratio a secas, el snapshot quedaba
 * congelado en el mes anterior hasta ~el día 15, cada mes (desde sep-2026; el
 * 9-dic: 6.556 sobre 19.687, ratio 0,333, rechazado). Por eso, si el build declara
 * un periodo POSTERIOR al guardado (`sourceCounts.periodo.desde`), se acepta
 * cuando trae filas > 0 y declara la descarga completa (`respuestasNoArray === 0`:
 * ninguna respuesta de HGINet llegó con un cuerpo que no fuera array). Un abort o
 * un timeout ya hacen lanzar al build, así que nunca llegan aquí. Dentro del mismo
 * periodo, el ratio y el caso de 0 filas siguen igual. `guardAcepta` es el espejo
 * en JS de esta condición (tests).
 *
 * OJO al probar: cualquier prueba de escritura va contra un dataset desechable
 * `__test_<algo>`, nunca contra uno real. Ver CLAUDE.md § "Regla dura".
 */
export async function writeSnapshot<T>(
  dataset: Dataset | DatasetDerivado,
  data: T[],
  sourceCounts: Record<string, unknown>,
): Promise<Date | null> {
  await ensureSnapshotTable();
  const sql = getDb();
  // sql.json() — NO `${JSON.stringify(x)}::jsonb`. postgres.js serializa el string
  // otra vez, así que ese patrón guarda un jsonb de tipo "string" (doble
  // codificación) en vez de un array. readSnapshot exige Array.isArray(data), así
  // que la caché fallaba SIEMPRE y cada request reconstruía contra HGINet.
  // Con el driver de Neon el patrón viejo sí producía un array; es un cambio de
  // comportamiento del driver que tsc y next build no detectan.
  // El WHERE del DO UPDATE es el guard, y va aquí y no en un if previo para que
  // la comprobación y la escritura sean un solo acto atómico.
  // Se escribe si no había nada que preservar (nulo / no-array / 0 filas), si la
  // data nueva alcanza el ratio mínimo sobre la existente, o si cubre un periodo
  // POSTERIOR al guardado con filas y descarga completa (ver CAMBIO DE PERIODO).
  // Si el snapshot guardado no declara periodo, left(NULL) < x es NULL: no aplica.
  const ratio = ratioMinimo();
  const periodo = periodoDeSourceCounts(sourceCounts);
  const completo = descargaCompleta(sourceCounts);
  const rows = (await conTimeout(sql`
    INSERT INTO hgi_snapshot (dataset, data, built_at, source_counts)
    VALUES (${dataset}, ${sql.json(data as never)}, NOW(), ${sql.json(sourceCounts as never)})
    ON CONFLICT (dataset) DO UPDATE
      SET data = EXCLUDED.data,
          built_at = EXCLUDED.built_at,
          source_counts = EXCLUDED.source_counts
      WHERE hgi_snapshot.data IS NULL
         OR jsonb_typeof(hgi_snapshot.data) <> 'array'
         OR jsonb_array_length(hgi_snapshot.data) = 0
         OR jsonb_array_length(EXCLUDED.data)::numeric
            >= ${ratio}::numeric * jsonb_array_length(hgi_snapshot.data)::numeric
         OR (${periodo}::text IS NOT NULL
             AND ${completo}::boolean
             AND jsonb_array_length(EXCLUDED.data) > 0
             AND left(hgi_snapshot.source_counts->'periodo'->>'desde', 7) < ${periodo}::text)
    RETURNING built_at
  `, ESCRITURA_MS, `writeSnapshot(${dataset})`)) as unknown as Array<{ built_at: string | Date }>;

  if (rows.length === 0) {
    // Rechazado por el guard. Se relee el conteo sólo en este camino (raro) para
    // que el log diga exactamente qué se preservó y por qué.
    const prev = (await sql`
      SELECT jsonb_array_length(data) AS filas, source_counts->'periodo'->>'desde' AS desde
        FROM hgi_snapshot WHERE dataset = ${dataset}
    `) as unknown as Array<{ filas: number | null; desde: string | null }>;
    const existentes = prev[0]?.filas ?? 0;
    const periodoPrev = prev[0]?.desde?.slice(0, 7) ?? null;
    const detallePeriodo =
      periodo && periodoPrev && periodoPrev < periodo
        ? `; cambio de periodo ${periodoPrev} → ${periodo} NO aceptado (descarga completa: ${completo ? 'sí' : 'no'})`
        : periodo
          ? ` (mismo periodo ${periodo})`
          : '';

    if (data.length === 0) {
      console.error(
        `[snapshot] build de "${dataset}" devolvió 0 filas, snapshot anterior de ${existentes} filas preservado`,
      );
    } else {
      const r = existentes > 0 ? data.length / existentes : 1;
      console.error(
        `[snapshot] build de "${dataset}" devolvió ${data.length} filas sobre ${existentes} existentes ` +
          `(ratio ${r.toFixed(3)} < umbral ${ratio}), rechazado${detallePeriodo}`,
      );
    }
    return null;
  }

  return new Date(rows[0].built_at);
}
