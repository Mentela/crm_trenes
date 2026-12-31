// Qué número entra en su columna sin que PostgreSQL lo redondee ni falle (T1-683). La comparación con la definición real de
// cada columna está en `src/db/numeros.test.ts`.
import { describe, expect, it } from "vitest";
import { erroresDeReclamo, erroresDeRegistroSocial } from "./gestionSocial.ts";
import { erroresDeUbicacion } from "./inspecciones.ts";
import { CANTIDAD_DE_RESIDUO, EXTENSION_ESTIMADA, faltaDeNumero, KM } from "./numeros.ts";
import { erroresDeRetiro } from "./residuos.ts";

describe("números que se guardan", () => {
  it.each([
    [0.01, null],
    [12.35, null],
    [400, null],
    [9999999999.99, null],
    [0, "falta"],
    [-0, "falta"],
    [-1, "falta"],
    [Number.NaN, "falta"],
    [Number.POSITIVE_INFINITY, "falta"],
    [0.004, "decimalesDeMas"],
    [0.005, "decimalesDeMas"],
    [12.345, "decimalesDeMas"],
    [1e-7, "decimalesDeMas"],
    [Number.MIN_VALUE, "decimalesDeMas"],
    [10_000_000_000, "demasiadoGrande"],
    [12_345_678_901, "demasiadoGrande"],
    [1e21, "demasiadoGrande"],
    [Number.MAX_VALUE, "demasiadoGrande"],
  ] as const)("REQ-AMB-002: la extensión %s: %s", (valor, que) => {
    expect(faltaDeNumero(valor, EXTENSION_ESTIMADA)).toBe(que && EXTENSION_ESTIMADA[que]);
  });

  it.each([
    [0, null],
    [0.001, null],
    [1086.001, null],
    [999999.999, null],
    [-0.001, "falta"],
    [5.2504, "decimalesDeMas"],
    [999999.9999, "decimalesDeMas"],
    [1_000_000, "demasiadoGrande"],
  ] as const)("REQ-AMB-001: el km %s: %s", (valor, que) => {
    expect(faltaDeNumero(valor, KM)).toBe(que && KM[que]);
  });

  it("REQ-AMB-011: la cantidad de un residuo llega hasta el máximo de su columna", () => {
    expect(faltaDeNumero(99999999999.999, CANTIDAD_DE_RESIDUO)).toBeNull();
    expect(faltaDeNumero(100_000_000_000, CANTIDAD_DE_RESIDUO)).toBe(CANTIDAD_DE_RESIDUO.demasiadoGrande);
    expect(faltaDeNumero(1e-10, CANTIDAD_DE_RESIDUO)).toBe(CANTIDAD_DE_RESIDUO.decimalesDeMas);
  });

  it("cuenta los decimales sin errores de coma flotante", () => {
    // 1,005 × 100 da 100,49999999999999 y 1,1 × 1000 da 1100, pero 4,35 × 100 da 434,99999999999994.
    expect(1.005 * 100).not.toBe(100.5);
    expect(faltaDeNumero(1.005, KM)).toBeNull();
    expect(faltaDeNumero(1.005, EXTENSION_ESTIMADA)).toBe(EXTENSION_ESTIMADA.decimalesDeMas);
    expect(faltaDeNumero(4.35, EXTENSION_ESTIMADA)).toBeNull();
    // 0,1 + 0,2 es 0,30000000000000004: eso es lo que llegaría a la base, y ahí se redondearía.
    expect(faltaDeNumero(0.1 + 0.2, EXTENSION_ESTIMADA)).toBe(EXTENSION_ESTIMADA.decimalesDeMas);
    expect(faltaDeNumero(0.3, EXTENSION_ESTIMADA)).toBeNull();
    // Con la cuenta anterior (× 1000, con tolerancia) estos dos pasaban, y la base los redondeaba a 5,250 y 1000000,000.
    expect(faltaDeNumero(5.2500000001, KM)).toBe(KM.decimalesDeMas);
    expect(faltaDeNumero(999999.9999999999, KM)).toBe(KM.decimalesDeMas);
    // Todos los números de dos decimales entran, de a uno hasta 1.000 y cerca del máximo.
    for (let centimos = 1; centimos <= 100_000; centimos++) {
      expect(faltaDeNumero(centimos / 100, EXTENSION_ESTIMADA)).toBeNull();
      expect(faltaDeNumero((999_999_999_999 - centimos) / 100, EXTENSION_ESTIMADA)).toBeNull();
    }
  });

  it("en lo que escribió la persona cuenta los decimales como están escritos", () => {
    expect(faltaDeNumero("12.35", EXTENSION_ESTIMADA)).toBeNull();
    expect(faltaDeNumero("007.5", EXTENSION_ESTIMADA)).toBeNull();
    expect(faltaDeNumero(".5", EXTENSION_ESTIMADA)).toBeNull();
    expect(faltaDeNumero("5.", EXTENSION_ESTIMADA)).toBeNull();
    // «1.500» son mil quinientos metros para quien lo escribe, no 1,5.
    expect(faltaDeNumero("1.500", EXTENSION_ESTIMADA)).toBe(EXTENSION_ESTIMADA.decimalesDeMas);
    // Un número de máquina ya perdió estos decimales; el texto, no.
    expect(faltaDeNumero("9999999999.9900000001", EXTENSION_ESTIMADA)).toBe(EXTENSION_ESTIMADA.decimalesDeMas);
    for (const texto of ["", ".", "doce", "1e3", "0x10", "-3", "1.234.5", "Infinity"]) {
      expect(faltaDeNumero(texto, EXTENSION_ESTIMADA), texto).toBe(EXTENSION_ESTIMADA.falta);
    }
  });

  it("los demás flujos con km no lo redondean en silencio", () => {
    const hoy = "2027-05-10";
    const ubicacion = { linea: "belgrano", ramal: "c3", km: 5.2504 };
    const falta = { campo: "km", mensaje: KM.decimalesDeMas };
    expect(erroresDeUbicacion({ ...ubicacion, sitio: "traza", sitioNombre: null })).toEqual([falta]);
    expect(
      erroresDeRetiro(
        {
          ...ubicacion,
          obra: "Obra",
          tipo: "chatarra",
          cantidad: 1.5,
          unidad: "t",
          retiradoEl: hoy,
          transportista: "Transportes",
          destino: "Planta",
          manifiesto: null,
        },
        { hoy },
      ),
    ).toEqual([falta]);
    const registro = { clase: "reunion", fecha: hoy, partes: ["Vecinos"], asunto: "Cruce", venceEl: null } as const;
    expect(
      erroresDeRegistroSocial({ ...ubicacion, ...registro, partes: ["Vecinos"], avisoDiasAntes: 30 }, { hoy }),
    ).toEqual([falta]);
    const reclamo = { recibidoEl: hoy, reclamante: "Vecinos", contacto: null, canal: "nota", descripcion: "Ruido" };
    expect(erroresDeReclamo({ ...ubicacion, ...reclamo, canal: "nota" }, { hoy })).toEqual([falta]);
  });
});
