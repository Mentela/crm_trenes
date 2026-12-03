// Reglas puras del maestro de bienes: las cinco clases, el tipo con su forma de ubicación, el alcance del anexo I y
// el corte de un día para reconstruir el inventario.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  CLASES_DE_BIEN,
  camposCambiados,
  type EntradaDeBien,
  ESTADOS_DE_BIEN,
  erroresDeBien,
  exigirDentroDelAnexoI,
  fechaArgentina,
  fechaValida,
  finDelDiaArgentino,
  TIPOS_DE_BIEN,
  ubicacionDelTipo,
  validarBien,
} from "./bienes.ts";

const HOY = "2027-03-10";

const via: EntradaDeBien = {
  clase: "transferido",
  linea: "belgrano",
  tipo: "via",
  descripcion: "  Vía principal  ",
  ramal: "c3",
  km: 12.3456,
};

const campos = (entrada: EntradaDeBien) => erroresDeBien(entrada, HOY).map((e) => e.campo);

function errorDe(accion: () => unknown): ErrorDeDominio {
  try {
    accion();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("no lanzó");
}

describe("clases y tipos de bien", () => {
  it("REQ-BIE-001: las cinco clases del contrato 1.1.1.20", () => {
    expect(CLASES_DE_BIEN).toEqual(["transferido", "instrumental", "material", "incorporado", "resultante_de_obra"]);
  });

  it("REQ-BIE-001: cada tipo dice cómo se ubica: por km, inmueble (km o coordenadas) o por línea", () => {
    expect(ubicacionDelTipo("via")).toBe("km");
    expect(ubicacionDelTipo("inmueble")).toBe("inmueble");
    expect(ubicacionDelTipo("vehiculo")).toBe("linea");
    expect(ubicacionDelTipo("maquina_vial")).toBe("linea");
    expect(TIPOS_DE_BIEN.every((t) => ["km", "inmueble", "linea"].includes(ubicacionDelTipo(t)))).toBe(true);
  });
});

describe("alta de un bien", () => {
  it("REQ-BIE-001: un bien por km con clase, línea, tipo y ubicación queda normalizado", () => {
    expect(validarBien(via, HOY)).toEqual({
      clase: "transferido",
      linea: "belgrano",
      tipo: "via",
      descripcion: "Vía principal",
      ramal: "c3",
      km: 12.346,
      coordenadas: null,
      actoDeAfectacion: null,
    });
  });

  it("REQ-BIE-001: rechaza un bien sin clase, línea, tipo ni descripción, con todas las faltas juntas", () => {
    const error = errorDe(() => validarBien({}, HOY));
    expect(error).toMatchObject({ codigo: "bien-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["clase", "linea", "tipo", "descripcion"]);
  });

  it("REQ-BIE-001: rechaza una clase, un tipo o una línea que no existen", () => {
    expect(campos({ ...via, clase: "prestado", tipo: "nave", linea: "Belgrano Sur" })).toEqual([
      "clase",
      "linea",
      "tipo",
    ]);
  });

  it("REQ-BIE-001: un bien por km exige ramal y km, y no lleva coordenadas", () => {
    expect(campos({ ...via, ramal: null, km: null })).toEqual(["ramal", "km"]);
    expect(campos({ ...via, km: undefined })).toEqual(["km"]);
    expect(campos({ ...via, coordenadas: { lat: -26.8, lon: -65.2 } })).toEqual(["coordenadas"]);
  });

  it("REQ-BIE-001: un inmueble se ubica por ramal y km, por coordenadas o por los dos", () => {
    const inmueble = { ...via, tipo: "inmueble", ramal: null, km: null };
    expect(campos(inmueble)).toEqual(["ramal"]);
    expect(validarBien({ ...inmueble, coordenadas: { lat: -26.8, lon: -65.2 } }, HOY)).toMatchObject({
      ramal: null,
      km: null,
      coordenadas: { lat: -26.8, lon: -65.2 },
    });
    expect(campos({ ...inmueble, ramal: "c3", km: 4, coordenadas: { lat: -26.8, lon: -65.2 } })).toEqual([]);
    expect(campos({ ...inmueble, ramal: "c3" })).toEqual(["km"]);
    expect(campos({ ...inmueble, km: 3 })).toEqual(["ramal"]);
  });

  it("REQ-BIE-001: las coordenadas de un inmueble caen en la Argentina (lat y lon no invertidas)", () => {
    const inmueble = { ...via, tipo: "inmueble", ramal: null, km: null };
    expect(campos({ ...inmueble, coordenadas: { lat: -65.2, lon: -26.8 } })).toEqual([
      "coordenadas.lat",
      "coordenadas.lon",
    ]);
    expect(campos({ ...inmueble, coordenadas: { lat: Number.NaN, lon: -65 } })).toEqual(["coordenadas.lat"]);
  });

  it("REQ-BIE-001: un vehículo o una máquina vial se ubican por línea, sin ramal, km ni coordenadas", () => {
    const vehiculo = { ...via, tipo: "vehiculo", ramal: null, km: null };
    expect(validarBien(vehiculo, HOY)).toMatchObject({ tipo: "vehiculo", ramal: null, km: null });
    expect(campos({ ...vehiculo, tipo: "maquina_vial", ramal: "c3", km: 2 })).toEqual(["ramal", "km"]);
    expect(campos({ ...vehiculo, coordenadas: { lat: -26.8, lon: -65.2 } })).toEqual(["coordenadas"]);
  });

  it("REQ-BIE-001: el km es una progresiva no negativa, con resolución de un metro", () => {
    expect(campos({ ...via, km: -1 })).toEqual(["km"]);
    expect(campos({ ...via, km: 1_000_000 })).toEqual(["km"]);
    expect(campos({ ...via, km: Number.POSITIVE_INFINITY })).toEqual(["km"]);
    expect(campos({ ...via, ramal: "C 3" })).toEqual(["ramal"]);
  });

  it("REQ-BIE-001: la descripción no queda vacía ni pasa de 4000 caracteres", () => {
    expect(campos({ ...via, descripcion: "   " })).toEqual(["descripcion"]);
    expect(campos({ ...via, descripcion: "x".repeat(4001) })).toEqual(["descripcion"]);
  });

  it("REQ-BIE-008: el acto de afectación del Concedente lleva referencia y una fecha válida, no futura", () => {
    const acto = { referencia: " Resolución MTR 12/2027 ", fecha: "2027-02-01" };
    expect(validarBien({ ...via, actoDeAfectacion: acto }, HOY).actoDeAfectacion).toEqual({
      referencia: "Resolución MTR 12/2027",
      fecha: "2027-02-01",
    });
    expect(campos({ ...via, actoDeAfectacion: { referencia: "", fecha: "2027-02-30" } })).toEqual([
      "actoDeAfectacion.referencia",
      "actoDeAfectacion.fecha",
    ]);
    expect(campos({ ...via, actoDeAfectacion: { referencia: "R 1", fecha: "2027-03-11" } })).toEqual([
      "actoDeAfectacion.fecha",
    ]);
    expect(campos({ ...via, actoDeAfectacion: { referencia: "x".repeat(501), fecha: HOY } })).toEqual([
      "actoDeAfectacion.referencia",
    ]);
  });
});

describe("alcance del anexo I", () => {
  const ubicacion = { ramal: "c3", km: 120, fecha: HOY };

  it("REQ-BIE-008: un bien en un tramo del anexo I entra", () => {
    expect(() => exigirDentroDelAnexoI({ ...ubicacion, dentro: true }, null)).not.toThrow();
  });

  it("REQ-BIE-008: un bien fuera del anexo I se rechaza (circular 5, consulta 62)", () => {
    const error = errorDe(() => exigirDentroDelAnexoI({ ...ubicacion, dentro: false }, null));
    expect(error).toMatchObject({ codigo: "fuera-del-anexo-i", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual(["km"]);
  });

  it("REQ-BIE-008: con un acto de afectación del Concedente registrado entra aunque esté fuera (contrato 6.2.1)", () => {
    const acto = { referencia: "Resolución MTR 12/2027", fecha: "2027-02-01" };
    expect(() => exigirDentroDelAnexoI({ ...ubicacion, dentro: false }, acto)).not.toThrow();
  });
});

describe("fechas", () => {
  it("la fecha argentina de un instante (UTC-3)", () => {
    expect(fechaArgentina(new Date("2027-03-10T02:59:59Z"))).toBe("2027-03-09");
    expect(fechaArgentina(new Date("2027-03-10T03:00:00Z"))).toBe("2027-03-10");
  });

  it("REQ-BIE-001: el corte de un día es la medianoche siguiente en la Argentina", () => {
    expect(finDelDiaArgentino("2027-03-10").toISOString()).toBe("2027-03-11T03:00:00.000Z");
    expect(finDelDiaArgentino("2027-12-31").toISOString()).toBe("2028-01-01T03:00:00.000Z");
  });

  it("una fecha válida es AAAA-MM-DD y existe en el calendario", () => {
    expect(fechaValida("2028-02-29")).toBe(true);
    expect(fechaValida("2027-02-29")).toBe(false);
    expect(fechaValida("10/03/2027")).toBe(false);
    expect(fechaValida("2027-13-01")).toBe(false);
  });
});

describe("cambios de un bien", () => {
  it("REQ-BIE-001: nombra los campos que cambiaron, comparando también los objetos por valor", () => {
    const antes = validarBien(via, HOY);
    expect(camposCambiados(antes, { ...antes })).toEqual([]);
    expect(
      camposCambiados(antes, {
        ...antes,
        km: 13,
        actoDeAfectacion: { referencia: "R 1", fecha: HOY },
      }),
    ).toEqual(["km", "actoDeAfectacion"]);
  });
});

describe("estado del bien (T1-77)", () => {
  it("REQ-BIE-007: el bien lleva su estado de la escala (bueno a fuera de servicio) solo si se cargó, y cambiarlo es un cambio", () => {
    expect(ESTADOS_DE_BIEN).toEqual(["bueno", "regular", "malo", "fuera_de_servicio"]);
    const sinEstado = validarBien(via, HOY);
    expect(sinEstado).not.toHaveProperty("estado");
    const regular = validarBien({ ...via, estado: "regular" }, HOY);
    expect(regular.estado).toBe("regular");
    expect(validarBien({ ...via, estado: null }, HOY)).not.toHaveProperty("estado");
    expect(campos({ ...via, estado: "excelente" })).toEqual(["estado"]);
    expect(camposCambiados(regular, { ...regular, estado: "malo" })).toEqual(["estado"]);
    expect(camposCambiados(regular, sinEstado)).toEqual(["estado"]);
  });
});
