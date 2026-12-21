/** Pasarela de pagos del Conciliador: secreto, interruptor, segunda validación y respuestas de duda o rechazo. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pasarelaGet, pasarelaPost, documentoValido, type DepsPasarela } from '../lib/hgi/pasarelaPagos';

const S = 'x'.repeat(40);
const B = 'https://jagro.test/api/hgi/pagos';
const doc = () => ({
  Empresa: 1, Transaccion: '01', Documento: 0, Tercero: '900111222', Recibido: 1000, Estado: 0,
  Observaciones: 'Conciliador k1',
  PagoDetalle: [{ Tercero: '900111222', Pago: 1000 }], PagoForma: [{ Valor: 1000 }],
});
function deps(o: Partial<DepsPasarela> & { escritura?: boolean } = {}) {
  const llamadas: unknown[] = [];
  const d: DepsPasarela = {
    env: { CONCILIADOR_HGI_SECRETO: S, HGI_COD_EMPRESA: '1', HGI_PAGOS_ESCRITURA: o.escritura === false ? undefined : '1' },
    get: async (r, m, p) => (llamadas.push([r, m, p]), [{ Codigo: '1' }]),
    post: async (r, m, c) => (llamadas.push([r, m, c]), { status: 200, data: [{ Documento: 77, Transaccion: '01' }] }),
    ...o,
  };
  return { d, llamadas };
}
const get = (q: string, secreto = S) => new Request(`${B}?${q}`, { headers: { 'x-conciliador-secreto': secreto } });
const post = (cuerpo: unknown, secreto = S) =>
  new Request(B, { method: 'POST', headers: { 'x-conciliador-secreto': secreto }, body: JSON.stringify(cuerpo) });

test('sin secreto configurado 503; secreto errado 401', async () => {
  const { d } = deps();
  assert.equal((await pasarelaGet(get('op=formas'), { ...d, env: {} })).status, 503);
  assert.equal((await pasarelaGet(get('op=formas', 'y'.repeat(40)), d)).status, 401);
  assert.equal((await pasarelaPost(post({}, 'corto'), d)).status, 401);
});

test('consultas: solo parámetros permitidos y máximo 31 días', async () => {
  const { d, llamadas } = deps();
  assert.equal((await pasarelaGet(get('op=formas'), d)).status, 200);
  assert.equal((await pasarelaGet(get('op=bancos'), d)).status, 200);
  const r = await pasarelaGet(get('op=historial&fecha_inicial=2026-11-01&fecha_final=2026-11-05&tercero=900111222&otro=1'), d);
  assert.equal(r.status, 200);
  assert.deepEqual(llamadas[2], ['DocumentosPagos', 'HistorialPagos', {
    codigo_transaccion: '*', numero_documento: '*', tercero: '900111222',
    fecha_inicial: '2026-11-01', fecha_final: '2026-11-05', tipo_pago: '1' }]);
  for (const q of ['op=historial&fecha_inicial=2026-10-01&fecha_final=2026-12-01', 'op=historial', 'op=detallado&fecha_inicial=2026-11-01&fecha_final=2026-11-01&tercero=abc', 'op=borrar'])
    assert.equal((await pasarelaGet(get(q), d)).status, 400, q);
  const caido = deps({ get: async () => { throw new Error('red'); } }).d;
  assert.equal((await pasarelaGet(get('op=formas'), caido)).status, 502);
});

test('crear: interruptor apagado no llama a HGI', async () => {
  const { d, llamadas } = deps({ escritura: false });
  assert.equal((await pasarelaPost(post({ op: 'crear', documento: doc() }), d)).status, 403);
  assert.equal(llamadas.length, 0);
});

test('crear: segunda validación', () => {
  assert.ok(documentoValido(doc(), 1));
  for (const cambio of [{ Empresa: 2 }, { Documento: 5 }, { Observaciones: 'otra app' }, { Tercero: 'x' }, { Recibido: 0 },
    { PagoDetalle: [] }, { PagoDetalle: [{ Tercero: '1234567', Pago: 1 }] }, { PagoForma: [] }, { Estado: 2 }])
    assert.equal(documentoValido({ ...doc(), ...cambio }, 1), false, JSON.stringify(cambio));
});

test('crear: creado, rechazo con certeza y duda', async () => {
  const ok = deps();
  const r = await pasarelaPost(post({ op: 'crear', documento: doc() }), ok.d);
  assert.equal(r.status, 200);
  assert.deepEqual(ok.llamadas[0], ['DocumentosPagos', 'Crear', [doc()]]);
  const casos: [DepsPasarela['post'], number][] = [
    [async () => ({ status: 200, data: [{ Error: { Mensaje: 'Factura sin saldo' } }] }), 422],
    [async () => ({ status: 400, data: { Error: { Mensaje: 'x' } } }), 422],
    [async () => ({ status: 500, data: null }), 502],
    [async () => ({ status: 200, data: [{ Documento: 0 }] }), 502],
    [async () => { throw new Error('tiempo'); }, 504],
  ];
  for (const [p, s] of casos) assert.equal((await pasarelaPost(post({ op: 'crear', documento: doc() }), deps({ post: p }).d)).status, s);
  assert.equal((await pasarelaPost(post({ op: 'otra', documento: doc() }), ok.d)).status, 400);
});
