import { describe, expect, it } from "vitest";
import { rutaDeRetorno } from "./retorno.ts";

describe("ruta a la que se vuelve después de ingresar", () => {
  it("conserva la ruta interna con su búsqueda y su ancla", () => {
    expect(rutaDeRetorno("/modulos/sucesos")).toBe("/modulos/sucesos");
    expect(rutaDeRetorno("/modulos/sucesos?ramal=C3#plazos")).toBe("/modulos/sucesos?ramal=C3#plazos");
  });

  it("nunca sale del sitio: lo que no es una ruta interna vuelve al panorama", () => {
    for (const ajena of [
      "https://otro.example/robar",
      "//otro.example/robar",
      "/\\otro.example",
      "/\t/otro.example",
      "javascript:alert(1)",
      "modulos/sucesos",
      "",
      undefined,
      42,
    ]) {
      expect(rutaDeRetorno(ajena), String(ajena)).toBe("/");
    }
  });

  it("no vuelve a las pantallas de acceso (evita un ciclo de ingreso)", () => {
    expect(rutaDeRetorno("/acceso")).toBe("/");
    expect(rutaDeRetorno("/acceso/retorno?code=x&state=y")).toBe("/");
    expect(rutaDeRetorno("/accesos-viales")).toBe("/accesos-viales");
  });
});
