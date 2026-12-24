// Configuración que el worker inyecta a los módulos desde su punto de composición (composicion.ts), solo del entorno
// (ADR 0008): los datos de la concesión que usan los relojes y avisos de sucesos, bienes, ambiente, STC y tráfico, y el almacén de
// evidencias que concilian las tareas (`@crm/archivos`, T1-207). Son las mismas variables que lee la API
// (`apps/api/src/configuracionDeLosModulos.ts`), y las ARCHIVOS_* tienen que valer lo mismo en las dos: con otro bucket o
// con más ARCHIVOS_RETENCION_DIAS que la API, la conciliación daría por fallida una foto que sí se subió. Va aparte de
// configuracion.ts porque es de los módulos, no del proceso; principal.ts nombra juntos los problemas de las dos.
import { type ConfiguracionArchivos, configuracionDesdeEntorno } from "@crm/archivos";
import { ErrorDeConfiguracion } from "./configuracion.ts";

/** Datos de la concesión que usan las tareas y los suscriptores de los módulos. */
export type ConcesionDelWorker = {
  /** Empresa de la concesionaria en la identidad (`empresa` del token). */
  empresa: string;
  /** Instante de la toma de posesión: desde ahí corren los relojes del contrato (p. ej. contrato 7.6.2). */
  tomaDePosesion: Date;
  /** `AAAA-MM-DD`: fin de la concesión, para la conservación de los registros (contrato 24.3.3). */
  finDeConcesion: string;
  /** Códigos de las líneas concesionadas: en cada una la concesionaria está obligada al PRE (contrato 7.6.2). */
  lineas: readonly string[];
  /**
   * `AAAA-MM-DD`: firma del contrato de concesión, desde la que corre la transición hasta la TdP (contrato 5.2.1) y el
   * reloj del informe conjunto de los bienes (REQ-BIE-003; contrato 5.2.1 inc. 1 y PBCG 3.2.2.2: 120 días).
   */
  firmaDelContrato: string;
};

export type ConfiguracionDeLosModulos = {
  concesion: ConcesionDelWorker;
  /** El almacén de evidencias, el mismo que usa la API. Obligatorio en producción. */
  archivos: ConfiguracionArchivos;
};

/** Valores de desarrollo, nunca de producción: la concesión de ejemplo que usan los tests de los módulos. */
const CONCESION_DE_DESARROLLO = {
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
};

/** El MinIO de `pnpm infra --profile archivos` (docker-compose.yml), como en la API; nunca en producción. */
const ARCHIVOS_DE_DESARROLLO = { ARCHIVOS_S3_ENDPOINT: "http://localhost:9000", ARCHIVOS_S3_BUCKET: "crm-evidencias" };
const CREDENCIALES_DE_DESARROLLO = {
  ARCHIVOS_S3_ACCESS_KEY_ID: "crm",
  ARCHIVOS_S3_SECRET_ACCESS_KEY: "crm-desarrollo",
};

/**
 * Fuera de producción, sin `CONCESION_FIRMA_DEL_CONTRATO`, la firma de desarrollo queda 120 días antes del día de la
 * TdP (la transición entera del contrato 5.2.1 inc. 1): 2026-11-01 con la TdP de desarrollo, y coherente también si
 * se cambia solo la TdP.
 */
const DIAS_DE_LA_TRANSICION_DE_DESARROLLO = 120;

/** Las tres líneas del pliego (Belgrano, San Martín y Urquiza), con los códigos de la red y del alcance. */
const LINEAS_DE_LA_CONCESION = ["belgrano", "san-martin", "urquiza"];

/** Sin valor por defecto en producción: una fecha de ejemplo ahí correría los relojes del contrato desde un día falso. */
const OBLIGATORIAS_EN_PRODUCCION = [
  "CONCESION_EMPRESA",
  "CONCESION_TOMA_DE_POSESION",
  "CONCESION_FIN",
  "CONCESION_FIRMA_DEL_CONTRATO",
  "ARCHIVOS_S3_BUCKET",
] as const;

const INSTANTE_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const CODIGO_DE_LINEA = /^[a-z][a-z0-9-]*$/;

/** Una fecha civil que existe (rechaza el 30 de febrero). */
function fechaValida(texto: string): boolean {
  const partes = FECHA.exec(texto);
  if (!partes) return false;
  const [anio, mes, dia] = partes.slice(1).map(Number) as [number, number, number];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

const vacia = (valor: string | undefined) => valor === undefined || valor === "";

/**
 * El tope con que la conciliación de los PDF del acta lee cada archivo (T1-218): `@crm/bienes/worker` todavía no lo
 * recibe y usa 50 MiB fijos. Con otro valor en la API, un PDF legítimo quedaría marcado `huella-distinta`, que es final.
 */
const TAMANO_MAXIMO_DE_LA_CONCILIACION_MB = 50;

/** La fecha civil `dias` días antes de `fecha` (las dos `AAAA-MM-DD`). */
function diasAntes(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(anio, mes - 1, dia - dias)).toISOString().slice(0, 10);
}

/** El almacén de evidencias, con la misma regla que la API. Los mensajes nombran la variable, nunca su valor. */
function leerArchivos(
  entorno: Record<string, string | undefined>,
  produccion: boolean,
  problemas: string[],
): ConfiguracionArchivos | undefined {
  // En producción, la falta del bucket ya la nombró OBLIGATORIAS_EN_PRODUCCION.
  if (produccion && vacia(entorno.ARCHIVOS_S3_BUCKET)) return undefined;
  const sinCredenciales = vacia(entorno.ARCHIVOS_S3_ACCESS_KEY_ID) && vacia(entorno.ARCHIVOS_S3_SECRET_ACCESS_KEY);
  const defectos = {
    ...(produccion ? {} : ARCHIVOS_DE_DESARROLLO),
    ...(produccion || !sinCredenciales ? {} : CREDENCIALES_DE_DESARROLLO),
  };
  const faltantes = Object.fromEntries(Object.entries(defectos).filter(([variable]) => vacia(entorno[variable])));
  try {
    return configuracionDesdeEntorno({ ...entorno, ...faltantes });
  } catch (error) {
    problemas.push(error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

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

  // Contrato 5.2.1: la transición corre desde la firma del contrato hasta la TdP; la firma no puede ser posterior.
  const firmaDelContrato = vacia(entorno.CONCESION_FIRMA_DEL_CONTRATO)
    ? produccion || !tdpValida
      ? undefined
      : diasAntes(textoTdp.slice(0, 10), DIAS_DE_LA_TRANSICION_DE_DESARROLLO)
    : entorno.CONCESION_FIRMA_DEL_CONTRATO;
  if (firmaDelContrato !== undefined && !fechaValida(firmaDelContrato)) {
    problemas.push("CONCESION_FIRMA_DEL_CONTRATO: tiene que ser una fecha AAAA-MM-DD");
  } else if (firmaDelContrato !== undefined && tdpValida && firmaDelContrato > textoTdp.slice(0, 10)) {
    problemas.push("CONCESION_FIRMA_DEL_CONTRATO: no puede ser posterior a la toma de posesión");
  }

  // Las líneas tienen valor por defecto también en producción: son las del pliego, no un dato de ejemplo.
  const lineas = vacia(entorno.CONCESION_LINEAS)
    ? LINEAS_DE_LA_CONCESION
    : (entorno.CONCESION_LINEAS ?? "")
        .split(",")
        .map((linea) => linea.trim())
        .filter(Boolean);
  if (!lineas.length || !lineas.every((linea) => CODIGO_DE_LINEA.test(linea))) {
    problemas.push("CONCESION_LINEAS: códigos de línea separados por coma (belgrano,san-martin,urquiza)");
  }

  const archivos = leerArchivos(entorno, produccion, problemas);
  if (archivos && archivos.tamanoMaximo !== TAMANO_MAXIMO_DE_LA_CONCILIACION_MB * 1024 * 1024) {
    problemas.push(
      `ARCHIVOS_TAMANO_MAXIMO_MB: por ahora tiene que ser ${TAMANO_MAXIMO_DE_LA_CONCILIACION_MB}, acá y en la API; ` +
        "la conciliación de los PDF del acta (bienes) usa ese tope fijo y con otro marcaría por error un PDF válido",
    );
  }

  if (problemas.length || !empresa || !tomaDePosesion || !finDeConcesion || !firmaDelContrato || !archivos) {
    throw new ErrorDeConfiguracion(problemas);
  }
  return {
    concesion: { empresa, tomaDePosesion, finDeConcesion, lineas: [...new Set(lineas)], firmaDelContrato },
    archivos,
  };
}
