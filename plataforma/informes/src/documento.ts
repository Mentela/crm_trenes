// Modelo de documento que produce una plantilla. Es la «presentación» del informe: texto ya formateado, sin fechas
// del sistema ni nada que dependa del momento en que se genera. El mismo documento se dibuja en PDF (pdf.ts) para
// emitir y en HTML (html.ts) para previsualizar, así lo que se ve en pantalla es lo que sale en el PDF.

export type Columna = {
  titulo: string;
  /** Ancho relativo: la tabla reparte el ancho de la página en proporción. */
  ancho: number;
  /** Texto monoespaciado (números de suceso, horas, km). */
  mono?: boolean;
};

export type Bloque =
  | { tipo: "seccion"; titulo: string }
  | { tipo: "parrafo"; texto: string; tenue?: boolean }
  | { tipo: "tabla"; columnas: Columna[]; filas: string[][]; siVacia: string };

export type Documento = {
  titulo: string;
  /** Renglones bajo el título (área, gerencia). */
  subtitulos: string[];
  /**
   * Renglones alineados a la derecha del encabezado (día, formulario). El primero dice de qué es el documento (el día, el
   * semestre, el corte) y no lleva nada que cambie entre un intento de emitirlo y otro, como la hora de emisión, ni datos de
   * personas: con él se sabe qué informe vale en lugar de un PDF descartado (`informes.subidas_de_pdf`, T1-666).
   */
  referencias: string[];
  bloques: Bloque[];
};
