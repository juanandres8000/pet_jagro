/**
 * P&G: guard mensual, detección de ventana mensual y elección del backfill. Puro, sin BD.
 * Las pruebas de escritura del paso 0 viven en pyg-db.test.ts (sólo tablas __test_).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esVentanaMensual, guardMensualAcepta, resumenPurga } from '../lib/hgi/pygIngest';
import { elegirMesBackfill } from '../lib/hgi/pygRefresh';
import { finDeMes, type FilaControl } from '../lib/hgi/pygStore';

const HOY = '2026-12-10';
const fila = (mes: string, estado: string, intentos = 1): FilaControl => ({
  desde: `${mes}-01`,
  hasta: finDeMes(mes),
  estado,
  lineas: 0,
  intentos,
  actualizadoEn: new Date('2026-12-01T00:00:00Z'),
} as FilaControl);
const okHastaJulio = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'].map((m) => fila(m, 'ok'));
const diaria = (d: string, estado = 'ok'): FilaControl => ({ ...fila(d.slice(0, 7), estado), desde: d, hasta: d } as FilaControl);

test('esVentanaMensual: sólo día 1 → último día del mismo mes', () => {
  assert.equal(esVentanaMensual({ desde: '2026-11-01', hasta: '2026-11-30' }), true);
  assert.equal(esVentanaMensual({ desde: '2026-02-01', hasta: '2026-02-28' }), true);
  assert.equal(esVentanaMensual({ desde: '2028-02-01', hasta: '2028-02-29' }), true);
  assert.equal(esVentanaMensual({ desde: '2026-11-30', hasta: '2026-11-30' }), false);
  assert.equal(esVentanaMensual({ desde: '2026-11-01', hasta: '2026-11-29' }), false);
  assert.equal(esVentanaMensual({ desde: '2026-11-01', hasta: '2026-12-31' }), false);
});

test('guard mensual: > 0 y ≥ 50 % de lo que el mes ya tiene', () => {
  assert.equal(guardMensualAcepta(33_000, 33_254), true);
  assert.equal(guardMensualAcepta(16_627, 33_254), true);
  assert.equal(guardMensualAcepta(16_626, 33_254), false);
  assert.equal(guardMensualAcepta(0, 33_254), false);
  assert.equal(guardMensualAcepta(0, 0), false);
  assert.equal(guardMensualAcepta(10, 0), true); // mes sin nada todavía
});

test('backfill: toma el mes cerrado MÁS ANTIGUO sin mensual ok (ago → sep → oct → nov)', () => {
  // Ventanas diarias de esos meses no cuentan como mensual.
  let control = [...okHastaJulio, diaria('2026-08-19'), diaria('2026-10-17', 'error'), diaria('2026-11-01', 'vacio')];
  const orden: string[] = [];
  for (let i = 0; i < 5; i++) {
    const e = elegirMesBackfill(control, HOY);
    if (!e) break;
    orden.push(e.mes);
    control = [...control, fila(e.mes, 'ok')];
  }
  assert.deepEqual(orden, ['2026-08', '2026-09', '2026-10', '2026-11']);
  assert.equal(elegirMesBackfill(control, HOY), null); // diciembre está en curso: sin trabajo
});

test('backfill: reintenta error y pendiente hasta 3 intentos, luego sigue con el siguiente', () => {
  const base = [...okHastaJulio];
  assert.deepEqual(elegirMesBackfill([...base, fila('2026-08', 'error', 1)], HOY), {
    mes: '2026-08',
    motivo: 'reintento 2/3 tras error',
  });
  // pendiente = lambda muerto a mitad; antes nunca se volvía a elegir
  assert.equal(elegirMesBackfill([...base, fila('2026-08', 'pendiente', 2)], HOY)?.mes, '2026-08');
  // agotado: salta al siguiente
  assert.equal(elegirMesBackfill([...base, fila('2026-08', 'error', 3)], HOY)?.mes, '2026-09');
  // vacio cuenta como hecho
  assert.equal(elegirMesBackfill([...base, fila('2026-08', 'vacio')], HOY)?.mes, '2026-09');
});

test('resumenPurga agrupa por documento', () => {
  const p = (id: number, doc: number, deb: string) => ({
    id, fecha: '2026-11-06', id_comprobante: '01', documento: doc, debito: deb, credito: '0', ventana_desde: '2026-11-06',
  });
  const s = resumenPurga({ desde: '2026-11-01', hasta: '2026-11-30' }, [p(1, 195152, '100'), p(2, 195152, '50'), p(3, 7, '1')]);
  assert.match(s, /purgadas 3 líneas huérfanas de ventanas diarias en 2 documentos/);
  assert.match(s, /01-195152 \(2 lín, D 150 \/ C 0\)/);
});
