// Reglas del aviso enviado y de su difusión (REQ-SUC-003 y REQ-SUC-025).
//
// SO-PE-001 V.1.3 y V.2: cada aviso que deriva el suceso queda con destinatario, canal, hora y constancia, que es la
// huella SHA-256 del texto enviado (el texto no se guarda). SO-001 IV.3.1.3 y IV.3.1.4 y reglamento operativo art. 407:
// la información del suceso es confidencial; una comunicación externa que no va a una autoridad (operadores,
// aseguradoras) solo sale validada por Seguridad Operacional, y los datos de terceros y de empleados lesionados solo se
// dan a representantes autorizados o funcionarios públicos.
import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";
import { type Ambito, DESTINOS, type Destino, type TipoDeAviso } from "./derivacion.ts";

export const CANALES = {
  telefono: "Teléfono",
  radio: "Radio",
  correo_electronico: "Correo electrónico",
  mensajeria: "Mensajería",
  presencial: "En persona",
  nota: "Nota",
} as const;

export type Canal = keyof typeof CANALES;

/**
 * Los avisos que se registran acá. El hecho relevante al Concedente y a la CNRT es una comunicación con efecto legal
 * (texto, envío y constancia de recepción): la registra T1-73, no este aviso.
 */
export const TIPOS_DE_AVISO_REGISTRABLES: readonly TipoDeAviso[] = [
  "derivacion",
  "interrupcion",
  "seguro",
  "arrollamiento",
  "informe_pasajeros",
];

/** Ámbitos de los funcionarios públicos: autoridades de la concesión y emergencias de la jurisdicción. */
const AMBITOS_DE_AUTORIDAD: readonly Ambito[] = ["autoridad", "emergencias"];

export const esDestino = (valor: string): valor is Destino => Object.hasOwn(DESTINOS, valor);

/** SO-001 IV.3.1.3: fuera de la empresa y no a una autoridad (operadores y aseguradoras) exige validar la difusión. */
export function exigeValidacionDeDifusion(destino: Destino): boolean {
  const ambito = DESTINOS[destino].ambito;
  return ambito !== "interno" && !AMBITOS_DE_AUTORIDAD.includes(ambito);
}

/** Constancia del aviso: SHA-256 del texto enviado, tal cual (UTF-8). */
export const huellaDelTexto = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

const sinAcentos = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es")
    .replace(/\s+/g, " ");

/**
 * Si el texto contiene alguno de los datos personales reservados del suceso (nombre, documento o legajo de conductores,
 * testigos, víctimas o personal; Ley 25.326), sin distinguir mayúsculas, acentos ni espacios repetidos. Los datos de
 * menos de 3 caracteres no se buscan: darían falsos positivos.
 */
export function contieneDatosReservados(texto: string, reservados: readonly (string | null)[]): boolean {
  const normal = sinAcentos(texto);
  return reservados
    .map((d) => (d ? sinAcentos(d.trim()) : ""))
    .filter((d) => d.length >= 3)
    .some((d) => normal.includes(d));
}

export type AvisoAValidar = {
  destinatario: string;
  canal: string;
  enviadoEn: Date;
  texto: string;
};

/** Destinatario, canal y texto presentes; la hora del envío, entre el suceso y ahora. 422 con todos los errores. */
export function validarAviso(a: AvisoAValidar, contexto: { horaSuceso: Date; ahora: Date }): void {
  const errores: { campo: string; mensaje: string }[] = [];
  if (!a.destinatario?.trim()) errores.push({ campo: "destinatario", mensaje: "Falta a quién se avisó" });
  if (!Object.hasOwn(CANALES, a.canal)) errores.push({ campo: "canal", mensaje: "Canal desconocido" });
  if (!a.texto?.trim()) errores.push({ campo: "texto", mensaje: "Falta el texto del aviso: es su constancia" });
  const t = a.enviadoEn.getTime();
  if (Number.isNaN(t)) {
    errores.push({ campo: "enviadoEn", mensaje: "La hora del envío no es válida" });
  } else if (t < contexto.horaSuceso.getTime()) {
    errores.push({ campo: "enviadoEn", mensaje: "El aviso no puede ser anterior al suceso" });
  } else if (t > contexto.ahora.getTime()) {
    errores.push({ campo: "enviadoEn", mensaje: "El aviso no puede ser a futuro" });
  }
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "aviso-invalido", titulo: "El aviso no es válido", errores });
  }
}
