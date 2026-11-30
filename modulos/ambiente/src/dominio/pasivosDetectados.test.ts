import { ErrorDeDominio } from "@crm/nucleo";
import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import type { Concesion } from "./lineaDeBase.ts";
import {
  CLASIFICACIONES,
  coincidenciasConLaLineaDeBase,
  distanciaEntreTramosKm,
  erroresDeClasificacion,
  erroresDePasivoDetectado,
  esClasificacion,
  estadoDelAviso,
  exigirSinFaltas,
  PLAZO_DEL_AVISO_DIAS_HABILES,
  TOLERANCIA_POR_DEFECTO_KM,
  toleranciaValida,
  vencimientoDelAviso,
} from "./pasivosDetectados.ts";
import type { PasivoCongelado } from "./versiones.ts";

const CONCESION: Concesion = {
  tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
  finDeConcesion: "2077-02-28",
};
const AHORA = new Date("2027-04-20T12:00:00-03:00");

const datos = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 2.1,
  kmFin: 2.3,
  tipo: "basural",
  descripcion: "Residuos a la vera de la vía",
  detectadoEn: "2027-03-15T10:00:00-03:00",
  ...cambios,
});

const pasivoDeLaBase = (id: string, cambios: Partial<PasivoCongelado> = {}): PasivoCongelado => ({
  id,
  ramal: "c3",
  kmInicio: 2,
  kmFin: 2.4,
  tipo: "basural",
  descripcion: null,
  extensionEstimadaM: 400,
  relevadoEl: "2027-01-12",
  version: 1,
  fotos: [],
  ...cambios,
});

describe("datos de un pasivo detectado", () => {
  it("REQ-AMB-006: un pasivo detectado después de la TdP y no en el futuro entra sin faltas", () => {
    expect(erroresDePasivoDetectado(datos(), CONCESION, AHORA)).toEqual([]);
  });

  it("REQ-AMB-006: se detecta después de la TdP; antes es línea de base, no un pasivo detectado", () => {
    expect(erroresDePasivoDetectado(datos({ detectadoEn: "2027-02-28T23:00:00-03:00" }), CONCESION, AHORA)).toEqual([
      { campo: "detectadoEn", mensaje: expect.stringContaining("después de la TdP") },
    ]);
  });

  it("REQ-AMB-006: rechaza una detección futura, sin zona horaria o mal escrita", () => {
    for (const detectadoEn of ["2027-04-21T10:00:00-03:00", "2027-03-15T10:00:00", "ayer", "2027-02-30T10:00:00Z"]) {
      expect(erroresDePasivoDetectado(datos({ detectadoEn }), CONCESION, AHORA).map((e) => e.campo)).toEqual([
        "detectadoEn",
      ]);
    }
  });

  it("REQ-AMB-006: junta todas las faltas de ubicación, tipo y descripción", () => {
    const errores = erroresDePasivoDetectado(
      datos({ linea: "Belgrano", ramal: "", kmInicio: -1, kmFin: 1.0001, tipo: "chatarra", descripcion: "  " }),
      CONCESION,
      AHORA,
    );
    expect(errores.map((e) => e.campo)).toEqual(["linea", "ramal", "kmInicio", "kmFin", "tipo", "descripcion"]);
  });

  it("REQ-AMB-006: el km de fin no puede quedar antes que el de inicio y la descripción tiene tope", () => {
    expect(erroresDePasivoDetectado(datos({ kmInicio: 3, kmFin: 2 }), CONCESION, AHORA)).toEqual([
      { campo: "kmFin", mensaje: expect.stringContaining("inicio") },
    ]);
    expect(erroresDePasivoDetectado(datos({ descripcion: "x".repeat(4001) }), CONCESION, AHORA)).toEqual([
      { campo: "descripcion", mensaje: expect.stringContaining("4000") },
    ]);
  });
});

describe("coincidencias con la línea de base aprobada", () => {
  it("REQ-AMB-006: mide la distancia entre tramos: cero si se superponen, el hueco si no", () => {
    expect(distanciaEntreTramosKm({ kmInicio: 2, kmFin: 3 }, { kmInicio: 2.5, kmFin: 4 })).toBe(0);
    expect(distanciaEntreTramosKm({ kmInicio: 2, kmFin: 3 }, { kmInicio: 3.2, kmFin: 4 })).toBeCloseTo(0.2, 9);
    expect(distanciaEntreTramosKm({ kmInicio: 5, kmFin: 6 }, { kmInicio: 1, kmFin: 4.5 })).toBeCloseTo(0.5, 9);
  });

  it("REQ-AMB-006: propone los pasivos del mismo ramal dentro de la tolerancia, del más cercano al más lejano", () => {
    const base = [
      pasivoDeLaBase("pas_lejos", { kmInicio: 2.6, kmFin: 2.8 }),
      pasivoDeLaBase("pas_encima", { kmInicio: 2, kmFin: 2.4 }),
      pasivoDeLaBase("pas_fuera", { kmInicio: 2.5, kmFin: 2.9 }),
      pasivoDeLaBase("pas_otro_ramal", { ramal: "c14", kmInicio: 2, kmFin: 2.4 }),
    ];
    const encontrados = coincidenciasConLaLineaDeBase({ ramal: "c3", kmInicio: 2.1, kmFin: 2.3 }, base, 0.25);
    expect(encontrados.map((c) => [c.pasivoId, Number(c.distanciaKm.toFixed(3))])).toEqual([
      ["pas_encima", 0],
      ["pas_fuera", 0.2],
    ]);
    expect(encontrados[0]).toMatchObject({
      ramal: "c3",
      kmInicio: 2,
      kmFin: 2.4,
      tipo: "basural",
      relevadoEl: "2027-01-12",
    });
  });

  it("REQ-AMB-006: el borde de la tolerancia cuenta como dentro", () => {
    const base = [pasivoDeLaBase("pas_borde", { kmInicio: 2.4, kmFin: 2.5 })];
    expect(coincidenciasConLaLineaDeBase({ ramal: "c3", kmInicio: 2.1, kmFin: 2.3 }, base, 0.1)).toHaveLength(1);
    expect(coincidenciasConLaLineaDeBase({ ramal: "c3", kmInicio: 2.1, kmFin: 2.3 }, base, 0.099)).toHaveLength(0);
  });

  it("REQ-AMB-006: la tolerancia es configurable entre 0 y 10 km, con 100 m por omisión", () => {
    expect(TOLERANCIA_POR_DEFECTO_KM).toBe(0.1);
    expect(toleranciaValida(undefined)).toBe(0.1);
    expect(toleranciaValida(0)).toBe(0);
    expect(toleranciaValida(0.5)).toBe(0.5);
    for (const mala of [-0.1, 10.5, Number.NaN]) expect(() => toleranciaValida(mala)).toThrow(/tolerancia/i);
  });
});

describe("clasificación", () => {
  const contexto = {
    ramal: "c3",
    lineaDeBaseAprobada: true,
    pasivosDeLaBase: [pasivoDeLaBase("pas_a"), pasivoDeLaBase("pas_b", { ramal: "c14" })],
  };

  it("REQ-AMB-006: es una de tres", () => {
    expect(CLASIFICACIONES).toEqual([
      "incluido_en_linea_de_base",
      "preexistente_no_conocido",
      "generado_por_obras_o_servicios",
    ]);
    expect(esClasificacion("generado_por_obras_o_servicios")).toBe(true);
    expect(esClasificacion("dudoso")).toBe(false);
    expect(
      erroresDeClasificacion({ clasificacion: "dudoso", fundamento: "Visto en la recorrida" }, contexto).map(
        (e) => e.campo,
      ),
    ).toEqual(["clasificacion"]);
  });

  it("REQ-AMB-006: exige fundamento", () => {
    for (const fundamento of ["", "   ", "x".repeat(4001)]) {
      expect(
        erroresDeClasificacion({ clasificacion: "preexistente_no_conocido", fundamento }, contexto).map((e) => e.campo),
      ).toEqual(["fundamento"]);
    }
  });

  it("REQ-AMB-006: «incluido en la línea de base» exige el pasivo vinculado, de la versión aprobada y del mismo ramal", () => {
    const incluido = { clasificacion: "incluido_en_linea_de_base", fundamento: "Mismo basural relevado" };
    expect(erroresDeClasificacion({ ...incluido, pasivoLineaBaseId: "pas_a" }, contexto)).toEqual([]);
    expect(erroresDeClasificacion(incluido, contexto).map((e) => e.campo)).toEqual(["pasivoLineaBaseId"]);
    expect(erroresDeClasificacion({ ...incluido, pasivoLineaBaseId: "pas_b" }, contexto)).toEqual([
      { campo: "pasivoLineaBaseId", mensaje: expect.stringContaining("mismo ramal") },
    ]);
    expect(erroresDeClasificacion({ ...incluido, pasivoLineaBaseId: "pas_z" }, contexto).map((e) => e.campo)).toEqual([
      "pasivoLineaBaseId",
    ]);
  });

  it("REQ-AMB-006: sin línea de base aprobada nada se clasifica como «incluido en la línea de base»", () => {
    const errores = erroresDeClasificacion(
      { clasificacion: "incluido_en_linea_de_base", fundamento: "Parece el mismo", pasivoLineaBaseId: "pas_a" },
      { ramal: "c3", lineaDeBaseAprobada: false, pasivosDeLaBase: [] },
    );
    expect(errores).toEqual([{ campo: "clasificacion", mensaje: expect.stringContaining("aprobada") }]);
  });

  it("REQ-AMB-006: las otras dos clasificaciones no llevan pasivo vinculado", () => {
    expect(
      erroresDeClasificacion(
        {
          clasificacion: "generado_por_obras_o_servicios",
          fundamento: "Derrame de la obra",
          pasivoLineaBaseId: "pas_a",
        },
        contexto,
      ).map((e) => e.campo),
    ).toEqual(["pasivoLineaBaseId"]);
    expect(
      erroresDeClasificacion(
        { clasificacion: "preexistente_no_conocido", fundamento: "No estaba relevado" },
        {
          ...contexto,
          lineaDeBaseAprobada: false,
        },
      ),
    ).toEqual([]);
  });

  it("lanza un 422 con todas las faltas juntas", () => {
    expect(() => exigirSinFaltas([])).not.toThrow();
    try {
      exigirSinFaltas([{ campo: "fundamento", mensaje: "Fundamento obligatorio" }]);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ estado: 422, codigo: "pasivo-detectado-invalido" });
    }
  });
});

describe("reloj del preexistente no conocido", () => {
  it("REQ-AMB-007: vence al final del vigésimo día hábil desde la detección, sin contar feriados nacionales", () => {
    expect(PLAZO_DEL_AVISO_DIAS_HABILES).toBe(20);
    // Lunes 15/3/2027: no cuentan los fines de semana, el 24/3 (Memoria), el 26/3 (Viernes Santo) ni el 2/4
    // (Malvinas), así que el vigésimo hábil es el jueves 15/4.
    expect(vencimientoDelAviso(new Date("2027-03-15T10:00:00-03:00")).toISOString()).toBe(
      new Date("2027-04-15T23:59:59.999-03:00").toISOString(),
    );
  });

  it("REQ-AMB-007: cuenta con el calendario de hábiles que recibe: un asueto cargado corre el vencimiento", () => {
    const conAsueto = calendarioAdministrativo([
      { anio: 2027, inhabilesAdministrativos: [{ fecha: "2027-04-05", nombre: "Asueto administrativo" }] },
    ]);
    const detectado = new Date("2027-03-15T10:00:00-03:00");
    expect(vencimientoDelAviso(detectado, conAsueto).toISOString()).toBe(
      new Date("2027-04-16T23:59:59.999-03:00").toISOString(),
    );
    expect(estadoDelAviso(detectado, new Date("2027-04-16T12:00:00-03:00"), conAsueto)).toBe("por_vencer");
  });

  it("REQ-AMB-007: el día de la detección no cuenta, aunque sea a última hora", () => {
    expect(vencimientoDelAviso(new Date("2027-03-15T23:59:00-03:00")).toISOString()).toBe(
      new Date("2027-04-15T23:59:59.999-03:00").toISOString(),
    );
    // Detectado un sábado: el conteo arranca el lunes siguiente.
    expect(vencimientoDelAviso(new Date("2027-05-08T09:00:00-03:00")).toISOString()).toBe(
      new Date("2027-06-07T23:59:59.999-03:00").toISOString(),
    );
  });

  it("REQ-AMB-007: el reloj está en curso, por vencer en el último cuarto y vencido después del vencimiento", () => {
    const detectado = new Date("2027-03-15T10:00:00-03:00");
    expect(estadoDelAviso(detectado, new Date("2027-03-20T10:00:00-03:00"))).toBe("en_curso");
    expect(estadoDelAviso(detectado, new Date("2027-04-12T10:00:00-03:00"))).toBe("por_vencer");
    expect(estadoDelAviso(detectado, new Date("2027-04-15T23:59:59.999-03:00"))).toBe("por_vencer");
    expect(estadoDelAviso(detectado, new Date("2027-04-16T00:00:00-03:00"))).toBe("vencido");
  });
});
