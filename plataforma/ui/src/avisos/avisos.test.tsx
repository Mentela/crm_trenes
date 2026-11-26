// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Avisos } from "./Avisos.tsx";
import { avisar, cerrarAviso, DURACION_DE_AVISO, limpiarAvisos, MAXIMO_DE_AVISOS } from "./avisos.ts";

// Avisos flotantes (T0-35): una sola API, `avisar`, que cualquier pantalla llama sin montar nada propio.

const pila = () => screen.getByRole("list", { name: "Avisos" });
const avisosALaVista = () => within(pila()).queryAllByRole("listitem");

/** Una pantalla cualquiera que avisa con la API única, sin conocer la pila. */
function PantallaQueAvisa() {
  return (
    <button type="button" onClick={() => avisar({ titulo: "Guardamos el boletín", tono: "exito" })}>
      Guardar
    </button>
  );
}

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  act(() => limpiarAvisos());
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("avisos flotantes", () => {
  it("cualquier pantalla avisa con la API única y la pila lo anuncia en una región aria-live polite", () => {
    render(
      <>
        <PantallaQueAvisa />
        <Avisos />
      </>,
    );
    expect(pila().getAttribute("aria-live")).toBe("polite");
    expect(avisosALaVista()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(avisosALaVista()).toHaveLength(1);
    expect(avisosALaVista()[0]?.textContent).toContain("Guardamos el boletín");
    // El tono también se dice en palabras: no depende del color del ícono.
    expect(avisosALaVista()[0]?.textContent).toContain("Listo: ");
  });

  it("se apilan del más viejo al más nuevo y, llena la pila, sale el más viejo que no es de error", () => {
    render(<Avisos />);
    act(() => {
      avisar({ titulo: "No pudimos guardar", tono: "error" });
      avisar({ titulo: "Uno" });
      avisar({ titulo: "Dos" });
      avisar({ titulo: "Tres" });
    });
    expect(avisosALaVista().map((a) => a.querySelector(".flotante__titulo")?.textContent)).toEqual([
      "Error: No pudimos guardar",
      "Uno",
      "Dos",
      "Tres",
    ]);
    act(() => {
      avisar({ titulo: "Cuatro", detalle: "El quinto empuja al más viejo que no es de error." });
    });
    expect(avisosALaVista()).toHaveLength(MAXIMO_DE_AVISOS);
    expect(avisosALaVista().map((a) => a.querySelector(".flotante__titulo")?.textContent)).toEqual([
      "Error: No pudimos guardar",
      "Dos",
      "Tres",
      "Cuatro",
    ]);
    expect(avisosALaVista()[3]?.textContent).toContain("El quinto empuja al más viejo que no es de error.");
  });

  it("se cierra con su botón y la API también puede cerrarlo", () => {
    render(<Avisos />);
    let id = "";
    act(() => {
      avisar({ titulo: "Uno" });
      id = avisar({ titulo: "Dos" });
    });
    const [uno] = avisosALaVista();
    fireEvent.click(within(uno as HTMLElement).getByRole("button", { name: "Cerrar aviso" }));
    expect(avisosALaVista().map((a) => a.querySelector(".flotante__titulo")?.textContent)).toEqual(["Dos"]);
    act(() => cerrarAviso(id));
    expect(avisosALaVista()).toHaveLength(0);
  });

  it("Esc cierra el más nuevo, salvo que haya un diálogo abierto que lo use", () => {
    render(<Avisos />);
    act(() => {
      avisar({ titulo: "Uno" });
      avisar({ titulo: "Dos" });
    });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(avisosALaVista().map((a) => a.querySelector(".flotante__titulo")?.textContent)).toEqual(["Uno"]);

    const dialogo = document.createElement("dialog");
    dialogo.setAttribute("open", "");
    document.body.append(dialogo);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(avisosALaVista()).toHaveLength(1);
    dialogo.remove();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(avisosALaVista()).toHaveLength(0);
  });

  it("con el foco en un aviso, Esc cierra ese y el foco pasa al que queda", () => {
    render(<Avisos />);
    act(() => {
      avisar({ titulo: "Uno" });
      avisar({ titulo: "Dos" });
    });
    const [uno, dos] = avisosALaVista();
    within(uno as HTMLElement)
      .getByRole("button", { name: "Cerrar aviso" })
      .focus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(avisosALaVista().map((a) => a.querySelector(".flotante__titulo")?.textContent)).toEqual(["Dos"]);
    expect(document.activeElement).toBe(within(dos as HTMLElement).getByRole("button", { name: "Cerrar aviso" }));
  });

  it("los de error no se van solos; los demás, al pasar su duración", () => {
    render(<Avisos />);
    act(() => {
      avisar({ titulo: "No pudimos guardar", tono: "error", duracion: 1000 });
      avisar({ titulo: "Guardado", tono: "exito" });
    });
    act(() => vi.advanceTimersByTime(DURACION_DE_AVISO - 1));
    expect(avisosALaVista()).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(avisosALaVista().map((a) => a.querySelector(".flotante__titulo")?.textContent)).toEqual([
      "Error: No pudimos guardar",
    ]);
    act(() => vi.advanceTimersByTime(DURACION_DE_AVISO * 10));
    expect(avisosALaVista()).toHaveLength(1);
  });

  it("con el puntero encima, el tiempo se detiene hasta que sale", () => {
    render(<Avisos />);
    act(() => {
      avisar({ titulo: "Guardado", duracion: 1000 });
    });
    const [aviso] = avisosALaVista();
    fireEvent.pointerEnter(aviso as HTMLElement);
    act(() => vi.advanceTimersByTime(5000));
    expect(avisosALaVista()).toHaveLength(1);
    fireEvent.pointerLeave(aviso as HTMLElement);
    act(() => vi.advanceTimersByTime(1000));
    expect(avisosALaVista()).toHaveLength(0);
  });
});
