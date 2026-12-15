// Rutas de los pedidos de informe al personal y del paso a nivel (T1-25; REQ-SUC-007 y REQ-SUC-032). Las monta
// `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el caso de uso carga el
// suceso del que cuelga (por su id, o el del pedido o el descargo) y aplica el alcance (contrato 7.2.10.2). Ninguna
// devuelve el agente, el contenido ni la huella de un pedido o un descargo: solo el estado del reloj de cada agente.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  cantidadDePedidos,
  cerrarCruceIrregular,
  type DependenciasDeSucesos,
  type FiltroDePedidos,
  leerDescargo,
  leerPasoANivel,
  leerPedidoDeInforme,
  listarPedidosDeInforme,
  type NuevoCierreDelCruce,
  type NuevoDescargo,
  type NuevoPedidoDeInforme,
  pedidosDelSuceso,
  registrarDescargo,
  registrarPedidoDeInforme,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  cierreDelCruce,
  descargoVisible,
  erroresDeEscritura,
  erroresDeLectura,
  cantidadDePedidos as esquemaDeCantidad,
  pedidosDelSuceso as esquemaDePedidosDelSuceso,
  filtroDePedidos,
  nuevoCierreDelCruce,
  nuevoDescargo,
  nuevoPedidoDeInforme,
  paginaDePedidos,
  parametroDeDescargo,
  parametroDePedido,
  pedidoDeInformeVisible,
  situacionDelPaso,
} from "./esquemasDePedidosYPaso.ts";

const SUCESOS = "/sucesos";
const PEDIDOS = "/sucesos/pedidos-de-informe";
const TAGS_DE_PEDIDOS = ["Sucesos · pedidos de informe"];
const TAGS_DEL_PASO = ["Sucesos · paso a nivel"];

type ConId = { Params: { id: string } };

export function rutasDePedidosDeInforme(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.pedido-de-informe" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.pedido-de-informe" } as const;

  app.get<{ Querystring: FiltroDePedidos }>(
    PEDIDOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Pedidos de informe que el usuario puede ver, con el estado del reloj de cada agente",
        tags: TAGS_DE_PEDIDOS,
        querystring: filtroDePedidos,
        response: { 200: paginaDePedidos, ...erroresDeLectura },
      },
    },
    (request) => listarPedidosDeInforme(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId>(
    `${SUCESOS}/:id/pedidos-de-informe`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Los pedidos de informe del suceso: el reloj de 48 h de cada agente",
        description: "Sin el agente ni el contenido (reservados, Ley 25.326): solo ids, horas y estado del reloj.",
        tags: TAGS_DE_PEDIDOS,
        params: parametroId,
        response: { 200: esquemaDePedidosDelSuceso, ...erroresDeLectura },
      },
    },
    (request) => pedidosDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<ConId>(
    `${SUCESOS}/:id/pedidos-de-informe/cantidad`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Cuántos pedidos de informe y descargos tiene el suceso",
        tags: TAGS_DE_PEDIDOS,
        params: parametroId,
        response: { 200: esquemaDeCantidad, ...erroresDeLectura },
      },
    },
    (request) => cantidadDePedidos(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevoPedidoDeInforme }>(
    `${SUCESOS}/:id/pedidos-de-informe`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra un pedido de informe notificado a un agente (REQ-SUC-007; formulario /06)",
        description:
          "Abre el reloj de 48 h del agente. El agente y el contenido quedan reservados, con su huella: la respuesta, " +
          "los eventos y la auditoría no los llevan. Publica `sucesos.pedido-de-informe-notificado`.",
        tags: TAGS_DE_PEDIDOS,
        params: parametroId,
        body: nuevoPedidoDeInforme,
        response: { 201: pedidoDeInformeVisible, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarPedidoDeInforme(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${PEDIDOS}/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${PEDIDOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un pedido de informe: el estado del reloj del agente",
        tags: TAGS_DE_PEDIDOS,
        params: parametroDePedido,
        response: { 200: pedidoDeInformeVisible, ...erroresDeLectura },
      },
    },
    (request) => leerPedidoDeInforme(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevoDescargo }>(
    `${PEDIDOS}/:id/descargo`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra el descargo firmado del agente (REQ-SUC-007; formulario /07)",
        description:
          "Uno por pedido (409 si ya está). Cumple el reloj a la hora de recepción. El contenido queda reservado, con su " +
          "huella. Publica `sucesos.descargo-recibido`.",
        tags: TAGS_DE_PEDIDOS,
        params: parametroDePedido,
        body: nuevoDescargo,
        response: { 201: descargoVisible, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const creado = await registrarDescargo(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${SUCESOS}/descargos/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/descargos/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un descargo: cuándo se firmó y se recibió, sin su contenido",
        tags: TAGS_DE_PEDIDOS,
        params: parametroDeDescargo,
        response: { 200: descargoVisible, ...erroresDeLectura },
      },
    },
    (request) => leerDescargo(dependencias, usuarioDe(request), request.params.id),
  );
}

export function rutasDelPasoANivel(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.paso-a-nivel" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.paso-a-nivel" } as const;

  app.get<ConId>(
    `${SUCESOS}/:id/paso-a-nivel`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Órdenes de relevamiento o de cierre del paso a nivel y cierre del cruce irregular (REQ-SUC-032)",
        tags: TAGS_DEL_PASO,
        params: parametroId,
        response: { 200: situacionDelPaso, ...erroresDeLectura },
      },
    },
    (request) => leerPasoANivel(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: NuevoCierreDelCruce }>(
    `${SUCESOS}/:id/paso-a-nivel/cierre`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra el cierre del cruce irregular por Vía y Obras (REQ-SUC-032; SO-PE-001 V.3.3.4)",
        description:
          "Solo después de un accidente en un cruce irregular y con la constancia de escribano completa en el " +
          "expediente (422 si falta). Si trae `cruceId`, tiene que ser un paso a nivel de la red vigente el día del " +
          "cierre, en la línea, el ramal y el mismo km del suceso (T1-118; 422 `cruce-inexistente`, " +
          "`cruce-dado-de-baja`, `cruce-de-otro-ramal` o `cruce-en-otro-km`). Una vez por suceso. Publica " +
          "`sucesos.cruce-irregular-cerrado`.",
        tags: TAGS_DEL_PASO,
        params: parametroId,
        body: nuevoCierreDelCruce,
        response: { 201: cierreDelCruce, ...erroresDeEscritura },
      },
    },
    async (request, reply) => {
      const cierre = await cerrarCruceIrregular(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${SUCESOS}/${request.params.id}/paso-a-nivel`).send(cierre);
    },
  );
}
