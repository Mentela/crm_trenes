// Reloj de la comunicación del sistema de tráfico (REQ-TRA-002). Corre desde la firma del contrato y tiene dos hitos:
//  - el día 120 de la transición (PBCG 3.2.11: la transición dura hasta 120 días; la decisión del contrato 5.2.1
//    inc. 7 se toma dentro de ella), que vence al final de ese día;
//  - la TdP (contrato 5.2.2 inc. 2: se comunica a la AC el SGCTF que rige desde la TdP), que vence al final del día
//    anterior a la TdP.
// Avisa 30 y 7 días antes de cada hito si la línea no tiene una comunicación vigente. Con el reloj de `@crm/plazos`
// (REQ-PLA-005), en hora argentina: nunca sumando días a mano.
import {
  crearReloj,
  type EstadoReloj,
  evaluarReloj,
  fechaCivilAR,
  inicioDelDiaAR,
  type RelojDePlazo,
} from "@crm/plazos";

/** Días de la transición desde la firma del contrato (PBCG 3.2.11). */
export const DIAS_DE_LA_TRANSICION = 120;

export const HITOS = ["dia-120", "toma-de-posesion"] as const;

export type Hito = (typeof HITOS)[number];

/** Días de anticipación con los que avisa cada hito. */
export const UMBRALES_DE_AVISO = [30, 7] as const;

export type UmbralDeAviso = (typeof UMBRALES_DE_AVISO)[number];

export type Transicion = { firmaDelContrato: string; tomaDePosesion: string };

export type AvisoDebido = { hito: Hito; umbralDias: UmbralDeAviso; venceEl: string; restanteDias: number };

export type EstadoDeHito = { hito: Hito; venceEl: string; estado: EstadoReloj };

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

/** Días civiles de `desde` a `hasta` (negativo si `hasta` es anterior). */
export const diasEntre = (desde: string, hasta: string): number =>
  Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / DIA_MS);

/**
 * El reloj de un hito con el umbral de aviso de `umbralDias`: está «por vencer» desde el día en que faltan esos días
 * civiles o menos para el último día del plazo (ese día incluido). Los datos llegan validados: la TdP es posterior a
 * la firma.
 */
export function relojDeHito(
  transicion: Transicion,
  hito: Hito,
  umbralDias: number,
  cumplidoEn: Date | null = null,
): RelojDePlazo {
  const inicio = inicioDelDiaAR(transicion.firmaDelContrato);
  // El día del vencimiento cuenta entero: con 30 días civiles por delante (el último incluido) ya avisa.
  const umbral = { horasAntes: (umbralDias + 1) * 24 };
  // Un cumplimiento anterior al inicio (la firma se corrigió después de comunicar) cuenta como cumplido al empezar.
  const cumplido = cumplidoEn && new Date(Math.max(cumplidoEn.getTime(), inicio.getTime()));
  if (hito === "dia-120") {
    return crearReloj({
      inicio,
      plazo: { unidad: "dias_corridos", cantidad: DIAS_DE_LA_TRANSICION },
      umbral,
      cumplidoEn: cumplido,
    });
  }
  // Hasta el último instante del día anterior a la TdP: desde la TdP ya rige el sistema comunicado.
  const horas = (inicioDelDiaAR(transicion.tomaDePosesion).getTime() - 1 - inicio.getTime()) / HORA_MS;
  return crearReloj({ inicio, plazo: { unidad: "horas", cantidad: horas }, umbral, cumplidoEn: cumplido });
}

/** Los avisos que corresponden en este instante a una línea sin comunicación vigente; quien los emite no los repite. */
export function avisosDebidos(transicion: Transicion, ahora: Date): AvisoDebido[] {
  const hoy = fechaCivilAR(ahora);
  return HITOS.flatMap((hito) =>
    UMBRALES_DE_AVISO.flatMap((umbralDias) => {
      const reloj = relojDeHito(transicion, hito, umbralDias);
      if (evaluarReloj(reloj, ahora).estado !== "por_vencer") return [];
      const venceEl = fechaCivilAR(reloj.vencimiento);
      return [{ hito, umbralDias, venceEl, restanteDias: diasEntre(hoy, venceEl) }];
    }),
  );
}

/**
 * Cómo está cada hito en este instante, con el primer umbral de aviso: cumplido si la línea comunicó (`comunicadaEl`,
 * la fecha de la comunicación vigente), o en curso, por vencer o vencido.
 */
export function estadoDeLosHitos(transicion: Transicion, comunicadaEl: string | null, ahora: Date): EstadoDeHito[] {
  const cumplidoEn = comunicadaEl === null ? null : inicioDelDiaAR(comunicadaEl);
  const [primerUmbral] = UMBRALES_DE_AVISO;
  return HITOS.map((hito) => {
    const reloj = relojDeHito(transicion, hito, primerUmbral, cumplidoEn);
    return { hito, venceEl: fechaCivilAR(reloj.vencimiento), estado: evaluarReloj(reloj, ahora).estado };
  });
}
