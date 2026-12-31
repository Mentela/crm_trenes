// Esquemas JSON de las rutas del inventario inicial firmado en el Acta de TdP (REQ-BIE-006) y de la línea de base de
// los dos primeros años con los reclamos de la AC (REQ-BIE-007): validan la forma de la entrada y alimentan el OpenAPI.
// Las reglas (las tres partes de la constancia del acta, las fechas, el informe cerrado, la calificación del 9.6.7) las
// aplica el dominio, con todas las faltas juntas en un 422.
import { DESTINATARIOS_DE_LA_HUELLA, MEDIOS_FEHACIENTES } from "../dominio/actaDelInventario.ts";
import { ESTADOS_DE_BIEN } from "../dominio/bienes.ts";
import { APOYOS_DE_LA_CONSTATACION } from "../dominio/constatacion.ts";
import { CALIFICACIONES_DE_RECLAMO, PARTES_DEL_ACTA } from "../dominio/lineaDeBase.ts";
import { EXISTENCIAS } from "../dominio/relevamiento.ts";
import {
  AYUDA_RESERVADO,
  AYUDA_SIN_PERSONAS,
  AYUDA_SOLO_EL_CARGO,
  AYUDA_SOLO_EL_NOMBRE,
} from "../dominio/textosEnLaAuditoria.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { informeConjunto } from "./esquemasDelInforme.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;
const textoONulo = (maxLength: number, description?: string) =>
  ({ type: ["string", "null"], maxLength, ...(description ? { description } : {}) }) as const;
const estadoONulo = { type: ["string", "null"], enum: [...ESTADOS_DE_BIEN, null] } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Inventario inicial (REQ-BIE-006)

export const pedidoDeCongelamiento = {
  type: "object",
  required: ["linea"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado.",
  properties: {
    linea: codigo,
    fechaDelActa: textoONulo(10, "AAAA-MM-DD del Acta de TdP: desde ahí corren los 2 años del contrato 9.6.7"),
    referenciaDelActa: textoONulo(300, `Número o identificación del acta. ${AYUDA_SIN_PERSONAS}`),
  },
} as const;

/** Un PDF en el cuerpo: el contenido en base64 (ADR 0017: el acta y la constancia de envío van al almacén). */
const pdfEnCuerpo = (description: string) =>
  ({
    type: ["object", "null"],
    additionalProperties: false,
    description,
    properties: {
      tipo: textoONulo(100, "Solo `application/pdf` (otro tipo, 415)"),
      contenido: { type: ["string", "null"], description: "El PDF en base64; hasta el tamaño máximo (si no, 413)" },
    },
  }) as const;

export const pedidoDeActa = {
  type: "object",
  additionalProperties: false,
  description:
    "El acta firmada fuera del sistema (ADR 0017, A): su PDF y la constancia de quién firmó según el acta, por parte. " +
    "Nada de esto dice que alguien firmó en el sistema.",
  properties: {
    archivo: pdfEnCuerpo("El PDF del acta firmada, con la huella del contenido impresa"),
    constancias: {
      type: ["array", "null"],
      maxItems: 10,
      description: "Contrato 5.4.2: una por parte (concesionario, Concedente y BCyL), con lo que figura en el acta",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          parte: textoONulo(30, PARTES_DEL_ACTA.join(", ")),
          representante: textoONulo(300, `Nombre del representante que figura en el acta. ${AYUDA_SOLO_EL_NOMBRE}`),
          documento: textoONulo(
            100,
            "Opcional: el documento del representante que figura en el acta. Dato personal reservado (Ley 25.326): se " +
              "guarda pero ninguna ruta lo devuelve, y la auditoría lleva solo el id con que se guardó",
          ),
          cargo: textoONulo(300, `Cargo o poder que figura en el acta. ${AYUDA_SOLO_EL_CARGO}`),
          fecha: textoONulo(10, "AAAA-MM-DD que figura en el acta junto a la parte"),
        },
      },
    },
  },
} as const;

export const pedidoDeComunicacion = {
  type: "object",
  additionalProperties: false,
  description: "Contrato 34.3: la comunicación fehaciente de la huella del contenido y la del PDF del acta.",
  properties: {
    medio: textoONulo(30, MEDIOS_FEHACIENTES.join(", ")),
    destinatarios: {
      type: ["array", "null"],
      maxItems: 10,
      items: { type: ["string", "null"], maxLength: 30, description: DESTINATARIOS_DE_LA_HUELLA.join(", ") },
    },
    fechaDeEnvio: textoONulo(10, "AAAA-MM-DD del envío"),
    constanciaDeEnvio: pdfEnCuerpo("La constancia de envío o recepción, en PDF"),
  },
} as const;

const sinVerificar = {
  type: "boolean",
  description: "No se pudo verificar: no coincide, pero no se vio una alteración (el detalle dice por qué)",
} as const;

const detalleDeLaComprobacion = {
  type: "string",
  description: "En palabras: qué documento y qué no coincidió, sin la clave ni la versión del almacén",
} as const;

/** Contrato 5.4.2 y 9.6.7; Ley 25.326, art. 9 (T1-381): sin la clave, la versión ni el bucket. */
const archivoGuardado = {
  type: "object",
  required: ["huella", "tamano"],
  additionalProperties: false,
  description: "El PDF guardado: se baja por su ruta (`…/pdf`). No dice dónde está en el almacén",
  properties: {
    huella: { type: "string", description: "SHA-256 que calculó el servidor; `almacen.leer` la verifica" },
    tamano: { type: "integer", description: "En bytes" },
  },
} as const;

const registroEncadenado = {
  type: "object",
  required: ["secuencia", "huella"],
  additionalProperties: false,
  description: "El registro de la auditoría que encadena el paso (ADR 0017, D)",
  properties: { secuencia: { type: "integer" }, huella: { type: "string" } },
} as const;

export const actaDelInventario = {
  type: "object",
  required: ["id", "huellaDelContenido", "archivo", "constancias", "cargadaPor", "cargadaEn", "registro"],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    huellaDelContenido: { type: "string", description: "La huella del contenido congelado, la impresa en el acta" },
    archivo: archivoGuardado,
    constancias: {
      type: "array",
      description: "Constancia de quién firmó según el acta: lo que figura en el PDF; lo verifica una persona",
      items: {
        type: "object",
        required: ["parte", "representante", "cargo", "fecha"],
        additionalProperties: false,
        properties: {
          parte: { type: "string", enum: PARTES_DEL_ACTA },
          representante: { type: "string" },
          documentoId: {
            type: "string",
            description:
              "Con qué id quedó guardado el documento, si se cargó: ninguna respuesta lo lleva. Puede figurar en el PDF del " +
              "acta, que bajan solo el concesionario y la CNRT",
          },
          cargo: { type: "string" },
          fecha: { type: "string" },
        },
      },
    },
    cargadaPor: { type: "string" },
    cargadaEn: { type: "string", format: "date-time" },
    registro: registroEncadenado,
  },
} as const;

export const comunicacionDeLaHuella = {
  type: "object",
  required: [
    "id",
    "medio",
    "destinatarios",
    "fechaDeEnvio",
    "huellaDelContenido",
    "huellaDelActa",
    "constanciaDeEnvio",
    "registradaPor",
    "registradaEn",
    "registro",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    medio: { type: "string", enum: MEDIOS_FEHACIENTES },
    destinatarios: { type: "array", items: { type: "string", enum: DESTINATARIOS_DE_LA_HUELLA } },
    fechaDeEnvio: { type: "string" },
    huellaDelContenido: { type: "string" },
    huellaDelActa: { type: "string", description: "SHA-256 del PDF del acta" },
    constanciaDeEnvio: archivoGuardado,
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
    registro: registroEncadenado,
  },
} as const;

const camposDelResumen = {
  id: { type: "string" },
  empresaId: { type: "string" },
  linea: { type: "string" },
  informeConjuntoId: { type: "string", description: "El informe conjunto cerrado del que sale (REQ-BIE-003)" },
  fechaDelActa: { type: "string" },
  referenciaDelActa: { type: "string" },
  finDeLaLineaDeBase: { type: "string", description: "AAAA-MM-DD, exclusive: 2 años desde la TdP (contrato 9.6.7)" },
  huella: {
    type: "string",
    description: "SHA-256 del JSON canónico del contenido: la que se imprime en el acta antes de firmarla (ADR 0017)",
  },
  bienes: { type: "integer" },
  enDiscrepancia: { type: "integer", description: "Bienes con alguna observación (contrato 6.1.5)" },
  congeladoPor: { type: "string", description: "Quién lo congeló: quien confirmó el pedido" },
  congeladoEn: { type: "string", format: "date-time" },
  pedidoId: {
    type: ["string", "null"],
    description: "El pedido del que salió; `null` solo si se congeló en un solo paso, antes de que se sacara esa ruta",
  },
  pedidoPor: { type: ["string", "null"], description: "Quién pidió congelarlo: otra persona que quien confirmó" },
} as const;

const requeridosDelResumen = Object.keys(camposDelResumen);

export const resumenDelInventarioInicial = {
  type: "object",
  required: requeridosDelResumen,
  additionalProperties: false,
  properties: camposDelResumen,
} as const;

const bienDelInforme = informeConjunto.properties.contenido.properties.bienes.items;

export const inventarioInicial = {
  type: "object",
  required: [...requeridosDelResumen, "contenido", "registro", "acta", "comunicaciones"],
  additionalProperties: false,
  properties: {
    ...camposDelResumen,
    registro: { anyOf: [registroEncadenado, { type: "null" }] },
    acta: { anyOf: [actaDelInventario, { type: "null" }] },
    comunicaciones: { type: "array", items: comunicacionDeLaHuella },
    contenido: {
      type: "object",
      required: ["empresaId", "linea", "informeConjuntoId", "fechaDelActa", "referenciaDelActa", "bienes"],
      additionalProperties: false,
      description: "Lo que se congeló: su huella es la del JSON canónico de este objeto, con todos sus campos",
      properties: {
        empresaId: { type: "string" },
        linea: { type: "string" },
        informeConjuntoId: { type: "string" },
        fechaDelActa: { type: "string" },
        referenciaDelActa: { type: "string" },
        sal: {
          type: "string",
          description:
            "Valor al azar de 32 bytes, en hexadecimal: sin él no se puede comprobar un nombre con la huella (Ley " +
            "25.326). Es reservado: no lo difundas con la huella. Falta en lo congelado antes de que se agregara",
        },
        bienes: {
          type: "array",
          items: {
            ...bienDelInforme,
            required: [...bienDelInforme.required, "version", "km", "estado"],
            properties: {
              ...bienDelInforme.properties,
              version: { type: "integer", description: "La versión del maestro que se congeló" },
              km: { type: ["number", "null"] },
              estado: { ...estadoONulo, description: "El estado inicial: la línea de base de los 2 años" },
            },
          },
        },
      },
    },
  },
} as const;

export const verificacionDelInventario = {
  type: "object",
  required: [
    "inventarioId",
    "huella",
    "huellaRecalculada",
    "integro",
    "comprobaciones",
    "actaCargada",
    "comunicadaA",
    "faltaComunicarA",
    "autoria",
  ],
  additionalProperties: false,
  properties: {
    inventarioId: { type: "string" },
    huella: { type: "string", description: "La guardada al congelar" },
    huellaRecalculada: { type: "string", description: "La del contenido tal como está hoy" },
    integro: {
      type: "boolean",
      description: "Todas las comprobaciones coinciden; false también si alguna no se pudo verificar",
    },
    comprobaciones: {
      type: "array",
      description: "Qué se comprobó (contenido, PDF del acta, constancia de envío) y contra qué",
      items: {
        type: "object",
        required: ["comprobado", "contra", "coincide", "detalle"],
        additionalProperties: false,
        properties: {
          comprobado: { type: "string", enum: ["contenido", "pdf-del-acta", "constancia-de-envio"] },
          contra: {
            type: "string",
            enum: [
              "huella-guardada",
              "almacen",
              "registro-del-congelamiento",
              "registro-de-la-carga-del-acta",
              "registro-de-la-comunicacion",
            ],
          },
          coincide: { type: "boolean" },
          sinVerificar,
          detalle: detalleDeLaComprobacion,
        },
      },
    },
    actaCargada: { type: "boolean" },
    comunicadaA: { type: "array", items: { type: "string" } },
    faltaComunicarA: { type: "array", items: { type: "string" } },
    autoria: { type: "string", description: "Quién firmó lo verifica una persona mirando el PDF" },
  },
} as const;

export const filtroDeInventarios = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeInventarios = {
  type: "object",
  required: ["inventarios", "siguiente"],
  additionalProperties: false,
  properties: {
    inventarios: { type: "array", items: resumenDelInventarioInicial },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const erroresDeLecturaDelInventario = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa o línea"),
} as const;

/** T1-458: también al pedir el congelamiento y al confirmar el pedido. */
export const sinLecturaDeLaRed = problema(
  "El sistema no tiene conectada la lectura del acta de la red (`acta-de-la-red-sin-conexion`): no se guarda nada",
);

const erroresDeCargaDePdf = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir (la CNRT es de solo lectura)"),
  404: problema("El inventario no existe, es de otra empresa o está fuera del alcance: no se sube nada"),
  413: problema("El PDF supera el tamaño máximo de las cargas de bienes: no se sube nada"),
  415: problema("El archivo no es un PDF: no se sube nada"),
  502: problema("El almacén no guardó el PDF: no se registró nada"),
  503: problema("La API no tiene configurado el almacén (`almacen-no-configurado`)"),
} as const;

export const erroresDeLaCargaDelActa = {
  ...erroresDeCargaDePdf,
  409: problema("El acta ya está cargada (no se edita ni se reemplaza) o el contenido ya no da su huella"),
  422: problema("Falta la constancia de alguna de las tres partes o el PDF (`acta-incompleta`, todas en `errores`)"),
} as const;

export const erroresDeLaComunicacion = {
  ...erroresDeCargaDePdf,
  409: problema("El contenido del inventario ya no da su huella"),
  422: problema(
    "Falta el medio, los destinatarios, la fecha o la constancia de envío (`comunicacion-incompleta`), o el acta " +
      "firmada no está cargada (`acta-sin-cargar`)",
  ),
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// La descarga de cada PDF del inventario y del reclamo (T1-381)

export const parametrosDeLaComunicacion = {
  type: "object",
  required: ["id", "comunicacionId"],
  properties: { id: { type: "string", maxLength: 60 }, comunicacionId: { type: "string", maxLength: 60 } },
} as const;

export const pdfEntregado = {
  description: "El PDF, byte por byte como se cargó",
  content: { "application/pdf": { schema: { type: "string", format: "binary" } } },
} as const;

export const erroresDeLaDescarga = {
  403: problema("El rol no baja este PDF, aunque lea el registro"),
  404: problema("El inventario, el reclamo o el documento no existe, o es de otra empresa, línea o ramal"),
  502: problema(
    "El almacén no respondió (`pdf-no-disponible`), no tiene el PDF o está mal configurado (`pdf-no-encontrado`), o lo " +
      "que tiene no es lo que dice el registro (`pdf-no-coincide`)",
  ),
  503: problema("La API no tiene configurado el almacén (`almacen-no-configurado`)"),
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Línea de base de un bien (REQ-BIE-007)

export const lineaDeBaseDelBien = {
  type: "object",
  required: [
    "bienId",
    "fecha",
    "inventarioInicial",
    "dentroDeLaLineaDeBase",
    "inicial",
    "actual",
    "comparable",
    "deterioro",
  ],
  additionalProperties: false,
  properties: {
    bienId: { type: "string" },
    fecha: { type: "string" },
    inventarioInicial: {
      type: ["object", "null"],
      required: ["id", "fechaDelActa", "finDeLaLineaDeBase"],
      additionalProperties: false,
      properties: { id: { type: "string" }, fechaDelActa: { type: "string" }, finDeLaLineaDeBase: { type: "string" } },
    },
    dentroDeLaLineaDeBase: { type: "boolean", description: "La fecha cae en los 2 años desde la TdP (9.6.7)" },
    inicial: {
      type: ["object", "null"],
      required: ["existencia", "estado", "version"],
      additionalProperties: false,
      properties: {
        existencia: { type: "string", enum: EXISTENCIAS },
        estado: estadoONulo,
        version: { type: "integer" },
      },
    },
    actual: {
      type: ["object", "null"],
      required: ["estado", "version"],
      additionalProperties: false,
      properties: { estado: estadoONulo, version: { type: "integer" } },
    },
    comparable: { type: "boolean" },
    deterioro: { type: "boolean", description: "«Deterioro respecto del inicio»: solo un estado peor" },
  },
} as const;

export const consultaDeLineaDeBase = {
  type: "object",
  additionalProperties: false,
  properties: { fecha: { ...fecha, description: "AAAA-MM-DD; por omisión, hoy en la Argentina" } },
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Reclamos de la AC (REQ-BIE-007)

const camposDeReclamo = {
  fecha: textoONulo(
    40,
    "AAAA-MM-DD del reclamo de la AC, o fecha y hora ISO 8601 (sin zona, hora argentina): se guarda la fecha argentina",
  ),
  referencia: textoONulo(300, `Nota, acta o expediente de la AC. ${AYUDA_SIN_PERSONAS}`),
  descripcion: textoONulo(4000, `Qué reclama la AC sobre el bien. ${AYUDA_RESERVADO}`),
  estadoConstatado: textoONulo(
    30,
    `El estado constatado que declara quien carga el reclamo (${ESTADOS_DE_BIEN.join(", ")}). Sin el acta de ` +
      "constatación de la AC no da el escudo del 9.6.7: solo puede marcar un deterioro (se compara el peor entre este " +
      "y el del maestro). El que cuenta es el que figura en el acta, cargado con ella (`POST …/:id/constatacion`)",
  ),
} as const;

export const nuevoReclamo = {
  type: "object",
  required: ["bienId"],
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado, que tiene que ser la del bien.",
  properties: { bienId: { type: "string", maxLength: 60 }, ...camposDeReclamo },
} as const;

export const cambiosDeReclamo = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  description:
    "Solo los campos que cambian. La empresa no cambia nunca; otro `bienId` mueve el reclamo a su ubicación si no " +
    "tiene estado constatado. La fecha, la referencia, el estado constatado y, con constatación, el bien son datos de " +
    "la AC: cambiarlos es 422 `reclamo-inmutable`.",
  properties: {
    bienId: { type: "string", maxLength: 60 },
    ...camposDeReclamo,
    version: { type: "integer", minimum: 1 },
  },
} as const;

export const comunicacionDeLaConstatacion = {
  type: "object",
  required: [
    "id",
    "medio",
    "destinatarios",
    "fechaDeEnvio",
    "huellaDelActa",
    "constanciaDeEnvio",
    "registradaPor",
    "registradaEn",
    "registro",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    medio: { type: "string", enum: MEDIOS_FEHACIENTES },
    destinatarios: { type: "array", items: { type: "string", enum: DESTINATARIOS_DE_LA_HUELLA } },
    fechaDeEnvio: { type: "string" },
    huellaDelActa: { type: "string", description: "SHA-256 del PDF del acta de constatación" },
    constanciaDeEnvio: archivoGuardado,
    registradaPor: { type: "string" },
    registradaEn: { type: "string", format: "date-time" },
    registro: registroEncadenado,
  },
} as const;

const constatacionDelReclamo = {
  type: ["object", "null"],
  required: [
    "id",
    "estadoConstatado",
    "constatadaPor",
    "fechaDeConstatacion",
    "archivo",
    "cargadaPor",
    "cargadaEn",
    "registro",
    "confirmacion",
    "comunicaciones",
  ],
  additionalProperties: false,
  description:
    "El acta de constatación de la AC adjunta (ADR 0017, A; T1-175), o `null` sin acta. Nada de esto dice que la AC " +
    "constató: quién constató lo verifica una persona mirando el PDF.",
  properties: {
    id: { type: "string" },
    estadoConstatado: { type: "string", enum: ESTADOS_DE_BIEN, description: "El que figura en el acta" },
    constatadaPor: {
      type: "object",
      required: ["nombre", "cargo"],
      additionalProperties: false,
      description: "Constancia de quién constató según el acta: lo que figura en el PDF",
      properties: { nombre: { type: "string" }, cargo: { type: "string" } },
    },
    fechaDeConstatacion: { type: "string" },
    archivo: archivoGuardado,
    cargadaPor: { type: "string", description: "Quién cargó el acta (aparte de quién cargó el reclamo)" },
    cargadaEn: { type: "string", format: "date-time" },
    registro: registroEncadenado,
    confirmacion: {
      type: ["object", "null"],
      required: ["id", "confirmadaPor", "confirmadaEn", "registro"],
      additionalProperties: false,
      description: "La confirmación de una persona distinta de quien cargó el acta; `null` hasta entonces",
      properties: {
        id: { type: "string" },
        confirmadaPor: { type: "string" },
        confirmadaEn: { type: "string", format: "date-time" },
        registro: registroEncadenado,
      },
    },
    comunicaciones: { type: "array", items: comunicacionDeLaConstatacion },
  },
} as const;

export const reclamo = {
  type: "object",
  required: [
    "id",
    "bienId",
    "empresaId",
    "linea",
    "ramal",
    "fecha",
    "referencia",
    "descripcion",
    "estadoConstatado",
    "constatacion",
    "version",
    "registradoPor",
    "registradoEn",
    "actualizadoPor",
    "actualizadoEn",
    "evaluacion",
  ],
  additionalProperties: false,
  properties: {
    id: { type: "string" },
    bienId: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    ramal: { type: ["string", "null"] },
    fecha: { type: "string" },
    referencia: { type: "string" },
    descripcion: { type: "string" },
    estadoConstatado: { ...estadoONulo, description: "El declarado al cargar el reclamo: sin acta no da el escudo" },
    constatacion: constatacionDelReclamo,
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
    actualizadoPor: { type: "string" },
    actualizadoEn: { type: "string", format: "date-time" },
    evaluacion: {
      type: "object",
      required: [
        "calificacion",
        "noSancionable",
        "cita",
        "detalle",
        "inventarioInicialId",
        "fechaDelActa",
        "inicial",
        "estadoAlReclamo",
        "constatacion",
      ],
      additionalProperties: false,
      description: "La calificación en la línea de base de los 2 años (contrato 9.6.7), calculada al leer",
      properties: {
        calificacion: { type: "string", enum: CALIFICACIONES_DE_RECLAMO },
        noSancionable: {
          type: "boolean",
          description:
            "Dentro de los 2 años, sin deterioro respecto del inicio y con el acta de constatación de la AC adjunta " +
            "con su huella, confirmada por otra persona y no anterior al Acta de TdP que rige",
        },
        cita: { type: ["string", "null"], description: "La cita del contrato 9.6.7 cuando aplica" },
        detalle: { type: "string" },
        inventarioInicialId: { type: ["string", "null"] },
        fechaDelActa: { type: ["string", "null"] },
        inicial: {
          type: ["object", "null"],
          required: ["existencia", "estado"],
          additionalProperties: false,
          properties: { existencia: { type: "string", enum: EXISTENCIAS }, estado: estadoONulo },
        },
        estadoAlReclamo: estadoONulo,
        constatacion: {
          type: "object",
          required: ["apoyo", "huellaDelActa", "detalle"],
          additionalProperties: false,
          description: "En qué se apoya la constatación: el acta adjunta con su huella o «sin acta de constatación»",
          properties: {
            apoyo: { type: "string", enum: APOYOS_DE_LA_CONSTATACION },
            huellaDelActa: { type: ["string", "null"] },
            detalle: { type: "string" },
            anteriorALaTdp: {
              type: "string",
              description:
                "Solo si el acta se marcó al congelar un inventario inicial y sigue siendo anterior al Acta de TdP que rige: " +
                "AAAA-MM-DD de esa TdP. No da el escudo del 9.6.7 y está para revisión. No hay ruta que la resuelva; deja " +
                "de estar si se congela otra línea del bien con una TdP no posterior al acta y esa pasa a regir",
            },
          },
        },
      },
    },
  },
} as const;

export const filtroDeReclamos = {
  type: "object",
  additionalProperties: false,
  properties: {
    bienId: { type: "string", maxLength: 60 },
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeReclamos = {
  type: "object",
  required: ["reclamos", "siguiente"],
  additionalProperties: false,
  properties: {
    reclamos: { type: "array", items: reclamo },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const erroresDeLecturaDeReclamos = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otra empresa, línea o ramal"),
} as const;

export const pedidoDeConstatacion = {
  type: "object",
  additionalProperties: false,
  description:
    "El acta (o el acuse) de constatación de la AC (ADR 0017, A): su PDF, el estado del bien que figura en ella y la " +
    "constancia de quién constató según el acta, en un solo paso. Nada de esto dice que la AC constató en el sistema.",
  properties: {
    estadoConstatado: textoONulo(30, `El estado que figura en el acta: ${ESTADOS_DE_BIEN.join(", ")}`),
    constatadaPor: {
      type: ["object", "null"],
      additionalProperties: false,
      properties: {
        nombre: textoONulo(300, `Nombre de quien constató según el acta. ${AYUDA_SOLO_EL_NOMBRE}`),
        cargo: textoONulo(300, `Cargo en la AC que figura en el acta. ${AYUDA_SOLO_EL_CARGO}`),
      },
    },
    fechaDeConstatacion: textoONulo(10, "AAAA-MM-DD de la constatación que figura en el acta"),
    archivo: pdfEnCuerpo("El PDF del acta de constatación"),
  },
} as const;

export const verificacionDeLaConstatacion = {
  type: "object",
  required: ["reclamoId", "integro", "comprobaciones", "quienConstato"],
  additionalProperties: false,
  properties: {
    reclamoId: { type: "string" },
    integro: {
      type: "boolean",
      description: "Hay acta y todas las comprobaciones coinciden; false también si alguna no se pudo verificar",
    },
    comprobaciones: {
      type: "array",
      items: {
        type: "object",
        required: ["comprobado", "contra", "coincide", "detalle"],
        additionalProperties: false,
        properties: {
          comprobado: { type: "string", enum: ["acta-de-constatacion", "confirmacion", "constancia-de-envio"] },
          contra: {
            type: "string",
            enum: [
              "almacen",
              "registro-de-la-constatacion",
              "registro-de-la-confirmacion",
              "registro-de-la-comunicacion",
            ],
          },
          coincide: { type: "boolean" },
          sinVerificar,
          detalle: detalleDeLaComprobacion,
        },
      },
    },
    quienConstato: { type: "string", description: "Quién constató lo verifica una persona mirando el PDF" },
  },
} as const;

const erroresDeLosPasosDeLaConstatacion = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir (la CNRT es de solo lectura)"),
  404: problema("El reclamo no existe, es de otra empresa o está fuera del alcance: no se sube nada"),
} as const;

/** T1-363: además del almacén sin configurar, la espera de la cabeza de la auditoría que vence. */
const auditoriaOcupada = problema(
  "La API no tiene configurado el almacén (`almacen-no-configurado`), u otra escritura tiene tomada la auditoría desde " +
    "hace más de la espera máxima, 5 s por omisión (`auditoria-ocupada`, T1-363): no se guardó el registro y el PDF ya " +
    "subido queda auditado como intento rechazado. El header `Retry-After` dice en cuántos segundos reintentar.",
);

export const erroresDeLaConstatacion = {
  ...erroresDeCargaDePdf,
  ...erroresDeLosPasosDeLaConstatacion,
  503: auditoriaOcupada,
  409: problema(
    "Esa acta (la misma huella SHA-256) ya está adjunta a otro reclamo (`conflicto`), u otro pedido tiene tomado el " +
      "reclamo o la misma acta desde hace más de la espera máxima, 5 s por omisión (`reclamo-ocupado`, T1-252), o se " +
      "está congelando un inventario inicial de la empresa y no terminó en ese tiempo (`reclamo-ocupado`, T1-369): no " +
      "se sube nada; volvé a intentarlo",
  ),
  422: problema(
    "Falta el estado que figura en el acta, quién constató, la fecha o el PDF (`constatacion-incompleta`, todas en " +
      "`errores`), o el reclamo ya tiene su acta (`reclamo-inmutable`)",
  ),
} as const;

export const erroresDeLaConfirmacion = {
  ...erroresDeLosPasosDeLaConstatacion,
  403: problema(
    "Ningún rol permite escribir (la CNRT es de solo lectura), o confirma quien cargó el acta " +
      "(`separacion-de-funciones`): no cambia nada",
  ),
  409: problema(
    "Otro pedido tiene tomado el reclamo desde hace más de la espera máxima, 5 s por omisión (`reclamo-ocupado`, " +
      "T1-307): no cambia nada; volvé a intentarlo",
  ),
  422: problema("El reclamo no tiene acta (`constatacion-sin-acta`) o ya está confirmada (`reclamo-inmutable`)"),
} as const;

export const erroresDelCambioDeLaConstatacion = {
  ...erroresDeLosPasosDeLaConstatacion,
  422: problema(
    "El acta de constatación no se cambia ni se borra (`reclamo-inmutable`); sin acta, `constatacion-sin-acta`",
  ),
} as const;

export const erroresDeLaComunicacionDeLaConstatacion = {
  ...erroresDeCargaDePdf,
  ...erroresDeLosPasosDeLaConstatacion,
  503: auditoriaOcupada,
  409: problema(
    "Otro pedido tiene tomado el reclamo desde hace más de la espera máxima, 5 s por omisión (`reclamo-ocupado`, " +
      "T1-252): no se sube nada; volvé a intentarlo",
  ),
  422: problema(
    "Falta el medio, los destinatarios, la fecha o la constancia de envío (`comunicacion-incompleta`), o el reclamo no " +
      "tiene el acta de constatación (`constatacion-sin-acta`)",
  ),
} as const;

export const erroresDeEscrituraDeReclamos = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("El reclamo, su bien o el bien nuevo están fuera del alcance del usuario"),
  409: problema(
    "Otra persona cambió el reclamo: volvé a cargarlo; o, en un cambio, otro pedido tiene tomado el reclamo desde hace " +
      "más de la espera máxima, 5 s por omisión (`reclamo-ocupado`, T1-307); o, en un alta o un cambio, se está " +
      "congelando un inventario inicial de la empresa y no terminó en ese tiempo (`reclamo-ocupado`, T1-369): no cambia " +
      "nada; volvé a intentarlo",
  ),
  422: problema(
    "Falta la fecha (no futura), la referencia de la AC o qué reclama, o el estado constatado no es de la escala " +
      "(`reclamo-invalido`, todas en `errores`); en un cambio, la fecha, la referencia o el estado constatado, o el " +
      "bien de un reclamo con estado constatado o con acta de constatación (`reclamo-inmutable`)",
  ),
} as const;
