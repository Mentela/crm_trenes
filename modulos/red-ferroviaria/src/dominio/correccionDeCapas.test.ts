// Reglas puras de la corrección de un segmento de las capas de la vía, y de los km que se congelarían sin dato (T1-444).
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { conLosQueFaltan } from "./activosLineales.ts";
import { kmFueraDelRamal, kmSinDatoDeCapa, type Via } from "./capas.ts";
import {
  actoPorLoQueRegia,
  type CapaDelInventario,
  decidirCorreccionDeSegmento,
  exigirDatosDeLaCapa,
  type LoQueRegia,
  type PedidoDeCorreccionDeSegmento,
  type VersionDeSegmento,
} from "./correccionDeCapas.ts";

const errorDe = (f: () => unknown) => {
  try {
    f();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
};
const version = (
  versionId: string,
  valor: object,
  vigenteDesde: string,
  vigenteHasta: string | null = null,
  mas: Partial<VersionDeSegmento> = {},
): VersionDeSegmento => ({
  versionId,
  via: "unica",
  kmDesde: 231,
  kmHasta: 300,
  valor: valor as Record<string, unknown>,
  vigenteDesde,
  vigenteHasta,
  ...mas,
});
const decidir = (
  versiones: VersionDeSegmento[],
  pedido: PedidoDeCorreccionDeSegmento,
  capa: CapaDelInventario = "clase",
) => decidirCorreccionDeSegmento(versiones, pedido, { capa, linea: "urquiza" });
/** Lo que se lee de las versiones nuevas: valor, vigencia y si se corrigió. */
const nuevas = (plan: ReturnType<typeof decidir>) =>
  plan.nuevas.map((n) => [n.valor, n.vigenteDesde, n.vigenteHasta, n.corregida]);

const clase = (recibida: string | null, actual: string, exigida = "III") => ({ recibida, actual, exigida });
/** Una clase cuya actual pasó de II a III el 1 de marzo. */
const conHistoria = [
  version("1", clase("II", "II"), "2026-01-01", "2026-03-01"),
  version("2", clase("II", "III"), "2026-03-01"),
];

describe("decidirCorreccionDeSegmento", () => {
  it("REQ-RED-009: la recibida mal cargada se corrige desde el principio en todas las versiones que la traían, sin tocar la actual", () => {
    for (const versionId of ["1", "2"]) {
      const plan = decidir(conHistoria, { versionId, caso: "mal-cargado", valor: { recibida: "I" } });
      expect(plan.corregidos).toEqual([
        { campo: "valor/recibida", anterior: "II", valor: "I", vigenteDesde: "2026-01-01", vigenteHasta: null },
      ]);
      expect(plan.baja).toBeNull();
      expect(plan.reemplazadas).toEqual(["1", "2"]);
      expect(nuevas(plan)).toEqual([
        [clase("I", "II"), "2026-01-01", "2026-03-01", true],
        [clase("I", "III"), "2026-03-01", null, true],
      ]);
    }
  });

  it("REQ-RED-033: lo mal cargado no pasa del día en que el dato cambió de verdad", () => {
    const plan = decidir(conHistoria, { versionId: "2", caso: "mal-cargado", valor: { actual: "IV" } });
    expect(plan.corregidos).toMatchObject([{ anterior: "III", vigenteDesde: "2026-03-01", vigenteHasta: null }]);
    expect(plan.reemplazadas).toEqual(["2"]);
    expect(nuevas(plan)).toEqual([[clase("II", "IV"), "2026-03-01", null, true]]);
  });

  it("REQ-RED-033: un cambio en la última versión le pone la baja y agrega la que sigue", () => {
    const plan = decidir(conHistoria, {
      versionId: "2",
      caso: "cambio",
      vigenteDesde: "2026-05-01",
      valor: { actual: "II" },
    });
    expect(plan.baja).toEqual({ versionId: "2", vigenteHasta: "2026-05-01" });
    expect(plan.reemplazadas).toEqual([]);
    expect(nuevas(plan)).toEqual([[clase("II", "II"), "2026-05-01", null, true]]);
  });

  it("REQ-RED-033: un cambio en una versión que ya terminó la reemplaza por dos, y los días de antes no cambian", () => {
    const plan = decidir(conHistoria, {
      versionId: "1",
      caso: "cambio",
      vigenteDesde: "2026-02-01",
      valor: { actual: "I" },
    });
    expect(plan.baja).toBeNull();
    expect(plan.reemplazadas).toEqual(["1"]);
    expect(nuevas(plan)).toEqual([
      [clase("II", "II"), "2026-01-01", "2026-02-01", false],
      [clase("II", "I"), "2026-02-01", "2026-03-01", true],
    ]);
  });

  it("REQ-RED-033: un cambio de los km sigue en las versiones siguientes que los traían igual", () => {
    const plan = decidir(conHistoria, { versionId: "1", caso: "cambio", vigenteDesde: "2026-02-01", kmHasta: 310 });
    expect(plan.reemplazadas).toEqual(["1", "2"]);
    expect(plan.nuevas.map((n) => [n.kmHasta, n.vigenteDesde, n.vigenteHasta, n.cambiaKm])).toEqual([
      [300, "2026-01-01", "2026-02-01", false],
      [310, "2026-02-01", "2026-03-01", true],
      [310, "2026-03-01", null, true],
    ]);
  });

  it("REQ-RED-033: un cambio el día en que otro dato cambió no corta la versión anterior", () => {
    const plan = decidir(conHistoria, { versionId: "2", caso: "cambio", vigenteDesde: "2026-03-01", kmHasta: 310 });
    expect(plan.reemplazadas).toEqual(["2"]);
    expect(plan.nuevas.map((n) => [n.kmHasta, n.vigenteDesde])).toEqual([[310, "2026-03-01"]]);
  });

  it("REQ-RED-033: un «cambio» el día en que empieza el valor es «mal-cargado» (422), y sin cambios responde 409", () => {
    const [primera] = [version("1", clase("II", "II"), "2026-01-01")];
    const elMismoDia = { versionId: "1", caso: "cambio", vigenteDesde: "2026-01-01", valor: { actual: "I" } } as const;
    expect(errorDe(() => decidir([primera as VersionDeSegmento], elMismoDia)).estado).toBe(422);
    const igual = { versionId: "2", caso: "mal-cargado", valor: { actual: "III" }, kmDesde: 231 } as const;
    expect(errorDe(() => decidir(conHistoria, igual)).estado).toBe(409);
  });

  it("REQ-RED-033: una versión que ya no vale, o que no rige ese día, responde 409", () => {
    const valor = { actual: "I" };
    expect(errorDe(() => decidir(conHistoria, { versionId: "9", caso: "mal-cargado", valor })).estado).toBe(409);
    const otroDia = { versionId: "1", caso: "cambio", vigenteDesde: "2026-04-01", valor } as const;
    expect(errorDe(() => decidir(conHistoria, otroDia)).estado).toBe(409);
  });

  it("REQ-RED-033: la fecha va con «cambio» y no con «mal-cargado», y algo se corrige (422)", () => {
    for (const pedido of [
      { versionId: "2", caso: "cambio", valor: { actual: "I" } },
      { versionId: "2", caso: "mal-cargado", vigenteDesde: "2026-05-01", valor: { actual: "I" } },
      { versionId: "2", caso: "cambio", vigenteDesde: "2026-02-30", valor: { actual: "I" } },
      { versionId: "2", caso: "mal-cargado" },
      { versionId: "2", caso: "mal-cargado", valor: {} },
    ] as const) {
      expect(errorDe(() => decidir(conHistoria, pedido)).estado, JSON.stringify(pedido)).toBe(422);
    }
  });

  it("REQ-RED-009: la clase recibida no cambia con el tiempo: solo puede estar mal cargada (422)", () => {
    const pedido = { versionId: "2", caso: "cambio", vigenteDesde: "2026-05-01", valor: { recibida: "I" } } as const;
    expect(errorDe(() => decidir(conHistoria, pedido)).errores).toMatchObject([{ campo: "valor/recibida" }]);
  });

  it("REQ-RED-009: tocar la exigida pide el acto de la AC, también si estaba mal cargada; tocar las otras dos no", () => {
    const conValor = (valor: object) =>
      decidir(conHistoria, { versionId: "2", caso: "mal-cargado", valor: valor as Record<string, unknown> }).exigeActo;
    expect(conValor({ exigida: "II" })).toContain("AC");
    expect(conValor({ recibida: "I", actual: "I" })).toBeNull();
  });

  it("REQ-RED-010: subir la velocidad o la carga por eje pide el acto, desde un día o por mal cargada; bajarla no", () => {
    const exige = (caso: "cambio" | "mal-cargado", kmPorHora: number) =>
      decidir(
        [version("1", { kmPorHora: 30 }, "2026-01-01")],
        {
          versionId: "1",
          caso,
          ...(caso === "cambio" ? { vigenteDesde: "2026-05-01" } : {}),
          valor: { kmPorHora },
        },
        "velocidad",
      ).exigeActo;
    expect(exige("cambio", 40)).toContain("5.2");
    expect(exige("cambio", 20)).toBeNull();
    // Si el valor menor fue un error de carga, el acto es el que respalda el correcto.
    expect(exige("mal-cargado", 40)).toContain("el acto que respalda el correcto");
    expect(exige("mal-cargado", 20)).toBeNull();
  });

  it("REQ-RED-010: una suba también es la que queda al bajar lo de antes, y la que ya tenía su acto no lo pide otra vez", () => {
    const exige = (valores: [number, number], versionId: string, kmPorHora: number) =>
      decidir(
        [
          version("1", { kmPorHora: valores[0] }, "2026-01-01", "2026-05-01"),
          version("2", { kmPorHora: valores[1] }, "2026-05-01"),
        ],
        { versionId, caso: "mal-cargado", valor: { kmPorHora } },
        "velocidad",
      ).exigeActo;
    expect(exige([45, 44], "1", 30)).toContain("5.2");
    expect(exige([30, 45], "2", 50)).toContain("5.2");
    for (const no of [exige([45, 44], "1", 44), exige([30, 45], "1", 20), exige([30, 45], "2", 40)]) {
      expect(no).toBeNull();
    }
  });

  it("REQ-RED-011: un campo «sin dato» de la superestructura se completa sin tocar los demás", () => {
    const sinDato = { sinDato: true, texto: "No Informa" };
    const segmento = [version("1", { balasto: "Piedra", conservacion: sinDato }, "2026-01-01")];
    const plan = decidir(
      segmento,
      { versionId: "1", caso: "mal-cargado", valor: { conservacion: " Bueno " } },
      "superestructura",
    );
    expect(plan.corregidos).toMatchObject([{ campo: "valor/conservacion", anterior: sinDato, valor: "Bueno" }]);
    expect(nuevas(plan)).toEqual([[{ balasto: "Piedra", conservacion: "Bueno" }, "2026-01-01", null, true]]);
  });
});

describe("el inicio de un segmento", () => {
  const conInicio = (versiones: VersionDeSegmento[], inicio: string) =>
    decidir(versiones, { versionId: "1", caso: "mal-cargado", inicio });

  it("REQ-RED-033: para atrás la primera versión empieza antes; para adelante, la que rige ese día empieza ahí", () => {
    const atras = conInicio(conHistoria, "2025-12-01");
    expect(atras.reemplazadas).toEqual(["1"]);
    expect(nuevas(atras)).toEqual([[clase("II", "II"), "2025-12-01", "2026-03-01", true]]);
    for (const inicio of ["2026-03-01", "2026-04-01"]) {
      const adelante = conInicio(conHistoria, inicio);
      expect(adelante.reemplazadas).toEqual(["1", "2"]);
      expect(nuevas(adelante)).toEqual([[clase("II", "III"), inicio, null, true]]);
      expect(adelante.exigeActo).toContain("AC");
    }
    expect(errorDe(() => conInicio(conHistoria, "2026-01-01")).estado).toBe(409);
    expect(
      conInicio([version("1", { recibida: "II", actual: null, exigida: null }, "2026-01-01")], "2026-02-01"),
    ).toMatchObject({ exigeActo: null });
  });
});

describe("actoPorLoQueRegia", () => {
  const km = { ramal: "uc", kmDesde: 0, kmHasta: 10 };
  const REEMPLAZADA = { hasta: null, vale: false };
  it("REQ-RED-009: otra exigida en km que ya la tenían pide el acto; la misma, sin exigida o en otros km, no", () => {
    const antes = {
      ...km,
      via: "unica",
      capa: "clase",
      valor: clase(null, "II", "IV"),
      desde: "2026-01-01",
      ...REEMPLAZADA,
    } as const;
    const acto = (exigida: string | null, mas: object = {}) =>
      actoPorLoQueRegia([antes], { ...antes, valor: { exigida }, vigenteDesde: "2026-01-01", ...mas });
    expect(acto("III")).toContain("AC");
    expect(acto("III", { via: "ascendente", kmDesde: 20, kmHasta: 9 })).toContain("AC");
    for (const no of [
      acto("IV"),
      acto(null),
      acto("III", { kmDesde: 10, kmHasta: 20 }),
      acto("III", { ramal: "u2" }),
    ]) {
      expect(no).toBeNull();
    }
  });

  it("REQ-RED-010: una velocidad mayor que otra que rigió pide el acto, haya empezado antes, el mismo día o después; igual o menor, no", () => {
    const antes = {
      ...km,
      via: "ascendente",
      capa: "velocidad",
      valor: { kmPorHora: 30 },
      desde: "2026-03-01",
      ...REEMPLAZADA,
    } as const;
    const acto = (kmPorHora: number, vigenteDesde = "2026-05-01", mas: object = {}) =>
      actoPorLoQueRegia([antes], { ...antes, via: "unica", valor: { kmPorHora }, vigenteDesde, ...mas });
    for (const si of [acto(31), acto(31, "2026-03-01"), acto(31, "2026-01-01")]) expect(si).toContain("5.2");
    for (const no of [
      acto(30),
      acto(20),
      acto(31, "2026-05-01", { via: "descendente" }),
      acto(31, "2026-05-01", { kmDesde: 10, kmHasta: 20 }),
      // Termina el día en que empieza la menor.
      acto(31, "2026-01-01", { vigenteHasta: "2026-03-01" }),
    ]) {
      expect(no).toBeNull();
    }
  });

  it("REQ-RED-010: donde ya vale algo igual o mayor no hace falta otro acto; en los km o los días que faltan, sí", () => {
    const dicho = (kmPorHora: number, mas: object = {}) =>
      ({
        ...km,
        via: "unica",
        capa: "velocidad",
        valor: { kmPorHora },
        desde: "2026-01-01",
        ...REEMPLAZADA,
        ...mas,
      }) as LoQueRegia;
    const acto = (...vale: object[]) =>
      actoPorLoQueRegia([dicho(10), ...vale.map((v) => dicho(40, { vale: true, ...v }))], {
        ...km,
        via: "unica",
        capa: "velocidad",
        valor: { kmPorHora: 35 },
        vigenteDesde: "2026-01-01",
      });
    for (const no of [
      acto({}),
      acto({ kmHasta: 4 }, { kmDesde: 4 }),
      acto({ hasta: "2026-05-01" }, { desde: "2026-05-01" }),
      acto({ via: "ascendente" }, { via: "descendente" }),
    ]) {
      expect(no).toBeNull();
    }
    for (const si of [
      acto(),
      acto({ kmHasta: 4 }, { kmDesde: 5 }),
      acto({ hasta: "2026-05-01" }, { desde: "2026-05-02" }),
      acto({ via: "ascendente" }),
      acto({ valor: { kmPorHora: 34 } }),
    ]) {
      expect(si).toContain("5.2");
    }
  });
});

/** Dos segmentos de velocidad vecinos y los pasos que se pueden dar por las rutas, sin ningún acto. */
describe("ninguna secuencia de pasos esquiva el acto", () => {
  type Fila = LoQueRegia & { segmentoId: string; versionId: string; descartada: boolean };
  const ENERO = "2026-01-01";
  const MARZO = "2026-03-01";
  const MAYO = "2026-05-01";
  const DIAS = [ENERO, MARZO, MAYO];
  const KMS = [0, 10, 20, 30];
  const donde = { capa: "velocidad", linea: "urquiza" } as const;
  const fila = (segmentoId: string, n: number, kmDesde: number, kmHasta: number, kmPorHora: number, desde: string) => ({
    segmentoId,
    versionId: `${segmentoId}.${n}`,
    capa: "velocidad" as const,
    ramal: "uc",
    via: "unica" as Via,
    kmDesde,
    kmHasta,
    valor: { kmPorHora },
    desde,
    hasta: null,
    vale: true,
    descartada: false,
  });
  // El vecino lento ya había bajado en marzo: hay valores menores antes, el mismo día y después de los demás.
  const INICIAL: Fila[] = [
    fila("a", 1, 0, 20, 30, ENERO),
    { ...fila("b", 1, 20, 30, 20, ENERO), hasta: MARZO },
    fila("b", 2, 20, 30, 10, MARZO),
  ];
  const conValor = (v: number) => ({ valor: { kmPorHora: v } });
  const kmPorHora = (f: Fila) => f.valor.kmPorHora as number;
  /** Lo que se lee en cada celda de km y días. */
  const leido = (filas: readonly Fila[]) =>
    KMS.slice(0, -1).flatMap((km) =>
      DIAS.map((dia) => {
        const rigen = filas.filter(
          (f) => f.vale && f.kmDesde <= km && km < f.kmHasta && f.desde <= dia && (f.hasta === null || dia < f.hasta),
        );
        expect(rigen.length).toBeLessThan(2);
        return rigen[0] ? kmPorHora(rigen[0]) : null;
      }),
    );
  const seEncima = (
    filas: readonly Fila[],
    n: { kmDesde: number; kmHasta: number },
    desde: string,
    hasta: string | null,
  ) =>
    filas.some(
      (f) =>
        f.vale &&
        f.kmDesde < n.kmHasta &&
        n.kmDesde < f.kmHasta &&
        (hasta === null || f.desde < hasta) &&
        (f.hasta === null || desde < f.hasta),
    );
  const deSegmento = (filas: readonly Fila[], id: string) =>
    filas.filter((f) => f.segmentoId === id && f.vale).sort((x, y) => (x.desde < y.desde ? -1 : 1));

  /** Hace lo mismo que `guardar`, sin base; `null` si lo rechaza por el acto o por otra regla. */
  function corregir(filas: Fila[], id: string, pedido: PedidoDeCorreccionDeSegmento): Fila[] | null {
    const propias = deSegmento(filas, id);
    let plan: ReturnType<typeof decidir>;
    try {
      const versiones = propias.map((f) => ({ ...f, vigenteDesde: f.desde, vigenteHasta: f.hasta }));
      const dicho = filas.map((f) => ({ ...f, ajeno: f.segmentoId !== id }));
      plan = decidirCorreccionDeSegmento(versiones, pedido, donde, dicho);
    } catch (error) {
      if (error instanceof ErrorDeDominio) return null;
      throw error;
    }
    if (plan.exigeActo !== null) return null;
    const otras = filas.filter((f) => f.segmentoId !== id);
    const nuevas = plan.nuevas.map((v) => ({ ...v, capa: "velocidad" as const, ramal: "uc" }));
    for (const n of nuevas.filter((v) => v.corregida)) {
      if (n.kmDesde >= n.kmHasta || seEncima(otras, n, n.vigenteDesde, n.vigenteHasta)) return null;
      if (actoPorLoQueRegia(filas, n) !== null) return null;
    }
    const ultima = propias.filter((f) => plan.reemplazadas.includes(f.versionId)).at(-1);
    const quedan = filas.map((f) => {
      if (f.versionId === plan.baja?.versionId) return { ...f, hasta: plan.baja.vigenteHasta };
      if (!plan.reemplazadas.includes(f.versionId)) return f;
      return { ...f, vale: false, descartada: pedido.inicio !== undefined && f !== ultima };
    });
    const total = filas.filter((f) => f.segmentoId === id).length;
    return [
      ...quedan,
      ...nuevas.map((n, i) => ({
        ...fila(id, total + i + 1, n.kmDesde, n.kmHasta, n.valor.kmPorHora as number, n.vigenteDesde),
        via: n.via,
        hasta: n.vigenteHasta,
      })),
    ];
  }

  function cargar(filas: Fila[], nueva: Fila): Fila[] | null {
    if (seEncima(filas, nueva, nueva.desde, null)) return null;
    return actoPorLoQueRegia(filas, { ...nueva, vigenteDesde: nueva.desde }) === null ? [...filas, nueva] : null;
  }

  /** Cada estado al que se llega con un paso más. */
  function* pasos(filas: Fila[]): Generator<[string, Fila[] | null]> {
    const ids = [...new Set(filas.map((f) => f.segmentoId))];
    for (const id of ids) {
      for (const { versionId } of deSegmento(filas, id)) {
        const datos = [
          ...[10, 20, 30, 40].map((v) => ({ valor: { kmPorHora: v } })),
          ...KMS.map((kmDesde) => ({ kmDesde })),
          ...KMS.map((kmHasta) => ({ kmHasta })),
        ];
        for (const dato of datos) {
          const casos = [
            { caso: "mal-cargado" },
            ...DIAS.map((vigenteDesde) => ({ caso: "cambio", vigenteDesde })),
          ] as Pick<PedidoDeCorreccionDeSegmento, "caso" | "vigenteDesde">[];
          for (const caso of casos) {
            const pedido = { versionId, ...caso, ...dato };
            yield [JSON.stringify(pedido), corregir(filas, id, pedido)];
          }
        }
      }
      for (const inicio of DIAS) {
        const pedido = {
          versionId: deSegmento(filas, id)[0]?.versionId as string,
          caso: "mal-cargado",
          inicio,
        } as const;
        yield [JSON.stringify(pedido), corregir(filas, id, pedido)];
      }
    }
    for (const [kmDesde, kmHasta] of [
      [0, 10],
      [10, 20],
      [20, 30],
      [10, 30],
    ] as const) {
      for (const desde of DIAS) {
        for (const v of [10, 20, 30, 40]) {
          const nueva = fila(`s${ids.length}`, 1, kmDesde, kmHasta, v, desde);
          yield [`alta ${kmDesde}-${kmHasta} a ${v} desde ${desde}`, cargar(filas, nueva)];
        }
      }
    }
  }

  it("REQ-RED-010: en todas las secuencias de hasta tres pasos sin acto, no queda un valor mayor que uno que rigió esos km y esos días", () => {
    // El menor que se leyó alguna vez en cada celda.
    let estados = [{ filas: INICIAL, menor: leido(INICIAL), camino: [] as string[] }];
    const esquivan: string[][] = [];
    const vistos = new Set<string>();
    let entraron = 0;
    for (let paso = 1; paso <= 3; paso++) {
      const siguientes: typeof estados = [];
      for (const { filas, menor, camino } of estados) {
        for (const [que, quedan] of pasos(filas)) {
          if (quedan === null) continue;
          entraron++;
          const ahora = leido(quedan);
          if (ahora.some((v, i) => v !== null && v > (menor[i] ?? v))) esquivan.push([...camino, que]);
          if (paso === 3) continue;
          // Dos caminos que dejan las mismas filas y los mismos mínimos siguen igual.
          const minimos = menor.map((m, i) =>
            Math.min(m ?? Number.POSITIVE_INFINITY, ahora[i] ?? Number.POSITIVE_INFINITY),
          );
          const clave = JSON.stringify([quedan.map(({ versionId: _v, ...f }) => JSON.stringify(f)).sort(), minimos]);
          if (vistos.has(clave)) continue;
          vistos.add(clave);
          siguientes.push({
            filas: quedan,
            menor: minimos.map((m) => (Number.isFinite(m) ? m : null)),
            camino: [...camino, que],
          });
        }
      }
      estados = siguientes;
    }
    expect(esquivan.slice(0, 5)).toEqual([]);
    // Que la prueba haya recorrido de verdad: si todo se rechazara, no diría nada.
    expect(entraron).toBeGreaterThan(1000);
  });

  // T1-475. El segmento subió con un acto que nombra sus km y su vía: fuera de ahí, corrigiéndolo sin acto, no se puede
  // leer más de lo que decía antes de subir.
  const EN_SU_VIA = { ...fila("a", 1, 0, 20, 30, ENERO), via: "ascendente" as Via };
  for (const [cual, inicial] of [
    [
      "desde marzo",
      [
        { ...EN_SU_VIA, hasta: MARZO },
        { ...EN_SU_VIA, ...conValor(40), versionId: "a.2", desde: MARZO },
      ],
    ],
    [
      "como «mal cargado»",
      [
        { ...EN_SU_VIA, vale: false },
        { ...EN_SU_VIA, ...conValor(40), versionId: "a.2" },
      ],
    ],
    [
      "como «mal cargado», y empezaba en marzo",
      [
        { ...EN_SU_VIA, desde: MARZO, vale: false },
        { ...EN_SU_VIA, ...conValor(40), versionId: "a.2", desde: MARZO },
      ],
    ],
    [
      "repartido en dos segmentos: el que decía menos se achicó y otro ocupó sus km",
      [
        { ...EN_SU_VIA, segmentoId: "b", versionId: "b.1", vale: false },
        { ...EN_SU_VIA, segmentoId: "b", versionId: "b.2", kmHasta: 10 },
        { ...EN_SU_VIA, ...conValor(40), kmDesde: 10 },
      ],
    ],
  ] as [string, Fila[]][]) {
    it(`REQ-RED-010: lo que subió con acto ${cual} no llega a otros km ni a otra vía en hasta tres correcciones sin acto`, () => {
      const seEscapa = (filas: readonly Fila[]) =>
        filas.some((f) => f.vale && kmPorHora(f) > 30 && (f.kmHasta > 20 || f.via !== "ascendente"));
      let estados = [{ filas: inicial, camino: [] as string[] }];
      const esquivan: string[][] = [];
      const vistos = new Set<string>();
      let salieron = 0;
      for (let paso = 1; paso <= 3; paso++) {
        const siguientes: typeof estados = [];
        for (const { filas, camino } of estados) {
          const deVia = deSegmento(filas, "a").flatMap(({ versionId }) =>
            (["unica", "ascendente", "descendente"] as const).flatMap((via) =>
              [
                { caso: "mal-cargado" } as const,
                ...DIAS.map((dia) => ({ caso: "cambio", vigenteDesde: dia }) as const),
              ].map((caso): [string, Fila[] | null] => {
                const pedido = { versionId, ...caso, via };
                return [JSON.stringify(pedido), corregir(filas, "a", pedido)];
              }),
            ),
          );
          // Solo correcciones: el primer valor de otro segmento en km sin datos no se compara con nada.
          const correcciones = [...pasos(filas)].filter(([que]) => !que.startsWith("alta"));
          for (const [que, quedan] of [...correcciones, ...deVia]) {
            if (quedan === null) continue;
            if (quedan.some((f) => f.vale && (f.kmHasta > 20 || f.via !== "ascendente"))) salieron++;
            if (seEscapa(quedan)) esquivan.push([...camino, que]);
            const clave = JSON.stringify(quedan.map(({ versionId: _v, ...f }) => f));
            if (paso === 3 || vistos.has(clave)) continue;
            vistos.add(clave);
            siguientes.push({ filas: quedan, camino: [...camino, que] });
          }
        }
        estados = siguientes;
      }
      expect(esquivan.slice(0, 5)).toEqual([]);
      // Bajado a 30 o menos sí se extiende: la prueba recorrió esos caminos.
      expect(salieron).toBeGreaterThan(100);
    });
  }
});

/** El caso que faltaba en T1-444: lo que ya tuvo una suba no se lleva a km o a una vía que el acto no nombra (T1-475). */
describe("llevar una suba a más km o a otra vía", () => {
  const enElKm0 = { kmDesde: 0, kmHasta: 1 };
  /** 30 km/h desde 2020 y 60 desde 2022, con su acto. */
  const conSuba = (dato = "kmPorHora", mas: Partial<VersionDeSegmento> = {}) => [
    version("1", { [dato]: 30 }, "2020-01-01", "2022-01-01", { ...enElKm0, ...mas }),
    version("2", { [dato]: 60 }, "2022-01-01", null, { ...enElKm0, ...mas }),
  ];
  const mal = { versionId: "2", caso: "mal-cargado" } as const;

  for (const [capa, dato] of [
    ["velocidad", "kmPorHora"],
    ["carga-por-eje", "toneladas"],
  ] as const) {
    it(`REQ-RED-010: ${capa}: extender como «mal cargado» un segmento que ya tenía una suba pide el acto`, () => {
      for (const versionId of ["1", "2"]) {
        expect(decidir(conSuba(dato), { ...mal, versionId, kmHasta: 200 }, capa).exigeActo).toContain("5.2");
      }
      expect(decidir(conSuba(dato), { ...mal, kmDesde: 200, kmHasta: 0 }, capa).exigeActo).toContain("5.2");
    });

    it(`REQ-RED-010: ${capa}: cambiarlo de vía también`, () => {
      for (const [de, a] of [
        ["ascendente", "unica"],
        ["ascendente", "descendente"],
        ["unica", "ascendente"],
      ] as const) {
        expect(decidir(conSuba(dato, { via: de }), { ...mal, via: a }, capa).exigeActo, `${de} a ${a}`).toContain(
          "5.2",
        );
      }
    });

    it(`REQ-RED-010: ${capa}: achicarlo, o dar vuelta sus km, no lo pide; extender uno que nunca subió, tampoco`, () => {
      expect(decidir(conSuba(dato), { ...mal, kmHasta: 0.5 }, capa).exigeActo).toBeNull();
      expect(decidir(conSuba(dato), { ...mal, kmDesde: 1, kmHasta: 0 }, capa).exigeActo).toBeNull();
      const sinSuba = [
        [version("2", { [dato]: 30 }, "2020-01-01", null, enElKm0)],
        // Bajó, que no es subir.
        [
          version("1", { [dato]: 60 }, "2020-01-01", "2022-01-01", enElKm0),
          version("2", { [dato]: 30 }, "2022-01-01", null, enElKm0),
        ],
      ];
      for (const versiones of sinSuba) {
        expect(decidir(versiones, { ...mal, kmHasta: 200 }, capa).exigeActo).toBeNull();
        expect(decidir(versiones, { ...mal, via: "ascendente" }, capa).exigeActo).toBeNull();
      }
    });
  }

  it("REQ-RED-010: también si la suba entró corrigiendo un valor mal cargado y ya no se ve entre lo que vale", () => {
    const vale = version("2", { kmPorHora: 60 }, "2020-01-01", null, enElKm0);
    const dijo = (kmPorHora: number, desde = "2020-01-01", hasta: string | null = null) => ({
      ...enElKm0,
      via: "unica" as const,
      valor: { kmPorHora },
      desde,
      hasta,
      descartada: false,
    });
    const acto = (...dicho: ReturnType<typeof dijo>[]) =>
      decidirCorreccionDeSegmento([vale], { ...mal, kmHasta: 200 }, { capa: "velocidad", linea: "urquiza" }, dicho)
        .exigeActo;
    // Se cargaron 30 y con un acto se corrigió a 60; y lo mismo si después se bajó un poco.
    expect(acto(dijo(30), dijo(60))).toContain("5.2");
    expect(acto(dijo(30), dijo(70), dijo(60))).toContain("5.2");
    // Se cargaron 70 y se bajó a 60: nunca subió.
    expect(acto(dijo(70), dijo(60))).toBeNull();
    // Se bajó a 30 desde 2022 y eso se reemplazó por algo menor: tampoco subió.
    expect(acto(dijo(60, "2020-01-01", "2022-01-01"), dijo(30, "2022-01-01"), dijo(20, "2022-01-01"))).toBeNull();
  });

  describe("la suba repartida en dos segmentos", () => {
    const EN = { kmDesde: 1, kmHasta: 2, via: "ascendente" as Via };
    const dijo = (kmPorHora: number, mas: object = {}) => ({
      ...EN,
      valor: { kmPorHora },
      desde: "2020-01-01",
      hasta: null as string | null,
      descartada: false,
      ajeno: false,
      ...mas,
    });
    const otro = (mas: object = {}) => dijo(30, { kmDesde: 0, ajeno: true, ...mas });
    const conDicho = (dato: object, ...dicho: ReturnType<typeof dijo>[]) =>
      decidirCorreccionDeSegmento(
        [version("2", { kmPorHora: 60 }, "2020-01-01", null, EN)],
        { ...mal, ...dato },
        { capa: "velocidad", linea: "urquiza" },
        dicho,
      ).exigeActo;

    it("REQ-RED-010: extender o cambiar de vía el que ocupó, con más, los km de otro pide el acto", () => {
      for (const dato of [{ kmHasta: 200 }, { via: "unica" }, { via: "descendente" }] as const) {
        const que = JSON.stringify(dato);
        expect(conDicho(dato, otro(), otro({ kmHasta: 1 }), dijo(60)), que).toContain("trae una suba");
        expect(conDicho(dato, otro({ via: "unica" }), dijo(60)), que).toContain("trae una suba");
        // El otro regía hasta el día en que empezó este.
        expect(conDicho(dato, otro({ desde: "2019-01-01", hasta: "2020-01-01" }), dijo(60)), que).toContain("5.2");
      }
      expect(conDicho({ kmHasta: 1.5 }, otro(), dijo(60))).toBeNull();
    });

    it("REQ-RED-010: si el otro no decía menos antes en esos mismos km, esa vía y esos días, no lo pide", () => {
      for (const dato of [{ kmHasta: 200 }, { via: "unica" }] as const) {
        const que = JSON.stringify(dato);
        // El vecino, con el que solo comparte el extremo.
        expect(conDicho(dato, otro({ kmHasta: 1 }), dijo(60)), que).toBeNull();
        expect(conDicho(dato, otro({ via: "descendente" }), dijo(60)), que).toBeNull();
        expect(conDicho(dato, otro({ valor: { kmPorHora: 60 } }), dijo(60)), que).toBeNull();
        // Subió el otro, en sus km.
        const vecino = (kmPorHora: number) => otro({ kmHasta: 1, valor: { kmPorHora } });
        expect(conDicho(dato, vecino(30), vecino(45), dijo(60)), que).toBeNull();
        // Se cargó después de que este dejó de decirlo ahí: el otro bajó esos km.
        expect(conDicho(dato, dijo(60, { kmHasta: 3 }), otro({ kmDesde: 2, kmHasta: 3 })), que).toBeNull();
        // Empieza cuando lo que dijo este ya había terminado.
        const despues = otro({ desde: "2022-01-01" });
        expect(conDicho(dato, despues, dijo(60, { hasta: "2022-01-01" })), que).toBeNull();
      }
    });
  });
});

describe("los datos de cada capa", () => {
  it("REQ-RED-008: un dato que la capa no tiene, o que el listado de la línea no imprime, se rechaza (422)", () => {
    for (const [capa, linea, valor] of [
      ["clase", "urquiza", { actal: "II" }],
      ["velocidad", "urquiza", { kmPorHora: 30, toneladas: 20 }],
      ["superestructura", "urquiza", { fijaciones: "Clavo" }],
      ["superestructura", "belgrano", { conservacion: "Bueno" }],
      ["superestructura", "mitre", { balasto: "Piedra" }],
      ["superestructura", "urquiza", { constructor: "x" }],
    ] as const) {
      expect(errorDe(() => exigirDatosDeLaCapa(capa, linea, valor)).estado, `${capa} ${linea}`).toBe(422);
    }
    exigirDatosDeLaCapa("superestructura", "belgrano", { fijaciones: "Clavo" });
  });

  it("REQ-RED-011: al cargar a mano, lo que imprime el listado de la línea y no vino queda «sin dato»", () => {
    const valor = conLosQueFaltan("urquiza", { balasto: "Piedra" });
    expect(valor.balasto).toBe("Piedra");
    expect(valor.conservacion).toEqual({ sinDato: true, texto: "" });
    expect(valor).not.toHaveProperty("fijaciones");
  });
});

describe("kmFueraDelRamal", () => {
  it("REQ-RED-008: da la progresiva que no cae en ningún tramo; un extremo vale y un hueco en el medio no molesta", () => {
    const tramos = [
      { kmDesde: 0, kmHasta: 10 },
      { kmDesde: 30, kmHasta: 20 },
    ];
    expect(kmFueraDelRamal(tramos, { kmDesde: 0, kmHasta: 30 })).toBeUndefined();
    expect(kmFueraDelRamal(tramos, { kmDesde: 5, kmHasta: 15 })).toBe(15);
    expect(kmFueraDelRamal(tramos, { kmDesde: 30.001, kmHasta: 25 })).toBe(30.001);
    expect(kmFueraDelRamal([], { kmDesde: 0, kmHasta: 1 })).toBe(0);
  });
});

describe("kmSinDatoDeCapa", () => {
  const tramos = [{ ramal: "uc", kmDesde: 0, kmHasta: 100 }];
  const segmento = (kmDesde: number, kmHasta: number, via: Via = "unica", sirve = true) => ({
    ramal: "uc",
    via,
    kmDesde,
    kmHasta,
    sirve,
  });
  const km = (...segmentos: ReturnType<typeof segmento>[]) => kmSinDatoDeCapa(tramos, segmentos, (s) => s.sirve);

  it("REQ-RED-022: suma los km sin segmento y los del segmento que no trae el dato", () => {
    expect(km()).toBe(100);
    expect(km(segmento(0, 100))).toBe(0);
    expect(km(segmento(20, 50))).toBe(70);
    expect(km(segmento(100, 40), segmento(0, 40, "unica", false))).toBe(40);
    expect(km(segmento(-10, 10), segmento(90, 120))).toBe(80);
    expect(kmSinDatoDeCapa(tramos, [{ ...segmento(0, 100), ramal: "u2" }])).toBe(100);
  });

  it("REQ-RED-022: en doble vía cada vía cuenta sus km", () => {
    expect(km(segmento(0, 100, "ascendente"))).toBe(100);
    expect(km(segmento(0, 100, "ascendente"), segmento(100, 0, "descendente"))).toBe(0);
    expect(km(segmento(0, 100, "ascendente"), segmento(100, 60, "descendente"))).toBe(60);
    expect(km(segmento(0, 100, "ascendente", false), segmento(100, 0, "descendente", false))).toBe(200);
  });
});
