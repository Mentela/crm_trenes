// Qué extremo de un segmento es cada uno después de correr un tramo, y qué km se publican (T1-517; REQ-RED-003, REQ-RED-008
// a REQ-RED-010), por la ruta y con `crm_app`. El número de un extremo cambia con el tramo; el punto de la vía, no: si se
// confunden, una corrección le llega a la punta equivocada los días de antes y un acta la congela (contrato 5.4.2 y 9.6.7).
// HOY es 2026-06-15.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { desafectarTramo } from "../aplicacion/desafectacion.ts";
import { registrarTramo } from "../aplicacion/tramos.ts";
import { HOY, importacion } from "./entorno.test-utils.ts";
import {
  ACTO,
  ANEXO_III,
  type Capa,
  CORRIGE,
  crearEntornoDeNumeraciones,
  DESDE,
  type EntornoDeNumeraciones,
  motivo,
  PARTE,
  PROGRESIVAS,
  SEGMENTOS,
} from "./entornoDeNumeraciones.test-utils.ts";

const FEBRERO = "2026-02-15";
const MARZO = "2026-03-01";
const VISPERA = "2026-04-30";
const DIA = "2026-05-01";
const JUNIO = "2026-06-01";
const mal = { caso: "mal-cargado", motivo };

const UNO = [[10, 20]] as const;
const DOS = [
  [10, 20],
  [20, 30],
] as const;
/** El último no tiene nada encima: correrlo no mueve a los demás. */
const DOS_Y_LEJANO = [...DOS, [60, 70]] as const;
const CON_HUECO = [
  [0, 10],
  [20, 30],
  [60, 70],
] as const;
const RAMALES: Record<string, readonly (readonly [number, number])[]> = {
  "cruza-hasta": DOS,
  "cruza-desde": DOS,
  "cruza-los-dos": DOS,
  "cruza-hasta-mudado": DOS,
  "cruza-desde-mudado": DOS,
  "cruza-los-dos-mudado": DOS,
  "cruza-y-extiende": DOS,
  "respaldo-invertido": UNO,
  "entero-y-parte": UNO,
  "extiende-lo-que-ya-tenia": DOS,
  "sin-nada-de-antes": UNO,
  publicado: UNO,
  "publicado-invertido": UNO,
  "publicado-sin-correr": UNO,
  "cortes-publicados": UNO,
  "cortes-sin-correr": UNO,
  reincorporado: UNO,
  "reincorporado-y-partido": UNO,
  "reincorporado-ya-corrido": UNO,
  ...Object.fromEntries(
    ["sin-correr", "corrido"].flatMap((r) => [
      [`comparte-el-desde-${r}`, DOS_Y_LEJANO],
      [`comparte-el-desde-y-pasa-${r}`, DOS_Y_LEJANO],
      [`comparte-el-hasta-${r}`, DOS_Y_LEJANO],
      [`salta-para-atras-${r}`, CON_HUECO],
      [`salta-para-adelante-${r}`, CON_HUECO],
    ]),
  ),
  "comparte-con-la-del-medio": [
    [0, 10],
    [10, 20],
  ],
  "salta-invertido": [
    [0, 10],
    [12, 22],
  ],
  "salta-invertido-pegado": [
    [0, 10],
    [10, 20],
  ],
  "extiende-la-otra-punta": [
    [5, 20],
    [20, 30],
  ],
  ...Object.fromEntries(
    ["entero-hasta", "entero-desde", "medio-y-entero", "cambio-despues-del-422"].map((r) => [r, [[0, 20]]] as const),
  ),
  "separados-y-despues-juntos": [
    [0, 10],
    [20, 30],
  ],
  ...Object.fromEntries(
    ["hueco-clase", "hueco-velocidad", "hueco-partido", "hueco-ya-corrido"].map((r) => [
      r,
      [
        [0, 10],
        [20, 30],
        [60, 70],
      ],
    ]),
  ),
  "pasa-al-de-al-lado": [
    [0, 10],
    [10, 20],
  ],
  "cambio-desde-el-primer-dia": [[0, 20]],
  "cambio-en-dos-pasos": [[0, 20]],
  "menor-ya-corregida": UNO,
  "menor-ya-corregida-invertido": UNO,
  "menor-llevada-a-otro-lado": UNO,
};

let e: EntornoDeNumeraciones;
beforeAll(async () => {
  e = await crearEntornoDeNumeraciones(RAMALES);
});
afterAll(() => e?.cerrar());

const km = async (ramal: string, capa: Capa, dia: string) => (await e.dice(ramal, capa, dia)).map(([a, b]) => [a, b]);

/** Del 10 al 30 desde enero y del 10 al 20 desde marzo; en mayo el primer tramo se invierte en el lugar. */
async function cruzabaHastaMarzo(ramal: string, capa: Capa) {
  const s = await e.escribir(SEGMENTOS, e.alta(ramal, capa, [10, 30]));
  await e.escribir(CORRIGE, {
    ...{ versionId: s.versionId, caso: "cambio", vigenteDesde: MARZO, kmHasta: 20, motivo },
    ...ACTO,
  });
}

describe("un segmento que antes cruzaba a otro tramo", () => {
  const enero = [10, 30];
  it.each([
    // El 20 de hoy es el 10 de antes: ahí empezaba también la versión de enero.
    { r: "cruza-hasta", pedido: { kmHasta: 18 }, leLlega: true, marzo: [12, 20], hoy: [10, 18] },
    // El 10 de hoy es el 20 de antes: la de enero no terminaba ahí.
    { r: "cruza-desde", pedido: { kmDesde: 12 }, leLlega: false, marzo: [10, 18], hoy: [12, 20] },
    { r: "cruza-los-dos", pedido: { kmDesde: 12, kmHasta: 18 }, leLlega: true, marzo: [12, 18], hoy: [12, 18] },
  ])(
    "REQ-RED-009 y REQ-RED-010: $r, con el tramo invertido, un extremo donde terminaba otra versión se corrige sin tocarla",
    async ({ r, pedido, leLlega, marzo, hoy }) => {
      for (const [ramal, mudado] of [
        [r, false],
        [`${r}-mudado`, true],
      ] as const) {
        for (const capa of ["clase", "velocidad"] as const) await cruzabaHastaMarzo(ramal, capa);
        await e.correr(ramal, 10, [20, 10], DIA);
        if (mudado) await e.correr(ramal, 20, [0, 10], DIA);
        for (const capa of ["clase", "velocidad"] as const) {
          if (leLlega) {
            const { mensaje } = await e.rechazarYSeguir(ramal, capa, HOY, { ...mal, ...pedido });
            expect(mensaje).toContain(`la que rige desde el ${DESDE} hasta el ${MARZO}, del km 10 al 30`);
          } else {
            const { versionId } = await e.en(ramal, capa, 15);
            await e.escribir(CORRIGE, { versionId, ...mal, ...pedido, ...ACTO });
          }
          expect(await km(ramal, capa, FEBRERO), `${ramal} ${capa} enero`).toEqual([enero]);
          expect(await km(ramal, capa, VISPERA), `${ramal} ${capa} marzo`).toEqual([marzo]);
          expect(await km(ramal, capa, HOY), `${ramal} ${capa} hoy`).toEqual([hoy]);
        }
        await e.sinNadaSuelto(ramal);
      }
    },
  );

  it("REQ-RED-033: el dato corregido de los días de antes queda respaldado por la corrección, y el otro extremo no", async () => {
    const r = "respaldo-invertido";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], DIA);
    // El km que se corrige hoy como `kmHasta` es el `kmDesde` de enero.
    await e.escribir(CORRIGE, { versionId: await e.versionDel(r, "velocidad", HOY), ...mal, kmHasta: 18 });
    const [deEnero] = await e.segmentos(r, FEBRERO, "velocidad");
    expect(deEnero).toMatchObject({ kmDesde: 12, kmHasta: 20 });
    const respaldo = (campo: string) => deEnero?.respaldos.find((x) => x.campos.includes(campo));
    expect(respaldo("kmDesde")).toMatchObject({ fundamento: motivo });
    expect(respaldo("kmHasta")).toMatchObject({ fundamento: "Listado de velocidad" });
  });

  it("REQ-RED-010: extender el extremo que comparten no cambia la de enero, y conserva el resto", async () => {
    const r = "cruza-y-extiende";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [12, 30]));
    const cambio = { caso: "cambio", vigenteDesde: MARZO, kmHasta: 20, motivo, ...ACTO };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
    await e.correr(r, 10, [20, 10], DIA);
    // El 18 de hoy es el 12 de antes.
    const { kmDesde } = await e.en(r, "velocidad", 15);
    const campo = kmDesde === 18 ? "kmDesde" : "kmHasta";
    await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, [campo]: 20 });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[12, 30]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[10, 20]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[10, 20]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-010: con dos versiones que terminan en el mismo punto y el tramo invertido, se corrige una sola", async () => {
    const r = "entero-y-parte";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 15]));
    const cambio = { caso: "cambio", vigenteDesde: MARZO, kmHasta: 20, motivo, ...ACTO };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
    await e.correr(r, 10, [20, 10], DIA);
    // Hoy va del 10 al 20 y el 20 es el 10 de antes, donde empezaban las dos.
    await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmHasta: 19 });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[10, 15]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[11, 20]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[10, 19]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008: extenderlo a la vía que la de enero ya tenía no la cambia, y conserva su respaldo", async () => {
    const r = "extiende-lo-que-ya-tenia";
    await cruzabaHastaMarzo(r, "velocidad");
    await e.correr(r, 10, [20, 10], DIA);
    const { versionId } = await e.en(r, "velocidad", 15);
    const { kmPorNumeracion } = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 25, ...ACTO });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[10, 30]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[10, 25]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[10, 25]]);
    expect((await e.segmentos(r, FEBRERO, "velocidad"))[0]?.respaldos).toHaveLength(1);
    expect(kmPorNumeracion).toEqual([
      { campo: "kmHasta", anterior: 20, valor: 25, vigenteDesde: MARZO, vigenteHasta: null },
    ]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008: si los días de antes se quedarían sin vía, 422 con los km de esos días, y no se guarda nada", async () => {
    const r = "sin-nada-de-antes";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 12]));
    const cambio = { caso: "cambio", vigenteDesde: MARZO, kmHasta: 20, motivo, ...ACTO };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
    await e.correr(r, 10, [20, 10], DIA);
    const { versionId } = await e.en(r, "velocidad", 15);
    // El 15 de hoy es el 15 de antes: la de enero, del 10 al 12, estaba toda en lo que se saca.
    const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, kmHasta: 15 });
    expect(errores[0]).toMatchObject({ campo: "kmHasta" });
    const { mensaje } = await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmHasta: 15 });
    expect(mensaje).toContain("con los km de ese día: del 15 al 20");
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[10, 12]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[15, 20]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[10, 15]]);
  });
});

describe("corregir los dos extremos a la vez", () => {
  /** Las versiones, una por mes desde enero: cada una con los km y la velocidad que dice. */
  async function cargar(ramal: string, versiones: readonly (readonly [number, number, number?])[]) {
    const dias = [DESDE, FEBRERO, MARZO];
    const [desde, hasta] = versiones[0] as readonly [number, number, number?];
    await e.escribir(SEGMENTOS, e.alta(ramal, "velocidad", [desde, hasta]));
    for (const [i, [kmDesde, kmHasta, kmPorHora = 30]] of versiones.slice(1).entries()) {
      const vigenteDesde = dias[i + 1] as string;
      const [s] = await e.segmentos(ramal, vigenteDesde, "velocidad");
      const cambio = { caso: "cambio", vigenteDesde, kmDesde, kmHasta, valor: { kmPorHora }, motivo, ...ACTO };
      await e.escribir(CORRIGE, { versionId: s?.versionId, ...cambio });
    }
  }
  async function corregir(ramal: string, [kmDesde, kmHasta]: readonly [number, number]) {
    const [s] = await e.segmentos(ramal, HOY, "velocidad");
    return e.escribir(CORRIGE, { versionId: s?.versionId, ...mal, kmDesde, kmHasta, ...ACTO });
  }

  describe.each([["sin-correr"], ["corrido"]])("%s", (como) => {
    it.each([
      ["comparte-el-desde", [10, 20], [10, 15], [16, 18], [16, 20]],
      ["comparte-el-desde-y-pasa", [10, 30], [10, 20], [25, 28], [25, 30]],
      ["comparte-el-hasta", [10, 30], [20, 30], [12, 15], [10, 15]],
    ] as const)(
      "REQ-RED-010: %s, a la versión de antes le llega solo el extremo que comparte",
      async (caso, enero, marzo, pedido, queda) => {
        const r = `${caso}-${como}`;
        await cargar(r, [enero, marzo]);
        if (como === "corrido") await e.correr(r, 60, [80, 90], DIA);
        await corregir(r, pedido);
        expect(await km(r, "velocidad", DESDE)).toEqual([queda]);
        expect(await km(r, "velocidad", HOY)).toEqual([pedido]);
        await e.sinNadaSuelto(r);
      },
    );

    it.each([
      ["salta-para-atras", [20, 25], [2, 5]],
      ["salta-para-adelante", [5, 10], [22, 25]],
    ] as const)(
      "REQ-RED-010: %s, un segmento con dos versiones se lleva entero al otro lado de un hueco",
      async (caso, eran, pedido) => {
        const r = `${caso}-${como}`;
        await cargar(r, [eran, [eran[0], eran[1], 25]]);
        if (como === "corrido") await e.correr(r, 60, [80, 90], DIA);
        await corregir(r, pedido);
        for (const dia of [DESDE, VISPERA, HOY]) expect(await km(r, "velocidad", dia), dia).toEqual([pedido]);
        await e.sinNadaSuelto(r);
      },
    );
  });

  it("REQ-RED-003 y REQ-RED-010: con los dos tramos corridos, la del medio comparte solo el hasta", async () => {
    const r = "comparte-con-la-del-medio";
    await cargar(r, [
      [10, 17],
      [10, 20],
      [18, 20],
    ]);
    // Primero el segundo: si no, quedaría encimado.
    await e.correr(r, 10, [110, 120], DIA);
    await e.correr(r, 0, [100, 110], DIA);
    await corregir(r, [104, 114]);
    expect(await km(r, "velocidad", DESDE)).toEqual([[10, 17]]);
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[10, 14]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[4, 14]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[104, 114]]);
    await e.sinNadaSuelto(r);
  });

  it.each([["salta-invertido"], ["salta-invertido-pegado"]])(
    "REQ-RED-003 y REQ-RED-010: %s, del tramo que se invirtió al otro, sin cambiar la versión de antes",
    async (r) => {
      await cargar(r, [
        [6, 10],
        [6, 10, 25],
      ]);
      await e.correr(r, 0, [110, 100], DIA);
      const { ultima } = await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmDesde: 18, kmHasta: 12 });
      const kmPorNumeracion = ultima?.kmPorNumeracion;
      expect(await km(r, "velocidad", DESDE)).toEqual([[6, 10]]);
      for (const dia of [FEBRERO, VISPERA, HOY]) expect(await km(r, "velocidad", dia), dia).toEqual([[12, 18]]);
      // El 104 de hoy es el 6 de antes, y pasa a ser el 18.
      expect(kmPorNumeracion).toEqual([
        { campo: "kmDesde", anterior: 6, valor: 18, vigenteDesde: FEBRERO, vigenteHasta: DIA },
        { campo: "kmDesde", anterior: 104, valor: 18, vigenteDesde: DIA, vigenteHasta: null },
        { campo: "kmHasta", anterior: 10, valor: 12, vigenteDesde: FEBRERO, vigenteHasta: DIA },
        { campo: "kmHasta", anterior: 100, valor: 12, vigenteDesde: DIA, vigenteHasta: null },
      ]);
      await e.sinNadaSuelto(r);
    },
  );

  it("REQ-RED-003: extender al otro tramo uno invertido no cambia la que terminaba en el borde", async () => {
    const r = "extiende-la-otra-punta";
    await cargar(r, [
      [7, 20],
      [5, 20],
    ]);
    await e.correr(r, 5, [20, 5], DIA);
    // Hoy el segmento va del 5 al 20, y el 20 toca al otro tramo; antes lo tocaba el otro extremo, que enero comparte.
    const [s] = await e.segmentos(r, HOY, "velocidad");
    expect([s?.kmDesde, s?.kmHasta].sort()).toEqual([20, 5]);
    await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, kmDesde: 5, kmHasta: 25 });
    expect(await km(r, "velocidad", DESDE)).toEqual([[7, 20]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[5, 25]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[5, 25]]);
    await e.sinNadaSuelto(r);
  });
});

describe("un segmento de tramo entero, o justo en el medio, que al invertirlo conserva los km", () => {
  /** Una versión desde enero y otra desde `dia`, y después el tramo invertido en el lugar. */
  async function cargarEInvertir(
    ramal: string,
    [antes, despues]: readonly [readonly [number, number], readonly [number, number]],
    dia = JUNIO,
  ) {
    const s = await e.escribir(SEGMENTOS, e.alta(ramal, "velocidad", antes));
    const [kmDesde, kmHasta] = despues;
    const cambio = { caso: "cambio", vigenteDesde: dia, kmDesde, kmHasta, motivo, ...ACTO };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
    await e.correr(ramal, 0, [20, 0], DIA);
  }

  it.each([
    // El 1 de hoy es el 19 de antes, y la de enero terminaba en el 20: es el mismo extremo.
    ["entero-hasta", [5, 20], [15, 0], { kmHasta: 1 }, [1, 15]],
    // El 18 de hoy es el 2 de antes.
    ["entero-desde", [0, 5], [20, 15], { kmDesde: 18 }, [15, 18]],
  ] as const)(
    "REQ-RED-003 y REQ-RED-010: %s, corregir la versión que sigue no cambia la de tramo entero, antes ni después de invertirlo",
    async (r, desdeJunio, corrida, pedido, junio) => {
      await cargarEInvertir(r, [[0, 20], desdeJunio]);
      const [s] = await e.segmentos(r, HOY, "velocidad");
      expect([s?.kmDesde, s?.kmHasta]).toEqual(corrida);
      const { mensaje } = await e.rechazarYSeguir(r, "velocidad", HOY, { ...mal, ...pedido });
      expect(mensaje).toContain(`la que rige desde el ${DESDE} hasta el ${JUNIO}, del km 0 al 20`);
      for (const dia of [DESDE, VISPERA, DIA]) expect(await km(r, "velocidad", dia), dia).toEqual([[0, 20]]);
      expect(await km(r, "velocidad", HOY)).toEqual([junio]);
      await e.sinNadaSuelto(r);
    },
  );

  it("REQ-RED-010: un «cambio» de antes de invertirlo no cambia la versión que sigue, aunque compartan un extremo", async () => {
    const r = "medio-y-entero";
    // Desde junio, del 1 al 5 en los km de antes: hoy, del 19 al 15.
    await cargarEInvertir(r, [
      [1, 19],
      [1, 5],
    ]);
    expect(await km(r, "velocidad", HOY)).toEqual([[15, 19]]);
    const cambio = { caso: "cambio", vigenteDesde: MARZO, kmDesde: 0, kmHasta: 9 };
    const { mensaje } = await e.rechazarYSeguir(r, "velocidad", MARZO, cambio);
    expect(mensaje).toContain(`la que rige desde el ${JUNIO}, del km 19 al 15`);
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[1, 19]]);
    expect(await km(r, "velocidad", VISPERA)).toEqual([[0, 9]]);
    expect(await km(r, "velocidad", DIA)).toEqual([[11, 20]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[15, 19]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008: si a los días de antes no les quedaría vía, 422 que dice desde qué día va como «cambio», y así se guarda", async () => {
    const r = "cambio-despues-del-422";
    await cargarEInvertir(
      r,
      [
        [0, 5],
        [0, 20],
      ],
      MARZO,
    );
    const [s] = await e.segmentos(r, HOY, "velocidad");
    // El 12 de hoy es el 8 de antes: hasta marzo el segmento terminaba en el 5.
    const { errores } = await e.rechazar(422, CORRIGE, { versionId: s?.versionId, ...mal, kmHasta: 12 });
    expect(errores[0].mensaje).toContain(`va como «cambio», desde el ${MARZO} y con los km de ese día: del 8 al 20`);
    await e.escribir(CORRIGE, {
      ...{ versionId: s?.versionId, caso: "cambio", vigenteDesde: MARZO, kmDesde: 8, kmHasta: 20, motivo },
    });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[0, 5]]);
    for (const dia of [MARZO, VISPERA]) expect(await km(r, "velocidad", dia), dia).toEqual([[8, 20]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[0, 12]]);
    await e.sinNadaSuelto(r);
  });
});

it("REQ-RED-003 y REQ-RED-010: pasar una versión a un tramo que antes estaba separado no le agrega km a la que sigue", async () => {
  const r = "separados-y-despues-juntos";
  const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [0, 5]));
  const cambio = { caso: "cambio", vigenteDesde: JUNIO, kmHasta: 7, motivo, ...ACTO };
  await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
  await e.correr(r, 0, [20, 10], DIA);
  expect(await km(r, "velocidad", DIA)).toEqual([[15, 20]]);
  expect(await km(r, "velocidad", HOY)).toEqual([[13, 20]]);
  const [antesDeCorrer] = await e.segmentos(r, VISPERA, "velocidad");
  expect(antesDeCorrer).toMatchObject({ kmDesde: 0, kmHasta: 5, vigenteHasta: DIA });
  await e.escribir(CORRIGE, { versionId: antesDeCorrer?.versionId, ...mal, kmHasta: 24, ...ACTO });
  expect(await km(r, "velocidad", VISPERA)).toEqual([[0, 24]]);
  expect(await km(r, "velocidad", DIA)).toEqual([[10, 24]]);
  expect(await km(r, "velocidad", HOY)).toEqual([[13, 20]]);
});

describe("un segmento que cruza el hueco entre dos tramos", () => {
  it.each([["clase"], ["velocidad"]] as const)(
    "REQ-RED-003 y REQ-RED-008: correr el tramo de arriba lo parte donde empieza ese tramo (%s)",
    async (capa) => {
      const r = `hueco-${capa}`;
      await e.escribir(SEGMENTOS, e.alta(r, capa, [5, 25]));
      await e.correr(r, 20, [30, 20], DIA);
      expect(await km(r, capa, VISPERA)).toEqual([
        [5, 20],
        [20, 25],
      ]);
      expect(await km(r, capa, HOY)).toEqual([
        [5, 20],
        [25, 30],
      ]);
    },
  );

  it("REQ-RED-009: partirlo en un borde del hueco lo corta en el km que se pidió, también con otro tramo ya corrido", async () => {
    for (const corrido of [false, true]) {
      const r = corrido ? "hueco-ya-corrido" : "hueco-partido";
      const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [5, 25]));
      if (corrido) await e.correr(r, 60, [70, 60], DIA);
      const partido = await e.escribir(PARTE, { versionId: s.versionId, km: 20, motivo });
      expect(partido).not.toHaveProperty("cortes");
      for (const dia of [DESDE, HOY]) {
        expect(await km(r, "clase", dia), `${r} ${dia}`).toEqual([
          [5, 20],
          [20, 25],
        ]);
      }
    }
  });
});

it("REQ-RED-009: pasar al tramo de al lado con los dos extremos no deja atrás en silencio a la de antes: 422, y los pasos no le agregan km", async () => {
  const r = "pasa-al-de-al-lado";
  const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [0, 10]));
  const cambio = { caso: "cambio", vigenteDesde: JUNIO, kmHasta: 9, motivo, ...ACTO };
  await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
  await e.correr(r, "0 a 10", [10, 0], DIA);
  const [b] = await e.segmentos(r, HOY, "clase");
  expect([b?.kmDesde, b?.kmHasta]).toEqual([10, 1]);
  // Es la vía del 0 al 12 de antes, y ahí solo cambia el 9. Pero en junio se pide correr el 10 al 12, y la de antes también
  // termina en el 10 (T1-556).
  const pedido = { ...mal, kmDesde: 12, kmHasta: 0 };
  const { mensaje, ultima } = await e.rechazarYSeguir(r, "clase", HOY, pedido);
  expect(mensaje).toContain(
    `otra versión del segmento: la que rige desde el ${DESDE} hasta el ${JUNIO}, del km 0 al 10`,
  );
  expect(ultima.corregidos).toMatchObject([
    { campo: "kmDesde", valor: 0 },
    { campo: "kmHasta", valor: 12 },
  ]);
  expect(await km(r, "clase", VISPERA)).toEqual([[0, 10]]);
  expect(await km(r, "clase", DIA)).toEqual([[0, 10]]);
  expect(await km(r, "clase", HOY)).toEqual([[0, 12]]);
  await e.sinNadaSuelto(r);
});

describe("el 422 que manda a «cambio» dice con qué se arregla", () => {
  /** Una versión hasta marzo y otra de tramo entero, que después se corre invertido. */
  async function cargarYCorrer(r: string, antes: readonly [number, number], despues: readonly [number, number]) {
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", antes));
    const [kmDesde, kmHasta] = despues;
    const cambio = { caso: "cambio", vigenteDesde: MARZO, kmDesde, kmHasta, motivo, ...ACTO };
    await e.escribir(CORRIGE, { versionId: s.versionId, ...cambio });
    await e.correr(r, 0, [40, 20], DIA);
  }

  it("REQ-RED-008 y REQ-RED-033: desde el primer día de la versión, con los km de ese día, y no queda ningún día mal", async () => {
    const r = "cambio-desde-el-primer-dia";
    await cargarYCorrer(r, [0, 5], [0, 20]);
    const [hoy] = await e.segmentos(r, HOY, "velocidad");
    expect([hoy?.kmDesde, hoy?.kmHasta]).toEqual([40, 20]);
    const { errores } = await e.rechazar(422, CORRIGE, { versionId: hoy?.versionId, ...mal, kmDesde: 32 });
    expect(errores[0].mensaje).toContain(`va como «cambio», desde el ${MARZO} y con los km de ese día: del 8 al 20`);
    const [deMarzo] = await e.segmentos(r, MARZO, "velocidad");
    await e.escribir(CORRIGE, {
      ...{ versionId: deMarzo?.versionId, caso: "cambio", vigenteDesde: MARZO, kmDesde: 8, kmHasta: 20, motivo },
    });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[0, 5]]);
    for (const dia of [MARZO, VISPERA]) expect(await km(r, "velocidad", dia), dia).toEqual([[8, 20]]);
    for (const dia of [DIA, HOY]) expect(await km(r, "velocidad", dia), dia).toEqual([[20, 32]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-008 y REQ-RED-033: si la de antes comparte un solo extremo, el otro va aparte como «mal-cargado»", async () => {
    const r = "cambio-en-dos-pasos";
    await cargarYCorrer(r, [0, 5], [0, 18]);
    const [hoy] = await e.segmentos(r, HOY, "velocidad");
    expect([hoy?.kmDesde, hoy?.kmHasta]).toEqual([40, 22]);
    const pedido = { versionId: hoy?.versionId, ...mal, kmDesde: 32, kmHasta: 24 };
    const { errores } = await e.rechazar(422, CORRIGE, pedido);
    expect(errores[0].mensaje).toContain(
      `va como «cambio», desde el ${MARZO} y con los km de ese día: del 8 al 18, y después, como «mal-cargado», del 8 al 16`,
    );
    const paso = async (mas: object) => {
      const [s] = await e.segmentos(r, MARZO, "velocidad");
      await e.escribir(CORRIGE, { versionId: s?.versionId, motivo, ...mas });
    };
    await paso({ caso: "cambio", vigenteDesde: MARZO, kmDesde: 8, kmHasta: 18 });
    // La de marzo ya terminó: sus km se piden en la numeración de sus últimos días, que es la de antes de correr.
    await paso({ caso: "mal-cargado", kmDesde: 8, kmHasta: 16 });
    expect(await km(r, "velocidad", FEBRERO)).toEqual([[0, 5]]);
    expect(await km(r, "velocidad", MARZO)).toEqual([[8, 16]]);
    expect(await km(r, "velocidad", HOY)).toEqual([[24, 32]]);
  });
});

describe("el valor menor que se había cargado antes de correr el tramo cuenta en la vía en que se cargó", () => {
  /** Un valor menor corregido antes de registrar el corrimiento, pero que empezaba después de su fecha. */
  async function cargarMenor(r: string, eran: readonly [number, number], van: readonly [number, number]) {
    const menor = { vigenteDesde: JUNIO, valor: { kmPorHora: 20 } };
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", eran, menor));
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, kmDesde: van[0], kmHasta: van[1], ...ACTO });
  }

  it.each([
    ["menor-ya-corregida", [110, 120], 113, 116],
    ["menor-ya-corregida-invertido", [20, 10], 17, 14],
  ] as const)(
    "REQ-RED-010: %s, extender el que lo subió pide el acto (anexo IV 5.2)",
    async (r, corrido, km1, kmHasta) => {
      await cargarMenor(r, [12, 14], [18, 19]);
      await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [12, 14], ACTO));
      await e.correr(r, 10, corrido, DIA);
      const { versionId } = await e.en(r, "velocidad", km1 - 0.5);
      const antes = await e.asentados();
      const { errores } = await e.rechazar(422, CORRIGE, { versionId, ...mal, kmHasta });
      expect(errores[0]).toMatchObject({ campo: "acto" });
      expect(await e.asentados()).toEqual(antes);
      await e.escribir(CORRIGE, { versionId, ...mal, kmHasta, ...ACTO });
    },
  );

  it("REQ-RED-010: y si nunca estuvo en la vía de este segmento, no lo pide", async () => {
    const r = "menor-llevada-a-otro-lado";
    await cargarMenor(r, [12, 13], [19, 20]);
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [17, 18]));
    await e.correr(r, 10, [20, 10], DIA);
    // Del 13 al 12: el 17 y el 18 de antes.
    const { versionId, kmHasta } = await e.en(r, "velocidad", 12.5);
    expect(kmHasta).toBe(12);
    await e.escribir(CORRIGE, { versionId, ...mal, kmDesde: 14 });
    expect(await km(r, "velocidad", VISPERA)).toEqual([[16, 18]]);
  });
});

describe("los km que se publican", () => {
  it("REQ-RED-003 y REQ-RED-033: un extremo corregido lleva sus km en cada numeración, en la respuesta, la auditoría y el evento", async () => {
    const r = "publicado";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [100, 110], DIA);
    const { versionId } = await e.en(r, "velocidad", 105);
    const corregido = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 108 });
    const kmPorNumeracion = [
      { campo: "kmHasta", anterior: 20, valor: 18, vigenteDesde: DESDE, vigenteHasta: DIA },
      { campo: "kmHasta", anterior: 110, valor: 108, vigenteDesde: DIA, vigenteHasta: null },
    ];
    expect(corregido).toMatchObject({ kmPorNumeracion });
    expect((await e.ultimoEvento())?.datos).toMatchObject({ kmPorNumeracion });
    const asentado = (await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${s.segmentoId}`)).at(-1);
    expect(asentado?.despues).toMatchObject({ kmPorNumeracion });
  });

  it("REQ-RED-003: si el tramo se invirtió y el segmento lo cubre entero, el mismo extremo lleva el número de cada día", async () => {
    const r = "publicado-invertido";
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [10, 20]));
    await e.correr(r, 10, [20, 10], DIA);
    const { versionId } = await e.en(r, "velocidad", 15);
    const corregido = await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 18, valor: { kmPorHora: 25 } });
    // El extremo es el que está guardado ese día (T1-556): en enero, el 10 a 12 es el `kmDesde`.
    const guardado = async (dia: string) => {
      const [suyo] = await e.segmentos(r, dia, "velocidad");
      return [suyo?.kmDesde, suyo?.kmHasta];
    };
    expect([await guardado(DESDE), await guardado(DIA)]).toEqual([
      [12, 20],
      [18, 10],
    ]);
    expect(corregido.kmPorNumeracion).toEqual([
      { campo: "kmDesde", anterior: 10, valor: 12, vigenteDesde: DESDE, vigenteHasta: DIA },
      { campo: "kmDesde", anterior: 10, valor: 18, vigenteDesde: DIA, vigenteHasta: null },
      { campo: "kmHasta", anterior: 20, valor: 10, vigenteDesde: DIA, vigenteHasta: null },
    ]);
  });

  it("REQ-RED-033: sin correr el tramo, no hay nada que agregar", async () => {
    const s = await e.escribir(SEGMENTOS, e.alta("publicado-sin-correr", "velocidad", [10, 20]));
    const corregido = await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, kmHasta: 18 });
    expect(corregido).not.toHaveProperty("kmPorNumeracion");
    const c = await e.escribir(SEGMENTOS, e.alta("cortes-sin-correr", "clase", [10, 20]));
    const partido = await e.escribir(PARTE, { versionId: c.versionId, km: 14, motivo });
    expect(partido).not.toHaveProperty("cortes");
  });

  it("REQ-RED-003 y REQ-RED-009: una partición lleva el km del corte de cada numeración", async () => {
    const r = "cortes-publicados";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [10, 20]));
    // Una versión más en la misma numeración no agrega un corte.
    await e.escribir(CORRIGE, {
      ...{ versionId: s.versionId, caso: "cambio", vigenteDesde: MARZO, valor: { actual: "I" }, motivo },
    });
    await e.correr(r, 10, [100, 110], DIA);
    const partido = await e.escribir(PARTE, { versionId: (await e.en(r, "clase", 105)).versionId, km: 104, motivo });
    const cortes = [
      { km: 14, vigenteDesde: DESDE, vigenteHasta: DIA },
      { km: 104, vigenteDesde: DIA, vigenteHasta: null },
    ];
    expect(partido).toMatchObject({ km: 104, cortes });
    expect((await e.ultimoEvento())?.datos).toMatchObject({ km: 104, cortes });
    const asentado = (await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${partido.segmentoNuevoId}`)).at(-1);
    expect(asentado?.despues).toMatchObject({ cortes });
  });
});

describe("un tramo desafectado que se volvió a incorporar y después se corrió", () => {
  const actor = { actor: "usuario:u-concesionario" };
  const tramoEn = async (ramal: string) =>
    (
      await e.base.pool.query<{ id: string }>(
        "select tramo_id::text as id from red_ferroviaria.tramos where ramal = $1 and vigente_hasta is null",
        [ramal],
      )
    ).rows[0]?.id as string;
  const correr = async (ramal: string, [kmDesde, kmHasta]: [number, number], actoFecha: string) =>
    e.escribir(PROGRESIVAS, { tramoId: await tramoEn(ramal), kmDesde, kmHasta, acto: "Nota 9", actoFecha, motivo });
  async function reincorporar(ramal: string, [kmDesde, kmHasta]: [number, number], vigenteDesde: string) {
    const acto = "Resolución del Concedente 3/2026";
    const tramoId = await tramoEn(ramal);
    const baja = { tramoId, acto, actoFecha: vigenteDesde, vigenteDesde, fundamento: "Contrato 6.3.6" };
    await desafectarTramo(e.base.db, baja, actor);
    const origen = { tipo: "acto-de-afectacion", acto, fecha: vigenteDesde } as const;
    await registrarTramo(e.base.db, { ramal, kmDesde, kmHasta, vigenteDesde, origen }, actor);
  }

  it("REQ-RED-008: cargar una capa desde antes se rechaza (422): quedaría en km sin tramo", async () => {
    const r = "reincorporado";
    await reincorporar(r, [10, 20], DIA);
    // Mientras no se corra, es la misma vía con los mismos km.
    await e.escribir(SEGMENTOS, e.alta(r, "carga-por-eje", [12, 15]));
    await correr(r, [40, 50], JUNIO);
    expect(await km(r, "carga-por-eje", HOY)).toEqual([[42, 45]]);
    const antes = await e.asentados();
    const { errores } = await e.rechazar(422, SEGMENTOS, e.alta(r, "velocidad", [12, 15]));
    expect(errores[0].mensaje).toContain(JUNIO);
    expect(await e.asentados()).toEqual(antes);
    await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [12, 15], { vigenteDesde: DIA }));
    expect(await km(r, "velocidad", HOY)).toEqual([[42, 45]]);
    // La importación tampoco: rechaza la fila.
    const columnas =
      "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima";
    const fila = `528;1;${r};A – B;;16,000;18,000;2,000;20;30;II;ML;III`;
    const archivo = importacion("urquiza", "urquiza-anexo3-1.csv", [columnas, fila, ""].join("\n"));
    const { nuevos, informe } = await e.escribir(ANEXO_III, archivo);
    expect(nuevos).toBe(0);
    expect(JSON.stringify(informe)).toContain("se volvió a incorporar");
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-009: partirlo se rechaza (422) si los días del tramo de antes quedarían enteros de un lado", async () => {
    const r = "reincorporado-y-partido";
    const s = await e.escribir(SEGMENTOS, e.alta(r, "clase", [12, 16]));
    await reincorporar(r, [10, 20], DIA);
    await e.escribir(CORRIGE, {
      ...{ versionId: s.versionId, caso: "cambio", vigenteDesde: DIA, valor: { actual: "I" }, motivo },
    });
    await correr(r, [40, 50], JUNIO);
    const { versionId } = await e.en(r, "clase", 43);
    const antes = await e.asentados();
    await e.rechazar(422, PARTE, { versionId, km: 44, motivo });
    expect(await e.asentados()).toEqual(antes);
    // Corregirle un extremo, sí: el punto es el mismo todos los días.
    await e.escribir(CORRIGE, { versionId, ...mal, kmHasta: 45, ...ACTO });
    expect(await km(r, "clase", VISPERA)).toEqual([[12, 15]]);
    expect(await km(r, "clase", HOY)).toEqual([[42, 45]]);
    await e.sinNadaSuelto(r);
  });

  it("REQ-RED-033: y si se había corrido antes de salir, llevar el inicio a los días del tramo de antes tampoco (422)", async () => {
    const r = "reincorporado-ya-corrido";
    await correr(r, [15, 25], MARZO);
    await reincorporar(r, [15, 25], DIA);
    const s = await e.escribir(SEGMENTOS, e.alta(r, "velocidad", [16, 18], { vigenteDesde: JUNIO }));
    const antes = await e.asentados();
    await e.rechazar(422, CORRIGE, { versionId: s.versionId, ...mal, inicio: DESDE });
    expect(await e.asentados()).toEqual(antes);
    await e.escribir(CORRIGE, { versionId: s.versionId, ...mal, inicio: DIA });
    expect(await km(r, "velocidad", DIA)).toEqual([[16, 18]]);
  });
});
