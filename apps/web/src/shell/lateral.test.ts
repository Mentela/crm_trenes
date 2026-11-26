// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  CLAVE_LATERAL,
  esAtajoDeAyuda,
  esAtajoDeComandos,
  esAtajoDeLateral,
  guardarLateral,
  lateralColapsadaGuardada,
  teclaDeComando,
} from "./lateral.ts";

afterEach(() => localStorage.clear());

const tecla = (key: string, extra: Partial<KeyboardEventInit> = {}) => new KeyboardEvent("keydown", { key, ...extra });

describe("barra lateral colapsable", () => {
  it("arranca abierta y recuerda en el navegador si se colapsó", () => {
    expect(lateralColapsadaGuardada()).toBe(false);
    guardarLateral(true);
    expect(localStorage.getItem(CLAVE_LATERAL)).toBe("colapsada");
    expect(lateralColapsadaGuardada()).toBe(true);
    guardarLateral(false);
    expect(lateralColapsadaGuardada()).toBe(false);
  });

  it("se alterna con ⌘B o Ctrl+B, sin otros modificadores", () => {
    expect(esAtajoDeLateral(tecla("b", { ctrlKey: true }))).toBe(true);
    expect(esAtajoDeLateral(tecla("B", { metaKey: true }))).toBe(true);
    expect(esAtajoDeLateral(tecla("b"))).toBe(false);
    expect(esAtajoDeLateral(tecla("b", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(esAtajoDeLateral(tecla("b", { ctrlKey: true, altKey: true }))).toBe(false);
    expect(esAtajoDeLateral(tecla("k", { ctrlKey: true }))).toBe(false);
    // La repetición de una tecla apretada no vuelve a alternar.
    expect(esAtajoDeLateral(tecla("b", { ctrlKey: true, repeat: true }))).toBe(false);
  });

  it("muestra ⌘ en Mac y Ctrl en el resto", () => {
    expect(teclaDeComando("MacIntel")).toBe("⌘");
    expect(teclaDeComando("iPhone")).toBe("⌘");
    expect(teclaDeComando("Win32")).toBe("Ctrl");
    expect(teclaDeComando("Linux x86_64")).toBe("Ctrl");
  });
});

describe("menú de comandos", () => {
  it("abre con ⌘K o Ctrl+K, sin otros modificadores ni repetición, también desde un campo", () => {
    expect(esAtajoDeComandos(tecla("k", { ctrlKey: true }))).toBe(true);
    expect(esAtajoDeComandos(tecla("K", { metaKey: true }))).toBe(true);
    expect(esAtajoDeComandos(tecla("k"))).toBe(false);
    expect(esAtajoDeComandos(tecla("k", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(esAtajoDeComandos(tecla("k", { ctrlKey: true, altKey: true }))).toBe(false);
    expect(esAtajoDeComandos(tecla("k", { ctrlKey: true, repeat: true }))).toBe(false);
  });

  it("no se dispara si el campo con el foco ya usa ⌘K para lo suyo (lo atendió antes)", () => {
    const atendido = tecla("k", { ctrlKey: true, cancelable: true });
    atendido.preventDefault();
    expect(esAtajoDeComandos(atendido)).toBe(false);
  });
});

describe("hoja de atajos", () => {
  it("abre con «?» fuera de los campos y nunca pisa lo que se escribe", () => {
    const parrafo = document.createElement("p");
    const campo = document.createElement("input");
    const area = document.createElement("textarea");
    const editable = document.createElement("div");
    // jsdom no implementa la propiedad contentEditable: se usa el atributo, que es lo que mira el atajo.
    editable.setAttribute("contenteditable", "true");
    expect(esAtajoDeAyuda(tecla("?"), parrafo)).toBe(true);
    expect(esAtajoDeAyuda(tecla("?"), campo)).toBe(false);
    expect(esAtajoDeAyuda(tecla("?"), area)).toBe(false);
    expect(esAtajoDeAyuda(tecla("?"), editable)).toBe(false);
    expect(esAtajoDeAyuda(tecla("?", { ctrlKey: true }), parrafo)).toBe(false);
    expect(esAtajoDeAyuda(tecla("/"), parrafo)).toBe(false);
  });
});
