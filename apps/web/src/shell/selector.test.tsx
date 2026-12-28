// @vitest-environment jsdom
import type { Usuario } from "@crm/identidad";
import { claimsDe, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { type FuenteDeSesion, ProveedorAlcance, ProveedorSesion, textoDeMiga, useAlcance } from "@crm/ui";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { alcanceDesdeToken, usuarioDesdeToken } from "../sesion/usuario.ts";
import { SelectorDeAlcance } from "./SelectorDeAlcance.tsx";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * Dónde guarda el navegador el alcance elegido por cada usuario (`guardado.ts` de @crm/ui). Va escrita a mano: es un
 * dato que ya está en los navegadores, y cambiarla haría perder lo que cada uno eligió.
 */
const claveDeAlcance = (usuarioId: string) => `crm.alcance.${usuarioId}`;

/** Un JWT sin firma válida: la web no verifica (eso lo hace la API), solo lee los claims para la interfaz. */
function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.firma`;
}

/** La sesión de la web con el token que Keycloak le daría al usuario de prueba de @crm/identidad. */
function fuente(usuario: Usuario): FuenteDeSesion {
  const acceso = token(claimsDe(usuario));
  const usuarioWeb = usuarioDesdeToken(acceso);
  const alcance = alcanceDesdeToken(acceso);
  return { usuario: () => usuarioWeb, alcancePermitido: () => alcance, suscribir: () => () => {} };
}

/** Lo que leen las rutas y las migas del mismo contexto. */
function Migas() {
  return <output aria-label="Migas">{textoDeMiga(useAlcance().actual)}</output>;
}

function montar(usuario: Usuario, colapsada = false) {
  return render(
    <ProveedorSesion sesion={fuente(usuario)}>
      <ProveedorAlcance>
        <SelectorDeAlcance colapsada={colapsada} />
        <Migas />
        <button type="button">Afuera</button>
      </ProveedorAlcance>
    </ProveedorSesion>,
  );
}

const disparador = () => screen.getByRole("button", { name: /^Alcance:/ });
const buscador = () => screen.getByRole("combobox", { name: "Buscar línea o ramal" });
const opciones = () => within(screen.getByRole("listbox", { name: "Líneas y ramales" })).getAllByRole("option");
const migas = () => screen.getByRole("status", { name: "Migas" });

describe("selector de alcance", () => {
  it("muestra línea y ramal en dos renglones y abre un buscador con la lista (combobox y listbox)", async () => {
    montar(USUARIOS_DE_EJEMPLO.concesionario);
    expect(disparador().textContent).toContain("Todas las líneas");
    expect(disparador().textContent).toContain("Todos los ramales");
    expect(disparador().getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(disparador());
    expect(disparador().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(buscador());
    expect(buscador().getAttribute("aria-autocomplete")).toBe("list");
    const listbox = screen.getByRole("listbox", { name: "Líneas y ramales" });
    expect(buscador().getAttribute("aria-controls")).toBe(listbox.id);
    // Arranca parado en lo que rige.
    const elegida = opciones().find((o) => o.getAttribute("aria-selected") === "true");
    expect(elegida?.textContent).toContain("Todas las líneas");
    expect(buscador().getAttribute("aria-activedescendant")).toBe(elegida?.id);
  });

  it("se elige con el teclado: flechas, Enter, y el foco vuelve al botón", async () => {
    montar(USUARIOS_DE_EJEMPLO.concesionario);
    disparador().focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    const activa = document.getElementById(buscador().getAttribute("aria-activedescendant") ?? "");
    expect(activa?.textContent).toContain("San Martín");
    await userEvent.keyboard("{ArrowUp}{End}");
    expect(document.getElementById(buscador().getAttribute("aria-activedescendant") ?? "")?.textContent).toContain(
      "Urquiza",
    );
    await userEvent.keyboard("{Home}{ArrowDown}{Enter}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(disparador());
    expect(disparador().textContent).toContain("Belgrano");
    // Las migas leen el mismo alcance.
    expect(migas().textContent).toBe("Belgrano");
  });

  it("Esc cierra sin cambiar el alcance y devuelve el foco; flecha abajo en el botón también abre", async () => {
    montar(USUARIOS_DE_EJEMPLO.concesionario);
    disparador().focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(buscador());
    await userEvent.keyboard("{ArrowDown}{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(disparador());
    expect(migas().textContent).toBe("Todas las líneas");
  });

  it("cierra al hacer clic afuera o al salir con Tab, sin robar el foco", async () => {
    montar(USUARIOS_DE_EJEMPLO.concesionario);
    await userEvent.click(disparador());
    await userEvent.click(screen.getByRole("button", { name: "Afuera" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Afuera" }));
    await userEvent.click(disparador());
    await userEvent.tab();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("el buscador ignora tildes, elige el primer resultado con Enter y dice cuando no hay ninguno", async () => {
    montar(USUARIOS_DE_EJEMPLO.concesionario);
    await userEvent.click(disparador());
    await userEvent.type(buscador(), "martin");
    expect(opciones().map((o) => o.textContent)).toEqual([expect.stringContaining("San Martín")]);
    await userEvent.clear(buscador());
    await userEvent.type(buscador(), "roca");
    expect(screen.getByText("Sin resultados para «roca».")).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(buscador().getAttribute("aria-expanded")).toBe("false");
    await userEvent.clear(buscador());
    await userEvent.type(buscador(), "urq{Enter}");
    expect(migas().textContent).toBe("Urquiza");
  });

  it("REQ-PLA-006: la CNRT ve todas las líneas; «Todos los ramales» deshabilitado con su motivo, sin ramales de ejemplo", async () => {
    montar(USUARIOS_DE_EJEMPLO.cnrt);
    await userEvent.click(disparador());
    const habilitadas = opciones().filter((o) => o.getAttribute("aria-disabled") !== "true");
    expect(habilitadas.map((o) => o.querySelector(".opcion__texto")?.textContent)).toEqual([
      "Todas las líneas",
      "Belgrano",
      "San Martín",
      "Urquiza",
    ]);
    const ramales = screen.getByRole("option", { name: /Todos los ramales/, description: /red ferroviaria/ });
    expect(ramales.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(/se eligen cuando esté cargada la red ferroviaria/)).toBeTruthy();
    expect(opciones().some((o) => /Ramal /.test(o.textContent ?? ""))).toBe(false);
    // El deshabilitado no se puede elegir ni con el mouse ni con las flechas.
    await userEvent.click(ramales);
    expect(screen.getByRole("listbox")).toBeTruthy();
    await userEvent.keyboard("{End}");
    expect(buscador().getAttribute("aria-activedescendant")).not.toBe(ramales.id);
  });

  it("REQ-PLA-006: el subcontratista solo ve su línea y su ramal", async () => {
    montar(USUARIOS_DE_EJEMPLO.subcontratista);
    expect(disparador().textContent).toContain("Belgrano");
    expect(disparador().textContent).toContain("Ramal c3");
    await userEvent.click(disparador());
    expect(opciones().map((o) => o.textContent)).toEqual([expect.stringMatching(/Belgrano.*Ramal c3/)]);
    expect(screen.queryByText(/red ferroviaria/)).toBeNull();
    expect(migas().textContent).toBe("Belgrano · Ramal c3");
  });

  it("REQ-PLA-006: el operador solo ve sus líneas, sin San Martín", async () => {
    montar(USUARIOS_DE_EJEMPLO.operador);
    await userEvent.click(disparador());
    const textos = opciones()
      .filter((o) => o.getAttribute("aria-disabled") !== "true")
      .map((o) => o.querySelector(".opcion__texto")?.textContent);
    expect(textos).toEqual(["Todas tus líneas", "Belgrano", "Urquiza"]);
  });

  it("se recuerda por usuario al volver a montar (recargar)", async () => {
    const primera = montar(USUARIOS_DE_EJEMPLO.concesionario);
    await userEvent.click(disparador());
    await userEvent.type(buscador(), "urquiza{Enter}");
    expect(localStorage.getItem(claveDeAlcance(USUARIOS_DE_EJEMPLO.concesionario.id))).toBe(
      JSON.stringify({ linea: "urquiza", ramal: null }),
    );
    primera.unmount();
    const segunda = montar(USUARIOS_DE_EJEMPLO.concesionario);
    expect(migas().textContent).toBe("Urquiza");
    segunda.unmount();
    // Otra cuenta en el mismo navegador no hereda la elección.
    montar(USUARIOS_DE_EJEMPLO.cnrt);
    expect(migas().textContent).toBe("Todas las líneas");
  });

  it("lo guardado que el usuario ya no puede ver no rige", () => {
    localStorage.setItem(
      claveDeAlcance(USUARIOS_DE_EJEMPLO.operador.id),
      JSON.stringify({ linea: "san-martin", ramal: null }),
    );
    montar(USUARIOS_DE_EJEMPLO.operador);
    expect(migas().textContent).toBe("Todas tus líneas");
  });

  it("colapsada la barra, el botón muestra la sigla de la línea", async () => {
    montar(USUARIOS_DE_EJEMPLO.concesionario, true);
    expect(disparador().querySelector(".alcance__sigla")?.textContent).toBe("Todas");
    await userEvent.click(disparador());
    await userEvent.type(buscador(), "san{Enter}");
    expect(disparador().querySelector(".alcance__sigla")?.textContent).toBe("LSM");
    expect(disparador().closest(".selector")?.classList.contains("selector--colapsada")).toBe(true);
  });

  it("un usuario sin líneas asignadas no tiene nada que elegir y lo dice", () => {
    const sinLineas: Usuario = {
      ...USUARIOS_DE_EJEMPLO.subcontratista,
      alcance: { empresas: [], lineas: [], ramales: [] },
    };
    montar(sinLineas);
    expect(screen.queryByRole("button", { name: /^Alcance:/ })).toBeNull();
    expect(document.querySelector(".selector .alcance__linea")?.textContent).toBe("Sin líneas asignadas");
    expect(migas().textContent).toBe("Sin líneas asignadas");
  });
});
