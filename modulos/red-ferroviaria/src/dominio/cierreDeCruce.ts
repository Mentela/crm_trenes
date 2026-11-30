// El cierre de un cruce irregular que informa sucesos y la baja que pide en la red (REQ-RED-014; SO-PE-001 V.3.3.4).
// Reglas puras, sin base ni reloj.
//
// ADR 0009 §3: red ferroviaria es maestro y no importa a sucesos. Lee `sucesos.cruce-irregular-cerrado` (versión 1)
// por su nombre, con este esquema propio y tolerante: valida lo que usa e ignora los campos de más. La forma sale del
// `SPEC.md` de sucesos (campos comunes del recurso más `cruceId`, `cerradoEn` y `actaDeCierre`).
import { type DatosDelCambio, type ErrorDeCampo, fechaCivilEnArgentina } from "./vigencia.ts";

export const EVENTO_CRUCE_IRREGULAR_CERRADO = "sucesos.cruce-irregular-cerrado";
/** La única versión que este lector entiende; una incompatible sube la versión y se registra como error. */
export const VERSION_DEL_CIERRE_DE_CRUCE = 1;

/** Lo que la baja usa del cierre. `cerradoEn` normalizado a ISO 8601 en UTC. */
export type CierreDeCruce = {
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  /** Id del PaN en red ferroviaria, si sucesos lo tenía relevado. */
  cruceId: string | null;
  cerradoEn: string;
  actaDeCierre: string | null;
};

export type LecturaDelCierre = { valido: true; cierre: CierreDeCruce } | { valido: false; errores: ErrorDeCampo[] };

/** ISO 8601 con fecha, hora y zona (`Z` o `±hh:mm`): sin zona, el día del cierre sería ambiguo. */
const RE_INSTANTE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

const textoNoVacio = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function instante(valor: unknown): Date | null {
  if (typeof valor !== "string") return null;
  const partes = RE_INSTANTE.exec(valor);
  if (!partes) return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  // Date acepta un 30 de febrero y lo corre al 2 de marzo: el día escrito tiene que existir.
  const [, a, m, d] = partes;
  const dia = new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)));
  if (dia.getUTCMonth() !== Number(m) - 1 || dia.getUTCDate() !== Number(d)) return null;
  return fecha;
}

/**
 * Lee los datos de `sucesos.cruce-irregular-cerrado` versión 1. Nunca lanza: un mensaje que no tiene la forma devuelve
 * todos sus errores juntos, para el registro de mensajes rechazados.
 */
export function leerCierreDeCruce(datos: unknown): LecturaDelCierre {
  if (typeof datos !== "object" || datos === null || Array.isArray(datos)) {
    return { valido: false, errores: [{ campo: "datos", mensaje: "Los datos del evento son un objeto" }] };
  }
  const d = datos as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  for (const campo of ["sucesoId", "numero", "linea", "ramal"] as const) {
    if (!textoNoVacio(d[campo])) errores.push({ campo, mensaje: "Texto no vacío" });
  }
  if (typeof d.km !== "number" || !Number.isFinite(d.km) || d.km < 0) {
    errores.push({ campo: "km", mensaje: "Número mayor o igual a 0" });
  }
  // Tolerante: un `cruceId` o un `actaDeCierre` que falta vale como null.
  if (d.cruceId != null && !textoNoVacio(d.cruceId)) {
    errores.push({ campo: "cruceId", mensaje: "Texto no vacío o null" });
  }
  const cerradoEn = instante(d.cerradoEn);
  if (!cerradoEn) errores.push({ campo: "cerradoEn", mensaje: "ISO 8601 con fecha, hora y zona horaria" });
  if (d.actaDeCierre != null && !textoNoVacio(d.actaDeCierre)) {
    errores.push({ campo: "actaDeCierre", mensaje: "Texto no vacío o null" });
  }
  if (errores.length > 0) return { valido: false, errores };
  return {
    valido: true,
    cierre: {
      sucesoId: (d.sucesoId as string).trim(),
      numero: (d.numero as string).trim(),
      linea: (d.linea as string).trim(),
      ramal: (d.ramal as string).trim(),
      km: d.km as number,
      cruceId: d.cruceId == null ? null : (d.cruceId as string).trim(),
      cerradoEn: (cerradoEn as Date).toISOString(),
      actaDeCierre: d.actaDeCierre == null ? null : (d.actaDeCierre as string).trim(),
    },
  };
}

/**
 * La baja del PaN que pide el cierre (REQ-RED-014): rige desde el día del cierre en Argentina, con el suceso (y el acta
 * del escribano, si vino) como acto de esa fecha. Lleva siempre fundamento: el worker puede procesar el evento días
 * después y entonces la baja es retroactiva (REQ-RED-033 exige fundamento).
 */
export function bajaPorCierre(cierre: CierreDeCruce): Required<DatosDelCambio> {
  const dia = fechaCivilEnArgentina(new Date(cierre.cerradoEn));
  const acta = cierre.actaDeCierre ? ` (acta ${cierre.actaDeCierre})` : "";
  return {
    vigenteDesde: dia,
    acto: `Cierre del cruce irregular del suceso ${cierre.numero}${acta}`,
    actoFecha: dia,
    // SO-PE-001 V.3.3.4: ante un accidente en un cruce irregular, Vía y Obras lo cierra con constancia de escribano.
    fundamento: `SO-PE-001 V.3.3.4: Vía y Obras cerró el cruce irregular después del suceso ${cierre.numero} (${cierre.sucesoId}); lo informó sucesos`,
  };
}
