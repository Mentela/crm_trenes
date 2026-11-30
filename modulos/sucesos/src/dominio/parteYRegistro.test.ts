import { describe, expect, it } from "vitest";
import {
  type DatosDelRegistro,
  diasSinParte,
  type FirmaDelInformeConjunto,
  filaDelRegistro,
  informeConjuntoAlCorte,
  parteDiario,
  relojDeRemision,
  type SucesoDelParte,
  semestreDe,
  semestreDeLaConcesion,
  semestresHasta,
} from "./parteYRegistro.ts";

const ar = (local: string) => new Date(`${local}-03:00`);
const iso = (local: string) => ar(local).toISOString();

/** TdP a las 0 h del 1 de marzo de 2027 (hora argentina). */
const TDP = ar("2027-03-01T00:00:00");

const suceso = (id: string, cambios: Partial<SucesoDelParte> = {}): SucesoDelParte => ({
  id,
  numero: `BEL-2027-${id}`,
  linea: "belgrano",
  ramal: "c3",
  km: 100,
  horaSuceso: ar("2027-07-06T10:00:00"),
  clase: "incidente",
  categoria: "incidencia",
  subtipo: null,
  gravedad: "incidente",
  interrumpe: false,
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  inicioTrabajos: null,
  normalizadoEn: null,
  cerradoEn: null,
  ...cambios,
});

describe("semestres de la concesión", () => {
  it("REQ-SUC-014: se cuentan desde la toma de posesión, de seis meses cada uno y sin huecos", () => {
    expect(semestreDeLaConcesion(TDP, 1)).toEqual({
      numero: 1,
      desde: "2027-03-01",
      hasta: "2027-08-31",
      inicio: ar("2027-03-01T00:00:00"),
      fin: ar("2027-08-31T23:59:59.999"),
    });
    expect(semestreDeLaConcesion(TDP, 2)).toMatchObject({ desde: "2027-09-01", hasta: "2028-02-29" });
    expect(semestreDeLaConcesion(TDP, 3)).toMatchObject({ desde: "2028-03-01", hasta: "2028-08-31" });
  });

  it("REQ-SUC-014: una TdP a fin de mes no deja días afuera ni repetidos", () => {
    const tdp = ar("2027-08-31T00:00:00");
    expect(semestreDeLaConcesion(tdp, 1)).toMatchObject({ desde: "2027-08-31", hasta: "2028-02-28" });
    expect(semestreDeLaConcesion(tdp, 2)).toMatchObject({ desde: "2028-02-29", hasta: "2028-08-30" });
  });

  it("REQ-SUC-014: el semestre de una fecha; antes de la TdP no hay", () => {
    expect(semestreDe(TDP, "2027-03-01")).toBe(1);
    expect(semestreDe(TDP, "2027-08-31")).toBe(1);
    expect(semestreDe(TDP, "2027-09-01")).toBe(2);
    expect(semestreDe(TDP, "2030-02-28")).toBe(6);
    expect(semestreDe(TDP, "2027-02-28")).toBeNull();
  });

  it("REQ-SUC-014: los semestres hasta hoy, el más reciente primero y con el que está en curso sin cerrar", () => {
    expect(semestresHasta(TDP, "2027-09-01")).toEqual([
      { numero: 2, desde: "2027-09-01", hasta: "2028-02-29", cerrado: false },
      { numero: 1, desde: "2027-03-01", hasta: "2027-08-31", cerrado: true },
    ]);
    expect(semestresHasta(TDP, "2027-03-01")).toEqual([
      { numero: 1, desde: "2027-03-01", hasta: "2027-08-31", cerrado: false },
    ]);
    expect(semestresHasta(TDP, "2027-02-28")).toEqual([]);
  });

  it("rechaza un número de semestre que no es un entero positivo", () => {
    expect(() => semestreDeLaConcesion(TDP, 0)).toThrow();
    expect(() => semestreDeLaConcesion(TDP, 1.5)).toThrow();
  });
});

describe("reloj de remisión del registro semestral", () => {
  const primero = semestreDeLaConcesion(TDP, 1);

  it("REQ-SUC-014: vence a los días configurados del cierre del semestre y avisa antes", () => {
    const opciones = { diasParaRemitir: 30, avisoDiasAntes: 10 };
    const enCurso = relojDeRemision(primero, opciones, null, ar("2027-09-05T12:00:00"));
    expect(enCurso).toEqual({
      vence: ar("2027-09-30T23:59:59.999"),
      avisoDesde: ar("2027-09-20T23:59:59.999"),
      estado: "en_curso",
    });
    expect(relojDeRemision(primero, opciones, null, ar("2027-09-25T12:00:00")).estado).toBe("por_vencer");
    expect(relojDeRemision(primero, opciones, null, ar("2027-10-01T00:00:00")).estado).toBe("vencido");
    // Con otra fecha de remisión configurada, otro vencimiento.
    expect(
      relojDeRemision(primero, { diasParaRemitir: 15, avisoDiasAntes: 5 }, null, ar("2027-09-05T12:00:00")),
    ).toMatchObject({ vence: ar("2027-09-15T23:59:59.999"), estado: "en_curso" });
  });

  it("REQ-SUC-014: el envío lo cumple, a tiempo o tarde", () => {
    const opciones = { diasParaRemitir: 30, avisoDiasAntes: 10 };
    expect(relojDeRemision(primero, opciones, ar("2027-09-10T09:00:00"), ar("2027-12-01T00:00:00")).estado).toBe(
      "cumplido",
    );
    expect(relojDeRemision(primero, opciones, ar("2027-10-02T09:00:00"), ar("2027-12-01T00:00:00")).estado).toBe(
      "cumplido_tarde",
    );
  });

  it("rechaza una configuración inválida", () => {
    expect(() => relojDeRemision(primero, { diasParaRemitir: 0, avisoDiasAntes: 10 }, null, TDP)).toThrow();
    expect(() => relojDeRemision(primero, { diasParaRemitir: 30, avisoDiasAntes: -1 }, null, TDP)).toThrow();
  });
});

describe("día sin parte enviado", () => {
  it("REQ-SUC-018: el parte del día D vence al terminar D+1; sin envío, el día queda sin parte", () => {
    const dias = diasSinParte({
      tomaDePosesion: TDP,
      hoy: "2027-07-10",
      enviados: new Set(["2027-07-05", "2027-07-07"]),
      ventanaDias: 7,
    });
    expect(dias).toEqual([
      { dia: "2027-07-02", vence: ar("2027-07-03T23:59:59.999") },
      { dia: "2027-07-03", vence: ar("2027-07-04T23:59:59.999") },
      { dia: "2027-07-04", vence: ar("2027-07-05T23:59:59.999") },
      { dia: "2027-07-06", vence: ar("2027-07-07T23:59:59.999") },
      { dia: "2027-07-08", vence: ar("2027-07-09T23:59:59.999") },
    ]);
  });

  it("REQ-SUC-018: antes de la TdP no hay parte que enviar", () => {
    expect(diasSinParte({ tomaDePosesion: TDP, hoy: "2027-03-03", enviados: new Set(), ventanaDias: 7 })).toEqual([
      { dia: "2027-03-01", vence: ar("2027-03-02T23:59:59.999") },
    ]);
    expect(diasSinParte({ tomaDePosesion: TDP, hoy: "2027-03-02", enviados: new Set(), ventanaDias: 7 })).toEqual([]);
  });
});

describe("contenido del parte diario", () => {
  const dia = "2027-07-06";
  const despues = ar("2027-07-08T12:00:00");

  it("REQ-SUC-018: el parte del día D tiene los sucesos de D, los anteriores abiertos, sus ampliaciones y los cortes de vía vigentes", () => {
    const delDia = suceso("0010", {
      horaSuceso: ar("2027-07-06T08:00:00"),
      clase: "accidente",
      categoria: "descarrilamiento",
      gravedad: "accidente_leve",
      interrumpe: true,
      inicioTrabajos: ar("2027-07-06T11:00:00"),
      normalizadoEn: ar("2027-07-07T09:00:00"),
    });
    const anteriorAbierto = suceso("0005", { horaSuceso: ar("2027-07-01T10:00:00") });
    const anteriorCortado = suceso("0004", {
      horaSuceso: ar("2027-06-30T22:00:00"),
      interrumpe: true,
      inicioTrabajos: ar("2027-07-01T08:00:00"),
    });
    const cerradoEseDia = suceso("0003", {
      horaSuceso: ar("2027-06-20T10:00:00"),
      normalizadoEn: ar("2027-06-20T12:00:00"),
      cerradoEn: ar("2027-07-06T15:00:00"),
    });
    const cerradoAntes = suceso("0002", {
      horaSuceso: ar("2027-06-10T10:00:00"),
      cerradoEn: ar("2027-07-05T10:00:00"),
    });
    const posterior = suceso("0011", { horaSuceso: ar("2027-07-07T10:00:00") });

    const parte = parteDiario({
      dia,
      ahora: despues,
      sucesos: [posterior, cerradoAntes, cerradoEseDia, anteriorCortado, anteriorAbierto, delDia],
      hitos: [
        { sucesoId: "0005", tipo: "medida_cumplida", en: ar("2027-07-06T09:30:00") },
        { sucesoId: "0005", tipo: "informe_firmado", en: ar("2027-07-05T09:30:00") },
        { sucesoId: "0002", tipo: "medida_cumplida", en: ar("2027-07-06T09:30:00") },
      ],
    });

    expect(parte.dia).toBe(dia);
    expect(parte.corte).toBe(iso("2027-07-06T23:59:59.999"));
    expect(parte.completo).toBe(true);
    expect(parte.novedadesDelDia.map((s) => s.sucesoId)).toEqual(["0010"]);
    // Los anteriores todavía abiertos al empezar el día, del más viejo al más nuevo.
    expect(parte.novedadesAnteriores.map((s) => s.sucesoId)).toEqual(["0003", "0004", "0005"]);
    // A la hora del corte el suceso del día todavía no se normalizó.
    expect(parte.novedadesDelDia[0]).toMatchObject({ normalizadoEn: null, cerradoEn: null, interrumpe: true });
    expect(parte.novedadesAnteriores[0]).toMatchObject({ cerradoEn: iso("2027-07-06T15:00:00") });
    expect(parte.ampliaciones).toEqual([
      { sucesoId: "0005", numero: "BEL-2027-0005", tipo: "medida_cumplida", en: iso("2027-07-06T09:30:00") },
      { sucesoId: "0010", numero: "BEL-2027-0010", tipo: "inicio_de_trabajos", en: iso("2027-07-06T11:00:00") },
      { sucesoId: "0003", numero: "BEL-2027-0003", tipo: "cierre", en: iso("2027-07-06T15:00:00") },
    ]);
    expect(parte.cortesDeVia).toEqual([
      {
        sucesoId: "0004",
        numero: "BEL-2027-0004",
        linea: "belgrano",
        ramal: "c3",
        km: 100,
        desde: iso("2027-06-30T22:00:00"),
        minutos: 6 * 24 * 60 + 2 * 60 - 1,
      },
      {
        sucesoId: "0010",
        numero: "BEL-2027-0010",
        linea: "belgrano",
        ramal: "c3",
        km: 100,
        desde: iso("2027-07-06T08:00:00"),
        minutos: 16 * 60 - 1,
      },
    ]);
  });

  it("REQ-SUC-018: el parte de hoy llega hasta ahora y queda marcado incompleto", () => {
    const ahora = ar("2027-07-06T12:00:00");
    const parte = parteDiario({
      dia,
      ahora,
      sucesos: [
        suceso("0001", { horaSuceso: ar("2027-07-06T09:00:00"), inicioTrabajos: ar("2027-07-06T13:00:00") }),
        suceso("0002", { horaSuceso: ar("2027-07-06T14:00:00") }),
      ],
      hitos: [],
    });
    expect(parte).toMatchObject({ corte: ahora.toISOString(), completo: false, ampliaciones: [] });
    expect(parte.novedadesDelDia.map((s) => s.sucesoId)).toEqual(["0001"]);
  });

  it("REQ-SUC-018: el mismo día da el mismo parte, en cualquier orden que lleguen los sucesos", () => {
    const sucesos = [
      suceso("0001", { horaSuceso: ar("2027-07-06T09:00:00") }),
      suceso("0002", { horaSuceso: ar("2027-07-06T09:00:00") }),
      suceso("0003", { horaSuceso: ar("2027-07-02T09:00:00"), interrumpe: true }),
    ];
    const uno = parteDiario({ dia, ahora: despues, sucesos, hitos: [] });
    const otro = parteDiario({ dia, ahora: ar("2027-08-01T00:00:00"), sucesos: [...sucesos].reverse(), hitos: [] });
    expect(otro).toEqual(uno);
  });
});

describe("informe conjunto al corte", () => {
  const firma = (version: number, firmante: string, en: string): FirmaDelInformeConjunto => ({
    documentoId: "doc-1",
    version,
    firmante,
    firmadoEn: ar(en),
  });

  it("REQ-SUC-014: cuenta solo la versión firmada por el concesionario y el operador hasta el corte", () => {
    const firmas = [
      firma(1, "concesionario", "2027-07-10T10:00:00"),
      firma(1, "operador", "2027-07-11T10:00:00"),
      firma(2, "concesionario", "2027-07-20T10:00:00"),
      firma(2, "operador", "2027-07-21T10:00:00"),
    ];
    expect(informeConjuntoAlCorte(firmas, ar("2027-07-10T12:00:00"))).toBeNull();
    expect(informeConjuntoAlCorte(firmas, ar("2027-07-20T12:00:00"))).toEqual({
      documentoId: "doc-1",
      version: 1,
      firmadoEn: iso("2027-07-11T10:00:00"),
    });
    expect(informeConjuntoAlCorte(firmas, ar("2027-08-01T00:00:00"))).toMatchObject({ version: 2 });
  });
});

describe("fila del registro semestral", () => {
  const corte = ar("2027-09-05T12:00:00");
  const datos = (cambios: Partial<DatosDelRegistro> = {}): DatosDelRegistro => ({
    suceso: {
      ...suceso("0007", {
        clase: "accidente",
        categoria: "descarrilamiento",
        subtipo: "falla_tecnica",
        gravedad: "accidente_leve",
        interrumpe: true,
        victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 2 },
      }),
      registro: "accidentes",
      conTerceros: false,
      danosViaM: 40,
      marcas: { incendio: false, derrame: true, danoAmbiental: false },
    },
    normalizacion: { normalizadoEn: ar("2027-07-06T20:00:00"), duracionMinutos: 600 },
    informe: { causas: ["Riel fisurado"], firmadoEn: ar("2027-07-20T10:00:00") },
    medidas: [
      {
        id: "med-2",
        origen: "cnrt",
        descripcion: "Ultrasonido del tramo",
        cumplidaEn: ar("2027-09-10T10:00:00"),
        verificadaEn: null,
      },
      {
        id: "med-1",
        origen: "investigacion",
        descripcion: "Reemplazo del riel",
        cumplidaEn: ar("2027-08-01T10:00:00"),
        verificadaEn: ar("2027-08-15T10:00:00"),
      },
    ],
    firmasConjuntas: [],
    ...cambios,
  });

  it("REQ-SUC-014: cada fila tiene los siete campos: fecha, lugar, tipología, causas presuntas, consecuencias, medidas adoptadas e informe conjunto", () => {
    const fila = filaDelRegistro(datos(), corte);
    expect(Object.keys(fila)).toEqual([
      "sucesoId",
      "numero",
      "fecha",
      "lugar",
      "tipologia",
      "causasPresuntas",
      "consecuencias",
      "medidasAdoptadas",
      "informeConjunto",
    ]);
    expect(fila).toEqual({
      sucesoId: "0007",
      numero: "BEL-2027-0007",
      fecha: iso("2027-07-06T10:00:00"),
      lugar: { linea: "belgrano", ramal: "c3", km: 100 },
      tipologia: {
        registro: "accidentes",
        clase: "accidente",
        categoria: "descarrilamiento",
        subtipo: "falla_tecnica",
        gravedad: "accidente_leve",
      },
      causasPresuntas: ["Riel fisurado"],
      consecuencias: {
        victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 2 },
        conTerceros: false,
        interrumpe: true,
        interrupcionMinutos: 600,
        danosViaM: 40,
        marcas: { incendio: false, derrame: true, danoAmbiental: false },
      },
      // Solo las cumplidas hasta el corte; la verificación también al corte.
      medidasAdoptadas: [
        {
          medidaId: "med-1",
          origen: "investigacion",
          descripcion: "Reemplazo del riel",
          cumplidaEn: iso("2027-08-01T10:00:00"),
          verificadaEn: iso("2027-08-15T10:00:00"),
        },
      ],
      informeConjunto: null,
    });
  });

  it("REQ-SUC-014: lo que pasó después del corte no cuenta (informe sin firmar, normalización posterior)", () => {
    const fila = filaDelRegistro(
      datos({
        normalizacion: { normalizadoEn: ar("2027-09-06T20:00:00"), duracionMinutos: 90_000 },
        informe: { causas: ["Riel fisurado"], firmadoEn: ar("2027-09-06T10:00:00") },
      }),
      corte,
    );
    expect(fila.causasPresuntas).toBeNull();
    expect(fila.consecuencias.interrupcionMinutos).toBeNull();
    expect(filaDelRegistro(datos({ informe: null, normalizacion: null }), corte).causasPresuntas).toBeNull();
  });
});
