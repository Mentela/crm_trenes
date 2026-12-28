// Las huellas de lo que se envió a la AC, que ni la auditoría ni los eventos llevan en claro (T1-498; REQ-PLA-003; Ley
// 25.326, art. 4). Las enteras quedan con el envío y, con una sal al azar, en `ambiente.huellas_de_la_auditoria`; en la
// auditoría y en el evento va, en `huellasGuardadas`, el id de esa fila y el compromiso (`compromisoDeHuellas`): sigue
// encadenado qué se envió.
//
// Un envío no cambia, así que tiene una sola fila: el caso de uso que lo publica y cada auditoría posterior del registro
// reciben la misma. El de un envío anterior a la tabla se guarda la primera vez que se audita. Va en la transacción del
// caso de uso, con el registro bloqueado, y antes que la auditoría, que toma la cabeza de la cadena.
import { randomBytes } from "node:crypto";
import { nuevoId } from "@crm/nucleo";
import type { HuellasDelEnvioGuardadas } from "../contratos.ts";
import { BYTES_DE_LA_SAL, compromisoDeHuellas } from "../dominio/compromisoDeHuellas.ts";
import type { Trx } from "./comun.ts";
import type { DuenoDeLosTextos } from "./textosDeLaAuditoria.ts";

export async function guardarHuellasDelEnvio(
  trx: Trx,
  { actor, recurso, registro }: DuenoDeLosTextos,
  envio: { textoHuella: string; huella: string },
): Promise<{ huellasGuardadas: HuellasDelEnvioGuardadas }> {
  const huellas = { texto: envio.textoHuella, conjunto: envio.huella };
  const filas = await trx
    .selectFrom("ambiente.huellas_de_la_auditoria")
    .select(["id", "sal", "huellas"])
    .where("empresa_id", "=", registro.empresaId)
    .where("recurso", "=", recurso)
    .execute();
  const fila = filas.find(({ huellas: h }) => h.texto === huellas.texto && h.conjunto === huellas.conjunto);
  if (fila) return { huellasGuardadas: { id: fila.id, compromiso: compromisoDeHuellas({ sal: fila.sal, huellas }) } };

  const id = nuevoId("hau");
  const sal = randomBytes(BYTES_DE_LA_SAL).toString("hex");
  await trx
    .insertInto("ambiente.huellas_de_la_auditoria")
    .values({
      id,
      recurso,
      sal,
      huellas: JSON.stringify(huellas),
      empresa_id: registro.empresaId,
      registrado_por: actor,
      conservar_hasta: registro.conservarHasta,
    })
    .execute();
  return { huellasGuardadas: { id, compromiso: compromisoDeHuellas({ sal, huellas }) } };
}
