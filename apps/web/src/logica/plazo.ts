import { fechaHoraOficialCorta } from "./hora.ts";

// Lógica de presentación de un reloj de plazo (el componente RelojDePlazo solo la dibuja). Los plazos del
// pliego los calcula plataforma/plazos; acá solo se decide cómo se ven: estado, avance de la cinta y cifra.

export type EstadoPlazo = "corriendo" | "por-vencer" | "vencido" | "cumplido" | "cumplido-tarde";

export type Plazo = { inicio: Date; vence: Date; cumplido?: Date | null };

export type VistaDePlazo = {
  estado: EstadoPlazo;
  /** Fracción del plazo consumida, de 0 a 1: el largo de la cinta. */
  avance: number;
  /** Lo que se lee en la cifra: lo que resta, el atraso o cuándo se cumplió. */
  figura: string;
  /** Lo que se lee debajo de la cifra: el estado dicho en palabras, no solo en color. */
  leyenda: string;
};

/** En el último cuarto del plazo el reloj pasa a «por vencer» (trigo). */
const FRACCION_POR_VENCER = 0.25;

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/** Duración legible y estable: «45 min», «3 h 20 min», «2 d 4 h». Redondea hacia abajo. */
export function formatearDuracion(ms: number): string {
  const total = Math.max(0, Math.floor(ms / MINUTO)) * MINUTO;
  const dias = Math.floor(total / DIA);
  const horas = Math.floor((total % DIA) / HORA);
  const minutos = Math.floor((total % HORA) / MINUTO);
  if (dias > 0) return horas > 0 ? `${dias} d ${horas} h` : `${dias} d`;
  if (horas > 0) return minutos > 0 ? `${horas} h ${minutos} min` : `${horas} h`;
  return `${minutos} min`;
}

const acotar = (n: number) => Math.min(1, Math.max(0, n));

export function estadoDePlazo({ inicio, vence, cumplido }: Plazo, ahora: Date): VistaDePlazo {
  const total = vence.getTime() - inicio.getTime();
  if (total <= 0) throw new RangeError("El plazo vence antes de empezar");
  const avanceA = (instante: Date) => acotar((instante.getTime() - inicio.getTime()) / total);

  if (cumplido) {
    const atraso = cumplido.getTime() - vence.getTime();
    if (atraso > 0) {
      return { estado: "cumplido-tarde", avance: 1, figura: formatearDuracion(atraso), leyenda: "cumplido con atraso" };
    }
    return {
      estado: "cumplido",
      avance: avanceA(cumplido),
      figura: fechaHoraOficialCorta(cumplido),
      leyenda: "cumplido",
    };
  }

  const resta = vence.getTime() - ahora.getTime();
  if (resta <= 0) return { estado: "vencido", avance: 1, figura: formatearDuracion(-resta), leyenda: "vencido hace" };
  return {
    estado: resta <= total * FRACCION_POR_VENCER ? "por-vencer" : "corriendo",
    avance: avanceA(ahora),
    figura: formatearDuracion(resta),
    leyenda: "restan",
  };
}
