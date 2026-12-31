// Reglas del Acta de Toma de Posesión que registra una persona y confirma otra (T1-421; REQ-RED-022; contrato 5.4.1,
// 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; plan/decisiones.md, 2026-12-24). Reglas puras, sin base ni almacén.
//
// Congelar la red de una línea no tiene vuelta atrás: fija la línea de base de los dos primeros años y cierra la carga
// inicial. Por eso quien registra no confirma, y si algo cambió desde el registro no se confirma: se descarta con motivo
// y se registra de nuevo.
import { ErrorDeDominio } from "@crm/nucleo";
import { validarActaDeTdP } from "./inventarioDeInicio.ts";
import type { ErrorDeCampo, FechaCivil } from "./vigencia.ts";

/** Un acta nace `pendiente` y se responde una sola vez: se confirma o se descarta. */
export const ESTADOS_DEL_ACTA = ["pendiente", "confirmada", "descartada"] as const;
export type EstadoDelActa = (typeof ESTADOS_DEL_ACTA)[number];

/** Largo máximo del motivo con que se descarta un acta. */
export const MOTIVO_MAXIMO = 1000;

export type DatosDelActa = { linea: string; fechaDelActa: FechaCivil; referenciaDelActa: string };
export type EntradaDelActa = { linea: string; fechaDelActa?: string | null; referenciaDelActa?: string | null };

const CAMPOS: Record<string, string> = { fechaDeTdP: "fechaDelActa", acta: "referenciaDelActa" };

/** La fecha (no posterior a hoy) y la referencia del acta, y todas las faltas para juntarlas con las del PDF. */
export function validarActa(
  entrada: EntradaDelActa,
  hoy: FechaCivil,
): { datos?: DatosDelActa; errores: ErrorDeCampo[] } {
  const { linea, fechaDelActa: fechaDeTdP, referenciaDelActa: acta } = entrada;
  try {
    const datos = validarActaDeTdP({ linea, fechaDeTdP, acta }, hoy);
    return { datos: { linea, fechaDelActa: datos.fechaDeTdP, referenciaDelActa: datos.acta }, errores: [] };
  } catch (error) {
    if (!(error instanceof ErrorDeDominio) || !error.errores) throw error;
    return { errores: error.errores.map((e) => ({ ...e, campo: CAMPOS[e.campo] ?? e.campo })) };
  }
}

const error = (estado: number, codigo: string, titulo: string, detalle: string, errores?: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo, titulo, estado, detalle, ...(errores ? { errores } : {}) });

export const actaIncompleta = (errores: ErrorDeCampo[]) =>
  error(
    422,
    "acta-de-tdp-incompleta",
    "Falta un dato del Acta de Toma de Posesión",
    "El acta lleva su fecha, su referencia y el PDF firmado (PBCG 2.1.1.1; contrato 5.4.1)",
    errores,
  );

export const actaPendiente = (linea: string) =>
  error(
    409,
    "acta-de-tdp-pendiente",
    "La línea ya tiene un acta pendiente",
    `${linea} ya tiene un Acta de Toma de Posesión sin confirmar: hay que confirmarla o descartarla antes de otra`,
  );

/** Con un acta pendiente la extensión de la red no se toca: se confirmaría otra que la que se registró (T1-497). */
export const actaPendienteQueFrena = (linea: string) =>
  error(
    409,
    "acta-de-tdp-pendiente",
    "La línea tiene un acta pendiente",
    `${linea} tiene un Acta de Toma de Posesión sin confirmar: para sacar un tramo u otro elemento o corregir una fila o el km de una estación hay que descartarla antes`,
  );

export const actaYaRespondida = (estado: EstadoDelActa) =>
  error(409, "acta-de-tdp-respondida", "El acta ya se respondió", `El acta ya está ${estado}: no se cambia`);

export const redCambiada = (linea: string) =>
  error(
    409,
    "red-cambiada",
    "La red de la línea cambió desde que se registró el acta",
    `No se congeló nada: la red de ${linea} no es la que se registró. Hay que descartar el acta y registrarla de nuevo`,
  );

/**
 * Un acta que se registró antes de que el inventario congelara también los nombres, las estaciones, los límites, los
 * responsables y las causas (T1-611). Quien la registró no vio que eso se congela, y la huella es de otro contenido.
 */
export const actaDeUnFormatoAnterior = (linea: string) =>
  error(
    409,
    "acta-de-un-formato-anterior",
    "El acta se registró con un formato anterior del inventario",
    `No se congeló nada: el acta de ${linea} se registró antes de que el inventario congelara también los nombres, las ` +
      "estaciones, los límites, los responsables y las causas. La red no cambió por eso: hay que descartar el acta y " +
      "registrarla de nuevo",
  );

export const pdfAlterado = () =>
  error(
    409,
    "pdf-del-acta-alterado",
    "El PDF del acta no es el registrado",
    "No se congeló nada: el PDF falta en el almacén o no tiene la huella registrada",
  );

export const almacenSinRespuesta = (causa: unknown) => {
  const e = error(502, "almacen-sin-respuesta", "El almacén no respondió", "No se congeló nada: volvé a intentarlo");
  e.cause = causa;
  return e;
};

export const sinControlDeBienes = () =>
  error(
    503,
    "acta-de-bienes-sin-conexion",
    "No se puede comparar con el inventario inicial de bienes",
    "No se congeló nada: la API no tiene conectada la lectura del acta de bienes, y sin compararla no se confirma",
  );

/** El motivo escrito de quien descarta; sin él, 422. */
export function motivoDelDescarte(motivo: unknown): string {
  const texto = typeof motivo === "string" ? motivo.trim() : "";
  if (texto !== "" && texto.length <= MOTIVO_MAXIMO) return texto;
  const mensaje = `Por qué se descarta, hasta ${MOTIVO_MAXIMO} caracteres`;
  throw error(422, "motivo-obligatorio", "Falta el motivo", mensaje, [{ campo: "motivo", mensaje }]);
}

/**
 * La persona sin variantes de escritura: el mismo id con otras mayúsculas u otros espacios, también los que quedan entre
 * el prefijo y el id (`usuario: Ana`), no es otra persona.
 */
const normalizada = (actor: string) => actor.replace(/\s/g, "").toLowerCase();

export const esLaMismaPersona = (a: string, b: string) => normalizada(a) === normalizada(b);

/** Separación de funciones: confirma otra persona que la que registró. La base también lo exige (migración 0020). */
export function exigirOtraPersona(registradaPor: string, actor: string): void {
  if (!esLaMismaPersona(registradaPor, actor)) return;
  throw error(
    403,
    "separacion-de-funciones",
    "Quien registró el acta no la confirma",
    "El Acta de Toma de Posesión la confirma otro usuario del concesionario con alcance sobre la línea entera",
  );
}

type ActaDeBienes = { fechaDelActa: FechaCivil; referenciaDelActa: string } | null;

/** Si el acta es la misma con la que se congeló el inventario inicial de bienes de la línea (contrato 5.4.2). */
export function contraBienes(acta: DatosDelActa, deBienes: ActaDeBienes): "coincide" | "no-coincide" | "sin-congelar" {
  if (!deBienes) return "sin-congelar";
  const coincide =
    acta.fechaDelActa === deBienes.fechaDelActa && acta.referenciaDelActa === deBienes.referenciaDelActa.trim();
  return coincide ? "coincide" : "no-coincide";
}

/** Cada línea tiene una sola Acta de TdP: con otra fecha u otra referencia que la de bienes, 409. */
export function exigirLaDeBienes(acta: DatosDelActa, deBienes: ActaDeBienes): void {
  if (!deBienes || contraBienes(acta, deBienes) !== "no-coincide") return;
  throw error(
    409,
    "acta-distinta-de-la-de-bienes",
    "El acta no es la del inventario inicial de bienes",
    `El inventario inicial de bienes de ${acta.linea} se congeló con el acta «${deBienes.referenciaDelActa}» del ` +
      `${deBienes.fechaDelActa}: la red se congela con la misma (contrato 5.4.2)`,
  );
}
