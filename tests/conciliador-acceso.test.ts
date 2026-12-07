/**
 * Candado temporal de la pestaña Conciliador. Sin datos reales.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accesoVigente, claveConciliador, claveValida, firmaAcceso } from '../lib/conciliador/acceso';

test('clave por defecto 1127 y la de la variable de entorno manda', () => {
  assert.equal(claveConciliador({}), '1127');
  assert.equal(claveConciliador({ CONCILIADOR_CLAVE: '  ' }), '1127');
  assert.equal(claveConciliador({ CONCILIADOR_CLAVE: '9999' }), '9999');
});

test('valida la clave exacta y rechaza lo demás', () => {
  assert.equal(claveValida('1127', '1127'), true);
  assert.equal(claveValida(' 1127 ', '1127'), true);
  for (const mala of ['1128', '112', '11270', '', '   ', null, undefined, 1127, {}, 'x'.repeat(100)]) {
    assert.equal(claveValida(mala, '1127'), false, String(mala));
  }
});

test('la cookie solo abre para el mismo usuario y la misma clave', () => {
  const c = firmaAcceso('usuario-a', '1127');
  assert.equal(accesoVigente(c, 'usuario-a', '1127'), true);
  assert.equal(accesoVigente(c, 'usuario-b', '1127'), false);
  assert.equal(accesoVigente(c, 'usuario-a', '2026'), false);
  assert.equal(accesoVigente(undefined, 'usuario-a', '1127'), false);
  assert.equal(accesoVigente('basura', 'usuario-a', '1127'), false);
  assert.equal(accesoVigente(c, '', '1127'), false);
});

test('la cookie no contiene la clave', () => {
  assert.ok(!firmaAcceso('usuario-a', '1127').includes('1127'));
});
