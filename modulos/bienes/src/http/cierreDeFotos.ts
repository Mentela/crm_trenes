// Rutas del cierre manual de las fotos perdidas de las observaciones (T1-398; REQ-BIE-005; contrato 6.3.5) y sus esquemas
// para la validación y el OpenAPI. `config.permiso` mira que el rol pueda leer o escribir; que sea el concesionario, el
// alcance, que responda otra persona y que retire quien pidió los exige el caso de uso.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  confirmarCierreDeFotos,
  type DependenciasDeBienes,
  type FiltroDeCierresDeFotos,
  type FiltroDeFotosGuardadasPerdidas,
  type FiltroDeFotosSinConciliar,
  leerCierreDeFotos,
  listarCierresDeFotos,
  listarFotosGuardadasPerdidas,
  listarFotosSinConciliar,
  pedirCierreDeFotos,
  rechazarCierreDeFotos,
  retirarCierreDeFotos,
} from "../aplicacion/index.ts";
import {
  type EntradaDePedidoDeCierre,
  ESTADOS_DE_PEDIDO_DE_CIERRE,
  HALLAZGOS_DE_FOTO_PERDIDA,
  HALLAZGOS_DEL_CIERRE_DE_FOTOS,
  MAXIMO_DE_FOTOS_POR_CIERRE,
  MOTIVO_DEL_CIERRE_MAXIMO,
} from "../dominio/cierreDeFotos.ts";
import { AYUDA_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema, parametroId } from "./esquemas.ts";

const SIN_CONCILIAR = "/bienes/fotos-sin-conciliar";
const GUARDADAS_PERDIDAS = "/bienes/fotos-guardadas-perdidas";
const CIERRES = "/bienes/cierres-de-fotos";
const TAGS = ["Bienes · observaciones y discrepancias"];

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const texto = { type: "string" } as const;
const idONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", format: "date-time" } as const;
const paginado = {
  despuesDe: { type: "string", maxLength: 60 },
  limite: { type: "integer", minimum: 1, maximum: 200 },
} as const;
const siguiente = { type: ["string", "null"], description: "`despuesDe` de la página siguiente" } as const;
const motivo = (description: string) =>
  ({
    type: ["string", "null"],
    description: `${description}, hasta ${MOTIVO_DEL_CIERRE_MAXIMO} caracteres. ${AYUDA_RESERVADO}`,
  }) as const;

const pedidoDeCierre = {
  type: "object",
  additionalProperties: false,
  properties: {
    motivo: motivo("Obligatorio: por qué se cierran"),
    fotos: {
      type: ["array", "null"],
      // El tope lo informa el dominio (422); acá solo se acota el cuerpo.
      maxItems: 200,
      items: { type: "string", maxLength: 60 },
      description: `Los ids de las fotos, elegidas una por una: de 1 a ${MAXIMO_DE_FOTOS_POR_CIERRE}, de una sola línea`,
    },
  },
} as const;

const rechazo = {
  type: "object",
  additionalProperties: false,
  properties: { motivo: motivo("Obligatorio: por qué no se cierran") },
} as const;

const retiro = {
  type: "object",
  additionalProperties: false,
  properties: { motivo: motivo("Obligatorio: por qué se retira") },
} as const;

const cierre = {
  type: "object",
  required: [
    "id",
    "empresaId",
    "linea",
    "estado",
    "motivo",
    "fotos",
    "controlesSalteados",
    "pedidoPor",
    "pedidoEn",
    "respondidoPor",
    "respondidoEn",
    "motivoDelRechazo",
    "retiradoEn",
    "motivoDelRetiro",
  ],
  additionalProperties: false,
  properties: {
    id: texto,
    empresaId: texto,
    linea: texto,
    estado: { type: "string", enum: [...ESTADOS_DE_PEDIDO_DE_CIERRE] },
    motivo: texto,
    fotos: {
      type: "array",
      items: {
        type: "object",
        required: ["fotoId", "observacionId", "bienId", "nombre", "estado", "hallazgo", "encontrado"],
        additionalProperties: false,
        properties: {
          fotoId: texto,
          observacionId: texto,
          bienId: texto,
          nombre: texto,
          estado: { type: "string", description: "El estado actual de la foto: pendiente, guardada o fallida" },
          hallazgo: {
            type: "string",
            enum: [...HALLAZGOS_DEL_CIERRE_DE_FOTOS],
            description:
              "Lo que se encontró al pedir. No está (`archivo-ausente`) o no cumple la retención " +
              "(`sin-retencion-compliance`); o está y no se puede asentar: el contenido o su metadato no es el registrado " +
              "(`otra-huella`), no tiene huella (`archivo-sin-huella`), es de otro tipo (`otro-tipo`), el informe inicial de " +
              "la línea ya se cerró (`informe-inicial-cerrado`) o el bien ya no es transferido (`bien-no-transferido`)",
          },
          encontrado: {
            type: ["object", "null"],
            description:
              "El archivo que está en el almacén en el lugar de la foto. `null` si no hay ninguno, o si el pedido es de " +
              "antes de que se anotara",
            required: ["version", "huella"],
            additionalProperties: false,
            properties: {
              version: texto,
              huella: {
                type: ["string", "null"],
                description:
                  "SHA-256 recalculado de su contenido entero: si no es la `huella` de la foto, el archivo es otro. `null` si " +
                  "no se leyó entero: supera el tamaño máximo; no cumple la retención y no hizo falta leerlo para comprobar " +
                  "el almacén; el almacén no dijo su largo y es más largo que el esperado; o no tiene huella en el " +
                  "almacén, es más largo que el registrado y no se terminó de bajar: su tamaño ya prueba que es otro. En pedidos de antes, también " +
                  "si no tenía huella en el almacén y era más largo que el registrado",
              },
            },
          },
        },
      },
    },
    controlesSalteados: {
      type: "array",
      description:
        "Las fotos guardadas que se saltearon al comprobar el almacén, porque también se perdieron: se usó la siguiente " +
        "que estaba bien de cada lado. Van de la que se subió antes a la que se subió después. Una o varias pueden ser " +
        "de un período en que el sistema usó otro almacén. Vacía si la más cercana a cada foto estaba bien",
      items: {
        type: "object",
        required: ["fotoId", "observacionId", "bienId", "hallazgo", "subidaEn", "fotos"],
        additionalProperties: false,
        properties: {
          fotoId: { ...idONulo, description: "`null` si es de otra empresa o está fuera del alcance de quien lee" },
          observacionId: idONulo,
          bienId: idONulo,
          hallazgo: { type: "string", enum: [...HALLAZGOS_DE_FOTO_PERDIDA] },
          subidaEn: {
            ...instante,
            description:
              "Cuándo se subió esa foto guardada (su último intento). Va también con los ids en `null`: se compara con " +
              "los cambios de configuración del almacén",
          },
          fotos: { type: "array", items: texto, description: "Por cuáles de las fotos del pedido se la miró" },
        },
      },
    },
    pedidoPor: texto,
    pedidoEn: instante,
    respondidoPor: { type: ["string", "null"], description: "Quién lo confirmó o lo rechazó: otra persona" },
    respondidoEn: { type: ["string", "null"], format: "date-time" },
    motivoDelRechazo: { type: ["string", "null"] },
    retiradoEn: { type: ["string", "null"], format: "date-time", description: "Cuándo lo retiró quien lo pidió" },
    motivoDelRetiro: { type: ["string", "null"] },
  },
} as const;

const paginaDeCierres = {
  type: "object",
  required: ["cierres", "siguiente"],
  additionalProperties: false,
  properties: { cierres: { type: "array", items: cierre }, siguiente },
} as const;

const paginaDeFotosSinConciliar = {
  type: "object",
  required: ["fotos", "siguiente"],
  additionalProperties: false,
  properties: {
    fotos: {
      type: "array",
      items: {
        type: "object",
        required: [
          "fotoId",
          "observacionId",
          "bien",
          "linea",
          "ramal",
          "nombre",
          "huella",
          "registradaEn",
          "pendienteDesde",
          "pedidoDeCierreId",
        ],
        additionalProperties: false,
        properties: {
          fotoId: texto,
          observacionId: texto,
          bien: {
            type: "object",
            required: ["id", "tipo", "descripcion"],
            additionalProperties: false,
            properties: { id: texto, tipo: texto, descripcion: texto },
          },
          linea: texto,
          ramal: { type: ["string", "null"] },
          nombre: texto,
          huella: { type: "string", description: "SHA-256 del archivo que se intentó subir" },
          registradaEn: instante,
          pendienteDesde: { ...instante, description: "El último intento de subirla" },
          pedidoDeCierreId: { type: ["string", "null"], description: "El pedido de cierre abierto que la incluye" },
        },
      },
    },
    siguiente,
  },
} as const;

const paginaDeGuardadasPerdidas = {
  type: "object",
  required: ["fotos", "siguiente"],
  additionalProperties: false,
  properties: {
    fotos: {
      type: "array",
      items: {
        type: "object",
        required: ["fotoId", "observacionId", "bien", "linea", "ramal", "nombre", "huella", "hallazgo", "registradaEn"],
        additionalProperties: false,
        properties: {
          fotoId: texto,
          observacionId: texto,
          bien: {
            type: "object",
            required: ["id", "tipo", "descripcion"],
            additionalProperties: false,
            properties: { id: texto, tipo: texto, descripcion: texto },
          },
          linea: texto,
          ramal: idONulo,
          nombre: texto,
          huella: { type: "string", description: "SHA-256 del archivo que se guardó" },
          hallazgo: {
            type: "string",
            enum: [...HALLAZGOS_DE_FOTO_PERDIDA],
            description:
              "El último hallazgo nuevo. Si el almacén repite una respuesta que ya estaba registrada, no se registra de " +
              "nuevo y se sigue viendo este",
          },
          registradaEn: { ...instante, description: "Desde cuándo se conoce ese hallazgo" },
        },
      },
    },
    siguiente,
  },
} as const;

const erroresDeLectura = {
  400: problema("Filtro mal formado"),
  401: problema("Sin token o token inválido"),
  403: problema("Solo el rol concesionario"),
} as const;
const errores = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
} as const;
const erroresDelAlmacen = {
  503: problema(
    "No se pudo comprobar el almacén o no respondió por una foto (`almacen-sin-comprobar`), o la API no lo tiene " +
      "configurado (`almacen-no-configurado`): no se cierra ninguna",
  ),
} as const;
const noCerrables =
  "una foto ya no está pendiente (`foto-no-pendiente`), puede tener la subida en curso (`foto-con-carga-en-curso`), " +
  "está en otro pedido abierto (`foto-con-pedido-abierto`) o la tiene tomada otra operación (`foto-ocupada`)";

export function registrarRutasDelCierreDeFotos(app: FastifyInstance, dependencias: DependenciasDeBienes): void {
  const leer = { accion: "leer", recurso: "bienes.observacion" } as const;
  const escribir = { accion: "escribir", recurso: "bienes.observacion" } as const;

  app.get<{ Querystring: FiltroDeFotosSinConciliar }>(
    SIN_CONCILIAR,
    {
      config: { permiso: leer },
      schema: {
        summary: "Fotos pendientes que la conciliación ya no resuelve sola (REQ-BIE-005)",
        description:
          "Solo el concesionario, las de su empresa y su alcance: pendientes desde hace más de dos horas, con su línea, " +
          "su bien y desde cuándo. No consulta el almacén: puede incluir fotos que están y esperan a las perdidas de su " +
          "línea. Paginadas por id.",
        tags: TAGS,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { linea: codigo, bienId: { type: "string", maxLength: 60 }, ...paginado },
        },
        response: { 200: paginaDeFotosSinConciliar, ...erroresDeLectura },
      },
    },
    (request) => listarFotosSinConciliar(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDeFotosGuardadasPerdidas }>(
    GUARDADAS_PERDIDAS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Fotos guardadas que no se encontraron en el almacén, para investigarlas (REQ-BIE-005)",
        description:
          "Solo el concesionario, las de su empresa y su alcance. Son las que se encontraron al comprobar el almacén para " +
          "pedir o confirmar un cierre: no revisa todas las guardadas. La foto sigue guardada. Paginadas por id.",
        tags: TAGS,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { linea: codigo, ...paginado },
        },
        response: { 200: paginaDeGuardadasPerdidas, ...erroresDeLectura },
      },
    },
    (request) => listarFotosGuardadasPerdidas(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDeCierresDeFotos }>(
    CIERRES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Pedidos de cierre de fotos perdidas que el usuario puede ver (REQ-BIE-005)",
        description:
          "Solo el concesionario, los de su empresa con todas sus fotos en su alcance. Con `porResponder`, solo los " +
          "que puede confirmar o rechazar: abiertos y pedidos por otra persona. Paginados por id.",
        tags: TAGS,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            estado: { type: "string", enum: [...ESTADOS_DE_PEDIDO_DE_CIERRE] },
            linea: codigo,
            porResponder: {
              type: "boolean",
              description: "Con `true`, solo los abiertos que pidió otra persona",
            },
            ...paginado,
          },
        },
        response: { 200: paginaDeCierres, ...erroresDeLectura },
      },
    },
    (request) => listarCierresDeFotos(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: EntradaDePedidoDeCierre }>(
    CIERRES,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Pide dar por perdidas fotos pendientes, con motivo escrito (REQ-BIE-005)",
        description:
          "Solo el concesionario. Comprueba el almacén y cada foto: entra la que no está o no cumple la retención. También la " +
          "que está y no se puede asentar, si se perdió la foto guardada más cercana: con esa sana, la conciliación la marca " +
          "sola. La que está bien no se cierra. " +
          "El almacén se comprueba con la foto guardada más cercana a cada una; si esa también se perdió, con la " +
          "siguiente que esté bien de cada lado (hacen falta una anterior y una posterior, salvo que en el almacén esté el " +
          "mismo contenido que se registró: ahí alcanza con la guardada más reciente): queda en " +
          "`controlesSalteados` y registrada para investigarla. " +
          "No cambia ninguna foto: lo tiene que confirmar otro usuario del concesionario con alcance sobre la línea.",
        tags: TAGS,
        body: pedidoDeCierre,
        response: {
          201: cierre,
          ...errores,
          403: problema("El rol no es concesionario"),
          404: problema("Una foto no existe, es de otra empresa o está fuera del alcance del usuario"),
          409: problema(`No se puede pedir: ${noCerrables}`),
          422: problema(
            "Falta el motivo, no hay fotos, se repiten o pasan el tope (`cierre-incompleto`), son de más de una línea " +
              "(`cierre-de-varias-lineas`) o una está en el almacén y la resuelve la conciliación (`foto-en-el-almacen`): no se " +
              "cierra a mano y sigue pendiente",
          ),
          ...erroresDelAlmacen,
        },
      },
    },
    async (request, reply) => {
      const pedido = await pedirCierreDeFotos(dependencias, usuarioDe(request), request.body, request.log);
      return reply.status(201).header("location", `${CIERRES}/${pedido.id}`).send(pedido);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${CIERRES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un pedido de cierre de fotos, con su motivo y sus fotos (REQ-BIE-005)",
        tags: TAGS,
        params: parametroId,
        response: {
          200: cierre,
          ...erroresDeLectura,
          404: problema("No existe, es de otra empresa o está fuera del alcance"),
        },
      },
    },
    (request) => leerCierreDeFotos(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<{ Params: { id: string } }>(
    `${CIERRES}/:id/confirmacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Confirma el cierre otro usuario del concesionario: las fotos quedan fallidas (REQ-BIE-005)",
        description:
          "No vuelve atrás. Comprueba de nuevo el almacén y cada foto; todo o nada: si una no se puede cerrar, o el " +
          "almacén responde por ella otra cosa que al pedir (también otra versión u otro contenido), no se cierra ninguna y " +
          "el pedido sigue abierto. Ningún archivo se borra: de la que está en el almacén, `encontrado` dice cuál es. " +
          "Antes de confirmar hay que mirar `controlesSalteados`: son fotos que el sistema guardó y ahora no encuentra " +
          "en el almacén, o encuentra sin la retención, y `subidaEn` dice cuándo fue el último intento de " +
          "subir cada una. Una sola alcanza para sospechar que en ese período el sistema usó otro almacén, y entonces " +
          "las fotos del pedido pueden estar en ese otro almacén: hay que buscarlas ahí antes de confirmar. Que la lista esté vacía " +
          "no descarta otro almacén: siempre hay que mirar antes si cambió la configuración del almacén. Cuándo se " +
          "intentó subir cada foto del pedido está en `pendienteDesde`, en el listado de fotos sin conciliar. El " +
          "sistema no distingue ese caso de una pérdida.",
        tags: TAGS,
        params: parametroId,
        response: {
          200: cierre,
          ...errores,
          403: problema("El rol no es concesionario, o es quien pidió el cierre (`separacion-de-funciones`)"),
          404: problema("El pedido no existe, es de otra empresa o está fuera del alcance"),
          409: problema(
            "No se puede confirmar: ya se respondió (`cierre-ya-respondido`) o se retiró (`cierre-retirado`), el almacén " +
              "responde por una foto otra cosa que al pedir, otra versión u otro contenido (`foto-con-otro-hallazgo`, que nombra cuáles: se rechaza y se " +
              "pide de nuevo) o se perdió otra foto guardada que el pedido no dice (`controles-distintos`, igual; " +
              "la perdida queda registrada en `/bienes/fotos-guardadas-perdidas`), " +
              noCerrables,
          ),
          422: problema("Una foto está en el almacén (`foto-en-el-almacen`): no se cierra a mano y sigue pendiente"),
          ...erroresDelAlmacen,
        },
      },
    },
    (request) => confirmarCierreDeFotos(dependencias, usuarioDe(request), request.params.id, request.log),
  );

  app.post<{ Params: { id: string }; Body: { motivo?: string | null } }>(
    `${CIERRES}/:id/rechazo`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Rechaza el cierre otro usuario del concesionario, con su motivo (REQ-BIE-005)",
        description: "Ninguna foto cambia: quedan pendientes y se pueden volver a pedir.",
        tags: TAGS,
        params: parametroId,
        body: rechazo,
        response: {
          200: cierre,
          ...errores,
          403: problema("El rol no es concesionario, o es quien pidió el cierre (`separacion-de-funciones`)"),
          404: problema("El pedido no existe, es de otra empresa o está fuera del alcance"),
          409: problema(
            "El pedido ya se respondió (`cierre-ya-respondido`), se retiró (`cierre-retirado`) o lo tiene tomado otra " +
              "operación (`foto-ocupada`)",
          ),
          422: problema("Falta el motivo del rechazo (`cierre-incompleto`)"),
        },
      },
    },
    (request) => rechazarCierreDeFotos(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<{ Params: { id: string }; Body: { motivo?: string | null } }>(
    `${CIERRES}/:id/retiro`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Retira el pedido de cierre quien lo pidió, mientras esté abierto y con su motivo (REQ-BIE-005)",
        description: "Ninguna foto cambia: quedan pendientes y se pueden volver a pedir.",
        tags: TAGS,
        params: parametroId,
        body: retiro,
        response: {
          200: cierre,
          ...errores,
          403: problema("El rol no es concesionario, o el pedido es de otra persona (`no-es-quien-pidio`)"),
          404: problema("El pedido no existe, es de otra empresa o está fuera del alcance"),
          409: problema(
            "El pedido ya se respondió (`cierre-ya-respondido`), ya se retiró (`cierre-retirado`) o lo tiene tomado otra " +
              "operación (`foto-ocupada`)",
          ),
          422: problema("Falta el motivo del retiro (`cierre-incompleto`)"),
        },
      },
    },
    (request) => retirarCierreDeFotos(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
