/**
 * Guard de tamaño de hgi_snapshot con cambio de periodo (ventas, recaudo).
 * `guardAcepta` es el espejo en JS del WHERE de writeSnapshot. Conteos reales del 9-dic-2026.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { descargaCompleta, guardAcepta, periodoDeSourceCounts } from '../lib/hgi/snapshotStore';

const R = 0.5;
const nov = { filas: 19_687, periodo: '2026-11' };

test('cambio de mes con descarga completa: aceptado (ventas 19.687 → 6.556)', () => {
  assert.equal(guardAcepta(nov, { filas: 6_556, periodo: '2026-12', completo: true }, R), true);
  // recaudo el 2-dic: 31 filas sobre 7.745 de noviembre
  assert.equal(guardAcepta({ filas: 7_745, periodo: '2026-11' }, { filas: 31, periodo: '2026-12', completo: true }, R), true);
});

test('build truncado dentro del mismo mes: rechazado', () => {
  assert.equal(guardAcepta({ filas: 6_556, periodo: '2026-12' }, { filas: 1_000, periodo: '2026-12', completo: true }, R), false);
  // y uno que alcanza el ratio sigue pasando
  assert.equal(guardAcepta({ filas: 6_556, periodo: '2026-12' }, { filas: 6_600, periodo: '2026-12', completo: true }, R), true);
});

test('build vacío: rechazado, también en cambio de mes', () => {
  assert.equal(guardAcepta(nov, { filas: 0, periodo: '2026-11', completo: true }, R), false);
  assert.equal(guardAcepta(nov, { filas: 0, periodo: '2026-12', completo: true }, R), false);
});

test('cambio de mes con respuestas no-array (descarga incompleta): rechazado', () => {
  assert.equal(guardAcepta(nov, { filas: 6_556, periodo: '2026-12', completo: false }, R), false);
});

test('periodo anterior al guardado o sin periodo: sólo el ratio decide', () => {
  assert.equal(guardAcepta({ filas: 6_556, periodo: '2026-12' }, { filas: 100, periodo: '2026-11', completo: true }, R), false);
  assert.equal(guardAcepta({ filas: 4_262, periodo: null }, { filas: 100, periodo: null, completo: true }, R), false);
  assert.equal(guardAcepta({ filas: 4_262, periodo: null }, { filas: 100, periodo: '2026-12', completo: true }, R), false);
});

test('sin snapshot previo (o vacío) se escribe', () => {
  assert.equal(guardAcepta(null, { filas: 0, periodo: null, completo: false }, R), true);
  assert.equal(guardAcepta({ filas: 0, periodo: '2026-11' }, { filas: 5, periodo: '2026-11', completo: false }, R), true);
});

test('periodoDeSourceCounts y descargaCompleta leen lo que declaran los builders', () => {
  assert.equal(periodoDeSourceCounts({ periodo: { desde: '2026-12-01', hasta: '2026-12-09' } }), '2026-12');
  assert.equal(periodoDeSourceCounts({ clientes: 4262 }), null);
  assert.equal(periodoDeSourceCounts(null), null);
  assert.equal(descargaCompleta({ respuestasNoArray: 0 }), true);
  assert.equal(descargaCompleta({ respuestasNoArray: 2 }), false);
  assert.equal(descargaCompleta({}), false); // ausente = no se sabe = no completa
});
