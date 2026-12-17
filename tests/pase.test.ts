import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { LLAVE_PANEL, emitirPase, verificarPase } from '../lib/auth/pase';

/** Pases firmados aquí con una llave de prueba: nunca la del panel. */
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const PRIVADA = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const PUBLICA = publicKey.export({ format: 'jwk' }) as JsonWebKey;
const T = Date.UTC(2026, 11, 17, 15);
const YO = 'persona@ejemplo.co';

test('pase del panel: válido solo aquí y solo por 60 s', async () => {
  const p = await emitirPase(PRIVADA, 'jagro', YO, T);
  assert.equal(await verificarPase(p, 'jagro', T + 60_000, PUBLICA), YO);
  assert.equal(await verificarPase(p, 'jagro', T + 61_000, PUBLICA), null);
  assert.equal(await verificarPase(p, 'otro', T, PUBLICA), null);
});

test('pase del panel: otra llave, alterado o basura → null', async () => {
  const p = await emitirPase(PRIVADA, 'jagro', YO, T);
  assert.equal(await verificarPase(p, 'jagro', T), null); // la llave real no reconoce la de prueba
  const [v, , f] = p.split('.');
  const otro = Buffer.from(JSON.stringify({ aud: 'jagro', sub: 'x@x.co', iat: T / 1000, exp: T / 1000 + 60 })).toString('base64url');
  assert.equal(await verificarPase(`${v}.${otro}.${f}`, 'jagro', T, PUBLICA), null);
  for (const x of [null, undefined, '', 'a.b', 'v1.a.b', 'v1.@.#']) assert.equal(await verificarPase(x, 'jagro', T, PUBLICA), null);
});

test('el repo solo lleva la llave pública del panel', () => {
  assert.equal('d' in LLAVE_PANEL, false);
});
