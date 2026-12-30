// Rutas de las circulaciones (REQ-TRA-004, REQ-TRA-036 y REQ-TRA-001; T2-05; técnico 9.1.1 a 9.1.3 y 9.2.1).
// `crearPluginDeTrafico` las monta solo si recibe el puerto `tomaDePosesion`. Una ruta por canal: de ella sale la fuente de
// la transición. El GET por id trae la `linea`, que el modo degradado usa para saber de qué línea es una escritura.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  cargarTransicion,
  type DependenciasDeTrafico,
  exigirPermisoDeProgramar,
  type FiltroDeCirculaciones,
  informarComoOperador,
  leerCirculacion,
  listarCirculaciones,
  listarDesfases,
  programarCirculacion,
} from "../aplicacion/index.ts";
import type { InformeDeTransicion, NuevaCirculacion } from "../dominio/circulaciones.ts";
import { erroresDeLectura, parametroId } from "./esquemas.ts";
import {
  circulacion,
  desfasesDelDia,
  erroresAlListarDesfases,
  erroresAlProgramar,
  erroresAlTransicionar,
  filtroDeCirculaciones,
  filtroDeDesfases,
  nuevaCirculacion,
  nuevaTransicion,
  paginaDeCirculaciones,
} from "./esquemasDeCirculaciones.ts";

const CIRCULACIONES = "/trafico/circulaciones";
const DESFASES = `${CIRCULACIONES}/desfases`;
const TAGS = ["Tráfico · circulaciones"];

type PorId = { Params: { id: string } };

export function montarCirculaciones(app: FastifyInstance, dependencias: DependenciasDeTrafico): void {
  const leer = { permiso: { accion: "leer", recurso: "trafico.circulacion" } } as const;
  const escribir = { permiso: { accion: "escribir", recurso: "trafico.circulacion" } } as const;

  app.get<{ Querystring: FiltroDeCirculaciones }>(
    CIRCULACIONES,
    {
      config: leer,
      schema: {
        summary: "Circulaciones que el usuario puede ver, las últimas programadas primero (REQ-TRA-004)",
        description: "Un operador ve solo las que corre su empresa (contrato 7.2.10.2).",
        tags: TAGS,
        querystring: filtroDeCirculaciones,
        response: { 200: paginaDeCirculaciones, ...erroresDeLectura },
      },
    },
    (request) => listarCirculaciones(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevaCirculacion }>(
    CIRCULACIONES,
    {
      config: escribir,
      // Rol y alcance antes que el esquema del cuerpo: quien no puede programar no se entera de qué datos se aceptan.
      preValidation: async (request) =>
        exigirPermisoDeProgramar(
          dependencias,
          usuarioDe(request),
          (request.body as { linea?: unknown; ramal?: unknown } | null | undefined) ?? {},
        ),
      schema: {
        summary: "Programa una circulación (REQ-TRA-004)",
        description:
          "Solo la concesionaria. Se puede antes de la toma de posesión: programar no es operar (técnico 9.1.3). El mismo " +
          "tren no se programa dos veces: 409, salvo que el otro esté cancelado.",
        tags: TAGS,
        body: nuevaCirculacion,
        response: { 201: circulacion, ...erroresAlProgramar },
      },
    },
    async (request, reply) => {
      const programada = await programarCirculacion(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${CIRCULACIONES}/${programada.id}`).send(programada);
    },
  );

  app.get<PorId>(
    `${CIRCULACIONES}/:id`,
    {
      config: leer,
      schema: {
        summary: "Una circulación con todos sus pasos: quién, cuándo y desde qué fuente (REQ-TRA-004)",
        tags: TAGS,
        params: parametroId,
        response: { 200: circulacion, ...erroresDeLectura },
      },
    },
    (request) => leerCirculacion(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<PorId & { Body: InformeDeTransicion }>(
    `${CIRCULACIONES}/:id/informes-del-operador`,
    {
      config: escribir,
      schema: {
        summary: "Un paso informado por el operador que corre el tren (REQ-TRA-004)",
        description:
          "Fuente `operador`. Informa «alistada», «lista para partir» y «arribada»; las demás son del STC o del control " +
          "de tráfico de la concesionaria (403).",
        tags: TAGS,
        params: parametroId,
        body: nuevaTransicion,
        response: { 201: circulacion, ...erroresAlTransicionar },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await informarComoOperador(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.post<PorId & { Body: InformeDeTransicion }>(
    `${CIRCULACIONES}/:id/transiciones`,
    {
      config: escribir,
      schema: {
        summary: "Un paso cargado a mano por el centro de control de tráfico (REQ-TRA-004)",
        description:
          "Solo la concesionaria. Fuente `carga_manual`. Lo que pasó antes de fijar la toma de posesión se guarda igual, " +
          "pendiente de ella.",
        tags: TAGS,
        params: parametroId,
        body: nuevaTransicion,
        response: { 201: circulacion, ...erroresAlTransicionar },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await cargarTransicion(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.get<{ Querystring: { dia?: string; linea?: string } }>(
    DESFASES,
    {
      // Dentro de la colección de las circulaciones, de cuyos pasos sale: por eso el mismo recurso.
      config: leer,
      schema: {
        summary: "Las fuentes que un día mandaron una hora con más de 30 segundos de diferencia (REQ-TRA-036)",
        description:
          "Por día argentino de recepción, línea y fuente. Una fuente de la que no llegó nada en una línea va en " +
          "`sinDatos`, con esa línea: no se sabe si está en hora. Un operador ve solo lo de sus trenes.",
        tags: TAGS,
        querystring: filtroDeDesfases,
        response: { 200: desfasesDelDia, ...erroresAlListarDesfases },
      },
    },
    (request) => listarDesfases(dependencias, usuarioDe(request), request.query),
  );
}
