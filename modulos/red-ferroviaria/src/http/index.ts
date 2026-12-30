// Rutas HTTP del módulo de red ferroviaria. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en
// el punto de composición (ADR 0009 §2), y las tareas siguientes solo suman rutas acá. Toda ruta declara
// `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance del usuario (línea y
// ramal; contrato 7.2.10.2) y es la única que escribe. Las lecturas van a una fecha explícita: la red no tiene «ahora».
// La de las versiones de un tramo la usa solo para decir la numeración de la que rige, que es la que pide una corrección.
// Las que escriben (carga inicial y corrección de atributos, T1-379) están en `escrituras.ts`, y las del Acta de TdP
// (T1-421), en `actaDeTdP.ts`.
import type { Almacen } from "@crm/archivos";
import { usuarioDe } from "@crm/identidad";
import type { Reloj } from "@crm/nucleo";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import { bajasYCorreccionesDelUsuario, type FiltroDeBajasYCorrecciones } from "../aplicacion/bajasYCorrecciones.ts";
import { hoyEnArgentina } from "../aplicacion/correcciones.ts";
import type { DependenciasDeEscritura } from "../aplicacion/escrituraDelUsuario.ts";
import {
  type ConsultaDeCalibracion,
  type ConsultaDeCapa,
  type ConsultaDeFichaHttp,
  type ConsultaDeSegmentos,
  type ConsultaDeSituaciones,
  type ConsultaParaRelevar,
  calibracionParaRelevar,
  capaDelUsuario,
  type FiltroDeImportaciones,
  type FiltroDeTramos,
  fichaDelUsuario,
  fueraDeTramoParaRelevar,
  huecosParaRelevar,
  importacionDelUsuario,
  importacionesDelUsuario,
  ramalesPorLinea,
  segmentosDelUsuario,
  sinDatoParaRelevar,
  situacionesDelUsuario,
  tramosDelUsuario,
  versionesDelTramoDelUsuario,
} from "../aplicacion/lecturas.ts";
import { type ConsultaDePrestaciones, prestacionesDelUsuario } from "../aplicacion/prestaciones.ts";
import { crearConsultasDeRed } from "../consultas.ts";
import type { Conexion, LeerActaDeBienes } from "../contratos.ts";
import { EMPRESA_CONCESIONARIA } from "../dominio/responsables.ts";
import { montarActasDeTdP } from "./actaDeTdP.ts";
import { montarEscrituras } from "./escrituras.ts";
import * as esquemas from "./esquemas.ts";

/** Puertos que el módulo recibe de las apps. */
export type DependenciasDeRedFerroviaria = {
  /**
   * La base (un `Kysely` sobre el pool de la app). Sin ella el plugin no monta rutas: así sigue `apps/api` hasta que su
   * registro se la pase (`crearPluginDeRedFerroviaria({ db: db() })`).
   */
  db?: Conexion;
  /** La toma de posesión de la concesión, para la clase meta de la ficha (técnico 26.2.6), si se conoce. */
  tomaDePosesion?: string;
  /** La empresa del concesionario: responsable por defecto de cada km y la única que escribe en la red. */
  empresaConcesionaria?: string;
  /** De dónde sale «hoy» al escribir (un cambio de antes de hoy es retroactivo); por omisión, el del sistema. */
  reloj?: Reloj;
  /**
   * Almacén con bloqueo de objetos donde quedan las actas de conformidad de las correcciones del informe inicial y sus
   * constancias de envío (`crearAlmacen` de @crm/archivos; ADR 0017, A + D; T1-210). Sin él, cargar una conformidad
   * responde 503 `almacen-no-configurado` (`registrarConformidadDeCorrecciones`). También guarda el PDF del Acta de TdP
   * (T1-421). Las rutas del informe inicial todavía no existen.
   */
  almacen?: Almacen;
  /**
   * Tamaño máximo del PDF del Acta de TdP. Sin él, la ruta que lo recibe queda con el cuerpo de omisión de la app (1 MiB:
   * un PDF de unos 750 KB); con él, admite uno de ese tamaño.
   */
  tamanoMaximoDeArchivo?: number;
  /**
   * El acta con que se congeló el inventario inicial de bienes (contrato 5.4.2; T1-421). La implementa la composición:
   * bienes ya depende de la red. Sin ella, confirmar un Acta de TdP responde 503 y no congela nada.
   */
  actaDeBienes?: LeerActaDeBienes;
};

const TAGS_DE_LA_RED = ["Red ferroviaria · red a una fecha"];
const TAGS_DE_LA_CARGA = ["Red ferroviaria · informe de carga"];
const TAGS_PARA_RELEVAR = ["Red ferroviaria · listados para relevar"];

export function crearPluginDeRedFerroviaria(dependencias: DependenciasDeRedFerroviaria = {}): FastifyPluginAsync {
  return async function redFerroviaria(app) {
    const { db } = dependencias;
    if (!db) return;
    const consultas = crearConsultasDeRed({
      ...(dependencias.tomaDePosesion === undefined ? {} : { tomaDePosesion: dependencias.tomaDePosesion }),
      ...(dependencias.empresaConcesionaria === undefined
        ? {}
        : { empresaConcesionaria: dependencias.empresaConcesionaria }),
    });
    const { almacen, tamanoMaximoDeArchivo, actaDeBienes, reloj } = dependencias;
    const deEscritura: DependenciasDeEscritura = {
      // `db` es el `Kysely` de la app; el puerto de lectura lo tipa solo como ejecutor.
      db: db as unknown as DependenciasDeEscritura["db"],
      empresaConcesionaria: dependencias.empresaConcesionaria ?? EMPRESA_CONCESIONARIA,
      ...(reloj === undefined ? {} : { reloj }),
    };
    montarEscrituras(app, deEscritura);
    /** De quién es la red y qué día es hoy: con eso se decide quién ve al RTV (`aplicacion/quienVeAlRtv.ts`). */
    const paraVerAlRtv = () => ({
      empresaConcesionaria: deEscritura.empresaConcesionaria,
      hoy: hoyEnArgentina(deEscritura),
    });
    montarActasDeTdP(app, {
      ...deEscritura,
      ...(almacen === undefined ? {} : { almacen }),
      ...(tamanoMaximoDeArchivo === undefined ? {} : { tamanoMaximoDeArchivo }),
      ...(actaDeBienes === undefined ? {} : { actaDeBienes }),
    });
    const leer = { accion: "leer", recurso: "red-ferroviaria.red" } as const;

    app.get(
      "/red/ramales",
      {
        config: { permiso: leer },
        schema: {
          summary: "Ramales por línea que el usuario puede ver",
          description:
            "Los ramales de la red agrupados por línea, filtrados en la consulta por la línea y el ramal del alcance " +
            "del usuario. Es lo que ofrece el selector de alcance de la web. Sin paginar: tres líneas y decenas de ramales.",
          tags: TAGS_DE_LA_RED,
          response: { 200: esquemas.ramalesPorLinea, ...esquemas.erroresDeLectura },
        },
      },
      (request) => ramalesPorLinea(db, usuarioDe(request)),
    );

    app.get<{ Querystring: FiltroDeTramos }>(
      "/red/tramos",
      {
        config: { permiso: leer },
        schema: {
          summary: "Tramos concesionados que regían a una fecha (REQ-RED-001 y REQ-RED-033)",
          description:
            "Cada tramo en la versión de progresivas de ese día, con su origen en el anexo I o el acto de afectación y " +
            "el cambio que la creó (sin su autor). De una línea, de un ramal o de todo lo que el usuario ve; ordenados " +
            "por ramal y km y paginados con cursor.",
          tags: TAGS_DE_LA_RED,
          querystring: esquemas.filtroDeTramos,
          response: { 200: esquemas.paginaDeTramos, ...esquemas.erroresDeLectura },
        },
      },
      (request) => tramosDelUsuario(db, usuarioDe(request), request.query),
    );

    app.get<{ Params: { tramoId: string } }>(
      "/red/tramos/:tramoId",
      {
        config: { permiso: leer },
        schema: {
          summary: "Las versiones de un tramo, de la primera a la vigente (REQ-RED-003 y REQ-RED-033)",
          tags: TAGS_DE_LA_RED,
          params: esquemas.parametroTramo,
          response: { 200: esquemas.versionesDeTramo, ...esquemas.erroresDeLectura },
        },
      },
      (request) =>
        versionesDelTramoDelUsuario(db, usuarioDe(request), request.params.tramoId, hoyEnArgentina(deEscritura)),
    );

    app.get<{ Querystring: ConsultaDeSituaciones }>(
      "/red/situaciones",
      {
        config: { permiso: leer },
        schema: {
          summary: "Situación de cada tramo de un ramal a una fecha, en un solo pedido (REQ-RED-005)",
          description:
            "La situación que regía ese día en cada tramo concesionado del ramal (en operación, sin operación, sin " +
            "circulación, a la demanda, clausurado o en traspaso), con su causa y vigencia y sin el autor del cambio. " +
            "Un tramo sin situación cargada no aparece. Es lo que pinta la tira del ramal.",
          tags: TAGS_DE_LA_RED,
          querystring: esquemas.consultaDeSituaciones,
          response: { 200: esquemas.situacionesDelRamal, ...esquemas.erroresDeLectura },
        },
      },
      (request) => situacionesDelUsuario(db, usuarioDe(request), request.query),
    );

    app.get<{ Querystring: ConsultaDeSegmentos }>(
      "/red/segmentos-de-capa",
      {
        config: { permiso: leer },
        schema: {
          summary: "Segmentos de las capas de la vía de un ramal a una fecha (REQ-RED-008 y REQ-RED-033)",
          description:
            "Clase, velocidad, carga por eje, superestructura, intervención y régimen como regían ese día, con la " +
            "versión de cada segmento, que es lo que pide una corrección. Sin el autor del cambio. El fundamento de una " +
            "velocidad o de una carga por eje que decidió un RTV sale como «[reservado]» para quien no lo ve: es la misma " +
            "regla que en `/red/prestaciones`.",
          tags: TAGS_DE_LA_RED,
          querystring: esquemas.consultaDeSegmentos,
          response: { 200: esquemas.segmentosDelRamal, ...esquemas.erroresDeLectura },
        },
      },
      (request) => segmentosDelUsuario(db, usuarioDe(request), request.query, paraVerAlRtv()),
    );

    app.get<{ Querystring: ConsultaDePrestaciones }>(
      "/red/prestaciones",
      {
        config: { permiso: leer },
        schema: {
          summary: "Velocidad máxima, carga por eje y precauciones de un tramo a una fecha (REQ-RED-010)",
          description:
            "La velocidad máxima y la carga por eje permanentes que regían ese día, por segmento, con su fecha desde; un valor " +
            "`null` es «sin dato». Aparte, las precauciones de los boletines de vía que rigen en algún momento del día, que no " +
            "las cambian. Todos ven el valor, su fecha desde y si lo decidió un RTV. El nombre, el cargo y el fundamento los ve el " +
            "concesionario; la CNRT, el nombre y el cargo, y que hay un fundamento cargado, sin su texto; un subcontratista " +
            "que mantiene todo el segmento, los tres, solo de lo que decidió y cargó su empresa; los demás, ninguno " +
            "(técnico 26.5.1, 26.5.2 y 27.13.1.3; Ley 25.326, arts. 5 inc. 2 b y 11 inc. 3 b; interpretación: validar con el " +
            "asesor). El contacto de una precaución lo ve solo el concesionario.",
          tags: TAGS_DE_LA_RED,
          querystring: esquemas.consultaDePrestaciones,
          response: { 200: esquemas.prestacionesDelTramo, ...esquemas.erroresDeLectura },
        },
      },
      (request) => prestacionesDelUsuario(db, usuarioDe(request), request.query, paraVerAlRtv()),
    );

    app.get<{ Querystring: ConsultaDeFichaHttp }>(
      "/red/ficha",
      {
        config: { permiso: leer },
        schema: {
          summary: "Ficha de una ubicación a una fecha, por ramal y km o por coordenada (REQ-RED-035)",
          description:
            "Todo lo que hay y regía en ese punto ese día (técnico 9.2.1 inc. 2 y 25.3.7.10; anexo IV 5): tramo, " +
            "situación, responsables, clase, velocidad, carga por eje, jurisdicción, zona y lo cercano. La coordenada " +
            "(lon y lat en WGS 84, o x e y en POSGAR 07) se proyecta al eje del ramal pedido o del más cercano. En el km " +
            "que comparten dos segmentos de vía, la clase, la velocidad y la carga por eje son las del menor, en cada vía.",
          tags: TAGS_DE_LA_RED,
          querystring: esquemas.consultaDeFicha,
          response: { 200: esquemas.ficha, ...esquemas.erroresDeLectura },
        },
      },
      (request) =>
        fichaDelUsuario(db, usuarioDe(request), request.query, (conexion, consulta) =>
          consultas.ficha(conexion, consulta),
        ),
    );

    app.get<{ Querystring: ConsultaDeCapa }>(
      "/red/capa",
      {
        config: { permiso: leer },
        schema: {
          summary: "Capa geográfica de la concesión a una fecha, en GeoJSON WGS 84 (REQ-RED-024)",
          description:
            "Un `Feature` por tramo concesionado que regía ese día con la geometría del eje entre sus km y su estado " +
            "operativo (REQ-RED-005), y aparte los tramos sin geometría con el motivo (circular 5, C62; PBCG 2.1.1.85 " +
            "a 2.1.1.87). Solo los ramales que el usuario ve; de una línea, si se pide.",
          tags: TAGS_DE_LA_RED,
          querystring: esquemas.consultaDeCapa,
          response: { 200: esquemas.capa, ...esquemas.erroresDeLectura },
        },
      },
      (request) => capaDelUsuario(db, usuarioDe(request), request.query),
    );

    app.get<{ Querystring: FiltroDeImportaciones }>(
      "/red/importaciones",
      {
        config: { permiso: leer },
        schema: {
          summary: "Importaciones de los listados del pliego con el resumen de su informe de carga (REQ-RED-004)",
          description:
            "De la más nueva a la más vieja, paginadas con cursor. Un informe es de una línea entera: lo ve quien tiene " +
            "la línea en su alcance sin restricción de ramal.",
          tags: TAGS_DE_LA_CARGA,
          querystring: esquemas.filtroDeImportaciones,
          response: { 200: esquemas.paginaDeImportaciones, ...esquemas.erroresDeLectura },
        },
      },
      (request) => importacionesDelUsuario(db, usuarioDe(request), request.query),
    );

    app.get<{ Params: { importacionId: string } }>(
      "/red/importaciones/:importacionId",
      {
        config: { permiso: leer },
        schema: {
          summary: "Una importación con su informe de carga completo (REQ-RED-004)",
          description:
            "Cada fila rechazada u observada con el archivo, la página, la fila, el motivo y el texto original " +
            "(contrato 5.2.7: la carga nunca corrige en silencio), y lo que sume el listado (totales, huecos).",
          tags: TAGS_DE_LA_CARGA,
          params: esquemas.parametroImportacion,
          response: { 200: esquemas.importacion, ...esquemas.erroresDeLectura },
        },
      },
      (request) => importacionDelUsuario(db, usuarioDe(request), request.params.importacionId),
    );

    app.get<{ Querystring: FiltroDeBajasYCorrecciones }>(
      "/red/bajas-y-correcciones",
      {
        config: { permiso: leer },
        schema: {
          summary: "Lo que se dio de baja y lo que se corrigió de la carga de una línea (REQ-RED-004 y REQ-RED-007)",
          description:
            "Los tramos, los límites, las estaciones, los pasos a nivel, las obras de arte y los segmentos de capa dados de " +
            "baja por mal cargados, los responsables anulados, y las filas corregidas del listado de ramales con lo que decían, de lo último a lo " +
            "primero y paginado con cursor. Para verlo antes de confirmar el Acta de TdP, que congela la red (contrato " +
            "5.4.2). El motivo y quién lo pidió salen solo si quien lee es del concesionario. Solo los ramales que el " +
            "usuario ve.",
          tags: TAGS_DE_LA_CARGA,
          querystring: esquemas.filtroDeBajasYCorrecciones,
          response: { 200: esquemas.paginaDeBajasYCorrecciones, ...esquemas.erroresDeLectura },
        },
      },
      (request) =>
        bajasYCorreccionesDelUsuario(db, usuarioDe(request), deEscritura.empresaConcesionaria, request.query),
    );

    app.get<{ Querystring: ConsultaParaRelevar }>(
      "/red/relevar/huecos",
      {
        config: { permiso: leer },
        schema: {
          summary: "Huecos de la carga a una fecha: capas, jurisdicción y zonas de vía",
          description:
            "Los km de la red que rige ese día sin segmento de cada capa (REQ-RED-008), sin jurisdicción " +
            "(REQ-RED-020) y, de la red operativa, sin zona de vía (REQ-RED-021). Solo los ramales que el usuario ve.",
          tags: TAGS_PARA_RELEVAR,
          querystring: esquemas.consultaParaRelevar,
          response: { 200: esquemas.huecosParaRelevar, ...esquemas.erroresDeLectura },
        },
      },
      (request) => huecosParaRelevar(db, usuarioDe(request), request.query),
    );

    app.get<{ Querystring: ConsultaParaRelevar }>(
      "/red/relevar/sin-dato",
      {
        config: { permiso: leer },
        schema: {
          summary: "Lo que el pliego dejó sin dato a una fecha: superestructura, PaN y OdA",
          description:
            "Los km operativos con la superestructura sin dato (REQ-RED-011), los PaN con algún atributo sin dato " +
            "(REQ-RED-013) y las OdA con algún dato por relevar (REQ-RED-017). Solo los ramales que el usuario ve.",
          tags: TAGS_PARA_RELEVAR,
          querystring: esquemas.consultaParaRelevar,
          response: { 200: esquemas.sinDatoParaRelevar, ...esquemas.erroresDeLectura },
        },
      },
      (request) => sinDatoParaRelevar(db, usuarioDe(request), request.query),
    );

    app.get<{ Querystring: ConsultaParaRelevar }>(
      "/red/relevar/fuera-de-los-tramos",
      {
        config: { permiso: leer },
        schema: {
          summary: "Lo que está en km que no son de ningún tramo a una fecha (REQ-RED-003 y REQ-RED-006)",
          description:
            "Responsables, estaciones, pasos a nivel, obras de arte y segmentos de capa, con el tipo, el id y los km, sin " +
            "nombres. Cuenta lo que se cargó así y lo que quedó así al sacar un tramo o dar de baja un límite. Para mirarlo " +
            "antes de preparar el Acta de TdP va la fecha del acta: es la misma lista que trae después el acta pendiente. " +
            "Solo los ramales que el usuario ve.",
          tags: TAGS_PARA_RELEVAR,
          querystring: esquemas.consultaParaRelevar,
          response: { 200: esquemas.fueraDeTramoParaRelevar, ...esquemas.erroresDeLectura },
        },
      },
      (request) => fueraDeTramoParaRelevar(db, usuarioDe(request), request.query),
    );

    app.get<{ Querystring: ConsultaDeCalibracion }>(
      "/red/relevar/calibracion",
      {
        config: { permiso: leer },
        schema: {
          summary: "Control del eje contra las estaciones del anexo 2 a una fecha (REQ-RED-024)",
          description:
            "La distancia entre la posición que imprime el anexo 2 y la que da el km de cada estación sobre el eje " +
            "calibrado; las que superan `umbralM` salen para calibrar. Contrato 5.2.7: nada se corrige solo.",
          tags: TAGS_PARA_RELEVAR,
          querystring: esquemas.consultaDeCalibracion,
          response: { 200: esquemas.controlDeCalibracion, ...esquemas.erroresDeLectura },
        },
      },
      (request) => calibracionParaRelevar(db, usuarioDe(request), request.query),
    );
  };
}
