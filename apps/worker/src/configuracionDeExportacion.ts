// Configuración del trabajo `exportacion.completa` (ADR 0015 y 0016; T1-126), solo del entorno (ADR 0008):
//  - DATABASE_URL_EXPORTACION: la credencial de `crm_exportacion`, que solo lee (ADR 0015). Obligatoria en producción.
//  - El almacén de exportaciones de @crm/archivos (T1-125): ARCHIVOS_S3_* y ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS.
//    ARCHIVOS_S3_BUCKET es obligatoria en producción.
// Fuera de producción, sin alguna de las dos, el trabajo no se registra y el worker lo avisa en el log al arrancar.
// Crear el rol y estas variables en `infra/`, `docker-compose.yml` y CI lo hace una persona (plan/decisiones.md).
import {
  type ConfiguracionArchivos,
  type ConfiguracionExportaciones,
  configuracionDeExportacionesDesdeEntorno,
  configuracionDesdeEntorno,
} from "@crm/archivos";
import { ErrorDeConfiguracion } from "./configuracion.ts";

export type ConfiguracionDeExportacion = {
  /** DATABASE_URL_EXPORTACION: con ella se lee la base, nunca se escribe. */
  databaseUrl: string;
  archivos: ConfiguracionArchivos;
  exportaciones: ConfiguracionExportaciones;
};

export type LecturaDeExportacion = {
  /** `null` si fuera de producción falta lo necesario: el trabajo no se registra. */
  exportacion: ConfiguracionDeExportacion | null;
  /** Lo que el worker avisa en el log al arrancar. */
  avisos: string[];
};

const URL_POSTGRES = /^postgres(ql)?:\/\/[^\s]+$/;

export const AVISO_SIN_EXPORTACION =
  "exportacion.completa no se registra: faltan DATABASE_URL_EXPORTACION o ARCHIVOS_S3_BUCKET (obligatorias en producción, ADR 0015)";

export function leerConfiguracionDeExportacion(entorno: Record<string, string | undefined>): LecturaDeExportacion {
  const produccion = entorno.NODE_ENV === "production";
  const problemas: string[] = [];

  const databaseUrl = entorno.DATABASE_URL_EXPORTACION || undefined;
  if (!databaseUrl) {
    if (produccion)
      problemas.push("DATABASE_URL_EXPORTACION: obligatoria en producción (exportación completa, ADR 0015)");
  } else if (!URL_POSTGRES.test(databaseUrl)) {
    problemas.push("DATABASE_URL_EXPORTACION: tiene que ser una URL postgres:// o postgresql://");
  }

  let archivos: ConfiguracionArchivos | undefined;
  let exportaciones: ConfiguracionExportaciones | undefined;
  if (!entorno.ARCHIVOS_S3_BUCKET) {
    if (produccion) problemas.push("ARCHIVOS_S3_BUCKET: obligatoria en producción (exportación completa, ADR 0015)");
  } else {
    // Los mensajes de @crm/archivos nombran la variable y nunca su valor.
    try {
      archivos = configuracionDesdeEntorno(entorno);
      exportaciones = configuracionDeExportacionesDesdeEntorno(entorno);
    } catch (error) {
      problemas.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (problemas.length) throw new ErrorDeConfiguracion(problemas);
  if (!databaseUrl || !archivos || !exportaciones) return { exportacion: null, avisos: [AVISO_SIN_EXPORTACION] };
  return { exportacion: { databaseUrl, archivos, exportaciones }, avisos: [] };
}
