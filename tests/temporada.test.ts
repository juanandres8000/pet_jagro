/** Tests del look de temporada (lib/temporada.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chipTemporada, hoyBogota, temaDe } from '../lib/temporada';

test('navidad del 1 al 31 de diciembre; el 1 de enero vuelve el normal', () => {
  assert.equal(temaDe('2026-11-30'), null);
  assert.equal(temaDe('2026-12-01'), 'navidad');
  assert.equal(temaDe('2026-12-17'), 'navidad');
  assert.equal(temaDe('2026-12-31'), 'navidad');
  assert.equal(temaDe('2027-01-01'), null);
  assert.equal(temaDe('basura'), null);
});

test('el día es el de Colombia (UTC-5), no el UTC', () => {
  // 1-ene-2027 03:00 UTC = 31-dic-2026 22:00 en Bogotá: sigue la navidad.
  assert.equal(hoyBogota(new Date('2027-01-01T03:00:00Z')), '2026-12-31');
  assert.equal(temaDe(hoyBogota(new Date('2027-01-01T03:00:00Z'))), 'navidad');
  assert.equal(temaDe(hoyBogota(new Date('2027-01-01T05:00:00Z'))), null);
});

test('chip', () => {
  assert.equal(chipTemporada('2026-12-17'), 'Faltan 8 días para Navidad');
  assert.equal(chipTemporada('2026-12-24'), 'Mañana es Navidad');
  assert.equal(chipTemporada('2026-12-25'), '¡Feliz Navidad!');
  assert.equal(chipTemporada('2026-12-30'), '¡Feliz año nuevo!');
  assert.equal(chipTemporada('2027-01-02'), null);
});
