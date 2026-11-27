// Situación de cada tramo (REQ-RED-005). Reglas puras, sin base ni reloj: «hoy» llega explícito.
//
// PBCP Belgrano anexo 1, p. 24 (operativo, ramal o tramo clausurado, clausurado por intrusiones); PBCP San Martín
// anexo 1, p. 22 y 26 (en proceso de traspaso); técnico anexo III, p. 521, 525 y 531 (sin circulación, sin operación,
// a la demanda) y 2.3 («Vía Clausurada Transitoriamente»): cada tramo tiene una situación vigente con la fecha desde la
// que rige, su causa y el acto que la respalda. Contrato 7.4 y técnico 5.3.1 inc. 3: los tramos no operativos a la
// TdP no tienen obligación de reabrirse y rehabilitarlos es una Obra Adicional, así que un tramo no operativo solo
// vuelve a operar con la habilitación de la obra que lo rehabilita registrada. Un cambio de situación sigue el patrón
// de vigencia de la red (REQ-RED-033, `validarCambio`): no pisa la anterior, le pone la baja.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  type CambioConVigencia,
  cambioInvalido,
  type ErrorDeCampo,
  esFechaCivil,
  type FechaCivil,
  validarCambio,
} from "./vigencia.ts";

/** Las situaciones posibles de un tramo (REQ-RED-005). */
export const SITUACIONES_DE_TRAMO = [
  "en-operacion",
  "a-la-demanda",
  "sin-operacion",
  "sin-circulacion",
  "clausurado-transitorio",
  "clausurado-definitivo",
  "en-traspaso",
] as const;

export type SituacionDeTramo = (typeof SITUACIONES_DE_TRAMO)[number];

/**
 * Situaciones en que el tramo no opera (técnico anexo III, p. 521, 525 y 531; 2.3). «En traspaso» no está: el tramo
 * opera mientras se completa el traspaso (PBCP San Martín anexo 1, p. 22 y 26) y no necesita obra para seguir.
 */
export const SITUACIONES_NO_OPERATIVAS: readonly SituacionDeTramo[] = [
  "sin-operacion",
  "sin-circulacion",
  "clausurado-transitorio",
  "clausurado-definitivo",
];

/** Situaciones con servicio: un tramo no operativo solo pasa a una de estas con la obra habilitada. */
export const SITUACIONES_OPERATIVAS: readonly SituacionDeTramo[] = ["en-operacion", "a-la-demanda"];

export const esSituacionDeTramo = (valor: unknown): valor is SituacionDeTramo =>
  typeof valor === "string" && (SITUACIONES_DE_TRAMO as readonly string[]).includes(valor);

/** La habilitación de la obra que rehabilita un tramo no operativo (contrato 7.4: es una Obra Adicional). */
export type HabilitacionDeObra = {
  /** La obra que lo rehabilita (su número o expediente). */
  obra: string;
  /** El acta o acto de habilitación. */
  acto: string;
  fecha: FechaCivil;
};

/** Lo que pide un cambio de situación: la nueva, su causa y el acto (con su fecha) que la respalda. */
export type DatosDeCambioDeSituacion = {
  situacion: SituacionDeTramo;
  causa: string;
  acto: string;
  actoFecha: FechaCivil;
  /** Desde cuándo rige; si falta, desde la fecha del acto. */
  vigenteDesde?: FechaCivil;
  /** Obligatorio si rige desde antes de hoy (retroactivo). */
  fundamento?: string | null;
  /** Obligatoria para pasar de una situación no operativa a una operativa o a «en traspaso». */
  habilitacion?: HabilitacionDeObra | null;
};

/** La situación que rige: con esto se decide si el cambio necesita la habilitación de una obra. */
export type SituacionAnterior = { situacion: SituacionDeTramo; causa: string; vigenteDesde: FechaCivil };

export type CambioDeSituacion = {
  situacion: SituacionDeTramo;
  causa: string;
  habilitacion: HabilitacionDeObra | null;
  cambio: CambioConVigencia;
};

/** El tramo no rige en la fecha del cambio de situación. */
export const tramoSinVigencia = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "tramo-sin-vigencia",
    titulo: "El tramo no rige en esa fecha",
    estado: 422,
    detalle,
  });

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/**
 * El tramo deja de operar y vuelve a operar solo con la obra habilitada (contrato 7.4). Entrar en traspaso desde una
 * situación no operativa también la pide: el tramo opera durante el traspaso (PBCP San Martín anexo 1, p. 22 y 26) y
 * salir de él a una operativa no la pide, así que sin esto llegaría a operar en dos cambios sin ninguna obra.
 */
export const necesitaHabilitacion = (anterior: SituacionAnterior | null, nueva: SituacionDeTramo) =>
  anterior !== null &&
  SITUACIONES_NO_OPERATIVAS.includes(anterior.situacion) &&
  (SITUACIONES_OPERATIVAS.includes(nueva) || nueva === "en-traspaso");

/**
 * Valida un cambio de situación de un tramo frente a la que rige (`null` si es la primera). Junta en un
 * `cambio-invalido` (422) los errores: la situación es una de las conocidas; la causa, el acto y su fecha son
 * obligatorios (y el fundamento si es retroactivo); la nueva rige después del inicio de la anterior y no es la misma;
 * y pasar de no operativo a operativo (o a «en traspaso») exige la habilitación de la obra, de esa fecha o anterior.
 */
export function validarCambioDeSituacion(
  anterior: SituacionAnterior | null,
  entrada: DatosDeCambioDeSituacion,
  opciones: { autor: string; hoy: FechaCivil },
): CambioDeSituacion {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  let cambio: CambioConVigencia | undefined;
  try {
    // REQ-RED-005: la situación vigente tiene fecha desde, causa y acto.
    cambio = validarCambio(entrada, { ...opciones, exigirActo: true });
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push(...(error.errores ?? []));
  }
  const situacion = e.situacion;
  if (!esSituacionDeTramo(situacion)) {
    errores.push({ campo: "situacion", mensaje: `La situación va como una de: ${SITUACIONES_DE_TRAMO.join(", ")}` });
  }
  const causa = texto(e.causa);
  if (causa === "") errores.push({ campo: "causa", mensaje: "Indicá la causa de la situación" });

  if (cambio && anterior) {
    if (cambio.vigenteDesde <= anterior.vigenteDesde) {
      errores.push({
        campo: "vigenteDesde",
        mensaje: `La situación nueva tiene que regir después del ${anterior.vigenteDesde}, cuando empezó la vigente`,
      });
    }
    if (situacion === anterior.situacion && causa === anterior.causa) {
      errores.push({ campo: "situacion", mensaje: "El tramo ya está en esa situación por esa causa" });
    }
  }

  let habilitacion: HabilitacionDeObra | null = null;
  if (esSituacionDeTramo(situacion) && necesitaHabilitacion(anterior, situacion)) {
    // Contrato 7.4 y técnico 5.3.1 inc. 3: rehabilitar un tramo no operativo es una Obra Adicional; vuelve a operar
    // solo con la habilitación de esa obra registrada.
    const h = (typeof e.habilitacion === "object" && e.habilitacion !== null ? e.habilitacion : {}) as Record<
      string,
      unknown
    >;
    const obra = texto(h.obra);
    const acto = texto(h.acto);
    const fecha = h.fecha;
    if (obra === "" || acto === "" || !esFechaCivil(fecha)) {
      errores.push({
        campo: "habilitacion",
        mensaje:
          `El tramo está ${anterior?.situacion}: para pasar a ${situacion} indicá la obra que lo rehabilita, ` +
          "el acto de su habilitación y su fecha (AAAA-MM-DD)",
      });
    } else if (cambio && fecha > cambio.vigenteDesde) {
      errores.push({
        campo: "habilitacion.fecha",
        mensaje: `La obra se habilitó el ${fecha}: el tramo no puede operar desde antes (${cambio.vigenteDesde})`,
      });
    } else {
      habilitacion = { obra, acto, fecha };
    }
  }
  if (errores.length > 0 || !cambio) throw cambioInvalido(errores);
  return { situacion: situacion as SituacionDeTramo, causa, habilitacion, cambio };
}
