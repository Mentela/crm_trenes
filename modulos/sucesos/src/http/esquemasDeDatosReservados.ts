// Esquemas JSON de la lectura auditada de los datos reservados del suceso (T1-87; REQ-SUC-007 y REQ-SUC-024; Ley
// 25.326): validan la entrada (ajv de Fastify) y alimentan el OpenAPI que publica `apps/api`. Es la única respuesta
// del módulo con el nombre, el documento, el domicilio, el contacto y las lesiones de una persona, el contenido del
// informe /03 y de la denuncia, y lo que se le pidió a un agente y lo que respondió.

import { MOTIVO_MAXIMO } from "../dominio/datosReservados.ts";
import { ROLES_DE_PERSONA } from "../dominio/personas.ts";
import { esquemaDeProblema } from "./esquemas.ts";

const problema = (description: string) => ({ description, ...esquemaDeProblema });

export const erroresDeLecturaReservada = {
  400: problema("Entrada mal formada"),
  401: problema("Sin token o token inválido"),
  403: problema("Sin el rol de datos reservados, o ningún rol permite leer"),
  404: problema("No existe, o el suceso es de otra empresa, línea o ramal"),
  422: problema("Falta el motivo de la lectura"),
} as const;

export const pedidoDeLectura = {
  type: "object",
  required: ["motivo"],
  additionalProperties: false,
  properties: {
    motivo: {
      type: "string",
      maxLength: 2000,
      description: `Para qué se leen (Ley 25.326). Obligatorio, hasta ${MOTIVO_MAXIMO} caracteres sin los espacios de los bordes; queda en la auditoría`,
    },
  },
} as const;

const textoONulo = { type: ["string", "null"] } as const;
const contenido = { type: "object", additionalProperties: true } as const;

const persona = {
  type: "object",
  properties: {
    id: { type: "string" },
    rol: { type: "string", enum: ["conductor", "jefe_tren", ...ROLES_DE_PERSONA] },
    nombre: textoONulo,
    documento: textoONulo,
    legajo: textoONulo,
    domicilio: textoONulo,
    contacto: textoONulo,
    lesiones: textoONulo,
    registradaEn: { type: "string", format: "date-time" },
  },
} as const;

const documento = {
  type: "object",
  properties: {
    id: { type: "string" },
    tipo: { type: "string", enum: ["informe_tercero", "denuncia"] },
    nombre: { type: "string" },
    formulario: { type: "string" },
    versiones: {
      type: "array",
      description: "De la primera a la vigente",
      items: {
        type: "object",
        properties: {
          numero: { type: "integer" },
          contenido,
          huella: { type: "string", description: "SHA-256 del contenido" },
          motivo: textoONulo,
          registradaEn: { type: "string", format: "date-time" },
        },
      },
    },
  },
} as const;

const pedido = {
  type: "object",
  properties: {
    id: { type: "string" },
    notificadoEn: { type: "string", format: "date-time" },
    agente: { type: "object", properties: { nombre: textoONulo, legajo: textoONulo } },
    contenido: { ...contenido, description: "Lo que se le pidió al agente (formulario SO-PE-001/06)" },
    huella: { type: "string" },
    descargo: {
      type: ["object", "null"],
      properties: {
        id: { type: "string" },
        firmadoEn: { type: "string", format: "date-time" },
        recibidoEn: { type: "string", format: "date-time" },
        contenido: { ...contenido, description: "Lo que respondió el agente (formulario SO-PE-001/07)" },
        huella: { type: "string" },
      },
    },
  },
} as const;

export const datosReservados = {
  type: "object",
  properties: {
    sucesoId: { type: "string" },
    personas: { type: "array", items: persona, description: "Testigos, víctimas, lesiones y demás personas" },
    documentos: { type: "array", items: documento, description: "El informe /03 y la denuncia o exposición civil" },
    pedidosDeInforme: { type: "array", items: pedido, description: "Pedidos de informe (/06) y sus descargos (/07)" },
  },
} as const;
