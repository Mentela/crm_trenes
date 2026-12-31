// El recorrido de un surco contra la velocidad vigente de la vía (REQ-TRA-005 y REQ-RED-010; T2-09). Reglas puras: reciben lo
// que leyó `velocidadesDeTramo` del puerto de la red (ADR 0009 §2).
//
// Técnico 25.3.7.9 y anexo III: la velocidad máxima de cada tramo es permanente y la decide el RTV. Reglamento operativo,
// art. 120: una precaución la baja por un tiempo. Se recorre todo el trayecto y cada km cuenta con la suya: el tiempo entre dos
// puntos alcanza si no es menor que la suma de lo que lleva cada pedazo a su velocidad máxima. Donde falta la velocidad es «sin
// dato»: nunca se completa con la de al lado ni con la de la otra vía. Lo que sí se sabe de esos km igual pone el tope.

import { type FechaCivil, fechaCivilAR, inicioDelDiaAR, sumarDias } from "@crm/plazos";
import { SIN_DATO, type VelocidadesDeTramo } from "@crm/red-ferroviaria/contratos";

export const MINUTOS_DEL_DIA = 24 * 60;

/** Un punto del recorrido. Los minutos se cuentan desde las 00:00 del día en que sale el tren. */
export type Punto = { ramal: string; km: number; llega: number; sale: number };

export type LecturaDeVia = Pick<VelocidadesDeTramo, "ramal" | "fecha" | "segmentos" | "precauciones">;
export type PedidoDeLectura = { ramal: string; fecha: FechaCivil; kmDesde: number; kmHasta: number };

/** Unos km del recorrido de los que no se sabe la velocidad: nadie la cargó, o no son de ningún tramo (un salto de progresivas). */
export type KmSinVelocidad = { ramal: string; kmDesde: number; kmHasta: number; porque: "sin-dato" | "sin-via" };

export type Medicion = {
  /**
   * El orden, desde 0, de los puntos que no son de ningún tramo de la concesión, según lo que se leyó. En la punta del recorrido
   * puede faltar el tramo que termina justo ahí, porque el tren no lo recorre: quien leyó lo confirma con el tramo del punto.
   */
  fueraDeLaRed: number[];
  /**
   * Los pares de puntos que el tren no puede unir en ese tiempo; `hasta` es el orden del segundo. `desdeLaProxima`: esta pasada
   * todavía puede, y lo impide una precaución que empieza cuando el tren ya llegó y lo encuentra la próxima vez que circula.
   */
  impedimentos: { hasta: number; mensaje: string; desdeLaProxima: boolean }[];
  kmSinVelocidad: KmSinVelocidad[];
};

type Intervalo = { hasta: number; ramal: string; de: Punto; a: Punto; fechas: FechaCivil[] };

export const enMetros = (km: number) => Math.round(km * 1000);
const diaDe = (primerDia: FechaCivil, minuto: number) => sumarDias(primerDia, Math.floor(minuto / MINUTOS_DEL_DIA));

/** Los días en que el tren está en un punto, si sale ese día: dos si se detiene y pasa la medianoche. */
export const diasEnElPunto = ({ llega, sale }: Punto, salida: FechaCivil): FechaCivil[] => [
  ...new Set([diaDe(salida, llega), diaDe(salida, sale)]),
];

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

/** Un surco rige sin fin: después de este día no se mira la red, y ninguno empieza después. */
export const ULTIMO_DIA: FechaCivil = "2999-12-31";
/**
 * Los días seguidos que se leen uno por uno desde el primero. Una precaución ya cargada con su fin, que empieza y termina
 * después, no se ve ni desde el primer día ni desde el último: la red solo contesta cómo está un día. Tampoco un tramo ni una
 * velocidad así, donde antes y después no hay nada cargado.
 */
export const DIAS_SEGUIDOS = 31;

/** Cuándo empieza y cuándo termina (sin contarlo) algo que la red ya tiene cargado. */
type Vigencia = { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null };

/** Los días, entre los dos, en los que la red cambia según lo que contestó: la velocidad, el tramo o una precaución. */
export function cambiosDeLaRed(
  { segmentos, precauciones }: Pick<LecturaDeVia, "segmentos" | "precauciones">,
  tramos: readonly Vigencia[],
  desde: FechaCivil,
): FechaCivil[] {
  const permanentes = segmentos.flatMap(({ velocidad }) => (velocidad === SIN_DATO ? [] : [velocidad]));
  const dias = [
    ...[...permanentes, ...tramos].flatMap((v) => [v.vigenteDesde, v.vigenteHasta]),
    // El día en que termina todavía cuenta, hasta la hora en que termina.
    ...precauciones.flatMap(({ rigeDesde, rigeHasta }) => [
      fechaCivilAR(new Date(rigeDesde)),
      rigeHasta === null ? null : sumarDias(fechaCivilAR(new Date(rigeHasta)), 1),
    ]),
  ];
  return [...new Set(dias)].filter((d): d is FechaCivil => d !== null && desde < d && d <= ULTIMO_DIA);
}

/**
 * Los días de salida que hay que medir, además del primero, para que el recorrido se compare con cada estado de la red: el
 * primero que circula después de cada cambio. Un tren que pasa la medianoche encuentra el cambio aunque haya salido antes.
 */
export function salidasDespuesDe(
  cambios: Iterable<FechaCivil>,
  puntos: readonly Punto[],
  primerDia: FechaCivil,
  primeroQueCirculaDesde: (dia: FechaCivil) => FechaCivil,
): FechaCivil[] {
  const noches = Math.floor((puntos.at(-1)?.llega ?? 0) / MINUTOS_DEL_DIA);
  const salidas = new Set<FechaCivil>();
  for (const cambio of cambios) {
    for (let atras = 0; atras <= noches; atras++) {
      const dia = sumarDias(cambio, -atras);
      if (dia > primerDia) salidas.add(primeroQueCirculaDesde(dia));
    }
  }
  return [...salidas].sort();
}

/**
 * Si de un día al otro cambian los km que son de algún tramo, o su velocidad. Un tramo que se da de baja no cambia la vigencia
 * de su velocidad: los km dejan de salir en la lectura, y nada de lo que sigue rigiendo lo dice.
 */
export function cambiaLaVia(ayer: Pick<LecturaDeVia, "segmentos">, hoy: Pick<LecturaDeVia, "segmentos">): boolean {
  const deUna = ({ segmentos }: Pick<LecturaDeVia, "segmentos">, via: string) =>
    unidos(
      segmentos
        .filter((s) => s.via === via)
        .map((s) => ({ ...tramoDe(s), kmPorHora: s.velocidad === SIN_DATO ? null : s.velocidad.valor.kmPorHora })),
      (a, b) => a.kmPorHora === b.kmPorHora,
    );
  const vias = new Set([...ayer.segmentos, ...hoy.segmentos].map((s) => s.via));
  return [...vias].some((via) => JSON.stringify(deUna(ayer, via)) !== JSON.stringify(deUna(hoy, via)));
}

type Kilometros = { kmDesde: number; kmHasta: number };
/** Los primeros km de esos segmentos que no son de ninguno de esos tramos; `null` si están todos. */
export function primerosSinTramo(segmentos: readonly Kilometros[], tramos: readonly Kilometros[]): Kilometros | null {
  const conocidos = tramos.map(tramoDe);
  for (const segmento of segmentos.map(tramoDe)) {
    let desde = segmento.desde;
    for (let t: Tramo | undefined = segmento; t; ) {
      t = conocidos.find((c) => c.desde <= desde && desde < c.hasta);
      if (t) desde = t.hasta;
    }
    if (desde >= segmento.hasta) continue;
    const hasta = Math.min(segmento.hasta, ...conocidos.map((c) => c.desde).filter((m) => m > desde));
    return { kmDesde: desde / 1000, kmHasta: hasta / 1000 };
  }
  return null;
}

/** Metros, de menor a mayor. */
type Tramo = { desde: number; hasta: number };
const tramoDe = ({ kmDesde, kmHasta }: { kmDesde: number; kmHasta: number }): Tramo => {
  const [a, b] = [enMetros(kmDesde), enMetros(kmHasta)];
  return a < b ? { desde: a, hasta: b } : { desde: b, hasta: a };
};
const cubre = (s: Tramo, t: Tramo) => s.desde <= t.desde && t.hasta <= s.hasta;
/** Si comparten algún metro, y no solo un borde. Uno de un solo punto toca el que lo contiene. */
const toca = (t: Tramo, trayecto: Tramo) =>
  t.desde === t.hasta ? cubre(trayecto, t) : Math.max(t.desde, trayecto.desde) < Math.min(t.hasta, trayecto.hasta);

/** El km es de ese tramo, también si está justo en uno de sus bordes: donde se tocan dos, es de los dos. */
export const esDelTramo = (tramo: Kilometros, km: number) =>
  cubre(tramoDe(tramo), tramoDe({ kmDesde: km, kmHasta: km }));

type Pedazo = Tramo & {
  /** La que vale: la menor que se conoce entre las permanentes y las de las precauciones. `null` si no se sabe ninguna. */
  kmPorHora: number | null;
  /** El boletín de la precaución que la baja. */
  boletin: string | null;
  /** Lo que no se sabe de esos km, algún día o en alguna vía. */
  faltan: KmSinVelocidad["porque"][];
};

/** De los tramos, los que cubren cada pedazo, que se piden de menor a mayor: cada tramo entra y sale una sola vez. */
function losQueCubren<T extends Tramo>(tramos: readonly T[]): (pedazo: Tramo) => readonly T[] {
  const enOrden = tramos.toSorted((a, b) => a.desde - b.desde);
  let siguiente = 0;
  let abiertos: T[] = [];
  return (pedazo) => {
    for (let t = enOrden[siguiente]; t && t.desde <= pedazo.desde; t = enOrden[++siguiente]) abiertos.push(t);
    abiertos = abiertos.filter((t) => pedazo.hasta <= t.hasta);
    return abiertos;
  };
}

/**
 * El trayecto cortado donde cambia la velocidad, sin saltear ningún km. Va una lectura por cada día en que el tren está entre los
 * dos puntos: no se sabe en qué km lo encuentra la medianoche, así que cada uno vale con la menor de las velocidades de esos días.
 * Las precauciones ya vienen de esos km. De los segmentos, que son los de todo el ramal, se miran solo los que toca: con 200
 * puntos, recorrerlos todos por cada pedazo frenaba a la API (T2-118).
 */
function pedazosDe(
  trayecto: Tramo,
  lecturas: readonly LecturaDeVia[],
  precauciones: LecturaDeVia["precauciones"],
): Pedazo[] {
  const dias = lecturas.map(({ segmentos }) =>
    segmentos.flatMap((s) => {
      const t = tramoDe(s);
      return toca(t, trayecto) ? [{ ...t, velocidad: s.velocidad }] : [];
    }),
  );
  const limites = precauciones.flatMap((p) =>
    p.tipo === "A" && p.velocidad !== null ? [{ ...tramoDe(p), kmPorHora: p.velocidad, boletin: p.boletin }] : [],
  );
  const cortes = [...dias.flat(), ...limites].flatMap((t) => [t.desde, t.hasta]);
  const enOrden = [...new Set([trayecto.desde, trayecto.hasta, ...cortes])]
    .filter((m) => trayecto.desde <= m && m <= trayecto.hasta)
    .sort((a, b) => a - b);
  const viasDe = dias.map(losQueCubren);
  const limitesDe = losQueCubren(limites);
  return enOrden.slice(1).map((hasta, i) => {
    const aca: Tramo = { desde: enOrden[i] as number, hasta };
    const faltan = new Set<KmSinVelocidad["porque"]>();
    let vale: Pick<Pedazo, "kmPorHora" | "boletin"> = { kmPorHora: null, boletin: null };
    const topeDe = (kmPorHora: number, boletin: string | null) => {
      if (vale.kmPorHora === null || kmPorHora < vale.kmPorHora) vale = { kmPorHora, boletin };
    };
    for (const queCubren of viasDe) {
      const deEsosKm = queCubren(aca);
      if (deEsosKm.length === 0) faltan.add("sin-via");
      // En doble vía el surco no dice por cuál va: vale la menor. Si falta la de una, son km sin dato, y la otra igual es el tope.
      for (const { velocidad } of deEsosKm) {
        if (velocidad === SIN_DATO) faltan.add("sin-dato");
        else topeDe(velocidad.valor.kmPorHora, null);
      }
    }
    // Reglamento operativo, art. 120: la precaución limita esos km aunque la red no diga nada más de ellos.
    for (const l of limitesDe(aca)) topeDe(l.kmPorHora, l.boletin);
    return { ...aca, ...vale, faltan: [...faltan] };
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

/** Cuándo está el tren entre dos puntos, y cuándo vuelve a salir del primero el próximo día que circula. */
type Pasada = { sale: Date; llega: Date; vuelveASalir: Date };

type Impedimento = Pick<Medicion["impedimentos"][number], "mensaje" | "desdeLaProxima">;

/** Por qué no se puede unir dos puntos en ese tiempo, con lo que rige los días en que el tren está ahí; vacío si se puede. */
function impedimentosDe(
  { ramal, de, a }: Intervalo,
  { sale, llega, vuelveASalir }: Pasada,
  lecturas: readonly LecturaDeVia[],
): { impedimentos: Impedimento[]; pedazos: Pedazo[] } {
  const trayecto = tramoDe({ kmDesde: de.km, kmHasta: a.km });
  const minutos = a.llega - de.sale;
  // Reglamento operativo, art. 120: una precaución vale mientras rige. No cuenta la que terminó antes de que salga el tren, ni
  // la que empieza cuando ya llegó y termina antes de que vuelva a salir: ninguna pasada la encuentra. La que empieza cuando ya
  // llegó y sigue, sí: rige en la próxima.
  const precauciones = lecturas
    .flatMap((l) => l.precauciones)
    .filter((p) => toca(tramoDe(p), trayecto))
    .filter(({ rigeDesde, rigeHasta }) => {
      if (rigeHasta === null) return true;
      const termina = new Date(rigeHasta);
      return termina > (new Date(rigeDesde) > llega ? vuelveASalir : sale);
    });
  const empiezaDespues = ({ rigeDesde }: { rigeDesde: string }) => new Date(rigeDesde) > llega;
  const cabeza = `Ramal ${ramal}, del km ${km(enMetros(de.km))} al ${km(enMetros(a.km))}`;
  // Reglamento operativo, art. 120: por una precaución B no se circula sin autorización de quien está en la vía.
  const cerrados = precauciones
    .filter((p) => p.tipo === "B")
    .map((p) => ({
      mensaje: `${cabeza}: ${delKm(tramoDe(p))} hay una precaución B del boletín ${p.boletin}: no se circula sin autorización`,
      desdeLaProxima: empiezaDespues(p),
    }));
  const pedazos = pedazosDe(trayecto, lecturas, precauciones);
  const segundosEn = (cuales: Pedazo[]) => cuales.reduce((suma, p) => suma + segundosDe(p), 0);
  const alcanza = (hacenFalta: number) => hacenFalta <= minutos * 60 + TOLERANCIA_SEGUNDOS;
  const segundos = segundosEn(pedazos);
  if (alcanza(segundos)) return { impedimentos: sinRepetir(cerrados), pedazos };
  const deEstaPasada = precauciones.filter((p) => !empiezaDespues(p));
  const desdeLaProxima =
    deEstaPasada.length < precauciones.length && alcanza(segundosEn(pedazosDe(trayecto, lecturas, deEstaPasada)));
  // Lo impide lo que va más lento que lo que el surco necesita en promedio: alguno hay siempre.
  const necesaria = ((trayecto.hasta - trayecto.desde) * 0.06) / minutos;
  const lentos = unidos(pedazos, (x, y) => x.kmPorHora === y.kmPorHora && x.boletin === y.boletin)
    .filter((p) => p.kmPorHora !== null && p.kmPorHora < necesaria)
    .map((p) => `${delKm(p)}, a ${p.kmPorHora} km/h${p.boletin ? ` por la precaución del boletín ${p.boletin}` : ""}`);
  const mensaje = `${cabeza} en ${minutos} min: hacen falta ${Math.ceil((segundos - TOLERANCIA_SEGUNDOS) / 60)} min. Lo impide ${lentos.join("; ")}`;
  return { impedimentos: sinRepetir([...cerrados, { mensaje, desdeLaProxima }]), pedazos };
}

/** Una precaución que rige los dos días de la pasada viene dos veces. De dos iguales queda la que ya impide esta pasada. */
function sinRepetir(impedimentos: readonly Impedimento[]): Impedimento[] {
  const unicos = new Map<string, boolean>();
  for (const { mensaje, desdeLaProxima } of impedimentos) {
    unicos.set(mensaje, desdeLaProxima && (unicos.get(mensaje) ?? true));
  }
  return [...unicos].map(([mensaje, desdeLaProxima]) => ({ mensaje, desdeLaProxima }));
}

/**
 * Mide todo el recorrido del tren que sale un día con lo que rige ese día, y los que siguen si pasa la medianoche. `lecturas`
 * tiene las de `lecturasDe`, que pueden ser de más km; `proximaSalida` es el próximo día que circula.
 */
export function medirRecorrido(
  puntos: readonly Punto[],
  dia: FechaCivil,
  lecturas: readonly LecturaDeVia[],
  proximaSalida: FechaCivil = sumarDias(dia, 1),
): Medicion {
  const fueraDeLaRed = new Set<number>();
  const impedimentos: Medicion["impedimentos"] = [];
  const faltantes: (Tramo & Pick<KmSinVelocidad, "ramal" | "porque">)[] = [];
  const lecturaDe = (ramal: string, fecha: FechaCivil) => {
    const lectura = lecturas.find((l) => l.ramal === ramal && l.fecha === fecha);
    if (!lectura) throw new Error(`Falta leer la red del ramal ${ramal} el ${fecha}`);
    return lectura;
  };
  for (const intervalo of intervalosDe(puntos, dia)) {
    const { hasta, ramal, de, a, fechas } = intervalo;
    const enMinuto = (salida: FechaCivil, minuto: number) =>
      new Date(inicioDelDiaAR(salida).getTime() + minuto * 60_000);
    const pasada: Pasada = {
      sale: enMinuto(dia, de.sale),
      llega: enMinuto(dia, a.llega),
      vuelveASalir: enMinuto(proximaSalida, de.sale),
    };
    // Cada punto tiene que ser de la red el día en que el tren está ahí: no alcanza con que lo sea el anterior o el siguiente.
    for (const [orden, km, minuto] of [
      [hasta - 1, de.km, de.sale],
      [hasta, a.km, a.llega],
    ] as const) {
      const { segmentos } = lecturaDe(ramal, diaDe(dia, minuto));
      if (!segmentos.some((s) => esDelTramo(s, km))) fueraDeLaRed.add(orden);
    }
    const { impedimentos: suyos, pedazos } = impedimentosDe(
      intervalo,
      pasada,
      fechas.map((fecha) => lecturaDe(ramal, fecha)),
    );
    for (const impedimento of suyos) impedimentos.push({ hasta, ...impedimento });
    for (const { faltan, desde, hasta } of pedazos) {
      for (const porque of faltan) faltantes.push({ ramal, desde, hasta, porque });
    }
  }
  return {
    fueraDeLaRed: [...fueraDeLaRed].sort((a, b) => a - b),
    impedimentos,
    kmSinVelocidad: enKm(faltantes),
  };
}

const enKm = (faltantes: readonly (Tramo & Pick<KmSinVelocidad, "ramal" | "porque">)[]): KmSinVelocidad[] =>
  ordenados(faltantes).map(({ ramal, desde, hasta, porque }) => ({
    ramal,
    kmDesde: desde / 1000,
    kmHasta: hasta / 1000,
    porque,
  }));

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

/** Todos los km de varias mediciones, sin repetir. */
export const juntarSinVelocidad = (mediciones: readonly Pick<Medicion, "kmSinVelocidad">[]): KmSinVelocidad[] =>
  enKm(
    mediciones.flatMap(({ kmSinVelocidad }) =>
      kmSinVelocidad.map((k) => ({ ramal: k.ramal, porque: k.porque, ...tramoDe(k) })),
    ),
  );

/**
 * Los km sin velocidad de ahora que no están entre los que ya se aceptaron por el mismo motivo. Aceptar que falta el dato no es
 * aceptar que ya no hay vía, ni al revés: es otro hecho, y quien aceptó no lo vio.
 */
export function sinAceptar(ahora: readonly KmSinVelocidad[], aceptados: readonly KmSinVelocidad[]): KmSinVelocidad[] {
  const ya = ordenados(aceptados.map((a) => ({ ramal: a.ramal, porque: a.porque, ...tramoDe(a) })));
  return ahora.filter((k) => !ya.some((a) => a.ramal === k.ramal && a.porque === k.porque && cubre(a, tramoDe(k))));
}
