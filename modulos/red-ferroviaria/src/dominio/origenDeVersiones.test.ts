// Cuándo dos versiones seguidas son una misma carga que separó un corrimiento (T1-517; REQ-RED-003 y REQ-RED-033). Por la
// ruta, con las filas que guarda cada operación: `src/http/correccionesConTramoInvertido.test.ts`.
import { describe, expect, it } from "vitest";
import { type FilaConOrigen, siguenLaMismaCarga } from "./origenDeVersiones.ts";

const [ENERO, MARZO, MAYO] = ["2026-01-01", "2026-03-01", "2026-05-01"] as const;
const [CARGA, PROGRESIVAS, CORRECCION] = ["segmento-de-capa", "progresivas", "correccion-de-segmento"] as const;
type Fila = readonly [versionId: string, desde: string, hasta: string | null, cambioId: number, tipo: string];

/** Las filas del segmento 1. Las de un mismo cambio, o las que se nombran juntas en `aLaVez`, se registraron a la vez. */
function filas(valen: readonly string[], todas: readonly Fila[], aLaVez: readonly number[] = []): FilaConOrigen[] {
  return todas.map(([versionId, vigenteDesde, vigenteHasta, cambioId, tipo]) => ({
    ...{ segmentoId: "1", versionId, vigenteDesde, vigenteHasta, cambioId, tipo, vale: valen.includes(versionId) },
    recurso: tipo === PROGRESIVAS ? "tramo/9" : "segmento/1",
    registradoEn: `2026-06-10 10:00:${String(aLaVez.includes(cambioId) ? aLaVez[0] : cambioId).padStart(2, "0")}`,
  }));
}
const siguen = (f: readonly FilaConOrigen[], segmentoId = "1") => [...siguenLaMismaCarga(f, segmentoId)];

const CORRIDO: readonly Fila[] = [
  ["1", ENERO, null, 1, CARGA],
  ["2", ENERO, MAYO, 1, CARGA],
  ["3", MAYO, null, 2, PROGRESIVAS],
];

describe("las versiones que son una misma carga", () => {
  it("REQ-RED-003: la que creó el corrimiento a partir de la de antes es la misma", () => {
    expect(siguen(filas(["2", "3"], CORRIDO))).toEqual(["3"]);
  });

  it("REQ-RED-003: si una corrección llegó a las dos, siguen siendo la misma; si llegó a una sola, ya no", () => {
    const enLasDos: readonly Fila[] = [...CORRIDO, ["4", ENERO, MAYO, 3, CORRECCION], ["5", MAYO, null, 4, CORRECCION]];
    expect(siguen(filas(["4", "5"], enLasDos, [3, 4]))).toEqual(["5"]);
    // Dos correcciones, una para cada una, aunque dejen los mismos km.
    expect(siguen(filas(["4", "5"], enLasDos))).toEqual([]);
    expect(siguen(filas(["2", "5"], [...CORRIDO, ["5", MAYO, null, 3, CORRECCION]]))).toEqual([]);
    expect(siguen(filas(["4", "3"], [...CORRIDO, ["4", ENERO, MAYO, 3, CORRECCION]]))).toEqual([]);
  });

  it("REQ-RED-003: la que empieza con un «cambio» es otra, y la que la sigue por un corrimiento es la misma que ella", () => {
    const todas: readonly Fila[] = [
      ["1", ENERO, null, 1, CARGA],
      ["2", ENERO, MARZO, 1, CARGA],
      ["3", MARZO, null, 2, CORRECCION],
      ["4", MARZO, MAYO, 2, CORRECCION],
      ["5", MAYO, null, 3, PROGRESIVAS],
    ];
    expect(siguen(filas(["2", "4", "5"], todas))).toEqual(["5"]);
  });

  it("REQ-RED-003: si se cargó desde antes de un corrimiento ya registrado, es la misma, y si se cargó desde ese día, no hay otra", () => {
    const todas: readonly Fila[] = [
      ["1", ENERO, MAYO, 5, CARGA],
      ["2", MAYO, null, 2, PROGRESIVAS],
    ];
    expect(siguen(filas(["1", "2"], todas))).toEqual(["2"]);
    expect(siguen(filas(["1"], [["1", MAYO, null, 5, CARGA]]))).toEqual([]);
  });

  it("REQ-RED-003: al partir vale lo que eran en el segmento entero, y después cada parte sigue por su cuenta", () => {
    const delEntero = filas([], CORRIDO);
    const parte = (cambioId: number, versionId: string, desde: string, hasta: string | null): FilaConOrigen => ({
      ...{ segmentoId: "7", versionId, vigenteDesde: desde, vigenteHasta: hasta, vale: true, cambioId },
      ...{ tipo: "particion-de-segmento", recurso: "segmento/1", registradoEn: "2026-06-11 10:00:00" },
    });
    const partes = [parte(8, "7", ENERO, MAYO), parte(9, "8", MAYO, null)];
    expect(siguen([...delEntero, ...partes], "7")).toEqual(["8"]);
    // Si en el entero ya se había corregido una sola, las partes también son dos.
    const corregida = filas([], [["5", MAYO, null, 3, CORRECCION]]);
    expect(siguen([...delEntero, ...corregida, ...partes], "7")).toEqual([]);
  });

  it.each([
    { caso: "abrió su transacción antes, pero se guardó después", hora: "2026-06-10 09:00:00" },
    { caso: "abrió su transacción a la misma hora", hora: "2026-06-10 10:00:03" },
  ])("REQ-RED-003: la partición que $caso que un «cambio» no hace una sola de las dos", ({ hora }) => {
    // La hora es la del principio de la transacción; el número sale con el segmento ya tomado.
    const delEntero = filas(
      [],
      [
        ["1", ENERO, MAYO, 1, CARGA],
        ["3", MAYO, null, 3, CORRECCION],
      ],
    );
    const parte = (cambioId: number, versionId: string, desde: string, hasta: string | null): FilaConOrigen => ({
      ...{ segmentoId: "7", versionId, vigenteDesde: desde, vigenteHasta: hasta, vale: true, cambioId },
      ...{ tipo: "particion-de-segmento", recurso: "segmento/1", registradoEn: hora },
    });
    expect(siguen([...delEntero, parte(8, "7", ENERO, MAYO), parte(9, "8", MAYO, null)], "7")).toEqual([]);
  });

  it("REQ-RED-003: si se partió al correr el tramo, en la misma operación, cada parte de los dos lados es la misma", () => {
    const alCorrer = { registradoEn: "2026-06-11 10:00:00", vale: true, recurso: "segmento/1" };
    const particion = { ...alCorrer, tipo: "particion-de-segmento", cambioId: 5 };
    const corrida = { ...alCorrer, tipo: PROGRESIVAS, recurso: "tramo/9", cambioId: 4, vigenteDesde: MAYO };
    const todas: FilaConOrigen[] = [
      ...filas([], [["1", ENERO, null, 1, CARGA]]),
      { ...particion, segmentoId: "1", versionId: "2", vigenteDesde: ENERO, vigenteHasta: MAYO },
      { ...corrida, segmentoId: "1", versionId: "3", vigenteHasta: null },
      { ...particion, segmentoId: "7", versionId: "4", vigenteDesde: ENERO, vigenteHasta: MAYO },
      { ...corrida, segmentoId: "7", versionId: "5", vigenteHasta: null },
    ];
    expect(siguen(todas, "1")).toEqual(["3"]);
    expect(siguen(todas, "7")).toEqual(["5"]);
  });

  it("REQ-RED-003: si el corrimiento abrió su transacción antes que un «cambio», pero se guardó después, siguen siendo dos", () => {
    // El «cambio» desde mayo es el 3 y el corrimiento de mayo, el 4: qué las separó lo dice el número, no la hora.
    const todas = filas(
      ["2", "5"],
      [
        ["1", ENERO, null, 1, CARGA],
        ["2", ENERO, MAYO, 1, CARGA],
        ["3", MAYO, null, 3, CORRECCION],
        ["5", MAYO, null, 4, PROGRESIVAS],
      ],
    ).map((f) => (f.cambioId === 4 ? { ...f, registradoEn: "2026-06-10 10:00:02" } : f));
    expect(siguen(todas)).toEqual([]);
  });

  it("REQ-RED-010: si al correr el tramo del medio se partió en tres, un «cambio» de antes sigue separando a los tres pedazos", () => {
    const alCorrer = { registradoEn: "2026-06-11 10:00:00", vale: true };
    // El segundo corte parte lo que dejó el primero: el tercer pedazo (8) sale del segundo (7), que no estaba antes.
    const pedazo = (segmentoId: string, de: string, cambioId: number): FilaConOrigen[] => {
      const particion = { ...alCorrer, segmentoId, tipo: "particion-de-segmento", recurso: `segmento/${de}` };
      const corrida = { ...alCorrer, segmentoId, tipo: PROGRESIVAS, recurso: "tramo/9", cambioId: 4 };
      return [
        { ...particion, cambioId, versionId: `${segmentoId}-enero`, vigenteDesde: ENERO, vigenteHasta: MARZO },
        {
          ...particion,
          cambioId: cambioId + 1,
          versionId: `${segmentoId}-marzo`,
          vigenteDesde: MARZO,
          vigenteHasta: MAYO,
        },
        { ...corrida, versionId: `${segmentoId}-mayo`, vigenteDesde: MAYO, vigenteHasta: null },
      ];
    };
    const todas = [
      ...filas(
        [],
        [
          ["1", ENERO, MARZO, 1, CARGA],
          ["2", MARZO, null, 3, CORRECCION],
        ],
      ),
      ...pedazo("1", "1", 5),
      ...pedazo("7", "1", 5),
      ...pedazo("8", "7", 7),
    ];
    // El corrimiento de mayo no hace otra versión; el «cambio» de marzo, sí.
    for (const segmentoId of ["1", "7", "8"]) expect(siguen(todas, segmentoId)).toEqual([`${segmentoId}-mayo`]);
  });

  describe("si el corrimiento partió el segmento y después se partió otra vez uno de los pedazos", () => {
    const JUNIO = "2026-06-01";
    const alCorrer = "2026-06-11 10:00:00";
    const fila = (
      [segmentoId, versionId]: readonly [string, string],
      [vigenteDesde, vigenteHasta]: readonly [string, string | null],
      [cambioId, tipo, recurso]: readonly [number, string, string],
      registradoEn: string,
      vale = true,
    ): FilaConOrigen => ({
      ...{ segmentoId, versionId, vigenteDesde, vigenteHasta, cambioId, tipo, recurso, registradoEn, vale },
    });
    const PARTICION = "particion-de-segmento";
    /** Mayo parte el 1 en 1 y 7; un «cambio» desde junio en el 7, y una partición del 7 en 7 y 9 abierta a esa hora. */
    const todas = (hora: string) => [
      ...filas([], [["1", ENERO, null, 1, CARGA]]),
      fila(["1", "1-enero"], [ENERO, MAYO], [3, PARTICION, "segmento/1"], alCorrer),
      fila(["1", "1-mayo"], [MAYO, null], [2, PROGRESIVAS, "tramo/9"], alCorrer),
      fila(["7", "7-enero-entero"], [ENERO, MAYO], [3, PARTICION, "segmento/1"], alCorrer, false),
      fila(["7", "7-mayo-entero"], [MAYO, JUNIO], [2, PROGRESIVAS, "tramo/9"], alCorrer, false),
      fila(["7", "7-junio-entero"], [JUNIO, null], [5, CORRECCION, "segmento/7"], "2026-06-11 11:00:00", false),
      ...["7", "9"].flatMap((s) => [
        fila([s, `${s}-enero`], [ENERO, MAYO], [6, PARTICION, "segmento/7"], hora),
        fila([s, `${s}-mayo`], [MAYO, JUNIO], [7, PARTICION, "segmento/7"], hora),
        fila([s, `${s}-junio`], [JUNIO, null], [8, PARTICION, "segmento/7"], hora),
      ]),
    ];

    it.each([
      ["otro día", "2026-06-12 10:00:00"],
      ["en una transacción abierta en el mismo instante que el corrimiento", alCorrer],
    ])("REQ-RED-010: %s, el «cambio» que se hizo en el medio sigue siendo otra versión", (_, hora) => {
      expect(siguen(todas(hora), "9")).toEqual(["9-mayo"]);
    });

    it("REQ-RED-010: y el «cambio» que ya había el día en que se corrió, también", () => {
      const historia = [
        ...filas([], [["1", ENERO, null, 1, CARGA]]),
        fila(["1", "1-cambio"], [MAYO, null], [2, CORRECCION, "segmento/1"], "2026-06-10 10:00:00", false),
        // Correr desde mayo hace dos cortes: 1, 7 y 8.
        ...["1", "7"].flatMap((s) => [
          fila([s, `${s}-enero`], [ENERO, MAYO], [4, PARTICION, "segmento/1"], alCorrer, s === "1"),
          fila([s, `${s}-mayo`], [MAYO, null], [5, PARTICION, "segmento/1"], alCorrer, s === "1"),
        ]),
        ...["7", "8"].flatMap((s) => [
          fila([s, `${s}-enero-2`], [ENERO, MAYO], [6, PARTICION, "segmento/7"], alCorrer, s === "7"),
          fila([s, `${s}-mayo-2`], [MAYO, null], [7, PARTICION, "segmento/7"], alCorrer, s === "7"),
        ]),
        fila(["8", "8-marzo"], [MARZO, MAYO], [8, CORRECCION, "segmento/8"], "2026-06-11 11:00:00", false),
        ...["8", "9"].flatMap((s) => [
          fila([s, `${s}-enero-3`], [ENERO, MARZO], [9, PARTICION, "segmento/8"], alCorrer),
          fila([s, `${s}-marzo-3`], [MARZO, MAYO], [10, PARTICION, "segmento/8"], alCorrer),
          fila([s, `${s}-mayo-3`], [MAYO, null], [11, PARTICION, "segmento/8"], alCorrer),
        ]),
      ];
      expect(siguen(historia, "9")).toEqual([]);
    });

    it("REQ-RED-010: un «cambio» y una partición de la misma hora no se confunden, tampoco en el segmento original", () => {
      const historia = [
        ...filas([], [["1", ENERO, null, 1, CARGA]]),
        fila(["1", "1-marzo-entero"], [MARZO, null], [2, CORRECCION, "segmento/1"], alCorrer, false),
        ...["1", "7"].flatMap((s) => [
          fila([s, `${s}-enero`], [ENERO, MARZO], [3, PARTICION, "segmento/1"], alCorrer),
          fila([s, `${s}-marzo`], [MARZO, null], [4, PARTICION, "segmento/1"], alCorrer),
        ]),
      ];
      for (const segmentoId of ["1", "7"]) expect(siguen(historia, segmentoId), segmentoId).toEqual([]);
    });

    it("REQ-RED-010: tampoco se confunden si ese día ya se había corrido un tramo", () => {
      const historia = [
        ...filas(
          [],
          [
            ["1", ENERO, null, 1, CARGA],
            ["2", ENERO, MARZO, 1, CARGA],
            ["3", MARZO, null, 2, PROGRESIVAS],
          ],
        ),
        fila(["1", "4"], [MARZO, null], [3, CORRECCION, "segmento/1"], alCorrer, false),
        ...["1", "7"].flatMap((s) => [
          fila([s, `${s}-enero`], [ENERO, MARZO], [4, PARTICION, "segmento/1"], alCorrer),
          fila([s, `${s}-marzo`], [MARZO, null], [5, PARTICION, "segmento/1"], alCorrer),
        ]),
      ];
      for (const segmentoId of ["1", "7"]) expect(siguen(historia, segmentoId), segmentoId).toEqual([]);
    });

    it("REQ-RED-010: si después se corrigió uno solo de los lados, ya no son la misma carga", () => {
      const corregida = fila(["9", "9-c"], [MAYO, JUNIO], [9, CORRECCION, "segmento/9"], "2026-06-13 10:00:00");
      const despues = todas("2026-06-12 10:00:00").map((f) => (f.versionId === "9-mayo" ? { ...f, vale: false } : f));
      expect(siguen([...despues, corregida], "9")).toEqual([]);
    });
  });
});
