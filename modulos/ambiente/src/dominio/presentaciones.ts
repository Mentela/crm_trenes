// Presentación a la AC de la línea de base y del SGAS, con fecha y constancia (REQ-AMB-003 y REQ-AMB-004; contrato
// 19.1.1, 19.1.2, 19.4.1 a 19.4.3 y 19.6.1; anexo IV 5.5). Las dos se presentan en la etapa de transición: la
// presentación registra cuándo se entregó, por qué medio y con qué constancia (número de nota o expediente de la
// entrega), y fija la huella de lo presentado (la del paquete congelado de la línea de base o la del documento del SGAS).
// Con ella se cumple el reloj de la TdP.
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./captura.ts";
import { fechaValida } from "./documentos.ts";
import type { EstadoDeVersion } from "./versiones.ts";

/** Cómo se entregó a la AC: por mesa de entradas (en papel), en un expediente electrónico o por correo electrónico. */
export const MEDIOS_DE_PRESENTACION = ["mesa_de_entradas", "expediente_electronico", "correo_electronico"] as const;
export type MedioDePresentacion = (typeof MEDIOS_DE_PRESENTACION)[number];

export const LARGO_MAXIMO_DE_LA_REFERENCIA = 200;

export type DatosDePresentacion = {
  /** ISO 8601 con zona horaria: cuándo se entregó a la AC. */
  presentadaEn: string;
  medio: string;
  /** La constancia de la entrega: número de nota, de expediente o del registro de mesa de entradas. */
  referencia: string;
};

const ISO_CON_ZONA =
  /^(?<fecha>\d{4}-\d{2}-\d{2})T(?<hora>\d{2}):(?<minuto>\d{2})(:(?<segundo>\d{2})(\.\d+)?)?(Z|(?<zonaSigno>[+-])(?<zonaHora>\d{2}):(?<zonaMinuto>\d{2}))$/;

/**
 * El instante de una fecha y hora ISO 8601 con zona que existe en el calendario, o null. `new Date` corre al día
 * siguiente el 31 de noviembre o las 24:00 en vez de rechazarlos: se valida cada parte (T1-95).
 */
function instanteValido(texto: string): Date | null {
  const partes = ISO_CON_ZONA.exec(texto)?.groups;
  if (!partes?.fecha || !fechaValida(partes.fecha)) return null;
  const menorQue = (valor: string | undefined, tope: number) => valor === undefined || Number(valor) < tope;
  if (!(menorQue(partes.hora, 24) && menorQue(partes.minuto, 60) && menorQue(partes.segundo, 60))) return null;
  // Las zonas horarias van de -12:00 a +14:00, con su signo (T1-122).
  if (!menorQue(partes.zonaMinuto, 60)) return null;
  const desfase =
    (partes.zonaSigno === "-" ? -1 : 1) * (Number(partes.zonaHora ?? 0) * 60 + Number(partes.zonaMinuto ?? 0));
  if (desfase < -12 * 60 || desfase > 14 * 60) return null;
  const instante = new Date(texto);
  return Number.isNaN(instante.getTime()) ? null : instante;
}

/**
 * Faltas de la presentación: fecha y hora con zona, que no sea futura ni anterior a `desde` (el congelamiento de la
 * versión de la línea de base: no se presenta lo que todavía no existía), el medio del catálogo y la constancia.
 */
export function erroresDePresentacion(
  datos: DatosDePresentacion,
  contexto: { ahora: Date; desde: string | null },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const presentada = instanteValido(datos.presentadaEn);
  if (!presentada) {
    errores.push({
      campo: "presentadaEn",
      mensaje: "Fecha y hora ISO 8601 con zona horaria que exista en el calendario",
    });
  } else if (presentada.getTime() > contexto.ahora.getTime()) {
    errores.push({ campo: "presentadaEn", mensaje: "La presentación no puede ser futura" });
  } else if (contexto.desde !== null && presentada.getTime() < new Date(contexto.desde).getTime()) {
    errores.push({ campo: "presentadaEn", mensaje: "No puede ser anterior al congelamiento de la versión" });
  }
  if (!(MEDIOS_DE_PRESENTACION as readonly string[]).includes(datos.medio)) {
    errores.push({ campo: "medio", mensaje: `Uno de: ${MEDIOS_DE_PRESENTACION.join(", ")}` });
  }
  const referencia = datos.referencia.trim();
  if (referencia === "" || referencia.length > LARGO_MAXIMO_DE_LA_REFERENCIA) {
    errores.push({
      campo: "referencia",
      mensaje: `Número de nota o expediente de la entrega, hasta ${LARGO_MAXIMO_DE_LA_REFERENCIA} caracteres`,
    });
  }
  return errores;
}

const conflicto = (codigo: string, titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo, estado: 409, detalle });

/**
 * Contrato 19.4.1 y 19.1.2: se presenta una vez cada versión, la última (una reemplazada por otra posterior ya no es
 * lo que rige), y de la línea de base solo una congelada: sobre una aprobada u observada la AC ya se expidió.
 */
export function exigirPresentable(datos: {
  presentada: boolean;
  /** Solo la línea de base tiene estado. */
  estado?: EstadoDeVersion;
  reemplazada: boolean;
}): void {
  // Una resuelta también está presentada (la AC solo resuelve lo presentado): se dice lo más preciso.
  if (datos.estado === "aprobada" || datos.estado === "observada") {
    throw conflicto(
      "version-ya-resuelta",
      "La AC ya se expidió sobre esta versión",
      `La versión está ${datos.estado}: un cambio se congela como versión nueva y se presenta esa`,
    );
  }
  if (datos.presentada) {
    throw conflicto("version-ya-presentada", "La versión ya se presentó a la AC", "Cada versión se presenta una vez");
  }
  if (datos.reemplazada) {
    throw conflicto(
      "version-reemplazada",
      "Hay una versión posterior",
      "Se presenta la última versión: la posterior reemplaza a esta",
    );
  }
}

/**
 * Contrato 19.4.1 (decisión de dominio del 2026-11-28, T1-95): la AC no resuelve una versión que no se le presentó por
 * el CRM. El acto de la AC exige la presentación registrada de esa misma versión; la base también lo exige.
 */
export function exigirPresentadaParaResolver(datos: { presentada: boolean }): void {
  if (!datos.presentada) {
    throw conflicto(
      "version-sin-presentar",
      "La versión no se presentó a la AC",
      "La AC resuelve sobre lo que se le presentó: primero se registra la presentación con su constancia",
    );
  }
}

/** Anexo IV 5.5: la presentación cumple el reloj a tiempo si se entregó antes de la TdP, que cierra la transición. */
export const presentadaATiempo = (presentadaEn: Date, tomaDePosesion: Date): boolean =>
  presentadaEn.getTime() < tomaDePosesion.getTime();
