// Base efímera por archivo de test (ADR 0002 y 0006: integración contra PostgreSQL + PostGIS real, nunca mocks).
// Se crea dentro del PostgreSQL de `docker compose` (o del servicio de CI) a partir de DATABASE_URL, con un
// nombre único, así los archivos de test corren en paralelo sin pisarse. Se clona de una plantilla que ya trae
// PostGIS (plantilla.ts, T0-16), preparada una vez por servidor y recordada por proceso. Uso típico:
//
//   let base: BaseDePrueba;
//   beforeAll(async () => { base = await crearBaseDePrueba(); await base.migrar(fuentes); });
//   afterAll(() => base?.cerrar());
//
// Roles separados (ADR 0011, T0-40): la base asegura en el servidor crm_migrador, crm_app, crm_auditoria y
// crm_exportacion (ADR 0015) y crm_worker (ADR 0018; rolesDePrueba.ts). `base.migrar()` migra como crm_migrador y `base.poolApp` atiende como crm_app; `base.pool`
// sigue siendo el rol administrador de DATABASE_URL, para preparar datos o inspeccionar el catálogo.
//
// Nombre: `crm_prueba_<segundos-unix>_<16 hex>` (T1-336). La hora de creación va en el nombre para que la corrida
// siguiente pueda borrar las bases que dejó una corrida cortada: una vez por proceso, antes de crear la primera base,
// `limpiarBasesHuerfanas` (limpieza.ts) borra las `crm_prueba_…` y `crm_plantilla_test_…` con hora de hace más de
// 2 h y sin conexiones. Las que no tienen hora en el nombre (de antes de T1-336) no se tocan; cómo borrarlas a mano
// está en limpieza.ts.
import type { Kysely } from "kysely";
import pg from "pg";
import { limpiarBasesHuerfanas, nombreDePrueba } from "./limpieza.ts";
import { type FuenteDeMigraciones, type MigracionAplicada, migrar } from "./migrador.ts";
import { migrarMonorepo } from "./monorepo.ts";
import { crearBaseDesdePlantilla, PLANTILLA_DE_PRUEBAS, prepararPlantilla } from "./plantilla.ts";
import { crearDb } from "./pool.ts";
import {
  asegurarRolesDePrueba,
  type ClavesDePrueba,
  clavesDePrueba,
  ROLES,
  type RolesDeBase,
  sqlDePermisosDeBase,
  urlComo,
} from "./rolesDePrueba.ts";

export { asegurarRolesDePrueba, type ClavesDePrueba, clavesDePrueba, limpiarBasesHuerfanas, ROLES, type RolesDeBase };

/** Una fuente de migraciones con un tope opcional: `hasta: "0002"` aplica hasta la 0002 inclusive (T1-183). */
export type FuenteDePrueba = FuenteDeMigraciones & { hasta?: string };

export type BaseDePrueba<Esquema = Record<string, never>> = {
  /** Nombre de la base creada. */
  nombre: string;
  /** Cadena de conexión a la base efímera (para procesos hijos o para crear otro pool). */
  url: string;
  /** Pool con el rol administrador de DATABASE_URL (dueño de la base). */
  pool: pg.Pool;
  db: Kysely<Esquema>;
  /** Cadena de conexión como crm_migrador. */
  urlMigrador: string;
  /** Cadena de conexión como crm_app. */
  urlApp: string;
  /** Cadena de conexión como crm_exportacion (solo lectura, ADR 0015). */
  urlExportacion: string;
  /** Cadena de conexión como crm_worker (miembro de crm_app con herencia y sin SET, ADR 0018). */
  urlWorker: string;
  /** Pool conectado como crm_app: solo el DML que las migraciones le otorgaron. */
  poolApp: pg.Pool;
  dbApp: Kysely<Esquema>;
  /**
   * Aplica migraciones como crm_migrador: las de `fuentes`, o las de todo el monorepo con raíz en `raiz`. Una fuente
   * con `hasta` se migra hasta esa versión inclusive; una llamada siguiente sin tope aplica el resto.
   */
  migrar(fuentesORaiz: FuenteDePrueba[] | string): Promise<MigracionAplicada[]>;
  /** Cierra las conexiones y borra la base. */
  cerrar(): Promise<void>;
};

const sinTope = ({ esquema, carpeta }: FuenteDePrueba): FuenteDeMigraciones => ({ esquema, carpeta });

function topesDe(fuentes: FuenteDePrueba[]): Record<string, string> {
  const topes: Record<string, string> = {};
  for (const { esquema, hasta } of fuentes) if (hasta !== undefined) topes[esquema] = hasta;
  return topes;
}

async function comoAdministrador(url: string, sentencia: string) {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(sentencia);
  } finally {
    await cliente.end();
  }
}

/**
 * Lo que se prepara una sola vez por servidor (la plantilla, los roles) se recuerda por proceso: solo la primera base
 * paga la preparación. Si falló, la próxima llamada lo vuelve a intentar en lugar de heredar el error.
 */
const preparados = new Map<string, Promise<unknown>>();

function unaVez(clave: string, preparar: () => Promise<unknown>) {
  let listo = preparados.get(clave);
  if (!listo) {
    listo = preparar();
    listo.catch(() => preparados.delete(clave));
    preparados.set(clave, listo);
  }
  return listo;
}

/**
 * Limpia las bases de prueba huérfanas del servidor de `urlBase` una sola vez por proceso. Nunca falla: un error se
 * avisa y la corrida sigue (la limpieza es un favor al servidor compartido, no una condición para testear).
 */
export function limpiarUnaVezPorProceso(
  urlBase: string,
  limpiar: (urlBase: string) => Promise<unknown> = limpiarBasesHuerfanas,
  avisar: (mensaje: string) => void = console.warn,
) {
  return unaVez(`limpieza#${urlBase}`, () =>
    limpiar(urlBase).catch((error: unknown) =>
      avisar(`No se pudieron limpiar las bases de prueba huérfanas: ${(error as Error).message}`),
    ),
  );
}

export async function crearBaseDePrueba<Esquema = Record<string, never>>(
  opciones: {
    urlBase?: string;
    /** Base plantilla con PostGIS; por defecto, crm_plantilla_pruebas. */
    plantilla?: string;
  } = {},
): Promise<BaseDePrueba<Esquema>> {
  const urlBase = opciones.urlBase ?? process.env.DATABASE_URL;
  if (!urlBase) throw new Error("Falta DATABASE_URL: levantá la base con `pnpm infra`");
  const plantilla = opciones.plantilla ?? PLANTILLA_DE_PRUEBAS;

  // Solo minúsculas, dígitos y guiones bajos: se puede interpolar como identificador sin riesgo.
  const nombre = nombreDePrueba("crm_prueba_", 8);
  const url = new URL(urlBase);
  await Promise.all([
    limpiarUnaVezPorProceso(urlBase),
    unaVez(`plantilla#${urlBase}#${plantilla}`, () => prepararPlantilla(urlBase, plantilla)),
    unaVez(`roles#${urlBase}`, () => asegurarRolesDePrueba(urlBase, ROLES)),
  ]);
  await crearBaseDesdePlantilla(urlBase, nombre, plantilla);
  await comoAdministrador(urlBase, sqlDePermisosDeBase(nombre));
  url.pathname = `/${nombre}`;

  const claves = clavesDePrueba();
  const urlMigrador = urlComo(urlBase, ROLES.migrador, claves.migrador, nombre);
  const urlApp = urlComo(urlBase, ROLES.app, claves.app, nombre);
  const urlExportacion = urlComo(urlBase, ROLES.exportacion, claves.exportacion, nombre);
  const urlWorker = urlComo(urlBase, ROLES.worker, claves.worker, nombre);
  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
  const poolApp = new pg.Pool({ connectionString: urlApp, max: 5 });
  return {
    nombre,
    url: url.toString(),
    pool,
    db: crearDb<Esquema>(pool),
    urlMigrador,
    urlApp,
    urlExportacion,
    urlWorker,
    poolApp,
    dbApp: crearDb<Esquema>(poolApp),
    async migrar(fuentesORaiz) {
      const poolMigrador = new pg.Pool({ connectionString: urlMigrador, max: 1 });
      try {
        return typeof fuentesORaiz === "string"
          ? await migrarMonorepo(poolMigrador, fuentesORaiz)
          : await migrar(poolMigrador, fuentesORaiz.map(sinTope), { hasta: topesDe(fuentesORaiz) });
      } finally {
        await poolMigrador.end();
      }
    },
    async cerrar() {
      // `db.destroy()` solo cierra el pool si Kysely llegó a usarlo; se cierran los pools directo.
      await Promise.all([pool.end(), poolApp.end()]);
      // Sin `with (force)`: mataría conexiones que el pool todavía está cerrando y el cliente lanzaría un
      // error no capturado. PostgreSQL espera hasta 5 s a que se vayan; si alguna sigue, falla con 55006.
      await comoAdministrador(urlBase, `drop database if exists "${nombre}"`);
    },
  };
}
