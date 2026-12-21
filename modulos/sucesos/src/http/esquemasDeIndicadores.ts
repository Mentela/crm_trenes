// Esquemas JSON de las rutas de los indicadores y la recurrencia (T1-35): validan la entrada (ajv de Fastify) y
// alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades.
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeIndicadores = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  422: problema("Período inválido: fechas mal formadas, al revés o de más de diez años"),
} as const;

export const erroresDeRecurrencia = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o está fuera del alcance del usuario"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9_-]*$", maxLength: 60 } as const;
const fecha = {
  type: "string",
  maxLength: 10,
  description: "AAAA-MM-DD, por la fecha del suceso en Argentina",
} as const;
const instante = { type: "string", description: "ISO 8601 con zona horaria" } as const;
const cantidad = { type: "integer", minimum: 0 } as const;

export const pedidoDeIndicadores = {
  type: "object",
  required: ["desde", "hasta"],
  additionalProperties: false,
  properties: { desde: fecha, hasta: fecha, linea: codigo, ramal: codigo },
} as const;

const conteo = (propiedades: Record<string, unknown>) =>
  ({ type: "array", items: { type: "object", properties: { ...propiedades, cantidad } } }) as const;

export const indicadores = {
  type: "object",
  properties: {
    periodo: { type: "object", properties: { desde: fecha, hasta: fecha } },
    calculadoEn: instante,
    total: cantidad,
    porClase: conteo({ id: { type: "string" }, nombre: { type: "string" } }),
    porCategoria: conteo({ id: { type: "string" }, clase: { type: "string" }, nombre: { type: "string" } }),
    porTipologia: conteo({
      categoria: { type: "string" },
      subtipo: { type: ["string", "null"] },
      nombre: { type: "string" },
    }),
    porGravedad: conteo({ id: { type: "string" }, nombre: { type: "string" } }),
    porLinea: conteo({ linea: { type: "string" } }),
    porRamal: conteo({ linea: { type: "string" }, ramal: { type: "string" } }),
    porMes: conteo({ mes: { type: "string", description: "AAAA-MM" } }),
  },
} as const;

const pasoCercano = {
  type: ["object", "null"],
  description: "El paso a nivel de la red del suceso (a 100 m o menos), si fue en uno",
  properties: {
    pasoANivelId: { type: "string" },
    km: { type: "number" },
    distanciaKm: { type: "number" },
    denominacion: { type: "string" },
  },
} as const;

export const recurrenciaDelSuceso = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    numero: { type: "string" },
    linea: { type: "string" },
    ramal: { type: "string" },
    km: { type: "number" },
    toleranciaKm: {
      type: "number",
      description:
        "El «mismo km» de la recurrencia: la distancia máxima, en el mismo ramal, desde `km` (0,100; SO-PE-001 V.2.1 y V.2.6)",
    },
    pasoANivel: pasoCercano,
    ventana: {
      type: "object",
      description: "Los 12 meses anteriores al suceso",
      properties: { desde: instante, hasta: instante },
    },
    recurrente: { type: "boolean" },
    antecedentes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          numero: { type: "string" },
          horaSuceso: instante,
          km: { type: "number" },
          clase: { type: "string" },
          categoria: { type: "string" },
          subtipo: { type: ["string", "null"] },
          gravedad: { type: "string" },
          estado: { type: "string" },
          motivos: { type: "array", items: { type: "string", enum: ["km", "paso_a_nivel"] } },
        },
      },
    },
    truncado: {
      type: "boolean",
      description: "Hubo más antecedentes que el tope (500): van los más recientes",
    },
  },
} as const;
