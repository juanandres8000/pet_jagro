import { formatMonto } from '../format';

/**
 * Reglas PURAS de la página Inicio: la lista "Requiere su atención" y los
 * cálculos de las tarjetas. Sin BD, para poder probarlas con datos sintéticos.
 */

export const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombreMes = (mes: string) => MESES_LARGO[Number(mes.slice(5, 7)) - 1] ?? mes;
export const diasDelMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
export function sumarMeses(mes: string, k: number): string {
  const [y, m] = mes.split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
const miles = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 0 });
const plural = (n: number, uno: string, varios: string) => `${miles(n)} ${n === 1 ? uno : varios}`;

export type Urgencia = 'urgente' | 'semana' | 'saber';
export const ETIQUETA_URGENCIA: Record<Urgencia, string> = { urgente: 'Urgente', semana: 'Esta semana', saber: 'Para saber' };
const ORDEN_URGENCIA: Record<Urgencia, number> = { urgente: 0, semana: 1, saber: 2 };

export interface Alerta {
  id: string;
  urgencia: Urgencia;
  frase: string;
  href: string;
  enlace: string;
  /** Desempate dentro de la misma urgencia: mayor primero (pesos o conteo). */
  peso: number;
  /** Texto secundario: de qué bodegas sale la cifra. */
  nota?: string;
}

export interface Tramo {
  lotes: number;
  unidades: number;
  valor: number;
}

export interface InsumosAtencion {
  /** Productos agotados que se siguen vendiendo (estado 'agotado' de Rotación). */
  agotados: number | null;
  /** Cobertura < 15 días (estado 'por_agotarse'). */
  porAgotarse: number | null;
  /**
   * Bodega de la que salen agotados y por agotarse ("Medellín"): son los
   * productos de esa bodega, juzgados con la existencia de la empresa (así los
   * calcula Rotación). Los lotes, en cambio, cuentan todas las bodegas.
   */
  bodegaNombre: string;
  cartera90: { saldo: number; docs: number } | null;
  lotesVencidos: Tramo | null;
  lotesPorVencer30: Tramo | null;
  /** Documentos de cartera aún no vencidos que vencen de hoy a hoy + 7 días. */
  docsVencen7: { docs: number; saldo: number } | null;
  /** Último mes del P&G con ventana mensual ok (null si no hay ninguno). */
  pygUltimoMes: string | null;
  /** 'YYYY-MM' de hoy (Colombia). */
  mesActual: string;
}

/** Arma la lista ordenada por urgencia. Una fila sólo aparece si su cifra es > 0. */
export function reglasAtencion(i: InsumosAtencion): Alerta[] {
  const out: Alerta[] = [];
  const agot = i.agotados ?? 0;
  const porAg = i.porAgotarse ?? 0;
  if (agot > 0) {
    out.push({
      id: 'agotados',
      urgencia: 'urgente',
      frase:
        `${plural(agot, 'producto agotado sigue', 'productos agotados siguen')} con venta` +
        (porAg > 0 ? ` y ${porAg === 1 ? 'otro se acaba' : `otros ${miles(porAg)} se acaban`} en menos de 15 días.` : '.'),
      href: '/rotacion',
      enlace: 'Ver inventario',
      peso: agot,
      nota: `Productos de la bodega ${i.bodegaNombre}; la existencia cuenta todas las bodegas.`,
    });
  } else if (porAg > 0) {
    out.push({
      id: 'por-agotarse',
      urgencia: 'semana',
      frase: `${plural(porAg, 'producto se acaba', 'productos se acaban')} en menos de 15 días al ritmo de venta actual.`,
      href: '/rotacion',
      enlace: 'Ver inventario',
      peso: porAg,
      nota: `Productos de la bodega ${i.bodegaNombre}; la existencia cuenta todas las bodegas.`,
    });
  }
  if (i.cartera90 && i.cartera90.saldo > 0) {
    out.push({
      id: 'cartera-90',
      urgencia: 'urgente',
      frase: `${formatMonto(i.cartera90.saldo)} de cartera lleva más de 90 días vencida (${plural(i.cartera90.docs, 'documento', 'documentos')}).`,
      href: '/cobros',
      enlace: 'Ver cartera',
      peso: i.cartera90.saldo,
    });
  }
  if (i.lotesVencidos && i.lotesVencidos.lotes > 0) {
    out.push({
      id: 'lotes-vencidos',
      urgencia: 'urgente',
      frase: `${plural(i.lotesVencidos.lotes, 'lote vencido', 'lotes vencidos')} con existencia (${formatMonto(i.lotesVencidos.valor)} a costo).`,
      href: '/rotacion',
      enlace: 'Ver vencimientos',
      peso: i.lotesVencidos.valor,
      nota: 'Todas las bodegas.',
    });
  }
  if (i.lotesPorVencer30 && i.lotesPorVencer30.lotes > 0) {
    out.push({
      id: 'lotes-30',
      urgencia: 'semana',
      frase: `${plural(i.lotesPorVencer30.lotes, 'lote vence', 'lotes vencen')} en los próximos 30 días (${formatMonto(i.lotesPorVencer30.valor)} a costo).`,
      href: '/rotacion',
      enlace: 'Ver vencimientos',
      peso: i.lotesPorVencer30.valor,
      nota: 'Todas las bodegas.',
    });
  }
  if (i.docsVencen7 && i.docsVencen7.docs > 0) {
    out.push({
      id: 'docs-7',
      urgencia: 'semana',
      frase: `${plural(i.docsVencen7.docs, 'documento vence', 'documentos vencen')} en los próximos 7 días por ${formatMonto(i.docsVencen7.saldo)}.`,
      href: '/cobros',
      enlace: 'Ver cartera',
      peso: i.docsVencen7.saldo,
    });
  }
  // P&G: el último mes cerrado es el anterior al actual. Más atrás que eso = atrasado.
  const esperado = sumarMeses(i.mesActual, -1);
  if (i.pygUltimoMes && i.pygUltimoMes < esperado) {
    const [ya, ma] = i.pygUltimoMes.split('-').map(Number);
    const [ye, me] = esperado.split('-').map(Number);
    const atraso = ye * 12 + me - (ya * 12 + ma);
    out.push({
      id: 'pyg',
      urgencia: 'saber',
      frase: `El P&G llega hasta ${nombreMes(i.pygUltimoMes)} de ${i.pygUltimoMes.slice(0, 4)}: ${atraso === 1 ? 'falta' : 'faltan'} ${plural(atraso, 'mes cerrado', 'meses cerrados')} por cargar.`,
      href: '/pyg',
      enlace: 'Ver resultados',
      peso: atraso,
    });
  }
  return out.sort((a, b) => ORDEN_URGENCIA[a.urgencia] - ORDEN_URGENCIA[b.urgencia] || b.peso - a.peso);
}

/**
 * Documentos por vencer en los próximos `dias` días. Mismo criterio que la
 * ventana "≤ 7 días" de Cobros → Vendedores (/api/vendedores): `diasParaVencer`
 * del resumen de cartera, que sólo trae documentos aún no vencidos.
 */
export function docsQueVencen(proximos: Array<{ diasParaVencer: number; saldo: number }>, dias = 7): { docs: number; saldo: number } {
  let docs = 0;
  let saldo = 0;
  for (const p of proximos) {
    if (p.diasParaVencer <= dias) {
      docs++;
      saldo += p.saldo;
    }
  }
  return { docs, saldo };
}

/** Avance del mes en curso contra el mes anterior completo. */
export function avanceMes(venta: number, ventaAnterior: number | null, hoy: string) {
  const mes = hoy.slice(0, 7);
  return {
    dia: Number(hoy.slice(8, 10)),
    diasMes: diasDelMes(mes),
    pctDelAnterior: ventaAnterior && ventaAnterior > 0 ? venta / ventaAnterior : null,
  };
}

/**
 * Nombre para el saludo: el del perfil si existe; si no, la parte del correo
 * antes de la @ con mayúscula inicial (gerencia@… → "Gerencia"). Nunca el correo.
 */
export function nombreSaludo(nombre: string | undefined | null, email: string | undefined | null): string {
  const n = (nombre ?? '').trim();
  if (n) return n;
  const local = (email ?? '').split('@')[0].trim();
  if (!local) return '';
  return local.charAt(0).toLocaleUpperCase('es') + local.slice(1);
}
