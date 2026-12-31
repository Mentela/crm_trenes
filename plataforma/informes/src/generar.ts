// De plantilla + datos + corte a PDF, sin efectos: no guarda nada. Lo usan la emisión y la verificación, así un
// informe se regenera exactamente por el mismo camino por el que se emitió (REQ-PLA-009).
import { huellaSha256 } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { jsonCanonico } from "./canonico.ts";
import { generarPdf, type MetadatosDeInforme } from "./pdf.ts";
import type { PlantillaRegistrable } from "./plantillas.ts";

export type InformeGenerado = {
  pdf: Uint8Array;
  /** SHA-256 del PDF. */
  huella: string;
  /** JSON canónico de los datos: es lo que se guarda para poder regenerarlo. */
  datos: string;
  huellaDatos: string;
  metadatos: MetadatosDeInforme;
  /** De qué es, según el primer renglón de su encabezado (documento.ts); null si no tiene ninguno. */
  documento: string | null;
};

export async function generarInforme(
  plantilla: PlantillaRegistrable,
  entrada: { datos: unknown; corte: Date },
): Promise<InformeGenerado> {
  const { corte } = entrada;
  if (!(corte instanceof Date) || Number.isNaN(corte.getTime())) {
    throw new ErrorDeDominio({
      codigo: "corte-invalido",
      titulo: "Fecha de corte inválida",
      estado: 400,
      errores: [{ campo: "corte", mensaje: "Tiene que ser una fecha y hora válida" }],
    });
  }
  // La plantilla compone desde el JSON canónico, igual que al regenerar desde la base: no desde el objeto original,
  // que podría tener algo que no sobrevive a guardarse.
  const datos = jsonCanonico(entrada.datos);
  const validados = plantilla.validar(JSON.parse(datos));
  const documento = plantilla.componer(validados as never, { corte: new Date(corte) });
  const huellaDatos = huellaSha256(new TextEncoder().encode(datos));
  const metadatos = { plantilla: plantilla.id, version: plantilla.version, corte: new Date(corte), huellaDatos };
  const pdf = await generarPdf(documento, metadatos);
  return {
    pdf,
    huella: huellaSha256(pdf),
    datos,
    huellaDatos,
    metadatos,
    documento: documento.referencias[0] ?? null,
  };
}
