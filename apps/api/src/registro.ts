// Módulos que monta la API, uno por entrada: su nombre, el prefijo de sus rutas y la fábrica del plugin que exporta
// su `http/`, con los puertos que pide. Los puertos los arma composicion.ts (ADR 0009 §2), el único lugar que conoce
// la implementación de un módulo; acá solo se eligen los que recibe cada fábrica. Toda ruta declara
// `config.permiso` (ADR 0004) y queda bajo el prefijo de su módulo, o la API no arranca. Un módulo se monta una vez:
// sus tareas siguientes solo suman rutas a su plugin.
import { crearPluginDeAcceso } from "@crm/acceso/http";
import { crearPluginDeAmbiente } from "@crm/ambiente/http";
import type { Almacen } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import type { Kysely } from "@crm/db";
import { crearPluginDePeaje } from "@crm/peaje/http";
import type { ConsultasDeRed } from "@crm/red-ferroviaria/contratos";
import { crearPluginDeRedFerroviaria } from "@crm/red-ferroviaria/http";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import type { FastifyPluginAsync } from "fastify";
import type { ConcesionDeLaApi } from "./configuracionDeLosModulos.ts";

/**
 * Lo que la red ferroviaria toma de la concesión: la toma de posesión como fecha civil `AAAA-MM-DD` (clase meta de la
 * ficha, técnico 26.2.6) y la empresa concesionaria, responsable por defecto de cada km. composicion.ts la arma una vez
 * y la usa para el puerto y para el plugin, así las dos lecturas de la red coinciden.
 */
export type ConcesionDeLaRed = { tomaDePosesion: string; empresaConcesionaria: string };

/** Lo que el punto de composición pone a disposición de las fábricas. */
export type Puertos = {
  /** La base única, tipada con las tablas del módulo que la pide (todas comparten el pool de la API). */
  db<Tablas>(): Kysely<Tablas>;
  /** Almacén con bloqueo de objetos para las evidencias (`@crm/archivos`). */
  almacen: Almacen;
  concesion: ConcesionDeLaApi;
  concesionDeLaRed: ConcesionDeLaRed;
  /** Lecturas de la red ferroviaria (ADR 0009 §2): la implementación la arma composicion.ts. */
  consultasDeRed: ConsultasDeRed;
};

export type ModuloDeLaApi = {
  nombre: string;
  /** Toda ruta del módulo empieza con este prefijo. */
  prefijo: `/${string}`;
  plugin(puertos: Puertos): FastifyPluginAsync;
};

export const modulos: readonly ModuloDeLaApi[] = [
  {
    nombre: "red-ferroviaria",
    prefijo: "/red",
    plugin: ({ db, concesionDeLaRed }) => crearPluginDeRedFerroviaria({ db: db(), ...concesionDeLaRed }),
  },
  {
    nombre: "sucesos",
    prefijo: "/sucesos",
    plugin: ({ db, concesion, consultasDeRed }) => crearPluginDeSucesos({ db: db(), concesion, consultasDeRed }),
  },
  {
    nombre: "bienes",
    prefijo: "/bienes",
    plugin: ({ db, consultasDeRed }) => crearPluginDeBienes({ db: db(), consultasDeRed }),
  },
  {
    nombre: "ambiente",
    prefijo: "/ambiente",
    plugin: ({ db, almacen, concesion }) => crearPluginDeAmbiente({ db: db(), almacen, concesion }),
  },
  { nombre: "peaje", prefijo: "/peaje", plugin: ({ db }) => crearPluginDePeaje({ db: db() }) },
  {
    nombre: "acceso",
    prefijo: "/acceso",
    plugin: ({ db, concesion }) => crearPluginDeAcceso({ db: db(), concesion }),
  },
];
