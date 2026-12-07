/** Multi-zona del Conciliador: reescritura solo con una URL válida; el login vuelve a /conciliador. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { urlZona, rewritesConciliador } from '../lib/conciliador/zona.mjs';
import { destinoSeguro } from '../lib/auth/destino';

test('sin variable o con URL inválida no hay zona', () => {
  for (const v of [undefined, '', '  ', 'conciliador.vercel.app', 'ftp://x.app', 'https://u:p@x.app', 'https://x.app/otra', 'https://x.app?a=1', 'javascript:alert(1)'])
    assert.equal(urlZona({ CONCILIADOR_URL: v }), null, String(v));
  assert.deepEqual(rewritesConciliador({}), []);
});

test('https siempre; http solo local y fuera de producción', () => {
  assert.equal(urlZona({ CONCILIADOR_URL: 'https://conciliador-jotagro.vercel.app/' }), 'https://conciliador-jotagro.vercel.app');
  assert.equal(urlZona({ CONCILIADOR_URL: 'http://127.0.0.1:3067' }), 'http://127.0.0.1:3067');
  assert.equal(urlZona({ CONCILIADOR_URL: 'http://127.0.0.1:3067', NODE_ENV: 'production', VERCEL_ENV: 'production' }), null);
  assert.equal(urlZona({ CONCILIADOR_URL: 'http://otro.app' }), null);
});

test('reescribe la raíz y todo lo de abajo hacia el basePath del conciliador', () => {
  assert.deepEqual(rewritesConciliador({ CONCILIADOR_URL: 'https://c.example.app' }), [
    { source: '/conciliador', destination: 'https://c.example.app/conciliador' },
    { source: '/conciliador/:path*', destination: 'https://c.example.app/conciliador/:path*' },
  ]);
});

test('el login devuelve al conciliador (mismo sitio) y no a otro dominio', () => {
  assert.equal(destinoSeguro('/conciliador/bandeja?tipo=sin_dueno'), '/conciliador/bandeja?tipo=sin_dueno');
  assert.equal(destinoSeguro('/conciliador'), '/conciliador');
  assert.equal(destinoSeguro('//c.example.app/conciliador'), '/');
});
