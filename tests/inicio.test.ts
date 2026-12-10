/**
 * Tests de Inicio: frescura (cron + formato) y reglas de "Requiere su atención".
 * Datos 100 % sintéticos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  calcularFrescura,
  diaRelativo,
  expandirCampo,
  horaCol,
  horariosDe,
  proximaEjecucion,
  FUENTES_DE,
} from '../lib/inicio/frescura';
import { avanceMes, docsQueVencen, nombreSaludo, reglasAtencion, sumarMeses, type InsumosAtencion } from '../lib/inicio/reglas';
import { formatMonto, formatPct } from '../lib/format';

const nb = (s: string) => s.replace(/ /g, ' ');

test('expandirCampo: lista, rango, paso y *', () => {
  assert.deepEqual(expandirCampo('7', 0, 23), [7]);
  assert.deepEqual(expandirCampo('11,17,23', 0, 23), [11, 17, 23]);
  assert.deepEqual(expandirCampo('2-5', 0, 23), [2, 3, 4, 5]);
  assert.deepEqual(expandirCampo('*/6', 0, 23), [0, 6, 12, 18]);
  assert.equal(expandirCampo('*', 0, 59).length, 60);
});

test('proximaEjecucion: mismo día, día siguiente y estrictamente después', () => {
  const s = '7 11,17,23 * * *';
  assert.equal(proximaEjecucion(s, new Date('2026-12-09T12:00:00Z')).toISOString(), '2026-12-09T17:07:00.000Z');
  assert.equal(proximaEjecucion(s, new Date('2026-12-09T23:30:00Z')).toISOString(), '2026-12-10T11:07:00.000Z');
  assert.equal(proximaEjecucion(s, new Date('2026-12-09T17:07:00Z')).toISOString(), '2026-12-09T23:07:00.000Z');
  assert.equal(proximaEjecucion('13,43 * * * *', new Date('2026-12-31T23:50:00Z')).toISOString(), '2027-01-01T00:13:00.000Z');
});

test('todos los crons de vercel.json se pueden calcular', () => {
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const h = horariosDe(v.crons);
  for (const fuentes of Object.values(FUENTES_DE)) {
    for (const f of fuentes) {
      assert.ok(h[f], `falta cron para ${f}`);
      assert.ok(proximaEjecucion(h[f]!, new Date()) instanceof Date);
    }
  }
});

test('horaCol y diaRelativo en hora de Colombia (UTC-5)', () => {
  assert.equal(horaCol(new Date('2026-12-10T00:13:00Z')), '7:13 p. m.');
  assert.equal(horaCol(new Date('2026-12-09T05:05:00Z')), '12:05 a. m.');
  assert.equal(horaCol(new Date('2026-12-09T17:00:00Z')), '12:00 p. m.');
  const ahora = new Date('2026-12-10T00:30:00Z'); // 9 dic 7:30 p. m. en Colombia
  assert.equal(diaRelativo(new Date('2026-12-09T13:00:00Z'), ahora), 'hoy');
  assert.equal(diaRelativo(new Date('2026-12-09T04:00:00Z'), ahora), 'ayer');
  assert.equal(diaRelativo(new Date('2026-12-07T15:00:00Z'), ahora), 'el 7 dic');
});

test('calcularFrescura: manda el dato más viejo y su próximo cron', () => {
  const ahora = new Date('2026-12-10T00:30:00Z');
  const f = calcularFrescura(
    ['ventas', 'cartera'],
    { ventas: new Date('2026-12-10T00:04:00Z'), cartera: new Date('2026-12-10T00:13:00Z') },
    { ventas: '7 11,17,23 * * *', cartera: '13,43 * * * *' },
    ahora,
  );
  assert.equal(f.texto, 'Datos actualizados hoy, 7:04 p. m. · siguiente mañana a las 6:07 a. m.');
  assert.equal(f.fuenteMasVieja, 'ventas');
  assert.equal(f.alerta, false);
});

test('calcularFrescura: inventario muestra la hora de la foto y no anuncia "siguiente"', () => {
  const ahora = new Date('2026-12-10T00:30:00Z');
  const f = calcularFrescura(['rotacion'], { rotacion: new Date('2026-12-09T21:33:00Z') }, { rotacion: '2,32 * * * *' }, ahora);
  assert.equal(f.texto, 'Datos actualizados hoy, 4:33 p. m.');
  assert.equal(f.siguiente, null);
  // Si la más vieja es otra fuente, su cron sí se anuncia.
  const g = calcularFrescura(
    ['ventas', 'rotacion'],
    { ventas: new Date('2026-12-09T17:07:00Z'), rotacion: new Date('2026-12-09T21:33:00Z') },
    { ventas: '7 11,17,23 * * *', rotacion: '2,32 * * * *' },
    ahora,
  );
  assert.equal(g.texto, 'Datos actualizados hoy, 12:07 p. m. · siguiente mañana a las 6:07 a. m.');
});

test('calcularFrescura: más de 13 h → alerta', () => {
  const ahora = new Date('2026-12-10T00:30:00Z');
  const f = calcularFrescura(['cartera'], { cartera: new Date('2026-12-09T11:00:00Z') }, { cartera: '13,43 * * * *' }, ahora);
  assert.equal(f.alerta, true);
  assert.match(f.texto, /^Datos actualizados hoy, 6:00 a\. m\. · siguiente a las 7:43 p\. m\.$/);
  const g = calcularFrescura(['cartera'], { cartera: new Date('2026-12-09T12:00:00Z') }, {}, ahora);
  assert.equal(g.alerta, false);
});

test('calcularFrescura: sección sin fuentes no muestra nada; fuente sin fecha avisa', () => {
  assert.equal(calcularFrescura([], {}, {}, new Date()).texto, '');
  const f = calcularFrescura(['ventas'], {}, {}, new Date());
  assert.equal(f.alerta, true);
  assert.equal(f.texto, 'Sin fecha de actualización');
});

const base: InsumosAtencion = {
  agotados: 0,
  porAgotarse: 0,
  bodegaNombre: 'Medellín',
  cartera90: { saldo: 0, docs: 0 },
  lotesVencidos: { lotes: 0, unidades: 0, valor: 0 },
  lotesPorVencer30: { lotes: 0, unidades: 0, valor: 0 },
  docsVencen7: { docs: 0, saldo: 0 },
  pygUltimoMes: '2026-11',
  mesActual: '2026-12',
};

test('reglasAtencion: con todo en cero no hay filas', () => {
  assert.deepEqual(reglasAtencion(base), []);
  assert.deepEqual(reglasAtencion({ ...base, agotados: null, cartera90: null, lotesVencidos: null, docsVencen7: null, pygUltimoMes: null }), []);
});

test('reglasAtencion: orden por urgencia y luego por peso', () => {
  const a = reglasAtencion({
    ...base,
    agotados: 4,
    porAgotarse: 9,
    cartera90: { saldo: 350_000_000, docs: 120 },
    lotesVencidos: { lotes: 3, unidades: 10, valor: 1_250_000 },
    lotesPorVencer30: { lotes: 2, unidades: 5, valor: 800_000 },
    docsVencen7: { docs: 14, saldo: 42_100_000 },
    pygUltimoMes: '2026-07',
  });
  assert.deepEqual(a.map((x) => x.id), ['cartera-90', 'lotes-vencidos', 'agotados', 'docs-7', 'lotes-30', 'pyg']);
  assert.deepEqual(a.map((x) => x.urgencia), ['urgente', 'urgente', 'urgente', 'semana', 'semana', 'saber']);
  assert.equal(nb(a[0].frase), '$ 350,0 M de cartera lleva más de 90 días vencida (120 documentos).');
  assert.equal(a[2].frase, '4 productos agotados siguen con venta y otros 9 se acaban en menos de 15 días.');
  assert.equal(a[5].frase, 'El P&G llega hasta julio de 2026: faltan 4 meses cerrados por cargar.');
  // Agotados: productos de Medellín; lotes: todas las bodegas, y la frase ya no dice "bodega 01".
  assert.equal(a[2].nota, 'Productos de la bodega Medellín; la existencia cuenta todas las bodegas.');
  assert.equal(nb(a[1].frase), '3 lotes vencidos con existencia ($ 1,3 M a costo).');
  assert.equal(a[1].nota, 'Todas las bodegas.');
  assert.equal(a[4].nota, 'Todas las bodegas.');
  assert.equal(a[0].nota, undefined);
});

test('reglasAtencion: sin agotados, los por agotarse van a "Esta semana"; P&G al día no avisa', () => {
  const a = reglasAtencion({ ...base, porAgotarse: 1 });
  assert.equal(a.length, 1);
  assert.equal(a[0].urgencia, 'semana');
  assert.equal(a[0].frase, '1 producto se acaba en menos de 15 días al ritmo de venta actual.');
  assert.equal(reglasAtencion({ ...base, pygUltimoMes: '2026-11' }).length, 0);
  assert.equal(reglasAtencion({ ...base, pygUltimoMes: '2026-10' })[0].frase, 'El P&G llega hasta octubre de 2026: falta 1 mes cerrado por cargar.');
});

test('docsQueVencen: ventana acumulativa de diasParaVencer, como /api/vendedores', () => {
  const r = docsQueVencen([
    { diasParaVencer: 0, saldo: 10 },
    { diasParaVencer: 7, saldo: 20 },
    { diasParaVencer: 8, saldo: 40 },
  ]);
  assert.deepEqual(r, { docs: 2, saldo: 30 });
});

test('avanceMes y sumarMeses', () => {
  assert.deepEqual(avanceMes(500, 1000, '2026-12-09'), { dia: 9, diasMes: 31, pctDelAnterior: 0.5 });
  assert.equal(avanceMes(500, null, '2026-02-03').pctDelAnterior, null);
  assert.equal(avanceMes(500, 0, '2026-02-03').diasMes, 28);
  assert.equal(sumarMeses('2026-01', -1), '2025-12');
  assert.equal(sumarMeses('2026-11', 2), '2027-01');
});

test('formatMonto y formatPct en es-CO', () => {
  assert.equal(nb(formatMonto(717_920_112.8)), '$ 717,9 M');
  assert.equal(nb(formatMonto(2_577_420_853)), '$ 2.577,4 M');
  assert.equal(nb(formatMonto(950_000)), '$ 950.000');
  assert.equal(nb(formatPct(0.4531)), '45,3 %');
  assert.equal(nb(formatPct(0.3426, 0)), '34 %');
});

test('nombreSaludo: perfil primero; si no, la parte local del correo capitalizada', () => {
  assert.equal(nombreSaludo('Ana Pérez', 'gerencia@x.co'), 'Ana Pérez');
  assert.equal(nombreSaludo(undefined, 'gerencia@jotagro.com'), 'Gerencia');
  assert.equal(nombreSaludo('  ', 'compras@x.co'), 'Compras');
  assert.equal(nombreSaludo(undefined, ''), '');
  assert.ok(!nombreSaludo(undefined, 'a@b.co').includes('@'));
});

/**
 * Gráfico «Ventas por mes» (components/InicioView.tsx). El componente es .tsx y
 * node no lo importa, así que se fija su ESTRUCTURA en el fuente: una sola rejilla
 * de 12 columnas iguales donde cada columna apila cifra, barra y mes. La regresión
 * que evita: columnas flex-1 que crecían por su texto (la de diciembre se salía de
 * la tarjeta) y una fila de meses aparte que quedaba corrida respecto a las barras.
 * La verificación visual (posiciones medidas en 1440/1024/390 px) va en las capturas.
 */
test('Ventas por mes: una rejilla de 12 columnas con cifra, barra y mes en la misma columna', () => {
  const fuente = readFileSync(new URL('../components/InicioView.tsx', import.meta.url), 'utf8');
  const ini = fuente.indexOf('function VentasPorMes');
  const fin = fuente.indexOf('va en curso:', ini);
  const grafico = fuente.slice(ini, fin);
  // Una sola rejilla de 12 columnas (grid-cols-12 = repeat(12, minmax(0, 1fr))).
  assert.equal((grafico.match(/grid-cols-12/g) ?? []).length, 1);
  assert.doesNotMatch(grafico, /flex-1/, 'nada de columnas flex-1 que crezcan por su contenido');
  // El mes se pinta DENTRO del map de columnas, no en una segunda fila.
  assert.equal((grafico.match(/\{s\.meses\.map/g) ?? []).length, 1);
  assert.match(grafico, /min-w-0/);
  assert.match(grafico, /MESES_CORTO\[i\]\}<\/span>/);
  // La barra más alta deja sitio para la cifra y «parcial»: nunca 100 % del alto.
  assert.match(grafico, /calc\(\(100% - 2\.25rem\) \*/);
});
