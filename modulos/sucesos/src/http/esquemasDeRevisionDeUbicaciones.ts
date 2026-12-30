// Esquemas JSON de la revisión de los sucesos registrados antes de cargar la red (T1-442): validan la entrada (ajv de
// Fastify) y alimentan el OpenAPI que publica `apps/api`. Lo que no está en las respuestas no sale.
import {
  DOCUMENTOS_EN_QUE_FIGURA,
  IMPEDIMENTOS_DE_LA_CORRECCION,
  MOTIVO_DE_LA_CORRECCION_MAXIMO,
  SUCESOS_POR_REVISION,
} from "../dominio/revisionDeUbicaciones.ts";
import { esquemaDeProblema } from "./esquemas.ts";
import { suceso } from "./esquemasDeSucesos.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLaRevision = {
  400: problema("Consulta mal formada o sin la línea"),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("La línea está fuera del alcance del usuario, o la ve solo en algunos ramales"),
} as const;

export const erroresDeLaCorreccion = {
  400: problema(`Entrada mal formada, sin sucesos o con más de ${SUCESOS_POR_REVISION}`),
  401: problema("Sin token o token inválido"),
  403: problema("Ningún rol permite escribir"),
  404: problema("Un suceso no existe o es de otra empresa o línea, o el usuario ve la línea solo en algunos ramales"),
  409: problema(
    "`revision-desactualizada`: algún suceso cambió desde la vista previa, ya se corrigió, está cerrado, es de un ramal " +
      "de otra línea o la red cambió. `errores` dice cuál (`sucesos/0`) y no se corrigió ninguno",
  ),
  422: problema("Falta el motivo o un suceso está dos veces"),
} as const;

const idDeSuceso = { type: "string", pattern: "^suc_[0-9a-f-]{36}$", maxLength: 60 } as const;

export const filtroDeLaRevision = {
  type: "object",
  additionalProperties: false,
  required: ["linea"],
  properties: {
    linea: { type: "string", pattern: "^[a-z0-9][a-z0-9-]*$", maxLength: 60 },
    despuesDe: { ...idDeSuceso, description: "El `siguiente` de la página anterior" },
    limite: { type: "integer", minimum: 1, maximum: SUCESOS_POR_REVISION, default: SUCESOS_POR_REVISION },
  },
} as const;

const ubicacion = {
  type: "object",
  properties: { fueraDeLaConcesion: { type: "boolean" }, tramoId: { type: ["string", "null"] } },
} as const;

const { id, numero, empresaId, linea, ramal, km, horaSuceso, estado, version } = suceso.properties;

export const paginaDeLaRevision = {
  type: "object",
  properties: {
    sucesos: {
      type: "array",
      description: "Los de la página que cambiarían. Puede venir vacío aunque haya otra página",
      items: {
        type: "object",
        properties: {
          ...{ id, numero, empresaId, linea, ramal, km, horaSuceso, estado, version },
          actual: ubicacion,
          propuesto: ubicacion,
          tramo: {
            type: "object",
            description: "El tramo concesionado que contiene la ubicación a la fecha del suceso",
            properties: { linea, ramal, kmDesde: { type: "number" }, kmHasta: { type: "number" } },
          },
          impedimento: {
            type: ["string", "null"],
            enum: [...IMPEDIMENTOS_DE_LA_CORRECCION, null],
            description:
              "Por qué no se puede confirmar: `cerrado` (lo cerrado no cambia, por decisión del sistema) o " +
              "`ramal_de_otra_linea` (se corrige editando el suceso)",
          },
          figuraEn: {
            type: "array",
            description:
              "Lo presentado o comunicado que lleva el suceso. La corrección no lo cambia. No incluye el estado de " +
              "situación, que puede llevarlo: el dato está en cada informe emitido y esta vista no lo consulta. Tampoco " +
              "la exportación completa, de la que no se guarda qué sucesos llevó. Los tipos de `noSeMuestran` no están acá",
            items: {
              type: "object",
              properties: {
                documento: {
                  type: "string",
                  enum: DOCUMENTOS_EN_QUE_FIGURA,
                  description:
                    "`pedido_de_autoridad`: el expediente que pidió una autoridad, que lleva el dato que se corrige. Cuenta " +
                    "los pedidos registrados, no las entregas: con una evidencia que no coincidía con su huella no se " +
                    "entregó nada y el pedido quedó igual. No cuenta los anteriores a la migración 0033 (T1-473): quedaron " +
                    "solo en la auditoría, así que puede haber más. `parte_diario` y `registro_semestral`: a quien no es " +
                    "del concesionario, solo los que tienen algún envío que no se anuló por `cargado_por_error` ni por " +
                    "`documento_equivocado`",
                },
                cantidad: { type: "integer" },
                enviados: {
                  type: ["integer", "null"],
                  description:
                    "De esos, los que constan enviados. Un parte o un registro emitido puede no estarlo. Null en " +
                    "`pedido_de_autoridad`: no se sabe si se entregó",
                },
              },
            },
          },
          noSeMuestran: {
            type: "array",
            description:
              "Los tipos que no se muestran por el rol o el alcance del usuario. No dice si hay: el valor es el mismo " +
              "haya o no documentos. El parte diario y el registro semestral los ve quien tiene todas las empresas y la " +
              "línea entera; el pedido de una autoridad, el concesionario de la empresa del suceso",
            items: { type: "string", enum: DOCUMENTOS_EN_QUE_FIGURA },
          },
        },
      },
    },
    revisados: {
      type: "integer",
      description: "Cuántos marcados fuera de la concesión se miraron en la página; los demás siguen afuera",
    },
    siguiente: { type: ["string", "null"] },
  },
} as const;

export const correccionDeUbicaciones = {
  type: "object",
  additionalProperties: false,
  required: ["motivo", "sucesos"],
  properties: {
    motivo: {
      type: "string",
      maxLength: MOTIVO_DE_LA_CORRECCION_MAXIMO,
      description: "Queda guardado con el usuario y no se puede cambiar. No va en la auditoría ni en el evento",
    },
    sucesos: {
      type: "array",
      minItems: 1,
      maxItems: SUCESOS_POR_REVISION,
      description: "Los que se corrigen, como se vieron en la vista previa",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "version", "tramoId"],
        properties: {
          id: idDeSuceso,
          version: { type: "integer", minimum: 1 },
          tramoId: { type: "string", minLength: 1, maxLength: 100, description: "El de `propuesto`" },
        },
      },
    },
  },
} as const;

export const ubicacionesCorregidas = {
  type: "object",
  properties: {
    corregidos: {
      type: "array",
      items: { type: "object", properties: { id, numero, version, anterior: ubicacion, nuevo: ubicacion } },
    },
  },
} as const;
