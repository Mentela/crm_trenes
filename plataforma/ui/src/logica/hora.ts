// Hora oficial de la concesión: Argentina, UTC−3 sin horario de verano. Se formatea siempre en la zona de
// Buenos Aires, no en la del navegador: un auditor en otra zona tiene que ver la misma hora que el CCT.

export const ZONA_OFICIAL = "America/Argentina/Buenos_Aires";

const partesHora = new Intl.DateTimeFormat("es-AR", {
  timeZone: ZONA_OFICIAL,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const partesFecha = new Intl.DateTimeFormat("es-AR", {
  timeZone: ZONA_OFICIAL,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Algunos ICU ignoran «2-digit» en el día y el mes de es-AR: se completa a mano.
function parte(partes: Intl.DateTimeFormatPart[], tipo: Intl.DateTimeFormatPartTypes): string {
  return (partes.find((p) => p.type === tipo)?.value ?? "0").padStart(2, "0");
}

export type HoraOficial = { horas: string; minutos: string; segundos: string };

export function horaOficial(fecha: Date): HoraOficial {
  const partes = partesHora.formatToParts(fecha);
  return { horas: parte(partes, "hour"), minutos: parte(partes, "minute"), segundos: parte(partes, "second") };
}

/** «dd/mm hh:mm» en hora oficial: la forma corta de un instante en filas y relojes. */
export function fechaHoraOficialCorta(fecha: Date): string {
  const p = partesFecha.formatToParts(fecha);
  return `${parte(p, "day")}/${parte(p, "month")} ${parte(p, "hour")}:${parte(p, "minute")}`;
}
