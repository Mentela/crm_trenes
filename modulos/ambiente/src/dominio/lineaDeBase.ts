// Reglas de la línea de base ambiental (contrato 19.4.1 a 19.4.3; circular 5, consulta 68). En la etapa de transición
// el concesionario releva y registra con fotos el estado de la zona de la concesión antes de la TdP: puntos (REQ-AMB-001)
// y pasivos ambientales preexistentes (REQ-AMB-002). Lo que no quede registrado es responsabilidad del concesionario
// (consulta 68), así que la regla es estricta: sin foto no entra, y una foto posterior a la TdP no respalda el estado
// previo. Todas las faltas salen juntas, en un solo ErrorDeDominio 422.
import { ErrorDeDominio } from "@crm/nucleo";
import { type Captura, type DatosDelDispositivo, type ErrorDeCampo, resolverCaptura } from "./captura.ts";
import { esTipoDePasivo, TIPOS_DE_PASIVO } from "./catalogos.ts";
import type { DatosExif } from "./exif.ts";
import { EXTENSION_ESTIMADA, faltaDeNumero, KM, type ReglaDeNumero } from "./numeros.ts";

/** Fechas de la concesión que usan las reglas: la TdP (instante) y el fin de la concesión (`AAAA-MM-DD`). */
export type Concesion = { tomaDePosesion: Date; finDeConcesion: string };

export type FotoPropuesta = { tipo: string; exif: DatosExif; dispositivo?: DatosDelDispositivo | undefined };

/** Una foto de la línea de base es una imagen: JPEG (con su EXIF) o PNG. */
export const TIPOS_DE_FOTO = ["image/jpeg", "image/png"] as const;

type Ubicacion = { linea: string; ramal: string; relevadoEl: string };

export type DatosDePunto = Ubicacion & { km: number; descripcion: string };

export type DatosDePasivo = Ubicacion & {
  kmInicio: number;
  kmFin: number;
  tipo: string;
  descripcion: string | null;
  extensionEstimadaM: number;
};

/** Contrato 19.4.1: al menos una foto por punto o pasivo. El tope evita un alta desmedida en un solo pedido. */
export const MAXIMO_DE_FOTOS = 20;
export const LARGO_MAXIMO_DE_DESCRIPCION = 4000;

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

/** Fecha civil argentina (UTC−3) de un instante. */
export const fechaArgentina = (instante: Date) =>
  new Date(instante.getTime() - DESFASE_ARGENTINA_MS).toISOString().slice(0, 10);

const fechaValida = (texto: string) =>
  FECHA.test(texto) && new Date(`${texto}T00:00:00Z`).toISOString().slice(0, 10) === texto;

function erroresDeUbicacion(datos: Ubicacion, concesion: Concesion, errores: ErrorDeCampo[]) {
  if (!CODIGO.test(datos.linea)) errores.push({ campo: "linea", mensaje: "Código de línea de la red" });
  if (!CODIGO.test(datos.ramal)) errores.push({ campo: "ramal", mensaje: "Código de ramal de la red" });
  if (!fechaValida(datos.relevadoEl)) {
    errores.push({ campo: "relevadoEl", mensaje: "Fecha del relevamiento como AAAA-MM-DD" });
  } else if (new Date(`${datos.relevadoEl}T00:00:00-03:00`).getTime() >= concesion.tomaDePosesion.getTime()) {
    // Contrato 19.4.1: la línea de base describe el estado antes de la TdP (el día empieza a las 0 h argentinas).
    errores.push({ campo: "relevadoEl", mensaje: "El relevamiento de la línea de base es anterior a la TdP" });
  }
}

function erroresDeNumero(valor: number, campo: string, regla: ReglaDeNumero, errores: ErrorDeCampo[]) {
  const mensaje = faltaDeNumero(valor, regla);
  if (mensaje) errores.push({ campo, mensaje });
}

function erroresDeDescripcion(descripcion: string | null, obligatoria: boolean, errores: ErrorDeCampo[]) {
  const texto = descripcion?.trim() ?? "";
  if (obligatoria && texto === "") errores.push({ campo: "descripcion", mensaje: "Describí el estado relevado" });
  if (texto.length > LARGO_MAXIMO_DE_DESCRIPCION) {
    errores.push({ campo: "descripcion", mensaje: `Hasta ${LARGO_MAXIMO_DE_DESCRIPCION} caracteres` });
  }
}

/** Faltas de los datos de un punto (sin las fotos): para el alta y para cada edición. */
export function erroresDePunto(datos: DatosDePunto, concesion: Concesion): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  erroresDeUbicacion(datos, concesion, errores);
  erroresDeNumero(datos.km, "km", KM, errores);
  erroresDeDescripcion(datos.descripcion, true, errores);
  return errores;
}

/** Faltas de los datos de un pasivo (sin las fotos): para el alta y para cada edición. */
export function erroresDePasivo(datos: DatosDePasivo, concesion: Concesion): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  erroresDeUbicacion(datos, concesion, errores);
  erroresDeNumero(datos.kmInicio, "kmInicio", KM, errores);
  erroresDeNumero(datos.kmFin, "kmFin", KM, errores);
  if (!esTipoDePasivo(datos.tipo)) {
    errores.push({ campo: "tipo", mensaje: `Uno de: ${TIPOS_DE_PASIVO.join(", ")}` });
  }
  // REQ-AMB-002: «otro» con descripción obligatoria; los demás tipos la admiten.
  erroresDeDescripcion(datos.descripcion, datos.tipo === "otro", errores);
  erroresDeNumero(datos.extensionEstimadaM, "extensionEstimadaM", EXTENSION_ESTIMADA, errores);
  return errores;
}

/**
 * Captura de cada foto, con la regla de la TdP: una foto tomada en la TdP o después no respalda el estado previo
 * (REQ-AMB-001) y queda rechazada para la línea de base. Sin fotos, el punto o el pasivo no entra.
 */
export function capturasDeFotos(
  fotos: readonly FotoPropuesta[],
  concesion: Concesion,
): { capturas: Captura[]; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];
  if (fotos.length === 0) {
    errores.push({ campo: "fotos", mensaje: "Al menos una foto: sin foto no entra a la línea de base" });
  }
  if (fotos.length > MAXIMO_DE_FOTOS) errores.push({ campo: "fotos", mensaje: `Hasta ${MAXIMO_DE_FOTOS} fotos` });
  const capturas: Captura[] = [];
  fotos.forEach((foto, i) => {
    if (!(TIPOS_DE_FOTO as readonly string[]).includes(foto.tipo)) {
      errores.push({ campo: `fotos[${i}].tipo`, mensaje: "Foto JPEG o PNG" });
    }
    const resultado = resolverCaptura(foto.exif, foto.dispositivo, `fotos[${i}]`);
    errores.push(...resultado.errores);
    if (!resultado.captura) return;
    if (resultado.captura.tomadaEn.getTime() >= concesion.tomaDePosesion.getTime()) {
      errores.push({
        campo: `fotos[${i}].tomadaEn`,
        mensaje: "Tomada en la TdP o después: no respalda el estado previo (contrato 19.4.1)",
      });
    }
    capturas.push(resultado.captura);
  });
  return { capturas, errores };
}

const CAMPOS_NUMERICOS = ["km", "kmInicio", "kmFin", "extensionEstimadaM"];

/**
 * Todas las faltas son de un número que no entra en su columna. En un alta con archivos se exigen recién después de buscar
 * si el envío ya se guardó: hasta T1-683 los decimales de más se guardaban redondeados, y el reintento de uno de esos
 * envíos tiene que contestar lo guardado (T1-665).
 */
export const sonSoloDeNumeros = (errores: readonly ErrorDeCampo[]) =>
  errores.every((e) => CAMPOS_NUMERICOS.includes(e.campo));

/** Lanza el 422 con todas las faltas juntas. */
export function exigirSinErrores(errores: readonly ErrorDeCampo[], que: string): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "linea-de-base-invalida",
    titulo: `${que} no cumple con la línea de base`,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}
