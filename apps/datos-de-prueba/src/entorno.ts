// Las condiciones del entorno para cargar datos de prueba (T1-375). Lo cargado va a la auditoría encadenada y a un
// almacén COMPLIANCE, de donde ya no se borra: solo listas blancas, y ninguna variable ni opción las saltea. Todas se
// controlan antes de abrir una conexión; las que dependen de la base (la marca, el rol, el STC) están en base.ts.
import { type ConfiguracionArchivos, configuracionDesdeEntorno } from "@crm/archivos";

/** Se negó a cargar: no escribió nada en ninguna parte. */
export class NegativaDeCarga extends Error {
  constructor(public readonly motivos: string[]) {
    super(`No se cargan datos de prueba (no se escribió nada):\n${motivos.map((m) => `  - ${m}`).join("\n")}`);
    this.name = "NegativaDeCarga";
  }
}

export type EntornoDeCarga = {
  /** La credencial de la aplicación (crm_app, ADR 0011): con ella se carga todo. */
  urlApp: string;
  /** La del migrador: solo la marca y las migraciones. */
  urlMigracion: string;
  baseDeDatos: string;
  archivos: ConfiguracionArchivos;
  concesion: { empresa: string; tomaDePosesion: Date; finDeConcesion: string };
};

/**
 * Lo de `pnpm infra` (docker-compose.yml e infra/postgres) y la concesión de desarrollo de `apps/api`. El bucket no es
 * el `crm-evidencias` de `apps/api`: los datos de prueba tienen el suyo.
 */
const VALORES_LOCALES = {
  DATABASE_URL: "postgres://crm_app:crm_app@localhost:5432/crm",
  DATABASE_URL_MIGRACION: "postgres://crm_migrador:crm_migrador@localhost:5432/crm",
  OIDC_EMISOR: "http://localhost:8080/realms/crm",
  ARCHIVOS_S3_ENDPOINT: "http://localhost:9000",
  ARCHIVOS_S3_BUCKET: "crm-pruebas-datos",
  // Lo mínimo: los PDF de prueba quedan retenidos en COMPLIANCE y nadie los puede borrar antes.
  ARCHIVOS_RETENCION_DIAS: "1",
  CONCESION_EMPRESA: "concesionaria",
  CONCESION_TOMA_DE_POSESION: "2027-03-01T00:00:00-03:00",
  CONCESION_FIN: "2077-02-28",
};
const CREDENCIALES_LOCALES = { ARCHIVOS_S3_ACCESS_KEY_ID: "crm", ARCHIVOS_S3_SECRET_ACCESS_KEY: "crm-desarrollo" };

const ENTORNOS = ["development", "test"];
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
const NOMBRE_DE_BASE = /^crm(_[a-z0-9_]+)?$/;
const NOMBRE_DE_BUCKET = /^crm-pruebas(-[a-z0-9]+)+$/;
/** El usuario del S3 que levantan los tests (`@crm/archivos/pruebas`), con una clave distinta en cada corrida. */
const USUARIO_DEL_S3_DE_LOS_TESTS = "crm-pruebas";
const RETENCION_MAXIMA_DIAS = 7;
const PUERTO_DE_POSTGRES = "5432";

function urlDe(texto: string): URL | null {
  try {
    return new URL(texto);
  } catch {
    return null;
  }
}

/**
 * Los motivos por los que esa cadena de conexión no se admite. `pg` conecta al `host` de la query aunque la URL diga
 * localhost: se rechaza todo parámetro, salvo un único `host` que sea la ruta de un socket unix.
 */
function motivosDeLaBase(url: URL | null): string[] {
  if (!url || !/^postgres(ql)?:$/.test(url.protocol)) return ["tiene que ser una URL postgres://"];
  const motivos: string[] = [];
  const parametros = [...url.searchParams];
  const soloUnSocket = parametros.length === 1 && parametros[0]?.[0] === "host" && parametros[0][1].startsWith("/");
  if (!LOOPBACK.includes(url.hostname) || (parametros.length > 0 && !soloUnSocket)) {
    motivos.push("la base tiene que escuchar en loopback o en un socket unix (?host=/ruta), sin otros parámetros");
  }
  if (!NOMBRE_DE_BASE.test(url.pathname.slice(1))) motivos.push("la base se tiene que llamar crm o crm_*");
  return motivos;
}

/** Con el puerto siempre escrito: si la URL no lo trae, `pg` usa antes PGPORT que 5432, y puede ser otro servidor. */
function conPuerto(url: URL | null): URL | null {
  if (url && !url.port) url.port = PUERTO_DE_POSTGRES;
  return url;
}

const servidorYBase = (url: URL) => `${url.host}${url.pathname}${url.search}`;

const enLoopback = (texto: string) => {
  const url = urlDe(texto);
  return url !== null && /^https?:$/.test(url.protocol) && LOOPBACK.includes(url.hostname);
};

/**
 * Los motivos por los que ese almacén no se admite. Un túnel muestra el de producción en loopback y no hay marca que lo
 * distinga: el bucket, las credenciales y la retención también son listas blancas. Los PDF van en COMPLIANCE.
 */
function motivosDelAlmacen(almacen: Record<string, string | undefined>): string[] {
  const motivos: string[] = [];
  if (!enLoopback(almacen.ARCHIVOS_S3_ENDPOINT ?? "")) {
    motivos.push("ARCHIVOS_S3_ENDPOINT: el almacén tiene que estar en loopback");
  }
  if (!NOMBRE_DE_BUCKET.test(almacen.ARCHIVOS_S3_BUCKET ?? "")) {
    motivos.push("ARCHIVOS_S3_BUCKET: el bucket se tiene que llamar crm-pruebas-*");
  }
  const { ARCHIVOS_S3_ACCESS_KEY_ID: usuario, ARCHIVOS_S3_SECRET_ACCESS_KEY: clave } = almacen;
  const locales =
    usuario === CREDENCIALES_LOCALES.ARCHIVOS_S3_ACCESS_KEY_ID &&
    clave === CREDENCIALES_LOCALES.ARCHIVOS_S3_SECRET_ACCESS_KEY;
  const deLosTests = almacen.NODE_ENV === "test" && usuario === USUARIO_DEL_S3_DE_LOS_TESTS && Boolean(clave);
  if (!locales && !deLosTests) {
    motivos.push(
      "ARCHIVOS_S3_ACCESS_KEY_ID y ARCHIVOS_S3_SECRET_ACCESS_KEY: tienen que ser las del MinIO de docker-compose",
    );
  }
  const dias = Number(almacen.ARCHIVOS_RETENCION_DIAS);
  if (!Number.isInteger(dias) || dias < 1 || dias > RETENCION_MAXIMA_DIAS) {
    motivos.push(`ARCHIVOS_RETENCION_DIAS: tiene que ser de 1 a ${RETENCION_MAXIMA_DIAS}`);
  }
  return motivos;
}

/** Lee y controla el entorno. Lanza `NegativaDeCarga` con todos los motivos juntos, sin mostrar ninguna clave. */
export function leerEntorno(entorno: Record<string, string | undefined>): EntornoDeCarga {
  const valor = (variable: keyof typeof VALORES_LOCALES) => entorno[variable] || VALORES_LOCALES[variable];
  const motivos: string[] = [];

  if (!ENTORNOS.includes(entorno.NODE_ENV ?? "")) {
    motivos.push(`NODE_ENV: tiene que ser ${ENTORNOS.join(" o ")} (sin definir también se niega)`);
  }
  const app = conPuerto(urlDe(valor("DATABASE_URL")));
  const migracion = conPuerto(urlDe(valor("DATABASE_URL_MIGRACION")));
  const deLaApp = motivosDeLaBase(app);
  const deLaMigracion = motivosDeLaBase(migracion);
  motivos.push(...deLaApp.map((m) => `DATABASE_URL: ${m}`));
  motivos.push(...deLaMigracion.map((m) => `DATABASE_URL_MIGRACION: ${m}`));
  if (app && migracion && !deLaApp.length && !deLaMigracion.length && servidorYBase(app) !== servidorYBase(migracion)) {
    motivos.push("DATABASE_URL y DATABASE_URL_MIGRACION: tienen que ser la misma base del mismo servidor");
  }
  const sinCredenciales = !entorno.ARCHIVOS_S3_ACCESS_KEY_ID && !entorno.ARCHIVOS_S3_SECRET_ACCESS_KEY;
  const delAlmacen = {
    ...entorno,
    ...(sinCredenciales ? CREDENCIALES_LOCALES : {}),
    ARCHIVOS_S3_ENDPOINT: valor("ARCHIVOS_S3_ENDPOINT"),
    ARCHIVOS_S3_BUCKET: valor("ARCHIVOS_S3_BUCKET"),
    ARCHIVOS_RETENCION_DIAS: valor("ARCHIVOS_RETENCION_DIAS"),
  };
  motivos.push(...motivosDelAlmacen(delAlmacen));
  if (!enLoopback(valor("OIDC_EMISOR"))) motivos.push("OIDC_EMISOR: Keycloak tiene que estar en loopback");

  const tomaDePosesion = new Date(valor("CONCESION_TOMA_DE_POSESION"));
  if (Number.isNaN(tomaDePosesion.getTime())) motivos.push("CONCESION_TOMA_DE_POSESION: no es una fecha válida");
  if (motivos.length || !app || !migracion) throw new NegativaDeCarga(motivos);

  return {
    urlApp: app.toString(),
    urlMigracion: migracion.toString(),
    baseDeDatos: app.pathname.slice(1),
    archivos: configuracionDesdeEntorno(delAlmacen),
    concesion: { empresa: valor("CONCESION_EMPRESA"), tomaDePosesion, finDeConcesion: valor("CONCESION_FIN") },
  };
}
