// Rutas HTTP del módulo de tráfico. `apps/api` monta el plugin una sola vez (T1-84), con sus dependencias armadas en el
// punto de composición (`crearPluginDeTrafico({ db, almacen })`), y las tareas siguientes solo suman rutas acá. Toda
// ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance sobre
// el recurso (empresa y línea; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type CambiosDeDecision,
  type DependenciasDeTrafico,
  editarDecision,
  exigirPermisoDeAlta,
  type FiltroDeAvisos,
  type FiltroDeDecisiones,
  leerDecision,
  listarAvisos,
  listarDecisiones,
  type NuevaComunicacion,
  type NuevaDecision,
  registrarComunicacion,
  registrarDecision,
} from "../aplicacion/index.ts";
import { MAXIMO_DE_BYTES } from "../dominio/constancia.ts";
import { montarCirculaciones } from "./circulaciones.ts";
import { montarCorrecciones } from "./correcciones.ts";
import {
  cambiosDeDecision,
  decisionDeSistema,
  erroresDeComunicacion,
  erroresDeEscritura,
  erroresDeLectura,
  erroresDeListadoDeAvisos,
  filtroDeAvisos,
  filtroDeDecisiones,
  nuevaComunicacion,
  nuevaDecision,
  paginaDeAvisos,
  paginaDeDecisiones,
  parametroId,
} from "./esquemas.ts";
import { montarSurcos } from "./surcos.ts";
import { montarTomaDePosesion } from "./tomaDePosesion.ts";

export type { DependenciasDeTrafico } from "../aplicacion/index.ts";

const DECISIONES = "/trafico/decisiones-de-sistema";
const AVISOS = "/trafico/avisos-de-comunicacion";
const TAGS = ["Tráfico · sistema de tráfico en la transición"];

/** La constancia en base64 (un tercio más que los bytes) y el resto del cuerpo. */
const LIMITE_DEL_CUERPO = Math.ceil((MAXIMO_DE_BYTES * 4) / 3) + 64 * 1024;

type ComunicacionEnCuerpo = Omit<NuevaComunicacion, "constancia"> & { constancia: { tipo: string; contenido: string } };

export function crearPluginDeTrafico(dependencias: DependenciasDeTrafico): FastifyPluginAsync {
  return async function trafico(app) {
    const leer = { accion: "leer", recurso: "trafico.decision-de-sistema" } as const;
    const escribir = { accion: "escribir", recurso: "trafico.decision-de-sistema" } as const;

    app.get<{ Querystring: FiltroDeDecisiones }>(
      DECISIONES,
      {
        config: { permiso: leer },
        schema: {
          summary: "Decisiones del sistema de tráfico de las líneas que el usuario puede ver (REQ-TRA-002)",
          tags: TAGS,
          querystring: filtroDeDecisiones,
          response: { 200: paginaDeDecisiones, ...erroresDeLectura },
        },
      },
      (request) => listarDecisiones(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevaDecision }>(
      DECISIONES,
      {
        config: { permiso: escribir },
        // Alcance y rol antes que el esquema del cuerpo: quien no puede registrar recibe 404 o 403, nunca un 400 o un 422.
        preValidation: async (request) =>
          exigirPermisoDeAlta(usuarioDe(request), (request.body as { linea?: unknown } | undefined)?.linea),
        schema: {
          summary: "Alta de la transición de una línea, con su decisión si ya la tomó (REQ-TRA-002)",
          description:
            "La empresa es la del usuario autenticado y la línea tiene que estar en su alcance. Una decisión por " +
            "línea: mantener el STC de BCyL con licencias o un sistema alternativo (contrato 5.2.1 inc. 7 y 7.7.2).",
          tags: TAGS,
          body: nuevaDecision,
          response: { 201: decisionDeSistema, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creada = await registrarDecision(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${DECISIONES}/${creada.id}`).send(creada);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${DECISIONES}/:id`,
      {
        config: { permiso: leer },
        schema: {
          summary: "La decisión del sistema de tráfico de una línea, con sus comunicaciones y su reloj",
          tags: TAGS,
          params: parametroId,
          response: { 200: decisionDeSistema, ...erroresDeLectura },
        },
      },
      (request) => leerDecision(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeDecision }>(
      `${DECISIONES}/:id`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Cambio de la decisión o de las fechas de la transición (queda auditado)",
          description: "La empresa no cambia nunca; una línea nueva tiene que estar en el alcance.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDeDecision,
          response: { 200: decisionDeSistema, ...erroresDeEscritura },
        },
      },
      (request) => editarDecision(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.post<{ Params: { id: string }; Body: ComunicacionEnCuerpo }>(
      `${DECISIONES}/:id/comunicaciones`,
      {
        bodyLimit: LIMITE_DEL_CUERPO,
        config: { permiso: escribir },
        schema: {
          summary: "Comunicación a la AC del sistema que rige desde la TdP, con su constancia (REQ-TRA-002)",
          description:
            "Contrato 5.2.2 inc. 2. La constancia (PDF, JPEG o PNG en base64, hasta 20 MB) queda con su huella " +
            "SHA-256 y bloqueo de objeto (REQ-PLA-008). Se comunica la versión de la decisión que se vio: si cambió, 409.",
          tags: TAGS,
          params: parametroId,
          body: nuevaComunicacion,
          response: { 201: decisionDeSistema, ...erroresDeComunicacion },
        },
      },
      async (request, reply) => {
        const { constancia, ...resto } = request.body;
        const decision = await registrarComunicacion(dependencias, usuarioDe(request), request.params.id, {
          ...resto,
          constancia: { tipo: constancia.tipo, contenido: new Uint8Array(Buffer.from(constancia.contenido, "base64")) },
        });
        return reply.status(201).send(decision);
      },
    );

    app.get<{ Querystring: FiltroDeAvisos }>(
      AVISOS,
      {
        // El permiso es el de la decisión, de la que habla cada aviso; el rol lo exige el caso de uso.
        config: { permiso: leer },
        schema: {
          summary:
            "Avisos de la comunicación pendiente del sistema de tráfico, de la empresa del usuario (REQ-TRA-002)",
          description:
            "Solo el concesionario. Primero los de las líneas que siguen sin comunicación vigente a la AC (contrato " +
            "5.2.2 inc. 2) y, en cada grupo, los últimos emitidos. Avisa 30 y 7 días antes del día 120 y de la TdP " +
            "(umbral propio) y, vencido el hito, una vez por día hábil.",
          tags: TAGS,
          querystring: filtroDeAvisos,
          response: { 200: paginaDeAvisos, ...erroresDeListadoDeAvisos },
        },
      },
      (request) => listarAvisos(dependencias, usuarioDe(request), request.query),
    );

    // Sin la lectura del acta de la red las rutas no existen (REQ-TRA-001; T2-87, T2-05, T2-101 y T2-09).
    if (dependencias.tomaDePosesion) {
      montarTomaDePosesion(app, dependencias);
      montarCirculaciones(app, dependencias);
      montarCorrecciones(app, dependencias);
      montarSurcos(app, dependencias);
    }
  };
}
