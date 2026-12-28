// Responsables de mantenimiento y de circulación de cada km (REQ-RED-006). Reglas puras, sin base ni reloj.
//
// PBCP San Martín anexo 1, p. 24, notas 1 a 6 (Pilar–Cabred a cargo de SOFSA; Wheelwright–Melincué de NCA en
// traspaso; Albardón–Jáchal bajo ADIFSA; tramos de otras líneas); PBCP Belgrano anexo 4 (acuerdos con SOFSE): en cada
// km de la red concesionada hay exactamente un responsable de mantenimiento y uno de circulación. Por defecto es el
// concesionario de la línea; las excepciones se asignan por segmento ramal + km desde + km hasta, con el instrumento
// que las respalda (el acto del cambio, REQ-RED-033) y su vigencia. Contrato 21.1 y 21.2: subcontratar un ramal exige
// la autorización previa del Concedente.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  buscarJurisdiccionSuperpuesta,
  type ExtensionDeJurisdiccion,
  huecosDeJurisdiccion,
  jurisdiccionEn,
} from "./jurisdiccion.ts";
import { normalizarKm } from "./km.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type ErrorDeCampo,
  esFechaCivil,
  type FechaCivil,
  rigeEn,
  validarCambio,
} from "./vigencia.ts";

/** Qué responsabilidad es: mantener la vía o gestionar la circulación. */
export const FUNCIONES_DE_RESPONSABLE = ["mantenimiento", "circulacion"] as const;
export type FuncionDeResponsable = (typeof FUNCIONES_DE_RESPONSABLE)[number];

/** Quién puede ser responsable de un km (REQ-RED-006). */
export const TIPOS_DE_RESPONSABLE = [
  "concesionario",
  "subcontratista",
  "operador-de-pasajeros",
  "otra-concesion",
  "adif",
  "otra-linea",
] as const;
export type TipoDeResponsable = (typeof TIPOS_DE_RESPONSABLE)[number];

/**
 * La empresa del concesionario de las tres líneas: la responsable por defecto de cada km sin otra asignación. Es el
 * mismo identificador de empresa que usa la autorización de la plataforma; las apps pueden indicar otro.
 */
export const EMPRESA_CONCESIONARIA = "concesionaria";

/** El instrumento del responsable por defecto: el propio contrato (21.1: el concesionario opera y mantiene). */
export const INSTRUMENTO_POR_DEFECTO = "Contrato de concesión, art. 21";

/** La autorización del Concedente con que se subcontrata un ramal (contrato 21.1.1). */
export type AutorizacionDelConcedente = { acto: string; fecha: FechaCivil };

/** Lo que pide asignar un responsable. El instrumento que lo respalda es el acto del cambio, con su fecha. */
export type DatosDeResponsable = {
  ramal: string;
  kmDesde: number | string;
  kmHasta: number | string;
  funcion: FuncionDeResponsable;
  /** Identificador de la empresa, el mismo que usa la autorización de la plataforma. */
  empresa: string;
  tipo: TipoDeResponsable;
  /** El instrumento (convenio, contrato, resolución) que respalda la asignación y su fecha. */
  acto: string;
  actoFecha: FechaCivil;
  /** Desde cuándo rige; si falta, desde la fecha del instrumento. */
  vigenteDesde?: FechaCivil;
  vigenteHasta?: FechaCivil | null;
  fundamento?: string | null;
  /** Obligatoria para un subcontratista (contrato 21.1.1). */
  autorizacion?: AutorizacionDelConcedente | null;
};

/** Una asignación validada, lista para guardar. */
export type AsignacionDeResponsable = {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  funcion: FuncionDeResponsable;
  empresa: string;
  tipo: TipoDeResponsable;
  autorizacion: AutorizacionDelConcedente | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  cambio: CambioConVigencia;
};

/** Lo que ocupa una asignación en la red y en el tiempo, para una función. */
export type ExtensionDeResponsable = ExtensionDeJurisdiccion & { funcion: FuncionDeResponsable };

/** Ya hay otro responsable con la misma función en esos km a la vez: hay exactamente uno por km. */
export const responsableSuperpuesto = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "responsable-superpuesto",
    titulo: "Ya hay otro responsable para esos km",
    estado: 409,
    detalle,
  });

/** La asignación sale de la red concesionada algún día en que rige. */
export const responsableFueraDeLaConcesion = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "responsable-fuera-de-la-concesion",
    titulo: "Esos km no están en la concesión",
    estado: 422,
    detalle,
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/**
 * Valida la asignación de un responsable. Junta en un `cambio-invalido` (422) los errores del instrumento y la vigencia
 * (REQ-RED-033), de los km, la función, el tipo y la empresa; y exige la autorización del Concedente, previa a la
 * vigencia, para un subcontratista (contrato 21.1.1).
 */
export function validarResponsable(
  entrada: DatosDeResponsable,
  opciones: { autor: string; hoy: FechaCivil },
): AsignacionDeResponsable {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  let cambio: CambioConVigencia | undefined;
  try {
    // REQ-RED-006: cada responsable con el instrumento que lo respalda.
    cambio = validarCambio(entrada, { ...opciones, exigirActo: true });
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push(...(error.errores ?? []));
  }
  if (typeof e.ramal !== "string" || !RE_CODIGO.test(e.ramal)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  const km = (valor: unknown, campo: string) => {
    try {
      return normalizarKm(valor as number | string, campo);
    } catch (error) {
      if (!(error instanceof ErrorDeDominio)) throw error;
      errores.push(...(error.errores ?? [{ campo, mensaje: error.message }]));
      return undefined;
    }
  };
  const kmDesde = km(e.kmDesde, "kmDesde");
  const kmHasta = km(e.kmHasta, "kmHasta");
  if (kmDesde !== undefined && kmHasta !== undefined && kmDesde === kmHasta) {
    errores.push({ campo: "kmHasta", mensaje: "El segmento tiene que tener largo: km desde y km hasta no coinciden" });
  }
  if (!(FUNCIONES_DE_RESPONSABLE as readonly unknown[]).includes(e.funcion)) {
    errores.push({ campo: "funcion", mensaje: "La función va como mantenimiento o circulacion" });
  }
  if (!(TIPOS_DE_RESPONSABLE as readonly unknown[]).includes(e.tipo)) {
    errores.push({
      campo: "tipo",
      mensaje: `El tipo de responsable va como uno de: ${TIPOS_DE_RESPONSABLE.join(", ")}`,
    });
  }
  if (typeof e.empresa !== "string" || !RE_CODIGO.test(e.empresa)) {
    errores.push({ campo: "empresa", mensaje: "La empresa va con su identificador (minúsculas, dígitos y guiones)" });
  }
  const hasta = e.vigenteHasta ?? null;
  if (hasta !== null && !esFechaCivil(hasta)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja va como AAAA-MM-DD" });
  } else if (hasta !== null && cambio && hasta <= cambio.vigenteDesde) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja tiene que ser posterior al inicio de la vigencia" });
  }

  let autorizacion: AutorizacionDelConcedente | null = null;
  if (e.tipo === "subcontratista") {
    // Contrato 21.1.1: subcontratar la administración, el mantenimiento o la gestión del tráfico de un ramal requiere
    // la autorización previa del Concedente.
    const a = (typeof e.autorizacion === "object" && e.autorizacion !== null ? e.autorizacion : {}) as Record<
      string,
      unknown
    >;
    const acto = texto(a.acto);
    if (acto === "" || !esFechaCivil(a.fecha)) {
      errores.push({
        campo: "autorizacion",
        mensaje: "Un subcontratista exige la autorización del Concedente registrada: su acto y su fecha (AAAA-MM-DD)",
      });
    } else if (cambio && a.fecha > cambio.vigenteDesde) {
      errores.push({
        campo: "autorizacion.fecha",
        mensaje: `La autorización del Concedente es del ${a.fecha}: tiene que ser previa a la vigencia (${cambio.vigenteDesde})`,
      });
    } else {
      autorizacion = { acto, fecha: a.fecha as FechaCivil };
    }
  }
  if (errores.length > 0 || !cambio) throw cambioInvalido(errores);
  return {
    ramal: e.ramal as string,
    kmDesde: kmDesde as number,
    kmHasta: kmHasta as number,
    funcion: e.funcion as FuncionDeResponsable,
    empresa: e.empresa as string,
    tipo: e.tipo as TipoDeResponsable,
    autorizacion,
    vigenteDesde: cambio.vigenteDesde,
    vigenteHasta: hasta as FechaCivil | null,
    cambio,
  };
}

/** La primera asignación de `existentes` con la misma función que comparte km y vigencia con `nueva`. */
export function buscarResponsableSuperpuesto<R extends ExtensionDeResponsable>(
  existentes: readonly R[],
  nueva: ExtensionDeResponsable,
): R | undefined {
  return buscarJurisdiccionSuperpuesta(
    existentes.filter((r) => r.funcion === nueva.funcion),
    nueva,
  );
}

/**
 * Los km de la asignación que no caen en un tramo concesionado que rige desde su inicio (REQ-RED-006: el responsable
 * es de un km de la red concesionada). Vacío si la asignación está toda dentro de la concesión.
 */
export function kmFueraDeLaConcesion(
  asignacion: ExtensionDeJurisdiccion,
  tramos: readonly ExtensionDeTramo[],
): { kmDesde: number; kmHasta: number }[] {
  return huecosDeJurisdiccion([{ ...asignacion, tramoId: "asignacion" }], tramos, asignacion.vigenteDesde).map(
    ({ kmDesde, kmHasta }) => ({ kmDesde, kmHasta }),
  );
}

/**
 * El primer día en que rige la asignación y una parte de sus km no cae en ningún tramo, con esos km; `null` si caen todos
 * los días (T1-508; contrato 7.2.10.2 y 21.1: el responsable de un tramo decide qué ve un subcontratista). `tramos` son
 * todas las versiones del ramal: un hueco solo puede empezar el día en que empieza la asignación o en que termina una.
 */
export function primerDiaFueraDeLaConcesion(
  asignacion: ExtensionDeJurisdiccion,
  tramos: readonly ExtensionDeTramo[],
): { desde: FechaCivil; fuera: { kmDesde: number; kmHasta: number }[] } | null {
  const bajas = tramos.flatMap((t) => t.vigenteHasta ?? []).filter((dia) => rigeEn(asignacion, dia));
  for (const desde of [asignacion.vigenteDesde, ...bajas].sort()) {
    const fuera = kmFueraDeLaConcesion({ ...asignacion, vigenteDesde: desde }, tramos);
    if (fuera.length > 0) return { desde, fuera };
  }
  return null;
}

/**
 * La asignación de esa función que rige en `fecha` para el km del ramal, si hay. Como la jurisdicción, cada segmento
 * abarca sus km con el menor incluido y el mayor excluido, salvo que no tenga otro a continuación.
 */
export function responsableEn<R extends ExtensionDeResponsable>(
  asignaciones: readonly R[],
  funcion: FuncionDeResponsable,
  ubicacion: { ramal: string; km: number; fecha: FechaCivil },
): R | undefined {
  return jurisdiccionEn(
    asignaciones.filter((r) => r.funcion === funcion),
    ubicacion,
  );
}

/**
 * Los ramales que `empresa` mantiene u opera en `fecha` (ADR 0009 §4; granularidad: ramal). Una empresa tiene un
 * ramal si alguna asignación vigente del ramal es suya; la concesionaria, además, cada ramal con km concesionados sin
 * otra asignación para alguna función (por defecto es ella).
 */
export function ramalesDeLaEmpresa(
  tramos: readonly (ExtensionDeTramo & { tramoId: string; linea: string })[],
  asignaciones: readonly (ExtensionDeResponsable & { linea: string; empresa: string })[],
  consulta: { empresa: string; fecha: FechaCivil; empresaConcesionaria: string },
): { linea: string; ramal: string }[] {
  const { empresa, fecha } = consulta;
  const vigentes = asignaciones.filter((a) => rigeEn(a, fecha));
  const ramales = new Map<string, string>();
  for (const a of vigentes) if (a.empresa === empresa) ramales.set(a.ramal, a.linea);
  if (empresa === consulta.empresaConcesionaria) {
    for (const funcion of FUNCIONES_DE_RESPONSABLE) {
      const deLaFuncion = vigentes.filter((a) => a.funcion === funcion);
      for (const hueco of huecosDeJurisdiccion(tramos, deLaFuncion, fecha)) {
        const tramo = tramos.find((t) => t.tramoId === hueco.tramoId);
        if (tramo) ramales.set(tramo.ramal, tramo.linea);
      }
    }
  }
  return [...ramales]
    .map(([ramal, linea]) => ({ linea, ramal }))
    .sort((a, b) => a.linea.localeCompare(b.linea) || a.ramal.localeCompare(b.ramal));
}
