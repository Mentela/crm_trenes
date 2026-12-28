// Las huellas que la auditoría no lleva en claro (T1-501; REQ-PLA-003; contrato 7.6.4.2; Ley 25.326, art. 4). Con la
// de un archivo entregado con los datos reservados, o la del fundamento de un descarte (T1-532), se puede probar un
// nombre. Van a `sucesos.huellas_de_la_auditoria`, con una sal al azar por registro, y la auditoría lleva en `huellasGuardadas` el
// id de la fila y el compromiso (`compromisoDeHuellas`): sigue encadenado qué se entregó.
//
// La fila va en la transacción que audita, y antes que la auditoría, que toma la cabeza de la cadena y frena a las
// demás escrituras. Ninguna ruta lee la tabla: quien tiene que probar una entrega usa la consulta de SPEC.md,
// «Huellas que la auditoría compromete con sal».
import { randomBytes } from "node:crypto";
import { nuevoId } from "@crm/nucleo";
import { BYTES_DE_LA_SAL, compromisoDeHuellas } from "../dominio/compromisoDeHuellas.ts";
import type { Trx } from "./comun.ts";

/** Lo que lleva la auditoría en lugar de las huellas. */
export type HuellasGuardadas = { huellasGuardadas: { id: string; compromiso: string } };

/** Guarda las huellas con una sal nueva y devuelve lo que va en su lugar en el registro auditado de `recurso`. */
export async function guardarHuellas(
  trx: Trx,
  registro: { actor: string; recurso: string; conservarHasta: string },
  huellas: Readonly<Record<string, string>>,
): Promise<HuellasGuardadas> {
  const id = nuevoId("hau");
  const sal = randomBytes(BYTES_DE_LA_SAL).toString("hex");
  const compromiso = compromisoDeHuellas({ sal, huellas });
  await trx
    .insertInto("sucesos.huellas_de_la_auditoria")
    .values({
      id,
      recurso: registro.recurso,
      sal,
      huellas: JSON.stringify(huellas),
      conservar_hasta: registro.conservarHasta,
      registrado_por: registro.actor,
    })
    .execute();
  return { huellasGuardadas: { id, compromiso } };
}
