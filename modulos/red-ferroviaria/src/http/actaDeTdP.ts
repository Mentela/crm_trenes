// Rutas del Acta de Toma de Posesión (T1-421; REQ-RED-022; contrato 5.4.1 y 5.4.2) con sus esquemas. El permiso de la
// ruta solo mira el rol: que sea el concesionario, su alcance, que confirme otra persona y todo lo que se controla antes
// de congelar lo hace `../aplicacion/actaDeTdP.ts`.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  actaDelUsuario,
  actasDelUsuario,
  confirmarActa,
  type DependenciasDelActa,
  descartarActa,
  type FiltroDeActas,
  pdfDelActa,
  registrarActa,
  textosQueSePuedenOmitir,
} from "../aplicacion/actaDeTdP.ts";
import { type EntradaDelActa, ESTADOS_DEL_ACTA, MOTIVO_MAXIMO } from "../dominio/actaDeTdP.ts";
import { TIPOS_DE_ELEMENTO } from "../dominio/inventarioDeInicio.ts";
import { CAMPOS_QUE_SE_OMITEN, MAXIMO_DE_OMISIONES, type OmisionPedida } from "../dominio/redRecibida.ts";
import { AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { camposDeImportacion, cursor, erroresDeLectura, fueraDeTramo, limite, siguiente } from "./esquemas.ts";
import {
  codigo,
  erroresDeEscritura,
  fecha,
  id,
  objeto,
  problema,
  respuesta,
  validarSinConvertirTipos,
} from "./esquemasDeEscritura.ts";

const ACTAS = "/red/actas-de-tdp";
const tags = ["Red ferroviaria · Acta de Toma de Posesión"];
const texto = { type: "string" } as const;
const huella = { type: "string", description: "SHA-256" } as const;
const entero = { type: "integer" } as const;
const instanteONulo = { type: ["string", "null"], description: "Fecha y hora; `null` si está pendiente" } as const;
const omision = {
  correccionId: {
    type: "string",
    pattern: "^[a-z-]{1,40}/[1-9]\\d{0,17}$",
    description: "El `correccionId` de `GET /red/actas-de-tdp/textos-corregidos`",
  },
  campo: { type: "string", enum: CAMPOS_QUE_SE_OMITEN },
} as const;
const params = objeto(["actaId"], { actaId: id });
type ConActa = { Params: { actaId: string } };

const camposDelActa = {
  actaId: id,
  linea: codigo,
  fechaDelActa: fecha,
  referenciaDelActa: texto,
  estado: { type: "string", enum: ESTADOS_DEL_ACTA },
  pdf: { type: "object", properties: { huella, tamano: entero } },
  huellaDelInventario: { ...huella, description: "SHA-256 del inventario que se congela al confirmarla" },
  registradaEn: { type: "string", format: "date-time" },
  registradaPorVos: { type: "boolean", description: "Si la registró quien pregunta: entonces la confirma otro" },
  respondidaEn: instanteONulo,
  motivoDelDescarte: { type: ["string", "null"] },
  inventarioId: { type: ["string", "null"], description: "El inventario congelado; `null` si no está confirmada" },
};
const acta = respuesta("El acta, sin los usuarios que la registraron y la respondieron", camposDelActa);
const actas = respuesta("De la más nueva a la más vieja", {
  actas: { type: "array", items: { type: "object", properties: camposDelActa } },
  siguiente,
});
const actaConLoQueSeCongela = respuesta("El acta y, si está pendiente, lo que se va a congelar", {
  ...camposDelActa,
  textosOmitidos: {
    type: "array",
    description:
      "Los textos anteriores a una corrección que quien registró el acta pidió no congelar: qué corrección, qué campo y, " +
      "solo para el concesionario, por qué. El texto no se muestra",
    items: { type: "object", properties: { ...omision, motivo: texto } },
  },
  seCongela: {
    type: ["object", "null"],
    properties: {
      cantidades: {
        type: "object",
        description: "Cuántos elementos de cada tipo",
        properties: Object.fromEntries(TIPOS_DE_ELEMENTO.map((tipo) => [tipo, entero])),
      },
      estacionesMasAllaDelLimite: {
        type: ["array", "null"],
        description:
          "Las estaciones de la línea que están más allá de un límite de la concesión, con el `limiteId` que las deja " +
          "afuera. No cuentan como recibidas; quedan escritas aparte en el inventario. Si alguna está ahí por un km mal " +
          "cargado, no se confirma: se descarta el acta, se le corrige el nombre a la estación para dejarlo libre, recién " +
          "después se la da de baja, y se carga de nuevo con su km. `null` en un acta de un formato anterior",
        items: {
          type: "object",
          properties: { estacionId: id, nombre: texto, ramal: codigo, km: { type: "number" }, limiteId: id },
        },
      },
      cambioLaRed: { type: "boolean", description: "La red no es la que se registró: confirmar responde 409" },
      filas: {
        type: "object",
        description: "Filas de los listados del pliego cargadas con observación o rechazadas",
        properties: { observadas: entero, rechazadas: entero },
      },
      importaciones: { type: "array", items: { type: "object", properties: camposDeImportacion } },
      sinDato: {
        type: "object",
        description:
          "Lo que se congelaría sin dato el día del acta. Los km sin Clase de Vía recibida, sin velocidad y sin carga por " +
          "eje cuentan todos los tramos que se congelan; los de superestructura, solo la red operativa",
        properties: {
          kmDeClaseRecibida: { type: "number" },
          kmDeVelocidad: { type: "number" },
          kmDeCargaPorEje: { type: "number" },
          kmDeSuperestructura: { type: "number" },
          pasosANivel: entero,
          pasosSinCondicionLegal: { ...entero, description: "Pasos que se congelarían sin condición legal" },
          obrasDeArte: entero,
        },
      },
      actaDeBienes: {
        type: "string",
        enum: ["coincide", "no-coincide", "sin-congelar", "sin-conexion"],
        description: "Contra el inventario inicial de bienes; con `sin-conexion`, confirmar responde 503",
      },
    },
  },
  fueraDeTramo: {
    ...fueraDeTramo,
    type: ["array", "null"],
    description:
      `A la fecha del acta. ${fueraDeTramo.description}. Es un aviso: no frena la confirmación. ` +
      "`null` si el acta no está pendiente",
  },
});

// La fecha, la referencia y el PDF no van como obligatorios: si faltan, 422 con todas las faltas y no un 400.
const altaDeActa = objeto(["linea"], {
  linea: codigo,
  fechaDelActa: { ...fecha, description: "AAAA-MM-DD, no posterior a hoy. Obligatoria: sin ella, 422" },
  referenciaDelActa: {
    type: "string",
    maxLength: 300,
    description: `La misma del inventario inicial de bienes. Obligatoria: sin ella, 422. ${AYUDA_SIN_PERSONAS}`,
  },
  archivo: {
    type: "object",
    additionalProperties: false,
    properties: { tipo: texto, contenido: { type: "string", description: "El PDF en base64" } },
    description: "El acta firmada, en PDF. Obligatoria: sin ella, 422",
  },
  omisiones: {
    type: "array",
    maxItems: MAXIMO_DE_OMISIONES,
    description:
      "Los textos anteriores a una corrección que no se congelan, uno por uno (Ley 25.326). Si no va, se congelan todos. En " +
      "el inventario queda que se omitió, con el motivo y el id de la corrección. Un valor de estado (calificación, " +
      "situación, km, clase o tipo) no se omite: 422 `omision-de-un-valor-de-estado`. Responde 422 `omision-invalida`, con el " +
      "id de la corrección y sin repetir el texto, si el texto omitido queda a la vista en la historia del mismo dato: escrito " +
      "de otra forma o entero dentro de otro texto anterior, que se omite también; o en el que vale hoy, que primero hay que " +
      "corregir. No cuentan mayúsculas, tildes, espacios ni puntuación. Un texto que tiene solo una parte del omitido no se " +
      "rechaza: conviene leer todos los de ese dato en `textos-corregidos`",
    items: objeto(["correccionId", "campo"], {
      correccionId: omision.correccionId,
      campo: { type: "string", pattern: "^[a-zA-Z-]{1,40}$", description: CAMPOS_QUE_SE_OMITEN.join(" o ") },
      motivo: {
        type: "string",
        maxLength: MOTIVO_MAXIMO,
        description:
          "Obligatorio: sin motivo, o sin ninguna letra ni número, 422. Se congela y no se puede cambiar. No puede repetir un " +
          "texto que se omite en esta acta ni dos de sus palabras, juntas o no, en cualquier orden y sin contar mayúsculas, " +
          "tildes, puntuación ni partículas como «de» o «la»: 422. Una sola palabra en común no se rechaza, así que hay que " +
          `leerlo antes de confirmar. ${AYUDA_SIN_PERSONAS}`,
      },
    }),
  },
});
const textosCorregidos = respuesta("En el orden en que se congelan", {
  correcciones: {
    type: "array",
    items: {
      type: "object",
      properties: {
        ...omision,
        de: {
          type: "object",
          properties: { tipo: { type: "string", enum: ["linea", "ramal", "estacion", "fila-del-listado"] }, id: texto },
        },
        anterior: { ...texto, description: "Lo que decía antes: se congela si no se omite" },
        corregido: { type: ["string", "null"], description: "`null` si quedó sin dato" },
      },
    },
  },
});
const descarte = objeto([], {
  motivo: {
    type: "string",
    maxLength: MOTIVO_MAXIMO,
    description: `Obligatorio: sin motivo, 422. ${AYUDA_SIN_PERSONAS}`,
  },
});

const sinAlcance = problema("No es del concesionario, o su alcance no cubre la línea entera");
const delAlmacen = {
  502: problema("El almacén no respondió o no guardó el PDF: no se registró ni se congeló nada"),
  503: problema("La API no tiene conectado el almacén, o la lectura del acta de bienes al confirmar"),
};
const erroresAlRegistrar = {
  ...erroresDeEscritura,
  403: sinAlcance,
  409: problema("La línea ya tiene su acta, o una pendiente, o el acta no es la del inventario inicial de bienes"),
  413: problema("El pedido es demasiado grande: el PDF solo, o el PDF y los textos omitidos juntos. No se guardó nada"),
  415: problema("El archivo no es un PDF"),
  422: problema(
    "Falta la fecha, la referencia o el PDF; la fecha es posterior a hoy; o la línea no tiene red ese día; o " +
      "una omisión no se puede hacer",
  ),
  ...delAlmacen,
};
const erroresAlConfirmar = {
  ...erroresDeEscritura,
  403: problema("No es del concesionario con alcance sobre la línea entera, o es quien registró el acta"),
  409: problema(
    "El acta ya se respondió, la red de la línea cambió desde que se registró, el PDF no es el registrado, el acta no " +
      "es la del inventario inicial de bienes, o se registró con un formato anterior del inventario " +
      "(`acta-de-un-formato-anterior`): se descarta y se registra de nuevo",
  ),
  ...delAlmacen,
};
const erroresAlDescartar = {
  ...erroresDeEscritura,
  403: sinAlcance,
  409: problema("El acta ya se respondió"),
  422: problema("Falta el motivo"),
};

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Los bytes del PDF; `null` si no es base64: el caso de uso lo informa con las demás faltas (422). */
const desdeBase64 = (contenido: string | undefined) =>
  contenido && contenido.length % 4 === 0 && BASE64.test(contenido)
    ? new Uint8Array(Buffer.from(contenido, "base64"))
    : null;

type CuerpoDelActa = EntradaDelActa & {
  archivo?: { tipo?: string; contenido?: string };
  omisiones?: OmisionPedida[];
};

export function montarActasDeTdP(app: FastifyInstance, deps: DependenciasDelActa): void {
  const leer = { accion: "leer", recurso: "red-ferroviaria.red" } as const;
  const escribir = { accion: "escribir", recurso: "red-ferroviaria.red" } as const;
  // El PDF va en base64 dentro del JSON: ocupa 4/3, más un margen para el resto del cuerpo.
  // Sin el tamaño máximo de la composición queda el cuerpo de omisión de la app (1 MiB): una ruta con más entra en el tope
  // común de cuerpos grandes de `apps/api`, que lista a mano las que alcanza.
  const maximo = deps.tamanoMaximoDeArchivo;
  const cuerpo = maximo === undefined ? {} : { bodyLimit: Math.ceil(maximo / 3) * 4 + 64 * 1024 };

  app.get<{ Querystring: FiltroDeActas }>(
    ACTAS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Actas de Toma de Posesión de cada línea: pendientes, confirmadas y descartadas (REQ-RED-022)",
        description: "Paginadas con cursor. Las ve quien tiene la línea en su alcance sin restricción de ramal.",
        tags,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { linea: codigo, estado: { type: "string", enum: ESTADOS_DEL_ACTA }, limite, cursor },
        },
        response: { 200: actas, ...erroresDeLectura },
      },
    },
    (request) => actasDelUsuario(deps.db, usuarioDe(request), request.query),
  );

  app.get<{ Querystring: { linea: string; fechaDelActa: string } }>(
    `${ACTAS}/textos-corregidos`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Los textos anteriores a una corrección que se pueden omitir al registrar el acta (REQ-RED-022)",
        description:
          "Los nombres de la línea, los ramales y las estaciones, y el «entre» de cada fila del listado de ramales, que " +
          "congelaría un acta con esa fecha, con el `correccionId` que pide `omisiones`. Solo el concesionario con alcance " +
          "sobre la línea entera: un texto anterior puede nombrar a una persona (Ley 25.326).",
        tags,
        querystring: objeto(["linea", "fechaDelActa"], { linea: codigo, fechaDelActa: fecha }),
        response: {
          200: textosCorregidos,
          ...erroresDeLectura,
          403: sinAlcance,
          404: problema("La línea no está en la red"),
          422: problema("La fecha es posterior a hoy"),
        },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      return textosQueSePuedenOmitir(deps, usuarioDe(request), request.query);
    },
  );

  app.get<ConActa>(
    `${ACTAS}/:actaId`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un acta y, si está pendiente, lo que se congela al confirmarla (REQ-RED-022)",
        description:
          "Cantidades por tipo, filas observadas, datos «sin dato», lo que está en km sin tramo el día del acta, las " +
          "estaciones más allá de un límite, los textos que se omiten y si la red cambió desde el registro.",
        tags,
        params,
        response: { 200: actaConLoQueSeCongela, ...erroresDeLectura },
      },
    },
    (request) => actaDelUsuario(deps, usuarioDe(request), request.params.actaId),
  );

  app.get<ConActa>(
    `${ACTAS}/:actaId/pdf`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un enlace de vida corta al PDF del acta firmada (REQ-RED-022)",
        description:
          "Solo el concesionario con alcance sobre la línea entera: el PDF nombra a quienes firmaron. Cada pedido queda " +
          "en la auditoría, con quién lo hizo.",
        tags,
        params,
        response: {
          200: respuesta("El enlace vence solo", { url: texto, expiraEnSegundos: entero }),
          ...erroresDeLectura,
          403: sinAlcance,
          503: problema("La API no tiene conectado el almacén"),
        },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      return pdfDelActa(deps, usuarioDe(request), request.params.actaId);
    },
  );

  app.post<{ Body: CuerpoDelActa }>(
    ACTAS,
    {
      config: { permiso: escribir },
      validatorCompiler: validarSinConvertirTipos,
      ...cuerpo,
      schema: {
        summary: "Registra el Acta de Toma de Posesión de una línea y la deja pendiente (REQ-RED-022)",
        description:
          "Solo el concesionario con alcance sobre la línea entera. Pendiente no congela nada ni cierra la carga " +
          "inicial: la confirma otra persona. Una sola pendiente por línea. Congela también los nombres, las estaciones, los " +
          "límites, los responsables, las causas y lo que decía cada dato antes de corregirse; `omisiones` deja afuera un " +
          "texto anterior.",
        tags,
        body: altaDeActa,
        response: { 201: acta, ...erroresAlRegistrar },
      },
    },
    async (request, reply) => {
      const { archivo, ...resto } = request.body;
      const pdf = archivo ? { tipo: archivo.tipo ?? null, contenido: desdeBase64(archivo.contenido) } : null;
      return reply.status(201).send(await registrarActa(deps, usuarioDe(request), { ...resto, archivo: pdf }));
    },
  );

  app.post<ConActa>(
    `${ACTAS}/:actaId/confirmacion`,
    {
      config: { permiso: escribir },
      validatorCompiler: validarSinConvertirTipos,
      schema: {
        summary:
          "Confirma el acta: congela la red de la línea y cierra su carga inicial, sin vuelta atrás (REQ-RED-022)",
        description:
          "La confirma otra persona del concesionario que la que la registró. Si la red de la línea cambió desde el " +
          "registro, 409: se descarta y se registra de nuevo (contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7).",
        tags,
        params,
        response: { 201: acta, ...erroresAlConfirmar },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await confirmarActa(deps, usuarioDe(request), request.params.actaId)),
  );

  app.post<ConActa & { Body: { motivo?: string } }>(
    `${ACTAS}/:actaId/descarte`,
    {
      config: { permiso: escribir },
      validatorCompiler: validarSinConvertirTipos,
      schema: {
        summary: "Descarta un acta pendiente, con motivo (REQ-RED-022)",
        description:
          "La rechaza otra persona o la retira quien la registró. No se borra, y la línea puede registrar otra. Una " +
          "confirmada no se descarta.",
        tags,
        params,
        body: descarte,
        response: { 201: acta, ...erroresAlDescartar },
      },
    },
    async (request, reply) =>
      reply.status(201).send(await descartarActa(deps, usuarioDe(request), request.params.actaId, request.body)),
  );
}
