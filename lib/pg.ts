import postgres from 'postgres';

/**
 * Cliente Postgres compartido (postgres.js) — sustituye a @neondatabase/serverless.
 *
 * Por qué el cambio: Neon quedó abandonado; la BD es Supabase. El driver de Neon
 * hablaba HTTP (fetch) y era stateless, así que crear un cliente por llamada era
 * gratis. postgres.js abre conexiones TCP reales: crear un pool por invocación
 * agotaría el pooler. De ahí el memo a nivel de módulo — UN cliente por lambda.
 *
 * Config obligatoria para Supabase + Vercel serverless:
 *  - `prepare: false`: el pooler de Supabase (puerto 6543, modo transaction)
 *    NO soporta prepared statements. Sin esto los queries fallan con
 *    "prepared statement ... already exists".
 *  - `max: 3` + COLA POR INSTANCIA (`conCola`): el arreglo del cuelgue de la
 *    trampa nº 2 (CLAUDE.md). Ver la explicación larga junto a `conCola`.
 *  - `idle_timeout`: suelta la conexión si la lambda queda caliente sin tráfico.
 *
 * La interfaz de uso es la misma que la de neon(): tagged template que devuelve
 * un array de filas — `await sql\`SELECT ...\`` sigue funcionando igual.
 *
 * Nota: ya no hace falta `fetchOptions: { cache: 'no-store' }`. Eso existía
 * porque el driver de Neon iba por fetch y Next.js cachea fetch por defecto;
 * sobre TCP no hay caché de Next que evitar.
 */

type Sql = ReturnType<typeof postgres>;

function esLocal(url: string): boolean {
  try {
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Conexiones por instancia y, por tanto, permisos de la cola. */
export const MAX_CONEXIONES = 3;

let client: Sql | null = null;

export function getSql(): Sql {
  if (client) return client;
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured');
  }
  client = crearCliente(process.env.DATABASE_URL);
  return client;
}

/** Cliente con la config de producción y la cola. Exportado para los tests. */
export function crearCliente(url: string, extra: Partial<postgres.Options<Record<string, never>>> = {}): Sql {
  return conCola(postgres(url, { ...opcionesCliente(url), ...extra }), MAX_CONEXIONES);
}

export function opcionesCliente(url: string): postgres.Options<Record<string, never>> {
  return {
    prepare: false,
    // Supabase exige SSL (ESSLREQUIRED); una base local no lo tiene.
    ssl: esLocal(url) ? false : 'require',
    max: MAX_CONEXIONES,
    idle_timeout: 20,
    connect_timeout: 10,
  };
}

/** Semáforo FIFO mínimo. */
class Semaforo {
  private libres: number;
  private espera: Array<() => void> = [];
  constructor(n: number) {
    this.libres = n;
  }
  async con<T>(fn: () => Promise<T>): Promise<T> {
    if (this.libres > 0) this.libres--;
    else await new Promise<void>((r) => this.espera.push(r));
    try {
      return await fn();
    } finally {
      const sig = this.espera.shift();
      if (sig) sig();
      else this.libres++;
    }
  }
}

type Thenable = { then: (ok?: unknown, ko?: unknown) => unknown; execute?: unknown };

/**
 * ============ LA TRAMPA Nº 2: POR QUÉ HAY UNA COLA ============
 *
 * postgres.js encadena queries (pipelining) cuando todas las conexiones del pool
 * están ocupadas: las escribe en el socket de una conexión ocupada sin esperar
 * respuesta (index.js `handler` → `busy` → `go`; connection.js `execute`, hasta
 * `max_pipeline` = 100). Con `prepare: false`, cada query con parámetros sale
 * además como Parse+Describe+Flush, SIN Sync, y el Bind/Execute/Sync va después.
 * Supavisor en modo transaction (6543) suelta el backend en cada ReadyForQuery;
 * lo encadenado detrás puede quedar en un backend que espera el resto para
 * siempre: `active` / `ClientRead` en pg_stat_activity y la ruta colgada sin
 * error. Con `max: 1` bastaban dos queries concurrentes en la misma instancia
 * (dos rutas a la vez con Fluid compute, o un Promise.all).
 *
 * La cola: como mucho `permisos` (= `max`) queries de primer nivel o
 * transacciones vivas a la vez. Con eso el pool siempre tiene una conexión libre
 * o por abrir y NUNCA encadena. La query toma el permiso al ejecutarse (su
 * `then`, que es cuando postgres.js la manda) y lo suelta al resolverse; para
 * entonces la conexión ya volvió a `open` (connection.js `ReadyForQuery` llama a
 * `onopen` antes de que corran las microtareas de la promesa).
 *
 * Lo que NO pasa por la cola, a propósito:
 *  - Las queries de `tx` dentro de sql.begin: van por la conexión que la
 *    transacción ya reservó, y dentro de una transacción Supavisor no suelta el
 *    backend (ReadyForQuery en estado 'T'). `begin` entero toma UN permiso.
 *  - Los fragmentos (sql`AND x = ${y}` interpolados) y los helpers (sql(tabla),
 *    sql(filas, ...cols)): nunca se ejecutan por sí solos.
 *
 * Por qué no `max_pipeline: 0` en el driver: corta `execute` antes de llamar a
 * `onexecute`, que es lo que reserva la conexión de sql.begin, y la transacción
 * revienta con UNSAFE_TRANSACTION (o, con max 1, queda sin reservar).
 *
 * Regla para quien escriba código nuevo: dentro de un sql.begin, usar SIEMPRE
 * `tx`. Esperar una query del `sql` de fuera dentro de la transacción ocupa un
 * segundo permiso; con los tres permisos tomados así, se bloquea.
 */
export function conCola(sql: Sql, permisos: number): Sql {
  const sem = new Semaforo(permisos);
  const encolar = <T>(q: T): T => {
    const query = q as unknown as Thenable;
    if (!query || typeof query.then !== 'function' || typeof query.execute !== 'function') return q;
    const thenOrig = query.then.bind(query);
    let promesa: Promise<unknown> | null = null;
    query.then = (ok?: unknown, ko?: unknown) => {
      promesa ??= sem.con(() => new Promise((res, rej) => thenOrig(res, rej)));
      return promesa.then(ok as never, ko as never);
    };
    return q;
  };
  return new Proxy(sql, {
    apply(target, self, args) {
      return encolar(Reflect.apply(target, self, args));
    },
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (prop === 'unsafe' || prop === 'file') {
        return (...args: unknown[]) => encolar((v as (...a: unknown[]) => unknown).apply(target, args));
      }
      if (prop === 'begin') {
        return (...args: unknown[]) => sem.con(() => (v as (...a: unknown[]) => Promise<unknown>).apply(target, args));
      }
      return typeof v === 'function' ? v.bind(target) : v;
    },
  }) as Sql;
}

/**
 * Descarta el cliente actual: el siguiente getSql() abre una conexión nueva.
 * Se usa cuando una query se queda sin respuesta (ver conTimeout).
 */
function descartarCliente(): void {
  const viejo = client;
  client = null;
  viejo?.end({ timeout: 1 }).catch(() => {});
}

/**
 * Query con timeout del lado del CLIENTE. Si no responde en `ms`, se cancela, se
 * descarta la conexión y se lanza un error: la ruta falla rápido en vez de
 * colgarse hasta el maxDuration de Vercel.
 *
 * Por qué no basta `statement_timeout`: el cuelgue que se vio en producción
 * (trampa 2 del pooler en CLAUDE.md) deja el backend en `active` /
 * `ClientRead` — la query YA terminó y Postgres espera al cliente. Ahí el
 * servidor no está ejecutando nada, así que `statement_timeout` nunca dispara.
 */
export async function conTimeout<T>(query: PromiseLike<T> & { cancel?: () => unknown }, ms: number, etiqueta: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        query.cancel?.();
      } catch {
        // la query pudo no haber arrancado; igual se descarta la conexión
      }
      descartarCliente();
      reject(new Error(`[pg] ${etiqueta}: sin respuesta en ${ms} ms, conexión descartada`));
    }, ms);
  });
  try {
    return await Promise.race([query, limite]);
  } finally {
    clearTimeout(timer);
  }
}
