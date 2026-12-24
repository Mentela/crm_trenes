// Modelo de la pantalla del tablero de sucesos (T1-38): los tipos de lo que devuelven las rutas que lee (T1-34 y T1-35),
// el estado de cada reloj evaluado con la hora que corre, el orden de urgencia, el resumen de la bajada y los textos de
// la exposición de referencia y la recurrencia. Lógica pura y sin dependencias de Node: corre en el navegador. Los
// estados repiten los del dominio (`ESTADOS_DEL_RELOJ` de `dominio/relojes.ts`), que no se puede importar acá porque
// arrastra `@crm/nucleo`; `tablero.test.ts` verifica que coincidan.
import type { TonoInsignia } from "@crm/ui";
import type { Investigacion } from "../dominio/situacionDeInvestigacion.ts";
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
  /** Aparte del estado (T1-384). Opcional: una API anterior no la manda, y entonces se dice que no hay dato. */
  investigacion?: Investigacion;
  clase: string;
  gravedad: string;
  horaSuceso: string;
  proximoVencimiento: string | null;
  /** Opcional: una API anterior no la manda, y entonces se dice que no hay dato (nunca que no es recurrente). */
  recurrencia?: ResumenDeRecurrencia;
  relojes: RelojDelTablero[];
};

/** La recurrencia de un suceso del tablero, contada solo con lo que el usuario ve (REQ-SUC-035; T1-153). */
export type ResumenDeRecurrencia = {
  recurrente: boolean;
  antecedentes: number;
  /** Hubo más antecedentes que el tope de la API: la cantidad es un mínimo. */
  truncado: boolean;
  toleranciaKm: number;
  pasoANivel: { denominacion: string } | null;
};

/** Una página de `GET /api/sucesos/tablero` (REQ-SUC-034). */
export type PaginaDelTablero = {
  calculadoEn: string;
  escenario: EscenarioDePeaje | null;
  advertencia: string;
  sucesos: SucesoDelTablero[];
  siguiente: string | null;
};

/** Una página con la hora en que se leyó: dice cuál de dos lecturas de la primera es la más nueva. */
export type PaginaLeida = PaginaDelTablero & {
  /** `Date.now()` al recibirla. */
  leidaEn: number;
  /** En la primera: cambió qué sucesos trae desde que se cargaron las siguientes (ver `conPrimeraPagina`). */
  cambioLaLista?: boolean;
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

// --- Refresco de la primera página --------------------------------------------------------------------------------

/** El lugar de un suceso en el tablero: su próximo vencimiento (sin pendientes, al final) y, a igual, su id. */
const vaDespues = (a: SucesoDelTablero, b: SucesoDelTablero) => {
  const [va, vb] = [a, b].map((s) => (s.proximoVencimiento ? Date.parse(s.proximoVencimiento) : Infinity));
  return va === vb ? a.id > b.id : (va as number) > (vb as number);
};

/**
 * Los sucesos de las páginas cargadas, cada uno una vez: uno que cambió de lugar entre dos lecturas puede venir en dos
 * páginas, y vale el de la leída más tarde.
 */
export function sucesosDe(paginas: readonly PaginaLeida[]): SucesoDelTablero[] {
  const leidoEn = new Map<string, number>();
  for (const p of paginas) {
    for (const s of p.sucesos) leidoEn.set(s.id, Math.max(p.leidaEn, leidoEn.get(s.id) ?? p.leidaEn));
  }
  const puestos = new Set<string>();
  return paginas.flatMap((p) =>
    p.sucesos.filter((s) => {
      if (puestos.has(s.id) || leidoEn.get(s.id) !== p.leidaEn) return false;
      puestos.add(s.id);
      return true;
    }),
  );
}

/**
 * Las páginas cargadas con la primera recién leída (REQ-SUC-034): el refresco periódico trae solo esa y lo demás queda
 * hasta que el usuario lo pida. Si con la nueva entran todos, las demás sobran. Un suceso que la nueva corrió hacia
 * abajo pasa a la segunda, para que no desaparezca de la vista, y ninguno queda repetido. Si cambió qué sucesos trae,
 * la lista puede tener un hueco (uno que se cerró o cambió de lugar): `cambioLaLista` lo marca para que se diga.
 */
export function conPrimeraPagina(paginas: readonly PaginaLeida[], fresca: PaginaLeida): PaginaLeida[] {
  const [vieja, segunda, ...resto] = paginas;
  if (!vieja || !segunda || fresca.siguiente === null) return [fresca];
  const enLaFresca = new Set(fresca.sucesos.map((s) => s.id));
  const salieron = vieja.sucesos.filter((s) => !enLaFresca.has(s.id));
  const ultimo = fresca.sucesos.at(-1);
  const corridos = salieron.filter((s) => ultimo && vaDespues(s, ultimo));
  const cambio = salieron.length > 0 || vieja.sucesos.length !== fresca.sucesos.length;
  const sinRepetidos = (p: PaginaLeida) => ({ ...p, sucesos: p.sucesos.filter((s) => !enLaFresca.has(s.id)) });
  return [
    { ...fresca, ...((cambio || vieja.cambioLaLista) && { cambioLaLista: true }) },
    sinRepetidos({ ...segunda, sucesos: [...corridos, ...segunda.sucesos] }),
    ...resto.map(sinRepetidos),
  ];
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
 * de peaje de la exposición, la investigación por la que se filtra (T1-384) y el cursor de la página siguiente.
 */
export const rutaDelTablero = (
  f: Alcance & { escenario?: string | null; investigacion?: string | null; despuesDe?: string | null },
) =>
  conConsulta(`${RUTA_DE_SUCESOS}/tablero`, {
    linea: f.linea,
    ramal: f.ramal,
    escenario: f.escenario,
    investigacion: f.investigacion,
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
export const textoDeRecurrencia = (r: RecurrenciaDelSuceso): string | null =>
  textoDelResumenDeRecurrencia({ ...r, antecedentes: r.antecedentes.length, truncado: false }, r.km);

/** Lo mismo con el resumen que trae cada suceso del tablero; si la API cortó la cuenta, dice que es un mínimo. */
export function textoDelResumenDeRecurrencia(r: ResumenDeRecurrencia, km: number): string | null {
  if (!r.recurrente) return null;
  const n = r.antecedentes;
  const donde = r.pasoANivel
    ? `en ${r.pasoANivel.denominacion}`
    : `a ${Math.round(r.toleranciaKm * 1000)} m o menos del km ${formatearKm(km)}`;
  const cuantos = `${r.truncado ? "al menos " : ""}${n} ${n === 1 ? "antecedente" : "antecedentes"}`;
  return `Recurrente: ${cuantos} en 12 meses ${donde}`;
}
