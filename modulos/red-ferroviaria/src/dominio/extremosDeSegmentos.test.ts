// Qué extremo de un segmento es cada uno al corregirlo con versiones en numeraciones distintas: `correccionTrasCorrer.ts`
// (T1-517; técnico 24.1.3). Por la ruta:
// `src/http/extremosDespuesDeCorrer.test.ts`.
import { describe, expect, it } from "vitest";
import type { VersionDeSegmento } from "./correccionDeCapas.ts";
import { decidirCorreccionEnCadaNumeracion } from "./correccionTrasCorrer.ts";
import { type Numeraciones, numeracionesDe } from "./numeraciones.ts";

const [ENERO, MARZO, MAYO, HOY] = ["2026-01-01", "2026-03-01", "2026-05-01", "2026-06-15"] as const;
const tramo = (tramoId: string, kmDesde: number, kmHasta: number, desde: string, hasta: string | null = null) => ({
  ...{ tramoId, kmDesde, kmHasta },
  ...{ vigenteDesde: desde, vigenteHasta: hasta },
});
type Km = readonly [kmDesde: number, kmHasta: number];

/** El primero se invierte en mayo en el lugar; entre los dos hay un hueco que no es vía. */
const CON_HUECO = numeracionesDe([
  tramo("1", 10, 20, ENERO, MAYO),
  tramo("1", 20, 10, MAYO),
  tramo("2", 22, 32, ENERO),
]);
const MUDADO = numeracionesDe([tramo("1", 0, 100, ENERO, MAYO), tramo("1", 100, 200, MAYO)]);

/** Una versión desde cada uno de esos días, en su numeración. */
const versionesDe = (...km: readonly (readonly [desde: string, km: Km])[]): VersionDeSegmento[] =>
  km.map(([vigenteDesde, [kmDesde, kmHasta]], i) => ({
    ...{ versionId: vigenteDesde, via: "unica", kmDesde, kmHasta, valor: { kmPorHora: 30 } },
    ...{ vigenteDesde, vigenteHasta: km[i + 1]?.[0] ?? null },
  }));

/** Los km de cada día después de corregir la última versión, y los datos corregidos. */
function corregir(n: Numeraciones, versiones: VersionDeSegmento[], [kmDesde, kmHasta]: Km) {
  const leida = versiones.at(-1) as VersionDeSegmento;
  const plan = decidirCorreccionEnCadaNumeracion(
    n,
    versiones,
    { versionId: leida.versionId, caso: "mal-cargado", kmDesde, kmHasta },
    { capa: "velocidad", linea: "urquiza" },
    [],
    HOY,
  );
  const quedan = [...versiones.filter((v) => !plan.reemplazadas.includes(v.versionId)), ...plan.nuevas];
  const km = Object.fromEntries(quedan.map((v) => [v.vigenteDesde, [v.kmDesde, v.kmHasta]]));
  return { ...plan, km };
}
const rechazo = (n: Numeraciones, versiones: VersionDeSegmento[], pedido: Km) => {
  try {
    corregir(n, versiones, pedido);
  } catch (error) {
    return error;
  }
  throw new Error("Se guardó");
};

describe("corregir los km de un segmento después de correr un tramo", () => {
  it("REQ-RED-009: un extremo es el mismo si es el mismo punto de la vía, aunque su número sea otro", () => {
    // El 20 de hoy es el km 10 de antes: ahí empezaba también la de enero.
    const versiones = versionesDe([ENERO, [10, 32]], [MARZO, [10, 20]]);
    const { km, kmPorNumeracion } = corregir(CON_HUECO, versiones, [10, 18]);
    expect(km).toEqual({ [ENERO]: [12, 32], [MARZO]: [12, 20], [MAYO]: [18, 10] });
    expect(kmPorNumeracion).toEqual([
      { campo: "kmHasta", anterior: 10, valor: 12, vigenteDesde: ENERO, vigenteHasta: MAYO },
      { campo: "kmHasta", anterior: 20, valor: 18, vigenteDesde: MAYO, vigenteHasta: null },
    ]);
  });

  it("REQ-RED-009: donde termina uno y empieza el otro no es el mismo extremo", () => {
    // En mayo, el [15, 20] de marzo pasó a ser el [15, 10].
    const versiones = versionesDe([ENERO, [10, 15]], [MARZO, [15, 20]], [MAYO, [15, 10]]);
    expect(corregir(CON_HUECO, versiones, [14, 10]).km).toEqual({
      ...{ [ENERO]: [10, 15], [MARZO]: [16, 20], [MAYO]: [14, 10] },
    });
  });

  it("REQ-RED-010: a la de antes le saca la misma vía, para el lado que esté cargada", () => {
    // Hoy del 12 al 20 en vez del 10 al 20: salen los km 18 a 20 de antes.
    const derecha = versionesDe([ENERO, [10, 20]], [MAYO, [20, 10]]);
    expect(corregir(CON_HUECO, derecha, [20, 12]).km).toEqual({ [ENERO]: [10, 18], [MAYO]: [20, 12] });
    const alReves = versionesDe([ENERO, [20, 15]], [MAYO, [10, 20]]);
    expect(corregir(CON_HUECO, alReves, [12, 20]).km).toEqual({ [ENERO]: [18, 15], [MAYO]: [12, 20] });
    // Sale todo el segundo tramo: lo que queda termina en el primero, no en el hueco.
    const losDos = versionesDe([ENERO, [15, 32]], [MARZO, [10, 32]]);
    expect(corregir(CON_HUECO, losDos, [10, 20]).km).toEqual({ [ENERO]: [15, 20], [MARZO]: [10, 20] });
  });

  it("REQ-RED-010: correrla entera a otros km no deja nada de donde estaba", () => {
    const versiones = versionesDe([ENERO, [10, 20]], [MAYO, [110, 120]]);
    expect(corregir(MUDADO, versiones, [130, 140]).km[ENERO]).toEqual([30, 40]);
    expect(corregir(MUDADO, versiones, [102, 105]).km[ENERO]).toEqual([2, 5]);
  });

  it("REQ-RED-008: 422 si a la de antes no le queda vía, o si la que le queda está separada", () => {
    const sinVia = versionesDe([ENERO, [10, 12]], [MAYO, [20, 10]]);
    expect(rechazo(CON_HUECO, sinVia, [15, 10])).toMatchObject({ estado: 422 });
    // Hoy del 12 al 32, el 10 a 12 que sale era el 18 a 20 de antes: quedaría del 10 al 18 y del 22 al 32.
    const separada = versionesDe([ENERO, [10, 32]]);
    expect(rechazo(CON_HUECO, separada, [12, 32])).toMatchObject({ estado: 422 });
    // La que terminaba en el otro tramo no comparte el extremo que se corrige: queda como estaba.
    const cruzaba = versionesDe([ENERO, [10, 32]], [MAYO, [20, 10]]);
    expect(corregir(CON_HUECO, cruzaba, [20, 12]).km).toEqual({ [ENERO]: [10, 32], [MAYO]: [20, 12] });
  });

  it("REQ-RED-003: si nada se corrió, es la corrección de siempre", () => {
    const n = numeracionesDe([tramo("1", 10, 20, ENERO)]);
    const plan = corregir(n, versionesDe([ENERO, [10, 20]], [MARZO, [10, 18]]), [12, 18]);
    expect(plan.km).toEqual({ [ENERO]: [12, 20], [MARZO]: [12, 18] });
    expect(plan).not.toHaveProperty("kmPorNumeracion");
  });

  it("REQ-RED-010: con el tramo invertido, el extremo que era compartido se corrige también en las de antes", () => {
    const n = numeracionesDe([tramo("1", 0, 10, ENERO), tramo("2", 10, 20, ENERO, MAYO), tramo("2", 20, 10, MAYO)]);
    const versiones = versionesDe([ENERO, [10, 20]], [MARZO, [10, 15]], [MAYO, [20, 19]]);
    // Hoy la vía del 1 al 20 es la misma que antes, con el segundo tramo al revés: el 10 era el extremo de las tres.
    expect(corregir(n, versiones, [20, 1]).km).toEqual({ [ENERO]: [1, 20], [MARZO]: [1, 15], [MAYO]: [1, 20] });
  });

  it("REQ-RED-010: lo que guardó una corrección se sigue leyendo en el mismo sentido si después se invierte un tramo", () => {
    const [JULIO, SETIEMBRE] = ["2026-07-01", "2026-09-01"];
    const quietos = [tramo("1", 0, 10, ENERO), tramo("2", 10, 20, ENERO, SETIEMBRE), tramo("2", 50, 40, SETIEMBRE)];
    const unaVez = numeracionesDe([...quietos, tramo("3", 30, 40, ENERO)]);
    const [cargada] = versionesDe([JULIO, [30, 40]]) as [VersionDeSegmento];
    const donde = { capa: "velocidad", linea: "urquiza" } as const;
    const pedir = (n: Numeraciones, vs: readonly VersionDeSegmento[], versionId: string, km: object) => {
      const pedido = { versionId, caso: "mal-cargado", ...km } as const;
      const plan = decidirCorreccionEnCadaNumeracion(n, vs, pedido, donde, [], "2026-10-01");
      const quedan = [...vs.filter((v) => !plan.reemplazadas.includes(v.versionId)), ...plan.nuevas];
      quedan.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
      return quedan.map((v, i) => ({ ...v, versionId: `${v.vigenteDesde}/${i}` })) as VersionDeSegmento[];
    };
    const extendidas = pedir(unaVez, [cargada], cargada.versionId, { kmDesde: 30, kmHasta: 49 });
    expect(extendidas.map((v) => [v.vigenteDesde, v.kmDesde, v.kmHasta])).toEqual([
      [JULIO, 11, 40],
      [SETIEMBRE, 30, 49],
    ]);
    // Se invierte en el lugar: a los km del segmento, que lo cubre entero, no les pasa nada.
    const dosVeces = numeracionesDe([...quietos, tramo("3", 30, 40, ENERO, SETIEMBRE), tramo("3", 40, 30, SETIEMBRE)]);
    const quedan = pedir(dosVeces, extendidas, extendidas[0]?.versionId as string, { kmHasta: 20 });
    // Queda la vía del 11 al 20 de antes, que ahora va del 49 al 40.
    expect(quedan.map((v) => [v.vigenteDesde, Math.min(v.kmDesde, v.kmHasta), Math.max(v.kmDesde, v.kmHasta)])).toEqual(
      [
        [JULIO, 11, 20],
        [SETIEMBRE, 40, 49],
      ],
    );
  });

  it("REQ-RED-008: si una versión de antes no se puede leer en ninguna numeración, 422, y el «cambio» que indica se admite", () => {
    const FEBRERO = "2026-02-01";
    // Se corre, sale de la concesión, vuelve como otro tramo y se corre de nuevo.
    const n = numeracionesDe([
      tramo("1", 10, 20, ENERO, FEBRERO),
      tramo("1", 25, 15, FEBRERO, MARZO),
      tramo("2", 25, 15, MARZO, MAYO),
      tramo("2", 40, 50, MAYO),
    ]);
    const versiones = versionesDe([ENERO, [12, 16]], [FEBRERO, [23, 19]], [MARZO, [23, 19]], [MAYO, [42, 46]]);
    expect(rechazo(n, versiones, [42, 45])).toMatchObject({
      estado: 422,
      message: expect.stringMatching(
        new RegExp(`en ninguna numeración.*va como «cambio», desde el ${MARZO} y con los km de ese día: del 23 al 20`),
      ),
    });
    const plan = decidirCorreccionEnCadaNumeracion(
      n,
      versiones,
      { versionId: MARZO, caso: "cambio", vigenteDesde: MARZO, kmDesde: 23, kmHasta: 20 },
      { capa: "velocidad", linea: "urquiza" },
      [],
      HOY,
    );
    expect(plan.nuevas.map((v) => [v.vigenteDesde, v.kmDesde, v.kmHasta])).toEqual([
      [MARZO, 23, 20],
      [MAYO, 42, 45],
    ]);
  });
});
