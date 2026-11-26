// Tablas del esquema `informes` (db/migraciones/0001-informes.sql) para Kysely.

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
};
