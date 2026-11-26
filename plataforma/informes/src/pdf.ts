// Dibujo del PDF con pdf-lib, una librería JavaScript pura que corre dentro del proceso: sin navegador ni binarios
// del sistema, así no cambia el despliegue (ADR 0001 y 0008). Es determinista: no agrega fechas ni identificadores
// al azar, y las fuentes son las 14 estándar del PDF (no se incrustan). Con los mismos trazos y metadatos, el
// archivo es el mismo byte a byte (REQ-PLA-009).
//
// El momento de la emisión no va en el PDF (cambiaría la huella al regenerarlo): queda en la base, junto al informe.
import { ErrorDeDominio } from "@crm/nucleo";
import { PDFDict, PDFDocument, type PDFFont, PDFHexString, PDFName, PDFString, rgb, StandardFonts } from "pdf-lib";
import type { Documento } from "./documento.ts";
import { fechaHoraArgentina } from "./formatos.ts";
import { type Fuente, type Medidor, maquetar, PAGINA } from "./maquetacion.ts";

export type MetadatosDeInforme = {
  plantilla: string;
  version: number;
  corte: Date;
  /** SHA-256 del JSON canónico de los datos con que se generó. */
  huellaDatos: string;
};

const CLAVES = {
  plantilla: "CrmPlantilla",
  version: "CrmVersionPlantilla",
  corte: "CrmCorte",
  huellaDatos: "CrmHuellaDatos",
} as const;

const PRODUCTOR = "CRM ferroviario (@crm/informes)";
const COLOR = { tinta: rgb(0.11, 0.11, 0.13), tenue: rgb(0.42, 0.42, 0.45), fondo: rgb(0.93, 0.93, 0.94) };
const COLOR_LINEA = rgb(0.75, 0.75, 0.78);

async function incrustarFuentes(pdf: PDFDocument): Promise<Record<Fuente, PDFFont>> {
  return {
    normal: await pdf.embedFont(StandardFonts.Helvetica),
    negrita: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };
}

function medidorDe(fuentes: Record<Fuente, PDFFont>): Medidor {
  // Las tres fuentes estándar usan la misma codificación (WinAnsi): admiten los mismos caracteres.
  const admitidos = new Set(fuentes.normal.getCharacterSet());
  return {
    ancho: (texto, fuente, tamano) => fuentes[fuente].widthOfTextAtSize(texto, tamano),
    admite: (punto) => admitidos.has(punto),
  };
}

/** Medidas de las fuentes del PDF, para maquetar sin generar un PDF. */
export async function crearMedidor(): Promise<Medidor> {
  return medidorDe(await incrustarFuentes(await PDFDocument.create()));
}

const diccionarioInfo = (pdf: PDFDocument): PDFDict | undefined =>
  pdf.context.lookupMaybe(pdf.context.trailerInfo.Info, PDFDict);

function validarMetadatos({ plantilla, version, corte, huellaDatos }: MetadatosDeInforme) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(plantilla)) throw new Error(`Id de plantilla inválido: ${plantilla}`);
  if (!Number.isInteger(version) || version < 1)
    throw new Error(`La versión de plantilla tiene que ser un entero positivo: ${version}`);
  if (Number.isNaN(corte.getTime())) throw new Error("Fecha de corte inválida");
  if (!/^[0-9a-f]{64}$/.test(huellaDatos)) throw new Error("La huella de los datos tiene que ser un SHA-256");
}

/** Genera el PDF del documento con la plantilla, la versión, el corte y la huella de los datos en sus metadatos. */
export async function generarPdf(documento: Documento, metadatos: MetadatosDeInforme): Promise<Uint8Array> {
  validarMetadatos(metadatos);
  const { plantilla, version, corte, huellaDatos } = metadatos;
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const fuentes = await incrustarFuentes(pdf);
  const pie = `${plantilla} v${version} · corte ${fechaHoraArgentina(corte)} (hora argentina) · datos ${huellaDatos.slice(0, 12)}`;

  for (const pagina of maquetar(documento, pie, medidorDe(fuentes))) {
    const hoja = pdf.addPage([PAGINA.ancho, PAGINA.alto]);
    for (const trazo of pagina.trazos) {
      if (trazo.tipo === "texto") {
        hoja.drawText(trazo.texto, {
          x: trazo.x,
          y: trazo.y,
          size: trazo.tamano,
          font: fuentes[trazo.fuente],
          color: trazo.tenue ? COLOR.tenue : COLOR.tinta,
        });
      } else if (trazo.tipo === "rectangulo") {
        hoja.drawRectangle({ x: trazo.x, y: trazo.y, width: trazo.ancho, height: trazo.alto, color: COLOR.fondo });
      } else {
        hoja.drawLine({
          start: { x: trazo.x1, y: trazo.y1 },
          end: { x: trazo.x2, y: trazo.y2 },
          thickness: 0.5,
          color: COLOR_LINEA,
        });
      }
    }
  }

  const corteIso = corte.toISOString();
  pdf.setTitle(documento.titulo);
  pdf.setSubject(`${plantilla} v${version} · corte ${corteIso}`);
  pdf.setKeywords([`plantilla=${plantilla}`, `version=${version}`, `corte=${corteIso}`]);
  pdf.setProducer(PRODUCTOR);
  // `setTitle` ya creó el diccionario Info; pdf-lib no expone `getInfoDict`, se llega por el trailer.
  const info = diccionarioInfo(pdf);
  if (!info) throw new Error("pdf-lib no creó el diccionario Info del PDF");
  info.set(PDFName.of(CLAVES.plantilla), PDFHexString.fromText(plantilla));
  info.set(PDFName.of(CLAVES.version), PDFHexString.fromText(String(version)));
  info.set(PDFName.of(CLAVES.corte), PDFHexString.fromText(corteIso));
  info.set(PDFName.of(CLAVES.huellaDatos), PDFHexString.fromText(huellaDatos));
  return pdf.save({ useObjectStreams: false });
}

const sinMetadatos = () =>
  new ErrorDeDominio({
    codigo: "pdf-sin-metadatos",
    titulo: "El PDF no es un informe del sistema",
    estado: 422,
    detalle: "No tiene la plantilla, la versión y el corte con que se generó",
  });

/** Lee del PDF la plantilla, la versión, el corte y la huella de datos con que se generó. */
export async function leerMetadatos(contenido: Uint8Array): Promise<MetadatosDeInforme & { titulo: string }> {
  const pdf = await PDFDocument.load(contenido, { updateMetadata: false });
  const info = diccionarioInfo(pdf);
  const leer = (clave: string) => {
    const valor = info?.get(PDFName.of(clave));
    if (valor instanceof PDFHexString || valor instanceof PDFString) return valor.decodeText();
    throw sinMetadatos();
  };
  return {
    titulo: pdf.getTitle() ?? "",
    plantilla: leer(CLAVES.plantilla),
    version: Number(leer(CLAVES.version)),
    corte: new Date(leer(CLAVES.corte)),
    huellaDatos: leer(CLAVES.huellaDatos),
  };
}
