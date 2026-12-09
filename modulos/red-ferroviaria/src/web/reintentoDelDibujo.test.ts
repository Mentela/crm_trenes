import { describe, expect, it } from "vitest";
import { urlParaReintentar } from "./reintentoDelDibujo.ts";

const ORIGEN = "https://crm.example";
const chunk = `${ORIGEN}/assets/DibujoDelMapa-Ab12.js`;

describe("la URL con que se vuelve a pedir el dibujo del mapa (T1-169)", () => {
  it("REQ-RED-024: del error de Chromium saca la URL del archivo y le suma el número de reintento", () => {
    const error = new TypeError(`Failed to fetch dynamically imported module: ${chunk}`);
    expect(urlParaReintentar(error, 1, [ORIGEN])).toBe(`${chunk}?reintento=1`);
  });

  it("REQ-RED-024: del error de Firefox también, y un reintento sobre un reintento cambia el número", () => {
    const error = new TypeError(`error loading dynamically imported module: ${chunk}?reintento=1`);
    expect(urlParaReintentar(error, 2, [ORIGEN])).toBe(`${chunk}?reintento=2`);
  });

  it("REQ-RED-024: si otro error envuelve al del navegador, busca la URL en su causa", () => {
    const delNavegador = new TypeError(`Failed to fetch dynamically imported module: ${chunk}`);
    const envoltorio = new Error("No se pudo cargar un módulo. Más en https://otro.example/ayuda", {
      cause: delNavegador,
    });
    expect(urlParaReintentar(envoltorio, 1, [ORIGEN])).toBe(`${chunk}?reintento=1`);
  });

  it("REQ-RED-024: en desarrollo el archivo es el .tsx que sirve Vite", () => {
    const error = new TypeError(
      "Failed to fetch dynamically imported module: http://localhost:5173/@fs/repo/modulos/red-ferroviaria/src/web/DibujoDelMapa.tsx",
    );
    expect(urlParaReintentar(error, 1, ["http://localhost:5173"])).toBe(
      "http://localhost:5173/@fs/repo/modulos/red-ferroviaria/src/web/DibujoDelMapa.tsx?reintento=1",
    );
  });

  it("REQ-RED-024: sin URL en el error (Safari, o un error al pintar) no hay URL para reintentar", () => {
    expect(urlParaReintentar(new TypeError("Importing a module script failed."), 1, [ORIGEN])).toBeNull();
    expect(urlParaReintentar(new Error("Cannot read properties of undefined"), 1, [ORIGEN])).toBeNull();
    expect(urlParaReintentar("no es un error", 1, [ORIGEN])).toBeNull();
  });

  it("solo vuelve a pedir un módulo de JavaScript del mismo origen de la página, nunca uno de afuera ni una hoja de estilos", () => {
    const deAfuera = new TypeError("Failed to fetch dynamically imported module: https://otro.example/x.js");
    expect(urlParaReintentar(deAfuera, 1, [ORIGEN])).toBeNull();
    const estilos = new Error(`Unable to preload CSS for ${ORIGEN}/assets/DibujoDelMapa-Ab12.css`);
    expect(urlParaReintentar(estilos, 1, [ORIGEN])).toBeNull();
    const sinOrigen = new TypeError(`Failed to fetch dynamically imported module: ${chunk}`);
    expect(urlParaReintentar(sinOrigen, 1, [])).toBeNull();
  });
});
