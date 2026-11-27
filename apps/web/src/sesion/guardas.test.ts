import type { UsuarioWeb } from "@crm/ui";
import { isRedirect } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { accesoPorVencimiento, exigirSesion } from "./guardas.ts";

// La guarda de escritura por rol (`exigirEscritura`) es de @crm/ui y se prueba allá (sesion/guardas.test.ts).

const concesionario: UsuarioWeb = {
  id: "1",
  nombre: "Centro de Control",
  empresa: "concesionaria",
  roles: ["concesionario"],
};

function capturar(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("guarda de sesión", () => {
  it("sin sesión manda a la pantalla de acceso con la ruta pedida para volver", () => {
    const error = capturar(() =>
      exigirSesion({ usuario: () => null, tomarMotivo: () => undefined }, { href: "/modulos/sucesos?ramal=C3" }),
    );
    expect(isRedirect(error)).toBe(true);
    expect((error as { options: unknown }).options).toMatchObject({
      to: "/acceso",
      search: { volver: "/modulos/sucesos?ramal=C3" },
    });
  });

  it("sesión vencida al cargar: el acceso lo dice y conserva la ruta", () => {
    const error = capturar(() =>
      exigirSesion({ usuario: () => null, tomarMotivo: () => "vencida" }, { href: "/modulos/sucesos" }),
    );
    expect((error as { options: unknown }).options).toMatchObject({
      search: { motivo: "vencida", volver: "/modulos/sucesos" },
    });
  });

  it("con sesión deja pasar", () => {
    expect(() =>
      exigirSesion({ usuario: () => concesionario, tomarMotivo: () => undefined }, { href: "/" }),
    ).not.toThrow();
  });

  it("sesión vencida → vuelve al login sin perder la ruta", () => {
    expect(accesoPorVencimiento("/modulos/sucesos?ramal=C3#plazos")).toEqual({
      to: "/acceso",
      search: { motivo: "vencida", volver: "/modulos/sucesos?ramal=C3#plazos" },
    });
  });
});
