/**
 * Selección de mes de ventas_mensual (elegirMes). Fechas reales de hgi_ventas_mensual (9-dic-2026).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirMes, mesCerradoIncompleto, mesesDelHorizonte, type FilaCobertura } from '../lib/hgi/ventasMensual';

const HOY = '2026-12-09';
const AHORA = Date.parse('2026-12-09T23:30:00Z');

/** Horizonte completo con todos los meses cerrados bien construidos y el mes en curso fresco. */
function completo(): FilaCobertura[] {
  return mesesDelHorizonte(HOY).map((mes) =>
    mes === '2026-12'
      ? { mes, parcial: true, hasta: HOY, builtAt: new Date(AHORA - 10 * 60_000) }
      : { mes, parcial: false, hasta: null, builtAt: new Date('2026-12-05T12:00:00Z') },
  );
}
const con = (c: FilaCobertura[], fila: FilaCobertura) => c.map((x) => (x.mes === fila.mes ? fila : x));

test('mes cerrado que quedó parcial entra (oct y nov 2026, construidos el último día 22:2x Bogotá)', () => {
  let c = con(completo(), { mes: '2026-10', parcial: true, hasta: '2026-10-31', builtAt: new Date('2026-11-01T03:23:01Z') });
  c = con(c, { mes: '2026-11', parcial: true, hasta: '2026-11-30', builtAt: new Date('2026-12-01T03:22:57Z') });
  assert.equal(elegirMes(c, HOY, AHORA), '2026-11'); // el más reciente primero
  c = con(c, { mes: '2026-11', parcial: false, hasta: '2026-11-30', builtAt: new Date(AHORA) });
  assert.equal(elegirMes(c, HOY, AHORA), '2026-10');
  c = con(c, { mes: '2026-10', parcial: false, hasta: '2026-10-31', builtAt: new Date(AHORA) });
  assert.equal(elegirMes(c, HOY, AHORA), null); // reconstruidos una vez, no vuelven
});

test('mes cerrado completo no entra', () => {
  assert.equal(elegirMes(completo(), HOY, AHORA), null);
  // construido justo después de la medianoche de Bogotá (05:00 UTC del día 1): completo
  assert.equal(mesCerradoIncompleto({ mes: '2026-11', parcial: false, hasta: '2026-11-30', builtAt: new Date('2026-12-01T05:00:00Z') }), false);
});

test('marca de incompleto: parcial, hasta corto o construido antes del cierre', () => {
  const base = { mes: '2026-11', parcial: false, hasta: '2026-11-30', builtAt: new Date('2026-12-02T00:00:00Z') };
  assert.equal(mesCerradoIncompleto({ ...base, parcial: true }), true);
  assert.equal(mesCerradoIncompleto({ ...base, hasta: '2026-11-29' }), true);
  assert.equal(mesCerradoIncompleto({ ...base, builtAt: new Date('2026-12-01T04:59:59Z') }), true);
  assert.equal(mesCerradoIncompleto(base), false);
});

test('el mes en curso sigue igual: va primero si su agregado tiene > 90 min, y su parcial no lo marca', () => {
  const viejo = con(completo(), { mes: '2026-12', parcial: true, hasta: HOY, builtAt: new Date(AHORA - 91 * 60_000) });
  assert.equal(elegirMes(viejo, HOY, AHORA), '2026-12');
  // aunque haya un cerrado incompleto, el en curso vencido va antes
  const ambos = con(viejo, { mes: '2026-11', parcial: true, hasta: '2026-11-30', builtAt: new Date('2026-12-01T03:22:57Z') });
  assert.equal(elegirMes(ambos, HOY, AHORA), '2026-12');
  // fresco y parcial: no se reconstruye
  assert.equal(elegirMes(completo(), HOY, AHORA), null);
});

test('un mes que falta sigue entrando como antes', () => {
  const c = completo().filter((x) => x.mes !== '2026-03');
  assert.equal(elegirMes(c, HOY, AHORA), '2026-03');
});
