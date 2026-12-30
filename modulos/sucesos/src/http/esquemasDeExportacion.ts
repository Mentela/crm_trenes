// Esquemas JSON de las exportaciones del módulo (T1-75; REQ-SUC-016 y REQ-SUC-017): validan la entrada y alimentan
// el OpenAPI. Las respuestas declaran todas sus propiedades: lo que no está acá no sale.
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeExportacion = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer, o pide datos reservados sin el rol de datos reservados"),
  404: problema("No existe o es de otra empresa, línea o ramal"),
  409: problema("Una evidencia del expediente no coincide con su huella (queda auditado el intento)"),
  413: problema("Las evidencias del expediente superan lo que entrega una exportación"),
  422: problema("Falta registrar la autoridad o el motivo del pedido"),
  429: problema("Ya hay una exportación del módulo en curso, o el máximo de expedientes en curso"),
  503: problema("Hay evidencias que exportar y el almacén de archivos no está configurado"),
} as const;

const formato = { type: "string", enum: ["csv", "json"], default: "csv" } as const;

export const consultaDeExportacionDelModulo = {
  type: "object",
  additionalProperties: false,
  properties: { formato },
} as const;

export const pedidoDeAutoridad = {
  type: "object",
  additionalProperties: false,
  required: ["autoridad", "motivo"],
  properties: {
    autoridad: {
      type: "string",
      minLength: 1,
      maxLength: 200,
      description: "La JST u otra autoridad competente que pide el expediente",
    },
    motivo: {
      type: "string",
      minLength: 1,
      maxLength: 2000,
      description:
        "Motivo del pedido (nota, oficio o expediente de la autoridad); queda guardado con el usuario y no se puede cambiar",
    },
    incluirReservados: {
      type: "boolean",
      default: false,
      description:
        "Incluir los datos personales reservados y los textos libres completos (Ley 25.326): exige el rol " +
        "`datos_reservados`. El expediente lleva también lo que decía cada texto del suceso antes de cada corrección, no " +
        "solo lo vigente. Sin esto, los textos libres y los valores del contenido de los documentos salen como " +
        "«[reservado]». El fundamento de la validación de un envío sale como «[reservado]» si quien exporta no lo " +
        "puede ver (contrato 24.3.1)",
    },
    formato,
  },
} as const;

const manifiesto = {
  type: "object",
  properties: {
    esquema: { type: "string" },
    formato: { type: "string", enum: ["csv", "json"] },
    incluyeReservados: { type: "boolean" },
    tablas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tabla: { type: "string" },
          archivo: { type: "string" },
          filas: { type: "integer" },
          huella: { type: "string", description: "SHA-256 del archivo (UTF-8)" },
          columnas: { type: "array", items: { type: "string" } },
        },
      },
    },
    columnasTratadas: {
      type: "array",
      description:
        "Columnas (`tabla.columna`) de las que no sale todo; solo si hay. A quien no es del concesionario, " +
        "`alertas_de_remision.anulacion_id`: en null si no ve el documento del envío anulado",
      items: { type: "string" },
    },
    excluidos: {
      type: "object",
      properties: {
        tablas: { type: "array", items: { type: "string" } },
        columnas: { type: "array", items: { type: "string" } },
        credenciales: { type: "array", items: { type: "string" } },
      },
    },
    archivos: {
      type: "array",
      description:
        "Todos los archivos del paquete con su huella SHA-256 (las tablas, `contenidos_de_documentos.json`, en el módulo " +
        "`envios_anulados_sin_documento.json` y, en el expediente, los archivos de las evidencias), salvo el propio `manifiesto.json`",
      items: {
        type: "object",
        properties: {
          archivo: { type: "string" },
          huella: { type: "string" },
          tipo: { type: "string", enum: ["tabla", "contenidos", "envios_anulados", "evidencia"] },
          evidenciaId: { type: "string" },
        },
      },
    },
    notas: {
      type: "array",
      description:
        "Lo que hay que saber para leer el paquete: que `cambios_del_suceso` empieza en el alta, que vacía no prueba que " +
        "no hubo cambios, que no dice si lo anterior ya se había informado, y qué quiere decir una fila sin valores",
      items: { type: "string" },
    },
  },
} as const;

const archivos = {
  type: "array",
  description: "Cada archivo con su contenido (en UTF-8; los de las evidencias, en base64), `manifiesto.json` incluido",
  items: {
    type: "object",
    properties: {
      archivo: { type: "string" },
      contenido: { type: "string" },
      codificacion: { type: "string", enum: ["utf8", "base64"] },
    },
  },
} as const;

const contenidos = {
  type: "object",
  description:
    "El contenido de las versiones de los documentos que salen (las de los reservados, solo en el expediente con " +
    "`incluirReservados`): su archivo, cuántas versiones lleva y la huella SHA-256 del archivo. Los valores salen como " +
    "«[reservado]», con sus claves, salvo en el expediente con `incluirReservados` o en la exportación general con el " +
    "rol `datos_reservados`",
  properties: { archivo: { type: "string" }, versiones: { type: "integer" }, huella: { type: "string" } },
} as const;

const instante = { type: "string", description: "ISO 8601 con zona horaria" } as const;

export const exportacionDelModulo = {
  type: "object",
  properties: {
    generadaEn: instante,
    manifiesto,
    contenidos,
    textosLibres: {
      type: "string",
      enum: ["completos", "reservados"],
      description:
        "Los textos libres, los valores del contenido de los documentos y las huellas de los dos: completos con el rol " +
        "`datos_reservados`; si no, «[reservado]»",
    },
    archivos,
  },
} as const;

export const exportacionDelExpediente = {
  type: "object",
  properties: {
    generadaEn: instante,
    manifiesto,
    contenidos,
    evidencias: {
      type: "array",
      description: "El archivo de cada evidencia del suceso con su huella SHA-256 (también en el manifiesto)",
      items: {
        type: "object",
        properties: {
          archivo: { type: "string" },
          huella: { type: "string" },
          tipo: { type: "string", enum: ["evidencia"] },
          evidenciaId: { type: "string" },
        },
      },
    },
    archivos,
  },
} as const;
