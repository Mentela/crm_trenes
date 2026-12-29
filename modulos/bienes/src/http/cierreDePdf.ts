// Rutas del cierre manual de los PDF del acta del inventario inicial y de sus comunicaciones que quedaron pendientes
// (T1-534; REQ-BIE-006; contrato 5.4.2), con sus esquemas para la validación y el OpenAPI. `config.permiso` mira que el rol
// pueda leer o escribir; que sea el concesionario, el alcance sobre la línea entera, que responda otra persona y que
// retire quien pidió los exige el caso de uso.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  confirmarCierreDePdf,
  type DependenciasDeBienes,
  type EntradaDeCierreDePdf,
  type FiltroDeCierresDePdf,
  type FiltroDePdfs,
  leerCierreDePdf,
  listarCierresDePdf,
  listarPdfsAsentadosPerdidos,
  listarPdfsSinConciliar,
  pedirCierreDePdf,
  rechazarCierreDePdf,
  retirarCierreDePdf,
} from "../aplicacion/index.ts";
import {
  ESTADOS_DE_PEDIDO_DE_CIERRE,
  HALLAZGOS_DE_FOTO_PERDIDA,
  MOTIVO_DEL_CIERRE_MAXIMO,
} from "../dominio/cierreDeFotos.ts";
import { ESTADOS_DE_PDF_CERRADO, HALLAZGOS_DE_PDF } from "../dominio/cierreDePdf.ts";
import { AYUDA_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema, parametroId } from "./esquemas.ts";

const SIN_CONCILIAR = "/bienes/pdfs-sin-conciliar";
const PERDIDOS = "/bienes/pdfs-asentados-perdidos";
const CIERRES = "/bienes/cierres-de-pdf";
const TAGS = ["Bienes · inventario inicial y línea de base"];

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const texto = { type: "string" } as const;
const textoONulo = { type: ["string", "null"] } as const;
const instante = { type: "string", format: "date-time" } as const;
const linea = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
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

const objeto = <P extends Record<string, unknown>>(properties: P) => ({
  type: "object",
  required: Object.keys(properties),
  additionalProperties: false,
  properties,
});

const datosDelPdf = {
  intencionId: { type: "string", description: "La carga del PDF, registrada antes de subirlo" },
  inventarioId: texto,
  tipo: { type: "string", enum: ["acta", "constancia-de-envio"] },
  documentoId: { type: "string", description: "El acta o la comunicación que lo nombra, o que lo iba a nombrar" },
  huella: { type: "string", description: "SHA-256 del PDF que se cargó o se quiso cargar" },
  tamano: { type: "integer", description: "Bytes" },
  registradaEn: { ...instante, description: "Cuándo se intentó subir" },
} as const;

const hallazgoDelAsentado = {
  type: "string",
  enum: [...HALLAZGOS_DE_FOTO_PERDIDA],
  description: "Si no está en el almacén o si está sin la retención",
} as const;

const cierre = objeto({
  id: texto,
  empresaId: texto,
  linea: texto,
  estado: { type: "string", enum: [...ESTADOS_DE_PEDIDO_DE_CIERRE] },
  motivo: texto,
  pdf: objeto({ ...datosDelPdf, estado: { type: "string", description: "El estado actual del PDF" } }),
  hallazgo: {
    type: "string",
    enum: [...HALLAZGOS_DE_PDF],
    description:
      "Lo que se encontró en el almacén al pedir: no está (`archivo-ausente`); está y ningún acta ni comunicación lo " +
      "nombra (`sin-fila-que-lo-nombre`, `archivo-sin-huella`); lo que hay no es lo que se registró (`otra-huella`, " +
      "`tamano-distinto`, `otras-versiones-en-la-clave`, `no-es-la-version-registrada`); o alguien lo borró " +
      "(`marca-de-borrado`, `re-subida-despues-de-un-borrado`)",
  },
  quedaria: {
    type: "string",
    enum: [...ESTADOS_DE_PDF_CERRADO],
    description: "En qué estado queda el PDF si se confirma. Nunca asentado: a mano no se agrega un PDF al acta",
  },
  encontrado: {
    ...objeto({
      version: texto,
      huella: {
        ...textoONulo,
        description:
          "SHA-256 recalculado de lo que hay. `null` si no se leyó entero: supera el tamaño máximo; está tapado por una " +
          "marca de borrado y es más largo que el registrado; el almacén no dijo su largo y es más largo que el " +
          "esperado; o no tiene huella en el almacén, es más largo que el registrado y no se terminó de bajar: su tamaño " +
          "ya prueba que es otro. En pedidos de antes, también si no tenía huella en el almacén y era más largo que el registrado",
      },
    }),
    type: ["object", "null"],
    description: "La versión que se miró en el almacén; `null` si no está",
  },
  controlesSalteados: {
    type: "array",
    description:
      "Los PDF asentados que se saltearon al comprobar el almacén, porque también se perdieron, del que se subió antes " +
      "al que se subió después. Uno o varios pueden ser de un período en que el sistema usó otro almacén. Vacía si el " +
      "más cercano estaba bien",
    items: objeto({
      intencionId: { ...textoONulo, description: "`null` si es de otra empresa o está fuera del alcance de quien lee" },
      inventarioId: textoONulo,
      documentoId: textoONulo,
      hallazgo: hallazgoDelAsentado,
      subidaEn: {
        ...instante,
        description:
          "Cuándo se subió. Va también con los ids en `null`: se compara con los cambios de configuración del almacén",
      },
    }),
  },
  pedidoPor: texto,
  pedidoEn: instante,
  respondidoPor: { ...textoONulo, description: "Quién lo confirmó, lo rechazó o lo retiró" },
  respondidoEn: { type: ["string", "null"], format: "date-time" },
  motivoDeLaRespuesta: { ...textoONulo, description: "Por qué se rechazó o se retiró" },
});

const pdfSinConciliar = objeto({
  ...datosDelPdf,
  linea: texto,
  pedidoDeCierreId: { ...textoONulo, description: "El pedido de cierre abierto, si hay uno" },
});

const pdfAsentadoPerdido = objeto({
  ...datosDelPdf,
  linea: texto,
  hallazgo: {
    ...hallazgoDelAsentado,
    description:
      "El último hallazgo nuevo. Si el almacén repite una respuesta que ya estaba registrada, no se registra de nuevo y " +
      "se sigue viendo este",
  },
  perdidoDesde: { ...instante, description: "Desde cuándo se conoce ese hallazgo" },
});

const pagina = (campo: string, items: object) => objeto({ [campo]: { type: "array", items }, siguiente });
const filtro = (properties: object) => ({ type: "object", additionalProperties: false, properties });
const cuerpoConMotivo = (description: string) => filtro({ motivo: motivo(description) });

const errores = { 400: problema("Entrada mal formada"), 401: problema("Sin token o token inválido") } as const;
const erroresDeLectura = { ...errores, 403: problema("Solo el rol concesionario") } as const;
const erroresDelAlmacen = {
  503: problema(
    "No se pudo comprobar el almacén o no respondió por el PDF (`almacen-sin-comprobar`), o la API no lo tiene " +
      "configurado (`almacen-no-configurado`): no se cierra nada",
  ),
} as const;
const noEstaElPedido = problema("El pedido no existe, es de otra empresa o el alcance no cubre su línea entera");
const deOtraPersona = problema("El rol no es concesionario, o es quien pidió el cierre (`separacion-de-funciones`)");
const NO_CERRABLE =
  "ya no está pendiente (`pdf-no-pendiente`), puede tener la carga en curso (`pdf-con-carga-en-curso`) o lo tiene tomado " +
  "otra operación (`pdf-ocupado`)";
const YA_TERMINO = "ya se respondió (`cierre-ya-respondido`) o se retiró (`cierre-retirado`)";
const BIEN_GUARDADO =
  "está en el almacén y un acta o una comunicación lo nombra (`pdf-bien-guardado`): no se cierra a mano y sigue pendiente";

export function registrarRutasDelCierreDePdf(app: FastifyInstance, dependencias: DependenciasDeBienes): void {
  const leer = { accion: "leer", recurso: "bienes.inventario-inicial" } as const;
  const escribir = { accion: "escribir", recurso: "bienes.inventario-inicial" } as const;

  app.get<{ Querystring: FiltroDePdfs }>(
    SIN_CONCILIAR,
    {
      config: { permiso: leer },
      schema: {
        summary: "PDF del acta y de sus comunicaciones que la conciliación ya no resuelve sola (REQ-BIE-006)",
        description:
          "Solo el concesionario, los de su empresa y de las líneas que tiene enteras en su alcance: pendientes desde " +
          "hace más de dos horas. No consulta el almacén: puede incluir alguno que está bien. Paginados por id.",
        tags: TAGS,
        querystring: filtro({ linea, ...paginado }),
        response: { 200: pagina("pdfs", pdfSinConciliar), ...erroresDeLectura },
      },
    },
    (request) => listarPdfsSinConciliar(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDePdfs }>(
    PERDIDOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "PDF asentados que no se encontraron en el almacén, para investigarlos (REQ-BIE-006)",
        description:
          "Solo el concesionario, los de su empresa y de las líneas que tiene enteras en su alcance. Son los que se " +
          "encontraron al comprobar el almacén para pedir o confirmar un cierre: no revisa todos los asentados. El PDF " +
          "sigue asentado. Paginados por id.",
        tags: TAGS,
        querystring: filtro({ linea, ...paginado }),
        response: { 200: pagina("pdfs", pdfAsentadoPerdido), ...erroresDeLectura },
      },
    },
    (request) => listarPdfsAsentadosPerdidos(dependencias, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: FiltroDeCierresDePdf }>(
    CIERRES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Pedidos de cierre de PDF del acta que el usuario puede ver (REQ-BIE-006)",
        description:
          "Solo el concesionario, los de su empresa y de las líneas que tiene enteras en su alcance. Con " +
          "`porResponder`, solo los que puede confirmar o rechazar: abiertos y pedidos por otra persona. Paginados por id.",
        tags: TAGS,
        querystring: filtro({
          estado: { type: "string", enum: [...ESTADOS_DE_PEDIDO_DE_CIERRE] },
          linea,
          porResponder: { type: "boolean", description: "Con `true`, solo los abiertos que pidió otra persona" },
          ...paginado,
        }),
        response: { 200: pagina("cierres", cierre), ...erroresDeLectura },
      },
    },
    (request) => listarCierresDePdf(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: EntradaDeCierreDePdf }>(
    CIERRES,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Pide cerrar un PDF pendiente del acta o de una comunicación, con motivo escrito (REQ-BIE-006)",
        description:
          "Solo el concesionario. Mira el PDF en el almacén: entra el que no está y también el que está pero no es parte " +
          "de ningún acta ni comunicación, o no es lo que se registró. `quedaria` dice en qué estado queda. " +
          "El almacén se comprueba con el PDF asentado más cercano; si ese también se perdió, con el siguiente que esté " +
          "bien de cada lado: hacen falta uno anterior y uno posterior, salvo que el PDF esté en el almacén con el " +
          "contenido que se registró. El que se perdió queda en `controlesSalteados` y registrado para investigarlo. " +
          "No cambia el PDF: lo tiene que confirmar otro usuario del concesionario.",
        tags: TAGS,
        body: {
          type: "object",
          required: ["intencionId"],
          additionalProperties: false,
          properties: {
            intencionId: {
              type: "string",
              maxLength: 60,
              description: "El PDF, por su id en el listado de los sin conciliar",
            },
            motivo: motivo("Obligatorio: por qué se cierra"),
          },
        },
        response: {
          201: cierre,
          ...errores,
          403: problema("El rol no es concesionario"),
          404: problema("El PDF no existe, es de otra empresa o el alcance no cubre su línea entera"),
          409: problema(`No se puede pedir: ya tiene un pedido abierto (\`pdf-con-pedido-abierto\`), ${NO_CERRABLE}`),
          422: problema(`Falta el motivo (\`cierre-incompleto\`), o ${BIEN_GUARDADO}`),
          ...erroresDelAlmacen,
        },
      },
    },
    async (request, reply) => {
      const pedido = await pedirCierreDePdf(dependencias, usuarioDe(request), request.body, request.log);
      return reply.status(201).header("location", `${CIERRES}/${pedido.id}`).send(pedido);
    },
  );

  app.get<{ Params: { id: string } }>(
    `${CIERRES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un pedido de cierre de un PDF, con su motivo y lo que se encontró (REQ-BIE-006)",
        tags: TAGS,
        params: parametroId,
        response: { 200: cierre, ...erroresDeLectura, 404: noEstaElPedido },
      },
    },
    (request) => leerCierreDePdf(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<{ Params: { id: string } }>(
    `${CIERRES}/:id/confirmacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Confirma el cierre otro usuario del concesionario: el PDF queda como dice `quedaria` (REQ-BIE-006)",
        description:
          "No se deshace a mano. Ningún archivo del almacén se borra ni se mueve, y el PDF no pasa a ser parte del acta. " +
          "Mira de nuevo el PDF y el almacén: si encuentra otra cosa que al pedir, no cierra nada y el pedido sigue " +
          "abierto. Un PDF que queda `fallida` y aparece dentro de los 30 días de su registro lo vuelve a marcar la " +
          "conciliación. " +
          "Antes de confirmar hay que mirar `controlesSalteados`: son PDF que el sistema asentó y ahora no encuentra en " +
          "el almacén, o encuentra sin la retención, y `subidaEn` dice cuándo se subió cada uno. Uno solo alcanza para " +
          "sospechar que en ese período el sistema usó otro almacén, y entonces el PDF del pedido puede estar en ese " +
          "otro almacén: hay que buscarlo ahí antes de confirmar. Que la lista esté vacía no descarta otro almacén: " +
          "siempre hay que mirar antes si cambió la configuración del almacén, y compararla con `pdf.registradaEn`. El " +
          "sistema no distingue ese caso de una pérdida.",
        tags: TAGS,
        params: parametroId,
        response: {
          200: cierre,
          ...errores,
          403: deOtraPersona,
          404: noEstaElPedido,
          409: problema(
            `No se puede confirmar: el pedido ${YA_TERMINO}, se encuentra otra cosa que al pedir ` +
              "(`pdf-con-otro-hallazgo`: se rechaza y se pide de nuevo), se perdió otro PDF asentado que el pedido no dice " +
              "(`controles-distintos`, igual; el perdido queda registrado en `/bienes/pdfs-asentados-perdidos`), o el " +
              `PDF ${NO_CERRABLE}`,
          ),
          422: problema(`El PDF ${BIEN_GUARDADO}`),
          ...erroresDelAlmacen,
        },
      },
    },
    (request) => confirmarCierreDePdf(dependencias, usuarioDe(request), request.params.id, request.log),
  );

  const terminar = (
    que: "rechazo" | "retiro",
    caso: typeof rechazarCierreDePdf,
    { summary, porque, prohibido }: { summary: string; porque: string; prohibido: ReturnType<typeof problema> },
  ) =>
    app.post<{ Params: { id: string }; Body: { motivo?: string | null } }>(
      `${CIERRES}/:id/${que}`,
      {
        config: { permiso: escribir },
        schema: {
          summary,
          description: "El PDF no cambia: sigue pendiente y se puede volver a pedir.",
          tags: TAGS,
          params: parametroId,
          body: cuerpoConMotivo(porque),
          response: {
            200: cierre,
            ...errores,
            403: prohibido,
            404: noEstaElPedido,
            409: problema(`El pedido ${YA_TERMINO}, o lo tiene tomado otra operación (\`pdf-ocupado\`)`),
            422: problema("Falta el motivo (`cierre-incompleto`)"),
          },
        },
      },
      (request) => caso(dependencias, usuarioDe(request), request.params.id, request.body),
    );
  terminar("rechazo", rechazarCierreDePdf, {
    summary: "Rechaza el cierre otro usuario del concesionario, con su motivo (REQ-BIE-006)",
    porque: "Obligatorio: por qué no se cierra",
    prohibido: deOtraPersona,
  });
  terminar("retiro", retirarCierreDePdf, {
    summary: "Retira el pedido de cierre quien lo pidió, mientras esté abierto y con su motivo (REQ-BIE-006)",
    porque: "Obligatorio: por qué se retira",
    prohibido: problema("El rol no es concesionario, o el pedido es de otra persona (`no-es-quien-pidio`)"),
  });
}
