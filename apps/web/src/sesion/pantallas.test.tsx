// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PantallaAcceso } from "../paginas/Acceso.tsx";
import { SoloLectura } from "../paginas/SoloLectura.tsx";
import { Escritura, type FuenteDeSesion, ProveedorSesion } from "./contexto.tsx";
import type { UsuarioWeb } from "./usuario.ts";

afterEach(cleanup);

const concesionario: UsuarioWeb = {
  id: "1",
  nombre: "Centro de Control",
  empresa: "concesionaria",
  roles: ["concesionario"],
};
const cnrt: UsuarioWeb = { id: "4", nombre: "Inspección CNRT", empresa: "cnrt", roles: ["cnrt"] };

function fuente(usuario: UsuarioWeb | null): FuenteDeSesion {
  return { usuario: () => usuario, suscribir: () => () => {} };
}

function conSesion(usuario: UsuarioWeb | null, contenido: React.ReactNode) {
  return render(<ProveedorSesion sesion={fuente(usuario)}>{contenido}</ProveedorSesion>);
}

/** Una fuente con estado en la instancia, como la clase Sesion: sus métodos dependen de `this`. */
class FuenteConEstado {
  private oyentes = new Set<() => void>();
  constructor(private actual: UsuarioWeb | null) {}
  usuario() {
    return this.actual;
  }
  suscribir(oyente: () => void) {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  }
  cambiar(usuario: UsuarioWeb | null) {
    this.actual = usuario;
    for (const oyente of this.oyentes) oyente();
  }
}

describe("acciones de escritura", () => {
  it("REQ-PLA-006: con una sesión de verdad (una clase), la acción aparece y desaparece cuando cambia el usuario", () => {
    const sesion = new FuenteConEstado(concesionario);
    render(
      <ProveedorSesion sesion={sesion}>
        <Escritura>
          <button type="button">Nuevo registro</button>
        </Escritura>
      </ProveedorSesion>,
    );
    expect(screen.getByRole("button", { name: "Nuevo registro" })).toBeTruthy();
    act(() => sesion.cambiar(cnrt));
    expect(screen.queryByRole("button", { name: "Nuevo registro" })).toBeNull();
  });

  const accion = (
    <Escritura>
      <button type="button">Nuevo registro</button>
    </Escritura>
  );

  it("REQ-PLA-006: el usuario CNRT no ve acciones de escritura", () => {
    conSesion(cnrt, accion);
    expect(screen.queryByRole("button", { name: "Nuevo registro" })).toBeNull();
  });

  it("REQ-PLA-006: el concesionario sí las ve", () => {
    conSesion(concesionario, accion);
    expect(screen.getByRole("button", { name: "Nuevo registro" })).toBeTruthy();
  });

  it("REQ-PLA-006: lo que reemplaza a la acción en solo lectura se muestra solo a la CNRT", () => {
    const conReemplazo = (
      <Escritura sino={<p>Solo lectura</p>}>
        <button type="button">Nuevo registro</button>
      </Escritura>
    );
    conSesion(cnrt, conReemplazo);
    expect(screen.getByText("Solo lectura")).toBeTruthy();
    cleanup();
    conSesion(concesionario, conReemplazo);
    expect(screen.queryByText("Solo lectura")).toBeNull();
  });

  it("REQ-PLA-006: la página de solo lectura explica por qué y no ofrece la acción", () => {
    conSesion(cnrt, <SoloLectura volver={<a href="/modulos/sucesos">Volver al módulo</a>} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Tu acceso es de solo lectura");
    expect(screen.getByText(/técnico 10\.2/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Volver al módulo" })).toBeTruthy();
  });
});

describe("pantalla de acceso", () => {
  it("por defecto invita a ingresar con la cuenta de la concesión", async () => {
    const alIngresar = vi.fn();
    render(<PantallaAcceso alIngresar={alIngresar} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Ingresá al CRM ferroviario");
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Ingresar" }));
    expect(alIngresar).toHaveBeenCalledTimes(1);
  });

  it("sesión vencida: avisa y dice a qué pantalla vuelve", () => {
    render(<PantallaAcceso motivo="vencida" volver="/modulos/sucesos?ramal=C3" alIngresar={() => {}} />);
    const aviso = screen.getByRole("alert");
    expect(aviso.textContent).toContain("Tu sesión venció");
    expect(aviso.textContent).toContain("Sucesos y emergencias");
    expect(screen.getByRole("button", { name: "Ingresar de nuevo" })).toBeTruthy();
  });

  it("una ruta que no es de un módulo se muestra tal cual, como dato", () => {
    render(<PantallaAcceso motivo="vencida" volver="/sistema-de-diseno" alIngresar={() => {}} />);
    expect(screen.getByRole("alert").querySelector("code")?.textContent).toBe("/sistema-de-diseno");
  });

  it("después de salir confirma que la sesión está cerrada", () => {
    render(<PantallaAcceso motivo="salida" alIngresar={() => {}} />);
    expect(screen.getByRole("status").textContent).toContain("Cerraste la sesión");
  });

  it("si el ingreso falló lo dice y ofrece reintentar", () => {
    render(<PantallaAcceso motivo="error" alIngresar={() => {}} />);
    expect(screen.getByRole("alert").textContent).toContain("No pudimos completar el ingreso");
    expect(screen.getByRole("button", { name: "Reintentar el ingreso" })).toBeTruthy();
  });

  it("mientras abre el acceso, el botón queda ocupado y no se puede apretar de nuevo", async () => {
    const alIngresar = vi.fn(() => new Promise<void>(() => {}));
    render(<PantallaAcceso alIngresar={alIngresar} />);
    const boton = screen.getByRole("button", { name: "Ingresar" });
    await userEvent.click(boton);
    await userEvent.click(boton);
    expect(boton.getAttribute("aria-busy")).toBe("true");
    expect(alIngresar).toHaveBeenCalledTimes(1);
  });

  it("si vuelve con «atrás» desde Keycloak (página restaurada de la caché), el botón ya no está ocupado", async () => {
    render(<PantallaAcceso alIngresar={() => new Promise<void>(() => {})} />);
    const boton = screen.getByRole("button", { name: "Ingresar" });
    await userEvent.click(boton);
    expect(boton.getAttribute("aria-busy")).toBe("true");
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    expect(boton.getAttribute("aria-busy")).toBeNull();
  });

  it("REQ-PLA-006: si el cierre quedó solo en este navegador, avisa que el acceso único sigue abierto y ofrece reintentar", async () => {
    const alReintentarCierre = vi.fn(() => new Promise<void>(() => {}));
    const alIngresar = vi.fn();
    render(
      <PantallaAcceso motivo="cierre-incompleto" alIngresar={alIngresar} alReintentarCierre={alReintentarCierre} />,
    );
    const aviso = screen.getByRole("alert");
    expect(aviso.textContent).toContain("No pudimos cerrar la sesión en el acceso único");
    expect(aviso.textContent).toContain("Reintentá o cerrá el navegador");
    // Nunca el mensaje de salida exitosa.
    expect(document.body.textContent).not.toContain("Cerraste la sesión");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /Ingresar/ })).toBeNull();

    const boton = screen.getByRole("button", { name: "Reintentar el cierre" });
    await userEvent.click(boton);
    await userEvent.click(boton);
    expect(alReintentarCierre).toHaveBeenCalledTimes(1);
    expect(alIngresar).not.toHaveBeenCalled();
    expect(boton.getAttribute("aria-busy")).toBe("true");
  });

  it("REQ-PLA-006: si el reintento del cierre también falla, lo dice y deja volver a intentar", async () => {
    const alReintentarCierre = vi.fn(async () => {
      throw new Error("sin red");
    });
    render(<PantallaAcceso motivo="cierre-incompleto" alIngresar={() => {}} alReintentarCierre={alReintentarCierre} />);
    await userEvent.click(screen.getByRole("button", { name: "Reintentar el cierre" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Seguimos sin poder cerrar la sesión");
    expect(document.body.textContent).not.toContain("Cerraste la sesión");
    const boton = screen.getByRole("button", { name: "Reintentar el cierre" });
    expect(boton.getAttribute("aria-busy")).toBeNull();
    await userEvent.click(boton);
    expect(alReintentarCierre).toHaveBeenCalledTimes(2);
  });

  it("el aviso del motivo recibe el foco al montar: el lector de pantalla lo lee aunque exista desde la carga", () => {
    for (const motivo of ["vencida", "salida", "error", "cierre-incompleto"] as const) {
      render(<PantallaAcceso motivo={motivo} alIngresar={() => {}} alReintentarCierre={async () => {}} />);
      const aviso = screen.getByRole(motivo === "salida" ? "status" : "alert");
      expect(document.activeElement, motivo).toBe(aviso);
      expect(aviso.getAttribute("tabindex"), motivo).toBe("-1");
      cleanup();
    }
  });

  it("sin motivo no mueve el foco", () => {
    render(<PantallaAcceso alIngresar={() => {}} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("si no puede abrir el acceso (Keycloak caído), lo dice y deja reintentar", async () => {
    const alIngresar = vi.fn(async () => {
      throw new Error("sin red");
    });
    render(<PantallaAcceso alIngresar={alIngresar} />);
    await userEvent.click(screen.getByRole("button", { name: "Ingresar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos abrir el acceso");
    expect(screen.getByRole("button", { name: "Ingresar" }).getAttribute("aria-busy")).toBeNull();
  });
});
