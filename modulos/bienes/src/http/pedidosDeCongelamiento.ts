// Rutas del pedido de congelar el inventario inicial, que confirma otra persona (T1-476; REQ-BIE-006; contrato 5.4.2 y
// 9.6.7), con sus esquemas para la validación y el OpenAPI. `config.permiso` mira que el rol pueda leer o escribir; que
// sea el concesionario, el alcance sobre la línea entera, que responda otra persona y que retire quien pidió los exige el
// caso de uso.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  confirmarCongelamiento,
  type DependenciasDeBienes,
  type FiltroDePedidosDeCongelamiento,
  leerPedidoDeCongelamiento,
  listarPedidosDeCongelamiento,
  type PedidoDeCongelamiento,
  pedirCongelamiento,
  rechazarCongelamiento,
  retirarPedidoDeCongelamiento,
} from "../aplicacion/index.ts";
import { ESTADOS_DE_PEDIDO_DE_CONGELAMIENTO, MOTIVO_DEL_PEDIDO_MAXIMO } from "../dominio/pedidoDeCongelamiento.ts";
import { esquemaDeProblema, parametroId } from "./esquemas.ts";
import { inventarioInicial, pedidoDeCongelamiento, sinLecturaDeLaRed } from "./esquemasDeLineaDeBase.ts";

const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const TAGS = ["Bienes · inventario inicial y línea de base"];

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const texto = { type: "string" } as const;
const instante = { type: "string", format: "date-time" } as const;
const estado = {
  type: "string",
  enum: [...ESTADOS_DE_PEDIDO_DE_CONGELAMIENTO],
  description:
    "`sin_efecto`: la línea se congeló en un solo paso, sin este pedido; solo en los de antes de que se sacara esa ruta",
} as const;

const camposDelPedido = {
  id: texto,
  empresaId: texto,
  linea: texto,
  estado,
  informeConjuntoId: { type: "string", description: "El informe conjunto cerrado del que sale (REQ-BIE-003)" },
  fechaDelActa: texto,
  referenciaDelActa: texto,
  finDeLaLineaDeBase: {
    type: "string",
    description: "AAAA-MM-DD, exclusive: hasta cuándo regiría la línea de base con esta fecha (contrato 9.6.7)",
  },
  huella: { type: "string", description: "SHA-256 de lo que se congela, calculada al pedir" },
  pedidoPor: texto,
  pedidoEn: instante,
  respondidoPor: { type: ["string", "null"], description: "Quién lo confirmó, lo rechazó o lo retiró" },
  respondidoEn: { type: ["string", "null"], format: "date-time" },
  motivo: { type: ["string", "null"], description: "Por qué se rechazó o se retiró" },
  inventarioId: {
    type: ["string", "null"],
    description: "El inventario congelado al confirmarlo o, con `sin_efecto`, el que se congeló sin él",
  },
} as const;
const requeridos = Object.keys(camposDelPedido);

const pedido = {
  type: "object",
  required: requeridos,
  additionalProperties: false,
  properties: camposDelPedido,
} as const;

const pedidoConSuContenido = {
  type: "object",
  required: [...requeridos, "seCongela"],
  additionalProperties: false,
  properties: {
    ...camposDelPedido,
    seCongela: {
      type: ["object", "null"],
      required: ["contenido", "huella", "cambio"],
      additionalProperties: false,
      description: "Lo que se congelaría al confirmarlo ahora; `null` si el pedido ya terminó",
      properties: {
        contenido: inventarioInicial.properties.contenido,
        huella: { type: "string", description: "SHA-256 de este contenido" },
        cambio: {
          type: "boolean",
          description:
            "Ya no es lo que se pidió, o el pedido es de antes de que la huella llevara un valor al azar: confirmar " +
            "responde 409",
        },
      },
    },
  },
} as const;

const pedidoConfirmado = {
  type: "object",
  required: [...requeridos, "constatacionesAnterioresALaTdp"],
  additionalProperties: false,
  properties: {
    ...camposDelPedido,
    constatacionesAnterioresALaTdp: {
      type: "object",
      required: ["total", "constataciones"],
      additionalProperties: false,
      description:
        "Las constataciones de la AC ya adjuntas que quedaron anteriores al Acta de TdP que pasa a regir: no dan el escudo " +
        "del contrato 9.6.7 y quedan para revisión",
      properties: {
        total: { type: "integer", description: "Cuántas marcó, también las que quien congela no puede leer" },
        constataciones: {
          type: "array",
          description:
            "Solo las de reclamos dentro del alcance de lectura de quien congela: puede traer menos que `total`. La " +
            "auditoría las registra todas",
          items: {
            type: "object",
            required: ["constatacionId", "reclamoId", "fechaDeConstatacion"],
            additionalProperties: false,
            properties: {
              constatacionId: texto,
              reclamoId: texto,
              fechaDeConstatacion: { type: "string", description: "AAAA-MM-DD que figura en el acta" },
            },
          },
        },
      },
    },
  },
} as const;

const paginaDePedidos = {
  type: "object",
  required: ["pedidos", "siguiente"],
  additionalProperties: false,
  properties: {
    pedidos: { type: "array", items: pedido },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

const cuerpoConMotivo = {
  type: "object",
  additionalProperties: false,
  properties: {
    motivo: {
      type: ["string", "null"],
      description: `Obligatorio, hasta ${MOTIVO_DEL_PEDIDO_MAXIMO} caracteres: por qué. Sin motivo, 422`,
    },
  },
} as const;

const errores = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
} as const;
const noEsta = problema("El pedido no existe, es de otra empresa o el alcance no cubre su línea entera");
const deOtraPersona = problema("El rol no es concesionario, o es quien lo pidió (`separacion-de-funciones`)");
const YA_TERMINO = "El pedido ya terminó (`pedido-ya-respondido`)";

export function registrarRutasDelCongelamiento(app: FastifyInstance, dependencias: DependenciasDeBienes): void {
  const leer = { accion: "leer", recurso: "bienes.inventario-inicial" } as const;
  const escribir = { accion: "escribir", recurso: "bienes.inventario-inicial" } as const;

  app.get<{ Querystring: FiltroDePedidosDeCongelamiento }>(
    PEDIDOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Pedidos de congelar el inventario inicial que el usuario puede ver (REQ-BIE-006)",
        description:
          "Solo el concesionario, los de su empresa y de las líneas que tiene enteras en su alcance. Con " +
          "`porResponder`, solo los que puede confirmar o rechazar: abiertos y pedidos por otra persona.",
        tags: TAGS,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            linea: { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 },
            estado,
            porResponder: { type: "boolean", description: "Con `true`, solo los abiertos que pidió otra persona" },
            despuesDe: { type: "string", maxLength: 60 },
            limite: { type: "integer", minimum: 1, maximum: 200 },
          },
        },
        response: { 200: paginaDePedidos, ...errores, 403: problema("Solo el rol concesionario") },
      },
    },
    (request) => listarPedidosDeCongelamiento(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: PedidoDeCongelamiento }>(
    PEDIDOS,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Pide congelar el inventario inicial de una línea, con su Acta de TdP (REQ-BIE-006)",
        description:
          "Solo el concesionario con alcance sobre la línea entera. No congela nada: lo tiene que confirmar otra " +
          "persona. Uno solo abierto por línea.",
        tags: TAGS,
        body: pedidoDeCongelamiento,
        response: {
          201: pedido,
          ...errores,
          403: problema("El rol no es concesionario"),
          404: problema("El alcance del usuario no cubre la línea entera"),
          409: problema(
            "El inventario inicial de la línea ya está congelado, ya hay un pedido abierto " +
              "(`pedido-de-congelamiento-abierto`), o la red de la línea se congeló con otra acta " +
              "(`acta-distinta-de-la-de-la-red`, que dice cuál es)",
          ),
          422: problema(
            "La fecha o la referencia del acta faltan (todas las faltas en `errores`), el informe conjunto de la línea " +
              "no está cerrado o la línea no tiene bienes transferidos",
          ),
          503: sinLecturaDeLaRed,
        },
      },
    },
    async (request, reply) => {
      const creado = await pedirCongelamiento(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${PEDIDOS}/${creado.id}`).send(creado);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${PEDIDOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un pedido y, si está abierto, lo que se va a congelar con su huella (REQ-BIE-006)",
        tags: TAGS,
        params: parametroId,
        response: {
          200: pedidoConSuContenido,
          ...errores,
          403: problema("Solo el rol concesionario"),
          404: noEsta,
        },
      },
    },
    (request) => leerPedidoDeCongelamiento(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<{ Params: { id: string } }>(
    `${PEDIDOS}/:id/confirmacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Confirma el pedido otra persona y congela el inventario inicial, sin vuelta atrás (REQ-BIE-006)",
        description:
          "Vuelve a comparar con el acta de la red y a calcular la huella; si algo no es lo que se pidió, no congela " +
          "nada. El inventario queda con las dos personas; su huella es la del pedido, para imprimirla en el acta " +
          "(contrato 5.4.2; ADR 0017). Congela cada bien transferido de la línea como quedó en el informe conjunto " +
          "cerrado, con su versión del maestro y su estado al cierre. Es uno por línea y no cambia: los cambios " +
          "posteriores son versiones nuevas del inventario vivo. No hay otra forma de congelarlo. Las constataciones de la " +
          "AC con fecha anterior a la TdP que pasa a regir quedan marcadas (contrato 9.6.7 y 5.4.2).",
        tags: TAGS,
        params: parametroId,
        response: {
          200: pedidoConfirmado,
          ...errores,
          403: deOtraPersona,
          404: noEsta,
          409: problema(
            `${YA_TERMINO}, lo que se va a congelar cambió (\`contenido-cambiado\`: se rechaza o se retira y se pide de ` +
              "nuevo), el pedido es de antes de que la huella llevara un valor al azar (`pedido-sin-valor-al-azar`: igual), " +
              "o la red de la línea se congeló con otra acta (`acta-distinta-de-la-de-la-red`)",
          ),
          503: sinLecturaDeLaRed,
        },
      },
    },
    (request) => confirmarCongelamiento(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<{ Params: { id: string }; Body: { motivo?: string | null } }>(
    `${PEDIDOS}/:id/rechazo`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Rechaza el pedido otra persona, con su motivo (REQ-BIE-006)",
        description: "No congela nada y la línea se puede volver a pedir.",
        tags: TAGS,
        params: parametroId,
        body: cuerpoConMotivo,
        response: {
          200: pedido,
          ...errores,
          403: deOtraPersona,
          404: noEsta,
          409: problema(YA_TERMINO),
          422: problema("Falta el motivo (`motivo-obligatorio`)"),
        },
      },
    },
    (request) => rechazarCongelamiento(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: { motivo?: string | null } }>(
    `${PEDIDOS}/:id/retiro`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Retira el pedido quien lo pidió, mientras esté abierto y con su motivo (REQ-BIE-006)",
        description: "No congela nada y la línea se puede volver a pedir.",
        tags: TAGS,
        params: parametroId,
        body: cuerpoConMotivo,
        response: {
          200: pedido,
          ...errores,
          403: problema("El rol no es concesionario, o el pedido es de otra persona (`no-es-quien-pidio`)"),
          404: noEsta,
          409: problema(YA_TERMINO),
          422: problema("Falta el motivo (`motivo-obligatorio`)"),
        },
      },
    },
    (request) => retirarPedidoDeCongelamiento(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
