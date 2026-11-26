// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { claveDeRecientes, guardarRecientes, recientesGuardados } from "./recientes.ts";

afterEach(() => localStorage.clear());

describe("recientes recordados", () => {
  it("se recuerdan por usuario en este navegador: otra cuenta no los hereda", () => {
    guardarRecientes("ana", ["/modulos/trafico", "/"]);
    expect(recientesGuardados("ana")).toEqual(["/modulos/trafico", "/"]);
    expect(recientesGuardados("beto")).toEqual([]);
  });

  it("lo guardado que no es una lista de rutas se descarta", () => {
    localStorage.setItem(claveDeRecientes("ana"), "{roto");
    expect(recientesGuardados("ana")).toEqual([]);
    localStorage.setItem(claveDeRecientes("ana"), JSON.stringify(["/", 3, "https://otro.sitio", "/modulos/red"]));
    expect(recientesGuardados("ana")).toEqual(["/", "/modulos/red"]);
  });
});
