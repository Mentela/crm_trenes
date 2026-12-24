// Rutas del tablero de seguimiento y del estado de situación de una línea (T1-34; REQ-SUC-034). Las monta
// `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso aplica el
// alcance (contrato 7.2.10.2): el tablero lo filtra en la consulta y el estado de situación exige la línea entera.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  consultarEstadoDeSituacion,
  type DependenciasDeSucesos,
  emitirEstadoDeSituacion,
  type FiltroDelTablero,
  leerEstadoDeSituacion,
  type PedidoDeEstadoDeSituacion,
  pdfDelEstadoDeSituacion,
  tableroDeSucesos,
} from "../aplicacion/index.ts";
import {
  consultaDeEmpresa,
  consultaDelEstado,
  datosDelEstado,
  emision,
  erroresDeEmisionDelEstado,
  erroresDeLecturaDelEstado,
  erroresDelTablero,
  estadoEmitido,
  filtroDelTablero,
  paginaDelTablero,
  parametroDelEstado,
  pedidoDeEmision,
} from "./esquemasDelTablero.ts";

const TABLERO = "/sucesos/tablero";
const SITUACION = "/sucesos/estado-de-situacion";
const TAGS = ["Sucesos · seguimiento"];

type DeUnInforme = { Params: { id: string }; Querystring: { empresa?: string } };

export function rutasDelTablero(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leerSucesos = { accion: "leer", recurso: "sucesos.suceso" } as const;
  const leerEstado = { accion: "leer", recurso: "sucesos.estado-de-situacion" } as const;
  const emitirEstado = { accion: "escribir", recurso: "sucesos.estado-de-situacion" } as const;

  app.get<{ Querystring: FiltroDelTablero }>(
    TABLERO,
    {
      config: { permiso: leerSucesos },
      schema: {
        summary: "Tablero de los sucesos abiertos con sus relojes, por el vencimiento más próximo (REQ-SUC-034)",
        description:
          "Sucesos no cerrados que el usuario puede ver (su empresa, línea y ramal), con cada reloj en estado: en " +
          "curso, por vencer, vencido, cumplido o cumplido tarde, evaluado ahora. Primero el suceso con el reloj " +
          "pendiente que vence antes; los que no tienen relojes pendientes, al final. Cada uno trae el resumen de su " +
          "recurrencia (REQ-SUC-035), contada solo con lo que el usuario puede ver; si no se pudo calcular, no viene. " +
          "También trae su `investigacion`, aparte del estado, por la que se puede filtrar. Paginado con `despuesDe`.",
        tags: TAGS,
        querystring: filtroDelTablero,
        response: { 200: paginaDelTablero, ...erroresDelTablero },
      },
    },
    (request) => tableroDeSucesos(dependencias, usuarioDe(request), request.query, request.log),
  );

  app.get<{ Querystring: PedidoDeEstadoDeSituacion }>(
    SITUACION,
    {
      config: { permiso: leerEstado },
      schema: {
        summary: "Datos del estado de situación de una línea a una fecha de corte, sin emitirlo (REQ-SUC-034)",
        description:
          "Los sucesos abiertos al corte con sus relojes evaluados al corte; lo que pasó después no cuenta. Exige " +
          "ver la línea entera de la empresa (por omisión, la del usuario).",
        tags: TAGS,
        querystring: consultaDelEstado,
        response: { 200: datosDelEstado, ...erroresDeLecturaDelEstado },
      },
    },
    (request) => consultarEstadoDeSituacion(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: { linea: string; corte: string } }>(
    SITUACION,
    {
      config: { permiso: emitirEstado },
      schema: {
        summary: "Emite el estado de situación de una línea a una fecha de corte (REQ-SUC-034; SO-001 IV.4.8)",
        description:
          "Genera el PDF con la plantilla versionada, lo guarda en el almacén con su huella y lo registra. Emitirlo " +
          "otra vez con el mismo corte y el mismo contenido devuelve el ya emitido (200, `nuevo: false`).",
        tags: TAGS,
        body: pedidoDeEmision,
        response: { 200: emision, 201: emision, ...erroresDeEmisionDelEstado },
      },
    },
    async (request, reply) => {
      const emitido = await emitirEstadoDeSituacion(dependencias, usuarioDe(request), request.body);
      if (!emitido.nuevo) return emitido;
      return reply.status(201).header("location", `${SITUACION}/${emitido.id}`).send(emitido);
    },
  );

  app.get<DeUnInforme>(
    `${SITUACION}/:id`,
    {
      config: { permiso: leerEstado },
      schema: {
        summary: "Un estado de situación emitido: corte, plantilla y huellas",
        tags: TAGS,
        params: parametroDelEstado,
        querystring: consultaDeEmpresa,
        response: { 200: estadoEmitido, ...erroresDeLecturaDelEstado },
      },
    },
    (request) => leerEstadoDeSituacion(dependencias, usuarioDe(request), request.params.id, request.query.empresa),
  );

  app.get<DeUnInforme>(
    `${SITUACION}/:id/pdf`,
    {
      config: { permiso: leerEstado },
      schema: {
        summary: "El PDF de un estado de situación emitido, tal como quedó guardado",
        tags: TAGS,
        params: parametroDelEstado,
        querystring: consultaDeEmpresa,
        response: { 200: { type: "string", format: "binary" }, ...erroresDeLecturaDelEstado },
      },
    },
    async (request, reply) => {
      const pdf = await pdfDelEstadoDeSituacion(
        dependencias,
        usuarioDe(request),
        request.params.id,
        request.query.empresa,
      );
      return reply.type("application/pdf").send(Buffer.from(pdf));
    },
  );
}
