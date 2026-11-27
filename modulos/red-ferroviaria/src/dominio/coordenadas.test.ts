import { describe, expect, it } from "vitest";
import { convertirDms } from "./coordenadas.ts";

describe("convertirDms", () => {
  it("REQ-RED-012: convierte grados, minutos y segundos del anexo 2 a decimales, con el hemisferio sur y oeste negativos", () => {
    expect(convertirDms(`24°47'15.3"S`, "latitud")).toEqual({ valida: true, decimal: -24.787583 });
    expect(convertirDms(`65°24'36"O`, "longitud")).toEqual({ valida: true, decimal: -65.41 });
    expect(convertirDms(`65° 24' 36'' W`, "longitud")).toEqual({ valida: true, decimal: -65.41 });
  });

  it("REQ-RED-012: acepta la coma decimal, los signos tipográficos, el hemisferio adelante y el signo menos", () => {
    expect(convertirDms("24º 47’ 15,3” S", "latitud")).toEqual({ valida: true, decimal: -24.787583 });
    expect(convertirDms("S 24°47′15.3″", "latitud")).toEqual({ valida: true, decimal: -24.787583 });
    expect(convertirDms(`-24°47'15.3"`, "latitud")).toEqual({ valida: true, decimal: -24.787583 });
    expect(convertirDms("24 47 15.3 S", "latitud")).toEqual({ valida: true, decimal: -24.787583 });
  });

  it("REQ-RED-012: sin hemisferio ni signo toma el de la columna del anexo 2 (latitud sur, longitud oeste)", () => {
    expect(convertirDms(`27°22'0"`, "latitud")).toEqual({ valida: true, decimal: -27.366667 });
    expect(convertirDms(`55°53'24"`, "longitud")).toEqual({ valida: true, decimal: -55.89 });
  });

  it("REQ-RED-012: una conversión inválida no se adivina: dice por qué", () => {
    const casos: [string, "latitud" | "longitud"][] = [
      ["", "latitud"],
      ["sin dato", "latitud"],
      [`24°61'00"S`, "latitud"],
      [`24°47'60"S`, "latitud"],
      [`24°47'15"E`, "latitud"],
      [`65°24'36"N`, "longitud"],
      [`24°47'15"N`, "latitud"],
      [`-24°47'15"N`, "latitud"],
      [`95°00'00"S`, "latitud"],
      [`10°00'00"S`, "latitud"],
      [`24°47'15"S 3`, "latitud"],
      [`24,5°47'S`, "latitud"],
    ];
    for (const [texto, eje] of casos) {
      const resultado = convertirDms(texto, eje);
      expect(resultado, texto).toMatchObject({ valida: false, motivo: expect.any(String) });
    }
  });
});
