// Reglas de los operadores del acceso abierto (REQ-ACC-001). Contrato 7.2.1.1: el concesionario garantiza el acceso
// abierto a todo operador inscripto en el RNOF (contrato 1.1.1.115), incluido el propio concesionario si se inscribe
// (circular 4, modificación 1; PBCG 2.1.1.143). Contrato 7.2.3.4: los operadores vinculados se identifican, porque
// preferirlos exige fundamento. Todas las faltas salen juntas, en un solo ErrorDeDominio 422.
import { ErrorDeDominio } from "@crm/nucleo";
import { esFechaCivil } from "@crm/plazos";
import { type CausaDeVinculacion, esCausaDeVinculacion } from "./catalogos.ts";

export type ErrorDeCampo = { campo: string; mensaje: string };

/** Inscripción en el Registro Nacional de Operadores Ferroviarios (contrato 1.1.1.115). */
export type Inscripcion = {
  numero: string;
  /** `AAAA-MM-DD`: desde cuándo rige. */
  inscriptoEl: string;
  /** Referencia de la constancia (acto, expediente o documento) que la acredita. */
  constancia: string;
  /** `AAAA-MM-DD`, último día en que rige; `null` si no vence. */
  venceEl: string | null;
};

/** Marca de vinculación (contrato 7.2.3.4): «vinculado» con su causa o «no vinculado», con vigencia y fundamento. */
export type Vinculacion = {
  vinculado: boolean;
  causa: CausaDeVinculacion | null;
  /** `AAAA-MM-DD`: desde cuándo rige la marca. */
  vigenteDesde: string;
  fundamento: string;
};

export type DatosDeOperador = {
  razonSocial: string;
  linea: string;
  inscripcion: Inscripcion;
  vinculacion: Vinculacion;
};

/** Si el operador es la propia concesionaria (contrato 7.2.3.4: vinculado por ser el concesionario). */
export type ContextoDeOperador = { esLaConcesionaria: boolean };

export const LARGO_MAXIMO_DE_TEXTO = 4000;

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;

export const fechaValida = (texto: unknown): texto is string => typeof texto === "string" && esFechaCivil(texto);

const vacio = (texto: string | null | undefined) => (texto ?? "").trim() === "";

function textoObligatorio(errores: ErrorDeCampo[], campo: string, valor: string, mensaje: string) {
  if (vacio(valor) || valor.length > LARGO_MAXIMO_DE_TEXTO) errores.push({ campo, mensaje });
}

/** Faltas de la marca de vinculación (contrato 7.2.3.4), para el alta y para cada cambio. */
export function erroresDeVinculacion(vinculacion: Vinculacion, contexto: ContextoDeOperador): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const { vinculado, causa } = vinculacion;
  if (contexto.esLaConcesionaria) {
    // Contrato 7.2.3.4: el propio concesionario es un operador vinculado; la marca queda fija.
    if (!vinculado || causa !== "concesionario") {
      errores.push({
        campo: "vinculacion.causa",
        mensaje: "La concesionaria inscripta como operador es «vinculado» por ser el concesionario",
      });
    }
  } else if (vinculado && (causa === null || !esCausaDeVinculacion(causa))) {
    errores.push({
      campo: "vinculacion.causa",
      mensaje:
        "Un operador vinculado lleva su causa: controlada, controlante, mismo grupo o ex integrante del oferente",
    });
  } else if (!vinculado && causa !== null) {
    errores.push({ campo: "vinculacion.causa", mensaje: "Un operador no vinculado no lleva causa" });
  } else if (causa === "concesionario") {
    errores.push({
      campo: "vinculacion.causa",
      mensaje: "La causa «concesionario» es solo de la concesionaria inscripta como operador",
    });
  }
  if (!fechaValida(vinculacion.vigenteDesde)) {
    errores.push({ campo: "vinculacion.vigenteDesde", mensaje: "Fecha de vigencia de la marca como AAAA-MM-DD" });
  }
  textoObligatorio(errores, "vinculacion.fundamento", vinculacion.fundamento, "Fundamento de la marca de vinculación");
  return errores;
}

/** Faltas del alta de un operador (REQ-ACC-001): inscripción en el RNOF con fecha y constancia, y marca. */
export function erroresDeOperador(datos: DatosDeOperador, contexto: ContextoDeOperador): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  textoObligatorio(errores, "razonSocial", datos.razonSocial, "Razón social del operador");
  if (!CODIGO.test(datos.linea)) errores.push({ campo: "linea", mensaje: "Código de línea de la red" });
  const { inscripcion } = datos;
  // Contrato 1.1.1.115 y 7.2.1.1: sin inscripción en el RNOF no hay operador.
  textoObligatorio(errores, "inscripcion.numero", inscripcion.numero, "Número de inscripción en el RNOF");
  if (!fechaValida(inscripcion.inscriptoEl)) {
    errores.push({ campo: "inscripcion.inscriptoEl", mensaje: "Fecha de inscripción en el RNOF como AAAA-MM-DD" });
  }
  textoObligatorio(errores, "inscripcion.constancia", inscripcion.constancia, "Constancia de la inscripción");
  if (inscripcion.venceEl !== null) {
    if (!fechaValida(inscripcion.venceEl)) {
      errores.push({ campo: "inscripcion.venceEl", mensaje: "Vencimiento de la inscripción como AAAA-MM-DD" });
    } else if (fechaValida(inscripcion.inscriptoEl) && inscripcion.venceEl <= inscripcion.inscriptoEl) {
      errores.push({ campo: "inscripcion.venceEl", mensaje: "El vencimiento es posterior a la inscripción" });
    }
  }
  return [...errores, ...erroresDeVinculacion(datos.vinculacion, contexto)];
}

export function exigirSinErrores(errores: readonly ErrorDeCampo[], sujeto: string, codigo = "operador-invalido") {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo,
    titulo: `${sujeto} no cumple con el pliego`,
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores: [...errores],
  });
}

/** La inscripción rige en la fecha (`AAAA-MM-DD`): desde la inscripción hasta su vencimiento, inclusive. */
export function inscripcionVigente(inscripcion: Inscripcion, fecha: string): boolean {
  return inscripcion.inscriptoEl <= fecha && (inscripcion.venceEl === null || fecha <= inscripcion.venceEl);
}

/**
 * Qué le falta al operador de una solicitud para que se pueda aprobar a la fecha, o `null` si nada (REQ-ACC-001;
 * contrato 7.2.1.1: el acceso abierto es para los operadores inscriptos en el RNOF). El alta de la concesionaria como
 * operador necesita la confirmación de un segundo usuario antes de valer.
 */
export function faltaParaAprobar(
  operador: { inscripcion: Inscripcion; altaConfirmada: boolean } | null,
  fecha: string,
): string | null {
  if (!operador) return "El operador no está dado de alta con su inscripción en el RNOF";
  if (!operador.altaConfirmada) return "El alta del operador espera la confirmación de otro usuario del concesionario";
  if (!inscripcionVigente(operador.inscripcion, fecha)) {
    return `El operador no tiene inscripción vigente en el RNOF al ${fecha} (contrato 7.2.1.1)`;
  }
  return null;
}
