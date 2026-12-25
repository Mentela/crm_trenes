// Lectura auditada de los datos reservados del suceso (T1-87; REQ-SUC-007 y REQ-SUC-024; SO-001 IV.3.1.2 b y
// IV.3.1.4; SO-PE-001 V.2.1, V.3.3.5 a V.3.3.8 y V.3.4 a V.3.7, formularios /03, /06 y /07; Ley 25.326, arts. 9 y 10):
// testigos, víctimas, lesiones, la denuncia, los pedidos de informe y los descargos solo los lee quien tiene el rol
// `datos_reservados` (T1-86), diciendo para qué, y cada lectura queda en la auditoría con los campos que salieron,
// nunca con sus valores.
import { ErrorDeDominio } from "@crm/nucleo";
import { DOCUMENTOS_RESERVADOS, type TipoDeDocumento } from "./expediente.ts";

/** Largo máximo del motivo de una lectura de los datos reservados. */
export const MOTIVO_MAXIMO = 500;

/**
 * Ley 25.326 (arts. 9 y 10, seguridad y confidencialidad): toda lectura de los datos reservados del suceso dice para
 * qué se hace; el motivo queda guardado y la auditoría lleva su id (T1-473). Obligatorio, sin espacios de más y de hasta
 * 500 caracteres.
 */
export function validarMotivoDeLectura(motivo: string | null | undefined): string {
  const valor = typeof motivo === "string" ? motivo.trim() : "";
  if (valor === "" || valor.length > MOTIVO_MAXIMO) {
    throw new ErrorDeDominio({
      codigo: "motivo-obligatorio",
      titulo: "Falta el motivo de la lectura",
      estado: 422,
      detalle:
        "Para ver los datos reservados del suceso hay que decir para qué (queda guardado con el usuario y no se puede cambiar)",
      errores: [{ campo: "motivo", mensaje: `Motivo de la lectura, hasta ${MOTIVO_MAXIMO} caracteres` }],
    });
  }
  return valor;
}

/** Los datos de una persona del suceso que son reservados (SO-PE-001 V.3.3.5 a V.3.3.8). */
export const CAMPOS_DE_PERSONA = ["nombre", "documento", "legajo", "domicilio", "contacto", "lesiones"] as const;

type CampoDePersona = (typeof CAMPOS_DE_PERSONA)[number];

/** Lo mínimo de una lectura para saber qué campos salieron. */
export type LecturaDeReservados = {
  personas: readonly Record<CampoDePersona, string | null>[];
  documentos: readonly { tipo: TipoDeDocumento }[];
  pedidosDeInforme: readonly {
    agente: { nombre: string | null; legajo: string | null };
    descargo: { id: string } | null;
  }[];
};

/**
 * Los campos que salieron en una lectura, para la auditoría: solo sus nombres, nunca un valor ni su huella (un DNI o un
 * nombre se recuperan probando candidatos). Un campo cuenta si alguna fila lo trae con valor. El orden es fijo: el de
 * la respuesta.
 */
export function camposLeidos(lectura: LecturaDeReservados): string[] {
  const campos: string[] = [];
  for (const campo of CAMPOS_DE_PERSONA) {
    if (lectura.personas.some((p) => p[campo] !== null)) campos.push(`personas.${campo}`);
  }
  for (const tipo of DOCUMENTOS_RESERVADOS) {
    if (lectura.documentos.some((d) => d.tipo === tipo)) campos.push(`documentos.${tipo}`);
  }
  const pedidos = lectura.pedidosDeInforme;
  if (pedidos.some((p) => p.agente.nombre !== null)) campos.push("pedidosDeInforme.agente.nombre");
  if (pedidos.some((p) => p.agente.legajo !== null)) campos.push("pedidosDeInforme.agente.legajo");
  if (pedidos.length > 0) campos.push("pedidosDeInforme.contenido");
  if (pedidos.some((p) => p.descargo !== null)) campos.push("descargos.contenido");
  return campos;
}
