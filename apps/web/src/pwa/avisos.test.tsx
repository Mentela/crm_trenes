// @vitest-environment jsdom
import { type ColaSinConexion, type EntradaDeCola, ProveedorSesion, type UsuarioWeb } from "@crm/ui";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AvisoDeVersion, EstadoDeConexion } from "./avisos.tsx";
import { avisarVersionNueva, olvidarVersionNueva } from "./version.ts";

// Lo que la PWA le muestra a quien opera (T1-68): que hay una versión nueva para activar, y que está sin conexión
// con lo que tiene pendiente de enviar.

afterEach(() => {
  cleanup();
  olvidarVersionNueva();
});

describe("aviso de versión nueva", () => {
  it("no aparece hasta que hay una versión esperando; al pedirla, la activa una sola vez", async () => {
    render(<AvisoDeVersion />);
    expect(screen.queryByRole("status")).toBeNull();

    const activar = vi.fn();
    act(() => avisarVersionNueva(activar));
    const aviso = screen.getByRole("status");
    expect(aviso.textContent).toContain("Hay una versión nueva del CRM");
    expect(aviso.textContent).toContain("Se actualiza la pantalla completa");

    const boton = screen.getByRole("button", { name: "Actualizar ahora" });
    await userEvent.click(boton);
    expect(activar).toHaveBeenCalledTimes(1);
    const actualizando = screen.getByRole("button", { name: "Actualizando…" });
    expect((actualizando as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(actualizando);
    expect(activar).toHaveBeenCalledTimes(1);
  });
});

const usuario = { id: "u-1", nombre: "Ana Pérez" } as UsuarioWeb;
const sesion = { usuario: () => usuario, suscribir: () => () => {} };

function colaCon(pendientes: number): ColaSinConexion {
  const entradas = Array.from({ length: pendientes }, (_, i) => ({
    clave: `c${i}`,
    estado: "pendiente",
  })) as EntradaDeCola[];
  return {
    entradasDe: async () => entradas,
    suscribir: () => () => {},
  } as unknown as ColaSinConexion;
}

function conConexion(enLinea: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => enLinea });
}

describe("estado de la conexión", () => {
  afterEach(() => conConexion(true));

  it("con conexión no muestra nada", () => {
    conConexion(true);
    render(
      <ProveedorSesion sesion={sesion}>
        <EstadoDeConexion cola={colaCon(0)} />
      </ProveedorSesion>,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("al cortarse la conexión lo dice con lo pendiente de enviar, y desaparece cuando vuelve", async () => {
    conConexion(true);
    render(
      <ProveedorSesion sesion={sesion}>
        <EstadoDeConexion cola={colaCon(2)} />
      </ProveedorSesion>,
    );
    act(() => {
      conConexion(false);
      window.dispatchEvent(new Event("offline"));
    });
    const aviso = await screen.findByRole("status");
    expect(aviso.textContent).toContain("Sin conexión");
    expect(await screen.findByText("2 envíos esperan la señal")).toBeTruthy();

    act(() => {
      conConexion(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("si abre sin conexión, lo dice desde el primer momento (un envío, en singular)", async () => {
    conConexion(false);
    render(
      <ProveedorSesion sesion={sesion}>
        <EstadoDeConexion cola={colaCon(1)} />
      </ProveedorSesion>,
    );
    expect(screen.getByRole("status").textContent).toContain("Sin conexión");
    expect(await screen.findByText("1 envío espera la señal")).toBeTruthy();
  });
});
