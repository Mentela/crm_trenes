// Lo que un tramo tiene encima cuando se corre (T1-434; REQ-RED-003 y REQ-RED-006) o cuando sale de la concesión (T1-497).
// Reglas puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. Los responsables, las estaciones, los pasos a nivel
// y las obras de arte van por ramal y km, así que con los números corridos quedarían en otra vía o fuera de la red. Contrato
// 7.2.10.2 y 21.1: el responsable de un tramo decide qué ve un subcontratista; nada de eso cambia en silencio.
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros } from "./km.ts";
import { formatearKm } from "./listadoDeRamales.ts";
import { traducirKm } from "./progresivas.ts";
import type { FechaCivil } from "./vigencia.ts";

export type Progresivas = { kmDesde: number; kmHasta: number };

/** El punto cae en alguno de los tramos; los extremos cuentan, así que el km que comparten dos contiguos cae en los dos. */
export const estaEnAlguno = (tramos: readonly Progresivas[], km: number): boolean =>
  tramos.some((t) => {
    const [desde, hasta] = extremosEnMetros(t);
    return desde <= enMetros(km) && enMetros(km) <= hasta;
  });

/** Los km que comparten, de menor a mayor; un extremo solo no es vía en común. */
export function enComun(a: Progresivas, b: Progresivas): Progresivas | null {
  const [desdeA, hastaA] = extremosEnMetros(a);
  const [desdeB, hastaB] = extremosEnMetros(b);
  const [desde, hasta] = [Math.max(desdeA, desdeB), Math.min(hastaA, hastaB)];
  return desde < hasta ? { kmDesde: desde / 1000, kmHasta: hasta / 1000 } : null;
}

export const mismosKm = (a: Progresivas | null, b: Progresivas | null) =>
  a === null || b === null ? a === b : extremosEnMetros(a).join() === extremosEnMetros(b).join();

export const rango = (p: Progresivas) => `km ${formatearKm(p.kmDesde)} a ${formatearKm(p.kmHasta)}`;

/**
 * Qué vía del tramo deja de cubrir, o pasa a cubrir, una asignación que no se mueve, dicho en una frase; `null` si cubre la
 * misma. La vía que cubre hoy se lleva a las progresivas nuevas (`traducirKm`) y se compara con los km de la asignación:
 * invertir el sentido no le cambia nada a la que cubre el tramo entero, y sí a la que cubre una parte.
 */
export function cambioDeVia(vigente: Progresivas, nueva: Progresivas, asignacion: Progresivas): string | null {
  const hoy = enComun(vigente, asignacion);
  const esaMismaVia = hoy && {
    kmDesde: traducirKm(vigente, nueva, hoy.kmDesde),
    kmHasta: traducirKm(vigente, nueva, hoy.kmHasta),
  };
  const despues = enComun(nueva, asignacion);
  if (mismosKm(esaMismaVia, despues)) return null;
  if (!hoy || !esaMismaVia)
    return `pasaría a cubrir vía de este tramo que hoy no cubre (${rango(despues as Progresivas)})`;
  const [a, b] = extremosEnMetros(esaMismaVia);
  return `la vía de este tramo que cubre hoy (${rango(hoy)}) pasa a ser ${rango({ kmDesde: a / 1000, kmHasta: b / 1000 })}`;
}

export type ElementoEncima = {
  /** `estaciones/12`: qué es y su id. */
  campo: string;
  /** Qué le pasa, sin nombres: la denominación de un paso puede llevar el de una persona. */
  mensaje: string;
};

export const puntoFueraDeLaRed = (que: string, km: number, desde: FechaCivil) =>
  `${que} (km ${formatearKm(km)}) queda fuera de todo tramo desde el ${desde}`;

export const patioFueraDeLaRed = (limites: Progresivas, desde: FechaCivil) =>
  `los límites del patio (${rango(limites)}) quedan fuera de todo tramo desde el ${desde}`;

/**
 * Un límite del patio estaba en el tramo que se corre, queda fuera de todos y nada lo explica (reglamento operativo art. 14;
 * T1-420). Dos tramos seguidos se corren uno por vez, y entre uno y otro un patio sobre la unión queda un rato con un límite
 * afuera. No frena entonces:
 * - si su km está en otro tramo: el patio se corrige cuando se corra ese;
 * - si el límite sale por el lado de la unión con un tramo que todavía no se corrió: es como queda el patio ya corregido, y
 *   ese límite vuelve a tener tramo cuando se corra el otro.
 */
export function patioQueSeSale(
  { km, limites }: { km: number; limites: Progresivas },
  { vigente, nueva, otros }: { vigente: Progresivas; nueva: Progresivas; otros: readonly Progresivas[] },
): boolean {
  if (estaEnAlguno(otros, km)) return false;
  const uniones = [vigente.kmDesde, vigente.kmHasta]
    .filter((extremo) => estaEnAlguno(otros, extremo))
    .map((extremo) => traducirKm(vigente, nueva, extremo));
  const porUnaUnion = (limite: number) =>
    uniones.some((union) => enComun({ kmDesde: union, kmHasta: limite }, nueva) === null);
  return [limites.kmDesde, limites.kmHasta].some(
    (limite) => estaEnAlguno([vigente], limite) && !estaEnAlguno([nueva, ...otros], limite) && !porUnaUnion(limite),
  );
}

export const responsableQueCambiaDeVia = (a: Progresivas & { funcion: string }, cambio: string, desde: FechaCivil) =>
  `la asignación de ${a.funcion} (${rango(a)}): desde el ${desde}, ${cambio}`;

/** Correr el tramo dejaría cosas en los km viejos: 409 con cada una en `errores`. */
export const tramoConElementosEncima = (elementos: ElementoEncima[]) =>
  new ErrorDeDominio({
    codigo: "tramo-con-elementos-encima",
    titulo: "El tramo tiene elementos que quedarían en los km viejos",
    estado: 409,
    detalle:
      `Lo que quedaría mal ubicado al correr el tramo (${elementos.length} en total) va en \`errores\`. Antes hay que ` +
      "corregir, desde el mismo día, el km de cada estación, paso a nivel y obra de arte de la lista, y solo de esos, y " +
      "a un patio, en el mismo pedido, sus límites (`/red/correcciones/datos-de-estaciones`); y " +
      "dar de baja la asignación de cada responsable (`/red/cambios/bajas-de-responsables`), que después se vuelve a cargar en los km nuevos. Si se corren " +
      "varios tramos seguidos, va uno por vez, empezando por el que está del lado hacia el que se corren. Si algo no se " +
      "puede corregir desde ese día, hay que correr el tramo desde uno posterior. Las capas de la vía se corren con el tramo; " +
      "el segmento que está en la lista ocupa los km nuevos, cruza un hueco entre tramos o no se puede partir. Antes del Acta " +
      "de TdP, a uno de clase, velocidad, carga por eje o superestructura se le corrigen los km y, si se lo recorta, el resto " +
      "se carga aparte. Lo que se cargó por error, también un segmento de intervención o de régimen, que no se corrige, se da " +
      "de baja con su motivo (`bajas-de-*` de la carga inicial). " +
      "Con el Acta de TdP confirmada, no hay que recortar ninguno: el resto ya no se puede cargar y esa vía quedaría sin el " +
      "dato. Ese tramo todavía no se puede correr",
    errores: elementos,
  });

/**
 * Los km de `segmento` que estaban en un tramo que sale y no quedan en ninguno (T1-497): los de más cerca del origen del
 * ramal, si son varios pedazos; `null` si todos siguen cubiertos.
 */
export function kmQueQuedanSinTramo(
  segmento: Progresivas,
  salen: readonly Progresivas[],
  quedan: readonly Progresivas[],
): Progresivas | null {
  const cubiertos = salen.flatMap((t) => enComun(t, segmento) ?? []);
  const deLosQueQuedan = quedan.map(extremosEnMetros);
  const cortes = [...cubiertos.map(extremosEnMetros), ...deLosQueQuedan].flat();
  const enOrden = [...new Set(cortes)].sort((a, b) => a - b);
  const contiene = (tramos: readonly (readonly [number, number])[], a: number, b: number) =>
    tramos.some(([desde, hasta]) => desde <= a && b <= hasta);
  let pedazo: [number, number] | null = null;
  for (const [i, desde] of enOrden.entries()) {
    const hasta = enOrden[i + 1];
    if (hasta === undefined) break;
    const suelto = contiene(cubiertos.map(extremosEnMetros), desde, hasta) && !contiene(deLosQueQuedan, desde, hasta);
    if (suelto) pedazo = [pedazo?.[0] ?? desde, hasta];
    else if (pedazo) break;
  }
  return pedazo && { kmDesde: pedazo[0] / 1000, kmHasta: pedazo[1] / 1000 };
}

export const segmentoSinTramo = (que: string, s: Progresivas, sinTramo: Progresivas, desde: FechaCivil) =>
  `${que} (${rango(s)}) queda sin tramo del ${rango(sinTramo)} desde el ${desde}`;

const esAsignacion = ({ campo }: ElementoEncima) => campo.startsWith("responsables/");
/** Cómo sale una asignación cargada por error: no tiene una `bajas-de-*` (T1-420; T1-422). */
const LA_ASIGNACION =
  "La asignación de un responsable (`responsables/…`) no se corrige: si se cargó por error se anula " +
  "(`/red/carga-inicial/anulaciones-de-responsables`) y se carga de nuevo en los km que son. ";

/** Sacar el tramo, o cambiarlo por el de la fila que vale, dejaría cosas sin tramo: 409 con cada una en `errores`. */
export const tramoQueSaleConElementos = (elementos: ElementoEncima[]) =>
  new ErrorDeDominio({
    codigo: "tramo-con-elementos-encima",
    titulo: "El tramo tiene elementos que quedarían sin tramo",
    estado: 409,
    detalle:
      `Lo que quedaría sin tramo (${elementos.length} en total) va en \`errores\`. ` +
      (elementos.some(esAsignacion) ? LA_ASIGNACION : "") +
      (elementos.every(esAsignacion)
        ? ""
        : "Antes hay que corregirle el km a cada estación, paso a nivel, obra de arte o segmento de la lista o, si se cargó " +
          "por error, darlo de baja (`bajas-de-*` de la carga inicial). ") +
      "Si las estaciones y las obras de arte están más allá del fin de la concesión, mandá ese límite " +
      "en `limite` y quedan fuera de la concesión",
    errores: elementos,
  });
