import { describe, expect, it } from "vitest";
import { CON_VALORES, cambiosDelInformado, NO_SE_LISTAN, SIN_VALORES } from "./cambiosDelInformado.ts";
import { COLUMNAS_PUBLICAS, UBICACION_E_IDS } from "./columnasDeLaExportacion.ts";
import { TEXTOS_LIBRES } from "./exportacion.ts";

const foto = (cambios: Record<string, unknown> = {}) => ({ estado: "informado", km: 1, clima: "Sol", ...cambios });

describe("cambiosDelInformado", () => {
  it("REQ-SUC-017: antes de informado no hay cambios que listar; después, en cualquier estado", () => {
    expect(cambiosDelInformado(foto({ estado: "registrado" }), foto({ estado: "informado", km: 2 }))).toEqual([]);
    for (const estado of ["informado", "normalizado", "en_investigacion"]) {
      expect(cambiosDelInformado(foto({ estado }), foto({ estado, km: 2 }))).toEqual([
        { campo: "km", con_valores: true, valor_anterior: "1", valor_nuevo: "2" },
      ]);
    }
  });

  it("REQ-SUC-017: un campo que nadie clasificó figura como cambiado y sin valores: nunca pasa", () => {
    expect(cambiosDelInformado(foto({ nuevo: "Ramón" }), foto({ nuevo: null }))).toEqual([
      { campo: "nuevo", con_valores: false, valor_anterior: null, valor_nuevo: null },
    ]);
  });

  it("REQ-SUC-017: ningún texto que la exportación reserva lleva valores, y los que los llevan son públicos en la exportación", () => {
    const publicas = [...(COLUMNAS_PUBLICAS.sucesos ?? []), ...UBICACION_E_IDS];
    const SIN_TEXTO =
      /^(km|hora_|victimas_|heridos_|danos_|(inicio_trabajos|normalizado_en|cerrado_en|fuera_de_la_concesion|con_terceros|interrumpe|afecta_via_principal|incendio|derrame|dano_ambiental|acceso_vehicular)$)/;
    expect(CON_VALORES.filter((c) => (TEXTOS_LIBRES.sucesos ?? []).includes(c))).toEqual([]);
    expect(CON_VALORES.filter((c) => !SIN_TEXTO.test(c) && !publicas.includes(c))).toEqual(["no_aplica[].dato"]);
    // Las causas y las medidas, que se pueden reservar a mano (T1-494), no son datos del suceso.
    for (const lista of [CON_VALORES, SIN_VALORES, NO_SE_LISTAN]) {
      expect(lista.filter((c) => /causa|medida/.test(c))).toEqual([]);
    }
  });
});
