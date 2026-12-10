/**
 * Paso 0 del P&G (escribirMovimiento) contra la BD real, SÓLO sobre tablas
 * `__test_*` (CLAUDE.md § Regla dura). Se salta salvo con PYG_DB_TEST=1, y exige
 * DATABASE_URL por el puerto 5432 (session mode): el DDL por 6543 se cuelga.
 *
 *   PYG_DB_TEST=1 DATABASE_URL=<…:5432/…> npm test
 *
 * Lee pyg_movimiento de producción (julio y agosto de 2026) para el caso (d) y
 * escribe únicamente en __test_pyg_movimiento, que se borra al terminar.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getSql } from '../lib/pg';
import { escribirMovimiento, GuardMensualError, type Aplanado, type FilaMovimiento } from '../lib/hgi/pygIngest';

const ACTIVO = process.env.PYG_DB_TEST === '1';
const T = '__test_pyg_movimiento';
const JUL = { desde: '2026-07-01', hasta: '2026-07-31' };
const AGO = { desde: '2026-08-01', hasta: '2026-08-31' };
const L_VIEJO = '00000000-0000-0000-0000-000000000001';
const L_NUEVO = '00000000-0000-0000-0000-000000000002';

const opts = { skip: !ACTIVO && 'PYG_DB_TEST=1 para correr contra __test_' };

function fila(id: number, fecha: string, v: { desde: string; hasta: string }, lote: string, deb = 0, cred = 0, doc = 1): FilaMovimiento {
  return {
    id, fecha, mes: fecha.slice(0, 7), periodo: Number(fecha.slice(5, 7)), anio: 2026, id_comprobante: '01',
    documento: doc, cuenta: '41350501', debito: deb, credito: cred, tercero: null, referencia: null, detalle: null,
    ventana_desde: v.desde, ventana_hasta: v.hasta, lote,
  };
}
function aplanado(filas: FilaMovimiento[], v: { desde: string; hasta: string }): Aplanado {
  const fuera = filas.filter((f) => f.fecha < v.desde || f.fecha > v.hasta).length;
  return {
    filas, documentos: new Set(filas.map((f) => f.documento)).size, lineasPseudo: 0, lineasFueraVentana: fuera,
    lineasDescartadas: 0, debitos: filas.reduce((a, f) => a + f.debito, 0), creditos: filas.reduce((a, f) => a + f.credito, 0),
  };
}
const dia = (d: string) => ({ desde: d, hasta: d });

async function sembrar(filas: FilaMovimiento[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql = getSql() as any;
  await sql`INSERT INTO ${sql(T)} ${sql(filas, 'id', 'fecha', 'mes', 'periodo', 'anio', 'id_comprobante', 'documento', 'cuenta', 'debito', 'credito', 'tercero', 'referencia', 'detalle', 'ventana_desde', 'ventana_hasta', 'lote')}`;
}
async function foto(where = 'true') {
  const sql = getSql();
  return sql.unsafe(
    `SELECT id::text, fecha::text, cuenta, debito::text, credito::text, ventana_desde::text, ventana_hasta::text, lote::text
       FROM ${T} WHERE ${where} ORDER BY id`,
  );
}
const escribir = (v: { desde: string; hasta: string }, filas: FilaMovimiento[]) =>
  getSql().begin((tx) => escribirMovimiento(tx, v, aplanado(filas, v), L_NUEVO, T));

before(async () => {
  if (!ACTIVO) return;
  const url = new URL(process.env.DATABASE_URL ?? '');
  assert.equal(url.port, '5432', 'DATABASE_URL debe ir por 5432 (session mode)');
  assert.ok(T.startsWith('__test_'));
  const sql = getSql();
  await sql.unsafe(`CREATE TABLE IF NOT EXISTS ${T} (LIKE pyg_movimiento INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES)`);
  await sql.unsafe(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
});
beforeEach(async () => {
  if (ACTIVO) await getSql().unsafe(`TRUNCATE ${T}`);
});
after(async () => {
  if (!ACTIVO) return;
  await getSql().unsafe(`DROP TABLE IF EXISTS ${T}`);
  await getSql().end();
});

test('(a) documento regrabado con id nuevos no queda duplicado', opts, async () => {
  // La diaria del 10-jul capturó el documento a medias (2 líneas, descuadrado).
  await sembrar([fila(1001, '2026-07-10', dia('2026-07-10'), L_VIEJO, 100, 0, 500), fila(1002, '2026-07-10', dia('2026-07-10'), L_VIEJO, 0, 40, 500)]);
  // HGINet lo regrabó completo con otros id.
  const r = await escribir(JUL, [
    fila(2001, '2026-07-10', JUL, L_NUEVO, 100, 0, 500),
    fila(2002, '2026-07-10', JUL, L_NUEVO, 0, 60, 500),
    fila(2003, '2026-07-10', JUL, L_NUEVO, 0, 40, 500),
  ]);
  assert.deepEqual(r.purgadas.map((p) => Number(p.id)).sort(), [1001, 1002]);
  const rows = await foto();
  assert.deepEqual(rows.map((x) => x.id), ['2001', '2002', '2003']);
  const [s] = await getSql().unsafe(`SELECT sum(debito)::text d, sum(credito)::text c FROM ${T} WHERE mes='2026-07'`);
  assert.equal(s.d, '100.00');
  assert.equal(s.c, '100.00'); // cuadra: no quedó el 40 viejo encima
});

test('(b) el arrastre hacia otro mes no se toca', opts, async () => {
  await sembrar([
    fila(3001, '2026-08-01', dia('2026-07-31'), L_VIEJO, 7, 0), // arrastre de la diaria del 31-jul al 1-ago
    fila(3002, '2026-07-31', dia('2026-07-31'), L_VIEJO, 5, 0),
    fila(3003, '2026-08-01', dia('2026-08-01'), L_VIEJO, 9, 0), // diaria de otro mes
    fila(3004, '2026-06-30', dia('2026-06-30'), L_VIEJO, 3, 0), // mes anterior
  ]);
  const antes = await foto(`id IN (3001, 3003, 3004)`);
  const r = await escribir(JUL, [fila(3002, '2026-07-31', JUL, L_NUEVO, 5, 0), fila(3005, '2026-07-15', JUL, L_NUEVO, 1, 0)]);
  assert.equal(r.purgadas.length, 0);
  assert.deepEqual(await foto(`id IN (3001, 3003, 3004)`), antes);
  const [x] = await foto(`id = 3002`);
  assert.equal(x.ventana_desde, '2026-07-01'); // la mensual se adueñó de la suya
});

test('(c) una respuesta truncada no borra ni escribe nada', opts, async () => {
  const sembradas = Array.from({ length: 10 }, (_, i) => fila(4000 + i, `2026-07-${String(10 + i).padStart(2, '0')}`, dia(`2026-07-${String(10 + i).padStart(2, '0')}`), L_VIEJO, 1, 0));
  await sembrar(sembradas);
  const antes = await foto();
  // 4 de 10 (< 50 %)
  await assert.rejects(escribir(JUL, sembradas.slice(0, 4).map((f) => ({ ...f, ventana_desde: JUL.desde, ventana_hasta: JUL.hasta, lote: L_NUEVO }))), GuardMensualError);
  assert.deepEqual(await foto(), antes);
  // vacía, y vacía con arrastre solamente
  await assert.rejects(escribir(JUL, []), GuardMensualError);
  await assert.rejects(escribir(JUL, [fila(4999, '2026-08-01', JUL, L_NUEVO, 1, 0)]), GuardMensualError);
  assert.deepEqual(await foto(), antes);
});

test('(d) julio real, que mezcla mensual y diarias, queda idéntico al ingerir agosto', opts, async () => {
  const sql = getSql();
  await sql.unsafe(`INSERT INTO ${T} SELECT * FROM pyg_movimiento WHERE mes IN ('2026-07', '2026-08')`);
  const [base] = await sql.unsafe(`SELECT count(*)::int n, sum(debito)::text d, sum(credito)::text c FROM ${T} WHERE mes='2026-07'`);
  assert.deepEqual(base, { n: 36339, d: '10760765946.00', c: '10760765946.00' }); // baseline de producción
  const julioAntes = await foto(`mes = '2026-07'`);

  // Respuesta mensual de agosto = lo que hoy hay de agosto menos el documento
  // huérfano 01-187270 (1 línea, +2.976.506), que HGINet "ya no devuelve".
  const ago = await sql.unsafe(`SELECT * FROM ${T} WHERE mes='2026-08' AND NOT (id_comprobante='01' AND documento=187270)`);
  const respuesta = ago.map((r) => ({
    ...(r as unknown as FilaMovimiento),
    id: Number(r.id), debito: Number(r.debito), credito: Number(r.credito),
    fecha: String(r.fecha instanceof Date ? r.fecha.toISOString().slice(0, 10) : r.fecha).slice(0, 10),
    ventana_desde: AGO.desde, ventana_hasta: AGO.hasta, lote: L_NUEVO,
  }));
  const r = await escribir(AGO, respuesta);

  assert.deepEqual(await foto(`mes = '2026-07'`), julioAntes); // ni una columna de julio cambió
  assert.equal(r.purgadas.length, 1);
  assert.equal(r.purgadas[0].documento, 187270);
  const [a] = await sql.unsafe(`SELECT count(*)::int n, (sum(debito)-sum(credito))::text dif FROM ${T} WHERE mes='2026-08'`);
  assert.equal(a.n, 19938);
  assert.equal(a.dif, '-2.00'); // +2.976.504 − 2.976.506 del huérfano
});
