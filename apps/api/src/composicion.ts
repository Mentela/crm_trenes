// Punto de composición de la API (ADR 0009 §2): el único lugar que arma las dependencias entre módulos. Crea la
// implementación de cada puerto de consulta (por ahora `crearConsultasDeRed()` de red ferroviaria), el almacén y la
// base tipada por módulo, y se los pasa a las fábricas de registro.ts. Un módulo nunca recibe la implementación de
// otro salvo por el puerto inyectado acá. La red recibe de la concesión la toma de posesión (para la clase meta,
// técnico 26.2.6) y la empresa concesionaria (responsable por defecto de cada km), la misma que le pasa el worker.
import { crearAlmacen } from "@crm/archivos";
import { crearDb } from "@crm/db";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import type { FastifyPluginAsync } from "fastify";
import type { ConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { type ConcesionDeLaRed, type ModuloDeLaApi, modulos, type Puertos } from "./registro.ts";

/** La zona de los plazos del contrato: la toma de posesión es un día de la Argentina, no de UTC. */
const ZONA_DE_LA_CONCESION = "America/Argentina/Buenos_Aires";
const FECHA_CIVIL = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA_DE_LA_CONCESION,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * El día (`AAAA-MM-DD`) de la toma de posesión en la Argentina. La configuración la da como instante con zona; la red
 * cuenta el plazo de la clase exigida en fechas civiles (técnico 26.2.6: dos años desde la TdP), y la fecha UTC de un
 * instante de la noche argentina ya sería el día siguiente.
 */
export function fechaCivilDeLaTomaDePosesion(tomaDePosesion: Date): string {
  return FECHA_CIVIL.format(tomaDePosesion);
}

/** El pool de la API (`crearPool` de @crm/db). */
type Pool = Parameters<typeof crearDb>[0];

export type RecursosDeLaComposicion = {
  pool: Pool;
  configuracion: ConfiguracionDeLosModulos;
};

/**
 * Monta el plugin de un módulo en su propio contexto, con un hook que rechaza toda ruta fuera de su prefijo: la API
 * no arranca (como con una ruta sin permiso) y un módulo no puede pisar las rutas de otro.
 */
export function montarBajoSuPrefijo(
  { nombre, prefijo }: Pick<ModuloDeLaApi, "nombre" | "prefijo">,
  plugin: FastifyPluginAsync,
): FastifyPluginAsync {
  return async function montaje(app) {
    app.addHook("onRoute", (ruta) => {
      if (ruta.url !== prefijo && !ruta.url.startsWith(`${prefijo}/`)) {
        throw new Error(`La ruta ${ruta.method} ${ruta.url} del módulo ${nombre} no está bajo su prefijo ${prefijo}`);
      }
    });
    await app.register(plugin);
  };
}

/** Los plugins de los módulos de registro.ts, con sus puertos armados, listos para `crearApp`/`iniciarApi`. */
export function componerModulos({ pool, configuracion }: RecursosDeLaComposicion): FastifyPluginAsync[] {
  const concesionDeLaRed: ConcesionDeLaRed = {
    tomaDePosesion: fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion),
    empresaConcesionaria: configuracion.concesion.empresa,
  };
  const puertos: Puertos = {
    db: <Tablas>() => crearDb<Tablas>(pool),
    // No se conecta al crearlo: el bucket lo prepara el despliegue, y la API arranca aunque S3 no responda.
    almacen: crearAlmacen(configuracion.archivos),
    concesion: configuracion.concesion,
    concesionDeLaRed,
    consultasDeRed: crearConsultasDeRed(concesionDeLaRed),
  };
  return modulos.map((modulo) => montarBajoSuPrefijo(modulo, modulo.plugin(puertos)));
}
