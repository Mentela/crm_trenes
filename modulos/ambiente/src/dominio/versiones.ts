// Versiones congeladas de la línea de base, acto de la AC y reloj hasta la TdP (REQ-AMB-003; contrato 19.4.1 a 19.4.3;
// circular 5, consulta 68; anexo IV 5.5). La línea de base se presenta a la AC para su aprobación durante la etapa de
// transición: lo presentado tiene que ser un contenido fijo, identificable por su huella, que los cambios posteriores
// no alteran (un cambio crea otra versión). La versión solo pasa a «aprobada» u «observada» con el acto de la AC.
import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./captura.ts";

/** Estados de una versión. «presentada» la registra la presentación con constancia (T1-78). */
export const ESTADOS_DE_VERSION = ["congelada", "presentada", "aprobada", "observada"] as const;
export type EstadoDeVersion = (typeof ESTADOS_DE_VERSION)[number];

/** Contrato 19.4.1: la AC aprueba la línea de base; si no la aprueba, la observa. */
export const RESULTADOS_DE_ACTO = ["aprobada", "observada"] as const;
export type ResultadoDeActo = (typeof RESULTADOS_DE_ACTO)[number];

export const esResultadoDeActo = (valor: string): valor is ResultadoDeActo =>
  (RESULTADOS_DE_ACTO as readonly string[]).includes(valor);

/** Lo que identifica una foto en el contenido congelado: su huella y su versión exacta en el almacén. */
export type FotoCongelada = {
  id: string;
  huella: string;
  clave: string;
  version: string;
  tomadaEn: string;
  posicion: { lat: number; lon: number };
};

export type PuntoCongelado = {
  id: string;
  ramal: string;
  km: number;
  descripcion: string;
  relevadoEl: string;
  /** Versión del registro del punto que se congeló. */
  version: number;
  fotos: FotoCongelada[];
};

export type PasivoCongelado = {
  id: string;
  ramal: string;
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string | null;
  extensionEstimadaM: number;
  relevadoEl: string;
  version: number;
  fotos: FotoCongelada[];
};

/** Contenido de una versión: la línea de base de una empresa en una línea, con puntos, pasivos y fotos. */
export type ContenidoDeLineaDeBase = {
  empresaId: string;
  linea: string;
  puntos: PuntoCongelado[];
  pasivos: PasivoCongelado[];
};

function esObjetoPlano(valor: object): valor is Record<string, unknown> {
  const prototipo = Object.getPrototypeOf(valor);
  return prototipo === Object.prototype || prototipo === null;
}

function escribir(valor: unknown, ruta: string): string {
  if (valor === null || typeof valor === "string" || typeof valor === "boolean") return JSON.stringify(valor);
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw new Error(`${ruta}: tiene que ser un número finito`);
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) return `[${valor.map((item, i) => escribir(item, `${ruta}[${i}]`)).join(",")}]`;
  if (typeof valor === "object" && esObjetoPlano(valor)) {
    const claves = Object.keys(valor).sort();
    return `{${claves.map((c) => `${JSON.stringify(c)}:${escribir(valor[c], `${ruta}.${c}`)}`).join(",")}}`;
  }
  const tipo = valor instanceof Date ? "una fecha (va como texto ISO 8601)" : typeof valor;
  throw new Error(`${ruta}: no se puede congelar como JSON, es ${tipo}`);
}

/** JSON con las claves ordenadas: el mismo contenido da siempre el mismo texto, y por lo tanto la misma huella. */
export const jsonCanonico = (valor: unknown): string => escribir(valor, "contenido");

/** SHA-256 (hexadecimal) del JSON canónico del contenido: la constancia de qué se congeló (REQ-AMB-003). */
export const huellaDeContenido = (contenido: ContenidoDeLineaDeBase): string =>
  createHash("sha256").update(jsonCanonico(contenido)).digest("hex");

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaValida = (texto: string) =>
  FECHA.test(texto) && new Date(`${texto}T00:00:00Z`).toISOString().slice(0, 10) === texto;

export type DatosDeActo = { resultado: string; fecha: string; referencia: string };

/**
 * Faltas del acto de la AC: resultado del catálogo, fecha válida que no sea anterior al congelamiento de la versión
 * (la AC no se expide sobre algo que todavía no existía) ni a su presentación, si la hay, ni futura, y la referencia
 * del acto (nota o resolución).
 */
export function erroresDeActo(
  acto: DatosDeActo,
  contexto: { congeladaEl: string; hoy: string; presentadaEl?: string | null },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!esResultadoDeActo(acto.resultado)) {
    errores.push({ campo: "resultado", mensaje: `Uno de: ${RESULTADOS_DE_ACTO.join(", ")}` });
  }
  if (!fechaValida(acto.fecha)) {
    errores.push({ campo: "fecha", mensaje: "Fecha del acto como AAAA-MM-DD" });
  } else if (acto.fecha < contexto.congeladaEl) {
    errores.push({ campo: "fecha", mensaje: "El acto no puede ser anterior al congelamiento de la versión" });
  } else if (contexto.presentadaEl && acto.fecha < contexto.presentadaEl) {
    // Contrato 19.4.1: la AC resuelve sobre lo que se le presentó, no antes.
    errores.push({ campo: "fecha", mensaje: "El acto no puede ser anterior a la presentación de la versión" });
  } else if (acto.fecha > contexto.hoy) {
    errores.push({ campo: "fecha", mensaje: "El acto no puede tener fecha futura" });
  }
  const referencia = acto.referencia.trim();
  if (referencia === "" || referencia.length > 200) {
    errores.push({ campo: "referencia", mensaje: "Número de nota o resolución de la AC, hasta 200 caracteres" });
  }
  return errores;
}

/** Contrato 19.4.1: la AC se expide una vez sobre cada versión; una observada se corrige con una versión nueva. */
export function exigirActoPosible(estado: EstadoDeVersion): void {
  if (estado === "aprobada" || estado === "observada") {
    throw new ErrorDeDominio({
      codigo: "version-ya-resuelta",
      titulo: "La AC ya se expidió sobre esta versión",
      estado: 409,
      detalle: `La versión está ${estado}: un cambio se congela como versión nueva y se presenta otra vez`,
    });
  }
}

/** Días antes de la TdP en que el reloj empieza a avisar si no se configura otra cosa. */
export const AVISO_POR_DEFECTO_DIAS = 30;

const DIA_MS = 86_400_000;

export type EstadoDelReloj = "en_curso" | "por_vencer" | "vencido" | "cumplido";

export type RelojDeLaTdp = {
  /** Contrato 19.4.1: la línea de base se presenta en la etapa de transición, que termina en la TdP. */
  vence: Date;
  avisoDesde: Date;
  estado: EstadoDelReloj;
  /** Solo si se cumplió: si la presentación fue antes de la TdP. */
  aTiempo: boolean | null;
};

/**
 * Reloj que vence en la TdP configurada (un instante fijo, no una cuenta de días hábiles) y avisa `avisoDiasAntes`
 * días antes si no hay versión presentada. Se cumple con la primera presentación.
 */
export function relojDeLaTdp(
  datos: { tomaDePosesion: Date; avisoDiasAntes?: number; presentadaEn: Date | null },
  ahora: Date,
): RelojDeLaTdp {
  const dias = datos.avisoDiasAntes ?? AVISO_POR_DEFECTO_DIAS;
  if (!(Number.isFinite(dias) && dias >= 0)) throw new Error(`Anticipación del aviso inválida: ${dias} días`);
  const vence = new Date(datos.tomaDePosesion.getTime());
  const avisoDesde = new Date(vence.getTime() - dias * DIA_MS);
  if (datos.presentadaEn) {
    return { vence, avisoDesde, estado: "cumplido", aTiempo: datos.presentadaEn.getTime() < vence.getTime() };
  }
  const t = ahora.getTime();
  const estado = t >= vence.getTime() ? "vencido" : t >= avisoDesde.getTime() ? "por_vencer" : "en_curso";
  return { vence, avisoDesde, estado, aTiempo: null };
}

/**
 * Qué aviso corresponde a un reloj de la TdP, si alguno: «por vencer» o «vencido» sin presentación, y también
 * «vencido» con una presentación posterior a la TdP. Anexo IV 5.5 (5.000 UP por infracción y 1.000 UP por día sin
 * subsanar): presentar tarde subsana, pero no oculta el incumplimiento, aunque el reloj corra después de la
 * presentación (T1-95).
 */
export function estadoDelAviso(reloj: RelojDeLaTdp): "por_vencer" | "vencido" | null {
  if (reloj.estado === "por_vencer" || reloj.estado === "vencido") return reloj.estado;
  if (reloj.estado === "cumplido" && reloj.aTiempo === false) return "vencido";
  return null;
}
