// Plantillas del parte diario y del registro semestral que se remiten a la CNRT (T1-72; REQ-SUC-014, REQ-SUC-015 y
// REQ-SUC-018): campos, orden y huella fija de la versión 1.
import { type Bloque, generarInforme, leerMetadatos } from "@crm/informes";
import { describe, expect, it } from "vitest";
import {
  type DatosDelParteEmitido,
  type DatosDelRegistroEmitido,
  PLANTILLAS_A_LA_CNRT,
  parteDiarioDeNovedadesV1,
  registroSemestralDeSucesosV1,
} from "./plantillasALaCnrt.ts";

const corte = new Date("2027-09-09T08:00:00-03:00");
const ar = (local: string) => new Date(`${local}-03:00`).toISOString();
const encabezado = {
  empresa: "concesionaria",
  linea: "belgrano",
  corte: corte.toISOString(),
  leidoEn: ar("2027-09-09T08:05:00"),
};

const novedad = {
  numero: "BEL-2027-0042",
  hora: ar("2027-09-08T10:00:00"),
  ramal: "c3",
  km: 210.5,
  clase: "accidente" as const,
  tipologia: "Descarrilamientos · Por falla técnica",
  gravedad: "Accidente grave",
  interrumpe: true,
  victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 2 },
  normalizadoEn: null,
  cerradoEn: null,
};

const parte: DatosDelParteEmitido = {
  ...encabezado,
  dia: "2027-09-08",
  novedadesDelDia: [novedad],
  novedadesAnteriores: [
    {
      ...novedad,
      numero: "BEL-2027-0039",
      hora: ar("2027-09-05T22:30:00"),
      clase: "incidente",
      tipologia: "Señal transpuesta",
      gravedad: "Incidente",
      interrumpe: false,
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      cerradoEn: ar("2027-09-08T09:00:00"),
    },
  ],
  ampliaciones: [{ numero: "BEL-2027-0039", tipo: "Cierre del suceso", en: ar("2027-09-08T09:00:00") }],
  cortesDeVia: [{ numero: "BEL-2027-0042", ramal: "c3", km: 210.5, desde: ar("2027-09-08T10:00:00"), minutos: 1639 }],
};

const registro: DatosDelRegistroEmitido = {
  ...encabezado,
  semestre: { numero: 1, desde: "2027-03-01", hasta: "2027-08-31" },
  filas: [
    {
      numero: "BEL-2027-0021",
      fecha: ar("2027-05-10T10:00:00"),
      ramal: "c3",
      km: 138.42,
      registro: "accidentes",
      clase: "accidente",
      tipologia: "Descarrilamientos · Por falla técnica",
      gravedad: "Accidente grave",
      causas: ["Riel fisurado", "[reservado]"],
      consecuencias: {
        victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
        conTerceros: true,
        interrumpe: true,
        interrupcionMinutos: 600,
        normalizadoEn: ar("2027-05-10T20:00:00"),
        danosViaM: 1200,
        marcas: { incendio: false, derrame: true, danoAmbiental: false },
      },
      medidas: [
        {
          descripcion: "Reemplazo del riel",
          cumplidaEn: ar("2027-05-20T18:00:00"),
          verificadaEn: ar("2027-06-01T10:00:00"),
        },
      ],
      informeConjunto: { version: 2, firmadoEn: ar("2027-06-10T12:00:00") },
    },
    {
      numero: "BEL-2027-0030",
      fecha: ar("2027-07-15T10:00:00"),
      ramal: "c14",
      km: 12,
      registro: "incidencias",
      clase: "incidente",
      tipologia: "Señal transpuesta",
      gravedad: "Incidente",
      causas: null,
      consecuencias: {
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
        conTerceros: false,
        interrumpe: false,
        interrupcionMinutos: null,
        normalizadoEn: null,
        danosViaM: null,
        marcas: { incendio: false, derrame: false, danoAmbiental: false },
      },
      medidas: [],
      informeConjunto: null,
    },
  ],
};

/**
 * Huellas de los PDF de estos datos con la versión 1. Si alguna cambia, los documentos ya emitidos dejarían de poder
 * reproducirse: el cambio va en una versión nueva de la plantilla, nunca editando estas huellas (REQ-PLA-009). La del
 * registro se fijó de nuevo dentro de T1-72, antes de integrarla: todavía no se había emitido ningún documento.
 */
const HUELLA_DEL_PARTE_V1 = "8f1579feafff792db406c48c3068cecdd4b8f784158b3cb30a5c40138b980fd0";
const HUELLA_DEL_REGISTRO_V1 = "d16a4dc15c6904f7fc33952110fd825d8fa333adc4f94148ae855290ba80f94e";

const titulos = (bloques: Bloque[]) => bloques.flatMap((b) => (b.tipo === "seccion" ? [b.titulo] : []));
const tablas = (bloques: Bloque[]) =>
  bloques.filter((b): b is Extract<Bloque, { tipo: "tabla" }> => b.tipo === "tabla");

describe("plantillas a la CNRT v1", () => {
  it("REQ-SUC-018: el parte se reproduce byte a byte con la versión 1 (huella fija)", async () => {
    const generado = await generarInforme(parteDiarioDeNovedadesV1, { datos: parte, corte });
    expect(generado.huella).toBe(HUELLA_DEL_PARTE_V1);
    expect(await leerMetadatos(generado.pdf)).toMatchObject({ plantilla: "parte-diario-de-novedades", version: 1 });
  });

  it("REQ-SUC-015: el registro se reproduce byte a byte con la versión 1 (huella fija)", async () => {
    const generado = await generarInforme(registroSemestralDeSucesosV1, { datos: registro, corte });
    expect(generado.huella).toBe(HUELLA_DEL_REGISTRO_V1);
    expect(await leerMetadatos(generado.pdf)).toMatchObject({ plantilla: "registro-semestral-de-sucesos", version: 1 });
  });

  it("REQ-SUC-018: el parte lleva las cuatro partes del formulario /01, el día que informa y la fecha de emisión", () => {
    const { referencias, bloques } = parteDiarioDeNovedadesV1.componer(parte, { corte });
    expect(referencias).toEqual([
      "Corresponde a día: miércoles 8 de septiembre de 2027",
      "Fecha de emisión: 09/09/2027 08:05",
      "Cargado hasta: 09/09/2027 08:00 (hora argentina)",
      "Formulario SO-PE-001/01",
    ]);
    expect(titulos(bloques)).toEqual([
      "Novedades del día",
      "Novedades anteriores",
      "Ampliaciones de novedades del día y anteriores",
      "Cortes de vía vigentes al terminar el día",
    ]);
    const [delDia, anteriores, ampliaciones, cortes] = tablas(bloques).map((t) => t.filas);
    expect(delDia).toEqual([
      [
        "BEL-2027-0042",
        "08/09/2027 10:00",
        "Ramal C3, km 210,500",
        "Accidente: Descarrilamientos · Por falla técnica\nAccidente grave",
        "1 herido grave, 2 heridos leves",
        "Interrumpe la circulación",
      ],
    ]);
    expect(anteriores?.[0]?.slice(4)).toEqual([
      "Sin víctimas",
      "No interrumpe la circulación\nCerrado 08/09/2027 09:00",
    ]);
    expect(ampliaciones).toEqual([["BEL-2027-0039", "08/09/2027 09:00", "Cierre del suceso"]]);
    expect(cortes).toEqual([["BEL-2027-0042", "Ramal C3, km 210,500", "08/09/2027 10:00", "1 día 3:19"]]);
  });

  it("REQ-SUC-015: el registro lleva los siete campos del técnico 8.4.1 en su orden, accidentes e incidencias aparte", () => {
    const { bloques } = registroSemestralDeSucesosV1.componer(registro, { corte });
    expect(titulos(bloques)).toEqual(["Accidentes ferroviarios", "Incidencias operacionales"]);
    const [accidentes, incidencias] = tablas(bloques);
    expect(accidentes?.columnas.map((c) => c.titulo)).toEqual([
      "Fecha",
      "Lugar",
      "Tipología",
      "Causas presuntas",
      "Consecuencias",
      "Medidas adoptadas",
      "Informe conjunto",
    ]);
    expect(accidentes?.filas).toEqual([
      [
        "10/05/2027 10:00\nBEL-2027-0021",
        "Ramal C3, km 138,420",
        "Accidente: Descarrilamientos · Por falla técnica\nAccidente grave",
        "Riel fisurado\n[reservado]",
        "1 fatal\nCon terceros\nInterrumpió la circulación 0 días 10:00\nVía dañada: 1.200,0 m\nDerrame",
        "Reemplazo del riel (cumplida 20/05/2027 18:00, verificada 01/06/2027 10:00)",
        "Versión 2, firmado 10/06/2027 12:00",
      ],
    ]);
    // Lo que falta se dice: nunca una celda vacía que parezca completa.
    expect(incidencias?.filas[0]?.slice(3)).toEqual([
      "Investigación sin concluir al corte",
      "Sin víctimas\nSin interrupción\nVía dañada: sin dato",
      "Ninguna cumplida al corte",
      "Sin informe conjunto firmado al corte",
    ]);
  });

  it("REQ-SUC-014: los metros de vía van con un decimal, como se cargan, y si el dato falta lo dice", () => {
    const consecuenciasCon = (cambios: Partial<DatosDelRegistroEmitido["filas"][number]["consecuencias"]>) => {
      const [fila] = registro.filas;
      if (!fila) throw new Error("Falta la fila");
      const datos = { ...registro, filas: [{ ...fila, consecuencias: { ...fila.consecuencias, ...cambios } }] };
      return tablas(registroSemestralDeSucesosV1.componer(datos, { corte }).bloques)[0]?.filas[0]?.[4]?.split("\n");
    };
    expect(consecuenciasCon({ danosViaM: 0.4 })).toContain("Vía dañada: 0,4 m");
    expect(consecuenciasCon({ danosViaM: 0 })).toContain("Vía dañada: 0,0 m");
    expect(consecuenciasCon({ danosViaM: null })).toContain("Vía dañada: sin dato");

    // Sin normalizar al corte, la interrupción sigue: no se la da por terminada.
    expect(consecuenciasCon({ interrupcionMinutos: null, normalizadoEn: null })).toContain(
      "Interrumpe la circulación: sin normalizar al corte",
    );
    // Normalizado sin la duración (se marcó como interrupción después): se dice lo que se sabe.
    expect(consecuenciasCon({ interrupcionMinutos: null })).toContain(
      "Interrumpió la circulación hasta 10/05/2027 20:00, sin duración registrada",
    );
  });

  it("REQ-SUC-014: la validación rechaza un campo que falta o de otro tipo", () => {
    const [fila] = registro.filas;
    const conFila = (cambios: Record<string, unknown>) => ({ ...registro, filas: [{ ...fila, ...cambios }] });
    for (const malo of [
      conFila({ fecha: "ayer" }),
      conFila({ causas: "Riel" }),
      conFila({ consecuencias: undefined }),
      conFila({ clase: "otra" }),
      { ...registro, semestre: undefined },
    ]) {
      expect(() => registroSemestralDeSucesosV1.validar(malo)).toThrow(
        expect.objectContaining({ codigo: "datos-invalidos" }),
      );
    }
  });

  it("REQ-SUC-015: las dos plantillas están registradas con todas sus versiones", () => {
    expect(PLANTILLAS_A_LA_CNRT.versiones("parte-diario-de-novedades")).toEqual([1]);
    expect(PLANTILLAS_A_LA_CNRT.versiones("registro-semestral-de-sucesos")).toEqual([1]);
  });
});
