// Esquemas JSON de las rutas del tablero de seguimiento y del estado de situación de una línea (T1-34): validan la
// entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Las respuestas declaran todas sus propiedades.
import { ESTADOS_DEL_RELOJ } from "../dominio/relojes.ts";
import { NOMBRES_DE_RELOJ } from "../dominio/tablero.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { filtroDeInvestigacion, investigacion } from "./esquemasDeSucesos.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDelTablero = {
  400: problema("Consulta mal formada o cursor inválido"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  422: problema("Escenario de peaje desconocido"),
} as const;

export const erroresDeLecturaDelEstado = {
  400: problema("Consulta mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite leer"),
  404: problema("No existe, o la línea es de otra empresa o no está entera en el alcance del usuario"),
  422: problema("La fecha de corte es posterior a ahora"),
  503: problema("El almacén de archivos no está configurado"),
} as const;

export const erroresDeEmisionDelEstado = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("La línea no está entera en el alcance del usuario"),
  422: problema("La fecha de corte es posterior a ahora"),
  503: problema("El almacén de archivos no está configurado"),
} as const;

const codigo = { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 } as const;
const instante = { type: "string", description: "ISO 8601 con zona horaria" } as const;
const corte = {
  type: "string",
  maxLength: 40,
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,3})?)?(Z|[+-]\\d{2}:\\d{2})$",
  description: "Fecha de corte: instante ISO 8601 con zona horaria, no posterior a ahora",
} as const;
const textoONulo = { type: ["string", "null"] } as const;
const ESTADOS = Object.keys(ESTADOS_DEL_RELOJ);
const TIPOS = Object.keys(NOMBRES_DE_RELOJ);

export const filtroDelTablero = {
  type: "object",
  additionalProperties: false,
  properties: {
    linea: codigo,
    ramal: codigo,
    investigacion: filtroDeInvestigacion,
    despuesDe: { type: "string", maxLength: 200, description: "El `siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: 200 },
    escenario: {
      ...codigo,
      pattern: "^[a-z0-9][a-z0-9_-]*$",
      description:
        "Escenario de peaje de la exposición (`GET /sucesos/escenarios-de-peaje`); sin él, el tope de la línea",
    },
  },
} as const;

export const escenarioDePeaje = {
  type: "object",
  properties: {
    id: { type: "string" },
    nombre: { type: "string" },
    linea: textoONulo,
    peajeMaximo: { type: "number", description: "US$ por tonelada-kilómetro bruta" },
    norma: { type: "string" },
  },
} as const;

/** Anexo IV 3: la multa de referencia del reloj; nunca exigible. */
const exposicion = {
  type: ["object", "null"],
  description: "Exposición de referencia (anexo IV): lectura propia, nunca monto exigible; null si no corresponde",
  properties: {
    rotulo: { type: "string" },
    exigible: { type: "boolean" },
    up: { type: "number", description: "Unidades de penalización: no cambian con el escenario" },
    dias: { type: ["integer", "null"], description: "Días de demora contados, si la multa es por día" },
    usd: { type: "number", description: "Valor en US$ con el peaje máximo del escenario, al centavo" },
    norma: { type: "string" },
    descripcion: { type: "string" },
    escenario: escenarioDePeaje,
  },
} as const;

export const escenariosDePeaje = {
  type: "object",
  properties: {
    upPorPeajeMaximo: { type: "number", description: "Anexo IV 3: la UP vale 100 veces el peaje máximo" },
    advertencia: { type: "string" },
    escenarios: { type: "array", items: escenarioDePeaje },
  },
} as const;

const relojDelTablero = {
  type: "object",
  properties: {
    clave: { type: "string" },
    tipo: { type: "string", enum: TIPOS },
    nombre: { type: "string" },
    inicio: instante,
    vence: instante,
    avisoDesde: { ...instante, description: "Desde cuándo está «por vencer»" },
    cumplidoEn: textoONulo,
    estado: { type: "string", enum: ESTADOS },
    aValidarEn: {
      ...textoONulo,
      description:
        "Estado `a_validar` (T1-172): la hora declarada de un envío retroactivo con constancia, a validar por otro usuario; ni cumplido ni vencido",
    },
    exposicion,
  },
} as const;

/** SO-PE-001 V.2.1, V.2.6 y V.3.3.7: el resumen de `GET /sucesos/:id/recurrencia`, solo con lo que el usuario ve. */
const resumenDeRecurrencia = {
  type: "object",
  description: "Si es recurrente en su km o su paso a nivel (12 meses), solo con los antecedentes que el usuario ve",
  properties: {
    recurrente: { type: "boolean" },
    antecedentes: { type: "integer", description: "Cuántos antecedentes hay, hasta el tope (500)" },
    truncado: { type: "boolean", description: "Hubo más antecedentes que el tope" },
    toleranciaKm: { type: "number", description: "El «mismo km»: la distancia máxima en el mismo ramal" },
    pasoANivel: {
      type: ["object", "null"],
      description: "El paso a nivel de la red donde fue el suceso, si es recurrente y fue en uno",
      properties: { denominacion: { type: "string" } },
    },
  },
} as const;

export const paginaDelTablero = {
  type: "object",
  properties: {
    calculadoEn: { ...instante, description: "Instante al que se evaluaron los relojes" },
    escenario: {
      ...escenarioDePeaje,
      type: ["object", "null"],
      description: "El escenario elegido; null si cada suceso usa el tope de su línea",
    },
    advertencia: { type: "string" },
    sucesos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          numero: { type: "string" },
          linea: { type: "string" },
          ramal: { type: "string" },
          km: { type: "number" },
          estado: { type: "string" },
          investigacion,
          clase: { type: "string" },
          gravedad: { type: "string" },
          horaSuceso: instante,
          proximoVencimiento: { ...textoONulo, description: "Vencimiento más próximo de un reloj pendiente" },
          recurrencia: resumenDeRecurrencia,
          relojes: { type: "array", items: relojDelTablero },
        },
      },
    },
    siguiente: textoONulo,
  },
} as const;

export const pedidoDeEmision = {
  type: "object",
  required: ["linea", "corte"],
  additionalProperties: false,
  properties: { linea: codigo, corte },
} as const;

export const consultaDelEstado = {
  type: "object",
  required: ["linea", "corte"],
  additionalProperties: false,
  properties: {
    linea: codigo,
    corte,
    empresa: { ...codigo, description: "Empresa del estado de situación; por omisión, la del usuario" },
  },
} as const;

export const consultaDeEmpresa = {
  type: "object",
  additionalProperties: false,
  properties: { empresa: { ...codigo, description: "Empresa del informe; por omisión, la del usuario" } },
} as const;

export const parametroDelEstado = {
  type: "object",
  required: ["id"],
  properties: { id: { type: "string", pattern: "^inf_[0-9a-f-]{36}$", maxLength: 60 } },
} as const;

const propiedadesDelEmitido = {
  id: { type: "string" },
  linea: { type: "string" },
  corte: instante,
  plantilla: { type: "string" },
  version: { type: "integer" },
  huella: { type: "string", description: "SHA-256 del PDF" },
  huellaDatos: { type: "string", description: "SHA-256 del JSON canónico de los datos" },
  emitidoEn: instante,
} as const;

export const estadoEmitido = { type: "object", properties: propiedadesDelEmitido } as const;

export const emision = {
  type: "object",
  properties: {
    ...propiedadesDelEmitido,
    nuevo: { type: "boolean", description: "false si ya estaba emitido con el mismo corte y contenido" },
  },
} as const;

const relojAlCorte = {
  type: "object",
  properties: {
    clave: { type: "string" },
    tipo: { type: "string", enum: TIPOS },
    nombre: { type: "string" },
    inicio: instante,
    vence: instante,
    cumplidoEn: textoONulo,
    estado: { type: "string", enum: ESTADOS },
    aValidarEn: {
      ...textoONulo,
      description:
        "Estado `a_validar` (T1-172): la hora declarada de un envío retroactivo con constancia, a validar por otro usuario; ni cumplido ni vencido",
    },
  },
} as const;

export const datosDelEstado = {
  type: "object",
  properties: {
    empresa: { type: "string" },
    linea: { type: "string" },
    corte: instante,
    resumen: {
      type: "object",
      properties: {
        sucesos: { type: "integer" },
        relojes: {
          type: "object",
          properties: Object.fromEntries(ESTADOS.map((e) => [e, { type: "integer" }])),
        },
      },
    },
    sucesos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          numero: { type: "string" },
          horaSuceso: instante,
          ramal: { type: "string" },
          km: { type: "number" },
          clase: { type: "string" },
          tipologia: { type: "string" },
          gravedad: { type: "string" },
          proximoVencimiento: textoONulo,
          relojes: { type: "array", items: relojAlCorte },
        },
      },
    },
  },
} as const;
