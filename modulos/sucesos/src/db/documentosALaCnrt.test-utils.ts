// Un documento emitido para la CNRT insertado con SQL (0031, T1-72), para los tests que solo necesitan que un envío exista:
// todo envío apunta a su documento, con su huella y su constancia.
import { createHash, randomUUID } from "node:crypto";
import type { Kysely } from "@crm/db";
import type { DocumentoRemitido } from "../dominio/parteYRegistro.ts";
import type { TablasDeSucesos } from "./esquema.ts";

export type DocumentoDePrueba = {
  empresa: string;
  linea: string;
  tipo: DocumentoRemitido;
  periodo: string;
  emitidoEn: string;
};

/** Inserta el documento y devuelve las columnas del envío que lo nombran. */
export async function documentoDePrueba(db: Kysely<TablasDeSucesos>, d: DocumentoDePrueba) {
  const id = `inf_${randomUUID()}`;
  const huella = createHash("sha256").update(id).digest("hex");
  await db
    .insertInto("sucesos.documentos_a_la_cnrt")
    .values({
      id,
      empresa_id: d.empresa,
      linea: d.linea,
      tipo: d.tipo,
      periodo: d.periodo,
      plantilla: "de-prueba",
      version_plantilla: 1,
      corte: d.emitidoEn,
      huella,
      sucesos: "[]",
      textos_reservados: "[]",
      emitido_por: "usuario:prueba",
      emitido_en: d.emitidoEn,
      conservar_hasta: "2087-02-28",
    })
    .execute();
  return {
    documento_id: id,
    huella,
    canal: "correo_electronico",
    destinatario: "partes@cnrt.example",
    constancia: "Acuse de prueba",
  };
}
