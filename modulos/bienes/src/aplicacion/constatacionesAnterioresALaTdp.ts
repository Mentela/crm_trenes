// Las constataciones de la AC que quedan con fecha anterior al Acta de TdP que rige, porque el inventario inicial se
// congeló después de adjuntarlas (T1-369; REQ-BIE-006 y REQ-BIE-007; contrato 9.6.7 y 5.4.2; ADR 0017).
//
// Al adjuntar, un acta anterior a la TdP que rige se rechaza (T1-318). Un congelamiento posterior puede traer una TdP más
// tardía: no se rechaza (contrato 5.4.2: el Acta de TdP lleva su inventario), sino que marca esas actas en su misma
// transacción. Una marcada no da el escudo del 9.6.7 y queda para revisión, que es solo visibilidad: la marca no cambia
// ni se levanta. Los 2 años y el inventario de inicio corren desde la TdP, así que un acta anterior no constata el estado
// del bien contra ese inventario (interpretación: validar con el asesor).
//
// El candado de las constataciones de la empresa cierra la carrera entre los dos: congelar lo toma exclusivo y adjuntar,
// compartido. O el acta se guardó antes, y el congelamiento la ve y la marca, o el congelamiento terminó antes, y adjuntar
// ve la TdP nueva y responde 422. Es por empresa y no por línea: la línea del reclamo y la que se congela pueden ser
// distintas.
//
// Orden de los candados, para que no se traben: congelar toma el del informe de la línea, el de la empresa, el de la red y
// la cabeza de la auditoría, y nunca la fila de un reclamo; adjuntar toma la fila del reclamo, el de la empresa, el de la
// huella del acta y la cabeza de la auditoría. Ninguna ruta de bienes toma el del informe con uno de estos ya tomado.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { type DatosConstatacionAnteriorALaTdp, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { anteriorALaTdp, CITA_DE_LA_MARCA, tdpQueRige } from "../dominio/constatacion.ts";
import { alcanceDeLectura, type Db, instante, type Trx } from "./comun.ts";
import { fechaDeLaTdpDeLaLinea } from "./inventarioInicial.ts";
import { type Reclamo, reclamoPorId, reclamosPorMarcar, recursoDeReclamo } from "./reclamos.ts";

/** La acción con que se audita cada marca, sobre su reclamo. */
export const ACCION_DE_LA_MARCA = "marcar-constatacion-anterior-a-la-tdp";

/** Lo que responde el congelamiento: cuántas marcó y, de esas, solo las de reclamos que puede leer quien congela. */
export type ConstatacionesMarcadas = {
  total: number;
  constataciones: { constatacionId: string; reclamoId: string; fechaDeConstatacion: string }[];
};

/** El candado de las constataciones de la empresa, hasta el final de la transacción (el porqué, arriba). */
export async function candadoDeLasConstataciones(
  trx: Trx,
  empresa: string,
  modo: "exclusivo" | "compartido",
): Promise<void> {
  const tomar = sql.raw(modo === "exclusivo" ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared");
  await sql`select ${tomar}(hashtextextended(${`bienes.constataciones/${empresa}`}, 0))`.execute(trx);
}

/**
 * La fecha del Acta de TdP que rige para el bien de un reclamo, o `null` (contrato 9.6.7 y 5.4.2; T1-318): la más tardía
 * entre la de la línea del reclamo y la de la línea de base del bien. `reclamo` se leyó con `db`.
 */
export const tdpDelReclamo = async (db: Db | Trx, reclamo: Reclamo): Promise<string | null> =>
  tdpQueRige(await fechaDeLaTdpDeLaLinea(db, reclamo.empresaId, reclamo.linea), reclamo.evaluacion.fechaDelActa);

type ConActa = Reclamo & { constatacion: NonNullable<Reclamo["constatacion"]> };

/**
 * Marca las constataciones que quedan anteriores a la TdP con el inventario recién guardado: las de reclamos de su línea y
 * las de bienes que pasan a tenerlo como línea de base, sea cual sea la línea del reclamo. Audita y publica cada una, con
 * la calificación que queda. Quien llama ya tomó `candadoDeLasConstataciones` exclusivo.
 */
export async function marcarAnterioresALaTdp(
  trx: Trx,
  usuario: Usuario,
  inventario: { id: string; empresaId: string; linea: string; bienes: string[] },
  { autor, ahora }: { autor: string; ahora: Date },
): Promise<ConstatacionesMarcadas> {
  const { id: inventarioInicialId, empresaId, linea } = inventario;
  const en = instante(ahora);
  const marcadas: { reclamo: ConActa; fechaDeLaTdp: string }[] = [];
  for (const reclamo of await reclamosPorMarcar(trx, inventario)) {
    const { constatacion } = reclamo;
    // Un bien del contenido que ya tenía una línea de base anterior la conserva: este congelamiento no cambia su TdP.
    const alcanza = reclamo.linea === linea || reclamo.evaluacion.inventarioInicialId === inventarioInicialId;
    if (!constatacion || !alcanza) continue;
    const fechaDeLaTdp = await tdpDelReclamo(trx, reclamo);
    if (fechaDeLaTdp === null || !anteriorALaTdp(constatacion.fechaDeConstatacion, fechaDeLaTdp)) continue;
    marcadas.push({ reclamo: { ...reclamo, constatacion }, fechaDeLaTdp });
  }
  for (const { reclamo, fechaDeLaTdp } of marcadas) {
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: autor,
      accion: ACCION_DE_LA_MARCA,
      recurso: recursoDeReclamo(reclamo.id),
      despues: {
        constatacionId: reclamo.constatacion.id,
        reclamoId: reclamo.id,
        bienId: reclamo.bienId,
        empresaId,
        inventarioInicialId,
        fechaDeConstatacion: reclamo.constatacion.fechaDeConstatacion,
        fechaDeLaTdp,
        cita: CITA_DE_LA_MARCA,
        marcadaPor: autor,
        marcadaEn: en,
      },
    });
    await trx
      .insertInto("bienes.constataciones_anteriores_a_la_tdp")
      .values({
        constatacion_id: reclamo.constatacion.id,
        inventario_id: inventarioInicialId,
        fecha_de_la_tdp: fechaDeLaTdp,
        cita: CITA_DE_LA_MARCA,
        marcada_por: autor,
        marcada_en: en,
        auditoria_secuencia: registro.secuencia,
        auditoria_huella: registro.huella,
      })
      .execute();
  }
  // Con todas las marcas puestas: la calificación de cada reclamo se vuelve a leer una sola vez.
  for (const { reclamo, fechaDeLaTdp } of marcadas) {
    const { evaluacion } = (await reclamoPorId(trx, reclamo.id)) as Reclamo;
    const datos: DatosConstatacionAnteriorALaTdp = {
      reclamoId: reclamo.id,
      constatacionId: reclamo.constatacion.id,
      bienId: reclamo.bienId,
      empresaId,
      linea: reclamo.linea,
      ramal: reclamo.ramal,
      inventarioInicialId,
      fechaDeConstatacion: reclamo.constatacion.fechaDeConstatacion,
      fechaDeLaTdp,
      calificacion: evaluacion.calificacion,
      en,
      autor,
    };
    await publicar(trx, { ...EVENTOS_DE_BIENES.constatacionAnteriorALaTdpMarcada, datos });
  }
  return { total: marcadas.length, constataciones: await legibles(trx, usuario, inventarioInicialId) };
}

/** De las que marcó el inventario, las de reclamos que el usuario puede leer (contrato 7.2.10.2). */
async function legibles(
  trx: Trx,
  usuario: Usuario,
  inventarioInicialId: string,
): Promise<ConstatacionesMarcadas["constataciones"]> {
  return trx
    .selectFrom("bienes.constataciones_anteriores_a_la_tdp as m")
    .innerJoin("bienes.constataciones_de_reclamo as c", "c.id", "m.constatacion_id")
    .innerJoin("bienes.reclamos_de_la_ac as r", "r.id", "c.reclamo_id")
    .select([
      "c.id as constatacionId",
      "r.id as reclamoId",
      sql<string>`c.fecha_de_constatacion::text`.as("fechaDeConstatacion"),
    ])
    .where("m.inventario_id", "=", inventarioInicialId)
    .where(alcanceDeLectura(usuario).enAlias("r"))
    .orderBy("r.id")
    .execute();
}
