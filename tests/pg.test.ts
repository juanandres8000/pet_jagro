/**
 * Cliente Postgres (lib/pg.ts): sin pipelining, para que Supavisor en modo
 * transaction no deje un backend esperando a mitad de query (trampa nº 2).
 *
 * El test de BD es opt-in y va por 5432 (session mode), sólo con SELECT:
 *   PG_DB_TEST=1 DATABASE_URL=<…:5432/…> npm test
 * Cuenta cuántas queries hay en vuelo POR CONEXIÓN con el hook `debug` de
 * postgres.js (se llama justo antes de escribir cada query al socket).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import tls from 'node:tls';
import { opcionesCliente, crearCliente, conCola, MAX_CONEXIONES } from '../lib/pg';

test('opciones del cliente: pool pequeño y sin prepared statements', () => {
  const o = opcionesCliente('postgres://u:p@aws-0-us-east-1.pooler.supabase.com:6543/postgres');
  assert.equal(o.prepare, false);
  assert.equal(o.max, MAX_CONEXIONES);
  assert.equal(o.ssl, 'require');
  assert.equal(opcionesCliente('postgres://u:p@localhost:5432/x').ssl, false);
});

/** Falso cliente: cuenta queries ejecutándose a la vez; cada una tarda `ms`. */
function falso(ms = 20) {
  let vivas = 0;
  let max = 0;
  const query = (v: unknown) => {
    const q = {
      execute: () => q,
      cancel: () => {},
      then(ok?: (x: unknown) => unknown, ko?: (e: unknown) => unknown) {
        vivas++;
        max = Math.max(max, vivas);
        return new Promise((r) => setTimeout(r, ms)).then(() => { vivas--; return [v]; }).then(ok, ko);
      },
    };
    return q;
  };
  const sql = Object.assign((s: TemplateStringsArray, ...a: unknown[]) => query(s.join('?') + a.join(',')), {
    unsafe: (t: string) => query(t),
    begin: async (fn: (tx: unknown) => Promise<unknown>) => {
      vivas++;
      max = Math.max(max, vivas);
      try { return await fn((s: TemplateStringsArray) => s.join('')); } finally { vivas--; }
    },
    fragmento: 0,
  });
  return { sql: sql as unknown as postgres.Sql, max: () => max };
}

test('cola: nunca más de `permisos` queries o transacciones vivas a la vez', async () => {
  const f = falso();
  const sql = conCola(f.sql, 3);
  const r = await Promise.all([
    ...Array.from({ length: 8 }, (_, i) => sql`SELECT ${i}`),
    sql.unsafe('SELECT 1'),
    sql.begin(async () => 'tx'),
  ]);
  assert.equal(f.max(), 3);
  assert.deepEqual(r[0], ['SELECT ?0']);
  assert.equal(r[9], 'tx');
});

test('cola: un fragmento interpolado no toma permiso y la query se ejecuta una sola vez', async () => {
  const f = falso();
  const sql = conCola(f.sql, 1);
  const frag = sql`AND x = ${1}`; // nunca se await-ea
  const q = sql`SELECT ${frag}`;
  const [a, b] = await Promise.all([q, q]); // dos await sobre la misma query
  assert.deepEqual(a, b);
  assert.equal(f.max(), 1);
});

const ACTIVO = process.env.PG_DB_TEST === '1';

/**
 * Mide en el PROTOCOLO, por socket, cuántas queries hay en vuelo: mensajes Parse
 * ('P') o Query ('Q') escritos menos ReadyForQuery ('Z') recibidos. postgres.js
 * escribe mensajes enteros, así que basta recorrer cada buffer por su longitud;
 * lo recibido puede llegar partido y se re-ensambla por socket. Se parchea
 * tls.TLSSocket (Supabase va por TLS) sólo durante la medición.
 */
async function maxEnVuelo(conCola_: boolean, conParametros: boolean) {
  const url = process.env.DATABASE_URL ?? '';
  assert.equal(new URL(url).port, '5432', 'PG_DB_TEST va por 5432');
  const proto = tls.TLSSocket.prototype as unknown as {
    write: (...a: unknown[]) => boolean;
    emit: (ev: string, ...a: unknown[]) => boolean;
  };
  const writeOrig = proto.write;
  const emitOrig = proto.emit;
  const estado = new Map<object, { vuelo: number; resto: Buffer }>();
  let max = 0;
  const de = (s: object) => estado.get(s) ?? (estado.set(s, { vuelo: 0, resto: Buffer.alloc(0) }), estado.get(s)!);
  proto.write = function (this: object, chunk: unknown, ...rest: unknown[]) {
    if (Buffer.isBuffer(chunk)) {
      const e = de(this);
      for (let i = 0; i + 5 <= chunk.length; i += 1 + chunk.readUInt32BE(i + 1)) {
        const t = String.fromCharCode(chunk[i]);
        if (t === 'P' || t === 'Q') max = Math.max(max, ++e.vuelo);
      }
    }
    return writeOrig.call(this, chunk, ...rest);
  };
  proto.emit = function (this: object, ev: string, ...args: unknown[]) {
    if (ev === 'data' && Buffer.isBuffer(args[0])) {
      const e = de(this);
      const buf = Buffer.concat([e.resto, args[0]]);
      let i = 0;
      while (i + 5 <= buf.length && i + 1 + buf.readUInt32BE(i + 1) <= buf.length) {
        if (buf[i] === 0x5a) e.vuelo = Math.max(0, e.vuelo - 1); // 'Z' (el de arranque llega con 0)
        i += 1 + buf.readUInt32BE(i + 1);
      }
      e.resto = Buffer.from(buf.subarray(i));
    }
    return emitOrig.call(this, ev, ...args);
  };
  const sql = conCola_ ? crearCliente(url) : postgres(url, { ...opcionesCliente(url), max: 1 }); // sin cola = config anterior
  const t0 = Date.now();
  try {
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        conParametros && i % 2 ? sql`SELECT ${i}::int AS i, pg_sleep(0.05)` : sql`SELECT pg_sleep(0.05)`,
      ),
    );
    return { enVuelo: max, conexiones: estado.size, ms: Date.now() - t0 };
  } finally {
    await sql.end({ timeout: 5 });
    proto.write = writeOrig;
    proto.emit = emitOrig;
  }
}

test('BD: con la config de lib/pg nunca hay más de una query en vuelo por conexión', { skip: !ACTIVO && 'PG_DB_TEST=1' }, async () => {
  for (const conParametros of [false, true]) {
    const antes = await maxEnVuelo(false, conParametros);
    const ahora = await maxEnVuelo(true, conParametros);
    console.log(`parámetros=${conParametros} · antes (max 1, sin cola): ${JSON.stringify(antes)} · ahora: ${JSON.stringify(ahora)}`);
    assert.equal(antes.conexiones, 1);
    assert.ok(antes.enVuelo > 1, 'la config anterior sí encadenaba queries en su única conexión');
    assert.ok(ahora.conexiones <= MAX_CONEXIONES);
    assert.equal(ahora.enVuelo, 1, 'una query en vuelo por conexión');
  }
});

test('BD: sql.begin con la cola reserva su conexión y convive con queries concurrentes', { skip: !ACTIVO && 'PG_DB_TEST=1' }, async () => {
  const url = process.env.DATABASE_URL ?? '';
  assert.equal(new URL(url).port, '5432');
  const sql = crearCliente(url);
  try {
    const [tx, ...resto] = await Promise.all([
      sql.begin('read only', async (t) => {
        const [a] = await t`SELECT txid_current_if_assigned() IS NULL AS ro, pg_backend_pid() AS pid`;
        await t`SELECT pg_sleep(0.2)`;
        const [b] = await t`SELECT pg_backend_pid() AS pid`;
        return { mismaConexion: a.pid === b.pid };
      }),
      ...Array.from({ length: 6 }, (_, i) => sql`SELECT ${i}::int AS i, pg_sleep(0.05)`),
    ]);
    assert.equal(tx.mismaConexion, true);
    assert.deepEqual(resto.map((r) => r[0].i), [0, 1, 2, 3, 4, 5]);
  } finally {
    await sql.end({ timeout: 5 });
  }
});
