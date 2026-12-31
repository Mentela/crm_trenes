// El recorrido de un surco contra la velocidad vigente de la vía (REQ-TRA-005 y REQ-RED-010; T2-09). Reglas puras: reciben lo
// que leyó `velocidadesDeTramo` del puerto de la red (ADR 0009 §2).
//
// Técnico 25.3.7.9 y anexo III: la velocidad máxima de cada tramo es permanente y la decide el RTV. Reglamento operativo,
// art. 120: una precaución la baja por un tiempo. Se recorre todo el trayecto y cada km cuenta con la suya: el tiempo entre dos
// puntos alcanza si no es menor que la suma de lo que lleva cada pedazo a su velocidad máxima. Donde falta la velocidad es «sin
// dato»: nunca se completa con la de al lado ni con la de la otra vía.

import { type FechaCivil, inicioDelDiaAR, sumarDias } from "@crm/plazos";
import { SIN_DATO, type VelocidadesDeTramo } from "@crm/red-ferroviaria/contratos";

export const MINUTOS_DEL_DIA = 24 * 60;

/** Un punto del recorrido. Los minutos se cuentan desde las 00:00 del día en que sale el tren. */
export type Punto = { ramal: string; km: number; llega: number; sale: number };

export type LecturaDeVia = Pick<VelocidadesDeTramo, "ramal" | "fecha" | "segmentos" | "precauciones">;
export type PedidoDeLectura = { ramal: string; fecha: FechaCivil; kmDesde: number; kmHasta: number };

/** Unos km del recorrido de los que no se sabe la velocidad: nadie la cargó, o no son de ningún tramo (un salto de progresivas). */
export type KmSinVelocidad = { ramal: string; kmDesde: number; kmHasta: number; porque: "sin-dato" | "sin-via" };

export type Medicion = {
  /** El orden, desde 0, de los puntos que no son de ningún tramo de la concesión. */
  fueraDeLaRed: number[];
  /** Los pares de puntos que el tren no puede unir en ese tiempo; `hasta` es el orden del segundo. */
  impedimentos: { hasta: number; mensaje: string }[];
  kmSinVelocidad: KmSinVelocidad[];
};

type Intervalo = { hasta: number; ramal: string; de: Punto; a: Punto; fechas: FechaCivil[] };

export const enMetros = (km: number) => Math.round(km * 1000);
const diaDe = (primerDia: FechaCivil, minuto: number) => sumarDias(primerDia, Math.floor(minuto / MINUTOS_DEL_DIA));

/** Los pares de puntos seguidos de un mismo ramal, con los días en que el tren los une: dos si pasa la medianoche. */
function intervalosDe(puntos: readonly Punto[], primerDia: FechaCivil): Intervalo[] {
  return puntos.slice(1).flatMap((a, i) => {
    const de = puntos[i] as Punto;
    if (de.ramal !== a.ramal) return [];
    const fechas: FechaCivil[] = [];
    for (let dia = diaDe(primerDia, de.sale); dia <= diaDe(primerDia, a.llega); dia = sumarDias(dia, 1))
      fechas.push(dia);
    return [{ hasta: i + 1, ramal: a.ramal, de, a, fechas }];
  });
}

/** Lo que hay que pedirle a la red: un pedido por ramal y día, con todos los km que el tren pasa ese día. */
export function lecturasDe(puntos: readonly Punto[], primerDia: FechaCivil): PedidoDeLectura[] {
  const pedidos = new Map<string, PedidoDeLectura>();
  for (const { ramal, de, a, fechas } of intervalosDe(puntos, primerDia)) {
    for (const fecha of fechas) {
      const clave = `${ramal}/${fecha}`;
      const { kmDesde, kmHasta } = pedidos.get(clave) ?? { kmDesde: de.km, kmHasta: de.km };
      pedidos.set(clave, {
        ramal,
        fecha,
        kmDesde: Math.min(kmDesde, de.km, a.km),
        kmHasta: Math.max(kmHasta, de.km, a.km),
      });
    }
  }
  return [...pedidos.values()];
}

/** Metros, de menor a mayor. */
type Tramo = { desde: number; hasta: number };
const tramoDe = ({ kmDesde, kmHasta }: { kmDesde: number; kmHasta: number }): Tramo => {
  const [a, b] = [enMetros(kmDesde), enMetros(kmHasta)];
  return a < b ? { desde: a, hasta: b } : { desde: b, hasta: a };
};
const cubre = (s: Tramo, t: Tramo) => s.desde <= t.desde && t.hasta <= s.hasta;

type Pedazo = Tramo & {
  /** La que vale: la menor entre la permanente y la de las precauciones. `null` si no se sabe. */
  kmPorHora: number | null;
  /** El boletín de la precaución que la baja. */
  boletin: string | null;
  falta: KmSinVelocidad["porque"] | null;
};

/** El trayecto cortado donde cambia la velocidad, sin saltear ningún km. */
function pedazosDe(trayecto: Tramo, { segmentos }: LecturaDeVia, precauciones: LecturaDeVia["precauciones"]): Pedazo[] {
  const vias = segmentos.map((s) => ({ ...tramoDe(s), velocidad: s.velocidad }));
  const limites = precauciones.flatMap((p) =>
    p.tipo === "A" && p.velocidad !== null ? [{ ...tramoDe(p), kmPorHora: p.velocidad, boletin: p.boletin }] : [],
  );
  const cortes = [...vias, ...limites].flatMap((t) => [t.desde, t.hasta]);
  const enOrden = [...new Set([trayecto.desde, trayecto.hasta, ...cortes])]
    .filter((m) => trayecto.desde <= m && m <= trayecto.hasta)
    .sort((a, b) => a - b);
  return enOrden.slice(1).map((hasta, i) => {
    const aca: Tramo = { desde: enOrden[i] as number, hasta };
    const deLaVia = vias.filter((v) => cubre(v, aca)).map((v) => v.velocidad);
    if (deLaVia.length === 0) return { ...aca, kmPorHora: null, boletin: null, falta: "sin-via" };
    // En doble vía el surco no dice por cuál va: vale la menor, y si falta la de una no se sabe.
    const permanentes = deLaVia.flatMap((v) => (v === SIN_DATO ? [] : [v.valor.kmPorHora]));
    const falta = permanentes.length < deLaVia.length ? "sin-dato" : null;
    let vale: Pick<Pedazo, "kmPorHora" | "boletin"> = {
      kmPorHora: falta ? null : Math.min(...permanentes),
      boletin: null,
    };
    for (const { kmPorHora, boletin } of limites.filter((l) => cubre(l, aca))) {
      if (vale.kmPorHora === null || kmPorHora < vale.kmPorHora) vale = { kmPorHora, boletin };
    }
    return { ...aca, ...vale, falta };
  });
}

const segundosDe = (p: Pedazo) => (p.kmPorHora === null ? 0 : ((p.hasta - p.desde) * 3.6) / p.kmPorHora);
/** Lo que se pierde al sumar números con decimales, muy por debajo del segundo. */
const TOLERANCIA_SEGUNDOS = 1e-3;

/** Une los pedazos seguidos que son iguales. */
function unidos<T extends Tramo>(pedazos: readonly T[], iguales: (a: T, b: T) => boolean): T[] {
  const salida: T[] = [];
  for (const p of pedazos) {
    const anterior = salida.at(-1);
    if (anterior && p.desde <= anterior.hasta && iguales(anterior, p)) {
      anterior.hasta = Math.max(anterior.hasta, p.hasta);
    } else salida.push({ ...p });
  }
  return salida;
}

const km = (metros: number) => String(metros / 1000).replace(".", ",");
const delKm = ({ desde, hasta }: Tramo) =>
  desde === hasta ? `en el km ${km(desde)}` : `del km ${km(desde)} al ${km(hasta)}`;

/** Por qué no se puede unir dos puntos en ese tiempo, en las condiciones de un día; vacío si se puede. */
function impedimentosDe(
  { ramal, de, a }: Intervalo,
  sale: Date,
  lectura: LecturaDeVia,
): { mensajes: string[]; pedazos: Pedazo[] } {
  const trayecto = tramoDe({ kmDesde: de.km, kmHasta: a.km });
  const minutos = a.llega - de.sale;
  // Una que terminó antes de que salga el tren no cuenta. Una que empieza más tarde ese día, sí: al día siguiente rige.
  const precauciones = lectura.precauciones.filter((p) => p.rigeHasta === null || new Date(p.rigeHasta) > sale);
  const cabeza = `Ramal ${ramal}, del km ${km(enMetros(de.km))} al ${km(enMetros(a.km))}`;
  // Reglamento operativo, art. 120: por una precaución B no se circula sin autorización de quien está en la vía.
  const cerrados = precauciones.flatMap((p) => {
    const t = tramoDe(p);
    const toca =
      t.desde === t.hasta
        ? trayecto.desde <= t.desde && t.desde <= trayecto.hasta
        : Math.max(t.desde, trayecto.desde) < Math.min(t.hasta, trayecto.hasta);
    return p.tipo === "B" && toca
      ? [`${cabeza}: ${delKm(t)} hay una precaución B del boletín ${p.boletin}: no se circula sin autorización`]
      : [];
  });
  const pedazos = pedazosDe(trayecto, lectura, precauciones);
  const segundos = pedazos.reduce((suma, p) => suma + segundosDe(p), 0);
  if (segundos <= minutos * 60 + TOLERANCIA_SEGUNDOS) return { mensajes: cerrados, pedazos };
  // Lo impide lo que va más lento que lo que el surco necesita en promedio: alguno hay siempre.
  const necesaria = ((trayecto.hasta - trayecto.desde) * 0.06) / minutos;
  const lentos = unidos(pedazos, (x, y) => x.kmPorHora === y.kmPorHora && x.boletin === y.boletin)
    .filter((p) => p.kmPorHora !== null && p.kmPorHora < necesaria)
    .map((p) => `${delKm(p)}, a ${p.kmPorHora} km/h${p.boletin ? ` por la precaución del boletín ${p.boletin}` : ""}`);
  const mensaje = `${cabeza} en ${minutos} min: hacen falta ${Math.ceil((segundos - TOLERANCIA_SEGUNDOS) / 60)} min. Lo impide ${lentos.join("; ")}`;
  return { mensajes: [...cerrados, mensaje], pedazos };
}

/**
 * Mide todo el recorrido con lo que rige el primer día que circula el tren, y el siguiente si pasa la medianoche. `lecturas`
 * son las de `lecturasDe`.
 */
export function medirRecorrido(
  puntos: readonly Punto[],
  primerDia: FechaCivil,
  lecturas: readonly LecturaDeVia[],
): Medicion {
  const enLaRed = new Set<number>();
  const impedimentos: Medicion["impedimentos"] = [];
  const faltantes: (Tramo & Pick<KmSinVelocidad, "ramal" | "porque">)[] = [];
  const intervalos = intervalosDe(puntos, primerDia);
  for (const intervalo of intervalos) {
    const sale = new Date(inicioDelDiaAR(primerDia).getTime() + intervalo.de.sale * 60_000);
    const mensajes = new Set<string>();
    for (const fecha of intervalo.fechas) {
      const lectura = lecturas.find((l) => l.ramal === intervalo.ramal && l.fecha === fecha);
      if (!lectura) throw new Error(`Falta leer la red del ramal ${intervalo.ramal} el ${fecha}`);
      for (const [orden, punto] of [
        [intervalo.hasta - 1, intervalo.de],
        [intervalo.hasta, intervalo.a],
      ] as const) {
        const aca = tramoDe({ kmDesde: punto.km, kmHasta: punto.km });
        if (lectura.segmentos.some((s) => cubre(tramoDe(s), aca))) enLaRed.add(orden);
      }
      const medido = impedimentosDe(intervalo, sale, lectura);
      for (const mensaje of medido.mensajes) mensajes.add(mensaje);
      for (const { falta, desde, hasta } of medido.pedazos) {
        if (falta) faltantes.push({ ramal: intervalo.ramal, desde, hasta, porque: falta });
      }
    }
    for (const mensaje of mensajes) impedimentos.push({ hasta: intervalo.hasta, mensaje });
  }
  return {
    fueraDeLaRed: puntos.flatMap((_, orden) => (enLaRed.has(orden) ? [] : [orden])),
    impedimentos,
    kmSinVelocidad: ordenados(faltantes).map(({ desde, hasta, ...f }) => ({
      ramal: f.ramal,
      kmDesde: desde / 1000,
      kmHasta: hasta / 1000,
      porque: f.porque,
    })),
  };
}

const ordenados = <T extends Tramo & { ramal: string; porque?: string }>(faltantes: readonly T[]): T[] =>
  unidos(
    faltantes.toSorted(
      (a, b) =>
        a.ramal.localeCompare(b.ramal) ||
        (a.porque ?? "").localeCompare(b.porque ?? "") ||
        a.desde - b.desde ||
        a.hasta - b.hasta,
    ),
    (a, b) => a.ramal === b.ramal && a.porque === b.porque,
  );

/** Los km sin velocidad de ahora que no están entre los que ya se aceptaron. */
export function sinAceptar(ahora: readonly KmSinVelocidad[], aceptados: readonly KmSinVelocidad[]): KmSinVelocidad[] {
  const ya = ordenados(aceptados.map((a) => ({ ramal: a.ramal, ...tramoDe(a) })));
  return ahora.filter((k) => !ya.some((a) => a.ramal === k.ramal && cubre(a, tramoDe(k))));
}
