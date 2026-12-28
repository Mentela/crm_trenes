// Con qué PDF del acta del inventario inicial y de sus comunicaciones comprueba el almacén su conciliación (T1-400;
// REQ-BIE-006; contrato 5.4.2; ADR 0002 y 0017): los `asentada`, con la versión que registró el acta o la comunicación
// que los nombra. La comprobación es la de las fotos (`comprobacionDelAlmacen.ts`).
import { sql } from "@crm/db";
import type { OrigenDeLosControles, Textos } from "./comprobacionDelAlmacen.ts";

export const TEXTOS_DE_LOS_PDF: Textos = {
  campo: "intencionId",
  laGuardada: "El PDF asentado",
  ninguna: "ningún PDF",
  todas: "los PDF del acta",
  unidad: "PDF",
  cierre: {
    noConfirma:
      "Un PDF asentado no se pudo comprobar en el almacén: no se cierra a mano ninguno. Revisá que las ARCHIVOS_* de la API sean las de siempre",
    faltaUnLado: "No hay un PDF asentado que esté bien de ese lado del pedido, dentro del tope",
    salteada: "Un PDF asentado se perdió y se salteó al comprobar el almacén: hay que investigarlo",
  },
};

/** Una intención se sube una sola vez, al registrarla: `registrada_en` es su último intento. */
export const PDFS_DEL_ACTA: OrigenDeLosControles = {
  guardadas: sql`(select i.id, i.archivo_clave as clave, coalesce(a.archivo_version, c.constancia_version) as version,
                         i.registrada_en as momento
                    from bienes.intenciones_de_pdf_del_acta i
                    left join bienes.actas_de_inventario_inicial a
                      on a.id = i.documento_id and a.archivo_clave = i.archivo_clave
                    left join bienes.comunicaciones_de_la_huella c
                      on c.id = i.documento_id and c.constancia_clave = i.archivo_clave
                   where i.estado = 'asentada' and coalesce(a.archivo_version, c.constancia_version) is not null)`,
  pendientes: sql`(select id, registrada_en as momento from bienes.intenciones_de_pdf_del_acta)`,
};
