/**
 * Cartera POR DOCUMENTO (para el conciliador y su portal de clientes).
 *
 * Sale de las MISMAS filas que ya trae `buildCarteraSnapshot` (un solo periodo, el
 * vigente; ver mappers/cartera.ts): no hay llamada nueva a HGINet. Se guarda aparte,
 * en el dataset `cartera_docs` de hgi_snapshot, sin tocar el agregado `cartera` ni
 * ninguna cifra del tablero.
 *
 * A diferencia del agregado, aquí SÍ van los saldos negativos (saldos a favor,
 * transacciones 34/37/55): el conciliador los necesita. Solo se descartan los de
 * saldo 0 y las filas sin tercero o sin documento.
 */
import type { HgiCarteraDoc } from './cartera';

export interface CarteraDocumento {
  tercero: string;
  transaccion: string;
  documento: string;
  fecha: string | null; // YYYY-MM-DD
  vencimiento: string | null; // YYYY-MM-DD
  edad: number; // días de mora según HGI (0 si no viene)
  valorDocumento: number; // pesos, como los da HGI
  cuota: number; // HGI la manda "0" casi siempre
  saldoInicial: number; // al abrir el periodo
  generado: number; // ValorGeneradoPeriodo
  pagado: number; // ValorPagadoPeriodo
  saldo: number; // SaldoFinal del periodo vigente (negativo = a favor del cliente)
  vendedor: string | null;
  anyo: number;
  periodo: number;
}

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

function numero(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const t = texto(v);
  if (!t) return 0;
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

/** HGI manda "2026-09-30T00:00:00" o similar; se queda solo la fecha. */
function fecha(v: unknown): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(texto(v));
  return m ? m[1]! : null;
}

export function documentosCartera(filas: readonly HgiCarteraDoc[]): CarteraDocumento[] {
  const vistos = new Set<string>();
  const out: CarteraDocumento[] = [];
  for (const f of filas) {
    const tercero = texto(f.CodigoTercero);
    const transaccion = texto(f.Transaccion);
    const documento = texto(f.Documento);
    const saldo = numero(f.SaldoFinal);
    if (!tercero || !transaccion || !documento || saldo === 0) continue;
    // Dentro de un periodo no hay repetidos (medido 14-oct); si llegaran, se deja el primero.
    const llave = `${transaccion}|${documento}|${tercero}|${texto(f.Cuota)}`;
    if (vistos.has(llave)) continue;
    vistos.add(llave);
    out.push({
      tercero,
      transaccion,
      documento,
      fecha: fecha(f.Fecha),
      vencimiento: fecha(f.FechaVencimiento),
      edad: Math.max(0, Math.trunc(numero(f.Edad))),
      valorDocumento: numero(f.ValorDocumento),
      cuota: Math.trunc(numero(f.Cuota)),
      saldoInicial: numero(f.SaldoInicial),
      generado: numero(f.ValorGeneradoPeriodo),
      pagado: numero(f.ValorPagadoPeriodo),
      saldo,
      vendedor: texto(f.CodigoVendedor) || null,
      anyo: Math.trunc(numero(f.Anyo)),
      periodo: Math.trunc(numero(f.Periodo)),
    });
  }
  return out;
}
