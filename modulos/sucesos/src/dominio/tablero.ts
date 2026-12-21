// Tablero de seguimiento y estado de situación de una línea (T1-34, REQ-SUC-034). SO-PE-001 V.7: Seguridad Operacional
// sigue cada suceso hasta su cierre; SO-001 IV.4.8: el estado de situación se informa a la gerencia de línea y a la
// alta dirección. Reglas puras sobre los relojes tal como quedaron guardados en `relojes_del_suceso` (inicio,
// vencimiento, cumplimiento y descarte): el estado se evalúa a un instante, que es «ahora» en el tablero y la fecha de
// corte en el estado de situación. A un corte, lo que pasó después no cuenta (ni el cumplimiento ni el descarte), así
// que el mismo corte da los mismos datos.
import { UMBRAL_POR_DEFECTO, type UmbralDeAviso } from "@crm/plazos";
import { type Clase, gravedad as gravedadDe, nombreDeTipologia } from "./catalogos.ts";
import type { EstadoDelReloj, TipoDeReloj } from "./relojes.ts";

/** Nombre de cada reloj para el tablero y el informe; el mismo que le pone `relojesDelSuceso`. */
export const NOMBRES_DE_RELOJ: Record<TipoDeReloj, string> = {
  restitucion: "Iniciar la restitución",
  restablecimiento: "Restablecer la circulación",
  hecho_relevante: "Informar el hecho relevante",
  expediente: "Presentar el expediente",
  pedido_de_informe: "Descargo del agente",
  demanda: "Avisar la demanda al operador de pasajeros",
  aseguradora: "Denunciar el siniestro a la aseguradora",
  fuerza_mayor_notificacion: "Notificar la fuerza mayor",
  fuerza_mayor_informe: "Presentar el informe de fuerza mayor",
};

/**
 * Umbral de aviso con el que `relojesDelSuceso` crea cada reloj: la restitución avisa 6 h antes (técnico 8.3.1, la
 * hora 18); los demás, al consumir las tres cuartas partes del plazo (umbral por defecto de @crm/plazos).
 */
const UMBRALES: Partial<Record<TipoDeReloj, UmbralDeAviso>> = { restitucion: { horasAntes: 6 } };

/** Un reloj como lo guarda `relojes_del_suceso`. */
export type RelojGuardado = {
  clave: string;
  tipo: TipoDeReloj;
  inicio: Date;
  vence: Date;
  cumplidoEn: Date | null;
  descartadoEn: Date | null;
  /**
   * La hora declarada de un envío retroactivo con la evidencia de cada destino, a validar por otro usuario (0029,
   * T1-172; contrato 24.3.1); al corte, si ya lo estaba. Con ella el reloj no está cumplido ni vencido: «a validar».
   */
  aValidarEn?: Date | null;
};

export type RelojEvaluado = {
  estado: EstadoDelReloj;
  /** Desde cuándo está «por vencer». */
  avisoDesde: Date;
  /** Cuánto pasó del vencimiento: hasta el instante si está vencido, hasta el cumplimiento si se cumplió tarde. */
  retrasoMs: number | null;
};

const HORA_MS = 3_600_000;

/** El mismo cálculo que `crearReloj` de @crm/plazos, con el inicio y el vencimiento ya contados. */
function avisoDesde(r: RelojGuardado): Date {
  const umbral = UMBRALES[r.tipo] ?? UMBRAL_POR_DEFECTO;
  const inicio = r.inicio.getTime();
  const vence = r.vence.getTime();
  if ("horasAntes" in umbral) return new Date(Math.max(inicio, vence - umbral.horasAntes * HORA_MS));
  return new Date(inicio + Math.round((vence - inicio) * umbral.fraccionConsumida));
}

/**
 * Estado del reloj a un instante, igual que `evaluarRelojDelSuceso`: «cumplido tarde» si se cumplió después del
 * vencimiento. Un cumplimiento o un descarte posterior al instante no cuentan. Devuelve null si a ese instante el
 * reloj no corría: todavía no había empezado o ya estaba descartado.
 */
export function estadoDelRelojGuardado(r: RelojGuardado, en: Date): RelojEvaluado | null {
  const t = en.getTime();
  if (r.inicio.getTime() > t) return null;
  if (r.descartadoEn && r.descartadoEn.getTime() <= t) return null;
  const aviso = avisoDesde(r);
  const vence = r.vence.getTime();
  const cumplido = r.cumplidoEn && r.cumplidoEn.getTime() <= t ? r.cumplidoEn.getTime() : null;
  // Contrato 24.3.1: la hora declarada sin validar no da el reloj por cumplido en plazo ni por vencido; va aparte.
  if (cumplido !== null && r.aValidarEn) return { estado: "a_validar", avisoDesde: aviso, retrasoMs: null };
  if (cumplido !== null) {
    return cumplido <= vence
      ? { estado: "cumplido", avisoDesde: aviso, retrasoMs: null }
      : { estado: "cumplido_tarde", avisoDesde: aviso, retrasoMs: cumplido - vence };
  }
  if (t > vence) return { estado: "vencido", avisoDesde: aviso, retrasoMs: t - vence };
  return { estado: t >= aviso.getTime() ? "por_vencer" : "en_curso", avisoDesde: aviso, retrasoMs: null };
}

/** Un reloj que todavía hay que cumplir: los que ordenan el tablero. */
export const estaPendiente = (estado: EstadoDelReloj) =>
  estado === "en_curso" || estado === "por_vencer" || estado === "vencido";

/** Un suceso abierto a la fecha de corte, con sus relojes guardados. */
export type SucesoAlCorte = {
  numero: string;
  horaSuceso: Date;
  ramal: string;
  km: number;
  clase: Clase;
  categoria: string;
  subtipo: string | null;
  gravedad: string;
  relojes: readonly RelojGuardado[];
};

/** Datos del informe de estado de situación: JSON plano, con los instantes como texto ISO 8601. */
/**
 * Cuántos relojes en cada estado. `a_validar` (T1-172) va solo si hay alguno: así un corte sin relojes a validar da
 * los mismos datos (y la misma huella) que antes de existir ese estado.
 */
export type RelojesDelResumen = Record<Exclude<EstadoDelReloj, "a_validar">, number> & { a_validar?: number };

export type DatosDelEstadoDeSituacion = {
  empresa: string;
  linea: string;
  corte: string;
  resumen: { sucesos: number; relojes: RelojesDelResumen };
  sucesos: {
    numero: string;
    horaSuceso: string;
    ramal: string;
    km: number;
    clase: Clase;
    tipologia: string;
    gravedad: string;
    /** El vencimiento más próximo de un reloj pendiente; null si no le queda ninguno. */
    proximoVencimiento: string | null;
    relojes: {
      clave: string;
      tipo: TipoDeReloj;
      nombre: string;
      inicio: string;
      vence: string;
      /** Solo si se cumplió hasta el corte; null también si está a validar. */
      cumplidoEn: string | null;
      estado: EstadoDelReloj;
      /** La hora declarada del envío si está a validar (T1-172); ausente en los demás y en los informes anteriores. */
      aValidarEn?: string | null;
    }[];
  }[];
};

const SIN_RELOJES: Record<EstadoDelReloj, number> = {
  en_curso: 0,
  por_vencer: 0,
  vencido: 0,
  cumplido: 0,
  cumplido_tarde: 0,
  a_validar: 0,
};

function resumenSinCeroAValidar(r: Record<EstadoDelReloj, number>): RelojesDelResumen {
  const { a_validar, ...demas } = r;
  return a_validar > 0 ? { ...demas, a_validar } : demas;
}

/** Por código de carácter, sin la colación del entorno (Intl): el informe sale igual en cualquier máquina. */
const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Por vencimiento y, a igual vencimiento, por clave: un orden estable. Los instantes son ISO 8601 en UTC. */
const porVencimiento = (a: { vence: string; clave: string }, b: { vence: string; clave: string }) =>
  comparar(a.vence, b.vence) || comparar(a.clave, b.clave);

/**
 * Estado de situación de la línea a la fecha de corte (SO-001 IV.4.8): cada suceso abierto con sus relojes evaluados
 * al corte, ordenados por el vencimiento más próximo (los que ya no tienen relojes pendientes van al final). Es pura:
 * los mismos sucesos y el mismo corte dan los mismos datos, en cualquier orden que lleguen.
 */
export function estadoDeSituacion(entrada: {
  empresa: string;
  linea: string;
  corte: Date;
  sucesos: readonly SucesoAlCorte[];
}): DatosDelEstadoDeSituacion {
  const { corte } = entrada;
  const resumen = { ...SIN_RELOJES };
  const sucesos = entrada.sucesos.map((s) => {
    const relojes = s.relojes
      .flatMap((r) => {
        const evaluado = estadoDelRelojGuardado(r, corte);
        if (!evaluado) return [];
        const cumplido = evaluado.estado === "cumplido" || evaluado.estado === "cumplido_tarde";
        return [
          {
            clave: r.clave,
            tipo: r.tipo,
            nombre: NOMBRES_DE_RELOJ[r.tipo],
            inicio: r.inicio.toISOString(),
            vence: r.vence.toISOString(),
            cumplidoEn: cumplido && r.cumplidoEn ? r.cumplidoEn.toISOString() : null,
            estado: evaluado.estado,
            ...(evaluado.estado === "a_validar" && r.aValidarEn ? { aValidarEn: r.aValidarEn.toISOString() } : {}),
          },
        ];
      })
      .sort(porVencimiento);
    for (const r of relojes) resumen[r.estado] += 1;
    const pendientes = relojes.filter((r) => estaPendiente(r.estado)).map((r) => r.vence);
    return {
      numero: s.numero,
      horaSuceso: s.horaSuceso.toISOString(),
      ramal: s.ramal,
      km: s.km,
      clase: s.clase,
      tipologia: nombreDeTipologia(s.categoria, s.subtipo),
      gravedad: gravedadDe(s.gravedad)?.nombre ?? s.gravedad,
      proximoVencimiento: pendientes.length ? (pendientes.sort()[0] ?? null) : null,
      relojes,
    };
  });
  sucesos.sort((a, b) => {
    if (a.proximoVencimiento !== b.proximoVencimiento) {
      if (a.proximoVencimiento === null) return 1;
      if (b.proximoVencimiento === null) return -1;
      return comparar(a.proximoVencimiento, b.proximoVencimiento);
    }
    return comparar(a.numero, b.numero);
  });
  return {
    empresa: entrada.empresa,
    linea: entrada.linea,
    corte: corte.toISOString(),
    resumen: { sucesos: sucesos.length, relojes: resumenSinCeroAValidar(resumen) },
    sucesos,
  };
}
