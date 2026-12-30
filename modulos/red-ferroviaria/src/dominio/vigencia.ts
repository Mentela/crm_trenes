// Patrón de vigencia de los cambios de la red (REQ-RED-033). Reglas puras, sin base ni reloj: «hoy» llega explícito.
//
// Contrato 1.1.1.78 y 4.1.1 inc. 15: el inventario de la red se actualiza durante toda la concesión; anexo IV 5: cada
// infracción se juzga con el estado de la red del día en que ocurrió. Por eso todo cambio de un tramo, segmento o
// elemento de la red deja su fecha de vigencia, el acto que lo ordena o su fundamento y el autor, no pisa la versión
// anterior (le pone la baja) y, si rige desde antes del día en que se registra (retroactivo), exige fundamento y
// queda marcado. Las tareas siguientes del módulo (situación, responsables, capas) usan este mismo patrón.
import { ErrorDeDominio } from "@crm/nucleo";

/** Fecha civil 'AAAA-MM-DD'. Una vigencia rige desde `vigenteDesde` inclusive hasta `vigenteHasta` exclusive. */
export type FechaCivil = string;

/** Lo que pide un cambio de la red: desde cuándo rige y el acto que lo ordena (con su fecha) o su fundamento. */
export type DatosDelCambio = {
  /** Desde cuándo rige; si falta, desde la fecha del acto. */
  vigenteDesde?: FechaCivil;
  acto?: string | null;
  actoFecha?: FechaCivil | null;
  fundamento?: string | null;
};

/** Un cambio validado: lo que queda registrado junto con la versión nueva y en la auditoría (REQ-RED-033). */
export type CambioConVigencia = {
  vigenteDesde: FechaCivil;
  acto: string | null;
  actoFecha: FechaCivil | null;
  fundamento: string | null;
  /** Quién lo registró: `usuario:<id>`, `sistema:<proceso>`. */
  autor: string;
  /** Rige desde antes del día en que se registró. */
  retroactivo: boolean;
};

/** Los datos de una versión que respalda un mismo cambio, sin su autor, que es un dato personal. */
export type RespaldoDeDatos = Omit<CambioConVigencia, "autor"> & { campos: string[] };

export type ErrorDeCampo = { campo: string; mensaje: string };

/** Entrada de un cambio que no cumple las reglas de vigencia; lleva todos los campos con problemas juntos. */
export const cambioInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "cambio-invalido",
    titulo: "El cambio no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Una fecha 'AAAA-MM-DD' que existe en el calendario (un 30 de febrero no); el año 0000 no existe y la base lo rechaza. */
export function esFechaCivil(valor: unknown): valor is FechaCivil {
  if (typeof valor !== "string" || !RE_FECHA.test(valor) || valor.startsWith("0000")) return false;
  const instante = Date.parse(`${valor}T12:00:00Z`);
  return !Number.isNaN(instante) && new Date(instante).toISOString().slice(0, 10) === valor;
}

/** Argentina usa UTC−3 todo el año (sin horario de verano desde 2009). */
const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

/** La fecha civil de Argentina en ese instante: un cambio es retroactivo respecto del día oficial, no del servidor. */
export function fechaCivilEnArgentina(instante: Date): FechaCivil {
  return new Date(instante.getTime() - DESFASE_ARGENTINA_MS).toISOString().slice(0, 10);
}

/** ISO 8601 con fecha, hora y zona (`Z` o `±hh:mm`): sin zona, el día sería ambiguo. */
const RE_INSTANTE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/**
 * El instante que dice un evento de otro módulo, o `null` si no es ISO 8601 con zona, el día no existe o, en UTC, no cae
 * entre los años 1 y 9999: PostgreSQL no guarda los demás con el texto que da `toISOString`.
 */
export function instanteConZona(valor: unknown): Date | null {
  if (typeof valor !== "string") return null;
  const partes = RE_INSTANTE.exec(valor);
  if (!partes) return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return null;
  // Date acepta un 30 de febrero y lo corre al 2 de marzo: el día escrito tiene que existir.
  const [, a, m, d] = partes;
  const dia = new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)));
  if (dia.getUTCMonth() !== Number(m) - 1 || dia.getUTCDate() !== Number(d)) return null;
  const anio = fecha.getUTCFullYear();
  return anio >= 1 && anio <= 9999 ? fecha : null;
}

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/**
 * Valida un cambio de la red y decide si es retroactivo (REQ-RED-033). Pide fecha de vigencia, el acto con su fecha o
 * un fundamento (con `exigirActo`, el acto siempre) y el autor; un cambio que rige desde antes de `hoy` exige
 * fundamento y queda marcado como retroactivo. Lanza `cambio-invalido` (422) con todos los problemas juntos.
 */
export function validarCambio(
  entrada: DatosDelCambio,
  opciones: { autor: string; hoy: FechaCivil; exigirActo?: boolean },
): CambioConVigencia {
  const errores: ErrorDeCampo[] = [];
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const acto = texto(e.acto);
  const fundamento = texto(e.fundamento);
  const actoFecha = e.actoFecha ?? null;
  const exigirActo = opciones.exigirActo === true;
  const faltaActoFecha = (acto !== "" || exigirActo) && actoFecha === null;

  const desde = e.vigenteDesde ?? actoFecha;
  const desdeValido = esFechaCivil(desde);
  // Sin fecha de vigencia ni fecha del acto, el error es el de la fecha del acto (de ahí sale la vigencia).
  if (!desdeValido && !(desde === null && faltaActoFecha)) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige el cambio va como AAAA-MM-DD" });
  }
  if (acto === "" && (exigirActo || actoFecha !== null || fundamento === "")) {
    errores.push({
      campo: "acto",
      mensaje: exigirActo
        ? "Indicá el acto que ordena el cambio"
        : "Indicá el acto que ordena el cambio o su fundamento",
    });
  }
  if (faltaActoFecha) {
    errores.push({ campo: "actoFecha", mensaje: "Indicá la fecha del acto (AAAA-MM-DD)" });
  } else if (actoFecha !== null && !esFechaCivil(actoFecha)) {
    errores.push({ campo: "actoFecha", mensaje: "La fecha del acto va como AAAA-MM-DD" });
  } else if (actoFecha !== null && (actoFecha as string) > opciones.hoy) {
    errores.push({ campo: "actoFecha", mensaje: "La fecha del acto no puede ser posterior a hoy" });
  }
  if (texto(opciones.autor) === "") {
    errores.push({ campo: "autor", mensaje: "Todo cambio de la red registra su autor" });
  }
  // REQ-RED-033: un cambio con vigencia retroactiva exige fundamento y queda marcado como tal.
  const retroactivo = desdeValido && (desde as string) < opciones.hoy;
  if (retroactivo && fundamento === "") {
    errores.push({
      campo: "fundamento",
      mensaje: `El cambio rige desde antes de hoy (${opciones.hoy}): un cambio retroactivo exige fundamento`,
    });
  }
  if (errores.length > 0) throw cambioInvalido(errores);
  return {
    vigenteDesde: desde as FechaCivil,
    acto: acto === "" ? null : acto,
    actoFecha: actoFecha as FechaCivil | null,
    fundamento: fundamento === "" ? null : fundamento,
    autor: opciones.autor.trim(),
    retroactivo,
  };
}

type ConVigencia = { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null };

/** `fecha` cae en la vigencia (desde inclusive, baja exclusive). Las fechas 'AAAA-MM-DD' se ordenan como texto. */
export const rigeEn = (v: ConVigencia, fecha: FechaCivil) =>
  v.vigenteDesde <= fecha && (v.vigenteHasta === null || fecha < v.vigenteHasta);

/** La versión que regía en `fecha`, si hay (REQ-RED-033: la red a una fecha es exactamente lo que regía ese día). */
export function versionALaFecha<T extends ConVigencia>(versiones: readonly T[], fecha: FechaCivil): T | undefined {
  if (!esFechaCivil(fecha)) {
    throw new ErrorDeDominio({
      codigo: "ubicacion-invalida",
      titulo: "Ubicación inválida",
      estado: 400,
      detalle: "La fecha va como AAAA-MM-DD",
      errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
    });
  }
  return versiones.find((v) => rigeEn(v, fecha));
}
