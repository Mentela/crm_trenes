// Esquemas JSON de las rutas del acceso abierto: validan la entrada (ajv de Fastify) y alimentan el OpenAPI que publica
// `apps/api` en `/api/openapi.json`. Las reglas del pliego (inscripción, marca, cláusulas) las valida el dominio con un
// 422 que junta todas las faltas; acá solo la forma.
import { CAUSAS_DE_VINCULACION, ESTADOS_DE_SOLICITUD, MOTIVOS_DE_RECHAZO } from "../dominio/catalogos.ts";
import { CLAUSULAS_OBLIGATORIAS } from "../dominio/convenios.ts";
import { ESTADOS_DE_CRITERIOS, FACTORES } from "../dominio/criterios.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { DOCUMENTOS, ESTADOS_DE_VERSION, ESTADOS_DEL_SILENCIO, RESULTADOS_DE_RESPUESTA } from "../dominio/versiones.ts";

/** El problem+json (RFC 9457) de toda respuesta de error; igual al de `apps/api/src/problema.ts`. */
export const esquemaDeProblema = {
  type: "object",
  required: ["type", "title", "status", "codigo"],
  properties: {
    type: { type: "string" },
    title: { type: "string" },
    status: { type: "integer" },
    detail: { type: "string" },
    instance: { type: "string" },
    codigo: { type: "string" },
    traceId: { type: "string" },
    errores: {
      type: "array",
      items: {
        type: "object",
        required: ["campo", "mensaje"],
        properties: { campo: { type: "string" }, mensaje: { type: "string" } },
      },
    },
  },
} as const;

const problema = (description: string) => ({ description, ...esquemaDeProblema });

/** Los de una lectura que no recibe ningún texto. */
export const erroresSinEntrada = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o es de otro operador o línea"),
} as const;

export const erroresDeLectura = {
  ...erroresSinEntrada,
  422: problema("Un texto con un carácter que no se puede guardar (el campo, en `errores`)"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("El rol no permite la acción (separación de funciones)"),
  404: problema("No existe, o la línea está fuera del alcance del usuario"),
  409: problema("Ya resuelto o ya registrado"),
  422: problema(
    "No cumple con el pliego, o un texto con un carácter que no se puede guardar (las faltas en `errores`)",
  ),
} as const;

/** Los que se suman al recibir un archivo. */
export const erroresDeCarga = {
  429: problema("Demasiadas cargas de esa persona o de ese operador; cuánto esperar, en `Retry-After`"),
} as const;

export const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
export const fecha = { type: "string", maxLength: 10, description: "AAAA-MM-DD" } as const;
/** Todo texto escrito a mano dice en su descripción qué pasa con él en la auditoría (T1-502; Ley 25.326). */
export const texto = (ayuda: string, que?: string) =>
  ({ type: "string", maxLength: 4000, description: que ? `${que}. ${ayuda}` : ayuda }) as const;
const causa = { type: ["string", "null"], enum: [...CAUSAS_DE_VINCULACION, null] } as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 100 } },
} as const;

export const paginado = {
  despuesDe: { type: "string", maxLength: 100, description: "Id del último de la página anterior" },
  limite: { type: "integer", minimum: 1, maximum: 200, default: 50 },
} as const;

// Entradas.

const vinculacion = {
  type: "object",
  required: ["vinculado", "vigenteDesde", "fundamento"],
  additionalProperties: false,
  properties: { vinculado: { type: "boolean" }, causa, vigenteDesde: fecha, fundamento: texto(AYUDA_SIN_PERSONAS) },
} as const;

export const nuevoOperador = {
  type: "object",
  required: ["operadorEmpresaId", "razonSocial", "linea", "inscripcion", "vinculacion"],
  additionalProperties: false,
  properties: {
    operadorEmpresaId: {
      ...codigo,
      description:
        "Código de la empresa del operador en la identidad. Queda en claro en la auditoría: no uses el nombre de una persona",
    },
    razonSocial: texto(AYUDA_RESERVADO),
    linea: codigo,
    inscripcion: {
      type: "object",
      required: ["numero", "inscriptoEl", "constancia"],
      additionalProperties: false,
      description: "Inscripción en el RNOF (contrato 1.1.1.115)",
      properties: {
        numero: texto(AYUDA_RESERVADO),
        inscriptoEl: fecha,
        constancia: texto(AYUDA_RESERVADO, "Referencia del acto o documento que la acredita"),
        venceEl: { type: ["string", "null"], maxLength: 10 },
      },
    },
    vinculacion,
  },
} as const;

export const cambioDeVinculacion = vinculacion;

export const filtroDeOperadores = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, vinculado: { type: "boolean" }, ...paginado },
} as const;

export const nuevaSolicitud = {
  type: "object",
  required: ["linea", "descripcion"],
  additionalProperties: false,
  properties: { linea: codigo, descripcion: texto(AYUDA_RESERVADO, "Qué servicio pide el operador") },
} as const;

export const rechazo = {
  type: "object",
  additionalProperties: false,
  properties: { fundamento: texto(AYUDA_SIN_PERSONAS) },
} as const;

export const filtroDeSolicitudes = {
  type: "object",
  additionalProperties: false,
  properties: { linea: codigo, estado: { type: "string", enum: ESTADOS_DE_SOLICITUD }, ...paginado },
} as const;

export const nuevoConvenio = {
  type: "object",
  required: ["solicitudId"],
  additionalProperties: false,
  properties: {
    solicitudId: { type: "string", maxLength: 100 },
    firmadoPorOperadorEl: fecha,
    firmadoPorConcesionarioEl: fecha,
    clausulas: {
      type: "object",
      additionalProperties: false,
      description: "Técnico 2.1.1.8 y 5.4.2.3: las cuatro son obligatorias",
      properties: Object.fromEntries(CLAUSULAS_OBLIGATORIAS.map((c) => [c, texto(AYUDA_RESERVADO)])),
    },
    modeloVersionId: {
      type: "string",
      maxLength: 100,
      description: "Id de la versión del convenio modelo que regía a la fecha de la firma (REQ-ACC-003)",
    },
  },
} as const;

export const filtroDeConvenios = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    aAjustar: { type: "boolean", description: "Solo los convenios a ajustar al modelo aprobado (REQ-ACC-003)" },
    ...paginado,
  },
} as const;

// Respuestas.

const marca = {
  type: "object",
  properties: {
    vinculado: { type: "boolean" },
    causa: { type: ["string", "null"] },
    vigenteDesde: { type: "string", format: "date" },
    fundamento: { type: "string" },
  },
} as const;

const datosDeOperador = {
  id: { type: "string" },
  empresaId: { type: "string" },
  operadorEmpresaId: { type: "string" },
  linea: { type: "string" },
  razonSocial: { type: "string" },
  inscripcion: {
    type: "object",
    properties: {
      numero: { type: "string" },
      inscriptoEl: { type: "string", format: "date" },
      constancia: { type: "string" },
      venceEl: { type: ["string", "null"], format: "date" },
    },
  },
  vinculacion: marca,
  esLaConcesionaria: { type: "boolean" },
  altaConfirmada: { type: "boolean" },
  altaConfirmadaPor: { type: ["string", "null"] },
  altaConfirmadaEn: { type: ["string", "null"], format: "date-time" },
  conservarHasta: { type: "string", format: "date", description: "Fin de la concesión más 10 años" },
  version: { type: "integer" },
  registradoPor: { type: "string" },
  registradoEn: { type: "string", format: "date-time" },
  actualizadoEn: { type: "string", format: "date-time" },
} as const;

export const operador = {
  type: "object",
  properties: {
    ...datosDeOperador,
    historialDeVinculacion: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...marca.properties,
          registradoPor: { type: "string" },
          registradoEn: { type: "string", format: "date-time" },
        },
      },
    },
  },
} as const;

export const paginaDeOperadores = {
  type: "object",
  properties: {
    operadores: { type: "array", items: { type: "object", properties: datosDeOperador } },
    siguiente: { type: ["string", "null"] },
  },
} as const;

const plazo = {
  type: "object",
  description: "Reloj de 60 días corridos para firmar el convenio (técnico 5.4.2.1)",
  properties: {
    inicio: { type: "string", format: "date-time" },
    venceEl: { type: "string", format: "date" },
    estado: { type: "string", enum: ["en_curso", "por_vencer", "vencido", "cumplido"] },
    cumplidoEl: { type: ["string", "null"], format: "date" },
    aTiempo: { type: ["boolean", "null"] },
  },
} as const;

export const solicitud = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    operadorEmpresaId: { type: "string" },
    linea: { type: "string" },
    descripcion: { type: "string" },
    procedimientoVersion: {
      type: ["object", "null"],
      description: "Versión aprobada del procedimiento con la que se tramita (REQ-ACC-002)",
      properties: { id: { type: "string" }, numero: { type: "integer" } },
    },
    estado: { type: "string", enum: ESTADOS_DE_SOLICITUD },
    recibidaEn: { type: "string", format: "date-time" },
    resueltaPor: { type: ["string", "null"] },
    resueltaEn: { type: ["string", "null"], format: "date-time" },
    rechazo: {
      type: ["object", "null"],
      properties: { motivo: { type: "string", enum: MOTIVOS_DE_RECHAZO }, fundamento: { type: "string" } },
    },
    plazoDelConvenio: { ...plazo, type: ["object", "null"] },
    convenioId: { type: ["string", "null"] },
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
  },
} as const;

export const paginaDeSolicitudes = {
  type: "object",
  properties: { solicitudes: { type: "array", items: solicitud }, siguiente: { type: ["string", "null"] } },
} as const;

export const convenio = {
  type: "object",
  properties: {
    id: { type: "string" },
    solicitudId: { type: "string" },
    operadorId: { type: "string" },
    empresaId: { type: "string" },
    operadorEmpresaId: { type: "string" },
    linea: { type: "string" },
    firmadoPorOperadorEl: { type: "string", format: "date" },
    firmadoPorConcesionarioEl: { type: "string", format: "date" },
    firmadoEl: { type: "string", format: "date" },
    vigenteDesde: { type: "string", format: "date", description: "La TdP si se firmó en la transición" },
    clausulas: {
      type: "object",
      properties: Object.fromEntries(CLAUSULAS_OBLIGATORIAS.map((c) => [c, { type: "string" }])),
    },
    modeloVersionId: { type: ["string", "null"] },
    modeloVersion: { type: "string", description: "Número de la versión del modelo (v1, v2…)" },
    plazo,
    ajuste: {
      type: ["object", "null"],
      description: "Firmado con una versión del modelo no aprobada y con otra aprobada: la diferencia hasta la adenda",
      properties: {
        firmadoCon: { type: "object", properties: { id: { type: "string" }, numero: { type: "integer" } } },
        aprobado: { type: "object", properties: { id: { type: "string" }, numero: { type: "integer" } } },
      },
    },
    adendas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          modeloVersionId: { type: "string" },
          firmadaEl: { type: "string", format: "date" },
          referencia: { type: "string" },
          registradoPor: { type: "string" },
          registradoEn: { type: "string", format: "date-time" },
        },
      },
    },
    conservarHasta: { type: "string", format: "date" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
  },
} as const;

export const paginaDeConvenios = {
  type: "object",
  properties: { convenios: { type: "array", items: convenio }, siguiente: { type: ["string", "null"] } },
} as const;

// Versiones del procedimiento de solicitud y del convenio modelo (REQ-ACC-002 y REQ-ACC-003).

export const nuevaVersion = {
  type: "object",
  required: ["titulo", "referencia"],
  additionalProperties: false,
  properties: {
    titulo: texto(AYUDA_RESERVADO),
    referencia: texto(AYUDA_RESERVADO, "Dónde está el texto: expediente, archivo o enlace"),
    cambios: texto(AYUDA_SIN_PERSONAS, "Qué cambia respecto de la versión anterior"),
  },
} as const;

export const presentacion = {
  type: "object",
  required: ["presentadaEl", "constancia"],
  additionalProperties: false,
  properties: {
    presentadaEl: fecha,
    constancia: texto(AYUDA_RESERVADO, "Constancia de la presentación ante la AR (nota, expediente o cargo)"),
    correccion: texto(
      AYUDA_SIN_PERSONAS,
      "Motivo, si corrige la fecha mal cargada de la presentada pendiente: la reemplaza desde su propia presentación",
    ),
  },
} as const;

export const respuestaDeLaAR = {
  type: "object",
  required: ["resultado", "respondidaEl", "constancia"],
  additionalProperties: false,
  properties: {
    resultado: { type: "string", enum: RESULTADOS_DE_RESPUESTA, description: "La AR observa o rechaza la versión" },
    respondidaEl: { ...fecha, description: "Fecha de la respuesta de la AR (AAAA-MM-DD)" },
    constancia: texto(AYUDA_RESERVADO, "Constancia de la respuesta (nota o expediente de la AR)"),
  },
} as const;

export const aprobacion = {
  type: "object",
  required: ["aprobadaEl", "acto"],
  additionalProperties: false,
  properties: {
    aprobadaEl: { ...fecha, description: "Fecha del acto de aprobación de la AR (AAAA-MM-DD)" },
    acto: texto(AYUDA_RESERVADO, "Acto de aprobación (resolución o nota de la AR)"),
  },
} as const;

export const filtroDeVersiones = {
  type: "object",
  additionalProperties: false,
  properties: { estado: { type: "string", enum: ESTADOS_DE_VERSION }, ...paginado },
} as const;

export const version = {
  type: "object",
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    documento: { type: "string", enum: DOCUMENTOS },
    numero: { type: "integer" },
    titulo: { type: "string" },
    referencia: { type: "string" },
    cambios: { type: ["string", "null"] },
    estado: { type: "string", enum: ESTADOS_DE_VERSION },
    presentacion: {
      type: ["object", "null"],
      properties: {
        presentadaEl: { type: "string", format: "date" },
        constancia: { type: "string" },
        presentadaPor: { type: "string" },
      },
    },
    aprobacion: {
      type: ["object", "null"],
      properties: {
        aprobadaEl: { type: "string", format: "date" },
        acto: { type: "string" },
        aprobadaPor: { type: "string" },
      },
    },
    respuesta: {
      type: ["object", "null"],
      description: "Respuesta de la AR que observa o rechaza la versión presentada (técnico 5.4.2.3)",
      properties: {
        resultado: { type: "string", enum: RESULTADOS_DE_RESPUESTA },
        respondidaEl: { type: "string", format: "date" },
        constancia: { type: "string" },
        respondidaPor: { type: "string" },
      },
    },
    reemplazo: {
      type: ["object", "null"],
      properties: {
        reemplazadaEl: {
          type: "string",
          format: "date",
          description:
            "Presentación o aprobación ante la AR de la versión que la reemplaza: con ella se cuenta el silencio",
        },
        reemplazadaEn: { type: "string", format: "date-time", description: "Cuándo se cargó el reemplazo" },
        reemplazadaPor: { type: "string" },
        correccion: { type: ["string", "null"], description: "Motivo, si se la reemplazó por una fecha mal cargada" },
      },
    },
    silencio: {
      type: ["object", "null"],
      description: "Reloj de 15 días hábiles de la AR sobre el convenio modelo (técnico 5.4.2.3)",
      properties: {
        presentadaEl: { type: "string", format: "date" },
        venceEl: { type: "string", format: "date" },
        estado: { type: "string", enum: ESTADOS_DEL_SILENCIO },
        utilizableDesde: { type: ["string", "null"], format: "date" },
      },
    },
    vigente: { type: "boolean", description: "Rige hoy: aprobada o, del modelo, utilizable por silencio" },
    conservarHasta: { type: "string", format: "date" },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string", format: "date-time" },
  },
} as const;

export const paginaDeVersiones = {
  type: "object",
  properties: { versiones: { type: "array", items: version }, siguiente: { type: ["string", "null"] } },
} as const;

// Criterios de asignación de ventanas (REQ-ACC-009; contrato 7.2.3.3).

const factores = (medicion: object) =>
  ({
    type: "object",
    description: "Los cinco factores del contrato 7.2.3.3; los pesos suman 100",
    additionalProperties: false,
    properties: Object.fromEntries(
      FACTORES.map((factor) => [
        factor,
        {
          type: "object",
          additionalProperties: false,
          properties: { peso: { type: "number", description: "Entero de 1 a 100" }, medicion },
        },
      ]),
    ),
  }) as const;

export const nuevosCriterios = {
  type: "object",
  required: ["factores"],
  additionalProperties: false,
  properties: {
    factores: factores(
      texto(
        "Al publicar la versión la ve cualquier usuario del sistema: no escribas nombres ni datos de personas. " +
          "Se guarda reservado (Ley 25.326): la auditoría lleva solo un compromiso con sal, y no sale en una exportación " +
          "sin los datos reservados, tampoco si está publicada",
        "Cómo se mide el factor",
      ),
    ),
    cambios: texto(AYUDA_SIN_PERSONAS, "Qué cambia respecto de la versión anterior"),
  },
} as const;

export const filtroDeCriterios = {
  type: "object",
  additionalProperties: false,
  properties: { estado: { type: "string", enum: ESTADOS_DE_CRITERIOS }, ...paginado },
} as const;

const datosDeCriterios = {
  id: { type: "string" },
  empresaId: { type: "string" },
  numero: { type: "integer" },
  estado: { type: "string", enum: ESTADOS_DE_CRITERIOS, description: "La vigente es la última publicada" },
  factores: factores({ type: "string" }),
  cambios: { type: ["string", "null"] },
  publicadaEn: {
    type: ["string", "null"],
    format: "date-time",
    description: "Instante desde el que la ven todos los operadores; null si es un borrador",
  },
  publicadaPor: { type: ["string", "null"], description: "Solo para el concesionario de la concesionaria" },
  registradoPor: { type: ["string", "null"], description: "Solo para el concesionario de la concesionaria" },
  registradoEn: { type: "string", format: "date-time" },
  conservarHasta: { type: "string", format: "date" },
} as const;

export const criterios = {
  type: "object",
  properties: {
    ...datosDeCriterios,
    constancias: {
      type: "array",
      description:
        "A qué operadores registrados les quedó disponible, y desde cuándo: cada operador ve la suya, y quien puede publicar, todas",
      items: {
        type: "object",
        properties: {
          operadorEmpresaId: { type: "string" },
          linea: { type: "string" },
          publicadaEn: { type: "string", format: "date-time" },
        },
      },
    },
  },
} as const;

export const paginaDeCriterios = {
  type: "object",
  properties: {
    criterios: { type: "array", items: { type: "object", properties: datosDeCriterios } },
    siguiente: { type: ["string", "null"] },
  },
} as const;

export const nuevaAdenda = {
  type: "object",
  required: ["modeloVersionId", "firmadaEl", "referencia"],
  additionalProperties: false,
  properties: {
    modeloVersionId: { type: "string", maxLength: 100, description: "La versión aprobada vigente del modelo" },
    firmadaEl: fecha,
    referencia: texto(AYUDA_RESERVADO, "Referencia de la adenda firmada"),
  },
} as const;

export const pendientesDeTransicion = {
  type: "object",
  properties: {
    pendientes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          documento: { type: "string", enum: DOCUMENTOS },
          nombre: { type: "string" },
          fuente: { type: "string" },
          ultimaVersion: {
            type: ["object", "null"],
            properties: {
              id: { type: "string" },
              numero: { type: "integer" },
              estado: { type: "string", enum: ESTADOS_DE_VERSION },
            },
          },
          atraso: {
            type: ["object", "null"],
            description: "Desde la TdP sin presentación: 1.000 UP por día (anexo IV 5.5)",
            properties: {
              desde: { type: "string", format: "date" },
              dias: { type: "integer" },
              upPorDia: { type: "integer" },
              exposicionUP: { type: "integer" },
            },
          },
        },
      },
    },
  },
} as const;
