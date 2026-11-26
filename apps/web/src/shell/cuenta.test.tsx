// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import { itemDestino, MenuDeCuenta } from "./MenuDeCuenta.tsx";
import { CLAVE_TEMA, reiniciarTema } from "./tema.ts";

// Menú de cuenta al pie de la barra lateral (T0-35): quién es, tema de tres estados, atajos y cerrar sesión.

const concesionario: UsuarioWeb = {
  id: "u-1",
  nombre: "Centro de Control",
  empresa: "concesionaria",
  roles: ["concesionario"],
};

function montar(usuario: UsuarioWeb = concesionario) {
  const alAbrirAtajos = vi.fn();
  const alSalir = vi.fn(() => Promise.resolve());
  render(<MenuDeCuenta usuario={usuario} colapsada={false} alAbrirAtajos={alAbrirAtajos} alSalir={alSalir} />);
  return { alAbrirAtajos, alSalir, boton: screen.getByRole("button", { name: /^Cuenta:/ }) };
}

beforeEach(() => reiniciarTema());

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.tema;
});

describe("menú de cuenta", () => {
  it("el botón muestra el avatar con iniciales, el nombre y el rol; el menú suma la empresa del login", async () => {
    const { boton } = montar();
    expect(boton.querySelector(".cuenta__avatar")?.textContent).toBe("CC");
    expect(boton.textContent).toContain("Centro de Control");
    expect(boton.textContent).toContain("Concesionario");
    expect(boton.getAttribute("aria-haspopup")).toBe("menu");
    expect(boton.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(boton);
    expect(boton.getAttribute("aria-expanded")).toBe("true");
    const quien = document.querySelector(".menu-cuenta__quien") as HTMLElement;
    expect(quien.textContent).toContain("Centro de Control");
    expect(quien.textContent).toContain("Concesionario");
    expect(quien.textContent).toContain("Empresa concesionaria");
    expect(screen.getByRole("menu", { name: "Cuenta" })).toBeTruthy();
  });

  it("la CNRT ve su rol de solo lectura y, sin empresa en el token, el menú lo dice", async () => {
    const { boton } = montar({ id: "u-4", nombre: "Inspección CNRT", empresa: null, roles: ["cnrt"] });
    expect(boton.textContent).toContain("CNRT · solo lectura");
    await userEvent.click(boton);
    expect(document.querySelector(".menu-cuenta__empresa")?.textContent).toBe("Sin empresa asignada");
  });

  it("tema Claro / Oscuro / Sistema como opciones de radio: elegir lo aplica, lo recuerda y deja el menú abierto", async () => {
    const { boton } = montar();
    await userEvent.click(boton);
    const tema = screen.getByRole("group", { name: "Tema" });
    const opciones = within(tema).getAllByRole("menuitemradio");
    expect(opciones.map((o) => o.textContent)).toEqual(["Claro", "Oscuro", "Sistema"]);
    expect(opciones.map((o) => o.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    // Al abrir, el foco va al tema elegido.
    expect(document.activeElement).toBe(opciones[0]);

    await userEvent.click(within(tema).getByRole("menuitemradio", { name: "Oscuro" }));
    expect(document.documentElement.dataset.tema).toBe("oscuro");
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("oscuro");
    expect(within(tema).getByRole("menuitemradio", { name: "Oscuro" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menu", { name: "Cuenta" })).toBeTruthy();

    await userEvent.click(within(tema).getByRole("menuitemradio", { name: "Sistema" }));
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("sistema");
  });

  it("flechas recorren los ítems en círculo; Esc cierra y devuelve el foco al botón", async () => {
    const { boton } = montar();
    boton.focus();
    await userEvent.keyboard("{ArrowDown}");
    const menu = screen.getByRole("menu", { name: "Cuenta" });
    const nombres = () => (document.activeElement as HTMLElement).textContent;
    expect(nombres()).toBe("Claro");
    await userEvent.keyboard("{End}");
    expect(nombres()).toBe("Cerrar sesión");
    await userEvent.keyboard("{ArrowDown}");
    expect(nombres()).toBe("Claro");
    await userEvent.keyboard("{ArrowUp}");
    expect(nombres()).toBe("Cerrar sesión");
    await userEvent.keyboard("{ArrowUp}");
    expect(nombres()).toContain("Atajos de teclado");
    expect(menu.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(boton);
  });

  it("«Atajos de teclado» cierra el menú y abre la hoja; «Cerrar sesión» cierra la sesión", async () => {
    const { boton, alAbrirAtajos, alSalir } = montar();
    await userEvent.click(boton);
    await userEvent.click(screen.getByRole("menuitem", { name: /Atajos de teclado/ }));
    expect(alAbrirAtajos).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();

    await userEvent.click(boton);
    await userEvent.click(screen.getByRole("menuitem", { name: "Cerrar sesión" }));
    expect(alSalir).toHaveBeenCalledTimes(1);
  });

  it("si vuelve con «atrás» desde Keycloak (página restaurada de la caché), «Cerrar sesión» ya no está ocupado", async () => {
    const alSalir = vi.fn(() => new Promise<void>(() => {}));
    render(<MenuDeCuenta usuario={concesionario} colapsada={false} alAbrirAtajos={() => {}} alSalir={alSalir} />);
    await userEvent.click(screen.getByRole("button", { name: /^Cuenta:/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Cerrar sesión" }));
    const item = screen.getByRole("menuitem", { name: "Cerrando sesión…" });
    expect(item.getAttribute("aria-busy")).toBe("true");
    // Una carga normal (no restaurada) no lo libera: el cierre sigue en curso.
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
    });
    expect(item.getAttribute("aria-busy")).toBe("true");
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    const liberado = screen.getByRole("menuitem", { name: "Cerrar sesión" });
    expect(liberado.getAttribute("aria-busy")).toBeNull();
    await userEvent.click(liberado);
    expect(alSalir).toHaveBeenCalledTimes(2);
  });

  it("el recorrido del menú es circular y no se mueve con otras teclas", () => {
    expect(itemDestino("ArrowDown", 5, 4)).toBe(0);
    expect(itemDestino("ArrowUp", 5, 0)).toBe(4);
    expect(itemDestino("ArrowRight", 5, 1)).toBe(2);
    expect(itemDestino("ArrowLeft", 5, 1)).toBe(0);
    expect(itemDestino("Home", 5, 3)).toBe(0);
    expect(itemDestino("End", 5, 0)).toBe(4);
    expect(itemDestino("a", 5, 0)).toBeNull();
    expect(itemDestino("ArrowDown", 0, -1)).toBeNull();
  });
});
