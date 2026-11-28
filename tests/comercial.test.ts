import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientesPorZona, detalleZona, ventaPorMes, tendencia, UMBRAL_BAJA } from '../lib/hgi/comercial';

const z = (zona: string, clientes: Array<[string, string, number]>) => ({
  zona,
  clientes: clientes.map(([nit, nombre, venta]) => ({ nit, nombre, venta })),
});

test('ventaPorMes suma la compra por mes de todos los clientes y cuadra con la venta de la zona', () => {
  const r = clientesPorZona([
    { mes: '2026-01', zonas: [z('Zona 1', [['1', 'A', 100], ['2', 'B', 50]]), z('Zona 2', [['3', 'C', 7]])] as any },
    { mes: '2026-02', zonas: [z('Zona 1', [['1', 'A', -10], ['22222222', 'MOSTRADOR', 999]])] as any },
  ]);
  const todas = detalleZona(r, 'Todas las zonas').zona!;
  const zona1 = detalleZona(r, 'Zona 1').zona!;
  assert.deepEqual(ventaPorMes(todas.clientes, 2), [157, -10]);
  assert.deepEqual(ventaPorMes(zona1.clientes, 2), [150, -10]);
  assert.equal(ventaPorMes(zona1.clientes, 2).reduce((s, v) => s + v, 0), zona1.venta);
  assert.deepEqual(ventaPorMes([], 3), [0, 0, 0]);
});

test('tendencia compara el último mes cerrado con el promedio de los 3 anteriores', () => {
  // ene..nov, nov en curso: compara oct (60) con jul–sep (100) → −40 %
  const t = tendencia([0, 0, 0, 0, 0, 0, 100, 100, 100, 60, 5], true)!;
  assert.equal(t.mes, 9);
  assert.equal(t.promedio, 100);
  assert.ok(Math.abs(t.variacion + 0.4) < 1e-9);
  assert.equal(t.baja, true);
  // Sin mes en curso compara el último.
  assert.equal(tendencia([100, 100, 100, 90], false)!.baja, false);
  // Dejó de comprar → −100 %.
  assert.equal(tendencia([100, 100, 100, 0, 0], true)!.variacion, -1);
  // Justo en el umbral cuenta como baja.
  assert.equal(tendencia([100, 100, 100, 100 * (1 + UMBRAL_BAJA)], false)!.baja, true);
});

test('tendencia sin base devuelve null', () => {
  assert.equal(tendencia([50], true), null); // sólo el mes en curso
  assert.equal(tendencia([50, 10], true), null); // un mes cerrado, sin anteriores
  assert.equal(tendencia([0, 0, 0, 80, 1], true), null); // cliente nuevo: sin promedio previo
  assert.equal(tendencia([100, -100, 0, 20], false), null); // promedio 0 por nota crédito
  // Con menos de 3 meses previos usa los que haya.
  assert.equal(tendencia([100, 50, 3], true)!.promedio, 100);
});
