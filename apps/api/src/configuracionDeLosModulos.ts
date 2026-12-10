// Configuración que la API inyecta a los módulos desde su punto de composición (composicion.ts), solo del entorno
// (ADR 0008): los datos de la concesión que usan sus reglas, el almacén de evidencias (`@crm/archivos`) y el de
// exportaciones (T1-125; la descarga de la exportación completa, T1-61), en el mismo bucket. Va aparte
// de configuracion.ts porque es de los módulos, no del proceso HTTP; el arranque junta los problemas de las dos.
import {
  type ConfiguracionArchivos,
  type ConfiguracionExportaciones,
  configuracionDeExportacionesDesdeEntorno,
  configuracionDesdeEntorno,
} from "@crm/archivos";
import { ErrorDeConfiguracion } from "./configuracion.ts";

/** Datos de la concesión que usan las reglas de los módulos (sucesos, ambiente y acceso). */
export type ConcesionDeLaApi = {
  /** Empresa de la concesionaria en la identidad (`empresa` del token). */
  empresa: string;
  /** Instante de la toma de posesión: desde ahí corren los relojes del contrato (p. ej. contrato 7.6.2). */
  tomaDePosesion: Date;
  /** `AAAA-MM-DD`: fin de la concesión, para la conservación de los registros (contrato 24.3.3). */
  finDeConcesion: string;
};

export type ConfiguracionDeLosModulos = {
  concesion: ConcesionDeLaApi;
  archivos: ConfiguracionArchivos;
  /**
   * El almacén de exportaciones (ADR 0015, técnico 9.2.6): el bucket de `archivos`, el vencimiento
   * (ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS) y la clave de KMS (ARCHIVOS_S3_KMS_KEY_ID). Obligatorio en producción,
   * como el bucket: sin él la API no arranca, porque la descarga de la exportación completa lo necesita.
   */
  exportaciones: ConfiguracionExportaciones;
};

/**
 * Valores de desarrollo, nunca de producción: la concesión de ejemplo que usan los tests de los módulos y el MinIO
 * de `pnpm infra --profile archivos` (docker-compose.yml).
 */
const CONCESION_DE_DESARROLLO = {
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
};
const ARCHIVOS_DE_DESARROLLO = { ARCHIVOS_S3_ENDPOINT: "http://localhost:9000", ARCHIVOS_S3_BUCKET: "crm-evidencias" };
const CREDENCIALES_DE_DESARROLLO = {
  ARCHIVOS_S3_ACCESS_KEY_ID: "crm",
  ARCHIVOS_S3_SECRET_ACCESS_KEY: "crm-desarrollo",
};

/** Sin valor por defecto en producción: la concesión de ejemplo o el MinIO local ahí serían datos falsos. */
const OBLIGATORIAS_EN_PRODUCCION = [
  "CONCESION_EMPRESA",
  "CONCESION_TOMA_DE_POSESION",
  "CONCESION_FIN",
  "ARCHIVOS_S3_BUCKET",
] as const;

const INSTANTE_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Una fecha civil que existe (rechaza el 30 de febrero). */
function fechaValida(texto: string): boolean {
  const partes = FECHA.exec(texto);
  if (!partes) return false;
  const [anio, mes, dia] = partes.slice(1).map(Number) as [number, number, number];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

const vacia = (valor: string | undefined) => valor === undefined || valor === "";

export function leerConfiguracionDeLosModulos(entorno: Record<string, string | undefined>): ConfiguracionDeLosModulos {
  const produccion = entorno.NODE_ENV === "production";
  const problemas: string[] = [];

  if (produccion) {
    for (const variable of OBLIGATORIAS_EN_PRODUCCION) {
      if (vacia(entorno[variable])) problemas.push(`${variable}: obligatoria en producción`);
    }
  }
  const valor = (variable: keyof typeof CONCESION_DE_DESARROLLO) =>
    vacia(entorno[variable]) ? (produccion ? undefined : CONCESION_DE_DESARROLLO[variable]) : entorno[variable];

  const empresa = valor("CONCESION_EMPRESA");
  if (empresa !== undefined && !/^\S+$/.test(empresa)) problemas.push("CONCESION_EMPRESA: no puede tener espacios");

  const textoTdp = valor("CONCESION_TOMA_DE_POSESION");
  const tomaDePosesion = textoTdp === undefined ? undefined : new Date(textoTdp);
  const tdpValida = textoTdp !== undefined && INSTANTE_CON_ZONA.test(textoTdp) && fechaValida(textoTdp.slice(0, 10));
  if (textoTdp !== undefined && (!tdpValida || Number.isNaN(tomaDePosesion?.getTime()))) {
    problemas.push(
      "CONCESION_TOMA_DE_POSESION: tiene que ser una fecha y hora ISO 8601 con zona horaria (2027-03-01T00:00:00-03:00)",
    );
  }

  const finDeConcesion = valor("CONCESION_FIN");
  if (finDeConcesion !== undefined && !fechaValida(finDeConcesion)) {
    problemas.push("CONCESION_FIN: tiene que ser una fecha AAAA-MM-DD");
  } else if (finDeConcesion !== undefined && tdpValida && finDeConcesion <= textoTdp.slice(0, 10)) {
    problemas.push("CONCESION_FIN: tiene que ser posterior a la toma de posesión");
  }

  let archivos: ConfiguracionArchivos | undefined;
  let exportaciones: ConfiguracionExportaciones | undefined;
  if (!produccion || !vacia(entorno.ARCHIVOS_S3_BUCKET)) {
    const sinCredenciales = vacia(entorno.ARCHIVOS_S3_ACCESS_KEY_ID) && vacia(entorno.ARCHIVOS_S3_SECRET_ACCESS_KEY);
    const conDefectos = (defectos: Record<string, string>) =>
      Object.fromEntries(Object.entries(defectos).filter(([variable]) => vacia(entorno[variable])));
    try {
      // `configuracionDesdeEntorno` nombra la variable sin su valor: el mensaje no muestra las credenciales.
      archivos = configuracionDesdeEntorno({
        ...entorno,
        ...(produccion ? {} : conDefectos(ARCHIVOS_DE_DESARROLLO)),
        ...(produccion || !sinCredenciales ? {} : CREDENCIALES_DE_DESARROLLO),
      });
    } catch (error) {
      problemas.push(error instanceof Error ? error.message : String(error));
    }
    try {
      exportaciones = configuracionDeExportacionesDesdeEntorno(entorno);
    } catch (error) {
      problemas.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (problemas.length || !empresa || !tomaDePosesion || !finDeConcesion || !archivos || !exportaciones) {
    throw new ErrorDeConfiguracion(problemas);
  }
  return { concesion: { empresa, tomaDePosesion, finDeConcesion }, archivos, exportaciones };
}
