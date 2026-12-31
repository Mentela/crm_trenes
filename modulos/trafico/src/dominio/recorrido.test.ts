// El recorrido de un surco contra la velocidad de la vía (REQ-TRA-005; T2-09), sin base. El recorrido por ruta está en
// `http/surcos.test.ts`.
import type { VelocidadesDeTramo } from "@crm/red-ferroviaria/contratos";
import { describe, expect, it } from "vitest";
import { crearRedEnMemoria, precaucion, type ViaEnMemoria } from "../redEnMemoria.test-utils.ts";
import { cambiosDeLaRed, lecturasDe, medirRecorrido, type Punto, salidasDespuesDe } from "./recorrido.ts";

const DIA = "2027-04-05";
const punto = (km: number, llega: number, sale = llega, ramal = "c3"): Punto => ({ ramal, km, llega, sale });

async function medir(
  puntos: Punto[],
  vias: ViaEnMemoria[],
  precauciones: (Parameters<typeof precaucion>[0] & { ramal?: string })[] = [],
) {
  const red = crearRedEnMemoria();
  red.vias = vias;
  red.precauciones = precauciones.map((p) => ({ ramal: "c3", ...precaucion(p) }));
  const lecturas: VelocidadesDeTramo[] = [];
  for (const lectura of lecturasDe(puntos, DIA)) {
    lecturas.push(await red.velocidadesDeTramo({} as Parameters<typeof red.velocidadesDeTramo>[0], lectura));
  }
  return medirRecorrido(puntos, DIA, lecturas);
}
const VIA: ViaEnMemoria = { ramal: "c3", kmDesde: 0, kmHasta: 100, kmPorHora: 60 };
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
    const vias: ViaEnMemoria[] = [
      { ...VIA, via: "ascendente", kmPorHora: 90 },
      { ...VIA, via: "descendente", kmPorHora: 45 },
    ];
    expect(await mensajes([punto(0, 0), punto(30, 40)], vias)).toEqual([]);
    expect(await mensajes([punto(0, 0), punto(30, 39)], vias)).toHaveLength(1);
  });

  it("REQ-TRA-005: donde falta la velocidad es «sin dato», nunca la del tramo de al lado ni la de la otra vía", async () => {
    const vias: ViaEnMemoria[] = [
      { ...VIA, kmHasta: 10 },
      { ...VIA, kmDesde: 10, kmHasta: 20, kmPorHora: null },
      { ...VIA, kmDesde: 20, kmHasta: 30, via: "ascendente" },
      { ...VIA, kmDesde: 20, kmHasta: 30, via: "descendente", kmPorHora: null },
      // Entre el 30 y el 31 no hay vía.
      { ...VIA, kmDesde: 31, kmHasta: 40 },
    ];
    // Los 19 km medidos piden 19 min; con la velocidad de al lado en el resto pedirían 40.
    const { impedimentos, kmSinVelocidad } = await medir([punto(0, 0), punto(40, 19)], vias);
    expect(impedimentos).toEqual([]);
    expect(kmSinVelocidad).toEqual([
      { ramal: "c3", kmDesde: 10, kmHasta: 30, porque: "sin-dato" },
      { ramal: "c3", kmDesde: 30, kmHasta: 31, porque: "sin-via" },
    ]);
    // Lo que sí se sabe alcanza para rechazarlo.
    expect(await mensajes([punto(0, 0), punto(40, 18)], vias)).toHaveLength(1);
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
    const sinDato = [{ ...VIA, kmPorHora: null }];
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
    red.vias = [{ ...VIA, desde: "2027-04-01", hasta: "2027-05-01" }];
    // Termina el 9 a las 22:00 de la Argentina: el 9 todavía rige.
    const p = precaucion({ rigeDesde: "2027-04-05T12:00:00.000Z", rigeHasta: "2027-04-10T01:00:00.000Z" });
    red.precauciones = [{ ramal: "c3", ...p }];
    const conexion = {} as Parameters<typeof red.velocidadesDeTramo>[0];
    const lectura = await red.velocidadesDeTramo(conexion, { ramal: "c3", fecha: DIA, kmDesde: 0, kmHasta: 20 });
    const tramos = [{ vigenteDesde: "2027-03-01", vigenteHasta: "2028-01-01" }];
    expect(cambiosDeLaRed(lectura, tramos, DIA).sort()).toEqual(["2027-04-10", "2027-05-01", "2028-01-01"]);
    expect(cambiosDeLaRed(lectura, [], "2027-03-15").sort()).toContain("2027-04-05");
  });
});
