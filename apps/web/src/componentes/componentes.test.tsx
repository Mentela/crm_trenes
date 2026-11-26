// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Boton } from "./Boton.tsx";
import { Campo } from "./Campo.tsx";
import { Cargando } from "./Cargando.tsx";
import { Esqueleto } from "./Esqueleto.tsx";
import { EstadoError } from "./EstadoError.tsx";
import { EstadoVacio } from "./EstadoVacio.tsx";
import { Insignia } from "./Insignia.tsx";
import { RelojDePlazo } from "./RelojDePlazo.tsx";
import { type Columna, Tabla } from "./Tabla.tsx";

afterEach(cleanup);

describe("Boton", () => {
  it("es un button de verdad, de tipo button por defecto, con su variante", () => {
    render(<Boton variante="primario">Guardar</Boton>);
    const boton = screen.getByRole("button", { name: "Guardar" });
    expect(boton.getAttribute("type")).toBe("button");
    expect(boton.className).toContain("boton--primario");
  });

  it("cargando: queda deshabilitado, avisa aria-busy y conserva el texto", async () => {
    const alHacerClic = vi.fn();
    render(
      <Boton cargando onClick={alHacerClic}>
        Enviar
      </Boton>,
    );
    const boton = screen.getByRole("button", { name: "Enviar" });
    expect(boton.getAttribute("aria-busy")).toBe("true");
    expect((boton as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(boton);
    expect(alHacerClic).not.toHaveBeenCalled();
  });

  it("deshabilitado no dispara la acción", async () => {
    const alHacerClic = vi.fn();
    render(
      <Boton disabled onClick={alHacerClic}>
        Borrar
      </Boton>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Borrar" }));
    expect(alHacerClic).not.toHaveBeenCalled();
  });
});

describe("Campo", () => {
  it("asocia la etiqueta y la ayuda al input", () => {
    render(<Campo etiqueta="Kilómetro" ayuda="Con coma decimal: 12,350" km />);
    const input = screen.getByLabelText("Kilómetro");
    expect(input.className).toContain("campo__control--km");
    const ayuda = document.getElementById(input.getAttribute("aria-describedby") ?? "");
    expect(ayuda?.textContent).toBe("Con coma decimal: 12,350");
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("error: marca aria-invalid y liga el mensaje con aria-describedby", () => {
    render(<Campo etiqueta="Ramal" ayuda="Por ejemplo, F1" error="Elegí un ramal de la línea" />);
    const input = screen.getByLabelText("Ramal");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    const textos = ids.map((id) => document.getElementById(id)?.textContent);
    expect(textos).toEqual(["Por ejemplo, F1", "Elegí un ramal de la línea"]);
  });

  it("deshabilitado no se puede editar", async () => {
    render(<Campo etiqueta="Línea" defaultValue="Belgrano" disabled />);
    const input = screen.getByLabelText("Línea") as HTMLInputElement;
    await userEvent.type(input, "x");
    expect(input.value).toBe("Belgrano");
  });
});

describe("estados: cargando, vacío y error", () => {
  it("Cargando anuncia qué está cargando y esconde el esqueleto a los lectores", () => {
    render(<Cargando etiqueta="Cargando etapas…" />);
    const estado = screen.getByRole("status");
    expect(estado.textContent).toBe("Cargando etapas…");
    expect(document.querySelector(".cargando__esqueleto")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("Esqueleto es la pieza base de la carga: toma la forma de lo que llega y queda oculto a los lectores", () => {
    const { container } = render(
      <>
        <Esqueleto />
        <Esqueleto forma="insignia" ancho="corto" />
      </>,
    );
    const piezas = [...container.querySelectorAll(".esqueleto")];
    expect(piezas.map((p) => p.className)).toEqual([
      "esqueleto esqueleto--linea esqueleto--completo",
      "esqueleto esqueleto--insignia esqueleto--corto",
    ]);
    expect(piezas.every((p) => p.getAttribute("aria-hidden") === "true")).toBe(true);
    // Cargando arma sus renglones con la misma pieza.
    render(<Cargando etiqueta="Cargando boletines…" lineas={2} />);
    expect(document.querySelectorAll(".cargando__esqueleto .esqueleto")).toHaveLength(2);
  });

  it("EstadoVacio muestra el título, el texto y la acción sugerida", () => {
    render(
      <EstadoVacio titulo="Todavía no hay sucesos" accion={<Boton>Registrar un aviso</Boton>}>
        Los avisos que cargue el centro de control aparecen acá.
      </EstadoVacio>,
    );
    expect(screen.getByRole("heading", { name: "Todavía no hay sucesos" })).toBeTruthy();
    expect(screen.getByText("Los avisos que cargue el centro de control aparecen acá.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Registrar un aviso" })).toBeTruthy();
  });

  it("EstadoError es una alerta con el problema y un reintento que funciona", async () => {
    const reintentar = vi.fn();
    render(
      <EstadoError titulo="No pudimos cargar las etapas" alReintentar={reintentar}>
        El servidor no respondió.
      </EstadoError>,
    );
    const alerta = screen.getByRole("alert");
    expect(within(alerta).getByText("No pudimos cargar las etapas")).toBeTruthy();
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(reintentar).toHaveBeenCalledOnce();
  });
});

type Fila = { id: string; nombre: string; km: string };
const columnas: Columna<Fila>[] = [
  { clave: "nombre", titulo: "Paso a nivel", celda: (f) => f.nombre },
  { clave: "km", titulo: "Km", celda: (f) => f.km, numerica: true },
];

describe("Tabla", () => {
  it("con filas: encabezados de columna, caption y celdas numéricas alineadas", () => {
    render(
      <Tabla
        titulo="Pasos a nivel"
        columnas={columnas}
        claveDeFila={(f) => f.id}
        estado={{ tipo: "listo", filas: [{ id: "1", nombre: "Calle Mitre", km: "12,350" }] }}
        vacio={{ titulo: "Sin pasos a nivel" }}
      />,
    );
    const tabla = screen.getByRole("table", { name: "Pasos a nivel" });
    expect(
      within(tabla)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["Paso a nivel", "Km"]);
    expect(within(tabla).getByRole("cell", { name: "12,350" }).className).toContain("tabla__celda--numerica");
  });

  it("cargando: tabla ocupada con un estado anunciado", () => {
    render(
      <Tabla
        titulo="Pasos a nivel"
        columnas={columnas}
        claveDeFila={(f) => f.id}
        estado={{ tipo: "cargando" }}
        vacio={{ titulo: "Sin pasos a nivel" }}
      />,
    );
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Cargando pasos a nivel…");
  });

  it("vacía: estado vacío con su acción en lugar de filas", () => {
    render(
      <Tabla
        titulo="Pasos a nivel"
        columnas={columnas}
        claveDeFila={(f) => f.id}
        estado={{ tipo: "listo", filas: [] }}
        vacio={{ titulo: "Sin pasos a nivel", texto: "Cargá el primero.", accion: <Boton>Nuevo paso</Boton> }}
      />,
    );
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("heading", { name: "Sin pasos a nivel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nuevo paso" })).toBeTruthy();
  });

  it("error: alerta con reintento en lugar de filas", async () => {
    const reintentar = vi.fn();
    render(
      <Tabla
        titulo="Pasos a nivel"
        columnas={columnas}
        claveDeFila={(f) => f.id}
        estado={{ tipo: "error", mensaje: "El servidor no respondió.", reintentar }}
        vacio={{ titulo: "Sin pasos a nivel" }}
      />,
    );
    expect(screen.queryByRole("table")).toBeNull();
    const alerta = screen.getByRole("alert");
    expect(alerta.textContent).toContain("No pudimos cargar pasos a nivel");
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(reintentar).toHaveBeenCalledOnce();
  });
});

describe("Tabla: textos derivados del título", () => {
  it("solo baja la inicial: los códigos y siglas del título se conservan", () => {
    render(
      <Tabla
        titulo="Pasos a nivel del ramal F1"
        columnas={columnas}
        claveDeFila={(f) => f.id}
        estado={{ tipo: "error", mensaje: "Sin respuesta.", reintentar: () => undefined }}
        vacio={{ titulo: "Sin pasos a nivel" }}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("No pudimos cargar pasos a nivel del ramal F1");
  });

  it("no toca una sigla al principio", () => {
    render(
      <Tabla
        titulo="STC: posiciones"
        columnas={columnas}
        claveDeFila={(f) => f.id}
        estado={{ tipo: "cargando" }}
        vacio={{ titulo: "Sin posiciones" }}
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Cargando STC: posiciones…");
  });
});

describe("RelojDePlazo", () => {
  const inicio = new Date("2026-12-14T12:00:00Z");
  const vence = new Date("2026-12-15T12:00:00Z");

  it("muestra la norma junto a la cifra y el estado en texto, no solo en color", () => {
    render(
      <RelojDePlazo
        nombre="Hecho relevante a la CNRT"
        norma="Contrato 24.3.1"
        inicio={inicio}
        vence={vence}
        ahora={new Date("2026-12-15T09:00:00Z")}
      />,
    );
    const reloj = screen.getByRole("group", { name: "Hecho relevante a la CNRT" });
    expect(reloj.className).toContain("reloj--por-vencer");
    expect(within(reloj).getByText("Contrato 24.3.1")).toBeTruthy();
    expect(within(reloj).getByText("3 h").tagName).toBe("TIME");
    expect(within(reloj).getByText("restan")).toBeTruthy();
    expect(reloj.style.getPropertyValue("--avance")).toBe("0.875");
  });

  it("vencido dice cuánto hace", () => {
    render(
      <RelojDePlazo
        nombre="Informe"
        norma="Contrato 24"
        inicio={inicio}
        vence={vence}
        ahora={new Date("2026-12-15T13:30:00Z")}
      />,
    );
    const reloj = screen.getByRole("group", { name: "Informe" });
    expect(reloj.className).toContain("reloj--vencido");
    expect(within(reloj).getByText("vencido hace")).toBeTruthy();
    expect(within(reloj).getByText("1 h 30 min")).toBeTruthy();
  });
});

describe("Insignia", () => {
  it("lleva el tono como clase y el texto como contenido", () => {
    render(<Insignia tono="exito">En línea</Insignia>);
    expect(screen.getByText("En línea").closest(".insignia")?.className).toContain("insignia--exito");
  });
});
