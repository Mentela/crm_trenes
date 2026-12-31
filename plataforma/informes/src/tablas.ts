// Tablas del esquema `informes` (db/migraciones/0001-informes.sql y 0004-subidas-de-pdf.sql) para Kysely.

export type TablasDeInformes = {
  "informes.emitidos": {
    id: string;
    empresa: string;
    linea: string | null;
    plantilla: string;
    version_plantilla: number;
    corte: Date;
    datos: string;
    huella_datos: string;
    archivo_clave: string;
    archivo_version: string;
    huella: string;
    tamano: number;
    emitido_en: Date;
  };
  /** Cada PDF que se va a subir, anotado antes; con el mismo `id` que el informe, si se llegó a registrar (T1-666). Sin la huella ni el tamaño del PDF (Ley 25.326): ver la migración. */
  "informes.subidas_de_pdf": {
    id: string;
    empresa: string;
    linea: string | null;
    plantilla: string;
    version_plantilla: number;
    corte: Date;
    /** El primer renglón del encabezado: de qué día o semestre es. */
    documento: string | null;
    clave: string;
    anotada_en: Date;
  };
};
