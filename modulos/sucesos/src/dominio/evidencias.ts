// Evidencias del suceso (técnico 8.3.4; SO-001 IV.2 y IV.3.1.2 c; reglamento operativo arts. 400 y 404; REQ-SUC-010):
// fotos y video del lugar, documentos firmados, la descarga del registrador de eventos y de la terminal a bordo y las
// inspecciones posteriores se preservan para las investigaciones técnicas y judiciales. Cada una queda con su huella
// SHA-256, quién la produjo, cuándo se capturó y cuándo se cargó; la verificación recalcula la huella.
import { ErrorDeDominio } from "@crm/nucleo";

/** De dónde sale la hora de captura: lo que registró el dispositivo o lo que declara quien la carga. */
export type OrigenDeCaptura = "dispositivo" | "declarada";

/** Resultado de recalcular una huella: igual a la registrada, distinta, o el archivo ya no está. */
export type EstadoDeIntegridad = "integra" | "alterada" | "faltante";

/** Quien produjo la evidencia es un identificador (`usuario:…`, `dispositivo:…`), nunca un nombre (Ley 25.326). */
export const AUTOR = /^[a-z][a-z_]*:\S+$/;

const esInstante = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

/**
 * Técnico 8.3.4: la evidencia guarda su autor y su hora de captura. La hora de captura no va a futuro: se carga lo que
 * ya se capturó.
 */
export function validarEvidencia(evidencia: { autor: string; capturadaEn: Date }, contexto: { ahora: Date }): void {
  const errores: { campo: string; mensaje: string }[] = [];
  if (!AUTOR.test(evidencia.autor)) {
    errores.push({ campo: "autor", mensaje: "Un identificador como usuario:<id> o dispositivo:<id>, no un nombre" });
  }
  if (!esInstante(evidencia.capturadaEn)) errores.push({ campo: "capturadaEn", mensaje: "No es un instante válido" });
  else if (evidencia.capturadaEn.getTime() > contexto.ahora.getTime()) {
    errores.push({ campo: "capturadaEn", mensaje: "No puede estar en el futuro" });
  }
  if (errores.length) throw new ErrorDeDominio({ codigo: "validacion", titulo: "La evidencia no es válida", errores });
}

/** REQ-SUC-010: la verificación del expediente compara la huella registrada con la recalculada del contenido. */
export function estadoDeIntegridad(registrada: string, recalculada: string | null): EstadoDeIntegridad {
  if (recalculada === null) return "faltante";
  return registrada === recalculada ? "integra" : "alterada";
}
