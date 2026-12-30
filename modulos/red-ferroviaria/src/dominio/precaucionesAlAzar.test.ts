// Dónde queda una precaución después de correr, desafectar y volver a incorporar tramos, en cualquier orden y registrados antes
// o después de guardarla (T2-01; REQ-RED-003 y REQ-RED-010; técnico 24.1.3). Cada caso se compara con un modelo simple, que no
// usa `src/dominio`: cada metro de vía tiene su nombre, y un tramo es la lista de sus metros en orden. Correrlo cambia desde
// qué número se cuentan, y volver a incorporarlo le da al tramo nuevo los metros que tenían esos números cuando salió.
//
// Los casos salen de una semilla fija: son siempre los mismos.
import { describe, expect, it } from "vitest";
import { porDecision } from "./alcancesDelRtv.ts";
import { type Numeraciones, numeracionesConocidas, numeracionesDe } from "./numeraciones.ts";
import { kmDeLaPrecaucion } from "./precauciones.ts";

const CASOS = 6000;

/** Números al azar repetibles (mulberry32). */
function crearAzar(semilla: number) {
  let estado = semilla;
  const siguiente = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entre = (a: number, b: number) => a + Math.floor(siguiente() * (b - a + 1));
  return { entre, si: () => siguiente() < 0.5, uno: <T>(de: readonly T[]) => de[entre(0, de.length - 1)] as T };
}
type Azar = ReturnType<typeof crearAzar>;

/** Los km, en metros. `dia` va de 1 a 30. */
type Version = { id: number; desde: number; hasta: number; dia: number; fin: number | null };
/** `metros[i]` es el nombre del metro i, contado desde el km donde empieza. */
type Tramo = { tramoId: number; metros: string[]; versiones: Version[] };
type Red = { tramos: Tramo[]; dudosos: Set<string>; proximo: number };

const ultima = (t: Tramo) => t.versiones.at(-1) as Version;
const rige = (v: Version, dia: number) => v.dia <= dia && (v.fin === null || dia < v.fin);
/** El número menor de los dos del metro i. */
const numero = (v: Version, i: number) => (v.desde < v.hasta ? v.desde + i : v.desde - i - 1);
const seEncima = (red: Red, menos: Tramo | null, a: number, b: number, dia: number) =>
  red.tramos.some(
    (t) =>
      t !== menos &&
      t.versiones.some(
        (v) =>
          (v.fin === null || dia < v.fin) &&
          Math.max(Math.min(v.desde, v.hasta), a) < Math.min(Math.max(v.desde, v.hasta), b),
      ),
  );
const extremos = (azar: Azar, a: number, largo: number) =>
  (azar.si() ? [a, a + largo] : [a + largo, a]) as [number, number];

/** Incorpora un tramo: cada metro es el último que tuvo ese número y ya salió, o uno nuevo. */
function incorporar(red: Red, [desde, hasta]: [number, number], dia: number) {
  const id = red.proximo++;
  const v: Version = { id, desde, hasta, dia, fin: null };
  const vivos = new Set(red.tramos.filter((t) => ultima(t).fin === null).flatMap((t) => t.metros));
  const metros = Array.from({ length: Math.abs(hasta - desde) }, (_, i) => {
    const n = numero(v, i);
    const salieron = [
      ...new Set(
        red.tramos
          .filter((t) => ultima(t).fin !== null && (ultima(t).fin as number) <= dia)
          .sort((a, b) => (ultima(b).fin as number) - (ultima(a).fin as number) || b.tramoId - a.tramoId)
          .flatMap((t) => t.metros.filter((_m, x) => numero(ultima(t), x) === n)),
      ),
    ];
    const nuevo = `${id}:${i}`;
    // Si esa vía ya volvió con otros números, o sus números los tuvieron dos, no se sabe cuál es: puede dar de más.
    if (salieron.length > 1 || (salieron[0] !== undefined && vivos.has(salieron[0]))) red.dudosos.add(nuevo);
    return salieron[0] === undefined || vivos.has(salieron[0]) ? nuevo : salieron[0];
  });
  red.tramos.push({ tramoId: id, metros, versiones: [v] });
}

/** Un hecho al azar; `false` si no se podía. */
function pasaAlgo(azar: Azar, red: Red): boolean {
  const vivo = azar.uno(red.tramos.filter((t) => ultima(t).fin === null).concat(red.tramos.slice(0, 1)));
  const v = ultima(vivo);
  const que = azar.uno(["correr", "correr", "desafectar", "volver", "volver", "nuevo"]);
  if (que === "nuevo") {
    const [a, largo, dia] = [azar.entre(0, 60), azar.entre(2, 8), azar.entre(1, 28)];
    if (seEncima(red, null, a, a + largo, dia)) return false;
    incorporar(red, extremos(azar, a, largo), dia);
    return true;
  }
  if (que === "volver") {
    const salidos = red.tramos.filter((t) => ultima(t).fin !== null);
    if (salidos.length === 0) return false;
    const u = ultima(azar.uno(salidos));
    const largo = Math.abs(u.hasta - u.desde);
    const a = Math.min(u.desde, u.hasta);
    const dia = azar.entre(u.fin as number, 29);
    if (seEncima(red, null, a, a + largo, dia)) return false;
    incorporar(red, extremos(azar, a, largo), dia);
    return true;
  }
  if (v.fin !== null || v.dia >= 28) return false;
  const dia = azar.entre(v.dia + 1, 29);
  if (que === "desafectar") {
    v.fin = dia;
    return true;
  }
  const largo = vivo.metros.length;
  const a = azar.uno([Math.min(v.desde, v.hasta), Math.min(v.desde, v.hasta) + azar.entre(-5, 5), azar.entre(0, 60)]);
  const [desde, hasta] = extremos(azar, a, largo);
  if (a < 0 || (desde === v.desde && hasta === v.hasta) || seEncima(red, vivo, a, a + largo, dia)) return false;
  v.fin = dia;
  vivo.versiones.push({ id: red.proximo++, desde, hasta, dia, fin: null });
  return true;
}

const fecha = (dia: number) => `2026-06-${String(dia).padStart(2, "0")}`;
const comoVersiones = (red: Red) =>
  red.tramos.flatMap((t) =>
    t.versiones.map((v) => ({
      ...{ id: String(v.id), tramoId: String(t.tramoId), kmDesde: v.desde / 1000, kmHasta: v.hasta / 1000 },
      ...{ vigenteDesde: fecha(v.dia), vigenteHasta: v.fin === null ? null : fecha(v.fin) },
    })),
  );
/** Los números de los metros de vía de `suyos`, ese día. */
const donde = (red: Red, suyos: ReadonlySet<string>, dia: number) =>
  red.tramos.flatMap((t) =>
    t.versiones
      .filter((v) => rige(v, dia))
      .flatMap((v) => t.metros.flatMap((m, i) => (suyos.has(m) ? [{ m, n: numero(v, i) }] : []))),
  );
const enOrden = (x: Iterable<number>) => [...new Set(x)].sort((a, b) => a - b);
const deMetros = ({ kmDesde, kmHasta }: { kmDesde: number; kmHasta: number }) => {
  const [a, b] = [Math.round(kmDesde * 1000), Math.round(kmHasta * 1000)].sort((x, y) => x - y) as [number, number];
  return Array.from({ length: b - a }, (_, i) => a + i);
};

type Caso = {
  red: Red;
  n: Numeraciones;
  conocida: Numeraciones;
  /** Lo que ya estaba registrado al guardar la precaución. */
  visto: number;
  a: number;
  b: number;
  dia: number;
  suyos: Set<string>;
};
/** Una red con hechos al azar y una precaución guardada en el medio, con los números que se conocían ahí. */
function armar(azar: Azar): Caso | null {
  const red: Red = { tramos: [], dudosos: new Set(), proximo: 1 };
  incorporar(red, extremos(azar, 10, 10), 1);
  incorporar(red, extremos(azar, azar.uno([20, 22]), 8), 1);
  for (let i = azar.entre(0, 5); i > 0; i--) pasaAlgo(azar, red);
  const dia = azar.entre(1, 29);
  const a = azar.entre(0, 60);
  const b = a + azar.entre(1, 6);
  const suyos = new Set(
    red.tramos.flatMap((t) =>
      t.versiones
        .filter((v) => rige(v, dia))
        .flatMap((v) => t.metros.filter((_m, i) => a <= numero(v, i) && numero(v, i) < b)),
    ),
  );
  if (suyos.size === 0) return null;
  const visto = red.proximo - 1;
  for (let i = azar.entre(1, 6); i > 0; i--) pasaAlgo(azar, red);
  const versiones = comoVersiones(red);
  return {
    red,
    n: numeracionesDe(versiones),
    conocida: numeracionesConocidas(versiones, String(visto)),
    visto,
    a,
    b,
    dia,
    suyos,
  };
}

describe("una precaución sigue a su vía, contra un modelo que sigue cada metro", () => {
  it("REQ-RED-010: nunca falta en la vía afectada y, si se sabe dónde está, no sale en ninguna otra", () => {
    const azar = crearAzar(2001);
    const cuenta = { casos: 0, exactos: 0, tarde: 0, salieron: 0 };
    for (let caso = 0; caso < CASOS; caso++) {
      const c = armar(azar);
      if (c === null) continue;
      cuenta.casos++;
      const { red, n, conocida, visto, a, b, dia, suyos } = c;
      const p = { kmDesde: a / 1000, kmHasta: b / 1000, rigeDesde: `${fecha(dia)}T15:00:00.000Z` };
      const que = () => `caso ${caso}: ${a}-${b} desde el ${dia}, ${JSON.stringify(comoVersiones(red))}`;
      for (let elDia = dia; elDia <= 30; elDia++) {
        const da = enOrden(kmDeLaPrecaucion(n, p, fecha(elDia), conocida).flatMap(deMetros));
        const esperados = donde(red, suyos, elDia);
        const numeros = enOrden(esperados.map((x) => x.n));
        expect(
          numeros.filter((x) => !da.includes(x)),
          `faltan el ${elDia} en el ${que()}`,
        ).toEqual([]);
        if (new Set(esperados.map((x) => x.m)).size < suyos.size) {
          cuenta.salieron++;
          continue;
        }
        // Los km que no eran de ningún tramo se quedan con sus números, o van con el tramo que se incorpore ahí: puede dar de más.
        if (red.dudosos.size > 0 || suyos.size < b - a) continue;
        cuenta.exactos++;
        expect(
          da.filter((x) => !numeros.includes(x)),
          `sobran el ${elDia} en el ${que()}`,
        ).toEqual([]);
      }
      if (red.tramos.some((t) => t.versiones.some((v) => v.id > visto && v.dia <= dia))) cuenta.tarde++;
    }
    // Que el azar haya dado de todo.
    expect(cuenta.casos).toBeGreaterThan(2000);
    expect(cuenta.exactos).toBeGreaterThan(10_000);
    expect(cuenta.salieron).toBeGreaterThan(1000);
    expect(cuenta.tarde).toBeGreaterThan(500);
  });

  it("REQ-RED-010: una de un solo km queda en los dos lados del mismo punto de la vía", () => {
    const azar = crearAzar(2002);
    let exactos = 0;
    let juntos = 0;
    for (let caso = 0; caso < CASOS; caso++) {
      const c = armar(azar);
      if (c === null) continue;
      const { red, n, conocida, a, dia } = c;
      const punto = { kmDesde: a / 1000, kmHasta: a / 1000, rigeDesde: `${fecha(dia)}T15:00:00.000Z` };
      /** Los números de cada punta de los metros que ese día tocan el punto. */
      const tocan = (conocidos: Numeraciones, elDia: number) =>
        red.tramos.flatMap((t) => {
          const sus = conocidos.find((x) => x[0]?.tramoId === String(t.tramoId));
          const v = sus?.find(
            (x) => x.vigenteDesde <= fecha(elDia) && (x.vigenteHasta === null || fecha(elDia) < x.vigenteHasta),
          );
          if (!v) return [];
          const [d, h] = [Math.round(v.kmDesde * 1000), Math.round(v.kmHasta * 1000)];
          return t.metros.flatMap((m, i) => {
            const [de, al] = d < h ? [d + i, d + i + 1] : [d - i, d - i - 1];
            return [
              { m, punta: 0, n: de },
              { m, punta: 1, n: al },
            ];
          });
        });
      const suyas = tocan(conocida, dia).filter((x) => x.n === a);
      if (suyas.length === 0) continue;
      const nombres = suyas.map((x) => x.m);
      for (let elDia = dia; elDia <= 30; elDia++) {
        const da = enOrden(kmDeLaPrecaucion(n, punto, fecha(elDia), conocida).map((x) => Math.round(x.kmDesde * 1000)));
        // Un tramo que volvió al revés cuenta sus metros desde la otra punta.
        const hoy = donde(red, new Set(nombres), elDia);
        const cerca = hoy.flatMap(({ n: x }) => [x, x + 1]);
        for (const { m } of suyas) {
          const suyo = hoy.filter((x) => x.m === m);
          if (suyo.length > 0) {
            expect(
              suyo.some((x) => da.includes(x.n) || da.includes(x.n + 1)),
              `falta el ${elDia} en el caso ${caso}`,
            ).toBe(true);
          }
        }
        if (red.dudosos.size > 0 || new Set(hoy.map((x) => x.m)).size < new Set(nombres).size) continue;
        exactos++;
        expect(
          da.filter((x) => !cerca.includes(x)),
          `sobra el ${elDia} en el caso ${caso}: ${a} desde el ${dia}, ${JSON.stringify(comoVersiones(red))}`,
        ).toEqual([]);
        const [uno, otro] = hoy.map((x) => x.n);
        if (hoy.length === 2 && uno !== undefined && otro !== undefined && Math.abs(uno - otro) === 1) {
          // Los dos metros siguen juntos: el punto es la punta que comparten, también si el tramo se dio vuelta.
          juntos++;
          expect(da, `la punta del ${elDia} en el caso ${caso}`).toEqual([Math.max(uno, otro)]);
        }
        expect(da.length).toBeLessThanOrEqual(suyas.length);
      }
    }
    expect(exactos).toBeGreaterThan(10_000);
    expect(juntos).toBeGreaterThan(5000);
  });

  it("REQ-RED-003: la decisión de un RTV en unos km sigue a los mismos metros de vía, y a ninguno más", () => {
    const azar = crearAzar(2003);
    let exactos = 0;
    for (let caso = 0; caso < CASOS; caso++) {
      const c = armar(azar);
      if (c === null || c.red.dudosos.size > 0 || c.suyos.size < c.b - c.a) continue;
      const { red, n, conocida, a, b, dia, suyos } = c;
      const sinFin = { via: "unica" as const, vigenteHasta: null };
      const alcance = { ...sinFin, kmDesde: a / 1000, kmHasta: b / 1000, vigenteDesde: fecha(dia) };
      for (const { metros, versiones } of red.tramos) {
        for (const v of versiones) {
          const entero = { kmDesde: v.desde / 1000, kmHasta: v.hasta / 1000, vigenteDesde: fecha(v.dia) };
          const pedazos = porDecision(
            n,
            { ...sinFin, ...entero },
            "del valor",
            [{ ...alcance, conocida, decision: "de la corrección" }],
            fecha(v.dia),
          );
          const de = (decision: string) => enOrden(pedazos.filter((p) => p.decision === decision).flatMap(deMetros));
          const numeros = (si: boolean) =>
            enOrden(metros.flatMap((m, i) => (suyos.has(m) === si ? [numero(v, i)] : [])));
          const cual = `caso ${caso}, versión ${v.id}: ${a}-${b} desde el ${dia}, ${JSON.stringify(comoVersiones(red))}`;
          expect(de("de la corrección"), cual).toEqual(numeros(true));
          expect(de("del valor"), cual).toEqual(numeros(false));
          exactos++;
        }
      }
    }
    expect(exactos).toBeGreaterThan(5000);
  });
});
