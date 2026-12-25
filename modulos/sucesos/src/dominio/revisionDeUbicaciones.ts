// Reglas de la revisión de los sucesos registrados antes de cargar la red (T1-442; REQ-RED-001; circular 5, C62; contrato
// 24.3): cuáles se pueden corregir y con qué motivo.
import { ErrorDeDominio } from "@crm/nucleo";
import type { EstadoDelSuceso } from "../contratos.ts";

/** Sucesos de una página de la vista previa y de una confirmación: se confirma lo que entra en una página. */
export const SUCESOS_POR_REVISION = 50;

/** Largo máximo del motivo de la corrección. */
export const MOTIVO_DE_LA_CORRECCION_MAXIMO = 2000;

/** Por qué un suceso se muestra pero no se corrige. */
export const IMPEDIMENTOS_DE_LA_CORRECCION = ["cerrado", "ramal_de_otra_linea"] as const;
export type ImpedimentoDeLaCorreccion = (typeof IMPEDIMENTOS_DE_LA_CORRECCION)[number];

/**
 * Un suceso cerrado no cambia más: es una decisión nuestra, ningún artículo lo pide, y la vista previa lo muestra con su
 * impedimento. La sesión de revisión la aceptó en la PR #510, igual que corregir los ya informados. Los demás estados se
 * corrigen: «informado» dice que están los once datos del aviso
 * (SO-PE-001 V.1.1.1), y si el lugar cae en la concesión no es uno de ellos. Un ramal concesionado de otra línea es un error
 * de carga del suceso (como en los bienes afectados, REQ-SUC-027): se corrige editando la línea o el ramal, no acá.
 */
export function impedimentoDeLaCorreccion(
  suceso: { estado: EstadoDelSuceso; linea: string },
  tramo: { linea: string },
): ImpedimentoDeLaCorreccion | null {
  if (suceso.estado === "cerrado") return "cerrado";
  return tramo.linea === suceso.linea ? null : "ramal_de_otra_linea";
}

/** El motivo, sin espacios de más. Obligatorio: un dato que entra en presentaciones no se corrige sin decir por qué (422). */
export function validarMotivoDeLaCorreccion(motivo: string): string {
  const limpio = motivo.trim();
  if (limpio === "" || limpio.length > MOTIVO_DE_LA_CORRECCION_MAXIMO) {
    throw new ErrorDeDominio({
      codigo: "motivo-obligatorio",
      titulo: "Falta el motivo de la corrección",
      estado: 422,
      errores: [
        {
          campo: "motivo",
          mensaje: `Explicá por qué se corrigen, en hasta ${MOTIVO_DE_LA_CORRECCION_MAXIMO} caracteres`,
        },
      ],
    });
  }
  return limpio;
}

/**
 * Lo presentado o comunicado en lo que puede figurar un suceso, y que su corrección no cambia. `pedido_de_autoridad` es el
 * expediente que pidió una autoridad (contrato 7.6.4.2): lleva el dato que se corrige.
 */
export const DOCUMENTOS_EN_QUE_FIGURA = [
  "aviso",
  "aviso_de_demanda",
  "comunicacion",
  "expediente_presentado",
  "parte_diario",
  "pedido_de_autoridad",
  "registro_semestral",
] as const;
export type DocumentoEnQueFigura = (typeof DOCUMENTOS_EN_QUE_FIGURA)[number];
