// @vitest-environment jsdom
// Lo que apps/web no probaba de estos componentes y que la cobertura por archivo de la plataforma pide (ADR 0006).
import { act, cleanup, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Panel } from "./Panel.tsx";
import { RelojDePlazo } from "./RelojDePlazo.tsx";
import { useAhora } from "./useAhora.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Panel", () => {
  it("es una sección nombrada por su título, con detalle y acción en la cabecera", () => {
    render(
      <Panel titulo="Plazos abiertos" detalle="3 de 12" accion={<button type="button">Ver todos</button>}>
        <p>Contenido</p>
      </Panel>,
    );
    const panel = screen.getByRole("region", { name: "Plazos abiertos" });
    expect(within(panel).getByRole("heading", { level: 2, name: "Plazos abiertos" })).toBeTruthy();
    expect(within(panel).getByText("3 de 12").className).toBe("panel__detalle");
    expect(within(panel).getByRole("button", { name: "Ver todos" })).toBeTruthy();
    expect(within(panel).getByText("Contenido").parentElement?.className).toBe("panel__cuerpo");
  });

  it("sin detalle ni acción solo muestra el título; al ras, el cuerpo no tiene relleno", () => {
    const { container } = render(
      <Panel titulo="Sucesos" alRas>
        <table />
      </Panel>,
    );
    expect(container.querySelector(".panel__detalle")).toBeNull();
    expect(container.querySelector(".panel__accion")).toBeNull();
    expect(container.querySelector(".panel__cuerpo")?.className).toContain("panel__cuerpo--al-ras");
  });
});

describe("RelojDePlazo: cumplido, pie y versión compacta", () => {
  const inicio = new Date("2026-12-14T12:00:00Z");
  const vence = new Date("2026-12-15T12:00:00Z");

  it("cumplido a tiempo marca el instante en que se cumplió y muestra el pie", () => {
    const cumplido = new Date("2026-12-15T06:00:00Z");
    render(
      <RelojDePlazo
        nombre="Hecho relevante a la CNRT"
        norma="Contrato 24.3.1"
        inicio={inicio}
        vence={vence}
        cumplido={cumplido}
        pie="Nota CNRT 123/2026"
      />,
    );
    const reloj = screen.getByRole("group", { name: "Hecho relevante a la CNRT" });
    expect(reloj.className).toContain("reloj--cumplido");
    expect(reloj.querySelector("time")?.getAttribute("datetime")).toBe(cumplido.toISOString());
    expect(within(reloj).getByText("Nota CNRT 123/2026")).toBeTruthy();
  });

  it("compacto no muestra el pie", () => {
    render(
      <RelojDePlazo
        nombre="Informe"
        norma="Contrato 24"
        inicio={inicio}
        vence={vence}
        ahora={new Date("2026-12-14T13:00:00Z")}
        pie="No se ve"
        compacto
      />,
    );
    const reloj = screen.getByRole("group", { name: "Informe" });
    expect(reloj.className).toContain("reloj--compacto");
    expect(within(reloj).queryByText("No se ve")).toBeNull();
  });

  it("sin hora fija corre solo con el reloj del sistema", () => {
    vi.useFakeTimers({ now: new Date("2026-12-14T13:00:00Z") });
    render(<RelojDePlazo nombre="Informe" norma="Contrato 24" inicio={inicio} vence={vence} />);
    expect(screen.getByRole("group", { name: "Informe" }).className).toContain("reloj--corriendo");
  });
});

describe("RelojDePlazo con avisoDesde", () => {
  const inicio = new Date("2026-12-14T12:00:00Z");
  const vence = new Date("2026-12-15T12:00:00Z");
  const avisoDesde = new Date("2026-12-15T04:00:00Z"); // 8 h antes de vencer: antes del último cuarto (6 h)

  const reloj = (ahora: Date, aviso?: Date) => {
    render(
      <RelojDePlazo
        nombre="Hecho relevante a la CNRT"
        norma="Contrato 24.3.1"
        inicio={inicio}
        vence={vence}
        ahora={ahora}
        {...(aviso ? { avisoDesde: aviso } : {})}
      />,
    );
    return screen.getByRole("group", { name: "Hecho relevante a la CNRT" });
  };

  it("cambia cinta, cifra y leyenda juntas en el instante del aviso y no antes", () => {
    const antes = reloj(new Date(avisoDesde.getTime() - 1), avisoDesde);
    expect(antes.className).toContain("reloj--corriendo");
    expect(antes.className).not.toContain("reloj--por-vencer");
    expect(within(antes).getByText("8 h")).toBeTruthy();
    expect(within(antes).getByText("restan")).toBeTruthy();
    cleanup();

    const enElAviso = reloj(avisoDesde, avisoDesde);
    expect(enElAviso.className).toContain("reloj--por-vencer");
    expect(enElAviso.className).not.toContain("reloj--corriendo");
    expect(within(enElAviso).getByText("8 h")).toBeTruthy();
    expect(within(enElAviso).getByText("restan")).toBeTruthy();
    expect(enElAviso.style.getPropertyValue("--avance")).toBe(String(16 / 24));
  });

  it("sin avisoDesde usa la fracción fija del plazo, como antes", () => {
    expect(reloj(avisoDesde).className).toContain("reloj--corriendo");
    cleanup();
    expect(reloj(new Date("2026-12-15T06:00:00Z")).className).toContain("reloj--por-vencer");
  });

  it("un avisoDesde fuera del plazo se acota y no rompe el componente", () => {
    const anterior = reloj(inicio, new Date("2026-12-10T00:00:00Z"));
    expect(anterior.className).toContain("reloj--por-vencer");
    expect(within(anterior).getByText("1 d")).toBeTruthy();
    cleanup();

    const posterior = reloj(new Date("2026-12-15T11:59:00Z"), new Date("2026-12-20T00:00:00Z"));
    expect(posterior.className).toContain("reloj--corriendo");
    expect(within(posterior).getByText("1 min")).toBeTruthy();
    cleanup();

    const vencido = reloj(vence, new Date("2026-12-20T00:00:00Z"));
    expect(vencido.className).toContain("reloj--vencido");
    expect(within(vencido).getByText("vencido hace")).toBeTruthy();
  });
});

describe("useAhora", () => {
  it("renueva la hora cada intervalo y deja de hacerlo al desmontar", () => {
    vi.useFakeTimers({ now: new Date("2026-12-14T12:00:00Z") });
    const limpiar = vi.spyOn(window, "clearInterval");
    const { result, unmount } = renderHook(() => useAhora(30_000));
    expect(result.current.toISOString()).toBe("2026-12-14T12:00:00.000Z");
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current.toISOString()).toBe("2026-12-14T12:00:30.000Z");
    unmount();
    expect(limpiar).toHaveBeenCalled();
  });

  it("inactivo no programa ningún temporizador", () => {
    vi.useFakeTimers({ now: new Date("2026-12-14T12:00:00Z") });
    const { result } = renderHook(() => useAhora(30_000, false));
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current.toISOString()).toBe("2026-12-14T12:00:00.000Z");
  });
});
