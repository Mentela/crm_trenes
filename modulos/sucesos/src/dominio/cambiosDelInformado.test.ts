import { describe, expect, it } from "vitest";
import {
  CON_VALORES,
  CON_VALORES_RESERVADOS,
  cambiosDelSuceso,
  NO_SE_LISTAN,
  SIN_VALORES,
} from "./cambiosDelSuceso.ts";
import { COLUMNAS_PUBLICAS, UBICACION_E_IDS } from "./columnasDeLaExportacion.ts";
import { TEXTOS_LIBRES } from "./exportacion.ts";

const foto = (cambios: Record<string, unknown> = {}) => ({ estado: "informado", km: 1, clima: "Sol", ...cambios });

const SIN_RESERVADOS = { valor_anterior_reservado: null, valor_nuevo_reservado: null };
const sinValores = (campo: string) => ({
  campo,
  con_valores: false,
  valor_anterior: null,
  valor_nuevo: null,
  ...SIN_RESERVADOS,
});

describe("cambiosDelSuceso", () => {
  it("REQ-SUC-017: lista los cambios en cualquier estado del suceso, también antes de informado", () => {
    for (const estado of ["registrado", "informado", "normalizado", "en_investigacion"]) {
      expect(cambiosDelSuceso(foto({ estado }), foto({ estado, km: 2 }))).toEqual([
        { campo: "km", con_valores: true, valor_anterior: "1", valor_nuevo: "2", ...SIN_RESERVADOS },
      ]);
    }
  });

  it("REQ-SUC-017: lo que se escribe a mano lleva sus valores solo en las columnas reservadas", () => {
    expect(cambiosDelSuceso(foto(), foto({ clima: null }))).toEqual([
      { ...sinValores("clima"), valor_anterior_reservado: "Sol", valor_nuevo_reservado: null },
    ]);
  });

  it("REQ-SUC-017: la magnitud se separa: los vagones con sus valores reservados, el detalle y una parte que nadie clasificó, sin valores", () => {
    const vagones = [{ numero: "V-1", posicion: 1, estado: "Volcado" }];
    const antes = foto({ magnitud: { vagones, detalle: "Uno" } });
    expect(cambiosDelSuceso(antes, foto({ magnitud: { vagones, detalle: "Dos" } }))).toEqual([
      sinValores("magnitud.detalle"),
    ]);
    expect(cambiosDelSuceso(antes, foto({ magnitud: { vagones: [], detalle: "Uno" } }))).toEqual([
      {
        ...sinValores("magnitud.vagones"),
        valor_anterior_reservado: JSON.stringify(vagones),
        valor_nuevo_reservado: "[]",
      },
    ]);
    const conNueva = foto({ magnitud: { vagones, detalle: "Uno", testigo: "Ramón" } });
    for (const [de, a] of [
      [antes, conNueva],
      [conNueva, antes],
    ] as const) {
      expect(cambiosDelSuceso(de, a)).toEqual([sinValores("magnitud.testigo")]);
    }
    // Sin magnitud no hay vagones ni detalle: cargar solo el detalle no es un cambio de los vagones.
    expect(cambiosDelSuceso(foto({ magnitud: null }), foto({ magnitud: { vagones: [], detalle: "Uno" } }))).toEqual([
      sinValores("magnitud.detalle"),
    ]);
  });

  it("REQ-SUC-017: un campo que nadie clasificó figura como cambiado y sin valores: nunca pasa", () => {
    expect(cambiosDelSuceso(foto({ nuevo: "Ramón" }), foto({ nuevo: null }))).toEqual([sinValores("nuevo")]);
  });

  it("REQ-SUC-017: ningún texto que la exportación reserva lleva valores, y los que los llevan son públicos en la exportación", () => {
    const publicas = [...(COLUMNAS_PUBLICAS.sucesos ?? []), ...UBICACION_E_IDS];
    const SIN_TEXTO =
      /^(km|hora_|victimas_|heridos_|danos_|(inicio_trabajos|normalizado_en|cerrado_en|fuera_de_la_concesion|con_terceros|interrumpe|afecta_via_principal|incendio|derrame|dano_ambiental|acceso_vehicular)$)/;
    expect(CON_VALORES.filter((c) => (TEXTOS_LIBRES.sucesos ?? []).includes(c))).toEqual([]);
    expect(CON_VALORES.filter((c) => !SIN_TEXTO.test(c) && !publicas.includes(c))).toEqual(["no_aplica[].dato"]);
    // Lo que las exportaciones reservan por texto tampoco va a las columnas reservadas: ya tiene su tabla reservada.
    expect(CON_VALORES_RESERVADOS.filter((c) => (TEXTOS_LIBRES.sucesos ?? []).includes(c))).toEqual([]);
    expect(CON_VALORES_RESERVADOS).toEqual(["tren", "locomotora", "origen", "destino", "clima", "magnitud.vagones"]);
    // Las causas y las medidas, que se pueden reservar a mano (T1-494), no son datos del suceso.
    for (const lista of [CON_VALORES, CON_VALORES_RESERVADOS, SIN_VALORES, NO_SE_LISTAN]) {
      expect(lista.filter((c) => /causa|medida/.test(c))).toEqual([]);
    }
  });
});
