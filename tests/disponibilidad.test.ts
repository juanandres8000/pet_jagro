/**
 * Tests de la Disponibilidad por canal (docs/DISPONIBILIDAD.md). Datos 100 % sintéticos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aCsv,
  armarDisponibilidad,
  precioDeLista,
  validarParametros,
  type LoteDisp,
  type ProductoCatalogo,
  type SaldoBodega,
} from '../lib/hgi/disponibilidad/armar';

const HOY = '2026-12-16';
const s = (p: string, b: string, q: number): SaldoBodega => ({ codigo_producto: p, bodega: b, cantidad: q });
const l = (p: string, b: string, q: number, v: string | null, sin = false): LoteDisp => ({
  codigo_producto: p, bodega: b, cantidad: q, vencimiento: v, sin_lote: sin,
});

const SALDOS = [
  s('A', '01', 10), s('A', '02', 5),
  s('B', '01', -811), s('B', '03', 3000), // traslado a medias: el total manda
  s('C', '01', -4), // sólo negativo: 0 disponibles
  s('D', '0', 2),
];
const LOTES = [
  l('A', '01', 4, '2026-12-10'), // vencido
  l('A', '01', 6, '2027-03-01'),
  l('A', '02', 5, '2027-01-20'), // el próximo
  l('A', '02', 9, null, true), // lote 0: no cuenta
  l('B', '03', 3000, '2028-01-01'),
  l('D', '0', 2, '2026-12-16'), // vence hoy: no está vencido
];
const CAT: ProductoCatalogo[] = [
  { id: 'A', name: 'Producto A', price: 1000, barcode: '7701234567890', precios: [1000, 900, 800, 700, 600, 500, 400, 300], tieneEan: true },
  { id: 'B', name: 'Producto B', price: 2000, barcode: 'B', precios: [2000, 0, 0, 0, 0, 0, 0, 0], tieneEan: false },
  { id: 'C', name: 'Producto C', price: 50, barcode: '123' },
];
const INFO = new Map([['A', { nombre: 'A HGI', nombreProveedor: 'LAB X' }]]);
const base = { bodegas: null as string[] | null, lista: 1, hoy: HOY, soloConStock: true };

test('disponibles = max(0, Σ bodegas) y negativos marcados', () => {
  const r = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, base);
  const b = r.filas.find((f) => f.codigo === 'B')!;
  assert.equal(b.disponibles, 2189);
  assert.deepEqual(b.bodegasNegativas, ['01']);
  assert.ok(!r.filas.some((f) => f.codigo === 'C'), 'C no tiene stock y se oculta');
  assert.equal(r.resumen.saldosNegativosBodega, 2, 'cuenta también el negativo oculto de C');
  const c = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, { ...base, soloConStock: false }).filas.find((f) => f.codigo === 'C')!;
  assert.equal(c.disponibles, 0);
  assert.equal(c.saldo, -4);
});

test('filtro de bodegas', () => {
  const r = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, { ...base, bodegas: ['01'] });
  assert.deepEqual(r.filas.map((f) => [f.codigo, f.disponibles]), [['A', 6]], '10 en la 01 menos 4 vencidas');
  const a = r.filas[0];
  assert.equal(a.vencimientoProximo, '2027-03-01', 'sólo lotes de la 01');
  assert.equal(a.unidadesVencidas, 4);
});

test('vencimiento próximo entre no vencidos; lote 0 fuera; vence hoy no es vencido', () => {
  const r = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, base);
  const a = r.filas.find((f) => f.codigo === 'A')!;
  assert.equal(a.vencimientoProximo, '2027-01-20');
  assert.equal(a.unidadesVencidas, 4);
  const d = r.filas.find((f) => f.codigo === 'D')!;
  assert.equal(d.vencimientoProximo, HOY);
  assert.equal(d.unidadesVencidas, 0);
});

test('precio por lista, código de barras real y respaldo de nombre', () => {
  const r = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, { ...base, lista: 3 });
  const a = r.filas.find((f) => f.codigo === 'A')!;
  assert.equal(a.precio, 800);
  assert.equal(a.nombre, 'A HGI');
  assert.equal(a.proveedor, 'LAB X');
  assert.equal(r.filas.find((f) => f.codigo === 'B')!.codigoBarrasReal, false);
  const d = r.filas.find((f) => f.codigo === 'D')!;
  assert.equal(d.precio, null, 'fuera del catálogo');
  assert.equal(d.nombre, 'D');
  assert.deepEqual(r.listasDisponibles, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('snapshot viejo sin `precios`: sólo lista 1', () => {
  const viejo: ProductoCatalogo = { id: 'C', name: 'C', price: 50, barcode: '123' };
  assert.equal(precioDeLista(viejo, 1), 50);
  assert.equal(precioDeLista(viejo, 2), null);
  const r = armarDisponibilidad([s('C', '01', 1)], [], [viejo], new Map(), base);
  assert.deepEqual(r.listasDisponibles, [1]);
  assert.equal(r.filas[0].codigoBarrasReal, true, 'sin tieneEan: real si no es el código interno');
});

test('CSV: BOM, separador ; y comillas', () => {
  const r = armarDisponibilidad(SALDOS, LOTES, [...CAT, { id: 'D', name: 'Uno; "dos"', price: 5, barcode: '9' }], new Map(), base);
  const csv = aCsv(r.filas, 1);
  assert.ok(csv.startsWith('\uFEFFCódigo;Producto;'));
  assert.ok(csv.includes('"Uno; ""dos"""'));
  const b = csv.split('\r\n').find((x) => x.startsWith('B;'))!;
  assert.equal(b, 'B;Producto B;B;No;2000;2189;2028-01-01;0;');
});

test('parámetros', () => {
  const v = (q: string) => validarParametros(new URL(`http://x/api/disponibilidad?${q}`));
  // Defaults = reglas de Jotagro: sólo la 01 y Precio 2.
  assert.deepEqual(v(''), { ok: true, p: { bodegas: ['01'], lista: 2, soloConStock: true, formato: 'json' } });
  // «todas» es explícito, no el default.
  assert.deepEqual(v('bodegas=todas'), { ok: true, p: { bodegas: null, lista: 2, soloConStock: true, formato: 'json' } });
  assert.deepEqual(v('bodegas=01,02&lista=4&formato=csv&todos=1'), { ok: true, p: { bodegas: ['01', '02'], lista: 4, soloConStock: false, formato: 'csv' } });
  assert.equal(v('lista=9').ok, false);
  assert.equal(v('bodegas=01;drop').ok, false);
  assert.equal(v('formato=xlsx').ok, false);
});

test('regla de Jotagro: negativo en la 01 = no hay, aunque otra bodega tenga', () => {
  const r = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, { ...base, bodegas: ['01'] });
  assert.ok(!r.filas.some((f) => f.codigo === 'B'), 'B: −811 en la 01 y 3.000 en la 03 → no aparece');
  const todos = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, { ...base, bodegas: ['01'], soloConStock: false });
  assert.equal(todos.filas.find((f) => f.codigo === 'B')!.disponibles, 0);
});

test('las unidades vencidas se restan, con tope en el saldo', () => {
  // A en la 01: saldo 10, de ellas 4 en un lote vencido → 6.
  const a = armarDisponibilidad(SALDOS, LOTES, CAT, INFO, { ...base, bodegas: ['01'] }).filas.find((f) => f.codigo === 'A')!;
  assert.equal(a.disponibles, 6);
  assert.equal(a.unidadesVencidas, 4);
  // Todo vencido → sale de la lista; nunca negativo.
  const r = armarDisponibilidad([s('V', '01', 3)], [l('V', '01', 5, '2026-01-01')], [], new Map(), base);
  assert.equal(r.filas.length, 0);
  const t = armarDisponibilidad([s('V', '01', 3)], [l('V', '01', 5, '2026-01-01')], [], new Map(), { ...base, soloConStock: false });
  assert.equal(t.filas[0].disponibles, 0);
});

test('los códigos de sistema «PRODUCTO IVA» no se ofrecen', () => {
  const r = armarDisponibilidad([s('999999980', '01', 1), s('999999981', '01', 2), s('A', '01', 1)], [], CAT, new Map(), base);
  assert.deepEqual(r.filas.map((f) => f.codigo), ['A']);
});
