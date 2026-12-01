// Descubre las migraciones de todo el monorepo para `pnpm db:migrar` y el arranque de la API y el worker.
// Cada paquete de plataforma/* y modulos/* con `db/migraciones/` migra el esquema que lleva el nombre de su
// carpeta (modulos/material-rodante → material_rodante, igual que herramientas/lib.mjs). Un paquete se
// migra después de los paquetes @crm de los que depende, así puede referenciar sus tablas.
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";
import { type EntornoDeMigracion, urlDeMigracion } from "./credenciales.ts";
import {
  ErrorDeMigracion,
  type FuenteDeMigraciones,
  type MigracionAplicada,
  migracionesFaltantes,
  migrar,
} from "./migrador.ts";
import { crearPool } from "./pool.ts";

type Paquete = { nombre: string; dependencias: string[]; fuente?: FuenteDeMigraciones };

const GRUPOS = ["plataforma", "modulos"];

async function existe(ruta: string) {
  return stat(ruta).then(
    () => true,
    () => false,
  );
}

async function leerPaquetes(raiz: string): Promise<Paquete[]> {
  const paquetes: Paquete[] = [];
  for (const grupo of GRUPOS) {
    const dir = path.join(raiz, grupo);
    if (!(await existe(dir))) continue;
    for (const entrada of await readdir(dir, { withFileTypes: true })) {
      const carpeta = path.join(dir, entrada.name);
      const manifiesto = path.join(carpeta, "package.json");
      if (!entrada.isDirectory() || !(await existe(manifiesto))) continue;
      const json = JSON.parse(await readFile(manifiesto, "utf8")) as {
        name: string;
        dependencies?: Record<string, string>;
      };
      const migraciones = path.join(carpeta, "db", "migraciones");
      paquetes.push({
        nombre: json.name,
        dependencias: Object.keys(json.dependencies ?? {}).filter((d) => d.startsWith("@crm/")),
        ...((await existe(migraciones))
          ? { fuente: { esquema: entrada.name.replaceAll("-", "_"), carpeta: migraciones } }
          : {}),
      });
    }
  }
  return paquetes;
}

/** Fuentes de migraciones del monorepo, cada una después de las de sus dependencias (transitivas). */
export async function descubrirFuentes(raiz: string): Promise<FuenteDeMigraciones[]> {
  const paquetes = await leerPaquetes(raiz);
  const porNombre = new Map(paquetes.map((p) => [p.nombre, p]));
  const orden: FuenteDeMigraciones[] = [];
  const visitados = new Set<string>();

  const visitar = (paquete: Paquete) => {
    if (visitados.has(paquete.nombre)) return;
    visitados.add(paquete.nombre);
    for (const dependencia of [...paquete.dependencias].sort()) {
      const otro = porNombre.get(dependencia);
      if (otro) visitar(otro);
    }
    if (paquete.fuente) orden.push(paquete.fuente);
  };
  for (const paquete of [...paquetes].sort((a, b) => a.nombre.localeCompare(b.nombre))) visitar(paquete);

  const vistos = new Set<string>();
  for (const { esquema } of orden) {
    if (vistos.has(esquema)) throw new ErrorDeMigracion(`Dos paquetes migran el esquema "${esquema}"`);
    vistos.add(esquema);
  }
  return orden;
}

export type OpcionesDeMigracion = {
  /** De dónde leer `DATABASE_URL_MIGRACION`, `DATABASE_URL` y `NODE_ENV`; por defecto, `process.env`. */
  entorno?: EntornoDeMigracion;
  /**
   * Dónde avisar que se migra con `DATABASE_URL` por falta de la credencial del migrador, y qué objetos no recibieron
   * la lectura de exportación (T1-152). Por defecto, `console.warn`.
   */
  avisar?: (aviso: string) => void;
};

/**
 * Aplica las migraciones pendientes de todo el monorepo.
 * - `migrarMonorepo(raiz)`: con la credencial del migrador (`urlDeMigracion()`, ADR 0011). Es lo que usa `db:migrar`.
 * - `migrarMonorepo(pool, raiz)`: con un pool ya abierto, que tiene que ser el del migrador.
 */
export async function migrarMonorepo(raiz: string, opciones?: OpcionesDeMigracion): Promise<MigracionAplicada[]>;
export async function migrarMonorepo(pool: pg.Pool, raiz: string): Promise<MigracionAplicada[]>;
export async function migrarMonorepo(
  poolORaiz: pg.Pool | string,
  raizUOpciones: string | OpcionesDeMigracion = {},
): Promise<MigracionAplicada[]> {
  if (typeof poolORaiz !== "string") return migrar(poolORaiz, await descubrirFuentes(raizUOpciones as string));

  const { entorno, avisar } = raizUOpciones as OpcionesDeMigracion;
  const fuentes = await descubrirFuentes(poolORaiz);
  const pool = crearPool({ url: urlDeMigracion(entorno, avisar), max: 1 });
  try {
    return await migrar(pool, fuentes, { avisar });
  } finally {
    await pool.end();
  }
}

/** Las migraciones del monorepo que faltan aplicar, sin aplicarlas (el worker y la API, con la credencial de la aplicación). */
export async function migracionesPendientes(pool: pg.Pool, raiz: string): Promise<MigracionAplicada[]> {
  return migracionesFaltantes(pool, await descubrirFuentes(raiz));
}
