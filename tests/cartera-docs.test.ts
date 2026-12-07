/** Cartera por documento (dataset cartera_docs). Datos 100 % sintéticos. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentosCartera } from '../lib/hgi/mappers/carteraDocs';

const fila = (o: Record<string, unknown> = {}) => ({
  Anyo: '2026', Periodo: '10', Transaccion: '04', Documento: 1001, CodigoTercero: '900000001',
  CodigoVendedor: '07', Cuota: '0', Fecha: '2026-09-01T00:00:00', FechaVencimiento: '2026-10-01T00:00:00',
  Edad: '12', ValorDocumento: '150000', SaldoInicial: '150000', ValorGeneradoPeriodo: '0', ValorPagadoPeriodo: '0',
  SaldoFinal: '150000', ...o,
});

test('mapea campos, fechas y números', () => {
  const [d] = documentosCartera([fila()]);
  assert.deepEqual(d, {
    tercero: '900000001', transaccion: '04', documento: '1001', fecha: '2026-09-01', vencimiento: '2026-10-01',
    edad: 12, valorDocumento: 150000, cuota: 0, saldoInicial: 150000, generado: 0, pagado: 0, saldo: 150000, vendedor: '07', anyo: 2026, periodo: 10,
  });
});

test('conserva saldos a favor (negativos) y descarta saldo 0 o filas sin llave', () => {
  const r = documentosCartera([
    fila({ Transaccion: '34', Documento: 5, SaldoFinal: -20000 }),
    fila({ Documento: 6, SaldoFinal: 0 }),
    fila({ Documento: 7, CodigoTercero: '' }),
    fila({ Documento: '' }),
  ]);
  assert.equal(r.length, 1);
  assert.equal(r[0]!.saldo, -20000);
});

test('repetidos exactos se cuentan una vez; edad negativa o vacía = 0', () => {
  const r = documentosCartera([fila(), fila(), fila({ Documento: 2, Edad: '-3' }), fila({ Documento: 3, Edad: null })]);
  assert.equal(r.length, 3);
  assert.deepEqual(r.map((d) => d.edad), [12, 0, 0]);
});
