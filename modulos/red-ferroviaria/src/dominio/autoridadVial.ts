// Autoridad vial de cada paso a nivel y señales P.1 y P.3 colocadas por el concesionario (REQ-RED-015). Reglas puras.
//
// Técnico 27.10.3 y 27.10.4 (Dto. 747/1988): el ferrocarril mantiene la calzada hasta el borde de los durmientes y
// coloca las señales P.1 y P.3, y puede reclamar el pago a cada autoridad vial; 27.10.5–6: el cierre de un paso se
// coordina con la autoridad vial local. Por eso cada PaN vehicular tiene su autoridad vial (nacional, provincial o
// municipal, con su nombre) o «sin dato», y el listado por autoridad vial agrupa las señales colocadas con su fecha.
import { pasoANivelInvalido } from "./pasosANivel.ts";
import { type ErrorDeCampo, esFechaCivil, type FechaCivil } from "./vigencia.ts";

/** Técnico 27.10.4: nacional, provincial o municipal. */
export const NIVELES_DE_AUTORIDAD_VIAL = ["nacional", "provincial", "municipal"] as const;
export type NivelDeAutoridadVial = (typeof NIVELES_DE_AUTORIDAD_VIAL)[number];

/** Técnico 27.10.4: las señales que coloca el ferrocarril (P.1 y P.3 «Cruz de San Andrés»). */
export const SENALES_DEL_PASO = ["p1", "p3"] as const;
export type SenalDelPaso = (typeof SENALES_DEL_PASO)[number];

/** La autoridad vial de un PaN: su nivel y su nombre (por ejemplo, «Vialidad Nacional» o «Municipalidad de Zárate»). */
export type AutoridadVial = { nivel: NivelDeAutoridadVial; nombre: string };

/** Una señal colocada por el concesionario, con su fecha y la constancia (acta, orden de trabajo). */
export type ColocacionDeSenal = { senal: SenalDelPaso; fecha: FechaCivil; constancia: string };

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");
const comoObjeto = (entrada: unknown) =>
  (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;

/** Valida la autoridad vial: nivel y nombre. Lanza `paso-a-nivel-invalido` (422) con todos los problemas juntos. */
export function validarAutoridadVial(entrada: { nivel?: unknown; nombre?: unknown }): AutoridadVial {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  const nivel = e.nivel as NivelDeAutoridadVial;
  if (!NIVELES_DE_AUTORIDAD_VIAL.includes(nivel)) {
    errores.push({ campo: "nivel", mensaje: `La autoridad vial es ${NIVELES_DE_AUTORIDAD_VIAL.join(", ")}` });
  }
  const nombre = texto(e.nombre);
  if (nombre === "") errores.push({ campo: "nombre", mensaje: "Indicá el nombre de la autoridad vial" });
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return { nivel, nombre };
}

/**
 * Valida la colocación de una señal: P.1 o P.3, fecha no posterior a `hoy` (se registra lo ya colocado) y constancia.
 * Lanza `paso-a-nivel-invalido` (422) con todos los problemas juntos.
 */
export function validarColocacionDeSenal(
  entrada: { senal?: unknown; fecha?: unknown; constancia?: unknown },
  hoy: FechaCivil,
): ColocacionDeSenal {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  const senal = e.senal as SenalDelPaso;
  if (!SENALES_DEL_PASO.includes(senal)) {
    errores.push({ campo: "senal", mensaje: `La señal es una de ${SENALES_DEL_PASO.join(", ")}` });
  }
  if (!esFechaCivil(e.fecha)) {
    errores.push({ campo: "fecha", mensaje: "La fecha de colocación va como AAAA-MM-DD" });
  } else if (e.fecha > hoy) {
    errores.push({ campo: "fecha", mensaje: "La colocación se registra cuando ya se hizo: no puede ser futura" });
  }
  const constancia = texto(e.constancia);
  if (constancia === "") {
    errores.push({ campo: "constancia", mensaje: "Indicá la constancia de la colocación (acta u orden de trabajo)" });
  }
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return { senal, fecha: e.fecha as FechaCivil, constancia };
}

/** La clave de agrupación: nivel y nombre sin mayúsculas ni espacios de más; «sin dato» va aparte. */
const claveDeAutoridad = (a: AutoridadVial | null) =>
  a === null ? "sin-dato" : `${a.nivel}|${a.nombre.toLowerCase().replace(/\s+/g, " ")}`;

/** Nacional, provincial y municipal, por nombre; «sin dato» al final. */
function compararAutoridades(a: AutoridadVial | null, b: AutoridadVial | null): number {
  if (a === null || b === null) return (a === null ? 1 : 0) - (b === null ? 1 : 0);
  const nivel = NIVELES_DE_AUTORIDAD_VIAL.indexOf(a.nivel) - NIVELES_DE_AUTORIDAD_VIAL.indexOf(b.nivel);
  return nivel !== 0 ? nivel : a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
}

/**
 * Agrupa los PaN por su autoridad vial (técnico 27.10.4: a quién se reclama el pago), en orden: nacional, provincial,
 * municipal, por nombre, y al final los de autoridad «sin dato»; dentro de cada grupo, en el orden recibido.
 */
export function agruparPorAutoridadVial<P extends { autoridadVial: AutoridadVial | null }>(
  pasos: readonly P[],
): { autoridadVial: AutoridadVial | null; pasos: P[] }[] {
  const grupos = new Map<string, { autoridadVial: AutoridadVial | null; pasos: P[] }>();
  for (const paso of pasos) {
    const clave = claveDeAutoridad(paso.autoridadVial);
    const grupo = grupos.get(clave) ?? { autoridadVial: paso.autoridadVial, pasos: [] };
    grupo.pasos.push(paso);
    grupos.set(clave, grupo);
  }
  return [...grupos.values()].sort((a, b) => compararAutoridades(a.autoridadVial, b.autoridadVial));
}
