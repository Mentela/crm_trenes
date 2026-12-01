import { describe, expect, it } from "vitest";
import { normalizarKm } from "../dominio/km.ts";
import { SITUACIONES_DE_TRAMO } from "../dominio/situacion.ts";
import { esFechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import {
  armarTira,
  type CercanosDelRamal,
  cercaniaDelRamal,
  claveDeSituacion,
  consultaDe,
  type Extension,
  esFecha,
  extensionDe,
  fechaCorta,
  hoyEnArgentina,
  kmCorto,
  kmEnElTramo,
  kmEnFraccion,
  kmMedio,
  leerKm,
  parametrosDeFicha,
  posicionEn,
  ramalesDeLaVista,
  ramalQueRige,
  rangoDeKm,
  rutaDeLaFicha,
  situacionesPorTramo,
  type TramoDeLaRed,
  textoDeCampo,
  VISTA_DE_SITUACION,
} from "./modelo.ts";

const tramo = (cambios: Partial<TramoDeLaRed>): TramoDeLaRed => ({
  tramoId: "1",
  versionId: "1",
  linea: "belgrano",
  ramal: "c3",
  kmDesde: 0,
  kmHasta: 100,
  origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila: 3 },
  vigenteDesde: "2027-03-01",
  vigenteHasta: null,
  cambio: null,
  ...cambios,
});

const sinCercanos: CercanosDelRamal = { estaciones: [], pasosANivel: [], obrasDeArte: [] };

describe("modelo de las pantallas de la red", () => {
  it("la fecha de hoy es la de la Argentina (UTC−3), no la del navegador, como en el dominio", () => {
    expect(hoyEnArgentina(new Date("2027-03-02T02:59:00Z"))).toBe("2027-03-01");
    expect(hoyEnArgentina(new Date("2027-03-02T03:00:00Z"))).toBe("2027-03-02");
    const ahora = new Date("2027-12-31T23:30:00Z");
    expect(hoyEnArgentina(ahora)).toBe(fechaCivilEnArgentina(ahora));
    for (const fecha of ["2027-03-01", "2028-02-29", "2027-02-29", "2027-13-01", "27-03-01", "", "2027-3-1"]) {
      expect(esFecha(fecha)).toBe(esFechaCivil(fecha));
    }
  });

  it("REQ-RED-003: el km escrito a mano se lee con las mismas reglas que normalizarKm del dominio", () => {
    const entradas = ["12,345", "km 1.234,5", "Km. 7 165,092", "7.5", "1.200", "1,2345", "1,2340", "-3,5", "doce"];
    for (const texto of [...entradas, "1.2.3", "1,2,3", "12,3a", "1.20,5", "999999,999", "1000000"]) {
      let delDominio: number | null;
      try {
        delDominio = normalizarKm(texto);
      } catch {
        delDominio = null;
      }
      const leido = leerKm(texto);
      expect("km" in leido ? leido.km : null, texto).toBe(delDominio);
    }
    expect(leerKm("1.200")).toEqual({
      error: "«1.200» es ambiguo (punto de miles o decimal): escribilo con coma, como 1.200,000 o 1,200.",
    });
    expect(leerKm("1000000")).toEqual({ error: "El km va de -999.999,999 a 999.999,999." });
  });

  it("formatea km y fechas como se leen en la Argentina", () => {
    expect(kmCorto(1234.5)).toBe("1.234,500");
    expect(kmCorto(0)).toBe("0,000");
    expect(fechaCorta("2027-03-01")).toBe("01/03/2027");
    expect(rangoDeKm(10, 12.5)).toBe("km 10,000 a 12,500");
  });

  it("REQ-RED-003: lee el km que escribe la persona con coma decimal y rechaza lo que no es un km", () => {
    expect(leerKm("12,345")).toEqual({ km: 12.345 });
    expect(leerKm("km 1.234,5")).toEqual({ km: 1234.5 });
    expect(leerKm("7.5")).toEqual({ km: 7.5 });
    expect(leerKm("")).toEqual({ error: "Escribí un km, por ejemplo 12,345." });
    const malo = leerKm("doce");
    expect("error" in malo && malo.error).toContain("no es un km");
    const preciso = leerKm("1,2345");
    expect("error" in preciso && preciso.error).toContain("más precisión que el metro");
  });

  it("REQ-RED-003: un ramal ascendente se dibuja del km menor al mayor", () => {
    const extension = extensionDe([
      tramo({ kmDesde: 10, kmHasta: 40 }),
      tramo({ tramoId: "2", kmDesde: 0, kmHasta: 10 }),
    ]);
    expect(extension).toEqual({ inicio: 0, fin: 40, sentido: "ascendente" });
    expect(posicionEn(10, extension as Extension)).toBe(25);
    expect(kmEnFraccion(0.25, extension as Extension)).toBe(10);
  });

  it("REQ-RED-003: un ramal descendente (el F1 de Belgrano) se dibuja en su sentido: del km mayor al menor", () => {
    const extension = extensionDe([
      tramo({ kmDesde: 1300, kmHasta: 1250 }),
      tramo({ tramoId: "2", kmDesde: 1250, kmHasta: 1200 }),
    ]);
    expect(extension).toEqual({ inicio: 1300, fin: 1200, sentido: "descendente" });
    expect(posicionEn(1300, extension as Extension)).toBe(0);
    expect(posicionEn(1225, extension as Extension)).toBe(75);
    expect(kmEnFraccion(0.75, extension as Extension)).toBe(1225);
    expect(kmEnFraccion(2, extension as Extension)).toBe(1200);
  });

  it("sin tramos no hay extensión; un ramal puntual queda al medio", () => {
    expect(extensionDe([])).toBeNull();
    const punto = extensionDe([tramo({ kmDesde: 5, kmHasta: 5 })]) as Extension;
    expect(posicionEn(5, punto)).toBe(50);
    expect(kmEnFraccion(0.3, punto)).toBe(5);
  });

  it("el km medio de un tramo, a la milésima", () => {
    expect(kmMedio({ kmDesde: 0, kmHasta: 0.003 })).toBe(0.002);
    expect(kmMedio({ kmDesde: 20, kmHasta: 10 })).toBe(15);
  });

  it("REQ-RED-005: cada situación del tramo tiene su texto, y la clave sale de la ficha", () => {
    for (const s of SITUACIONES_DE_TRAMO) expect(VISTA_DE_SITUACION[s].texto).toBeTruthy();
    expect(claveDeSituacion(null)).toBe("sin-situacion");
    expect(claveDeSituacion("fuera de la concesión")).toBe("fuera-de-la-concesion");
    expect(
      claveDeSituacion({
        situacionId: "9",
        tramoId: "1",
        linea: "belgrano",
        ramal: "c3",
        situacion: "clausurado-transitorio",
        causa: "Puente caído",
        habilitacion: null,
        vigenteDesde: "2027-01-01",
        vigenteHasta: null,
      }),
    ).toBe("clausurado-transitorio");
  });

  it("REQ-RED-001: arma la tira con los tramos en su lugar y lo que hay a lo largo, en el sentido del ramal", () => {
    const tira = armarTira({
      ramal: "f1",
      tramos: [tramo({ tramoId: "1", kmDesde: 100, kmHasta: 60 }), tramo({ tramoId: "2", kmDesde: 60, kmHasta: 0 })],
      situaciones: { "1": "en-operacion", "2": "sin-operacion" },
      cercanos: {
        estaciones: [
          {
            estacionId: "e1",
            nombre: "Cevil Pozo",
            ramal: "f1",
            km: 20,
            distanciaKm: 30,
            tipo: "estacion",
            coordenadas: null,
            vigenteDesde: "2020-01-01",
            vigenteHasta: null,
          },
        ],
        pasosANivel: [
          {
            pasoANivelId: "p1",
            linea: "belgrano",
            ramal: "f1",
            km: 80,
            distanciaKm: 30,
            denominacion: "Ruta 9",
            tipo: "vehicular",
            caracter: "publico",
            proteccion: "barrera-automatica",
            zonaUrbana: { sinDato: true, texto: "S/D" },
          },
        ],
        obrasDeArte: [
          {
            obraDeArteId: "o1",
            linea: "belgrano",
            ramal: "f1",
            km: 50,
            distanciaKm: 0,
            tipo: "puente-metalico",
            tablero: "abierto",
            alcance: "concesion",
            calificacion: {
              calificacion: "regular",
              valorOriginal: "R",
              fecha: "2026-01-01",
              origen: "inventario-inicial",
            },
          },
        ],
      },
    });
    expect(tira.extension).toEqual({ inicio: 100, fin: 0, sentido: "descendente" });
    expect(tira.tramos.map((t) => [t.tramoId, t.desde, t.largo, t.situacion])).toEqual([
      ["1", 0, 40, "en-operacion"],
      ["2", 40, 60, "sin-operacion"],
    ]);
    // En el sentido del ramal: del km 100 al 0.
    expect(tira.marcas.map((m) => [m.tipo, m.km, m.en, m.nombre])).toEqual([
      ["paso-a-nivel", 80, 20, "Ruta 9"],
      ["obra-de-arte", 50, 50, "Puente metálico"],
      ["estacion", 20, 80, "Cevil Pozo"],
    ]);
    expect(tira.marcas[0]?.detalle).toBe("Vehicular · Barrera automática");
    expect(tira.marcas[1]?.detalle).toBe("Tablero abierto · Regular");
    expect(tira.marcas[2]?.detalle).toBe("Estación");
    expect(tira.descripcion).toBe(
      "Ramal F1, del km 100,000 al 0,000 (descendente): km 100,000 a 60,000 en operación; km 60,000 a 0,000 sin operación. 1 estación, 1 paso a nivel y 1 obra de arte.",
    );
  });

  it("un tramo sin situación consultada queda «sin situación registrada»; sin tramos, la tira está vacía", () => {
    const tira = armarTira({ ramal: "c3", tramos: [tramo({})], situaciones: {}, cercanos: sinCercanos });
    expect(tira.tramos[0]?.situacion).toBe("sin-situacion");
    expect(tira.descripcion).toContain("sin situación registrada");
    const vacia = armarTira({ ramal: "c3", tramos: [], situaciones: {}, cercanos: sinCercanos });
    expect(vacia.extension).toBeNull();
    expect(vacia.marcas).toEqual([]);
  });

  it("un campo «sin dato» se dice con el texto del anexo", () => {
    expect(textoDeCampo({ sinDato: true, texto: "S/D" })).toBe("Sin dato («S/D»)");
    expect(textoDeCampo({ sinDato: true, texto: "" })).toBe("Sin dato");
    expect(textoDeCampo("barrera-manual", { "barrera-manual": "Barrera manual" })).toBe("Barrera manual");
    expect(textoDeCampo(true)).toBe("Sí");
    expect(textoDeCampo(null)).toBe("—");
  });

  it("la query va sin los filtros vacíos", () => {
    expect(consultaDe({ fecha: "2027-03-01", ramal: "c3", km: 0, linea: null, x: undefined, y: "" })).toBe(
      "?fecha=2027-03-01&ramal=c3&km=0",
    );
    expect(consultaDe({})).toBe("");
  });

  it("la dirección de la ficha lleva la fecha, el ramal y el km, y se lee de vuelta", () => {
    const ruta = rutaDeLaFicha({ fecha: "2027-03-01", ramal: "c3", km: 12.345 });
    expect(ruta).toBe("/modulos/red/ficha/2027-03-01/c3/12.345");
    expect(parametrosDeFicha({ fecha: "2027-03-01", ramal: "c3", km: "12.345" })).toEqual({
      fecha: "2027-03-01",
      ramal: "c3",
      km: 12.345,
    });
    expect(parametrosDeFicha({ fecha: "2027-02-30", ramal: "c3", km: "1" })).toBeNull();
    expect(parametrosDeFicha({ fecha: "2027-03-01", ramal: "C 3", km: "1" })).toBeNull();
    expect(parametrosDeFicha({ fecha: "2027-03-01", ramal: "c3", km: "uno" })).toBeNull();
    expect(parametrosDeFicha({})).toBeNull();
  });

  it("el selector ofrece los ramales de la línea de la barra, y rige el elegido, el de la barra o el primero", () => {
    const datos = {
      lineas: [
        {
          codigo: "belgrano",
          nombre: "Belgrano",
          ramales: [
            { id: "c3", nombre: "C3" },
            { id: "f1", nombre: "F1" },
          ],
        },
        { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "u1", nombre: "U1" }] },
        { codigo: "san-martin", nombre: "San Martín", ramales: [] },
      ],
    };
    expect(ramalesDeLaVista(datos, null).map((l) => l.codigo)).toEqual(["belgrano", "urquiza"]);
    expect(ramalesDeLaVista(datos, "urquiza").map((l) => l.codigo)).toEqual(["urquiza"]);
    expect(ramalesDeLaVista(datos, "san-martin").map((l) => l.codigo)).toEqual(["belgrano", "urquiza"]);
    const lineas = ramalesDeLaVista(datos, null);
    expect(ramalQueRige(lineas, "u1", "f1")).toBe("u1");
    expect(ramalQueRige(lineas, "x9", "f1")).toBe("f1");
    expect(ramalQueRige(lineas, null, null)).toBe("c3");
    expect(ramalQueRige([], null, "f1")).toBeNull();
  });
});

describe("la tira en lote y sin superposiciones (T1-101)", () => {
  const estacion = (estacionId: string, km: number) => ({
    estacionId,
    nombre: `Estación ${estacionId}`,
    ramal: "c3",
    km,
    distanciaKm: 0,
    tipo: "estacion" as const,
    coordenadas: null,
    vigenteDesde: "2020-01-01",
    vigenteHasta: null,
  });

  it("REQ-RED-005: la situación de cada tramo sale del pedido en lote; la que no vino queda «sin situación registrada»", () => {
    const situaciones = situacionesPorTramo({
      fecha: "2027-03-01",
      ramal: "c3",
      situaciones: [
        {
          situacionId: "s1",
          tramoId: "1",
          linea: "belgrano",
          ramal: "c3",
          situacion: "sin-circulacion",
          causa: "Crecida",
          habilitacion: null,
          vigenteDesde: "2027-01-01",
          vigenteHasta: null,
        },
      ],
    });
    expect(situaciones).toEqual({ "1": "sin-circulacion" });
    const tira = armarTira({
      ramal: "c3",
      tramos: [tramo({ tramoId: "1", kmDesde: 0, kmHasta: 10 }), tramo({ tramoId: "2", kmDesde: 10, kmHasta: 20 })],
      situaciones,
      cercanos: sinCercanos,
    });
    expect(tira.tramos.map((t) => t.situacion)).toEqual(["sin-circulacion", "sin-situacion"]);
  });

  it("REQ-RED-005: si no se pudo traer la situación, cada tramo dice que no está disponible (no que no tiene)", () => {
    const tira = armarTira({ ramal: "c3", tramos: [tramo({})], situaciones: null, cercanos: sinCercanos });
    expect(tira.tramos[0]?.situacion).toBe("situacion-no-disponible");
    expect(VISTA_DE_SITUACION["situacion-no-disponible"].texto).toBe("Situación no disponible");
    expect(tira.descripcion).toContain("situación no disponible");
  });

  it("REQ-RED-001: la tira se reparte en columnas, una por tramo y una por hueco, con el peso de sus km", () => {
    const tira = armarTira({
      ramal: "c3",
      tramos: [tramo({ tramoId: "2", kmDesde: 20, kmHasta: 40 }), tramo({ tramoId: "1", kmDesde: 0, kmHasta: 10 })],
      situaciones: {},
      cercanos: { ...sinCercanos, estaciones: [estacion("a", 5), estacion("b", 15), estacion("c", 40)] },
    });
    expect(tira.segmentos).toEqual([
      { tramoId: "1", peso: 25 },
      { tramoId: null, peso: 25 },
      { tramoId: "2", peso: 50 },
    ]);
    expect(tira.tramos.map((t) => [t.tramoId, t.columna])).toEqual([
      ["1", 1],
      ["2", 3],
    ]);
    // Cada marca cae en su columna, en su lugar dentro de ella.
    expect(tira.marcas.map((m) => [m.km, m.columna, m.enColumna])).toEqual([
      [5, 1, 50],
      [15, 2, 50],
      [40, 3, 100],
    ]);
  });

  it("REQ-RED-001: un tramo muy corto tiene su propia columna y dos tramos que se pisan no se superponen", () => {
    const tira = armarTira({
      ramal: "c3",
      tramos: [
        tramo({ tramoId: "1", kmDesde: 0, kmHasta: 999.999 }),
        tramo({ tramoId: "2", kmDesde: 999.999, kmHasta: 1000 }),
        tramo({ tramoId: "3", kmDesde: 990, kmHasta: 995 }),
      ],
      situaciones: {},
      cercanos: sinCercanos,
    });
    expect(tira.segmentos.map((s) => s.tramoId)).toEqual(["1", "3", "2"]);
    expect(tira.tramos.map((t) => t.columna)).toEqual([1, 2, 3]);
    const pesos = tira.segmentos.map((s) => s.peso);
    expect(pesos.every((p) => p >= 0)).toBe(true);
    expect(pesos.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });

  it("REQ-RED-035: el km tocado dentro de un tramo, en el sentido del ramal y a la milésima", () => {
    const asc: Extension = { inicio: 0, fin: 40, sentido: "ascendente" };
    const desc: Extension = { inicio: 100, fin: 0, sentido: "descendente" };
    expect(kmEnElTramo({ kmDesde: 10, kmHasta: 20 }, 0.25, asc)).toBe(12.5);
    expect(kmEnElTramo({ kmDesde: 100, kmHasta: 60 }, 0.25, desc)).toBe(90);
    expect(kmEnElTramo({ kmDesde: 60, kmHasta: 100 }, 0.25, desc)).toBe(90);
    expect(kmEnElTramo({ kmDesde: 10, kmHasta: 20 }, 1.5, asc)).toBe(20);
    expect(kmEnElTramo({ kmDesde: 0, kmHasta: 0.001 }, 0.3333, asc)).toBe(0);
  });

  it("lo cercano se pide desde el medio del ramal con un radio que lo cubre entero, o se avisa que no alcanza", () => {
    expect(cercaniaDelRamal({ inicio: 0, fin: 40, sentido: "ascendente" })).toEqual({
      km: 20,
      distanciaKm: 20,
      completa: true,
    });
    expect(cercaniaDelRamal({ inicio: 100, fin: 0.002, sentido: "descendente" })).toEqual({
      km: 50.001,
      distanciaKm: 49.999,
      completa: true,
    });
    // El radio cubre los dos extremos aunque el largo no sea par en metros.
    const { km, distanciaKm } = cercaniaDelRamal({ inicio: 0, fin: 0.003, sentido: "ascendente" });
    expect(km - distanciaKm).toBeLessThanOrEqual(0);
    expect(km + distanciaKm).toBeGreaterThanOrEqual(0.003);
    // Más de 2.000 km no entra en el radio máximo de la ficha: se pide hasta ahí y se avisa.
    expect(cercaniaDelRamal({ inicio: 0, fin: 2500, sentido: "ascendente" })).toEqual({
      km: 1250,
      distanciaKm: 1000,
      completa: false,
    });
  });
});
