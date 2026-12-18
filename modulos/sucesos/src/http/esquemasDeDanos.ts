// Esquemas JSON de las rutas de los daños de terceros y los arrollamientos (T1-31): validan la entrada (ajv de
// Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades y nada más: lo
// que no está acá no sale (el legajo del conductor nunca está).
import { AREAS_DE_LA_PLANILLA, ESTADOS_DE_RECONSTRUCCION, TIPOS_DE_BIEN } from "../dominio/danos.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaDeDanos = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
} as const;

export const erroresDeEscrituraDeDanos = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir, o quien firma no es del concesionario dueño del suceso"),
  404: problema("No existe, o el suceso (o el ramal del bien) es de otra empresa, línea o ramal"),
  409: problema("Versión vieja, ya existe, la planilla ya está firmada o la reconstrucción no avanza"),
  422: problema(
    "Datos inválidos, el suceso no corresponde, el ramal del bien es de otra línea (`ramal-de-otra-linea`) o lo que " +
      "falta para firmar o cerrar (en `errores`)",
  ),
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const idDe = (prefijo: string) => ({ type: "string", pattern: `^${prefijo}_[0-9a-f-]{36}$`, maxLength: 60 }) as const;
const instante = { type: "string", minLength: 1, maxLength: 40, description: "ISO 8601 con zona horaria" } as const;
const versionLeida = {
  type: "integer",
  minimum: 1,
  description: "Versión del daño que se leyó (409 si cambió)",
} as const;
const importe = { type: "string", description: "Pesos, con dos decimales" } as const;

export const parametroDeDano = { type: "object", required: ["id"], properties: { id: idDe("dan") } } as const;
export const parametroDeArrollamiento = {
  type: "object",
  required: ["id"],
  properties: { id: idDe("arr") },
} as const;

export const nuevoDano = {
  type: "object",
  required: ["descripcion"],
  additionalProperties: false,
  properties: { descripcion: { type: "string", maxLength: 4000, description: "Qué se dañó y cómo (contrato 9.3.3)" } },
} as const;

export const nuevoBienAfectado = {
  type: "object",
  required: ["tipo", "descripcion", "km"],
  additionalProperties: false,
  properties: {
    tipo: { type: "string", enum: TIPOS_DE_BIEN },
    descripcion: { type: "string", maxLength: 2000 },
    ramal: { ...codigo, type: ["string", "null"], description: "Sin ramal, el del suceso" },
    km: { type: "number", minimum: 0, maximum: 999999.999 },
  },
} as const;

export const nuevoCosto = {
  type: "object",
  required: ["area", "rubro", "cantidad", "unidad", "precioUnitario"],
  additionalProperties: false,
  properties: {
    area: { type: "string", enum: AREAS_DE_LA_PLANILLA, description: "Área de la planilla SO-PE-001/04" },
    rubro: { type: "string", maxLength: 200, description: "Rieles, cuadrillas en HH, alquiler de grúa…" },
    cantidad: { type: "number", exclusiveMinimum: 0, maximum: 999999999.999, description: "Hasta tres decimales" },
    unidad: { type: "string", maxLength: 40, description: "m, HH, HM, litros, unidades…" },
    precioUnitario: {
      type: "string",
      pattern: "^\\d{1,12}(\\.\\d{1,2})?$",
      description: "Pesos con hasta dos decimales, como texto",
    },
  },
} as const;

export const firmaDeLaPlanilla = {
  type: "object",
  required: ["inicio", "fin", "version"],
  additionalProperties: false,
  properties: {
    inicio: { ...instante, description: "Inicio de los trabajos" },
    fin: { ...instante, description: "Fin de los trabajos" },
    version: versionLeida,
  },
} as const;

export const avanceDeReconstruccion = {
  type: "object",
  required: ["estado", "en", "version"],
  additionalProperties: false,
  properties: {
    estado: { type: "string", enum: ["en_curso", "cerrada"] },
    en: { ...instante, description: "Cuándo empezó o terminó la reconstrucción" },
    version: versionLeida,
  },
} as const;

const bien = {
  type: "object",
  properties: {
    id: { type: "string" },
    tipo: { type: "string", enum: TIPOS_DE_BIEN },
    descripcion: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    fueraDeLaConcesion: {
      type: "boolean",
      description:
        "El ramal y el km no caen en un tramo concesionado a la fecha del suceso (REQ-RED-001): el bien se registra " +
        "igual, marcado",
    },
    registradoEn: { type: "string" },
  },
} as const;

const costo = {
  type: "object",
  properties: {
    id: { type: "string" },
    area: { type: "string", enum: AREAS_DE_LA_PLANILLA },
    rubro: { type: "string" },
    cantidad: { type: "number" },
    unidad: { type: "string" },
    precioUnitario: importe,
    total: importe,
    registradoEn: { type: "string" },
  },
} as const;

export const dano = {
  type: "object",
  properties: {
    id: { type: "string" },
    sucesoId: { type: "string" },
    numero: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    descripcion: { type: "string" },
    bienes: { type: "array", items: bien },
    costos: { type: "array", items: costo },
    totales: {
      type: "object",
      properties: {
        porArea: {
          type: "array",
          items: {
            type: "object",
            properties: { area: { type: "string", enum: AREAS_DE_LA_PLANILLA }, total: importe },
          },
        },
        total: importe,
      },
    },
    planilla: {
      type: "object",
      properties: {
        firmada: { type: "boolean" },
        inicio: textoONulo,
        fin: textoONulo,
        firmadoPor: textoONulo,
        cargoOcupado: {
          ...textoONulo,
          description:
            "El cargo con el que se firmó, como lo ocupaba quien firmó: `jefe_up`, `jefe_up@linea` o `jefe_up@linea/ramal` (ADR 0013; SO-PE-001 V.3.7). Nulo sin firmar o en una planilla firmada antes de exigirlo",
        },
        firmadoEn: textoONulo,
        huella: { ...textoONulo, description: "SHA-256 de lo firmado" },
      },
    },
    reconstruccion: {
      type: "object",
      properties: {
        estado: { type: "string", enum: ESTADOS_DE_RECONSTRUCCION },
        iniciadaEn: textoONulo,
        cerradaEn: textoONulo,
      },
    },
    version: { type: "integer" },
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
    actualizadoEn: { type: "string" },
  },
} as const;

export const filtroDeDanos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    reconstruccion: { type: "string", enum: ESTADOS_DE_RECONSTRUCCION },
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeDanos = {
  type: "object",
  properties: { danos: { type: "array", items: dano }, siguiente: textoONulo },
} as const;

const propiedadesDelArrollamiento = {
  id: { type: "string" },
  sucesoId: { type: "string" },
  numero: { type: "string" },
  linea: { type: "string" },
  ramal: { type: "string" },
  km: { type: "number" },
  horaSuceso: { type: "string" },
} as const;

const arrollamientoAnterior = { type: "object", properties: propiedadesDelArrollamiento } as const;

const arrollamientoDelListado = {
  type: "object",
  properties: {
    ...propiedadesDelArrollamiento,
    registradoPor: { type: "string" },
    registradoEn: { type: "string" },
  },
} as const;

export const arrollamiento = {
  type: "object",
  properties: {
    ...arrollamientoDelListado.properties,
    historial: {
      type: "array",
      items: arrollamientoAnterior,
      description:
        "Los otros arrollamientos del mismo conductor en la empresa, que el usuario puede ver (CCT LF art. 34). " +
        "Sin el legajo. Revela el vínculo entre un trabajador y otros sucesos (Ley 25.326): sale solo con el rol " +
        "`datos_reservados`; para los demás, se omite",
    },
  },
} as const;

export const filtroDeArrollamientos = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    despuesDe: { type: "string", maxLength: 60, description: "Id del último de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
  },
} as const;

export const paginaDeArrollamientos = {
  type: "object",
  properties: { arrollamientos: { type: "array", items: arrollamientoDelListado }, siguiente: textoONulo },
} as const;
