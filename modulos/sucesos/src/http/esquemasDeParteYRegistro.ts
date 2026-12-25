// Esquemas JSON de las rutas del contenido del parte diario y del registro semestral (T1-36): validan la entrada (ajv
// de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades.
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDelParte = {
  400: problema("Consulta mal formada o cursor (`despuesDe`) que no es de este parte"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  422: problema("Día inválido o futuro"),
} as const;

export const erroresDelRegistro = {
  400: problema("Consulta mal formada o fecha de corte sin zona horaria"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  422: problema("Semestre inválido, corte futuro o anterior al semestre, o demasiados sucesos sin filtrar por línea"),
} as const;

export const erroresDeLosSemestres = {
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
} as const;

export const erroresDeLaFila = {
  400: problema("Consulta mal formada o fecha de corte sin zona horaria"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe o está fuera del alcance del usuario"),
  422: problema("Corte futuro o anterior al suceso, o el suceso no va al registro (SGSO)"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const fecha = { type: "string", maxLength: 10, description: "AAAA-MM-DD, hora argentina" } as const;
const instante = { type: "string", description: "ISO 8601 con zona horaria" } as const;
const instanteONulo = { type: ["string", "null"], description: "ISO 8601 con zona horaria" } as const;
const corte = {
  type: "string",
  maxLength: 40,
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,3})?)?(Z|[+-]\\d{2}:\\d{2})$",
  description: "Fecha de corte: instante ISO 8601 con zona horaria, no posterior a ahora",
} as const;
const texto = { type: "string" } as const;
const textoONulo = { type: ["string", "null"] } as const;
const numero = { type: "number" } as const;
const entero = { type: "integer", minimum: 0 } as const;
const victimas = {
  type: "object",
  properties: { fatales: entero, heridosGraves: entero, heridosLeves: entero },
} as const;
const marcas = {
  type: "object",
  properties: { incendio: { type: "boolean" }, derrame: { type: "boolean" }, danoAmbiental: { type: "boolean" } },
} as const;
const filtro = { type: "object", properties: { linea: textoONulo } } as const;

export const pedidoDelParte = {
  type: "object",
  required: ["dia"],
  additionalProperties: false,
  properties: {
    dia: fecha,
    linea: codigo,
    despuesDe: { type: "string", maxLength: 200, description: "El `siguiente` de la página anterior del mismo parte" },
  },
} as const;

export const pedidoDelRegistro = {
  type: "object",
  required: ["semestre", "corte"],
  additionalProperties: false,
  properties: {
    semestre: { type: "integer", minimum: 1, maximum: 999, description: "1, 2, 3… contados desde la TdP" },
    corte,
    linea: codigo,
  },
} as const;

export const pedidoDeLaFila = {
  type: "object",
  required: ["corte"],
  additionalProperties: false,
  properties: { corte },
} as const;

const novedad = {
  type: "object",
  properties: {
    sucesoId: texto,
    numero: texto,
    linea: texto,
    ramal: texto,
    km: numero,
    horaSuceso: instante,
    clase: texto,
    categoria: texto,
    subtipo: textoONulo,
    gravedad: texto,
    interrumpe: { type: "boolean" },
    victimas,
    normalizadoEn: instanteONulo,
    cerradoEn: instanteONulo,
  },
} as const;

export const contenidoDelParte = {
  type: "object",
  properties: {
    dia: fecha,
    corte: instante,
    completo: { type: "boolean", description: "El día ya terminó: el parte no cambia más" },
    seRemite: {
      type: "boolean",
      description:
        "Si el parte de este día se remite a la CNRT: desde la toma de posesión inclusive. Con `false`, emitirlo responde " +
        "422 `dia-anterior-a-la-concesion`. No depende del alcance ni de la línea",
    },
    filtro,
    novedadesDelDia: { type: "array", items: novedad },
    novedadesAnteriores: { type: "array", items: novedad },
    ampliaciones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sucesoId: texto,
          numero: texto,
          tipo: {
            type: "string",
            enum: [
              "inicio_de_trabajos",
              "normalizacion",
              "expediente_presentado",
              "informe_firmado",
              "medida_cumplida",
              "medida_verificada",
              "cierre",
            ],
          },
          en: instante,
        },
      },
    },
    cortesDeVia: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sucesoId: texto,
          numero: texto,
          linea: texto,
          ramal: texto,
          km: numero,
          desde: instante,
          minutos: entero,
        },
      },
    },
    siguiente: {
      ...textoONulo,
      description:
        "Cursor de la página siguiente del mismo parte (mismo día y mismo corte; 1.000 sucesos por página), o null si " +
        "es la última: unidas, las páginas son el parte entero",
    },
  },
} as const;

const informeConjunto = {
  type: ["object", "null"],
  properties: { documentoId: texto, version: entero, firmadoEn: instante },
} as const;

const fila = {
  type: "object",
  properties: {
    sucesoId: texto,
    numero: texto,
    fecha: instante,
    lugar: { type: "object", properties: { linea: texto, ramal: texto, km: numero } },
    tipologia: {
      type: "object",
      properties: { registro: texto, clase: texto, categoria: texto, subtipo: textoONulo, gravedad: texto },
    },
    causasPresuntas: { type: ["array", "null"], items: texto },
    consecuencias: {
      type: "object",
      properties: {
        victimas,
        conTerceros: { type: "boolean" },
        interrumpe: { type: "boolean" },
        interrupcionMinutos: { type: ["integer", "null"] },
        danosViaM: { type: ["number", "null"] },
        marcas,
      },
    },
    medidasAdoptadas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          medidaId: texto,
          origen: texto,
          descripcion: texto,
          cumplidaEn: instante,
          verificadaEn: instanteONulo,
        },
      },
    },
    informeConjunto,
  },
} as const;

export const contenidoDelRegistro = {
  type: "object",
  properties: {
    semestre: { type: "object", properties: { numero: entero, desde: fecha, hasta: fecha } },
    corte: instante,
    filtro,
    filas: { type: "array", items: fila },
    huella: { type: "string", description: "SHA-256 del semestre, el corte, el filtro y las filas" },
    remision: { type: "object", properties: { vence: instante, avisoDesde: instante } },
  },
} as const;

export const filaDelSuceso = {
  type: "object",
  properties: { semestre: { type: ["integer", "null"] }, corte: instante, fila },
} as const;

export const semestresElegibles = {
  type: "object",
  properties: {
    hoy: fecha,
    semestres: {
      type: "array",
      items: {
        type: "object",
        properties: {
          numero: entero,
          desde: fecha,
          hasta: fecha,
          cerrado: { type: "boolean", description: "El semestre ya terminó" },
        },
      },
    },
  },
} as const;
