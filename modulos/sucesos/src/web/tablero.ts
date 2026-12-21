// Modelo de la pantalla del tablero de sucesos (T1-38): los tipos de lo que devuelven las rutas que lee (T1-34 y T1-35),
// el estado de cada reloj evaluado con la hora que corre, el orden de urgencia, el resumen de la bajada y los textos de
// la exposición de referencia y la recurrencia. Lógica pura y sin dependencias de Node: corre en el navegador. Los
// estados repiten los del dominio (`ESTADOS_DEL_RELOJ` de `dominio/relojes.ts`), que no se puede importar acá porque
// arrastra `@crm/nucleo`; `tablero.test.ts` verifica que coincidan.
import type { TonoInsignia } from "@crm/ui";
import { textoDeReloj } from "./detalle.ts";
import { formatearKm, horaLocalOficial, RUTA_DE_SUCESOS } from "./modelo.ts";

// --- Lo que devuelven las rutas ---------------------------------------------------------------------------------

export type EstadoDelReloj = "en_curso" | "por_vencer" | "vencido" | "cumplido" | "cumplido_tarde" | "a_validar";

export type EscenarioDePeaje = {
  id: string;
  nombre: string;
  linea: string | null;
  peajeMaximo: number;
  norma: string;
};

/** Anexo IV 3: la multa de referencia de un reloj vencido o cumplido tarde. Lectura propia, nunca exigible. */
export type ExposicionDelReloj = {
  rotulo: string;
  exigible: boolean;
  up: number;
  dias: number | null;
  usd: number;
  norma: string;
  descripcion: string;
  escenario: EscenarioDePeaje;
};

export type RelojDelTablero = {
  clave: string;
  tipo: string;
  nombre: string;
  inicio: string;
  vence: string;
  /** Desde cuándo está «por vencer» (técnico 8.3.1: la restitución avisa 6 h antes; los demás, al último cuarto). */
  avisoDesde: string;
  cumplidoEn: string | null;
  estado: EstadoDelReloj;
  /**
   * T1-172 (contrato 24.3.1): la hora declarada de un envío retroactivo con constancia, a validar por otro usuario. Con
   * ella el reloj está «a validar», ni cumplido ni vencido. Opcional: una API anterior no la manda.
   */
  aValidarEn?: string | null;
  exposicion: ExposicionDelReloj | null;
};

export type SucesoDelTablero = {
  id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  estado: string;
  clase: string;
  gravedad: string;
  horaSuceso: string;
  proximoVencimiento: string | null;
  relojes: RelojDelTablero[];
};

/** Una página de `GET /api/sucesos/tablero` (REQ-SUC-034). */
export type PaginaDelTablero = {
  calculadoEn: string;
  escenario: EscenarioDePeaje | null;
  advertencia: string;
  sucesos: SucesoDelTablero[];
  siguiente: string | null;
};

/** `GET /api/sucesos/escenarios-de-peaje` (REQ-SUC-036). */
export type EscenariosDePeaje = { upPorPeajeMaximo: number; advertencia: string; escenarios: EscenarioDePeaje[] };

type Conteo<T> = (T & { cantidad: number })[];

/** Lo que usa la pantalla de `GET /api/sucesos/indicadores` (REQ-SUC-035; SO-PE-001 V.1.12). */
export type IndicadoresDelPeriodo = {
  periodo: { desde: string; hasta: string };
  total: number;
  porClase: Conteo<{ id: string; nombre: string }>;
  porGravedad: Conteo<{ id: string; nombre: string }>;
};

/** Lo que usa la pantalla de `GET /api/sucesos/:id/recurrencia` (REQ-SUC-035; SO-PE-001 V.2.1 y V.3.3.7). */
export type RecurrenciaDelSuceso = {
  recurrente: boolean;
  km: number;
  /** El «mismo km»: la distancia máxima, en el mismo ramal, desde `km`. */
  toleranciaKm: number;
  pasoANivel: { denominacion: string } | null;
  antecedentes: { id: string }[];
};

// --- Estado de los relojes ------------------------------------------------------------------------------------------

/**
 * Cada estado en palabras, con su tono y su ícono: el color nunca dice solo el estado (DESIGN.md, «El estado se dice en
 * palabras»). Verde es cumplido, trigo por vencer, rojo vencido y azul un plazo que corre con holgura.
 */
export const ESTADOS_DE_RELOJ: Record<
  EstadoDelReloj,
  {
    texto: string;
    tono: TonoInsignia;
    icono: "reloj" | "reloj-de-arena" | "alerta" | "cumplido" | "atraso" | "a-validar";
  }
> = {
  en_curso: { texto: "En curso", tono: "info", icono: "reloj" },
  por_vencer: { texto: "Por vencer", tono: "atencion", icono: "reloj-de-arena" },
  vencido: { texto: "Vencido", tono: "alerta", icono: "alerta" },
  cumplido: { texto: "Cumplido", tono: "exito", icono: "cumplido" },
  cumplido_tarde: { texto: "Cumplido tarde", tono: "alerta", icono: "atraso" },
  a_validar: { texto: "A validar", tono: "neutro", icono: "a-validar" },
};

/**
 * El estado del reloj a la hora dada, con la misma regla que el servidor (`evaluarReloj` de @crm/plazos): así la
 * pantalla lo actualiza sola mientras corre la hora, sin volver a pedir el tablero.
 */
export function estadoDelReloj(
  r: Pick<RelojDelTablero, "vence" | "avisoDesde" | "cumplidoEn" | "aValidarEn">,
  ahora: Date,
): EstadoDelReloj {
  // Contrato 24.3.1: la hora declarada sin validar no es cumplido ni vencido (T1-172); no corre con la hora.
  if (r.aValidarEn) return "a_validar";
  const vence = Date.parse(r.vence);
  if (r.cumplidoEn) return Date.parse(r.cumplidoEn) <= vence ? "cumplido" : "cumplido_tarde";
  if (ahora.getTime() > vence) return "vencido";
  return ahora.getTime() >= Date.parse(r.avisoDesde) ? "por_vencer" : "en_curso";
}

/** Lo más comprometido primero (DESIGN.md): vencido, por vencer, en curso, cumplido tarde, a validar y cumplido. */
const PRIORIDAD: Record<EstadoDelReloj, number> = {
  vencido: 0,
  por_vencer: 1,
  en_curso: 2,
  cumplido_tarde: 3,
  a_validar: 4,
  cumplido: 5,
};

export type RelojEvaluado = RelojDelTablero & { norma: string };

/** Los relojes evaluados ahora, en orden de urgencia (a igual estado, el que vence antes), con su norma. */
export function relojesPorUrgencia(relojes: readonly RelojDelTablero[], ahora: Date): RelojEvaluado[] {
  return relojes
    .map((r) => ({ ...r, norma: textoDeReloj(r.tipo).norma, estado: estadoDelReloj(r, ahora) }))
    .sort((a, b) => PRIORIDAD[a.estado] - PRIORIDAD[b.estado] || Date.parse(a.vence) - Date.parse(b.vence));
}

/** Lo que dice la bajada: cuántos sucesos abiertos y cuántos relojes vencidos y por vencer, a la hora dada. */
export function resumenDelTablero(sucesos: readonly Pick<SucesoDelTablero, "relojes">[], ahora: Date) {
  let vencidos = 0;
  let porVencer = 0;
  for (const s of sucesos) {
    for (const r of s.relojes) {
      const estado = estadoDelReloj(r, ahora);
      if (estado === "vencido") vencidos++;
      if (estado === "por_vencer") porVencer++;
    }
  }
  return { sucesos: sucesos.length, vencidos, porVencer };
}

// --- Pedidos ------------------------------------------------------------------------------------------------------

type Alcance = { linea?: string | null | undefined; ramal?: string | null | undefined };

const conConsulta = (ruta: string, parametros: Record<string, string | null | undefined>) => {
  const consulta = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) if (valor) consulta.set(clave, valor);
  const texto = consulta.toString();
  return texto ? `${ruta}?${texto}` : ruta;
};

/**
 * El tablero con el alcance elegido en la barra (solo un filtro de vista: la API autoriza con el token), el escenario
 * de peaje de la exposición y el cursor de la página siguiente.
 */
export const rutaDelTablero = (f: Alcance & { escenario?: string | null; despuesDe?: string | null }) =>
  conConsulta(`${RUTA_DE_SUCESOS}/tablero`, {
    linea: f.linea,
    ramal: f.ramal,
    escenario: f.escenario,
    despuesDe: f.despuesDe,
  });

export const RUTA_DE_ESCENARIOS = `${RUTA_DE_SUCESOS}/escenarios-de-peaje`;

export const rutaDeRecurrencia = (id: string) => `${RUTA_DE_SUCESOS}/${encodeURIComponent(id)}/recurrencia`;

/** Los últimos 12 meses calendario (el actual incluido), por la fecha en Argentina, como los cuenta la API. */
export function periodoDeIndicadores(ahora: Date): { desde: string; hasta: string } {
  const hasta = horaLocalOficial(ahora).slice(0, 10);
  const [anio = 0, mes = 1] = hasta.split("-").map(Number);
  const inicio = new Date(Date.UTC(anio, mes - 1 - 11, 1));
  return { desde: inicio.toISOString().slice(0, 10), hasta };
}

export const rutaDeIndicadores = (periodo: { desde: string; hasta: string }, alcance: Alcance) =>
  conConsulta(`${RUTA_DE_SUCESOS}/indicadores`, { ...periodo, linea: alcance.linea, ramal: alcance.ramal });

// --- Textos -------------------------------------------------------------------------------------------------------

const usd = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const entero = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

export const formatearUsd = (n: number) => `US$ ${usd.format(n)}`;
export const formatearUp = (n: number) => `${entero.format(n)} UP`;

/** Anexo IV 3: UP, US$ con el escenario, los días si la multa es por día y la norma; siempre «no exigible». */
export function textoDeExposicion(e: ExposicionDelReloj): string {
  return [
    formatearUp(e.up),
    `${formatearUsd(e.usd)} con ${e.escenario.nombre}`,
    e.dias === null ? null : `${e.dias} ${e.dias === 1 ? "día" : "días"} de demora`,
    e.norma,
    "no exigible",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** La recurrencia en palabras (SO-PE-001 V.2.1): cuántos antecedentes y dónde; `null` si no es recurrente. */
export function textoDeRecurrencia(r: RecurrenciaDelSuceso): string | null {
  if (!r.recurrente) return null;
  const n = r.antecedentes.length;
  const donde = r.pasoANivel
    ? `en ${r.pasoANivel.denominacion}`
    : `a ${Math.round(r.toleranciaKm * 1000)} m o menos del km ${formatearKm(r.km)}`;
  return `Recurrente: ${n} ${n === 1 ? "antecedente" : "antecedentes"} en 12 meses ${donde}`;
}
