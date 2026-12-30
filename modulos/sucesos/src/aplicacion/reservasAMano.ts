// Lo que se guarda y se lee de los textos reservados a mano al emitir el registro semestral (T1-494; REQ-SUC-014; Ley
// 25.326, arts. 4 y 10). Reglas en `dominio/reservasAMano.ts`; lo usa `documentosALaCnrt.ts`. La tabla es reservada entera y
// ninguna ruta la muestra: que un texto se reservó a mano lo dice `textos_reservados` del documento, que ve la CNRT.
//
// Las rutas que leen el texto original (el registro semestral, el informe de investigación y las medidas) lo tapan con
// `reservadosPara`: si no, la CNRT leería por ahí el nombre que el documento le reservó.

import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { nuevoId } from "@crm/nucleo";
import { MARCA_DE_RESERVADO } from "../dominio/exportacion.ts";
import {
  type DecisionGuardada,
  huellaDelTexto,
  type OrigenDelTexto,
  type Reserva,
  type ReservaDelSuceso,
  type TextosReservados,
  textosReservadosPor,
} from "../dominio/reservasAMano.ts";
import type { Db, Trx } from "./comun.ts";
import { veLoEmitidoSinEnviar } from "./documentosEnviados.ts";
import { guardarMotivosDeReserva } from "./textosDeLaAuditoria.ts";

/** El suceso y la versión vigente de cada medida y cada informe que nombran las marcas, leídos de la foto `db`. */
export async function origenesDe(
  db: Db | Trx,
  reservas: readonly Reserva[],
): Promise<ReadonlyMap<string, OrigenDelTexto>> {
  const leer = async (tabla: "medidas_del_suceso" | "informes_de_investigacion", campo: Reserva["campo"]) => {
    const ids = reservas.filter((r) => r.campo === campo).map((r) => r.id);
    if (ids.length === 0) return [];
    return db.selectFrom(`sucesos.${tabla}`).select(["id", "suceso_id", "version"]).where("id", "in", ids).execute();
  };
  const filas = [
    ...(await leer("medidas_del_suceso", "medidas")),
    ...(await leer("informes_de_investigacion", "causas")),
  ];
  return new Map(filas.map((f) => [f.id, { sucesoId: f.suceso_id, version: f.version }]));
}

/** De todas las empresas: lo que reserva una vale para lo que emite, envía o lee cualquiera (Ley 25.326, art. 10; T1-559). */
const consulta = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.reservas_a_mano as r")
    .innerJoin("sucesos.documentos_a_la_cnrt as d", "d.id", "r.documento_id")
    .select(["d.empresa_id", "r.documento_id", "r.suceso_id", "r.campo", "r.medida_id", "r.informe_id"])
    .select(["r.huella_del_texto", "r.en_claro"])
    .orderBy("r.orden");

type Fila = Awaited<ReturnType<ReturnType<typeof consulta>["executeTakeFirstOrThrow"]>>;
const decision = (f: Fila): DecisionGuardada => ({
  empresa: f.empresa_id,
  documentoId: f.documento_id,
  sucesoId: f.suceso_id,
  campo: f.campo,
  // La base exige uno de los dos, según el campo.
  id: f.medida_id ?? (f.informe_id as string),
  huella: f.huella_del_texto,
  enClaro: f.en_claro,
});

/** Las decisiones de los documentos ya emitidos, de la primera a la última. Son pocas: se cargan a mano. */
export const reservasAnteriores = async (db: Db | Trx): Promise<DecisionGuardada[]> =>
  (await consulta(db).execute()).map(decision);

/**
 * Serializa a quienes reservan con quienes comparan con lo reservado: un texto reservado en una línea, un período o una empresa
 * vale para los demás, y el turno del período no alcanza (T1-559). Se toma siempre después de ese turno.
 */
export const bloquearReservas = (trx: Trx) =>
  sql`select pg_advisory_xact_lock(hashtextextended('sucesos.reservas-a-mano', 0))`.execute(trx);

/** Las causas y las medidas que hoy están reservadas a mano, con lo que dicen. No sale de acá: es para compararlas. */
export async function textosReservadosAMano(db: Db | Trx): Promise<string[]> {
  const decisiones = await reservasAnteriores(db);
  if (decisiones.length === 0) return [];
  const reservados = textosReservadosPor(decisiones);
  const sucesos = [...new Set(decisiones.map((d) => d.sucesoId))];
  const medidas = await db
    .selectFrom("sucesos.medidas_del_suceso")
    .select(["id", "descripcion"])
    .where("suceso_id", "in", sucesos)
    .execute();
  const informes = await db
    .selectFrom("sucesos.informes_de_investigacion")
    .select(["suceso_id", "causas"])
    .where("suceso_id", "in", sucesos)
    .execute();
  return [
    ...medidas.filter((m) => reservados.medida(m.id)).map((m) => m.descripcion),
    ...informes.flatMap((i) => i.causas.filter((c) => reservados.causa(i.suceso_id, c))),
  ];
}

export const reservasDeUnDocumento = async (db: Db | Trx, documentoId: string): Promise<DecisionGuardada[]> =>
  (await consulta(db).where("r.documento_id", "=", documentoId).execute()).map(decision);

/**
 * Ley 25.326, art. 10: el texto original de lo reservado a mano lo lee solo el concesionario, que lo escribió y tiene que leerlo
 * para reservarlo: los mismos que ven un documento sin enviar. El rol de datos reservados no hace falta nombrarlo: vale solo
 * en la empresa concesionaria y sin un rol externo (`rolesReservadosValidos`).
 */
const veElOriginal = veLoEmitidoSinEnviar;

/**
 * Lo que hay que taparle al usuario de los textos de esos sucesos, o null si no hay nada que tapar. Se llama después de leer
 * los textos: así una reserva que se confirma entre las dos lecturas también los tapa.
 */
export async function reservadosPara(
  db: Db | Trx,
  usuario: Usuario,
  sucesos: readonly string[],
): Promise<TextosReservados | null> {
  if (sucesos.length === 0 || veElOriginal(usuario)) return null;
  const filas = await consulta(db)
    .where("r.suceso_id", "in", [...new Set(sucesos)])
    .execute();
  return filas.length === 0 ? null : textosReservadosPor(filas.map(decision));
}

/**
 * En orden de suceso y, dentro de él, de texto. Cada fila toma el `FOR KEY SHARE` de su suceso: con el orden de quien emite, dos
 * marcas al revés se traban con `corregirUbicaciones`, que bloquea los sucesos en orden de id.
 */
const enOrden = (reservas: readonly ReservaDelSuceso[]) => {
  const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...reservas].sort((a, b) => comparar(a.sucesoId, b.sucesoId) || comparar(a.id, b.id));
};

/**
 * Guarda las reservas del documento recién registrado, cada motivo en `textos_de_la_auditoria`. Devuelve lo que lleva la
 * auditoría, sin los textos ni los motivos, y las huellas de los motivos, para el compromiso con sal del registro.
 */
export async function guardarReservas(
  trx: Trx,
  documento: { id: string; empresa: string; linea: string },
  registro: { actor: string; recurso: string; conservarHasta: string; en: Date },
  pedidas: readonly ReservaDelSuceso[],
) {
  const reservas = enOrden(pedidas);
  if (reservas.length === 0) return { auditado: {}, huellas: {} };
  const campoDelMotivo = (i: number) => `reservasAMano.${i}.motivo`;
  const textosGuardados = await guardarMotivosDeReserva(
    trx,
    registro,
    documento,
    reservas.map((r, i) => ({ campo: campoDelMotivo(i), texto: r.motivo })),
  );
  const motivoDe = new Map(textosGuardados.map((t) => [t.campo, t.id]));
  const filas = reservas.map((r, i) => ({
    id: nuevoId("rma"),
    documento_id: documento.id,
    suceso_id: r.sucesoId,
    campo: r.campo,
    medida_id: r.campo === "medidas" ? r.id : null,
    informe_id: r.campo === "causas" ? r.id : null,
    version_del_texto: r.version,
    huella_del_texto: huellaDelTexto(r.texto),
    en_claro: r.enClaro,
    motivo_id: motivoDe.get(campoDelMotivo(i)) as string,
    reservado_por: registro.actor,
    reservado_en: registro.en,
    conservar_hasta: registro.conservarHasta,
  }));
  await trx.insertInto("sucesos.reservas_a_mano").values(filas).execute();
  const reservasAMano = reservas.map(({ campo, id, version, enClaro }) => ({
    ...{ campo, id, version, enClaro },
    motivo: MARCA_DE_RESERVADO,
  }));
  return {
    auditado: { reservasAMano, textosGuardados },
    huellas: Object.fromEntries(reservas.map((r, i) => [campoDelMotivo(i), huellaDelTexto(r.motivo)])),
  };
}
