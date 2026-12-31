// El recorrido de un surco contra un cálculo aparte (REQ-TRA-005; T2-09): se camina metro a metro con lo que se cargó en la
// red, sin usar nada de `recorrido.ts` ni de lo que contesta el puerto. Los recorridos salen al azar con semillas fijas.
import { sumarDias } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import { crearRedEnMemoria, precaucion } from "../redEnMemoria.test-utils.ts";
import { type LecturaDeVia, lecturasDe, medirRecorrido, type Punto } from "./recorrido.ts";

const DIA = "2027-04-05";
const DIAS = [0, 1, 2, 3];
const UN_DIA = 1440;

/** Todo en metros, y en minutos desde las 00:00 del día en que sale el tren. */
type Rango = { desde: number; hasta: number };
/** Por cada día, si el tramo es de la concesión. */
type TramoAlAzar = Rango & { rige: boolean[] };
/** Por cada día, las velocidades de cada vía: una sola si es vía única; `null` donde no está cargada. */
type ViaAlAzar = Rango & { velocidades: (number | null)[][] };
type PrecaucionAlAzar = Rango & { tipo: "A" | "B"; velocidad: number; empieza: number; termina: number | null };
type Caso = { tramos: TramoAlAzar[]; vias: ViaAlAzar[]; precauciones: PrecaucionAlAzar[]; puntos: Punto[] };

/** Un generador con semilla (mulberry32): los mismos casos en cada corrida. */
function azarDe(semilla: number) {
  let estado = semilla;
  const numero = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entero = (desde: number, hasta: number) => desde + Math.floor(numero() * (hasta - desde + 1));
  return {
    entero,
    cada: (veces: number) => numero() < 1 / veces,
    uno: <T>(de: readonly T[]) => de[entero(0, de.length - 1)] as T,
  };
}
type Azar = ReturnType<typeof azarDe>;

function partido(azar: Azar, largo: number, partes: number): Rango[] {
  const cortes = [...new Set([0, largo, ...Array.from({ length: partes - 1 }, () => azar.entero(1, largo - 1))])];
  cortes.sort((a, b) => a - b);
  return cortes.slice(1).map((hasta, i) => ({ desde: cortes[i] as number, hasta }));
}

const suma = (a: Rango, m: number) => a.desde <= m && m < a.hasta;
const hay = (n: number | null): n is number => n !== null;

/** Si alguna pasada la encuentra: esta, o la próxima, que sale un día después. */
const cuenta = (p: PrecaucionAlAzar, sale: number, llega: number) => {
  const termina = p.termina ?? Number.POSITIVE_INFINITY;
  if (p.empieza >= (Math.floor(llega / UN_DIA) + 1) * UN_DIA) return false;
  return p.empieza <= llega ? termina > sale : termina > sale + UN_DIA;
};

/** Lo que tiene que dar el par de puntos, metro a metro: cada uno con la menor velocidad que se conoce entre todos los días. */
function referencia({ tramos, vias, precauciones }: Omit<Caso, "puntos">, de: Punto, a: Punto) {
  const [desde, hasta] = [de.km, a.km].map((km) => Math.round(km * 1000)).sort((x, y) => x - y) as [number, number];
  const dias = DIAS.filter((d) => Math.floor(de.sale / UN_DIA) <= d && d <= Math.floor(a.llega / UN_DIA));
  const rigen = precauciones.filter((p) => cuenta(p, de.sale, a.llega));
  const sinDato = new Set<number>();
  const sinVia = new Set<number>();
  let segundos = 0;
  let cerrado = false;
  for (let m = desde; m < hasta; m++) {
    const conocidas: number[] = [];
    for (const dia of dias) {
      if (!tramos.some((t) => suma(t, m) && t.rige[dia])) {
        sinVia.add(m);
        continue;
      }
      const cargadas = vias.find((v) => suma(v, m))?.velocidades[dia] ?? [null];
      if (cargadas.includes(null)) sinDato.add(m);
      conocidas.push(...cargadas.filter(hay));
    }
    for (const p of rigen.filter((r) => suma(r, m))) {
      if (p.tipo === "B") cerrado = true;
      else conocidas.push(p.velocidad);
    }
    if (conocidas.length > 0) segundos += 3.6 / Math.min(...conocidas);
  }
  return { segundos, cerrado, sinDato, sinVia };
}

/**
 * A qué hora llega, en segundos, el tren que va siempre a la máxima que rige en ese metro y en ese instante. Donde no se sabe
 * ninguna no se le suma nada: ningún tren puede llegar antes.
 */
function loAntesPosible({ tramos, vias, precauciones }: Omit<Caso, "puntos">, de: Punto, a: Punto): number {
  const [desde, hasta] = [de.km, a.km].map((km) => Math.round(km * 1000)) as [number, number];
  let reloj = de.sale * 60;
  for (let i = 0; i < Math.abs(hasta - desde); i++) {
    const m = desde < hasta ? desde + i : desde - 1 - i;
    const dia = Math.min(Math.floor(reloj / 86_400), DIAS.length - 1);
    const esDeLaRed = tramos.some((t) => suma(t, m) && t.rige[dia]);
    const maximas = esDeLaRed ? (vias.find((v) => suma(v, m))?.velocidades[dia] ?? []).filter(hay) : [];
    for (const p of precauciones) {
      const rige = p.empieza * 60 <= reloj && (p.termina === null || reloj < p.termina * 60);
      if (rige && p.tipo === "A" && suma(p, m)) maximas.push(p.velocidad);
    }
    if (maximas.length > 0) reloj += 3.6 / Math.min(...maximas);
  }
  return reloj;
}

const VELOCIDADES = [5, 12, 20, 30, 45, 60, 90];

function casoAlAzar(azar: Azar): Caso {
  const largo = azar.entero(4_000, 12_000);
  const tramos = partido(azar, largo, azar.entero(1, 4)).map((r) => {
    const desde = azar.cada(3) ? azar.entero(0, 2) : 0;
    const hasta = azar.cada(3) ? azar.entero(1, 3) : 9;
    return { ...r, rige: DIAS.map((d) => desde <= d && d < hasta) };
  });
  const unaVelocidad = () => (azar.cada(6) ? null : azar.uno(VELOCIDADES));
  const vias = partido(azar, largo, azar.entero(1, 5)).map((r) => {
    const deUnDia = () => (azar.cada(2) ? [unaVelocidad()] : [unaVelocidad(), unaVelocidad()]);
    const siempre = deUnDia();
    const cambia = azar.cada(2);
    return { ...r, velocidades: DIAS.map(() => (cambia ? deUnDia() : siempre)) };
  });
  const precauciones = Array.from({ length: azar.entero(0, 3) }, (): PrecaucionAlAzar => {
    const [a, b] = [azar.entero(0, largo - 1), azar.entero(0, largo - 1)];
    const empieza = azar.entero(-600, 2 * UN_DIA);
    return {
      desde: Math.min(a, b),
      hasta: Math.max(a, b) + 1,
      tipo: azar.cada(12) ? "B" : "A",
      velocidad: azar.uno(VELOCIDADES),
      empieza,
      termina: azar.cada(3) ? null : empieza + azar.entero(5, 2_000),
    };
  });
  // Ningún punto cae justo donde se toca un tramo con otro.
  const bordes = new Set(tramos.flatMap((t) => [t.desde, t.hasta]));
  const lugar = (distinto?: number): number => {
    const m = azar.entero(1, largo - 1);
    return bordes.has(m) || m === distinto ? lugar(distinto) : m;
  };
  // Casi todos salen poco antes de la medianoche.
  const sale = azar.cada(4) ? azar.entero(0, UN_DIA - 1) : azar.entero(UN_DIA - 20, UN_DIA - 1);
  const puntos: Punto[] = [{ ramal: "c3", km: lugar() / 1000, llega: sale, sale }];
  for (let resto = azar.entero(1, 3); resto > 0; resto--) {
    const de = puntos.at(-1) as Punto;
    const km = lugar(Math.round(de.km * 1000)) / 1000;
    // Alrededor del límite: justo lo que hace falta, un minuto menos o algo más.
    let llega = de.sale + 1;
    for (let vuelta = 0; vuelta < 2; vuelta++) {
      const { segundos } = referencia({ tramos, vias, precauciones }, de, { ramal: "c3", km, llega, sale: llega });
      llega = de.sale + Math.max(1, Math.ceil(segundos / 60 - 1e-6));
    }
    llega = Math.max(de.sale + 1, llega + azar.uno([-1, -1, 0, 0, 7]));
    puntos.push({ ramal: "c3", km, llega, sale: llega + (resto > 1 && azar.cada(3) ? azar.entero(1, 30) : 0) });
  }
  return { tramos, vias, precauciones, puntos };
}

/** Lo mismo que mide el caso de uso, con la red cargada con ese caso. */
async function medirCaso({ tramos, vias, precauciones, puntos }: Caso) {
  const red = crearRedEnMemoria();
  const enKm = ({ desde, hasta }: Rango) => ({ ramal: "c3", kmDesde: desde / 1000, kmHasta: hasta / 1000 });
  const unDia = (d: number) => ({ desde: sumarDias(DIA, d), hasta: sumarDias(DIA, d + 1) });
  red.tramos = tramos.flatMap((t) => DIAS.filter((d) => t.rige[d]).map((d) => ({ ...enKm(t), ...unDia(d) })));
  red.velocidades = vias.flatMap((v) =>
    v.velocidades.flatMap((cargadas, d) =>
      cargadas.flatMap((kmPorHora, i) => {
        const via = cargadas.length === 1 ? "unica" : i === 0 ? "ascendente" : "descendente";
        return kmPorHora === null ? [] : [{ ...enKm(v), ...unDia(d), via, kmPorHora } as const];
      }),
    ),
  );
  const instante = (minuto: number) => new Date(Date.parse(`${DIA}T00:00:00-03:00`) + minuto * 60_000).toISOString();
  red.precauciones = precauciones.map((p, i) => ({
    ...precaucion({
      renglonId: `ren_${i}`,
      tipo: p.tipo,
      velocidad: p.tipo === "B" ? 0 : p.velocidad,
      rigeDesde: instante(p.empieza),
      rigeHasta: p.termina === null ? null : instante(p.termina),
    }),
    ...enKm(p),
  }));
  const lecturas: LecturaDeVia[] = [];
  for (const pedido of lecturasDe(puntos, DIA)) lecturas.push(await red.velocidadesDeTramo({} as never, pedido));
  return medirRecorrido(puntos, DIA, lecturas);
}

const metrosDe = (km: readonly { kmDesde: number; kmHasta: number }[]) =>
  km.map(({ kmDesde, kmHasta }) => [Math.round(kmDesde * 1000), Math.round(kmHasta * 1000)]);
/** Los metros sueltos, juntados en rangos. */
function enRangos(metros: ReadonlySet<number>): number[][] {
  const rangos: number[][] = [];
  for (const m of [...metros].sort((a, b) => a - b)) {
    const ultimo = rangos.at(-1);
    if (ultimo?.[1] === m) ultimo[1] = m + 1;
    else rangos.push([m, m + 1]);
  }
  return rangos;
}

describe("el recorrido contra un cálculo metro a metro", () => {
  it.each([11, 22, 33, 44])(
    "REQ-TRA-005: con recorridos al azar (semilla %i) se acepta un horario solo si alcanza en cada metro con la menor velocidad que se conoce, y ninguno más rápido que la vía",
    async (semilla) => {
      const azar = azarDe(semilla);
      const vistos = { aceptados: 0, rechazados: 0, deNoche: 0, sinDato: 0, sinVia: 0 };
      for (let n = 0; n < 100; n++) {
        const caso = casoAlAzar(azar);
        const { puntos, tramos } = caso;
        const medicion = await medirCaso(caso);
        const queCaso = `semilla ${semilla}, caso ${n}: ${JSON.stringify(caso)}`;
        const sinDato = new Set<number>();
        const sinVia = new Set<number>();
        const afuera = new Set<number>();
        for (const [i, a] of puntos.slice(1).entries()) {
          const de = puntos[i] as Punto;
          const debe = referencia(caso, de, a);
          for (const m of debe.sinDato) sinDato.add(m);
          for (const m of debe.sinVia) sinVia.add(m);
          for (const [orden, p, minuto] of [
            [i, de, de.sale],
            [i + 1, a, a.llega],
          ] as const) {
            const dia = Math.floor(minuto / UN_DIA);
            if (!tramos.some((t) => suma(t, Math.round(p.km * 1000)) && t.rige[dia])) afuera.add(orden);
          }
          const mensajes = medicion.impedimentos.filter((x) => x.hasta === i + 1).map((x) => x.mensaje);
          const noDa = debe.segundos > (a.llega - de.sale) * 60 + 1e-6;
          expect(mensajes.length > 0, queCaso).toBe(noDa || debe.cerrado);
          const pide = mensajes.flatMap((m) => /hacen falta (\d+) min/.exec(m)?.[1] ?? []);
          expect(pide, queCaso).toEqual(noDa ? [String(Math.ceil(debe.segundos / 60 - 1e-6))] : []);
          if (mensajes.length === 0) {
            expect(loAntesPosible(caso, de, a), queCaso).toBeLessThanOrEqual(a.llega * 60 + 1e-6);
            vistos.aceptados++;
          } else vistos.rechazados++;
          if (Math.floor(de.sale / UN_DIA) !== Math.floor(a.llega / UN_DIA)) vistos.deNoche++;
        }
        const conPorque = (porque: string) => metrosDe(medicion.kmSinVelocidad.filter((k) => k.porque === porque));
        expect(conPorque("sin-dato"), queCaso).toEqual(enRangos(sinDato));
        expect(conPorque("sin-via"), queCaso).toEqual(enRangos(sinVia));
        expect(medicion.fueraDeLaRed, queCaso).toEqual([...afuera].sort((a, b) => a - b));
        if (sinDato.size > 0) vistos.sinDato++;
        if (sinVia.size > 0) vistos.sinVia++;
      }
      // El azar tocó todo lo que se compara: si no, el test pasaría sin mirar nada.
      for (const [que, veces] of Object.entries(vistos)) expect(veces, que).toBeGreaterThan(20);
    },
  );
});
