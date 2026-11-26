// Cómputo de vencimientos. Los plazos en días se cuentan desde el día siguiente al inicio (fecha civil
// argentina) y vencen al final del último día; los plazos en horas son corridos, de instante a instante.
import type { Calendario } from "./calendarios.ts";
import { plazoInvalido } from "./errores.ts";
import { fechaCivilAR, finDelDiaAR, sumarDias, validarInstante } from "./fechas.ts";

export type Plazo =
  | { unidad: "horas"; cantidad: number }
  /** Con calendario, si el último día es inhábil el plazo pasa al hábil siguiente (contrato 1.2.1.15). */
  | { unidad: "dias_corridos"; cantidad: number; calendario?: Calendario }
  | { unidad: "dias_habiles"; cantidad: number; calendario: Calendario };

function validarDias(dias: number): number {
  if (!Number.isInteger(dias) || dias < 1)
    throw plazoInvalido("cantidad", "Los días tienen que ser un entero positivo");
  return dias;
}

const HORA_MS = 3_600_000;

/** Vence al final del n-ésimo día hábil posterior al día del inicio. */
export function sumarDiasHabiles(desde: Date, dias: number, calendario: Calendario): Date {
  validarDias(dias);
  let fecha = fechaCivilAR(validarInstante(desde, "inicio"));
  let contados = 0;
  while (contados < dias) {
    fecha = sumarDias(fecha, 1);
    if (calendario.esHabil(fecha)) contados++;
  }
  return finDelDiaAR(fecha);
}

/** Vence al final del n-ésimo día corrido; con calendario, si ese día es inhábil pasa al hábil siguiente. */
export function sumarDiasCorridos(desde: Date, dias: number, calendario?: Calendario): Date {
  validarDias(dias);
  let fecha = sumarDias(fechaCivilAR(validarInstante(desde, "inicio")), dias);
  while (calendario && !calendario.esHabil(fecha)) fecha = sumarDias(fecha, 1);
  return finDelDiaAR(fecha);
}

/** Horas corridas, sin mirar el calendario (por ejemplo, las 24 h del contrato 24.3.1). */
export function sumarHoras(desde: Date, horas: number): Date {
  validarInstante(desde, "inicio");
  if (!Number.isFinite(horas) || horas <= 0) throw plazoInvalido("cantidad", "Las horas tienen que ser positivas");
  return new Date(desde.getTime() + horas * HORA_MS);
}

export function calcularVencimiento(inicio: Date, plazo: Plazo): Date {
  switch (plazo.unidad) {
    case "horas":
      return sumarHoras(inicio, plazo.cantidad);
    case "dias_corridos":
      return sumarDiasCorridos(inicio, plazo.cantidad, plazo.calendario);
    case "dias_habiles":
      return sumarDiasHabiles(inicio, plazo.cantidad, plazo.calendario);
    default:
      // Un plazo que llega desde datos (JSON) puede traer una unidad que el tipo no admite.
      throw plazoInvalido("unidad", `Unidad de plazo desconocida: ${(plazo as { unidad: unknown }).unidad}`);
  }
}
