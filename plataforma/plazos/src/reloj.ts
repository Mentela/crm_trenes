// Reloj de un plazo: desde cuándo corre, cuándo vence, desde cuándo avisa y si ya se cumplió. Es un valor
// inmutable; la hora actual entra como parámetro (en la aplicación, del Reloj inyectable de @crm/nucleo).
import { calcularVencimiento, type Plazo } from "./computo.ts";
import { plazoInvalido } from "./errores.ts";
import { validarInstante } from "./fechas.ts";

/** Avisar una cantidad de horas antes de vencer, o cuando se consumió esa fracción del plazo (0 a 1]. */
export type UmbralDeAviso = { horasAntes: number } | { fraccionConsumida: number };

export type EstadoReloj = "en_curso" | "por_vencer" | "vencido" | "cumplido";

export type RelojDePlazo = {
  readonly inicio: Date;
  readonly plazo: Plazo;
  /** Último instante dentro del plazo. */
  readonly vencimiento: Date;
  readonly umbral: UmbralDeAviso;
  /** Desde este instante el reloj está "por vencer". */
  readonly avisoDesde: Date;
  readonly cumplidoEn: Date | null;
};

export type EvaluacionReloj = {
  estado: EstadoReloj;
  /** Negativo si venció; null si se cumplió. */
  restanteMs: number | null;
  transcurridoMs: number;
  /** Cuánto del plazo se consumió, de 0 a 1. */
  fraccion: number;
  /** Solo para un reloj cumplido: si se cumplió dentro del plazo. */
  aTiempo: boolean | null;
};

/** Sin umbral explícito, avisa cuando queda el último cuarto del plazo (como la demo de sucesos). */
export const UMBRAL_POR_DEFECTO: UmbralDeAviso = { fraccionConsumida: 0.75 };

const HORA_MS = 3_600_000;

function calcularAviso(inicio: Date, vencimiento: Date, umbral: UmbralDeAviso): Date {
  const total = vencimiento.getTime() - inicio.getTime();
  if ("horasAntes" in umbral) {
    if (!Number.isFinite(umbral.horasAntes) || umbral.horasAntes < 0)
      throw plazoInvalido("umbral.horasAntes", "Las horas de aviso no pueden ser negativas");
    return new Date(Math.max(inicio.getTime(), vencimiento.getTime() - umbral.horasAntes * HORA_MS));
  }
  const f = umbral.fraccionConsumida;
  if (!(f > 0 && f <= 1)) throw plazoInvalido("umbral.fraccionConsumida", "La fracción tiene que estar entre 0 y 1");
  return new Date(inicio.getTime() + Math.round(total * f));
}

export function crearReloj(datos: {
  inicio: Date;
  plazo: Plazo;
  umbral?: UmbralDeAviso;
  cumplidoEn?: Date | null;
}): RelojDePlazo {
  const inicio = validarInstante(datos.inicio, "inicio");
  const umbral = datos.umbral ?? UMBRAL_POR_DEFECTO;
  const vencimiento = calcularVencimiento(inicio, datos.plazo);
  const reloj: RelojDePlazo = {
    inicio,
    plazo: datos.plazo,
    vencimiento,
    umbral,
    avisoDesde: calcularAviso(inicio, vencimiento, umbral),
    cumplidoEn: null,
  };
  return datos.cumplidoEn ? cumplirReloj(reloj, datos.cumplidoEn) : reloj;
}

/** Devuelve el reloj cumplido en ese instante; el original no cambia. */
export function cumplirReloj(reloj: RelojDePlazo, en: Date): RelojDePlazo {
  validarInstante(en, "cumplidoEn");
  if (en.getTime() < reloj.inicio.getTime())
    throw plazoInvalido("cumplidoEn", "No se puede cumplir un plazo antes de que empiece");
  return { ...reloj, cumplidoEn: en };
}

export function evaluarReloj(reloj: RelojDePlazo, ahora: Date): EvaluacionReloj {
  const t = validarInstante(ahora, "ahora").getTime();
  const inicio = reloj.inicio.getTime();
  const vence = reloj.vencimiento.getTime();
  if (reloj.cumplidoEn) {
    const c = reloj.cumplidoEn.getTime();
    return { estado: "cumplido", restanteMs: null, transcurridoMs: c - inicio, fraccion: 1, aTiempo: c <= vence };
  }
  const transcurridoMs = Math.max(0, t - inicio);
  const restanteMs = vence - t;
  if (restanteMs < 0) return { estado: "vencido", restanteMs, transcurridoMs, fraccion: 1, aTiempo: null };
  // El plazo siempre es positivo (las cantidades se validan), así que el total nunca es 0.
  const fraccion = Math.min(1, transcurridoMs / (vence - inicio));
  const estado = t >= reloj.avisoDesde.getTime() ? "por_vencer" : "en_curso";
  return { estado, restanteMs, transcurridoMs, fraccion, aTiempo: null };
}
