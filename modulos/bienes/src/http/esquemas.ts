// Esquemas JSON de las rutas del maestro de bienes: validan la forma de la entrada (ajv de Fastify) y alimentan el
// OpenAPI que publica `apps/api` en `/api/openapi.json`. Las reglas del maestro (qué falta, la ubicación según el tipo)
// las aplica el dominio, que informa todas las faltas juntas en un 422.
import { ANEXOS, MOTIVOS_DEL_INFORME } from "../dominio/anexos.ts";
import { CLASES_DE_BIEN, ESTADOS_DE_BIEN, TIPOS_DE_BIEN } from "../dominio/bienes.ts";
import { ESTADOS_DE_TRAMO } from "../dominio/capa.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";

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

export const erroresDeLectura = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, es de otra empresa, línea o ramal, o no existía a esa fecha"),
  422: problema("Consulta inválida"),
} as const;

export const erroresDeEscritura = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("El bien, o la línea o el ramal pedidos, están fuera del alcance del usuario"),
  409: problema("Otra persona cambió el bien: volvé a cargarlo"),
  422: problema("No cumple con el maestro de bienes o está fuera del anexo I (todas las faltas en `errores`)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD" } as const;

const coordenadas = {
  type: "object",
  required: ["lat", "lon"],
  additionalProperties: false,
  description: "WGS84, solo para un inmueble",
  properties: { lat: { type: "number" }, lon: { type: "number" } },
} as const;

const acto = {
  type: "object",
  required: ["referencia", "fecha"],
  additionalProperties: false,
  description: "Acto del Concedente que afecta el bien a la concesión fuera del anexo I (contrato 6.2.1)",
  properties: {
    referencia: {
      type: "string",
      maxLength: 500,
      description: `Tipo, número y organismo del acto. ${AYUDA_SIN_PERSONAS}`,
    },
    fecha,
  },
} as const;

/**
 * Campos del bien. Ninguno es obligatorio en el esquema: el dominio informa todas las faltas juntas (422). Los nulos
 * van con `type: [..., "null"]` y no con `anyOf`: ajv coerciona tipos y convertiría un `null` en `0` o `""`.
 */
const camposDeBien = {
  clase: {
    type: ["string", "null"],
    enum: [...CLASES_DE_BIEN, null],
    description: "Contrato 1.1.1.20: una de las cinco clases",
  },
  linea: { ...codigo, type: ["string", "null"], description: "belgrano, san-martin o urquiza" },
  tipo: {
    type: ["string", "null"],
    enum: [...TIPOS_DE_BIEN, null],
    description: "vehiculo y maquina_vial van por línea; inmueble, por ramal y km o coordenadas; el resto, por km",
  },
  descripcion: { type: ["string", "null"], maxLength: 4000, description: `Qué bien es. ${AYUDA_SIN_PERSONAS}` },
  ramal: { ...codigo, type: ["string", "null"] },
  km: { type: ["number", "null"], description: "Progresiva del ramal, con resolución de un metro" },
  coordenadas: { ...coordenadas, type: ["object", "null"] },
  actoDeAfectacion: { ...acto, type: ["object", "null"] },
  estado: {
    type: ["string", "null"],
    enum: [...ESTADOS_DE_BIEN, null],
    description: "REQ-BIE-007: estado del bien (bueno, regular, malo o fuera de servicio); `null` lo quita",
  },
} as const;

export const nuevoBien = {
  type: "object",
  additionalProperties: false,
  description: "La empresa no va: es la del usuario autenticado.",
  properties: camposDeBien,
} as const;

export const cambiosDeBien = {
  type: "object",
  required: ["version"],
  additionalProperties: false,
  description:
    "Solo los campos que cambian (`null` borra ramal, km, coordenadas o acto). La empresa no cambia nunca. " +
    "`version` es el número de la versión que se editó.",
  properties: { ...camposDeBien, version: { type: "integer", minimum: 1 } },
} as const;

export const bien = {
  type: "object",
  required: [
    "id",
    "empresaId",
    "version",
    "clase",
    "linea",
    "tipo",
    "descripcion",
    "ramal",
    "km",
    "coordenadas",
    "actoDeAfectacion",
    "tramoId",
    "autor",
    "vigenteDesde",
    "vigenteHasta",
  ],
  properties: {
    id: { type: "string" },
    empresaId: { type: "string" },
    version: { type: "integer", description: "Número de esta versión" },
    clase: { type: "string", enum: CLASES_DE_BIEN },
    linea: { type: "string" },
    tipo: { type: "string", enum: TIPOS_DE_BIEN },
    descripcion: { type: "string" },
    ramal: { type: ["string", "null"] },
    km: { type: ["number", "null"] },
    coordenadas: {
      type: ["object", "null"],
      properties: { lat: { type: "number" }, lon: { type: "number" } },
    },
    actoDeAfectacion: {
      type: ["object", "null"],
      properties: { referencia: { type: "string" }, fecha: { type: "string" } },
    },
    tramoId: { type: ["string", "null"], description: "Tramo del anexo I que contiene el km, según RED" },
    autor: { type: "string" },
    vigenteDesde: { type: "string", format: "date-time" },
    vigenteHasta: { type: ["string", "null"], description: "ISO 8601, exclusive; null en la versión vigente" },
    sinUbicar: {
      type: "boolean",
      const: true,
      description:
        "Solo en un bien de los anexos del PBCP que no se pudo ubicar (REQ-BIE-002): va por línea hasta que se le da " +
        "una ubicación",
    },
    estado: {
      type: "string",
      enum: ESTADOS_DE_BIEN,
      description: "REQ-BIE-007: el estado del bien en esta versión; solo está si se cargó",
    },
  },
} as const;

export const paginaDeBienes = {
  type: "object",
  required: ["fecha", "bienes", "siguiente"],
  properties: {
    fecha: { type: ["string", "null"], description: "La fecha pedida, o null para el inventario vigente" },
    bienes: { type: "array", items: bien },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;

export const versionesDeBien = {
  type: "object",
  required: ["versiones"],
  properties: { versiones: { type: "array", items: bien } },
} as const;

export const parametroId = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", maxLength: 60 } },
} as const;

export const consultaALaFecha = {
  type: "object",
  additionalProperties: false,
  properties: {
    fecha: { ...fecha, description: "AAAA-MM-DD: como estaba al terminar ese día (hora argentina)" },
  },
} as const;

export const filtroDeBienes = {
  type: "object",
  additionalProperties: false,
  properties: {
    fecha: {
      ...fecha,
      description: "AAAA-MM-DD: el inventario tal como estaba al terminar ese día; sin fecha, el vigente",
    },
    linea: codigo,
    ramal: codigo,
    clase: { type: "string", enum: CLASES_DE_BIEN },
    tipo: { type: "string", enum: TIPOS_DE_BIEN },
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const erroresDeImportacion = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("La línea está fuera del alcance del usuario"),
  422: problema("Entrada inválida, archivo sin el encabezado del anexo o línea que no está en la red"),
} as const;

export const nuevaImportacion = {
  type: "object",
  required: ["linea", "anexo", "archivo", "contenido"],
  additionalProperties: false,
  description: "Los bienes son de la empresa del usuario autenticado y de la línea indicada.",
  properties: {
    linea: { ...codigo, description: "Línea del PBCP: belgrano, san-martin o urquiza" },
    anexo: { type: "integer", enum: ANEXOS, description: "1: vías; 2: inmuebles aledaños; 3: vehículos y máquinas" },
    archivo: {
      type: "string",
      maxLength: 200,
      description: `De qué archivo sale la transcripción. ${AYUDA_RESERVADO}`,
    },
    contenido: {
      type: "string",
      maxLength: 1_000_000,
      description:
        "La planilla del anexo separada por punto y coma, con la página y la fila del PDF en las dos primeras " +
        "columnas. Anexo 1: pagina;fila;ramal;entre;km_desde;km_hasta;situacion. Anexo 2: " +
        "pagina;fila;nombre;ramal;provincia;estado;latitud;longitud;descripcion (coordenadas en grados, minutos y " +
        "segundos). Anexo 3: pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad. Tiene que ser la transcripción " +
        `del anexo público, sin nada agregado. ${AYUDA_SIN_PERSONAS}`,
    },
  },
} as const;

const resumenDeFilas = {
  type: "object",
  required: ["leidas", "cargadas", "yaCargadas", "sinUbicar", "duplicadas", "excluidas", "rechazadas"],
  properties: {
    leidas: { type: "integer" },
    cargadas: { type: "integer", description: "Bienes nuevos" },
    yaCargadas: { type: "integer", description: "Filas que ya eran un bien: no se duplican" },
    sinUbicar: { type: "integer" },
    duplicadas: { type: "integer" },
    excluidas: { type: "integer", description: "Filas de totales, que no son bienes" },
    rechazadas: { type: "integer", description: "Ilegibles o ya cargadas con otros datos" },
  },
} as const;

export const informeDeImportacion = {
  type: "object",
  required: ["importacionId", "empresaId", "linea", "anexo", "archivo", "huella", "filas", "bienes", "entradas"],
  properties: {
    importacionId: { type: "string" },
    empresaId: { type: "string" },
    linea: { type: "string" },
    anexo: { type: "integer" },
    archivo: { type: "string" },
    huella: { type: "string", description: "SHA-256 del contenido" },
    filas: resumenDeFilas,
    bienes: {
      type: "array",
      description: "El bien de cada fila, en el orden del archivo",
      items: {
        type: "object",
        required: ["pagina", "fila", "bienId", "nuevo"],
        properties: {
          pagina: { type: "integer" },
          fila: { type: "integer" },
          bienId: { type: "string" },
          nuevo: { type: "boolean", description: "false si la fila ya era un bien" },
        },
      },
    },
    entradas: {
      type: "array",
      description:
        "Filas rechazadas, excluidas u observadas (sin ubicar, duplicado, consulta 111), con su texto original",
      items: {
        type: "object",
        required: ["lineaDelArchivo", "pagina", "fila", "texto", "estado", "motivo", "detalle"],
        properties: {
          lineaDelArchivo: { type: "integer" },
          pagina: { type: ["integer", "null"] },
          fila: { type: ["integer", "null"] },
          texto: { type: "string" },
          estado: { type: "string", enum: ["rechazada", "excluida", "observada"] },
          motivo: { type: "string", enum: MOTIVOS_DEL_INFORME },
          detalle: { type: "string" },
          bienId: { type: "string" },
        },
      },
    },
  },
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Capa geográfica de bienes (REQ-BIE-008)

export const filtroDeLaCapa = {
  type: "object",
  additionalProperties: false,
  properties: {
    fecha: { ...fecha, description: "AAAA-MM-DD: los bienes y los tramos de RED como estaban ese día; sin fecha, hoy" },
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60 },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeLaCapa = {
  type: "object",
  required: ["fecha", "bienes", "siguiente"],
  additionalProperties: false,
  properties: {
    fecha: { ...fecha, description: "La fecha de la capa (la pedida, o hoy en la Argentina)" },
    bienes: {
      type: "array",
      description: "Bienes ubicados por ramal y km, con el tramo del anexo I en que caen y su estado según RED",
      items: {
        type: "object",
        required: [
          "bienId",
          "clase",
          "tipo",
          "descripcion",
          "linea",
          "ramal",
          "km",
          "actoDeAfectacion",
          "tramo",
          "situacion",
          "estado",
        ],
        additionalProperties: false,
        properties: {
          bienId: { type: "string" },
          clase: { type: "string", enum: CLASES_DE_BIEN },
          tipo: { type: "string", enum: TIPOS_DE_BIEN },
          descripcion: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
          km: { type: "number" },
          actoDeAfectacion: {
            type: ["object", "null"],
            required: ["referencia", "fecha"],
            properties: { referencia: { type: "string" }, fecha: { type: "string" } },
          },
          tramo: {
            type: ["object", "null"],
            description: "El tramo que contiene el km; null si cae fuera de la concesión",
            required: ["tramoId", "kmDesde", "kmHasta"],
            properties: { tramoId: { type: "string" }, kmDesde: { type: "number" }, kmHasta: { type: "number" } },
          },
          situacion: {
            type: ["string", "null"],
            description: "La situación del tramo según RED (REQ-RED-005); null si no tiene o está fuera",
          },
          estado: {
            type: "string",
            enum: ESTADOS_DE_TRAMO,
            description: "En operación, sin operación, en traspaso, fuera de la concesión o sin situación registrada",
          },
        },
      },
    },
    siguiente: { type: ["string", "null"], description: "`despuesDe` de la página siguiente" },
  },
} as const;
