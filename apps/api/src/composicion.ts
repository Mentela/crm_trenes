// Punto de composición de la API (ADR 0009 §2): el único lugar que arma las dependencias entre módulos. Crea la
// implementación de cada puerto de consulta (por ahora `crearConsultasDeRed()` de red ferroviaria), el almacén y la
// base tipada por módulo, y se los pasa a las fábricas de registro.ts. Un módulo nunca recibe la implementación de
// otro salvo por el puerto inyectado acá. La red recibe de la concesión la toma de posesión (para la clase meta,
// técnico 26.2.6) y la empresa concesionaria (responsable por defecto de cada km), la misma que le pasa el worker.
// También recibe de bienes, que no puede importar porque bienes ya depende de ella, la lectura del acta con que se
// congeló su inventario inicial: la confirmación del Acta de TdP congela la red solo con la misma (T1-440).
// Bienes recibe de la red la lectura inversa: si la línea ya confirmó su acta, el inventario inicial se congela solo con
// esa (T1-454).
// La exportación completa recibe el almacén de exportaciones de T1-125 (con `existe` de T1-164) como su puerto
// `AlmacenDeExportaciones` (T1-149): solo firma claves `exportaciones/*`, que el almacén común nunca firma (ADR 0015).
// La identidad recibe de la red las asignaciones de ramales (ADR 0009 §4, T1-84): `componerAsignacionesDeRed`. El
// arranque en producción evalúa la configuración del STC de la concesionaria para el modo degradado (ADR 0019):
// `componerEvaluacionDelStc` (T1-84).
import { crearAlmacen, crearAlmacenDeExportaciones } from "@crm/archivos";
import { leerActaDelInventarioInicial } from "@crm/bienes/consultas";
import { crearDb } from "@crm/db";
import type { AlmacenDeExportaciones } from "@crm/exportacion/http";
import type { AsignacionesDeRed, OpcionesAsignacionesDeRed } from "@crm/identidad";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { crearAsignacionesDeRed, crearConsultasDeRed, leerActaConfirmada } from "@crm/red-ferroviaria/consultas";
import { evaluarConfiguracionDeArranque } from "@crm/stc/arranque";
import type { FastifyPluginAsync } from "fastify";
import type { ConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { type EvaluacionDelStc, lineasQueSeDegradan } from "./modoDegradado.ts";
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
  return fechaCivilEnLaArgentina(tomaDePosesion);
}

/** El día (`AAAA-MM-DD`) de un instante en la Argentina, la zona de los plazos del contrato. */
export function fechaCivilEnLaArgentina(instante: Date): string {
  return FECHA_CIVIL.format(instante);
}

/**
 * El almacén de exportaciones de `@crm/archivos` (T1-125, T1-164) con la forma del puerto del módulo de exportación
 * (T1-149): la descarga pregunta si la versión sigue ahí y firma la URL de vida corta. No se conecta al crearlo.
 */
export function adaptarAlmacenDeExportaciones(
  configuracion: Pick<ConfiguracionDeLosModulos, "archivos" | "exportaciones">,
): AlmacenDeExportaciones {
  const almacen = crearAlmacenDeExportaciones(configuracion.archivos, configuracion.exportaciones);
  return {
    existe: (clave, version) => almacen.existe({ clave, version }),
    urlFirmada: (clave, version, segundos) => almacen.urlFirmada({ clave, version, expiraEnSegundos: segundos }),
  };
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
    // El mismo tope que aplica ese almacén: bienes, sucesos y la red acotan con él el cuerpo de sus rutas de carga
    // (T1-136 y T1-440).
    tamanoMaximoDeArchivo: configuracion.archivos.tamanoMaximo,
    almacenDeExportaciones: adaptarAlmacenDeExportaciones(configuracion),
    concesion: configuracion.concesion,
    reloj: relojDelSistema,
    concesionDeLaRed,
    consultasDeRed: crearConsultasDeRed(concesionDeLaRed),
    // Contrato 5.4.2: el inventario inicial de bienes y el de la red salen de la misma Acta de TdP.
    actaDeBienes: leerActaDelInventarioInicial,
    actaDeLaRed: leerActaConfirmada,
  };
  return modulos.map((modulo) => montarBajoSuPrefijo(modulo, modulo.plugin(puertos)));
}

/**
 * Las asignaciones de ramales de la red ferroviaria (`crearAsignacionesDeRed`, T1-06) con la forma del puerto de
 * `@crm/identidad` (ADR 0009 §4, REQ-RED-006): el plugin pide los ramales a un instante y la red los cuenta por fecha
 * civil, así que el instante pasa al día de la Argentina (a las 22 h del 31 de mayo todavía no rige lo del 1 de
 * junio). La empresa concesionaria, responsable por defecto de cada km, es la de la configuración de la concesión. Lee
 * con el pool de la API (crm_app); si la consulta falla, el plugin deja el alcance vacío.
 */
export function componerAsignacionesDeRed({
  pool,
  configuracion,
  reloj,
}: RecursosDeLaComposicion & { reloj?: Reloj }): OpcionesAsignacionesDeRed {
  const red = crearAsignacionesDeRed({ empresaConcesionaria: configuracion.concesion.empresa });
  const db = crearDb<object>(pool);
  const asignaciones: AsignacionesDeRed = {
    // La conexión que pasa el plugin es la de abajo (`conexion: db`): la red lee siempre con el Kysely de la API.
    ramalesAsignados: (_conexion, { empresa, fecha }) =>
      red.ramalesAsignados(db, { empresa, fecha: fechaCivilEnLaArgentina(fecha) }),
  };
  return { asignaciones, conexion: db, ...(reloj ? { reloj } : {}) };
}

/**
 * Contrato 7.7.2 y anexo IV 5.5 (REQ-STC-002; ADR 0019): en producción, cada línea de la concesión opera con un sistema
 * real (el STC de BCyL o uno alternativo) y su licencia o contrato vigente a la fecha civil argentina. Devuelve la
 * evaluación que usa el modo degradado (modoDegradado.ts): las líneas con el simulador, con el instrumento fuera de
 * vigencia o, desde la TdP, sin sistema. No impide arrancar. Lee con el pool de la API (crm_app) la configuración de la
 * empresa concesionaria, que también devuelve: el modo degradado solo corta a quien tiene esa empresa y la línea en su
 * alcance (contrato 7.2.10.2).
 *
 * La TdP es la única de la concesión (`CONCESION_TOMA_DE_POSESION`), no la `tomaDePosesion` que `modulos/trafico`
 * guarda por línea: usar la de cada línea exige exponerla en `@crm/trafico/contratos` (otra tarea; ADR 0019).
 */
export function componerEvaluacionDelStc({
  pool,
  configuracion,
  reloj = relojDelSistema,
}: RecursosDeLaComposicion & { reloj?: Reloj }): EvaluacionDelStc {
  const db = crearDb(pool);
  const empresa = configuracion.concesion.empresa;
  const tomaDePosesion = fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion);
  return {
    empresa,
    evaluar: async () => {
      const ahora = reloj.ahora();
      const { problemas } = await evaluarConfiguracionDeArranque(db, { empresa, ahora });
      return lineasQueSeDegradan(problemas, { hoy: fechaCivilEnLaArgentina(ahora), tomaDePosesion });
    },
  };
}
