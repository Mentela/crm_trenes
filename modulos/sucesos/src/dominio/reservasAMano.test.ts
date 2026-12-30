// Reglas de reservar a mano una causa o una medida al emitir el registro semestral (T1-494; Ley 25.326, arts. 4 y 10). El
// camino entero, por ruta, en `src/http/reservasAMano.test.ts`.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import type { DatosDePersona } from "./personas.ts";
import { datosDelRegistroEmitido, type FilaParaEmitir } from "./remisionALaCnrt.ts";
import {
  type DecisionGuardada,
  exigirCopiasDecididas,
  exigirLasMismasReservas,
  exigirLoReservadoAntes,
  huellaDelTexto,
  type MedidaCumplida,
  medidasEnClaro,
  type Reserva,
  reservasDelDocumento,
  textosEnClaro,
  textosReservadosPor,
  validarReservas,
} from "./reservasAMano.ts";

const CAUSA = "Tranquera abierta por la vecina Nómbrez";
const MEDIDA = "Avisar a Quirós";
const MOTIVO = "Nombra a una persona ajena al hecho";

const fila = (n: number, causas: string[] | null, medidas: string[]) =>
  ({
    sucesoId: `suc_${n}`,
    numero: `BEL-2027-000${n}`,
    empresa: "e",
    informeId: `inv_${n}`,
    lugar: { linea: "belgrano", ramal: "c3", km: 210.5 },
    tipologia: {
      registro: "accidentes",
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: null,
      gravedad: "grave",
    },
    causasPresuntas: causas,
    consecuencias: { victimas: {}, marcas: {} },
    medidasAdoptadas: medidas.map((descripcion, i) => ({ medidaId: `med_${n}${i}`, descripcion })),
  }) as unknown as FilaParaEmitir;
const causa = (cambios: Partial<Reserva> = {}): Reserva => ({
  ...{ campo: "causas", id: "inv_1", version: 2, texto: CAUSA, motivo: MOTIVO, enClaro: false },
  ...cambios,
});
const medida = (cambios: Partial<Reserva> = {}): Reserva =>
  causa({ campo: "medidas", id: "med_10", version: 3, texto: MEDIDA, ...cambios });
const origenes = new Map([
  ["inv_1", { sucesoId: "suc_1", version: 2 }],
  ["med_10", { sucesoId: "suc_1", version: 3 }],
]);
/** `i`: cada decisión, en su documento. */
const decidida = (r: Reserva, i = 0): DecisionGuardada => ({
  ...{ empresa: "e", documentoId: `inf_${i}` },
  ...{ sucesoId: "suc_1", campo: r.campo, id: r.id, huella: huellaDelTexto(r.texto), enClaro: r.enClaro },
});
const codigo = (hacer: () => unknown) => {
  try {
    hacer();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error.codigo;
    throw error;
  }
  return null;
};

describe("qué sale en el documento", () => {
  const emitir = (filas: FilaParaEmitir[], reservas: Reserva[], personas: DatosDePersona[] = []) => {
    const { datos, reservados } = datosDelRegistroEmitido(filas, {
      ...{ empresa: "e", linea: "belgrano", corte: new Date(0), leidoEn: new Date(0) },
      semestre: { numero: 1, desde: "2027-03-01", hasta: "2027-08-31" },
      personasDe: new Map([["suc_1", personas]]),
      reservas: reservasDelDocumento(reservas, filas, origenes),
    });
    return { filas: datos.filas.map((f) => [f.causas, f.medidas.map((m) => m.descripcion)]), reservados };
  };

  it("REQ-SUC-014: tapa el texto marcado y no el de otro suceso que dice lo mismo; una causa repetida en el informe, las dos veces", () => {
    const filas = [fila(1, [CAUSA, "Riel fisurado", CAUSA], [MEDIDA, MEDIDA]), fila(2, [CAUSA], [MEDIDA])];
    expect(emitir(filas, [causa(), medida()])).toEqual({
      filas: [
        [
          ["[reservado] a mano", "Riel fisurado", "[reservado] a mano"],
          ["[reservado] a mano", MEDIDA],
        ],
        [[CAUSA], [MEDIDA]],
      ],
      reservados: [
        { numero: "BEL-2027-0001", campo: "causas", aMano: true },
        { numero: "BEL-2027-0001", campo: "medidas", aMano: true },
      ],
    });
  });

  it("REQ-SUC-014: lo que tapa el filtro sale «[reservado]» y lo marcado, «a mano»; `enClaro` no saltea el filtro", () => {
    const filas = [fila(1, ["Omisión de Pérez", CAUSA], [MEDIDA])];
    expect(emitir(filas, [causa(), medida({ enClaro: true })], [{ nombre: "Pérez" }, { nombre: "Quirós" }])).toEqual({
      filas: [[["[reservado]", "[reservado] a mano"], ["[reservado]"]]],
      reservados: [
        { numero: "BEL-2027-0001", campo: "causas", aMano: true },
        { numero: "BEL-2027-0001", campo: "medidas" },
      ],
    });
  });
});

describe("el mismo texto en otro lugar del documento (T1-559)", () => {
  const copias = (filas: FilaParaEmitir[], marcas: Reserva[], anteriores: Reserva[] = [], personas = "Nadie") => {
    const { enClaro } = datosDelRegistroEmitido(filas, {
      ...{ empresa: "e", linea: "belgrano", corte: new Date(0), leidoEn: new Date(0) },
      semestre: { numero: 1, desde: "2027-03-01", hasta: "2027-08-31" },
      personasDe: new Map(filas.map((f) => [f.sucesoId, [{ nombre: personas }]])),
      reservas: marcas.map((m) => ({ ...m, sucesoId: "suc_1" })),
    });
    try {
      exigirCopiasDecididas(marcas, enClaro, anteriores.map(decidida), "e");
    } catch (error) {
      if (error instanceof ErrorDeDominio) return error.errores?.map((e) => e.mensaje);
      throw error;
    }
    return [];
  };

  it("REQ-SUC-014: nombra la copia en causa y en medida, cruzadas o no, de cualquier suceso, y una causa repetida una sola vez", () => {
    const filas = [fila(1, [CAUSA, MEDIDA], [MEDIDA, MEDIDA]), fila(2, [MEDIDA, MEDIDA], [CAUSA])];
    expect(copias(filas, [medida()])).toEqual([
      "BEL-2027-0001: una causa del informe inv_1",
      "BEL-2027-0001: la medida med_11",
      "BEL-2027-0002: una causa del informe inv_2",
    ]);
    expect(copias(filas, [causa()])).toEqual(["BEL-2027-0002: la medida med_20"]);
  });

  it("REQ-SUC-014: la que ya tapa el filtro de personas no sale en claro: no hay nada que decidir", () => {
    expect(copias([fila(1, null, [MEDIDA, MEDIDA])], [medida()], [], "Quirós")).toEqual([]);
  });

  it("REQ-SUC-014: idéntico es sin que cambie un carácter, como al marcar: con otra mayúscula, otro espacio, un punto o la tilde escrita aparte es otro texto", () => {
    const otros = [MEDIDA.toUpperCase(), "Avisar  a Quirós", `${MEDIDA}.`, MEDIDA.normalize("NFD")];
    expect(copias([fila(1, null, [MEDIDA, ...otros])], [medida()])).toEqual([]);
    expect(copias([fila(1, null, [MEDIDA, ...otros, MEDIDA])], [medida()])).toEqual([
      "BEL-2027-0001: la medida med_15",
    ]);
  });

  it("REQ-SUC-014: la que se dejó en claro vale para los que siguen, hasta que el texto se reserva en un lugar nuevo; y si el original deja de estar reservado, no se pregunta", () => {
    const filas = [fila(1, null, [MEDIDA, MEDIDA, MEDIDA])];
    const [segunda, tercera] = [medida({ id: "med_11" }), medida({ id: "med_12" })];
    const dejada = { ...segunda, enClaro: true };
    expect(copias(filas, [medida(), dejada, { ...tercera, enClaro: true }])).toEqual([]);
    expect(copias(filas, [medida()], [medida(), dejada, medida()])).toEqual(["BEL-2027-0001: la medida med_12"]);
    expect(copias(filas, [medida(), tercera], [medida(), dejada])).toEqual(["BEL-2027-0001: la medida med_11"]);
    expect(copias(filas, [medida({ enClaro: true })], [medida()])).toEqual([]);
  });
});

describe("lo que se decidió antes", () => {
  const filas = [fila(1, [CAUSA, "Riel fisurado"], [MEDIDA])];

  it("REQ-SUC-014: vale la última decisión sobre cada texto, y la de un texto que no sale en este documento no frena", () => {
    const exigir = (reservas: Reserva[], anteriores: Reserva[], enFilas = filas) =>
      codigo(() => exigirLoReservadoAntes(reservas, enFilas, anteriores.map(decidida), "e"));
    const enClaro = causa({ enClaro: true });
    expect(exigir([], [])).toBeNull();
    expect(exigir([], [causa()])).toBe("reserva-anterior-sin-decidir");
    expect(exigir([causa()], [causa()])).toBeNull();
    expect(exigir([enClaro], [causa()])).toBeNull();
    expect(exigir([], [causa(), enClaro])).toBeNull();
    expect(exigir([], [causa(), enClaro, causa()])).toBe("reserva-anterior-sin-decidir");
    // La decisión sobre una causa no es la de otra del mismo informe.
    expect(exigir([causa({ texto: "Riel fisurado" })], [causa()])).toBe("reserva-anterior-sin-decidir");
    expect(exigir([], [causa(), medida()], [fila(1, null, [])])).toBeNull();
    expect(exigir([], [causa()], [fila(2, [CAUSA], [])])).toBeNull();
    // Solo se deja salir lo que está reservado.
    expect(exigir([enClaro], [])).toBe("reserva-invalida");
    expect(exigir([enClaro], [causa(), enClaro])).toBe("reserva-invalida");
  });

  it("REQ-SUC-014: el corte ya emitido vale para las mismas marcas, sin mirar el orden, y no para otras", () => {
    const mismas = (reservas: Reserva[], guardadas: Reserva[]) =>
      codigo(() => exigirLasMismasReservas(reservas, guardadas.map(decidida)));
    expect(mismas([], [causa()])).toBeNull();
    expect(mismas([medida(), causa({ motivo: "Otro motivo, igual de largo" })], [causa(), medida()])).toBeNull();
    for (const [pedidas, guardadas] of [
      [[causa()], []],
      [[causa()], [causa(), medida()]],
      [[causa({ enClaro: true })], [causa()]],
      [[causa({ texto: "Riel fisurado" })], [causa()]],
    ] as Reserva[][][]) {
      expect(mismas(pedidas ?? [], guardadas ?? [])).toBe("ya-emitido-con-otras-reservas");
    }
  });
});

it("REQ-SUC-014: el motivo se guarda sin los espacios de los bordes y la marca reserva si no se dice otra cosa", () => {
  const { enClaro: _, ...pedida } = causa({ motivo: `  ${MOTIVO}\n` });
  expect(validarReservas("registro_semestral", [pedida])).toEqual([causa()]);
  expect(validarReservas("parte_diario")).toEqual([]);
  expect(codigo(() => validarReservas("parte_diario", [pedida]))).toBe("reserva-invalida");
});

it("REQ-SUC-014: para leerlo, un texto queda reservado según la última decisión de cada empresa, y si no coinciden también", () => {
  const de = (empresa: string, r: Reserva) => ({ ...decidida(r), empresa });
  const reservados = textosReservadosPor([
    de("a", causa()),
    de("a", medida()),
    de("a", medida({ enClaro: true })),
    de("a", medida({ id: "med_11" })),
    de("b", medida({ id: "med_11" })),
    de("a", medida({ id: "med_11", enClaro: true })),
  ]);
  expect(reservados.causa("suc_1", CAUSA)).toBe(true);
  // La misma frase en otro suceso y otra causa del mismo no se reservaron.
  expect(reservados.causa("suc_2", CAUSA)).toBe(false);
  expect(reservados.causa("suc_1", "Riel fisurado")).toBe(false);
  expect(reservados.medida("med_10")).toBe(false);
  expect(reservados.medida("med_11")).toBe(true);
});

describe("lo que un documento emitido lleva en claro y hoy está reservado", () => {
  const emitida = (causas: string[] | null, medidas: string[], n = 1) => ({
    ...{ sucesoId: `suc_${n}`, numero: `BEL-2027-000${n}`, informeId: `inv_${n}`, causas },
    medidas: medidas.map((descripcion, i) => ({ id: `med_${n}${i}`, descripcion })),
  });
  const enClaro = (filas: ReturnType<typeof emitida>[], decisiones: Reserva[]) =>
    textosEnClaro(filas, decisiones.map(decidida)).map((t) => [t.numero, t.campo, t.id]);

  it("REQ-SUC-014: dice el suceso, el campo y el id de cada texto que salió en claro, y vale la última decisión", () => {
    const filas = [emitida(["Riel fisurado", CAUSA], [MEDIDA])];
    expect(enClaro(filas, [causa(), medida()])).toEqual([
      ["BEL-2027-0001", "causas", "inv_1"],
      ["BEL-2027-0001", "medidas", "med_10"],
    ]);
    expect(enClaro(filas, [causa(), medida(), causa({ enClaro: true })])).toEqual([
      ["BEL-2027-0001", "medidas", "med_10"],
    ]);
    expect(enClaro(filas, [])).toEqual([]);
  });

  it("REQ-SUC-014: no cuenta lo que ese documento tapó, a mano o por el filtro, ni lo que no llevaba", () => {
    expect(enClaro([emitida(["[reservado]"], ["[reservado] a mano"])], [causa(), medida()])).toEqual([]);
    expect(enClaro([emitida(null, [])], [causa(), medida()])).toEqual([]);
  });

  it("REQ-SUC-014: la copia que lleva en claro sí cuenta, en otro suceso o en el mismo, también si ese documento tapó la marcada", () => {
    expect(enClaro([emitida([CAUSA], [MEDIDA], 2)], [causa(), medida()])).toEqual([
      ["BEL-2027-0002", "causas", "inv_2"],
      ["BEL-2027-0002", "medidas", "med_20"],
    ]);
    expect(enClaro([emitida(null, ["[reservado] a mano", MEDIDA])], [medida()])).toEqual([
      ["BEL-2027-0001", "medidas", "med_11"],
    ]);
    // Cruzada: una causa que dice lo que se reservó en una medida.
    expect(enClaro([emitida([MEDIDA], [], 2)], [medida()])).toEqual([["BEL-2027-0002", "causas", "inv_2"]]);
    // La copia que alguien dejó en claro, no; si después se reserva en un lugar nuevo, sí.
    const copia = medida({ id: "med_11", enClaro: true });
    const filas = [emitida(null, ["[reservado] a mano", MEDIDA])];
    expect(enClaro(filas, [medida(), copia, medida()])).toEqual([]);
    expect(enClaro(filas, [medida(), copia, medida({ id: "med_20" })])).toEqual([
      ["BEL-2027-0001", "medidas", "med_11"],
    ]);
  });

  it("REQ-SUC-014: a cada medida emitida le encuentra su id por lo que dice y su hora, sin las que ese documento tapó", () => {
    const [h, otraHora] = ["2027-07-02T13:00:00.000Z", "2027-07-03T13:00:00.000Z"];
    const de = (id: string, cumplidaEn = h) => ({ id, descripcion: MEDIDA, cumplidaEn });
    const emitidas = [
      { descripcion: "[reservado] a mano", cumplidaEn: h },
      { descripcion: MEDIDA, cumplidaEn: h },
    ];
    const delSuceso = [de("med_1"), de("med_2"), de("med_3", otraHora), { ...de("med_4"), descripcion: "Otra" }];
    expect(medidasEnClaro(emitidas, delSuceso, new Set(["med_1"])).map((m) => m.id)).toEqual(["med_2"]);
  });

  it("REQ-SUC-014: de unas medidas iguales nunca encuentra más que las que el documento lleva, y si no sabe cuáles lo dice", () => {
    const cumplidaEn = "2027-07-02T13:00:00.000Z";
    const de = (id: string, mas: Partial<MedidaCumplida> = {}) => ({ id, descripcion: MEDIDA, cumplidaEn, ...mas });
    const decidida = true;
    const encontradas = (lleva: number, ...delSuceso: MedidaCumplida[]) =>
      medidasEnClaro(Array(lleva).fill({ descripcion: MEDIDA, cumplidaEn }), delSuceso, new Set()).map(
        (m) => m.id ?? m.dudosas,
      );
    expect(encontradas(1, de("a"), de("b"))).toEqual([{ lleva: 1, entre: ["a", "b"] }]);
    expect(encontradas(2, de("a"), de("b"), de("c"))).toEqual([{ lleva: 2, entre: ["a", "b", "c"] }]);
    expect(encontradas(2, de("a"), de("b"))).toEqual(["a", "b"]);
    // La que el propio documento decidió dejar en claro está seguro.
    expect(encontradas(1, de("a"), de("b", { decidida }))).toEqual(["b"]);
    expect(encontradas(2, de("a"), de("b", { decidida }), de("c"))).toEqual(["b", { lleva: 1, entre: ["a", "c"] }]);
    expect(encontradas(0, de("a", { decidida }))).toEqual([]);
  });

  it("REQ-SUC-014: la hora de carga nunca decide si un envío se frena: en todas las combinaciones de medidas iguales, solo lo que se decidió", () => {
    const cumplidaEn = "2027-07-02T13:00:00.000Z";
    const estados = ["reservada", "sin decidir", "decidida acá", "decidida en otro", "tapada"] as const;
    type Gemela = { estado: (typeof estados)[number]; posterior: boolean };
    const una: Gemela[] = estados.flatMap((estado) => [true, false].map((posterior) => ({ estado, posterior })));
    const dos = una.flatMap((a) => una.map((b) => [a, b]));
    const juegos: Gemela[][] = [...una.map((a) => [a]), ...dos, ...dos.flatMap((par) => una.map((c) => [...par, c]))];

    const seFrena = (lleva: number, gemelas: Gemela[], reservadaDespues: boolean) => {
      const marcas = (estado: Gemela["estado"], documentoId: string, enClaro: boolean) =>
        gemelas.flatMap((g, i) =>
          g.estado === estado ? [{ ...decidida(medida({ id: `med_1${i}`, enClaro })), documentoId }] : [],
        );
      const reservadas = marcas("reservada", reservadaDespues ? "otro" : "antes", false);
      const decisiones = [
        // El texto está reservado en otro suceso: sin esto, no hay nada que decidir.
        { ...decidida(medida({ id: "med_90" })), documentoId: "antes", sucesoId: "suc_9" },
        ...(reservadaDespues ? [] : reservadas),
        ...marcas("tapada", "este", false),
        ...marcas("decidida acá", "este", true),
        ...(reservadaDespues ? reservadas : []),
        ...marcas("decidida en otro", "otro", true),
      ];
      // `posterior` no es un dato de la función: va igual, para que falle si alguien vuelve a mirar la hora.
      const delSuceso = gemelas.map(({ estado, posterior }, i) => ({
        ...{ id: `med_1${i}`, descripcion: MEDIDA, cumplidaEn, posterior, decidida: estado === "decidida acá" },
      }));
      const tapadas = new Set(delSuceso.filter((_, i) => gemelas[i]?.estado === "tapada").map((m) => m.id));
      const medidas = medidasEnClaro(Array(lleva).fill({ descripcion: MEDIDA, cumplidaEn }), delSuceso, tapadas);
      return textosEnClaro([{ ...emitida(null, []), medidas }], decisiones).length > 0;
    };

    let probadas = 0;
    for (const gemelas of juegos) {
      const cuantas = (...cuales: Gemela["estado"][]) => gemelas.filter((g) => cuales.includes(g.estado)).length;
      const aca = cuantas("decidida acá");
      for (const lleva of [1, 2]) {
        // Un documento lleva todas las que decidió dejar, y ninguna que tapó.
        if (aca > lleva || gemelas.length - cuantas("tapada") < lleva) continue;
        for (const reservadaDespues of [false, true]) {
          const faltanDecidir = aca < lleva && cuantas("reservada", "sin decidir") > 0;
          // Reservar el texto en un lugar nuevo obliga a decidir otra vez las que ya se habían dejado.
          const otraVez = reservadaDespues && aca > 0 && cuantas("reservada") > 0;
          const caso = JSON.stringify({ lleva, reservadaDespues, gemelas });
          expect(seFrena(lleva, gemelas, reservadaDespues), caso).toBe(faltanDecidir || otraVez);
          probadas++;
        }
      }
    }
    expect(probadas).toBeGreaterThan(2000);
  });
});
