// Avisos de una línea que no puede operar con su sistema conectado (REQ-STC-002, T1-387): la que tiene vencida la
// licencia o el contrato (contrato 7.7.2) y la que llega a la TdP con el simulador, sin sistema o con uno cuyo instrumento
// no está vigente (contrato 5.2.1 inc. 7; anexo IV 5.5: 1.000 UP por día de atraso). El vencimiento que se acerca lo
// avisa `licencia.ts`. También dice si un aviso ya emitido sigue sin resolver, para listarlos.
import { type Calendario, calendarioAdministrativo, fechaCivilAR, sumarDias } from "@crm/plazos";
import {
  instrumentosDe,
  instrumentoVigente,
  problemaDeLinea,
  type SistemaParaArranque,
  sistemaQueRige,
} from "./arranque.ts";
import { diaSiguiente, diasEntre } from "./licencia.ts";
import type { Instrumento } from "./sistemaConectado.ts";

/**
 * Días antes de la TdP con los que avisa una línea sin sistema. Umbral propio: el pliego fija el plazo (la TdP), no la
 * anticipación del aviso. Tienen el mismo valor y se cuentan igual que los de tráfico (`modulos/trafico`, REQ-TRA-002):
 * días civiles argentinos hasta el último día antes de la TdP, porque el sistema tiene que estar cuando la TdP empieza.
 */
export const UMBRALES_ANTES_DE_LA_TDP = [30, 7] as const;

export type UmbralAntesDeLaTdp = (typeof UMBRALES_ANTES_DE_LA_TDP)[number];

/** `instrumento-no-vigente`: el sistema es real, pero ese día ningún instrumento suyo está vigente. */
export type MotivoSinSistema = "sin-sistema" | "simulador" | "instrumento-no-vigente";

/** Último día del plazo para tener el sistema conectado: el anterior a la TdP. */
export const venceAntesDeLaTdp = (tomaDePosesion: string): string => sumarDias(tomaDePosesion, -1);

export type InstrumentoSinCubrir<S extends SistemaParaArranque> = {
  /** La configuración de la que es el instrumento. */
  sistema: S;
  instrumento: Instrumento;
  vencido: boolean;
};

/**
 * El instrumento que hay que renovar el día `hoy`: el vigente, si al día siguiente de su vencimiento la línea queda sin
 * cubrir, o el último que venció, si ningún otro la cubre hoy. `null` si está cubierta, si no tiene sistema o tiene el
 * simulador (eso es estar sin sistema) o si ningún instrumento suyo llegó a vencer. Contrato 7.7.2: licencias vigentes.
 */
export function instrumentoSinCubrir<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  hoy: string,
): InstrumentoSinCubrir<S> | null {
  const rige = sistemaQueRige(sistemas, linea, hoy);
  if (!rige || rige.tipo === "simulador") return null;
  const vigente = instrumentoVigente(instrumentosDe(rige), hoy);
  if (vigente) {
    const cubierta = problemaDeLinea(sistemas, linea, diaSiguiente(vigente.venceEl)) === null;
    return cubierta ? null : { sistema: rige, instrumento: vigente, vencido: false };
  }
  // Primero lo vencido de la configuración que rige; si la nueva todavía no empezó a estar cubierta, lo de la anterior.
  const vencidoDe = (configuraciones: readonly S[]) =>
    configuraciones
      .flatMap((sistema) => instrumentosDe(sistema).map((instrumento) => ({ sistema, instrumento, vencido: true })))
      .filter(({ instrumento }) => instrumento.venceEl < hoy)
      .sort((a, b) => b.instrumento.venceEl.localeCompare(a.instrumento.venceEl))[0];
  return vencidoDe([rige]) ?? vencidoDe(sistemas.filter((s) => s.linea === linea && s.rigeDesde <= hoy)) ?? null;
}

/**
 * ¿El día `fecha` la línea no puede operar por un vencimiento que tiene su propio aviso? Es el instrumento que quedó
 * vencido ese día, si ya se avisa `hoy` o si vence mientras rige su configuración (lo avisa `licencia.ts` al acercarse).
 */
function loAvisaElVencimiento<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  fecha: string,
  hoy: string,
): boolean {
  const pendiente = instrumentoSinCubrir(sistemas, linea, fecha);
  if (!pendiente?.vencido) return false;
  const { sistema, instrumento } = pendiente;
  return (
    instrumentoSinCubrir(sistemas, linea, hoy)?.instrumento === instrumento ||
    sistemaQueRige(sistemas, linea, instrumento.venceEl) === sistema
  );
}

/**
 * Lo que impide operar la línea el día `fecha`, visto el día `hoy`, si no es un vencimiento que ya tiene su aviso: está
 * sin sistema, con el simulador o con un sistema real sin un instrumento vigente (el suyo no empezó, o la renovación
 * está en otra configuración). Decide con `problemaDeLinea`, la misma regla por la que la API responde 503: ninguna
 * línea que no puede operar queda sin aviso ni recibe dos por la misma causa (contrato 7.7.2; anexo IV 5.5).
 */
export function sinSistemaEl<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  fecha: string,
  hoy: string = fecha,
): { motivo: MotivoSinSistema; sistema: S | null } | null {
  const problema = problemaDeLinea(sistemas, linea, fecha);
  if (!problema) return null;
  const sistema = sistemaQueRige(sistemas, linea, fecha) ?? null;
  if (problema.motivo === "sin-sistema" || problema.motivo === "simulador") return { motivo: problema.motivo, sistema };
  return loAvisaElVencimiento(sistemas, linea, fecha, hoy) ? null : { motivo: "instrumento-no-vigente", sistema };
}

/** Antes de cualquier fecha de la concesión: la línea nunca pudo operar. */
const DESDE_SIEMPRE = "0001-01-01";

/**
 * Desde qué día está la línea, sin interrupción, en alguna situación de `sinSistemaEl` hasta el día `fecha`, visto el
 * día `hoy`; `null` si ese día no está en ninguna. Un aviso anterior a esa racha ya se había resuelto.
 */
export function sinSistemaDesde(
  sistemas: readonly SistemaParaArranque[],
  linea: string,
  fecha: string,
  hoy: string = fecha,
): string | null {
  if (!sinSistemaEl(sistemas, linea, fecha, hoy)) return null;
  // La situación solo cambia el día en que empieza una configuración o un instrumento, o el siguiente a un vencimiento.
  // Un vencimiento desde `fecha` no cuenta: el 9999-12-31 de un contrato sin plazo no tiene día siguiente.
  const cambios = sistemas
    .filter((s) => s.linea === linea)
    .flatMap((s) => [
      s.rigeDesde,
      ...instrumentosDe(s).flatMap((i) => [i.vigenteDesde, ...(i.venceEl < fecha ? [diaSiguiente(i.venceEl)] : [])]),
    ])
    .filter((dia) => dia <= fecha)
    .sort((a, b) => b.localeCompare(a));
  return cambios.find((dia) => !sinSistemaEl(sistemas, linea, sumarDias(dia, -1))) ?? DESDE_SIEMPRE;
}

type Aviso = {
  /** Último día del plazo: el del instrumento, o el anterior a la TdP. */
  venceEl: string;
  /** Días civiles que faltan para `venceEl`; negativo, los que pasaron. */
  restanteDias: number;
};

export type AvisoDeLicenciaVencida<S extends SistemaParaArranque> = Aviso & {
  motivo: "instrumento-vencido";
  sistema: S;
  instrumento: Instrumento;
  umbralDias: null;
};

export type AvisoSinSistema<S extends SistemaParaArranque> = Aviso & {
  motivo: MotivoSinSistema;
  /** El simulador o el sistema sin instrumento vigente; `null` si la línea no tiene ningún sistema. */
  sistema: S | null;
  /** 30 o 7 antes de la TdP; `null`, el aviso de cada día hábil desde la TdP. */
  umbralDias: UmbralAntesDeLaTdp | null;
};

/**
 * El aviso diario de una línea con la licencia o el contrato vencido, sin otro que la cubra: uno por día hábil
 * administrativo mientras siga así. La frecuencia también es propia: el pliego pide la licencia vigente (contrato
 * 7.7.2), no el aviso. Rige el ADR 0019: la API arranca igual y las rutas de operación de esa línea responden 503
 * `stc-no-habilitado`. Quien lo emite lo guarda para no repetirlo en el día.
 */
export function avisoDeLicenciaVencida<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  ahora: Date,
  calendario: Calendario = calendarioAdministrativo(),
): AvisoDeLicenciaVencida<S> | null {
  const hoy = fechaCivilAR(ahora);
  if (!calendario.esHabil(hoy)) return null;
  const pendiente = instrumentoSinCubrir(sistemas, linea, hoy);
  if (!pendiente?.vencido) return null;
  const { sistema, instrumento } = pendiente;
  return {
    motivo: "instrumento-vencido",
    sistema,
    instrumento,
    venceEl: instrumento.venceEl,
    umbralDias: null,
    restanteDias: diasEntre(hoy, instrumento.venceEl),
  };
}

/**
 * Los avisos de una línea de la concesión sin un sistema que pueda operar (`sinSistemaEl`). Antes de la TdP mira qué va a
 * regir ese día (un sistema ya cargado, con su instrumento vigente en la TdP, resuelve la línea; el simulador, no) y
 * avisa cada umbral al que llegó.
 * Desde la TdP, uno por día hábil administrativo mientras siga así.
 */
export function avisosSinSistema<S extends SistemaParaArranque>(
  sistemas: readonly S[],
  linea: string,
  tomaDePosesion: string,
  ahora: Date,
  calendario: Calendario = calendarioAdministrativo(),
): AvisoSinSistema<S>[] {
  const hoy = fechaCivilAR(ahora);
  const venceEl = venceAntesDeLaTdp(tomaDePosesion);
  const restanteDias = diasEntre(hoy, venceEl);
  const antes = hoy < tomaDePosesion;
  const estado = sinSistemaEl(sistemas, linea, antes ? tomaDePosesion : hoy, hoy);
  if (!estado) return [];
  if (!antes) return calendario.esHabil(hoy) ? [{ ...estado, venceEl, umbralDias: null, restanteDias }] : [];
  return UMBRALES_ANTES_DE_LA_TDP.filter((umbralDias) => restanteDias <= umbralDias).map((umbralDias) => ({
    ...estado,
    venceEl,
    umbralDias,
    restanteDias,
  }));
}
