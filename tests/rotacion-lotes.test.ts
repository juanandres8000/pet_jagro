/**
 * Tests de lote y vencimiento de la rotación (rot_lote, migración 015). Datos 100 % sintéticos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agregarLotes, agregarSaldos, resumirVencimientos, type HgiSaldoInv, type LoteVenc } from '../lib/hgi/rotacion/mappers';

const fila = (p: string, b: string, lote: string, q: number, costo: number, venc = '2028-01-31T00:00:00'): HgiSaldoInv => ({
  CodigoProducto: p, CodigoBodega: b, Lote: lote, Cantidad: q, Costo: costo, VencimientoLote: venc,
});

const RAW: HgiSaldoInv[] = [
  fila('P1', '01', 'A', 535, 28468),
  fila('P1', '01', 'B', 2782, 28468),
  fila('P1', '02', 'C', -2, 28468), // lote negativo: suma igual que en HGI
  fila('P1', '02', 'A', 254, 28468),
  fila('P2', '03', '0', 50, 1000, '2020-01-14T00:00:00'), // lote '0': fecha de relleno
  fila('P2', '03', '0', 5, 1000, '2021-03-01T00:00:00'), // repetido: se suma
  fila('P3', '01', 'X', 7, 0, '0001-01-01T00:00:00'), // sin fecha
  fila('0', '01', 'Z', 99, 1), // comodín: fuera, igual que en agregarSaldos
  { CodigoProducto: 'P4', Cantidad: 3, Costo: 10, Lote: 'L' }, // sin bodega → '0'
];

test('Σ lotes = saldo por (bodega, producto)', () => {
  const saldos = agregarSaldos(RAW);
  const lotes = agregarLotes(RAW);
  const suma = new Map<string, number>();
  for (const l of lotes) suma.set(`${l.bodega}|${l.codigo_producto}`, (suma.get(`${l.bodega}|${l.codigo_producto}`) ?? 0) + l.cantidad);
  assert.equal(suma.size, saldos.length);
  for (const s of saldos) assert.equal(suma.get(`${s.bodega}|${s.codigo_producto}`), s.cantidad, `${s.bodega}|${s.codigo_producto}`);
  assert.ok(!lotes.some((l) => l.codigo_producto === '0'));
  assert.equal(lotes.find((l) => l.codigo_producto === 'P4')!.bodega, '0');
});

test("lote '0': sin_lote, vencimiento null y una sola fila", () => {
  const p2 = agregarLotes(RAW).filter((l) => l.codigo_producto === 'P2');
  assert.equal(p2.length, 1);
  assert.deepEqual({ lote: p2[0].lote, sin_lote: p2[0].sin_lote, vencimiento: p2[0].vencimiento, cantidad: p2[0].cantidad }, {
    lote: '0', sin_lote: true, vencimiento: null, cantidad: 55,
  });
  const p3 = agregarLotes(RAW).find((l) => l.codigo_producto === 'P3')!;
  assert.equal(p3.vencimiento, null); // centinela 0001-01-01
  assert.equal(p3.sin_lote, false);
  assert.equal(agregarLotes(RAW).find((l) => l.lote === 'A' && l.bodega === '01')!.vencimiento, '2028-01-31');
});

const HOY = '2026-12-09';
const l = (p: string, cantidad: number, vencimiento: string | null, o: Partial<LoteVenc> = {}): LoteVenc => ({
  codigo_producto: p, cantidad, costo_unitario: 100, vencimiento, sin_lote: false, ...o,
});

test("vencimientos: el lote '0' no cuenta como vencido", () => {
  const { porProducto, resumen } = resumirVencimientos([l('P', 50, '2020-01-14', { sin_lote: true })], HOY);
  assert.equal(resumen.vencidos.lotes, 0);
  assert.equal(porProducto.size, 0);
});

test('vencimientos: tramos, saldo ≤ 0 fuera y vencimiento próximo entre los no vencidos', () => {
  const { porProducto, resumen } = resumirVencimientos(
    [
      l('P', 2, '2026-11-30'), // vencido
      l('P', 10, '2026-12-09'), // vence hoy: aún no vencido, < 30
      l('P', 5, '2027-01-08'), // hoy + 30: < 90 pero no < 30
      l('P', 4, '2027-03-08'), // hoy + 89: < 90
      l('P', 9, '2027-03-09'), // hoy + 90: fuera
      l('P', -3, '2025-01-01'), // saldo negativo: no se vence
      l('P', 0, '2025-01-01'), // en cero
      l('Q', 1, null), // sin fecha
    ],
    HOY,
  );
  assert.deepEqual(resumen.vencidos, { lotes: 1, unidades: 2, valor: 200 });
  assert.deepEqual(resumen.menos30, { lotes: 1, unidades: 10, valor: 1000 });
  assert.deepEqual(resumen.menos90, { lotes: 3, unidades: 19, valor: 1900 });
  assert.deepEqual(porProducto.get('P'), { vencimientoProximo: '2026-12-09', unidadesVencidas: 2, unidadesPorVencer90: 19 });
  assert.equal(porProducto.has('Q'), false);
});

test('producto sin lotes: no aparece y el resumen queda en cero', () => {
  assert.deepEqual(agregarLotes([]), []);
  const { porProducto, resumen } = resumirVencimientos([], HOY);
  assert.equal(porProducto.size, 0);
  for (const t of [resumen.vencidos, resumen.menos30, resumen.menos90]) assert.deepEqual(t, { lotes: 0, unidades: 0, valor: 0 });
});
