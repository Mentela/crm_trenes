// Análisis de los listados de ramales del anexo I (REQ-RED-002 y REQ-RED-004): reglas puras, sin base.
import { describe, expect, it } from "vitest";
import { analizarListadoDeRamales, cerrarInforme, idDeRamal } from "./listadoDeRamales.ts";

const ENCABEZADO = "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion";
const ARCHIVO = "PBCP Urquiza anexo 1";

const listado = (...filas: string[]) => ({ archivo: ARCHIVO, contenido: [ENCABEZADO, ...filas].join("\n") });

const analizar = (contenido: { archivo: string; contenido: string }, limites: { ramal: string; km: number }[] = []) =>
  cerrarInforme(analizarListadoDeRamales(contenido, limites), []);

describe("analizarListadoDeRamales", () => {
  it("REQ-RED-002: cada fila queda como un tramo con todos sus campos y su origen, y la longitud es la diferencia de progresivas", () => {
    const { tramos, informe } = analizar(
      listado(
        "22;1;UC;Concordia – Federal;0,000;120,500;120,500;1;120,500;en operación",
        "22;2;F1;Embarcación – Pichanal;300,000;250,000;50,000;;;Sin operación",
      ),
    );
    expect(tramos).toEqual([
      {
        ramal: "uc",
        codigoDeRamal: "UC",
        entre: "Concordia – Federal",
        kmDesde: 0,
        kmHasta: 120.5,
        longitud: 120.5,
        longitudImpresa: 120.5,
        vias: 1,
        kmViaImpreso: 120.5,
        situacion: "en-operacion",
        alcance: "concesion",
        origen: { archivo: ARCHIVO, pagina: 22, fila: 1 },
        lineaDelArchivo: 2,
        texto: "22;1;UC;Concordia – Federal;0,000;120,500;120,500;1;120,500;en operación",
        observaciones: [],
      },
      expect.objectContaining({
        ramal: "f1",
        kmDesde: 300,
        kmHasta: 250,
        // Progresivas descendentes (técnico anexo III): la longitud es en valor absoluto.
        longitud: 50,
        vias: null,
        kmViaImpreso: null,
        situacion: "sin-operacion",
      }),
    ]);
    expect(informe.entradas).toEqual([]);
    expect(informe.filas).toEqual({ leidas: 2, cargadas: 2, observadas: 0, rechazadas: 0, totales: 0 });
  });

  it("REQ-RED-002: si la longitud impresa difiere de la calculada en más de 1 m, el tramo queda observado con las dos cifras", () => {
    const { tramos, informe } = analizar(
      listado(
        // PBCP Urquiza anexo 1, p. 22 (hallazgo 13, I2): 255,043 − 251,113 = 3,930 y el listado imprime 3,994.
        "22;7;U17;Paso de los Libres – Puente Internacional;251,113;255,043;3,994;;;en operación",
        // Un metro justo de diferencia se tolera.
        "22;8;U8;A – B;10,000;20,000;10,001;;;en operación",
      ),
    );
    expect(tramos.map((t) => [t.ramal, t.observaciones])).toEqual([
      ["u17", ["longitud-distinta"]],
      ["u8", []],
    ]);
    expect(informe.entradas).toEqual([
      {
        archivo: ARCHIVO,
        pagina: 22,
        fila: 7,
        lineaDelArchivo: 2,
        estado: "observada",
        motivo: "longitud-distinta",
        detalle: "El listado imprime 3,994 km y la diferencia de progresivas da 3,930 km (64 m de diferencia)",
        texto: "22;7;U17;Paso de los Libres – Puente Internacional;251,113;255,043;3,994;;;en operación",
      },
    ]);
    expect(informe.filas).toMatchObject({ cargadas: 2, observadas: 1, rechazadas: 0 });
  });

  it("REQ-RED-002: los tramos de un ramal no se superponen y los huecos entre ellos se listan con sus km", () => {
    const { tramos, informe } = analizar(
      listado(
        "21;1;UA;A – B;0,000;10,000;10,000;;;en operación",
        "21;2;UA;B – C;10,000;25,000;15,000;;;en operación",
        "21;3;UA;C – D;24,000;30,000;6,000;;;en operación",
        "21;4;UA;E – F;40,000;55,500;15,500;;;sin operación",
        "21;5;UB;G – H;5,000;0,000;5,000;;;sin operación",
        "21;6;UB;H – I;8,000;12,000;4,000;;;sin operación",
      ),
    );
    expect(tramos.map((t) => t.origen.fila)).toEqual([1, 2, 4, 5, 6]);
    expect(informe.entradas).toEqual([
      expect.objectContaining({
        pagina: 21,
        fila: 3,
        estado: "rechazada",
        motivo: "superposicion",
        detalle: "Se superpone con la fila 2 de la página 21 (km 10,000 a 25,000 del ramal UA)",
      }),
    ]);
    expect(informe.huecos).toEqual([
      { ramal: "ua", kmDesde: 25, kmHasta: 40, longitud: 15 },
      { ramal: "ub", kmDesde: 5, kmHasta: 8, longitud: 3 },
    ]);
  });

  it("REQ-RED-002: un tramo más allá de un límite de la concesión se carga marcado «fuera de la concesión»; uno que lo cruza se rechaza", () => {
    // PBCP Urquiza anexo 1, p. 22: la troncal UC termina en Garupá, km 582,400 (REQ-RED-007).
    const limites = [{ ramal: "uc", km: 582.4 }];
    const { tramos, informe } = analizar(
      listado(
        "22;1;UC;Apóstoles – Garupá;500,000;582,400;82,400;;;en operación",
        "22;2;UC;Garupá – Posadas;582,400;598,199;15,799;;;sin operación",
        "22;3;UC;Garupá – Encarnación;580,000;600,000;20,000;;;sin operación",
      ),
      limites,
    );
    expect(tramos.map((t) => [t.origen.fila, t.alcance, t.observaciones])).toEqual([
      [1, "concesion", []],
      [2, "fuera-de-la-concesion", ["fuera-de-la-concesion"]],
    ]);
    expect(informe.entradas).toEqual([
      expect.objectContaining({
        fila: 2,
        estado: "observada",
        motivo: "fuera-de-la-concesion",
        detalle: "Queda más allá del límite de la concesión del km 582,400: se carga marcado «fuera de la concesión»",
      }),
      expect.objectContaining({
        fila: 3,
        estado: "rechazada",
        motivo: "cruza-limite",
        detalle: "Cruza el límite de la concesión del km 582,400",
      }),
    ]);
  });

  it("REQ-RED-004: cada fila rechazada queda en el informe con archivo, página, fila, motivo y texto original", () => {
    const filas = [
      "22;1;;Sin ramal – X;0,000;10,000;10,000;;;en operación",
      "22;2;UA;Cero;15,000;15,000;0,000;;;en operación",
      "22;3;UA;Mal;1.200;5,000;3,800;;;en operación",
      "22;4;UA;A – B;20,000;30,000;10,000;;;en operación",
      "22;5;UA;A – B;30,000;20,000;10,000;;;en operación",
      "22;6;UA;Sin hasta;40,000;;10,000;;;en operación",
      "22;7;UA;Desalineada;50,000;60,000;10,000;en operación",
      "22;8;UA;Sin situación;70,000;80,000;10,000;;;a confirmar",
      "22;9;UA;Vías;90,000;95,000;5,000;dos;;en operación",
    ];
    const { tramos, informe } = analizar(listado(...filas));
    expect(tramos.map((t) => t.origen.fila)).toEqual([4]);
    expect(informe.entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [1, "rechazada", "sin-ramal"],
      [2, "rechazada", "longitud-cero"],
      [3, "rechazada", "progresiva-invalida"],
      [5, "rechazada", "duplicado"],
      [6, "rechazada", "celda-vacia"],
      [7, "rechazada", "fila-desalineada"],
      [8, "rechazada", "situacion-invalida"],
      [9, "rechazada", "numero-invalido"],
    ]);
    informe.entradas.forEach((entrada, i) => {
      const fila = i < 3 ? i : i + 1;
      expect(entrada).toMatchObject({ archivo: ARCHIVO, pagina: 22, texto: filas[fila] });
      expect(entrada.detalle).not.toBe("");
    });
    expect(informe.filas).toEqual({ leidas: 9, cargadas: 1, observadas: 0, rechazadas: 8, totales: 0 });
  });

  it("REQ-RED-004: las filas rechazadas después, con datos de la base, salen de los tramos y entran al informe", () => {
    const analizado = analizarListadoDeRamales(
      listado("22;1;UA;A – B;0,000;10,000;10,000;;;en operación", "22;2;UB;C – D;0,000;10,000;10,000;;;en operación"),
      [],
    );
    const { tramos, informe } = cerrarInforme(analizado, [
      { lineaDelArchivo: 3, motivo: "ramal-de-otra-linea", detalle: "El ramal ub es de la línea belgrano" },
    ]);
    expect(tramos.map((t) => t.ramal)).toEqual(["ua"]);
    expect(informe.entradas).toEqual([
      expect.objectContaining({ fila: 2, estado: "rechazada", motivo: "ramal-de-otra-linea" }),
    ]);
    expect(informe.totales.kmDeRamal.calculado).toBe(10);
  });
});

describe("totales por línea", () => {
  it("REQ-RED-002: calcula en operación, sin operación y km de ramal, y los devuelve junto a los impresos", () => {
    // PBCP Belgrano anexo 1, p. 22 (hallazgo 10, LB-26): imprime 4.166,919 en operación, 2.998,173 sin operación y
    // 7480,563 de total, que no es la suma (7.165,092).
    const { informe } = analizar(
      listado(
        "22;1;C;A – B;0,000;100,000;100,000;;;en operación",
        "22;2;C3;C – D;0,000;50,500;50,500;;;sin operación",
        "22;60;TOTAL;en operación;;;4.166,919;;;",
        "22;61;TOTAL;sin operación;;;2.998,173;;;",
        "22;62;TOTAL;;;;7480,563;;;",
      ),
    );
    expect(informe.totales).toEqual({
      enOperacion: { calculado: 100, impreso: 4166.919, diferencia: -4066.919 },
      sinOperacion: { calculado: 50.5, impreso: 2998.173, diferencia: -2947.673 },
      kmDeRamal: { calculado: 150.5, impreso: 7480.563, diferencia: -7330.063 },
      // Sin el número de vías en todas las filas, el km-vía no se calcula: no se supone una vía.
      kmVia: { calculado: null, impreso: null, diferencia: null },
      kmViaEnOperacion: { calculado: null, impreso: null, diferencia: null },
      kmViaSinOperacion: { calculado: null, impreso: null, diferencia: null },
    });
    expect(informe.filas).toEqual({ leidas: 5, cargadas: 2, observadas: 0, rechazadas: 0, totales: 3 });
  });

  it("REQ-RED-002: con el número de vías calcula el km-vía por situación y observa el km-vía impreso que no cierra", () => {
    // PBCP San Martín anexo 1, p. 24 (hallazgo 12, SM-22): el listado trae N° de vías y km-vía.
    const { tramos, informe } = analizar(
      listado(
        "24;1;SA;Retiro – Pilar;0,000;10,000;10,000;2;20,000;en operación",
        "24;2;SB;X – Y;0,000;5,000;5,000;1;6,000;sin operación",
        "24;50;TOTAL;km de ramal;;;15,000;;;",
        "24;51;TOTAL;km-vía;;;;;26,000;",
        "24;52;TOTAL;km-vía en operación;;;;;20,000;",
        "24;53;TOTAL;km-vía sin operación;;;;;6,000;",
        "24;54;TOTAL;cosa rara;;;1,000;;;",
      ),
    );
    expect(tramos.map((t) => t.observaciones)).toEqual([[], ["km-via-distinto"]]);
    expect(informe.totales).toMatchObject({
      kmDeRamal: { calculado: 15, impreso: 15, diferencia: 0 },
      kmVia: { calculado: 25, impreso: 26, diferencia: -1 },
      kmViaEnOperacion: { calculado: 20, impreso: 20, diferencia: 0 },
      kmViaSinOperacion: { calculado: 5, impreso: 6, diferencia: -1 },
    });
    expect(informe.entradas.map((e) => [e.fila, e.estado, e.motivo])).toEqual([
      [2, "observada", "km-via-distinto"],
      [54, "observada", "total-desconocido"],
    ]);
  });
});

describe("idDeRamal", () => {
  it("REQ-RED-002: el código impreso del ramal pasa al id de la red en minúsculas, sin tildes y con guiones", () => {
    expect(idDeRamal("C14")).toBe("c14");
    expect(idDeRamal(" Nueva Traza ")).toBe("nueva-traza");
    expect(idDeRamal("Empalme Ñandú")).toBe("empalme-nandu");
    expect(idDeRamal("—")).toBeNull();
  });
});
