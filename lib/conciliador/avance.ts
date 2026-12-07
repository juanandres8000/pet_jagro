/**
 * Avance de la construcción del conciliador (PLAN.md del repo conciliador-jotagro).
 * Lo ve sólo quien abre la pestaña con la clave. Se actualiza a mano por etapa.
 */

export type EstadoEtapa = "hecho" | "en_curso" | "pendiente" | "espera";

export interface Etapa {
  nombre: string;
  loops: string;
  estado: EstadoEtapa;
  nota: string;
}

export const ACTUALIZADO = "2026-12-06";

export const ETAPAS: Etapa[] = [
  {
    nombre: "Cimientos",
    loops: "01–06",
    estado: "hecho",
    nota: "Repo, reglas, calidad automática, base local y modelo de amenazas",
  },
  {
    nombre: "Base de datos",
    loops: "07–11",
    estado: "hecho",
    nota: "Esquema, roles, copia de recibos, frescura y consultas: listo en local; producción espera visto bueno de Andrés",
  },
  {
    nombre: "Bancolombia y Davivienda",
    loops: "12–19",
    estado: "hecho",
    nota: "CSV, consulta con referencias del pagador, extracto Davivienda (agosto cuadra al centavo), duplicados y pantalla de carga: listo en local",
  },
  {
    nombre: "Wompi, Plink y egresos",
    loops: "20–23",
    estado: "hecho",
    nota: "Wompi contra simulador (falta la llave), Plink: septiembre 113/113 abonos al centavo, comisiones/IVA/GMF por mes",
  },
  {
    nombre: "Motor de cruces",
    loops: "24–34",
    estado: "en_curso",
    nota: "R1–R10, pipeline diario y informe de septiembre que cuadra al centavo (≈38 % del valor cruzado, 0 asignados a otro cliente). Falta el ajuste con Jotagro (L34)",
  },
  {
    nombre: "Interfaz y despliegue",
    loops: "35–40",
    estado: "en_curso",
    nota: "Sesión y roles, bandeja, tablero del día, estado de cuenta, multi-zona (PR #11) y pipeline programado listos en local; seguridad revisada (Next 16). Falta desplegar: permisos de Vercel y visto bueno de Andrés (L08)",
  },
  {
    nombre: "Operación",
    loops: "41–46",
    estado: "en_curso",
    nota: "Alertas probadas provocando su causa, auditoría de cierre de mes, rendimiento (pipeline diario 1,5 s) y manuales listos. Falta el piloto de dos semanas con cartera",
  },
  {
    nombre: "Ampliación",
    loops: "47–50",
    estado: "espera",
    nota: "Usuario HGINet propio, cartera, portal y efectivo",
  },
];
