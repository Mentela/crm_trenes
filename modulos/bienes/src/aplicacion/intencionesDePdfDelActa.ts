// La intención de cada PDF del acta del inventario inicial y de sus comunicaciones (T1-217; REQ-BIE-006; contrato 5.4.2
// y 34.3; ADR 0002 y 0017). El PDF se sube al almacén COMPLIANCE antes de la transacción que inserta el acta o la
// comunicación: si esa transacción falla, el archivo queda en el almacén y no se puede borrar. Por eso, antes de subir,
// una transacción corta registra la intención (`pendiente`) y la audita; la transacción del acta o la comunicación la
// pasa a `asentada`; y la conciliación (`conciliacionDePdfsDelActa.ts`) marca las que quedaron pendientes.
// Las transiciones las acota la base (`0012-intenciones-de-los-pdf-del-acta.sql`).
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { conflicto, nuevoId } from "@crm/nucleo";
import type { TablasDeBienes, TipoDePdfDelActa } from "../db/esquema.ts";
import { type Db, instante, type Trx } from "./comun.ts";
import type { PdfValidado } from "./evidencias.ts";

/** El recurso con que se audita una intención: `bienes.pdf-del-acta/<id>` (no el del inventario: no es parte del acta). */
export const recursoDeIntencionDePdf = (id: string) => `bienes.pdf-del-acta/${id}`;

export type IntencionNueva = {
  inventario: { id: string; empresaId: string; linea: string };
  tipo: TipoDePdfDelActa;
  /** El acta (`aii_…`) o la comunicación (`chi_…`) que la va a nombrar. */
  documentoId: string;
  clave: string;
  pdf: PdfValidado;
  registradaPor: string;
  registradaEn: Date;
};

/**
 * Registra la intención `pendiente` en su propia transacción (confirmada antes de subir: si la carga falla después, la
 * intención queda) y la audita. Devuelve su id.
 */
export async function registrarIntencionDePdf(db: Db, intencion: IntencionNueva): Promise<string> {
  const id = nuevoId("ipa");
  const { inventario, tipo, documentoId, clave, pdf, registradaPor } = intencion;
  const registradaEn = instante(intencion.registradaEn);
  await enTransaccion(db, async (trx) => {
    await trx
      .insertInto("bienes.intenciones_de_pdf_del_acta")
      .values({
        id,
        inventario_id: inventario.id,
        empresa_id: inventario.empresaId,
        linea: inventario.linea,
        tipo,
        documento_id: documentoId,
        archivo_clave: clave,
        huella: pdf.huella,
        tamano: pdf.contenido.length,
        registrada_por: registradaPor,
        registrada_en: registradaEn,
      })
      .execute();
    await auditar<TablasDeBienes>(trx, {
      actor: registradaPor,
      accion: "registrar-intencion-de-pdf",
      recurso: recursoDeIntencionDePdf(id),
      despues: {
        intencionId: id,
        inventarioId: inventario.id,
        tipo,
        documentoId,
        clave,
        huella: pdf.huella,
        tamano: pdf.contenido.length,
        registradaPor,
        registradaEn,
      },
    });
  });
  return id;
}

/**
 * Pasa la intención a `asentada` en la transacción que inserta el acta o la comunicación, y la deja bloqueada hasta el
 * final: la conciliación la saltea (`skip locked`). Si ya no está pendiente (la conciliación la marcó porque la carga
 * tardó más que la antigüedad mínima), 409 y no se registra nada: el archivo ya figura como huérfano o fallido.
 */
export async function asentarIntencionDePdf(trx: Trx, id: string): Promise<void> {
  const asentada = await trx
    .updateTable("bienes.intenciones_de_pdf_del_acta")
    .set({ estado: "asentada" })
    .where("id", "=", id)
    .where("estado", "=", "pendiente")
    .returning("id")
    .executeTakeFirst();
  if (!asentada) {
    throw conflicto(
      `La intención ${id} del PDF ya se concilió: la carga tardó demasiado y no se registró nada; volvé a intentarlo`,
    );
  }
}
