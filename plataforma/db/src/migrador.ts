// Migrador por esquema (ADR 0002; técnico 9.2.1 inc. 5: una base única donde cada módulo migra su esquema).
// Cada paquete trae `db/migraciones/NNNN-descripcion.sql`; cada archivo corre en su propia transacción con
// `search_path` en el esquema del paquete y queda registrado en `plataforma.migraciones` con su huella.
// Una migración aplicada es inmutable: si su archivo cambió o desapareció, el migrador no arranca.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";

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

/**
 * Aplica, en el orden de `fuentes` y por nombre dentro de cada una, las migraciones que falten.
 * Antes verifica que ninguna migración ya aplicada de esos esquemas haya cambiado. Devuelve las que aplicó.
 */
export async function migrar(pool: pg.Pool, fuentes: FuenteDeMigraciones[]): Promise<MigracionAplicada[]> {
  const archivos = (await Promise.all(fuentes.map(leerFuente))).flat();
  const porClave = new Map(archivos.map((a) => [clave(a), a]));
  const esquemas = [...new Set(fuentes.map((f) => f.esquema))];

  const cliente = await pool.connect();
  try {
    await cliente.query("select pg_advisory_lock($1)", [CLAVE_DEL_LOCK]);
    try {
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
      const { rows: registradas } = await cliente.query<MigracionAplicada>(
        "select esquema, nombre, huella from plataforma.migraciones where esquema = any($1) order by id",
        [esquemas],
      );
      verificarAplicadas(registradas, porClave);

      const yaAplicadas = new Set(registradas.map(clave));
      const aplicadas: MigracionAplicada[] = [];
      for (const archivo of archivos) {
        if (yaAplicadas.has(clave(archivo))) continue;
        await aplicar(cliente, archivo);
        aplicadas.push({ esquema: archivo.esquema, nombre: archivo.nombre, huella: archivo.huella });
      }
      return aplicadas;
    } finally {
      await cliente.query("select pg_advisory_unlock($1)", [CLAVE_DEL_LOCK]);
    }
  } finally {
    cliente.release();
  }
}
