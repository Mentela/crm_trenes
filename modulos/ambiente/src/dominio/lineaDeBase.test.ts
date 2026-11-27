import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { instanteIso, resolverCaptura } from "./captura.ts";
import { esTipoDePasivo, TIPOS_DE_PASIVO } from "./catalogos.ts";
import { conservarHasta } from "./conservacion.ts";
import {
  type Concesion,
  capturasDeFotos,
  type DatosDePasivo,
  type DatosDePunto,
  erroresDePasivo,
  erroresDePunto,
  exigirSinErrores,
  fechaArgentina,
  MAXIMO_DE_FOTOS,
} from "./lineaDeBase.ts";

// TdP a las 0 h del 1 de marzo de 2027, hora argentina.
const concesion: Concesion = {
  tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
  finDeConcesion: "2077-02-28",
};

const punto: DatosDePunto = {
  linea: "belgrano",
  ramal: "c3",
  km: 1234.567,
  descripcion: "Alcantarilla con residuos acumulados",
  relevadoEl: "2027-01-10",
};

const pasivo: DatosDePasivo = {
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 10,
  kmFin: 10.4,
  tipo: "basural",
  descripcion: null,
  extensionEstimadaM: 400,
  relevadoEl: "2027-01-10",
};

const campos = (errores: { campo: string }[]) => errores.map((e) => e.campo);

describe("captura de cada foto", () => {
  it("REQ-AMB-001: la fecha y la posición salen del archivo cuando el EXIF las trae", () => {
    const { captura, errores } = resolverCaptura(
      { fechaHora: "2027-01-10T10:30:00", desfase: "-03:00", posicion: { lat: -26.8, lon: -65.2 } },
      { tomadaEn: "2027-01-20T09:00:00-03:00", posicion: { lat: -30, lon: -60 } },
      "fotos[0]",
    );
    expect(errores).toEqual([]);
    expect(captura).toEqual({
      tomadaEn: new Date("2027-01-10T13:30:00Z"),
      posicion: { lat: -26.8, lon: -65.2 },
      origenFecha: "archivo",
      origenPosicion: "archivo",
    });
  });

  it("REQ-AMB-001: sin desfase en el EXIF, la hora de la cámara es la hora argentina", () => {
    const { captura } = resolverCaptura(
      { fechaHora: "2027-01-10T10:30:00", posicion: { lat: -26.8, lon: -65.2 } },
      undefined,
      "fotos[0]",
    );
    expect(captura?.tomadaEn.toISOString()).toBe("2027-01-10T13:30:00.000Z");
  });

  it("REQ-AMB-001: lo que el archivo no trae sale del dispositivo, y se registra de dónde salió", () => {
    const { captura, errores } = resolverCaptura(
      { fechaHora: "2027-01-10T10:30:00" },
      { posicion: { lat: -30, lon: -60 } },
      "fotos[0]",
    );
    expect(errores).toEqual([]);
    expect(captura).toMatchObject({ origenFecha: "archivo", origenPosicion: "dispositivo" });
    const soloDispositivo = resolverCaptura(
      {},
      { tomadaEn: "2027-01-20T12:00:00Z", posicion: { lat: -30, lon: -60 } },
      "f",
    );
    expect(soloDispositivo.captura).toMatchObject({
      tomadaEn: new Date("2027-01-20T12:00:00Z"),
      origenFecha: "dispositivo",
      origenPosicion: "dispositivo",
    });
  });

  it("REQ-AMB-001: sin fecha ni posición del archivo o del dispositivo no hay captura (la hora de carga no vale)", () => {
    const { captura, errores } = resolverCaptura({}, undefined, "fotos[2]");
    expect(captura).toBeNull();
    expect(campos(errores)).toEqual(["fotos[2].tomadaEn", "fotos[2].posicion"]);
  });

  it("una fecha del dispositivo sin zona o una posición fuera de rango se rechazan", () => {
    const { errores } = resolverCaptura(
      {},
      { tomadaEn: "2027-01-20T12:00:00", posicion: { lat: -95, lon: -60 } },
      "fotos[0]",
    );
    expect(campos(errores)).toEqual(["fotos[0].dispositivo.tomadaEn", "fotos[0].dispositivo.posicion"]);
  });

  it("una fecha del EXIF que no existe no cuenta como del archivo", () => {
    const { captura, errores } = resolverCaptura(
      { fechaHora: "2027-02-30T10:00:00", posicion: { lat: -30, lon: -60 } },
      undefined,
      "f",
    );
    expect(captura).toBeNull();
    expect(campos(errores)).toEqual(["f.tomadaEn"]);
  });

  it("instanteIso exige zona y una fecha del calendario", () => {
    expect(instanteIso("2027-01-10T10:30:00.123-03:00")?.toISOString()).toBe("2027-01-10T13:30:00.123Z");
    expect(instanteIso("2027-01-10T10:30")).toBeNull();
    expect(instanteIso("2027-13-10T10:30Z")).toBeNull();
    expect(instanteIso("2027-01-10T24:30Z")).toBeNull();
  });
});

describe("fotos de la línea de base", () => {
  const conFecha = (fechaHora: string) => ({
    tipo: "image/jpeg",
    exif: { fechaHora, posicion: { lat: -26.8, lon: -65.2 } },
  });

  it("una foto es una imagen JPEG o PNG", () => {
    const { errores } = capturasDeFotos([{ ...conFecha("2027-01-10T10:00:00"), tipo: "application/pdf" }], concesion);
    expect(campos(errores)).toEqual(["fotos[0].tipo"]);
  });

  it("REQ-AMB-001: un punto sin foto no entra a la línea de base", () => {
    expect(campos(capturasDeFotos([], concesion).errores)).toEqual(["fotos"]);
  });

  it("REQ-AMB-001: una foto tomada después de la TdP no respalda el estado previo", () => {
    const { capturas, errores } = capturasDeFotos(
      [conFecha("2027-02-28T23:59:59"), conFecha("2027-03-01T00:00:00"), conFecha("2027-04-02T10:00:00")],
      concesion,
    );
    expect(capturas).toHaveLength(3);
    expect(campos(errores)).toEqual(["fotos[1].tomadaEn", "fotos[2].tomadaEn"]);
    expect(errores[0]?.mensaje).toMatch(/TdP/);
  });

  it("no más de veinte fotos por pedido", () => {
    const fotos = Array.from({ length: MAXIMO_DE_FOTOS + 1 }, () => conFecha("2027-01-10T10:00:00"));
    expect(campos(capturasDeFotos(fotos, concesion).errores)).toEqual(["fotos"]);
  });
});

describe("datos de un punto", () => {
  it("REQ-AMB-001: un punto con línea, ramal, km, descripción y fecha de relevamiento es válido", () => {
    expect(erroresDePunto(punto, concesion)).toEqual([]);
  });

  it("REQ-AMB-001: todas las faltas salen juntas", () => {
    const errores = erroresDePunto(
      { linea: "Belgrano", ramal: "", km: 1.2345, descripcion: "  ", relevadoEl: "2027-02-30" },
      concesion,
    );
    expect(campos(errores)).toEqual(["linea", "ramal", "relevadoEl", "km", "descripcion"]);
  });

  it("REQ-AMB-001: el relevamiento es anterior a la TdP", () => {
    expect(campos(erroresDePunto({ ...punto, relevadoEl: "2027-03-01" }, concesion))).toEqual(["relevadoEl"]);
    expect(erroresDePunto({ ...punto, relevadoEl: "2027-02-28" }, concesion)).toEqual([]);
  });

  it("km negativo o no finito y una descripción demasiado larga se rechazan", () => {
    expect(campos(erroresDePunto({ ...punto, km: -1 }, concesion))).toEqual(["km"]);
    expect(campos(erroresDePunto({ ...punto, km: Number.NaN }, concesion))).toEqual(["km"]);
    expect(campos(erroresDePunto({ ...punto, descripcion: "x".repeat(4001) }, concesion))).toEqual(["descripcion"]);
  });
});

describe("datos de un pasivo", () => {
  it("REQ-AMB-002: el tipo sale de un catálogo cerrado", () => {
    expect(TIPOS_DE_PASIVO).toEqual(["basural", "rezago_de_infraestructura", "derrame", "otro"]);
    expect(esTipoDePasivo("derrame")).toBe(true);
    expect(esTipoDePasivo("chatarra")).toBe(false);
    expect(campos(erroresDePasivo({ ...pasivo, tipo: "chatarra" }, concesion))).toEqual(["tipo"]);
  });

  it("REQ-AMB-002: «otro» exige descripción; los demás tipos no", () => {
    expect(erroresDePasivo(pasivo, concesion)).toEqual([]);
    expect(campos(erroresDePasivo({ ...pasivo, tipo: "otro", descripcion: " " }, concesion))).toEqual(["descripcion"]);
    expect(erroresDePasivo({ ...pasivo, tipo: "otro", descripcion: "Vagón abandonado" }, concesion)).toEqual([]);
  });

  it("REQ-AMB-002: km de inicio y fin y extensión estimada válidos", () => {
    const errores = erroresDePasivo({ ...pasivo, kmInicio: -2, kmFin: 1.0001, extensionEstimadaM: 0 }, concesion);
    expect(campos(errores)).toEqual(["kmInicio", "kmFin", "extensionEstimadaM"]);
  });
});

describe("conservación", () => {
  it("REQ-AMB-021: cada registro se conserva hasta el fin de la concesión más 10 años", () => {
    expect(conservarHasta("2077-02-28")).toBe("2087-02-28");
    expect(conservarHasta("2076-02-29")).toBe("2086-03-01");
  });

  it("un fin de concesión inválido es un error de configuración", () => {
    expect(() => conservarHasta("2077-02-30")).toThrow(/Fin de la concesión/);
    expect(() => conservarHasta("28/02/2077")).toThrow(/Fin de la concesión/);
  });
});

describe("errores juntos", () => {
  it("sin faltas no lanza; con faltas, un 422 con cada campo", () => {
    expect(() => exigirSinErrores([], "El punto")).not.toThrow();
    try {
      exigirSinErrores([{ campo: "km", mensaje: "x" }], "El punto");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ estado: 422, codigo: "linea-de-base-invalida", errores: [{ campo: "km" }] });
    }
  });

  it("la fecha argentina de un instante", () => {
    expect(fechaArgentina(new Date("2027-03-01T02:59:59Z"))).toBe("2027-02-28");
  });
});
