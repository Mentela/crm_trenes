// El recorrido de un surco contra la velocidad de la vía (REQ-TRA-005; T2-09), sin base. El recorrido por ruta está en
// `http/surcos.test.ts`.
import type { VelocidadesDeTramo } from "@crm/red-ferroviaria/contratos";
import { describe, expect, it } from "vitest";
import {
  crearRedEnMemoria,
  precaucion,
  type TramoEnMemoria,
  type VelocidadEnMemoria,
} from "../redEnMemoria.test-utils.ts";
import {
  cambiaLaVia,
  cambiosDeLaRed,
  lecturasDe,
  medirRecorrido,
  type Punto,
  primerosSinTramo,
  salidasDespuesDe,
} from "./recorrido.ts";

const DIA = "2027-04-05";
const C3: TramoEnMemoria = { ramal: "c3", kmDesde: 0, kmHasta: 100 };
const punto = (km: number, llega: number, sale = llega, ramal = "c3"): Punto => ({ ramal, km, llega, sale });

async function medir(
  puntos: Punto[],
  velocidades: VelocidadEnMemoria[],
  precauciones: (Parameters<typeof precaucion>[0] & { ramal?: string })[] = [],
  { tramos = [C3], proximaSalida }: { tramos?: TramoEnMemoria[]; proximaSalida?: string } = {},
) {
  const red = crearRedEnMemoria();
  red.tramos = tramos;
  red.velocidades = velocidades;
  red.precauciones = precauciones.map((p) => ({ ramal: "c3", ...precaucion(p) }));
  const lecturas: VelocidadesDeTramo[] = [];
  for (const lectura of lecturasDe(puntos, DIA)) {
    lecturas.push(await red.velocidadesDeTramo({} as Parameters<typeof red.velocidadesDeTramo>[0], lectura));
  }
  return medirRecorrido(puntos, DIA, lecturas, proximaSalida);
}
const VIA: VelocidadEnMemoria = { ...C3, kmPorHora: 60 };
const mensajes = async (...args: Parameters<typeof medir>) => (await medir(...args)).impedimentos.map((i) => i.mensaje);

describe("el recorrido contra la velocidad de la vía", () => {
  it("REQ-TRA-005: el tren que cruza de un tramo a otro se mide con la velocidad de cada uno, no con un promedio ni con una sola", async () => {
    // 10 km a 60 km/h son 10 min y 10 km a 30 km/h, 20 min.
    const vias = [
      { ...VIA, kmHasta: 10 },
      { ...VIA, kmDesde: 10, kmHasta: 20, kmPorHora: 30 },
    ];
    expect(await mensajes([punto(0, 0), punto(20, 30)], vias)).toEqual([]);
    expect(await mensajes([punto(0, 0), punto(20, 29)], vias)).toEqual([
      "Ramal c3, del km 0 al 20 en 29 min: hacen falta 30 min. Lo impide del km 10 al 20, a 30 km/h",
    ]);
    // En el otro sentido es lo mismo.
    expect(await mensajes([punto(20, 0), punto(0, 30)], vias)).toEqual([]);
    expect(await mensajes([punto(20, 0), punto(0, 29)], vias)).toHaveLength(1);
  });

  it("REQ-TRA-005: el tiempo detenido en un punto no cuenta como marcha", async () => {
    expect(await mensajes([punto(0, 0), punto(10, 10, 25), punto(20, 35)], [VIA])).toEqual([]);
    expect(await mensajes([punto(0, 0), punto(10, 10, 26), punto(20, 35)], [VIA])).toHaveLength(1);
  });

  it("REQ-TRA-005: en doble vía vale la menor de las dos, porque el surco no dice por cuál va", async () => {
    const vias: VelocidadEnMemoria[] = [
      { ...VIA, via: "ascendente", kmPorHora: 90 },
      { ...VIA, via: "descendente", kmPorHora: 45 },
    ];
    expect(await mensajes([punto(0, 0), punto(30, 40)], vias)).toEqual([]);
    expect(await mensajes([punto(0, 0), punto(30, 39)], vias)).toHaveLength(1);
  });

  it("REQ-TRA-005: donde falta la velocidad es «sin dato», nunca la del tramo de al lado ni la de la otra vía", async () => {
    // Entre el 30 y el 31 no hay vía. Del 10 al 20 no hay ninguna velocidad y del 20 al 30, la de una sola vía.
    const tramos = [
      { ...C3, kmHasta: 30 },
      { ...C3, kmDesde: 31 },
    ];
    const vias: VelocidadEnMemoria[] = [
      { ...VIA, kmHasta: 10 },
      { ...VIA, kmDesde: 20, kmHasta: 30, via: "ascendente" },
      { ...VIA, kmDesde: 31, kmHasta: 40 },
    ];
    // Los 29 km de los que se sabe algo piden 29 min, también los 10 de los que se sabe la de una sola vía; con la velocidad de
    // al lado en el resto pedirían 40.
    const { impedimentos, kmSinVelocidad } = await medir([punto(0, 0), punto(40, 29)], vias, [], { tramos });
    expect(impedimentos).toEqual([]);
    expect(kmSinVelocidad).toEqual([
      { ramal: "c3", kmDesde: 10, kmHasta: 30, porque: "sin-dato" },
      { ramal: "c3", kmDesde: 30, kmHasta: 31, porque: "sin-via" },
    ]);
    // Lo que sí se sabe alcanza para rechazarlo.
    expect(await mensajes([punto(0, 0), punto(40, 28)], vias, [], { tramos })).toHaveLength(1);
  });

  it("REQ-TRA-005: en doble vía, si falta la velocidad de una, la que se sabe de la otra igual pone el tope", async () => {
    const una: VelocidadEnMemoria[] = [{ ...VIA, via: "ascendente", kmPorHora: 30 }];
    const { impedimentos, kmSinVelocidad } = await medir([punto(0, 0), punto(60, 30)], una);
    expect(impedimentos.map((i) => i.mensaje)).toEqual([
      "Ramal c3, del km 0 al 60 en 30 min: hacen falta 120 min. Lo impide del km 0 al 60, a 30 km/h",
    ]);
    expect(kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 0, kmHasta: 60, porque: "sin-dato" }]);
    expect(await mensajes([punto(0, 0), punto(60, 120)], una)).toEqual([]);
    // Una precaución más rápida que la vía conocida no la sube, y una más lenta la baja.
    expect(await mensajes([punto(0, 0), punto(60, 120)], una, [{ kmHasta: 60, velocidad: 50 }])).toEqual([]);
    expect(await mensajes([punto(0, 0), punto(60, 120)], una, [{ kmHasta: 60, velocidad: 20 }])).toEqual([
      expect.stringContaining("hacen falta 180 min. Lo impide del km 0 al 60, a 20 km/h por la precaución"),
    ]);
  });

  it("REQ-TRA-005: una precaución A también cuenta en los km que no son de ningún tramo, y el rechazo nombra su boletín", async () => {
    // Entre el 10 y el 20 no hay vía; los otros 10 km piden 10 min y esos, a 20 km/h, 30.
    const tramos = [
      { ...C3, kmHasta: 10 },
      { ...C3, kmDesde: 20 },
    ];
    const en = (minutos: number) =>
      medir([punto(0, 0), punto(20.5, minutos)], [VIA], [{ kmDesde: 10, kmHasta: 20, velocidad: 20 }], { tramos });
    expect((await en(41)).impedimentos).toEqual([]);
    const { impedimentos, kmSinVelocidad } = await en(40);
    expect(impedimentos.map((i) => i.mensaje)).toEqual([
      "Ramal c3, del km 0 al 20,5 en 40 min: hacen falta 41 min. Lo impide del km 10 al 20, a 20 km/h por la precaución del boletín BV-12",
    ]);
    expect(kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 10, kmHasta: 20, porque: "sin-via" }]);
  });

  it("REQ-TRA-005: al que le faltan 30 segundos se lo rechaza, y también al que le falta uno", async () => {
    // A 60 km/h, 10,5 km son 10 min y 30 s; 10,017 km, 10 min y 1 s.
    for (const km of [10.5, 10.017]) {
      expect(await mensajes([punto(0, 0), punto(km, 10)], [VIA]), String(km)).toEqual([
        expect.stringContaining("en 10 min: hacen falta 11 min"),
      ]);
      expect(await mensajes([punto(0, 0), punto(km, 11)], [VIA]), String(km)).toEqual([]);
    }
    expect(await mensajes([punto(0, 0), punto(10, 10)], [VIA])).toEqual([]);
  });

  describe("el tren que pasa la medianoche", () => {
    const [LUNES, MARTES, MIERCOLES] = ["2027-04-05", "2027-04-06", "2027-04-07"];
    const el = (dia: string | undefined, otro: string | undefined) => ({
      ...(dia ? { desde: dia } : {}),
      ...(otro ? { hasta: otro } : {}),
    });
    /** Sale a las 23:30 y recorre 20 km en esos minutos. */
    const deNoche = (minutos: number) => [punto(0, 1410), punto(20, 1410 + minutos)];

    it("REQ-TRA-005: si esa noche un tramo mejora y otro empeora, cada km vale con la menor de las velocidades de los dos días", async () => {
      // Con la vía de un solo día, cualquiera de los dos, harían falta 70 min.
      const vias = [
        { ...VIA, kmHasta: 10, ...el(undefined, MARTES) },
        { ...VIA, kmHasta: 10, kmPorHora: 10, ...el(MARTES, undefined) },
        { ...VIA, kmDesde: 10, kmPorHora: 10, ...el(undefined, MARTES) },
        { ...VIA, kmDesde: 10, ...el(MARTES, undefined) },
      ];
      expect(await mensajes(deNoche(70), vias)).toEqual([
        "Ramal c3, del km 0 al 20 en 70 min: hacen falta 120 min. Lo impide del km 0 al 20, a 10 km/h",
      ]);
      expect(await mensajes(deNoche(119), vias)).toHaveLength(1);
      expect(await mensajes(deNoche(120), vias)).toEqual([]);
      // El que llega antes de la medianoche encuentra solo la de ese día.
      expect(await mensajes([punto(0, 1300), punto(20, 1370)], vias)).toEqual([]);
    });

    it("REQ-TRA-005: también si lo que cambia es una precaución, un tramo o el dato de la velocidad", async () => {
      const vias = [
        { ...VIA, kmHasta: 10, ...el(undefined, MARTES) },
        { ...VIA, kmHasta: 10, kmPorHora: 10, ...el(MARTES, undefined) },
        { ...VIA, kmDesde: 10 },
      ];
      // Termina a las 23:45 del lunes y el tramo de al lado empeora el martes.
      const lunes = [{ kmDesde: 10, kmHasta: 20, velocidad: 10, rigeHasta: `${LUNES}T23:45:00-03:00` }];
      expect(await mensajes(deNoche(119), vias, lunes)).toEqual([
        expect.stringMatching(
          /hacen falta 120 min.*del km 0 al 10, a 10 km\/h; del km 10 al 20, a 10 km\/h por la prec/,
        ),
      ]);
      expect(await mensajes(deNoche(120), vias, lunes)).toEqual([]);
      // Del 10 al 20, a 10 km/h, deja de ser de la concesión, o se queda sin velocidad, esa medianoche.
      const seVa = [...vias.slice(0, 2), { ...VIA, kmDesde: 10, kmPorHora: 10, ...el(undefined, MARTES) }];
      const cortado = [
        { ...C3, kmHasta: 10 },
        { ...C3, kmDesde: 10, kmHasta: 15, hasta: MARTES },
        { ...C3, kmDesde: 15 },
      ];
      for (const [tramos, porque, kmHasta] of [
        [cortado, "sin-via", 15],
        [[C3], "sin-dato", 20],
      ] as const) {
        const con = (minutos: number) => medir(deNoche(minutos), seVa, [], { tramos: [...tramos] });
        expect((await con(119)).impedimentos).toHaveLength(1);
        const { impedimentos, kmSinVelocidad } = await con(120);
        expect(impedimentos).toEqual([]);
        expect(kmSinVelocidad).toContainEqual({ ramal: "c3", kmDesde: 10, kmHasta, porque });
      }
    });

    it("REQ-TRA-005: si pasa más de una medianoche entre dos puntos, cuentan todos los días", async () => {
      // 90 km: cada día hay otros 30 a 3 km/h (10 h), y lo demás a 60. Un día solo pide 11 h; los tres, 30 h.
      const vias = [0, 30, 60].flatMap((kmDesde, i) =>
        [LUNES, MARTES, MIERCOLES].map((dia, d) => ({
          ...VIA,
          kmDesde,
          kmHasta: kmDesde + 30,
          kmPorHora: i === d ? 3 : 60,
          ...el(dia, ["2027-04-06", "2027-04-07", "2027-04-08"][d]),
        })),
      );
      expect(await mensajes([punto(0, 1430), punto(90, 1430 + 1470)], vias)).toEqual([
        expect.stringContaining("hacen falta 1800 min"),
      ]);
    });

    it("REQ-TRA-005: un punto tiene que ser de la red el día en que el tren está ahí, no el anterior ni el siguiente", async () => {
      const vias = [VIA];
      const conBaja = [
        { ...C3, kmHasta: 10 },
        { ...C3, kmDesde: 10, hasta: MARTES },
      ];
      expect((await medir(deNoche(60), vias, [], { tramos: conBaja })).fueraDeLaRed).toEqual([1]);
      expect((await medir([punto(20, 1410), punto(0, 1470)], vias, [], { tramos: conBaja })).fueraDeLaRed).toEqual([]);
      const conAlta = [
        { ...C3, kmHasta: 10 },
        { ...C3, kmDesde: 10, desde: MARTES },
      ];
      expect((await medir(deNoche(60), vias, [], { tramos: conAlta })).fueraDeLaRed).toEqual([]);
      expect((await medir([punto(20, 1410), punto(0, 1470)], vias, [], { tramos: conAlta })).fueraDeLaRed).toEqual([0]);
    });
  });

  it("REQ-TRA-005: una precaución A baja la velocidad de sus km, también donde falta la permanente, y una que no la limita no cuenta", async () => {
    const puntos = (minutos: number) => [punto(0, 0), punto(20, minutos)];
    const diez = { kmDesde: 5, kmHasta: 15, velocidad: 20 };
    // 10 km a 60 son 10 min; los otros 10, a 20 km/h, 30 min.
    expect(await mensajes(puntos(40), [VIA], [diez])).toEqual([]);
    expect(await mensajes(puntos(39), [VIA], [diez])).toEqual([
      "Ramal c3, del km 0 al 20 en 39 min: hacen falta 40 min. Lo impide del km 5 al 15, a 20 km/h por la precaución del boletín BV-12",
    ]);
    // Una más rápida que la vía no la sube.
    expect(await mensajes(puntos(20), [VIA], [{ ...diez, velocidad: 90 }])).toEqual([]);
    expect(await mensajes(puntos(19), [VIA], [{ ...diez, velocidad: 90 }])).toHaveLength(1);
    expect(await mensajes(puntos(20), [VIA], [{ ...diez, velocidad: null, cargaPorEje: 15 }])).toEqual([]);
    const sinDato: VelocidadEnMemoria[] = [];
    expect(await mensajes(puntos(30), sinDato, [diez])).toEqual([]);
    expect(await mensajes(puntos(29), sinDato, [diez])).toHaveLength(1);
    expect((await medir(puntos(30), sinDato, [diez])).kmSinVelocidad).toEqual([
      { ramal: "c3", kmDesde: 0, kmHasta: 20, porque: "sin-dato" },
    ]);
  });

  it("REQ-TRA-005: por una precaución B no se pasa, tampoco si es de un solo km; donde empieza o termina el viaje no frena", async () => {
    const recorrido = [punto(10, 0), punto(20, 60)];
    const b = { tipo: "B" as const, velocidad: 0 };
    for (const lugar of [
      { kmDesde: 15, kmHasta: 14 },
      { kmDesde: 12, kmHasta: 12 },
      { kmDesde: 0, kmHasta: 10.001 },
    ]) {
      expect(await mensajes(recorrido, [VIA], [{ ...b, ...lugar }]), JSON.stringify(lugar)).toEqual([
        expect.stringContaining("precaución B del boletín BV-12: no se circula sin autorización"),
      ]);
    }
    expect(await mensajes(recorrido, [VIA], [{ ...b, kmDesde: 20, kmHasta: 25 }])).toEqual([]);
  });

  it("REQ-TRA-005: una precaución que terminó antes de que salga el tren no cuenta, y una que empieza más tarde ese día, sí", async () => {
    const recorrido = [punto(0, 8 * 60), punto(20, 8 * 60 + 20)];
    const en = (cambios: object) => mensajes(recorrido, [VIA], [{ kmHasta: 20, velocidad: 20, ...cambios }]);
    // Sale a las 08:00 de la Argentina, las 11:00 UTC.
    expect(await en({ rigeHasta: `${DIA}T11:00:00.000Z` })).toEqual([]);
    expect(await en({ rigeHasta: `${DIA}T11:00:01.000Z` })).toHaveLength(1);
    expect(await en({ rigeDesde: `${DIA}T20:00:00.000Z` })).toHaveLength(1);
  });

  it("REQ-TRA-005: una precaución que empieza cuando el tren ya pasó y termina antes de que vuelva a pasar no cuenta; la que coincide con alguna pasada, sí", async () => {
    const recorrido = [punto(0, 8 * 60), punto(20, 8 * 60 + 20)];
    /** `desde` y `hasta` en hora de la Argentina. */
    const con = (puntos: Punto[], desde: string, hasta: string, cambios: object = {}, proximaSalida?: string) =>
      mensajes(
        puntos,
        [VIA],
        [{ kmHasta: 20, rigeDesde: `${desde}:00-03:00`, rigeHasta: `${hasta}:00-03:00`, ...cambios }],
        { proximaSalida },
      );
    const B = { tipo: "B" as const, velocidad: 0 };
    for (const tipo of [{}, B]) {
      expect(await con(recorrido, `${DIA}T14:00`, `${DIA}T16:00`, tipo)).toEqual([]);
      // Un minuto después de que llega, hasta que sale el del otro día.
      expect(await con(recorrido, `${DIA}T08:21`, "2027-04-06T08:00", tipo)).toEqual([]);
      // Coincide con una parte de la pasada, o con la del día siguiente.
      expect(await con(recorrido, `${DIA}T08:19`, `${DIA}T16:00`, tipo)).toHaveLength(1);
      expect(await con(recorrido, `${DIA}T07:00`, `${DIA}T08:01`, tipo)).toHaveLength(1);
      expect(await con(recorrido, `${DIA}T14:00`, "2027-04-06T08:01", tipo)).toHaveLength(1);
      // Si no vuelve a salir hasta el lunes que viene, la que dura tres días tampoco lo encuentra.
      expect(await con(recorrido, `${DIA}T14:00`, "2027-04-08T08:00", tipo, "2027-04-12")).toEqual([]);
      expect(await con(recorrido, `${DIA}T14:00`, "2027-04-12T08:01", tipo, "2027-04-12")).toHaveLength(1);
      // El que pasa la medianoche está en la vía de las 23:50 a las 00:30.
      const deNoche = [punto(0, 23 * 60 + 50), punto(20, 24 * 60 + 30)];
      expect(await con(deNoche, "2027-04-06T14:00", "2027-04-06T16:00", tipo)).toEqual([]);
      expect(await con(deNoche, "2027-04-06T00:10", "2027-04-06T05:00", tipo)).toHaveLength(1);
      expect(await con(deNoche, "2027-04-06T14:00", "2027-04-06T23:51", tipo)).toHaveLength(1);
    }
  });

  it("REQ-TRA-005: un ramal con miles de segmentos y precauciones se mide sin recorrerlos todos por cada par de puntos", () => {
    const [segmentos, pares] = [2_000, 199];
    let miradas = 0;
    /** Cuenta cuántas veces se mira ese dato de cada uno, sin medir cuánto tarda. */
    const contada = <T extends object, K extends keyof T>(objeto: T, campo: K): T => {
      const valor = objeto[campo];
      return Object.defineProperty({ ...objeto }, campo, {
        get: () => {
          miradas++;
          return valor;
        },
      });
    };
    const de = (i: number) => ({ kmDesde: i / 10, kmHasta: (i + 1) / 10 });
    const cada = <T>(hacer: (i: number) => T) => Array.from({ length: segmentos }, (_, i) => hacer(i));
    const velocidad = { valor: { kmPorHora: 60 }, vigenteDesde: "2027-03-01", vigenteHasta: null };
    const lectura = {
      ramal: "c3",
      fecha: DIA,
      segmentos: cada((i) => contada({ via: "unica", ...de(i), velocidad }, "velocidad")),
      precauciones: cada((i) => contada(precaucion({ ...de(i), velocidad: 50 }), "rigeHasta")),
    } as unknown as VelocidadesDeTramo;
    const enPares = Array.from({ length: pares + 1 }, (_, i) => punto(i, i * 2));
    const { impedimentos, kmSinVelocidad } = medirRecorrido(enPares, DIA, [lectura]);
    expect([impedimentos, kmSinVelocidad]).toEqual([[], []]);
    // De los 2.000, cada par toca 10 y mira solo esos. Antes, los 2.000 por cada uno de los 199 pares: 796.000.
    expect(miradas).toBeLessThanOrEqual(pares * 10 * 4);
    miradas = 0;
    expect(medirRecorrido([punto(0, 0), punto(200, 300)], DIA, [lectura]).impedimentos).toEqual([]);
    expect(miradas).toBeLessThanOrEqual(segmentos * 4);
  });

  it("REQ-TRA-005: cada tramo se pide a la red en el día en que el tren lo pasa, y el que cruza la medianoche, en los dos", async () => {
    const puntos = [punto(0, 1380), punto(10, 1390), punto(30, 1470), punto(40, 1480), punto(5, 1480, 1480, "c4")];
    puntos.push(punto(0, 1500, 1500, "c4"));
    expect(lecturasDe(puntos, DIA)).toEqual([
      { ramal: "c3", fecha: DIA, kmDesde: 0, kmHasta: 30 },
      { ramal: "c3", fecha: "2027-04-06", kmDesde: 10, kmHasta: 40 },
      { ramal: "c4", fecha: "2027-04-06", kmDesde: 0, kmHasta: 5 },
    ]);
    // Desde el 6 se baja a 10 km/h: el tramo que cruza la medianoche ya no da.
    const vias = [
      { ...VIA, hasta: "2027-04-06" },
      { ...VIA, desde: "2027-04-06", kmPorHora: 10 },
    ];
    expect((await medir([punto(0, 1430), punto(1, 1441)], vias)).impedimentos).toEqual([]);
    expect((await medir([punto(0, 1430), punto(2, 1441)], vias)).impedimentos).toHaveLength(1);
  });

  it("REQ-TRA-005: un punto fuera de la red se dice cuál es, aunque esté al lado de un tramo", async () => {
    const { fueraDeLaRed } = await medir([punto(0, 0), punto(100, 200), punto(120, 400)], [VIA]);
    expect(fueraDeLaRed).toEqual([2]);
    expect((await medir([punto(0, 0), punto(100, 200)], [VIA])).fueraDeLaRed).toEqual([]);
  });

  it("REQ-TRA-005: después de cada cambio de la red se mide el primer día que circula, y el tren que pasa la medianoche, también si salió el día anterior", () => {
    const deDia = [punto(0, 480), punto(20, 500)];
    const deNoche = [punto(0, 1430), punto(20, 1450)];
    const todos = (dia: string) => dia;
    /** Solo los miércoles 7, 14 y 21 de abril. */
    const miercoles = (dia: string) => ["2027-04-07", "2027-04-14", "2027-04-21"].find((d) => d >= dia) ?? "";
    expect(salidasDespuesDe(["2027-04-16", "2027-04-10"], deDia, DIA, todos)).toEqual(["2027-04-10", "2027-04-16"]);
    expect(salidasDespuesDe(["2027-04-10"], deNoche, DIA, todos)).toEqual(["2027-04-09", "2027-04-10"]);
    expect(salidasDespuesDe(["2027-04-15"], deDia, DIA, miercoles)).toEqual(["2027-04-21"]);
    // El que sale el 14 a la noche ya encuentra el cambio del 15.
    expect(salidasDespuesDe(["2027-04-15"], deNoche, DIA, miercoles)).toEqual(["2027-04-14", "2027-04-21"]);
    // El primer día ya se midió.
    expect(salidasDespuesDe(["2027-04-06"], deNoche, DIA, todos)).toEqual(["2027-04-06"]);
  });

  it("REQ-TRA-005: los cambios salen de la vigencia de cada velocidad, de cada tramo y de cada precaución, por día argentino", async () => {
    const red = crearRedEnMemoria();
    red.tramos = [C3];
    red.velocidades = [{ ...VIA, desde: "2027-04-01", hasta: "2027-05-01" }];
    // Termina el 9 a las 22:00 de la Argentina: el 9 todavía rige.
    const p = precaucion({ rigeDesde: "2027-04-05T12:00:00.000Z", rigeHasta: "2027-04-10T01:00:00.000Z" });
    red.precauciones = [{ ramal: "c3", ...p }];
    const conexion = {} as Parameters<typeof red.velocidadesDeTramo>[0];
    const lectura = await red.velocidadesDeTramo(conexion, { ramal: "c3", fecha: DIA, kmDesde: 0, kmHasta: 20 });
    const tramos = [{ vigenteDesde: "2027-03-01", vigenteHasta: "2028-01-01" }];
    expect(cambiosDeLaRed(lectura, tramos, DIA).sort()).toEqual(["2027-04-10", "2027-05-01", "2028-01-01"]);
    expect(cambiosDeLaRed(lectura, [], "2027-03-15").sort()).toContain("2027-04-05");
  });

  it("REQ-TRA-005: se busca el tramo de todos los km de la vía, también donde una misma velocidad sigue por varios tramos", () => {
    const km = (kmDesde: number, kmHasta: number) => ({ kmDesde, kmHasta });
    // Una velocidad del 0 al 30, un salto de progresivas y otra del 31 al 40, en las dos vías.
    const segmentos = [km(0, 30), km(31, 40), km(31, 40)];
    expect(primerosSinTramo(segmentos, [])).toEqual(km(0, 30));
    // Los tramos se conocen de a uno, en cualquier orden y en cualquier sentido.
    expect(primerosSinTramo(segmentos, [km(20, 10)])).toEqual(km(0, 10));
    expect(primerosSinTramo(segmentos, [km(20, 10), km(0, 10)])).toEqual(km(20, 30));
    expect(primerosSinTramo(segmentos, [km(20, 10), km(0, 10), km(20, 30)])).toEqual(km(31, 40));
    expect(primerosSinTramo(segmentos, [km(20, 10), km(0, 10), km(20, 30), km(31, 50)])).toBeNull();
  });

  it("REQ-TRA-005: la vía cambió de un día al otro si cambian los km que cubre o su velocidad, no si cambia solo dónde se corta", async () => {
    const red = crearRedEnMemoria();
    red.tramos = [
      { ...C3, kmHasta: 10 },
      { ...C3, kmDesde: 10, kmHasta: 20, hasta: "2027-04-06" },
      { ...C3, kmDesde: 20 },
    ];
    red.velocidades = [VIA];
    const conexion = {} as Parameters<typeof red.velocidadesDeTramo>[0];
    const el = (fecha: string) => red.velocidadesDeTramo(conexion, { ramal: "c3", fecha, kmDesde: 0, kmHasta: 30 });
    const [entera, conHueco] = [await el(DIA), await el("2027-04-06")];
    expect(cambiaLaVia(entera, conHueco)).toBe(true);
    expect(cambiaLaVia(conHueco, await el("2027-04-07"))).toBe(false);
    red.velocidades = [
      { ...VIA, kmHasta: 5 },
      { ...VIA, kmDesde: 5 },
    ];
    expect(cambiaLaVia(entera, await el(DIA))).toBe(false);
    red.velocidades = [{ ...VIA, kmHasta: 5 }];
    expect(cambiaLaVia(entera, await el(DIA))).toBe(true);
    red.velocidades = [{ ...VIA, kmPorHora: 50 }];
    expect(cambiaLaVia(entera, await el(DIA))).toBe(true);
  });
});
