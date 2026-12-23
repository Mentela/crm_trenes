// Validación de un envío retroactivo «a validar» (T1-358; REQ-SUC-006; contrato 24.3.1; anexo IV 5.5): qué se puede
// validar, quién no puede y a qué hora cumple el reloj con lo decidido. Reglas puras; el caso de uso es `validarEnvio`
// de `aplicacion/comunicaciones.ts`. Decisiones por delegación del 2026-12-18 en `plan/decisiones.md`.
import { ocupaCargo, rolesDelConcesionarioValidos, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";
import { COMUNICACIONES, esEnvioRetroactivo, type MotivoDelCumplimiento } from "./comunicaciones.ts";
import { CARGO_DEL_FIRMANTE, CARGOS_DEL_OPERADOR, FIRMANTES, type Firmante } from "./expediente.ts";
import { LARGO_MINIMO_DEL_FUNDAMENTO } from "./hechoRelevante.ts";

export type DecisionSobreElEnvio = "aprobada" | "rechazada";

export const DECISIONES_SOBRE_EL_ENVIO: readonly DecisionSobreElEnvio[] = ["aprobada", "rechazada"];

/** La decisión se funda por escrito: da por cumplido, o no, un plazo con multa (contrato 24.3.1; anexo IV 5.5). */
export function validarFundamentoDeLaDecision(fundamento: string): string {
  const limpio = fundamento?.trim() ?? "";
  if (limpio.length < LARGO_MINIMO_DEL_FUNDAMENTO) {
    throw new ErrorDeDominio({
      codigo: "validacion-sin-fundamento",
      titulo: "Validar el envío exige un fundamento",
      errores: [
        {
          campo: "fundamento",
          mensaje: `Explicá qué prueba, o no, la hora declarada del envío (al menos ${LARGO_MINIMO_DEL_FUNDAMENTO} caracteres)`,
        },
      ],
    });
  }
  return limpio;
}

/**
 * Separación de funciones (contrato 24.3.1; anexo IV 5.5): no valida el envío quien lo registró, ni quien cargó o asoció
 * alguna de sus evidencias. 403.
 */
export function exigirOtroValidador(
  actor: string,
  envio: { registradoPor: string; evidencias: readonly { cargadaPor: string; asociadaPor: string }[] },
): void {
  const intervino =
    envio.registradoPor === actor || envio.evidencias.some((e) => e.cargadaPor === actor || e.asociadaPor === actor);
  if (intervino) {
    throw prohibido(
      "El envío lo valida otra persona: ni quien lo registró ni quien cargó o asoció su evidencia (contrato 24.3.1)",
    );
  }
}

/** Los cargos del concesionario (ADR 0013): los que firman el expediente, menos el responsable del operador. */
const CARGOS_DEL_CONCESIONARIO = (Object.keys(FIRMANTES) as Firmante[])
  .filter((firmante) => !CARGOS_DEL_OPERADOR.includes(firmante))
  .map((firmante) => CARGO_DEL_FIRMANTE[firmante]);

/**
 * Quién ve el fundamento de la decisión (contrato 24.3.1; decisión de la sesión de revisión del 2026-12-22): quien
 * validó; un usuario del concesionario del suceso, sin otro rol que lo vede, que ocupa alguno de sus cargos en esa línea
 * y ese ramal; y la autoridad de control (rol `cnrt`), porque la obligación es informarle y el rechazo funda la
 * penalidad (anexo IV 5.5). Los demás (subcontratistas, operadores y quien no tiene cargo) ven la decisión y la fecha.
 * No autoriza a leer el suceso: eso va antes, con `exigir` o el filtro de alcance (contrato 7.2.10.2).
 */
export function veElFundamento(
  actor: string,
  usuario: Usuario,
  validacion: { decididaPor: string },
  suceso: { empresa: string; linea: string; ramal: string },
): boolean {
  if (validacion.decididaPor === actor) return true;
  if (tieneRol(usuario, "cnrt")) return usuario.roles.every((rol) => rol === "cnrt");
  return (
    tieneRol(usuario, "concesionario") &&
    rolesDelConcesionarioValidos(usuario) &&
    usuario.empresa === suceso.empresa &&
    CARGOS_DEL_CONCESIONARIO.some((cargo) => ocupaCargo(usuario, cargo, suceso))
  );
}

const noValidable = (detalle: string) =>
  new ErrorDeDominio({ codigo: "envio-no-validable", titulo: "Ese envío no se valida", detalle });

/** Solo se valida un envío retroactivo del hecho relevante con evidencia asociada (contrato 24.3.1). 422 si no. */
export function exigirEnvioValidable(e: {
  tipo: string;
  destino: string | null;
  enviadaEn: Date | null;
  registradoEn: Date;
  evidencias: number;
}): void {
  if (e.tipo !== "hecho_relevante" || e.destino === null || e.enviadaEn === null) {
    throw noValidable("Solo se valida el envío del hecho relevante a un destino (contrato 24.3.1)");
  }
  if (!esEnvioRetroactivo(e.enviadaEn, e.registradoEn)) {
    throw noValidable("El envío no es retroactivo: ya cumple a su hora");
  }
  if (e.evidencias === 0) {
    throw noValidable("El envío no tiene una evidencia asociada: cumple a la hora en que se registró");
  }
}

/** El envío del hecho relevante a un destino, con lo que se decidió sobre él. */
export type EnvioConDecision = {
  destino: string;
  enviadaEn: Date;
  registradoEn: Date;
  decision: DecisionSobreElEnvio | null;
};

/**
 * La hora a la que cuenta el envío a un destino, o null si todavía no es válido. Contrato 24.3.1: el no retroactivo, a
 * su hora; el aprobado, a la hora declarada; el rechazado, a la del registro, como uno sin evidencia; y el que se
 * registró dentro del plazo (vencimiento inclusivo), a la del registro sin validar nada.
 */
export function horaValidaDelEnvio(e: Omit<EnvioConDecision, "destino">, vence: Date): Date | null {
  if (!esEnvioRetroactivo(e.enviadaEn, e.registradoEn) || e.decision === "aprobada") return e.enviadaEn;
  if (e.decision === "rechazada" || e.registradoEn.getTime() <= vence.getTime()) return e.registradoEn;
  return null;
}

/**
 * El cumplimiento del reloj con lo decidido, o null si sigue «a validar». Contrato 24.3.1: el hecho relevante se informa
 * al Concedente y a la CNRT, así que cumple recién cuando cada destino exigido tiene un envío válido, y a la hora del
 * último de ellos. Con uno rechazado ya no se cumplió en plazo, sin esperar al otro (anexo IV 5.5: la multa corre por
 * día de demora): el que falta decidir cuenta a la hora del registro, que es la misma para todos los destinos.
 */
export function cumplimientoTrasLaValidacion(
  envios: readonly EnvioConDecision[],
  vence: Date,
): { cumplidoEn: Date; motivo: MotivoDelCumplimiento } | null {
  const rechazada = envios.some((e) => e.decision === "rechazada");
  let ultimo: Date | null = null;
  for (const { destino } of COMUNICACIONES.hecho_relevante.destinos) {
    const envio = envios.find((e) => e.destino === destino);
    if (!envio) return null;
    const hora = horaValidaDelEnvio(envio, vence) ?? (rechazada ? envio.registradoEn : null);
    if (!hora) return null;
    if (!ultimo || hora.getTime() > ultimo.getTime()) ultimo = hora;
  }
  if (!ultimo) return null;
  return { cumplidoEn: ultimo, motivo: rechazada ? "validacion_rechazada" : "validacion_aprobada" };
}
