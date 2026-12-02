import { ErrorDeDominio } from "@crm/nucleo";
import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import {
  CONVENIOS_DE_PASAJEROS,
  convenioDe,
  estadisticaPorConvenio,
  validarAvisoDeDemanda,
  validarDemanda,
  validarVinculoConConvenio,
} from "./convenios.ts";
import { relojDeDemanda } from "./relojes.ts";

const ar = (local: string) => new Date(`${local}-03:00`);
const horaSuceso = ar("2027-07-06T10:00:00");
const ahora = ar("2027-07-12T12:00:00");
const huella = "a".repeat(64);

const errorDe = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("No lanzó");
};

const campos = (error: ErrorDeDominio) => (error.errores ?? []).map((e) => e.campo);

describe("catálogo de convenios de pasajeros", () => {
  it("REQ-SUC-028: cada convenio del anexo 4 tiene su operador, sus líneas, su norma y el plazo y calendario del aviso de demandas", () => {
    const ids = CONVENIOS_DE_PASAJEROS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CONVENIOS_DE_PASAJEROS) {
      expect(c.nombre.trim()).not.toBe("");
      expect(c.operador).toBe("SOFSE");
      expect(c.lineas.length).toBeGreaterThan(0);
      expect(c.norma.trim()).not.toBe("");
      // El calendario sale del plazo: 48 h corridas o 2 días hábiles administrativos.
      expect(c.calendario).toBe(c.plazoDeAviso === "48_horas_corridas" ? "corrido" : "habiles_administrativos");
    }
    expect(convenioDe("retiro-rufino")).toMatchObject({ plazoDeAviso: "48_horas_corridas", lineas: ["san-martin"] });
    expect(convenioDe("garupa-encarnacion")).toMatchObject({ plazoDeAviso: "2_dias_habiles", lineas: ["urquiza"] });
    expect(convenioDe("salta-2025")).toMatchObject({ plazoDeAviso: "2_dias_habiles", lineas: ["belgrano"] });
    expect(convenioDe("chaco-2025").plazoDeAviso).toBe("2_dias_habiles");
    expect(convenioDe("acuerdo-marco-sofse-2014").lineas).toEqual(["belgrano", "san-martin", "urquiza"]);
    const desconocido = errorDe(() => convenioDe("otro"));
    expect(desconocido.estado).toBe(422);
    expect(campos(desconocido)).toEqual(["convenio"]);
  });

  it("REQ-SUC-028: el suceso se vincula a un convenio de su línea, con el tren de pasajeros", () => {
    expect(validarVinculoConConvenio({ convenio: "salta-2025", tren: "Tren 101" }, { linea: "belgrano" })).toEqual({
      convenio: convenioDe("salta-2025"),
      tren: "Tren 101",
    });
    const deOtraLinea = errorDe(() =>
      validarVinculoConConvenio({ convenio: "retiro-rufino", tren: "Tren 565" }, { linea: "belgrano" }),
    );
    expect(deOtraLinea.codigo).toBe("convenio-de-otra-linea");
    expect(campos(deOtraLinea)).toEqual(["convenio"]);
    expect(
      campos(errorDe(() => validarVinculoConConvenio({ convenio: "salta-2025", tren: "  " }, { linea: "belgrano" }))),
    ).toEqual(["tren"]);
  });
});

describe("demandas y reclamos", () => {
  it("REQ-SUC-029: la demanda se recibe después del suceso y no en el futuro, con su tipo y referencia", () => {
    const ok = { tipo: "demanda" as const, referencia: "Expte. 1234/2027", recibidaEn: ar("2027-07-09T09:00:00") };
    expect(() => validarDemanda(ok, { horaSuceso, ahora })).not.toThrow();
    expect(
      campos(
        errorDe(() =>
          validarDemanda(
            { tipo: "otro" as never, referencia: " ", recibidaEn: ar("2027-07-06T09:00:00") },
            { horaSuceso, ahora },
          ),
        ),
      ),
    ).toEqual(["tipo", "referencia", "recibidaEn"]);
    expect(
      campos(errorDe(() => validarDemanda({ ...ok, recibidaEn: ar("2027-07-13T09:00:00") }, { horaSuceso, ahora }))),
    ).toEqual(["recibidaEn"]);
  });

  it("REQ-SUC-029: el aviso se cumple enviado, con la copia de lo recibido adjunta y la constancia", () => {
    const recibidaEn = ar("2027-07-09T09:00:00");
    const aviso = {
      enviadoEn: ar("2027-07-10T09:00:00"),
      medio: "carta_documento" as const,
      destinatario: "SOFSE · Asuntos Jurídicos",
      copia: { nombre: "demanda.pdf", huella },
      constancia: { referencia: "CD 123456789", huella: "b".repeat(64) },
    };
    expect(() => validarAvisoDeDemanda(aviso, { recibidaEn, ahora })).not.toThrow();
    const incompleto = errorDe(() =>
      validarAvisoDeDemanda(
        {
          ...aviso,
          enviadoEn: ar("2027-07-09T08:00:00"),
          medio: "paloma" as never,
          destinatario: "",
          copia: { nombre: " ", huella: "xyz" },
          constancia: { referencia: "", huella: "c".repeat(63) },
        },
        { recibidaEn, ahora },
      ),
    );
    expect(incompleto.codigo).toBe("aviso-de-demanda-invalido");
    expect(campos(incompleto)).toEqual([
      "enviadoEn",
      "medio",
      "destinatario",
      "copia.nombre",
      "copia.huella",
      "constancia.referencia",
      "constancia.huella",
    ]);
    expect(
      campos(
        errorDe(() => validarAvisoDeDemanda({ ...aviso, enviadoEn: ar("2027-07-13T00:00:00") }, { recibidaEn, ahora })),
      ),
    ).toEqual(["enviadoEn"]);
  });

  it("REQ-SUC-029: el reloj de la demanda usa el plazo y el calendario de su convenio", () => {
    const calendario = calendarioAdministrativo();
    // Jueves 8 de julio de 2027 a las 9: 48 h corridas vencen el sábado 10 a las 9, aunque el viernes 9 sea feriado.
    const recibida = ar("2027-07-08T09:00:00");
    const corridas = relojDeDemanda(
      { id: "d1", recibidaEn: recibida, plazo: convenioDe("retiro-rufino").plazoDeAviso, avisoEn: null },
      calendario,
    );
    expect(corridas.id).toBe("demanda:d1");
    expect(corridas.reloj.vencimiento.toISOString()).toBe(ar("2027-07-10T09:00:00").toISOString());
    // 2 días hábiles desde el jueves 8: el viernes 9 es feriado (Independencia); cuentan el lunes 12 y el martes 13.
    const habiles = relojDeDemanda(
      { id: "d2", recibidaEn: recibida, plazo: convenioDe("salta-2025").plazoDeAviso, avisoEn: null },
      calendario,
    );
    expect(habiles.reloj.vencimiento).toEqual(ar("2027-07-13T23:59:59.999"));
  });
});

describe("estadística por convenio", () => {
  const fila = (convenio: string, cambios: Record<string, unknown> = {}) => ({
    convenio,
    clase: "accidente" as const,
    gravedad: "accidente_leve" as const,
    victimasFatales: 0,
    heridosGraves: 0,
    heridosLeves: 0,
    demandas: 0,
    demandasAvisadas: 0,
    demandasAvisadasEnPlazo: 0,
    ...cambios,
  });

  it("REQ-SUC-028: la estadística suma por convenio, en el orden del catálogo y con todos los convenios, y es la misma con las mismas filas en cualquier orden", () => {
    const filas = [
      fila("salta-2025", { gravedad: "accidente_grave", victimasFatales: 1, demandas: 2, demandasAvisadas: 1 }),
      fila("salta-2025", { clase: "incidente", gravedad: "incidente", heridosLeves: 3 }),
      fila("acuerdo-marco-sofse-2014", {
        heridosGraves: 2,
        demandas: 1,
        demandasAvisadas: 1,
        demandasAvisadasEnPlazo: 1,
      }),
    ];
    const una = estadisticaPorConvenio(filas);
    const otra = estadisticaPorConvenio([...filas].reverse());
    expect(otra).toEqual(una);
    expect(una.convenios.map((c) => c.convenio)).toEqual(CONVENIOS_DE_PASAJEROS.map((c) => c.id));
    expect(una.convenios.find((c) => c.convenio === "salta-2025")).toMatchObject({
      sucesos: 2,
      accidentes: 1,
      incidentes: 1,
      porGravedad: { accidente_grave: 1, accidente_leve: 0, incidente_grave: 0, incidente: 1 },
      victimasFatales: 1,
      heridosGraves: 0,
      heridosLeves: 3,
      demandas: 2,
      demandasAvisadas: 1,
      demandasAvisadasEnPlazo: 0,
    });
    expect(una.convenios.find((c) => c.convenio === "chaco-2025")?.sucesos).toBe(0);
    expect(una.total).toMatchObject({ sucesos: 3, accidentes: 2, incidentes: 1, heridosGraves: 2, demandas: 3 });
  });
});
