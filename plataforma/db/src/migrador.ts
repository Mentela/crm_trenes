// Migrador por esquema (ADR 0002; técnico 9.2.1 inc. 5: una base única donde cada módulo migra su esquema).
// Cada paquete trae `db/migraciones/NNNN-descripcion.sql`; cada archivo corre en su propia transacción con
// `search_path` en el esquema del paquete y queda registrado en `plataforma.migraciones` con su huella.
// Una migración aplicada es inmutable: si su archivo cambió o desapareció, el migrador no arranca.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";
import {
  AVISO_DE_MIGRACIONES_APLICADAS,
  otorgarLecturaDeExportacion,
  ROL_DE_EXPORTACION,
} from "./lecturaDeExportacion.ts";
import { FIRMA_DE_OTORGAMIENTOS, SQL_DE_LECTURA_DE_MIGRACIONES, SQL_DE_OTORGAMIENTOS } from "./otorgamientos.ts";

export type FuenteDeMigraciones = {
  /** Esquema donde corren las migraciones (minúsculas, dígitos y guiones bajos). */
  esquema: string;
  /** Carpeta con los archivos `NNNN-descripcion.sql`. */
  carpeta: string;
};

export type MigracionAplicada = { esquema: string; nombre: string; huella: string };

export class ErrorDeMigracion extends Error {
  constructor(mensaje: string, opciones?: { cause?: unknown }) {
    super(mensaje, opciones);
    this.name = "ErrorDeMigracion";
  }
}

const ESQUEMA_VALIDO = /^[a-z_][a-z0-9_]{0,62}$/;
const NOMBRE_VALIDO = /^\d{4}-[a-z0-9-]+\.sql$/;
/** Esquemas que no puede usar un paquete: el registro del migrador y los del sistema. */
const RESERVADOS = new Set(["plataforma", "public", "information_schema"]);
/** Clave del lock de sesión que serializa migradores que arrancan a la vez (API y worker). */
const CLAVE_DEL_LOCK = 2_026_112_602;

/** SHA-256 del contenido con fines de línea normalizados: un checkout con CRLF no cuenta como cambio. */
export function huellaDe(contenido: string): string {
  return createHash("sha256").update(contenido.replaceAll("\r\n", "\n")).digest("hex");
}

type Archivo = MigracionAplicada & { contenido: string };

function validarEsquema(esquema: string) {
  if (!ESQUEMA_VALIDO.test(esquema)) {
    throw new ErrorDeMigracion(`Esquema inválido "${esquema}": usá minúsculas, dígitos y guiones bajos`);
  }
  if (RESERVADOS.has(esquema) || esquema.startsWith("pg_")) {
    throw new ErrorDeMigracion(`El esquema "${esquema}" está reservado`);
  }
}

async function leerFuente({ esquema, carpeta }: FuenteDeMigraciones): Promise<Archivo[]> {
  validarEsquema(esquema);
  const nombres = (await readdir(carpeta)).filter((n) => n.endsWith(".sql")).sort();
  const archivos: Archivo[] = [];
  for (const nombre of nombres) {
    if (!NOMBRE_VALIDO.test(nombre)) {
      throw new ErrorDeMigracion(`${esquema}/${nombre}: el nombre tiene que ser NNNN-descripcion.sql`);
    }
    const contenido = await readFile(path.join(carpeta, nombre), "utf8");
    archivos.push({ esquema, nombre, huella: huellaDe(contenido), contenido });
  }
  return archivos;
}

const clave = (m: { esquema: string; nombre: string }) => `${m.esquema}/${m.nombre}`;

/** Compara lo registrado con los archivos: toda migración aplicada tiene que seguir igual. */
function verificarAplicadas(registradas: MigracionAplicada[], archivos: Map<string, Archivo>) {
  const problemas: string[] = [];
  for (const registrada of registradas) {
    const archivo = archivos.get(clave(registrada));
    if (!archivo) problemas.push(`${clave(registrada)} está aplicada pero su archivo no existe`);
    else if (archivo.huella !== registrada.huella) {
      problemas.push(`${clave(registrada)} cambió después de aplicarse; un cambio va en una migración nueva`);
    }
  }
  if (problemas.length) {
    throw new ErrorDeMigracion(`Migraciones aplicadas alteradas:\n${problemas.map((p) => `  - ${p}`).join("\n")}`);
  }
}

async function aplicar(cliente: pg.PoolClient, archivo: Archivo) {
  // El esquema ya pasó por validarEsquema: solo minúsculas, dígitos y guiones bajos.
  const esquema = `"${archivo.esquema}"`;
  try {
    await cliente.query("begin");
    await cliente.query(`create schema if not exists ${esquema}`);
    await cliente.query(`set local search_path to ${esquema}, public`);
    await cliente.query(archivo.contenido);
    await cliente.query("insert into plataforma.migraciones (esquema, nombre, huella) values ($1, $2, $3)", [
      archivo.esquema,
      archivo.nombre,
      archivo.huella,
    ]);
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    const motivo = error instanceof Error ? error.message : String(error);
    throw new ErrorDeMigracion(`${clave(archivo)} falló y se revirtió: ${motivo}`, { cause: error });
  }
}

type Plan = { archivos: Archivo[]; porClave: Map<string, Archivo>; esquemas: string[] };

async function planDe(fuentes: FuenteDeMigraciones[]): Promise<Plan> {
  const archivos = (await Promise.all(fuentes.map(leerFuente))).flat();
  return {
    archivos,
    porClave: new Map(archivos.map((a) => [clave(a), a])),
    esquemas: [...new Set(fuentes.map((f) => f.esquema))],
  };
}

async function registradasEn(cliente: pg.ClientBase, esquemas: string[]) {
  const { rows } = await cliente.query<MigracionAplicada>(
    "select esquema, nombre, huella from plataforma.migraciones where esquema = any($1) order by id",
    [esquemas],
  );
  return rows;
}

/** Las migraciones de `plan` que no figuran como aplicadas, después de verificar que las aplicadas no cambiaron. */
function faltantes({ archivos, porClave }: Plan, registradas: MigracionAplicada[]): Archivo[] {
  verificarAplicadas(registradas, porClave);
  const yaAplicadas = new Set(registradas.map(clave));
  return archivos.filter((a) => !yaAplicadas.has(clave(a)));
}

const sinContenido = ({ esquema, nombre, huella }: Archivo): MigracionAplicada => ({ esquema, nombre, huella });

const VERSION = /^\d{4}$/;
const versionDe = (nombre: string) => nombre.slice(0, 4);

/**
 * Qué archivos de `plan` entran con el tope por esquema `hasta`. Cada tope tiene que ser la versión de una migración
 * de ese esquema: un error de tipeo no puede migrar de más ni de menos sin avisar.
 */
function filtroDeTope(plan: Plan, hasta: Readonly<Record<string, string>>): (archivo: Archivo) => boolean {
  for (const [esquema, version] of Object.entries(hasta)) {
    const existe =
      VERSION.test(version) && plan.archivos.some((a) => a.esquema === esquema && versionDe(a.nombre) === version);
    if (!existe) {
      throw new ErrorDeMigracion(`${esquema}: el tope "${version}" no es la versión NNNN de una de sus migraciones`);
    }
  }
  // `Object.hasOwn`: un esquema que se llame como una propiedad heredada (`constructor`) no tiene tope.
  return (archivo) =>
    !Object.hasOwn(hasta, archivo.esquema) || versionDe(archivo.nombre) <= (hasta[archivo.esquema] ?? "");
}

/** Crea el registro de migraciones y los helpers de permisos (otorgamientos.ts) si todavía no existen. */
async function prepararRegistro(cliente: pg.PoolClient) {
  await cliente.query(`
    create schema if not exists plataforma;
    create table if not exists plataforma.migraciones (
      id bigint generated always as identity primary key,
      esquema text not null,
      nombre text not null,
      huella text not null,
      aplicada_en timestamptz not null default now(),
      unique (esquema, nombre)
    );`);
  const { rows } = await cliente.query<{ hay: boolean }>("select to_regprocedure($1) is not null as hay", [
    FIRMA_DE_OTORGAMIENTOS,
  ]);
  if (!rows[0]?.hay) await cliente.query(SQL_DE_OTORGAMIENTOS);
  await cliente.query(SQL_DE_LECTURA_DE_MIGRACIONES);
}

/**
 * Aplica, en el orden de `fuentes` y por nombre dentro de cada una, las migraciones que falten.
 * Antes verifica que ninguna migración ya aplicada de esos esquemas haya cambiado. Devuelve las que aplicó.
 * Después, en cada corrida, da lectura a crm_exportacion sobre esos esquemas si el rol existe (lecturaDeExportacion.ts).
 * Lo que ese paso saltea (objetos de un dueño que el migrador no puede asumir, T1-152) queda en el log con `avisar`;
 * si el paso falla, el error dice que las migraciones quedaron aplicadas.
 * El pool tiene que ser el del migrador (ADR 0011: `urlDeMigracion()`), dueño de los esquemas.
 */
export async function migrar(
  pool: pg.Pool,
  fuentes: FuenteDeMigraciones[],
  opciones: {
    avisar?: (aviso: string) => void;
    /**
     * Solo para pruebas (`BaseDePrueba.migrar`, T1-183): por esquema, la última versión (`NNNN`) a aplicar, inclusive.
     * Las aplicadas se verifican igual todas. El migrador de la API y el worker no lo pasan.
     */
    hasta?: Readonly<Record<string, string>>;
  } = {},
): Promise<MigracionAplicada[]> {
  const plan = await planDe(fuentes);
  const dentroDelTope = filtroDeTope(plan, opciones.hasta ?? {});

  const cliente = await pool.connect();
  try {
    await cliente.query("select pg_advisory_lock($1)", [CLAVE_DEL_LOCK]);
    try {
      await prepararRegistro(cliente);
      const aplicadas: MigracionAplicada[] = [];
      for (const archivo of faltantes(plan, await registradasEn(cliente, plan.esquemas)).filter(dentroDelTope)) {
        await aplicar(cliente, archivo);
        aplicadas.push(sinContenido(archivo));
      }
      await otorgarLecturaDeExportacion(cliente, plan.esquemas, ROL_DE_EXPORTACION, opciones.avisar).catch(
        (error: unknown) => {
          const motivo = error instanceof Error ? error.message : String(error);
          throw new ErrorDeMigracion(
            `La lectura de ${ROL_DE_EXPORTACION} no se otorgó: ${AVISO_DE_MIGRACIONES_APLICADAS}. Motivo: ${motivo}`,
            { cause: error },
          );
        },
      );
      return aplicadas;
    } finally {
      await cliente.query("select pg_advisory_unlock($1)", [CLAVE_DEL_LOCK]);
    }
  } finally {
    cliente.release();
  }
}

/**
 * Las migraciones de `fuentes` que faltan aplicar, sin aplicarlas ni crear nada: sirve con la credencial de la
 * aplicación (solo lee `plataforma.migraciones`). Falla, como `migrar`, si una aplicada cambió.
 */
export async function migracionesFaltantes(
  pool: pg.Pool,
  fuentes: FuenteDeMigraciones[],
): Promise<MigracionAplicada[]> {
  const plan = await planDe(fuentes);
  const cliente = await pool.connect();
  try {
    const { rows } = await cliente.query<{ hay: boolean }>(
      "select to_regclass('plataforma.migraciones') is not null as hay",
    );
    const registradas = rows[0]?.hay ? await registradasEn(cliente, plan.esquemas) : [];
    return faltantes(plan, registradas).map(sinContenido);
  } finally {
    cliente.release();
  }
}
