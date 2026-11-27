// Credencial del migrador (ADR 0011): las migraciones corren como crm_migrador, dueño de los esquemas, con
// DATABASE_URL_MIGRACION. La aplicación (DATABASE_URL, crm_app) no tiene DDL: si migrara con ella en producción,
// fallaría a mitad o, peor, volvería a ser dueña de las tablas que la auditoría tiene que proteger (ARO art. 6).
import { ErrorDeMigracion } from "./migrador.ts";

export type EntornoDeMigracion = {
  DATABASE_URL?: string | undefined;
  DATABASE_URL_MIGRACION?: string | undefined;
  NODE_ENV?: string | undefined;
};

/**
 * Cadena de conexión con la que se migra: `DATABASE_URL_MIGRACION`. Sin ella, en desarrollo y tests cae a
 * `DATABASE_URL` y lo avisa (todavía hay entornos con un solo rol); en producción se niega a migrar.
 */
export function urlDeMigracion(
  entorno: EntornoDeMigracion = process.env,
  avisar: (aviso: string) => void = console.warn,
): string {
  if (entorno.DATABASE_URL_MIGRACION) return entorno.DATABASE_URL_MIGRACION;
  if (entorno.NODE_ENV === "production") {
    throw new ErrorDeMigracion(
      "Falta DATABASE_URL_MIGRACION: en producción no se migra con la credencial de la aplicación (ADR 0011)",
    );
  }
  if (!entorno.DATABASE_URL) throw new ErrorDeMigracion("Falta DATABASE_URL_MIGRACION (o DATABASE_URL en desarrollo)");
  avisar("Aviso: falta DATABASE_URL_MIGRACION; se migra con DATABASE_URL (solo en desarrollo y tests, ADR 0011)");
  return entorno.DATABASE_URL;
}
