// Esquemas JSON de las rutas de las comunicaciones con constancia (T1-73): validan la entrada (ajv de Fastify) y
// alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades y nada más: lo que no está
// acá no sale. Ningún texto lleva datos personales reservados (los redacta el dominio con datos no personales).
import { CANALES_DE_COMUNICACION, TIPOS_DE_COMUNICACION } from "../dominio/comunicaciones.ts";
import { DESTINOS } from "../dominio/derivacion.ts";
import { DECISIONES_SOBRE_EL_ENVIO } from "../dominio/validacionDeEnvio.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeComunicaciones = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeComunicaciones = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("No es un usuario del concesionario de la empresa del suceso (contrato 24.3.1)"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("Ya se envió, o el texto cambió desde que se leyó (la huella no coincide)"),
  422: problema(
    "No corresponde al suceso, envío inválido (hora sin zona, a futuro), evidencia que no es del suceso o texto con datos reservados (en `errores`)",
  ),
} as const;

export const erroresDeLaConstancia = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("No es un usuario del concesionario de la empresa del suceso (contrato 24.3.1)"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("La evidencia ya es constancia de esa comunicación, o el envío ya se validó"),
  422: problema("La evidencia no es una cargada en el suceso de la comunicación"),
} as const;

export const erroresDeLaValidacion = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema(
    "No es un `concesionario` que ocupa el cargo de Jefe de UP en la línea y el ramal del suceso, o registró el envío o cargó o asoció su evidencia (contrato 24.3.1)",
  ),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  409: problema("El envío ya se validó, o su reloj no está a validar"),
  422: problema(
    "Falta el fundamento o lleva datos reservados (en `errores`), o el envío no es retroactivo, no es del hecho relevante o no tiene evidencia (`envio-no-validable`)",
  ),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const instante = {
  type: "string",
  minLength: 1,
  maxLength: 40,
  description: "ISO 8601 con zona horaria (`Z` u offset, como `2027-07-08T11:30:00-03:00`); sin zona, 422",
} as const;
const idDeEvidencia = { type: "string", pattern: "^evi_[0-9a-f-]{36}$", maxLength: 60 } as const;
const huella = { type: "string", pattern: "^[0-9a-f]{64}$", description: "SHA-256 del texto" } as const;
const tipo = { type: "string", enum: TIPOS_DE_COMUNICACION } as const;
const papel = { type: "string", enum: ["destinatario", "copia"] } as const;

export const parametroDeComunicacion = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", pattern: "^com_[0-9a-f-]{36}$", maxLength: 60 } },
} as const;

export const nuevaComunicacion = {
  type: "object",
  required: ["tipo", "huella", "canal", "enviadaEn", "envios"],
  additionalProperties: false,
  properties: {
    tipo,
    huella: { ...huella, description: "La huella del texto leído en GET /sucesos/:id/comunicaciones (409 si cambió)" },
    canal: { type: "string", enum: Object.keys(CANALES_DE_COMUNICACION), description: "Un canal escrito" },
    enviadaEn: {
      ...instante,
      description:
        "Cuándo salió, con zona horaria (sin zona, 422). Hasta 15 min después de la hora del servidor; registrada más de 15 min después de esa hora es retroactiva y cumple el reloj a la hora del registro. Con `evidenciaId` en cada destino queda a validar por otro usuario solo si esta hora cae en plazo y la del registro no (vencimiento inclusivo; contrato 24.3.1); si no, también cumple a la hora del registro",
    },
    envios: {
      type: "array",
      minItems: 1,
      maxItems: 4,
      description: "Uno por cada destino de la comunicación",
      items: {
        type: "object",
        required: ["destino", "destinatario"],
        additionalProperties: false,
        properties: {
          destino: { type: "string", enum: Object.keys(DESTINOS) },
          destinatario: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "Dirección, mesa de entradas o expediente al que se envió",
          },
          constancia: {
            type: ["string", "null"],
            maxLength: 200,
            description: "Nota sobre la recepción (acuse, número de expediente): se guarda, pero no prueba el envío",
          },
          evidenciaId: {
            anyOf: [idDeEvidencia, { type: "null" }],
            description:
              "Evidencia del suceso ya cargada con su huella que prueba el envío a ese destino (acuse, respuesta o comprobante del canal); 422 si no es del suceso, se cargó después del registro o más de 15 min antes de enviadaEn",
          },
        },
      },
    },
  },
} as const;

const propiedadesDeLaComunicacion = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  tipo: { type: "string" },
  destino: textoONulo,
  papel: { type: ["string", "null"], description: "destinatario o copia" },
  destinatario: { type: "string" },
  canal: { type: "string" },
  asunto: { type: "string" },
  huella: { type: "string", description: "SHA-256 del texto enviado (constancia)" },
  enviadaEn: textoONulo,
  constancia: { ...textoONulo, description: "Nota libre sobre la recepción: no prueba el envío" },
  constancias: {
    type: "array",
    description: "Evidencias del suceso que prueban el envío (contrato 24.3.1)",
    items: {
      type: "object",
      properties: {
        id: { type: "string" },
        evidenciaId: { type: "string" },
        momento: { type: "string", enum: ["envio", "posterior"] },
        asociadaPor: { type: "string" },
        asociadaEn: { type: "string" },
      },
    },
  },
  validacion: {
    type: ["object", "null"],
    description:
      "La decisión de otro usuario sobre la hora declarada de un envío retroactivo a validar (contrato 24.3.1); null si no la tiene",
    properties: {
      decision: { type: "string", enum: DECISIONES_SOBRE_EL_ENVIO },
      fundamento: {
        ...textoONulo,
        description:
          "Lo ven quien validó, un `concesionario` de la empresa del suceso con un cargo en su línea y su ramal, y la CNRT (contrato 24.3.1); para los demás, null con `fundamentoReservado` en true",
      },
      fundamentoReservado: {
        type: "boolean",
        description: "True si hay un fundamento y no se muestra a quien lee: toda decisión tiene el suyo",
      },
      cargoOcupado: {
        ...textoONulo,
        description: "El cargo con el que decidió, como lo ocupaba; null con `fundamentoReservado` en true",
      },
      decididaPor: { ...textoONulo, description: "Quién decidió; null con `fundamentoReservado` en true" },
      decididaEn: { type: "string" },
    },
  },
  registradoPor: { type: "string" },
  registradoEn: { type: "string" },
} as const;

const comunicacion = { type: "object", properties: propiedadesDeLaComunicacion } as const;

export const comunicacionConTexto = {
  type: "object",
  properties: { ...propiedadesDeLaComunicacion, texto: { type: "string" } },
} as const;

export const comunicacionEnviada = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    tipo,
    asunto: { type: "string" },
    texto: { type: "string" },
    huella: { type: "string" },
    canal: { type: "string" },
    enviadaEn: { type: "string" },
    retroactiva: { type: "boolean", description: "Registrada más de 15 min después de `enviadaEn`" },
    vence: textoONulo,
    cumplidoEn: {
      ...textoONulo,
      description:
        "Hora a la que quedó cumplido el reloj: la del envío, o la del registro si es retroactiva (con o sin la evidencia de cada destino); null si quedó a validar",
    },
    enPlazo: { type: ["boolean", "null"] },
    aValidarEn: {
      ...textoONulo,
      description:
        "Retroactiva con la evidencia de cada destino, si la hora declarada cae en plazo y la del registro no (vencimiento inclusivo; contrato 24.3.1): la hora declarada, a validar por otro usuario (el reloj no está cumplido ni vencido); null en los demás",
    },
    envios: { type: "array", items: comunicacion },
  },
} as const;

export const nuevaConstancia = {
  type: "object",
  required: ["evidenciaId"],
  additionalProperties: false,
  properties: {
    evidenciaId: {
      ...idDeEvidencia,
      description:
        "Evidencia del suceso ya cargada con su huella; 422 si se cargó más de 15 min antes de la hora del envío",
    },
  },
} as const;

export const constanciaAsociada = {
  type: "object",
  properties: {
    comunicacion,
    reloj: {
      type: ["object", "null"],
      description: "El reloj del hecho relevante con el cumplimiento vigente; null si la comunicación no tiene reloj",
      properties: {
        vence: { type: "string" },
        cumplidoEn: textoONulo,
        enPlazo: { type: ["boolean", "null"] },
        aValidarEn: {
          ...textoONulo,
          description: "La hora declarada del envío si el reloj quedó a validar por otro usuario; null si no",
        },
        movido: {
          type: "boolean",
          description: "Siempre false: la constancia posterior deja el reloj a validar, no lo mueve sola",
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
    decision: {
      type: "string",
      enum: DECISIONES_SOBRE_EL_ENVIO,
      description: "`aprobada`: el envío cuenta a su `enviadaEn`; `rechazada`: a la hora en que se registró",
    },
    fundamento: {
      type: "string",
      minLength: 1,
      maxLength: 2000,
      description:
        "Qué prueba, o no, la hora declarada (al menos 20 caracteres, sin datos personales); no cambia después",
    },
  },
} as const;

export const envioValidado = {
  type: "object",
  properties: {
    comunicacion,
    reloj: {
      type: "object",
      description: "El reloj del hecho relevante: cumple con la decisión de cada destino (Concedente y CNRT)",
      properties: {
        vence: { type: "string" },
        cumplidoEn: {
          ...textoONulo,
          description:
            "La hora del último envío válido; null mientras falte decidir otro destino y ninguno se haya rechazado",
        },
        enPlazo: { type: ["boolean", "null"] },
        aValidarEn: { ...textoONulo, description: "La hora declarada mientras siga a validar; null si ya cumple" },
      },
    },
  },
} as const;

export const comunicacionesDelSuceso = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    comunicaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tipo,
          nombre: { type: "string" },
          norma: { type: "string" },
          destinos: {
            type: "array",
            items: {
              type: "object",
              properties: { destino: { type: "string" }, nombre: { type: "string" }, papel },
            },
          },
          asunto: { type: "string" },
          texto: { type: "string" },
          huella: { type: "string" },
          enviada: { type: "boolean" },
          vence: textoONulo,
        },
      },
    },
    enviadas: { type: "array", items: comunicacion },
  },
} as const;

export const filtroDeComunicaciones = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    tipo,
    despuesDe: { type: "string", maxLength: 60, description: "Id de la última de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeComunicaciones = {
  type: "object",
  properties: {
    comunicaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...propiedadesDeLaComunicacion,
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;
