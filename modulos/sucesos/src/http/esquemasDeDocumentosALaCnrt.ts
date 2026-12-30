// Esquemas JSON de las rutas del parte diario y del registro semestral emitidos y de su envío a la CNRT (T1-72): validan la
// entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades.
import { CANALES_DE_COMUNICACION } from "../dominio/comunicaciones.ts";
import { CAUSAS_DE_ANULACION } from "../dominio/remisionALaCnrt.ts";
import { DECISIONES_SOBRE_EL_ENVIO } from "../dominio/validacionDeEnvio.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

const comunes = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  404: problema("No existe, o el usuario no ve entera la línea de esa empresa"),
} as const;
const sinAlmacen = { 503: problema("El almacén de archivos no está configurado") } as const;

export const erroresDeLectura = { ...comunes, 403: problema("Ningún rol permite leer") } as const;
export const erroresDelArchivo = {
  ...comunes,
  ...sinAlmacen,
  403: problema("Ningún rol permite leer, o la constancia es solo del concesionario de la empresa"),
} as const;
export const erroresDeEmision = {
  ...comunes,
  ...sinAlmacen,
  403: problema(
    "Ningún rol permite escribir, el usuario no es del concesionario, o no ve todas las empresas y la línea entera",
  ),
  409: problema(
    "El período llegó al tope de documentos emitidos, un texto marcado cambió después de leerlo, el corte ya está emitido " +
      "con otras reservas, un texto reservado a mano en un documento anterior, de cualquier empresa, saldría en claro, u otra " +
      "causa u otra medida dice lo mismo que uno reservado y saldría en claro",
  ),
  422: problema(
    "Línea fuera de la concesión, período inválido o sin terminar a la fecha de corte, corte futuro, o una reserva sin " +
      "motivo, repetida o sobre un texto que no sale en el documento",
  ),
} as const;
export const erroresDeEnvio = {
  ...comunes,
  ...sinAlmacen,
  403: problema("Ningún rol permite escribir, o el usuario no es del concesionario"),
  409: problema(
    "La huella no es la del documento, el envío ya está registrado, el documento llegó al tope de envíos, o lleva en claro " +
      "un texto reservado a mano, u otro que dice lo mismo, y falta `confirmaEnClaro`",
  ),
  413: problema("El archivo supera el tamaño máximo"),
  415: problema("El archivo no es un PDF, JPEG o PNG, o su contenido no es del tipo declarado"),
  422: problema(
    "Envío inválido: hora anterior a la emisión o futura, canal no escrito, sin destinatario o constancia, o " +
      "`confirmaEnClaro` sin motivo o sin nada que confirmar",
  ),
} as const;
export const erroresDeValidacion = {
  ...comunes,
  403: problema(
    "Sin el cargo de Jefe de UP de la línea, o es quien registró el envío o, tras un rechazo, quien registró el rechazado",
  ),
  409: problema(
    "El envío ya se validó, está anulado o no está a validar, o el rechazo anterior no es el de `rechazoAnteriorId`",
  ),
  422: problema("Fundamento muy corto, con datos personales reservados o con un texto entero que se reservó a mano"),
} as const;
export const erroresDeAnulacion = {
  ...comunes,
  403: problema("Ningún rol permite escribir, o el usuario no es del concesionario de la empresa"),
  409: problema("El envío ya está anulado, o tiene una decisión que no es la de `validacionId`"),
  422: problema("Sin causa, sin motivo, o el motivo es muy corto"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const instante = { type: "string", description: "ISO 8601 con zona horaria" } as const;
const instanteONulo = { type: ["string", "null"], description: "ISO 8601 con zona horaria" } as const;
const texto = { type: "string" } as const;
const huella = { type: "string", pattern: "^[0-9a-f]{64}$", description: "SHA-256 del PDF, en hexadecimal" } as const;
const tipo = { type: "string", enum: ["parte_diario", "registro_semestral"] } as const;
const periodo = {
  type: "string",
  maxLength: 10,
  pattern: "^(\\d{4}-\\d{2}-\\d{2}|[1-9]\\d{0,2})$",
  description: "El día del parte (AAAA-MM-DD, hora argentina) o el número del semestre de la concesión",
} as const;

const deId = (prefijo: string) =>
  ({
    type: "object",
    required: ["id"],
    properties: { id: { type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$` } },
  }) as const;
export const parametroDeDocumento = deId("inf");
export const parametroDeEnvio = deId("env");

export const filtroDeDocumentos = {
  type: "object",
  additionalProperties: false,
  properties: {
    tipo,
    linea: codigo,
    periodo,
    despuesDe: { type: "string", maxLength: 200, description: "El `siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const periodoRemitido = {
  type: "object",
  required: ["tipo", "linea", "periodo"],
  additionalProperties: false,
  properties: { tipo, linea: codigo, periodo },
} as const;

export const pedidoDeDocumento = {
  type: "object",
  required: ["tipo", "linea", "periodo", "corte"],
  additionalProperties: false,
  properties: {
    tipo,
    linea: codigo,
    periodo,
    corte: {
      type: "string",
      maxLength: 40,
      pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,3})?)?(Z|[+-]\\d{2}:\\d{2})$",
      description: "Lo cargado hasta esta hora: desde el fin del período y no posterior a ahora",
    },
    reservas: {
      type: "array",
      maxItems: 200,
      description:
        "Solo en el registro semestral: las causas y las medidas que tienen que salir «[reservado] a mano» porque nombran a " +
        "alguien que el filtro no reconoce (Ley 25.326)",
      items: {
        type: "object",
        // Sin el motivo responde el 422 del dominio.
        required: ["campo", "id", "version", "texto"],
        additionalProperties: false,
        properties: {
          campo: { type: "string", enum: ["causas", "medidas"] },
          id: {
            type: "string",
            pattern: "^(med|inv)_[0-9a-f-]{36}$",
            description: "El de la medida o, si es una causa, el del informe de investigación que la lleva",
          },
          version: { type: "integer", minimum: 1, description: "La de la medida o del informe que se leyó" },
          texto: { type: "string", minLength: 1, description: "La causa o la descripción, entera y como se leyó" },
          enClaro: {
            type: "boolean",
            description:
              "Está reservado a mano, o dice lo mismo que uno que lo está, y en este documento sale igual. Si no, 422. El filtro " +
              "de personas lo mira igual",
          },
          motivo: {
            type: "string",
            maxLength: 2000,
            description: "Obligatorio, de al menos 20 caracteres. Queda en una tabla reservada: no lo ve la CNRT",
          },
        },
      },
    },
  },
} as const;

export const nuevoEnvio = {
  type: "object",
  required: ["huella", "enviadoEn", "canal", "destinatario", "constancia"],
  additionalProperties: false,
  properties: {
    huella,
    enviadoEn: { type: "string", maxLength: 40, description: "ISO 8601 con zona horaria: cuándo se mandó" },
    canal: { type: "string", enum: Object.keys(CANALES_DE_COMUNICACION) },
    destinatario: { type: "string", minLength: 1, maxLength: 500, description: "La dirección o mesa de la CNRT" },
    constancia: {
      type: "string",
      minLength: 1,
      maxLength: 1000,
      description: "El acuse, el identificador del correo o el número de trámite o de nota",
    },
    archivo: {
      type: ["object", "null"],
      required: ["tipo", "contenido"],
      additionalProperties: false,
      description:
        "Lo que prueba el envío (el acuse, el correo enviado), de hasta 700 KiB. Sin él, un envío cargado después del plazo cumple a la hora del registro",
      properties: {
        tipo: { type: "string", maxLength: 100, description: "image/jpeg, image/png o application/pdf" },
        contenido: { type: "string", minLength: 4, pattern: "^[A-Za-z0-9+/]+={0,2}$", description: "Base64" },
      },
    },
    confirmaEnClaro: {
      type: "object",
      // Sin el motivo responde el 422 del dominio.
      additionalProperties: false,
      description:
        "Solo si el documento lleva en claro un texto reservado a mano, u otro que dice lo mismo (409 `envio-con-textos-reservados`), y ya se " +
        "mandó así. Con el envío registrado lo ve la CNRT",
      properties: {
        motivo: {
          type: "string",
          maxLength: 2000,
          description: "Obligatorio, de al menos 20 caracteres. Queda en una tabla reservada: no lo ve la CNRT",
        },
      },
    },
  },
} as const;

export const nuevaValidacion = {
  type: "object",
  required: ["decision", "fundamento"],
  additionalProperties: false,
  properties: {
    decision: { type: "string", enum: DECISIONES_SOBRE_EL_ENVIO },
    fundamento: { type: "string", minLength: 1, maxLength: 2000, description: "Lo lee la CNRT: sin datos personales" },
    rechazoAnteriorId: {
      type: ["string", "null"],
      pattern: "^vec_[0-9a-f-]{36}$",
      description: "Si el envío tiene `rechazoAnterior`, su id: se decide con ese rechazo y su fundamento a la vista",
    },
  },
} as const;

/** Ni la causa ni el motivo van en `required`: si faltan, responde el 422 del dominio. */
export const nuevaAnulacion = {
  type: "object",
  additionalProperties: false,
  properties: {
    causa: {
      type: "string",
      enum: CAUSAS_DE_ANULACION,
      description:
        "Obligatoria: por qué el envío no vale. Con `cargado_por_error` o `documento_equivocado`, y sin otro envío, el " +
        "documento lo ve solo el concesionario, y la CNRT ve que se anuló, cuándo y la causa. Con `rebotado` u `otra`, la CNRT lo sigue viendo, y ve la causa",
    },
    motivo: {
      type: "string",
      maxLength: 2000,
      description: "Obligatorio, de al menos 20 caracteres: por qué no vale. No lo ve la CNRT",
    },
    validacionId: {
      type: ["string", "null"],
      pattern: "^vec_[0-9a-f-]{36}$",
      description: "Si el envío ya tiene una decisión, el id de su `validacion`: se anula igual, sabiéndolo",
    },
  },
} as const;

const remision = {
  type: "object",
  properties: {
    vence: instante,
    estado: { type: "string", enum: ["pendiente", "vencida", "a_validar", "cumplida", "cumplida_tarde"] },
    cumplidaEn: instanteONulo,
    aValidarEn: instanteONulo,
  },
} as const;

const soloDelConcesionario = { type: ["string", "null"], description: "Null si no es del concesionario" } as const;

const delRechazado = {
  type: ["string", "null"],
  description: "Null para quien no es del concesionario, si ese documento nunca se mandó",
} as const;

const propiedadesDelEnvio = {
  id: texto,
  documentoId: texto,
  huella,
  enviadoEn: instante,
  registradoEn: instante,
  canal: texto,
  destinatario: soloDelConcesionario,
  constancia: soloDelConcesionario,
  registradoPor: soloDelConcesionario,
  archivo: { type: ["object", "null"], properties: { huella: texto, tipo: texto } },
  aValidar: { type: "boolean", description: "La hora declarada en plazo la tiene que decidir otra persona" },
  puedeValidar: {
    type: "boolean",
    description:
      "Está a validar y quien pregunta lo puede decidir, con la misma regla que la validación: Jefe de UP de la línea en " +
      "la empresa del documento, que no registró este envío ni, tras un rechazo, el rechazado. Con `false`, validarlo " +
      "responde 403, o 409 si no está a validar",
  },
  validacion: {
    type: ["object", "null"],
    properties: {
      id: texto,
      decision: { type: "string", enum: DECISIONES_SOBRE_EL_ENVIO },
      decididaEn: instante,
      fundamento: { type: ["string", "null"], description: "Null para quien no lo puede ver" },
    },
  },
  rechazoAnterior: {
    type: ["object", "null"],
    description:
      "El rechazo del período que hay que mirar, y nombrar, para decidir sobre este envío, o el que ya se nombró",
    properties: {
      id: texto,
      envioId: delRechazado,
      documentoId: delRechazado,
      decididaEn: instante,
      fundamento: { type: ["string", "null"], description: "Null para quien no lo puede ver" },
    },
  },
  anulacion: {
    type: ["object", "null"],
    description: "Si se anuló: el envío queda en el historial y no cuenta para la remisión",
    properties: {
      id: texto,
      anuladoEn: instante,
      causa: {
        type: ["string", "null"],
        enum: [...CAUSAS_DE_ANULACION, null],
        description: "Null («sin dato») si se anuló antes de que se pidiera una causa",
      },
      anuladoPor: soloDelConcesionario,
      motivo: soloDelConcesionario,
    },
  },
} as const;

const numeroEnElDocumento = {
  type: "string",
  description: "El del suceso; con la empresa que lo cargó al lado si no es la del documento",
} as const;
const propiedadesDelDocumento = {
  id: texto,
  empresa: { type: "string", description: "El concesionario obligado a remitirlo; lleva los sucesos de todas" },
  linea: texto,
  tipo,
  periodo: texto,
  plantilla: texto,
  version: { type: "integer" },
  corte: instante,
  huella,
  sucesos: { type: "integer", description: "Cuántos sucesos lleva" },
  textosReservados: {
    type: "array",
    description: "Los textos que salieron «[reservado]» por llevar datos personales (Ley 25.326)",
    items: {
      type: "object",
      properties: {
        numero: numeroEnElDocumento,
        campo: { type: "string", enum: ["causas", "medidas"] },
        aMano: {
          type: "boolean",
          description:
            "Alguno de los de ese campo lo reservó una persona al emitir. Si falta, los tapó todos el filtro",
        },
      },
    },
  },
  emitidoEn: instante,
  emitidoPor: soloDelConcesionario,
  remision,
} as const;

export const envioRegistrado = { type: "object", properties: { ...propiedadesDelEnvio, remision } } as const;

const conEnvios = {
  ...propiedadesDelDocumento,
  envios: { type: "array", items: { type: "object", properties: propiedadesDelEnvio } },
} as const;
export const documentoConEnvios = { type: "object", properties: conEnvios } as const;
export const documentoEmitido = {
  type: "object",
  properties: { ...conEnvios, nuevo: { type: "boolean", description: "Falso si ya estaba emitido" } },
} as const;

export const paginaDeDocumentos = {
  type: "object",
  properties: {
    veTodasLasEmpresas: {
      type: "boolean",
      description:
        "Si el alcance del usuario tiene todas las empresas y todos los ramales, que es lo que lleva cada documento. Con " +
        "`false`, `documentos` va siempre vacío, haya o no alguno emitido: no dice nada de la remisión. Con `true` y sin ser " +
        "del concesionario, vacío quiere decir que no hay ninguno que conste como enviado, no que no se haya emitido ni que no " +
        "haya un envío anulado (`GET /sucesos/envios-a-la-cnrt/anulados`)",
    },
    documentos: { type: "array", items: { type: "object", properties: propiedadesDelDocumento } },
    siguiente: { type: ["string", "null"] },
  },
} as const;

/** Sin ningún id, ni la huella, el corte, a quién, el motivo o quién (Ley 25.326, art. 4; T1-633). */
export const enviosAnulados = {
  type: "object",
  properties: {
    veTodasLasEmpresas: {
      type: "boolean",
      description:
        "Si el alcance del usuario tiene todas las empresas y todos los ramales. Con `false`, `envios` va siempre vacío, " +
        "haya o no alguno",
    },
    envios: {
      type: "array",
      description: "Del primero que se registró al último",
      items: {
        type: "object",
        properties: {
          tipo,
          linea: texto,
          periodo: texto,
          registradoEn: instante,
          anuladoEn: instante,
          causa: { type: ["string", "null"], enum: [...CAUSAS_DE_ANULACION, null] },
        },
      },
    },
  },
} as const;

export const verificacion = {
  type: "object",
  properties: {
    coincide: { type: "boolean", description: "El PDF guardado, el registrado y el regenerado son el mismo" },
    huellaRegistrada: texto,
    huellaArchivo: texto,
    huellaRegenerada: texto,
  },
} as const;
