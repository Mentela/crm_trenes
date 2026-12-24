// @vitest-environment jsdom
import type { Usuario } from "@crm/identidad";
import { claimsDe, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { type FuenteDeSesion, type Pedir, ProveedorSesion, textoDeMiga, useAlcance } from "@crm/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { RamalesDeLaRed } from "../logica/ramales.ts";
import { alcanceDesdeToken, usuarioDesdeToken } from "../sesion/usuario.ts";
import { AlcanceConLaRed } from "./ramales.tsx";
import { SelectorDeAlcance } from "./SelectorDeAlcance.tsx";

// El selector de alcance con los ramales de la red (T1-63, ADR 0014 opción A): la web pide GET /red/ramales y se los
// pasa a ProveedorAlcance; el selector lista los de la línea elegida, cruzados con lo que permite el token, y dice el
// motivo cuando no hay o falla. La API de prueba responde lo que diga cada test.

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const RED: RamalesDeLaRed = {
  lineas: [
    {
      codigo: "belgrano",
      nombre: "Belgrano",
      ramales: [
        { id: "C3", nombre: "C3" },
        { id: "F1", nombre: "F1" },
      ],
    },
    { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "U1", nombre: "U1" }] },
  ],
};

function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.firma`;
}

function fuente(usuario: Usuario): FuenteDeSesion {
  const acceso = token(claimsDe(usuario));
  const usuarioWeb = usuarioDesdeToken(acceso);
  const alcance = alcanceDesdeToken(acceso);
  return { usuario: () => usuarioWeb, alcancePermitido: () => alcance, suscribir: () => () => {} };
}

type Respuesta = { estado: number; cuerpo?: unknown } | "colgada";

/** Una API de prueba: responde en orden lo dado (la última se repite) y anota cada pedido. */
function api(...respuestas: Respuesta[]) {
  const pedidos: string[] = [];
  const pendientes: (() => void)[] = [];
  const cliente: Pedir = async (ruta) => {
    pedidos.push(ruta);
    const r = respuestas.length > 1 ? (respuestas.shift() as Respuesta) : (respuestas[0] as Respuesta);
    if (r === "colgada") await new Promise<void>((resolver) => pendientes.push(resolver));
    const { estado, cuerpo } = r === "colgada" ? { estado: 200, cuerpo: RED } : r;
    return new Response(JSON.stringify(cuerpo ?? {}), { status: estado });
  };
  const soltar = () => {
    for (const s of pendientes.splice(0)) s();
  };
  return { cliente, pedidos, soltar };
}

function Migas() {
  return <output aria-label="Migas">{textoDeMiga(useAlcance().actual)}</output>;
}

function montar(usuario: Usuario, cliente: Pedir) {
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={consultas}>
      <ProveedorSesion sesion={fuente(usuario)}>
        <AlcanceConLaRed cliente={cliente}>
          <SelectorDeAlcance colapsada={false} />
          <Migas />
        </AlcanceConLaRed>
      </ProveedorSesion>
    </QueryClientProvider>,
  );
}

const disparador = () => screen.getByRole("button", { name: /^Alcance:/ });
const buscador = () => screen.getByRole("combobox", { name: "Buscar línea o ramal" });
const textos = () =>
  within(screen.getByRole("listbox", { name: "Líneas y ramales" }))
    .getAllByRole("option")
    .map(
      (o) => `${o.querySelector(".opcion__texto")?.textContent} · ${o.querySelector(".opcion__detalle")?.textContent}`,
    );
const migas = () => screen.getByRole("status", { name: "Migas" });

async function elegir(texto: string) {
  await userEvent.click(disparador());
  await userEvent.click(screen.getByRole("option", { name: new RegExp(texto) }));
}

describe("selector de alcance con los ramales de la red", () => {
  it("REQ-PLA-006: lista los ramales de la línea elegida desde la API y el ramal elegido rige en las migas", async () => {
    const { cliente } = api({ estado: 200, cuerpo: RED });
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    // Con todas las líneas, solo las líneas: los ramales aparecen al elegir una.
    await screen.findByText("Elegí una línea para ver sus ramales, o buscá el ramal por su nombre.");
    expect(textos()).toEqual([
      "Todas las líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "San Martín · Todos los ramales",
      "Urquiza · Todos los ramales",
    ]);
    expect(buscador().getAttribute("aria-describedby")).toBeTruthy();
    await userEvent.click(screen.getByRole("option", { name: /^Belgrano\s*Todos los ramales/ }));
    expect(migas().textContent).toBe("Belgrano");

    await userEvent.click(disparador());
    expect(textos()).toEqual([
      "Todas las líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "Belgrano · Ramal C3",
      "Belgrano · Ramal F1",
      "San Martín · Todos los ramales",
      "Urquiza · Todos los ramales",
    ]);
    expect(screen.queryByText(/Elegí una línea/)).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: /Ramal F1/ }));
    expect(migas().textContent).toBe("Belgrano · Ramal F1");
    expect(disparador().textContent).toContain("Ramal F1");
  });

  it("buscando se encuentra un ramal de cualquier línea, y Enter lo elige", async () => {
    const { cliente } = api({ estado: 200, cuerpo: RED });
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    await screen.findByText(/Elegí una línea/);
    await userEvent.type(buscador(), "u1");
    expect(textos()).toEqual(["Urquiza · Ramal U1"]);
    await userEvent.keyboard("{Enter}");
    expect(migas().textContent).toBe("Urquiza · Ramal U1");
  });

  it("REQ-PLA-006: el subcontratista ve solo su ramal aunque el listado trajera otro de su línea", async () => {
    // La API ya filtra por el token; si igual llegara F1, el selector no lo ofrece: los permisos salen del token.
    const ramales = [
      { id: "c3", nombre: "c3" }, // el ramal del usuario de prueba, en minúscula como lo guarda la red
      { id: "F1", nombre: "F1" },
    ];
    const [, urquiza] = RED.lineas;
    const lineas = [{ codigo: "belgrano", nombre: "Belgrano", ramales }, ...(urquiza ? [urquiza] : [])];
    const cuerpo: RamalesDeLaRed = { lineas };
    const { cliente } = api({ estado: 200, cuerpo });
    montar(USUARIOS_DE_EJEMPLO.subcontratista, cliente);
    await userEvent.click(disparador());
    await waitFor(() => expect(screen.queryByText(/Cargando los ramales/)).toBeNull());
    expect(textos()).toEqual(["Belgrano · Ramal c3"]);
    expect(migas().textContent).toBe("Belgrano · Ramal c3");
  });

  it("REQ-PLA-006: el alcance elegido es solo un filtro de vista: el listado se pide sin línea ni ramal, una vez", async () => {
    const { cliente, pedidos } = api({ estado: 200, cuerpo: RED });
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    await screen.findByText(/Elegí una línea/);
    await userEvent.click(screen.getByRole("option", { name: /^Belgrano\s*Todos los ramales/ }));
    await elegir("Ramal C3");
    expect(migas().textContent).toBe("Belgrano · Ramal C3");
    expect(pedidos).toEqual(["/api/red/ramales"]);
  });

  it("mientras carga lo dice, y lo elegido antes rige cuando llega el listado", async () => {
    localStorage.setItem(
      `crm.alcance.${USUARIOS_DE_EJEMPLO.concesionario.id}`,
      JSON.stringify({ linea: "belgrano", ramal: "C3" }),
    );
    const { cliente, soltar } = api("colgada");
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    expect(screen.getByText("Cargando los ramales de la red…")).toBeTruthy();
    soltar();
    await waitFor(() => expect(migas().textContent).toBe("Belgrano · Ramal C3"));
    expect(screen.queryByText(/Cargando los ramales/)).toBeNull();
  });

  it("con error dice el motivo, y «Reintentar» vuelve a pedir el listado", async () => {
    const { cliente, pedidos } = api({ estado: 503 }, { estado: 200, cuerpo: RED });
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    const motivo = await screen.findByText(
      "No se pudieron cargar los ramales. El servidor no respondió. Probá de nuevo en un momento.",
    );
    expect(buscador().getAttribute("aria-describedby")).toBe(motivo.id);
    // Las líneas se siguen pudiendo elegir.
    expect(textos()).toHaveLength(4);
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await screen.findByText(/Elegí una línea/);
    expect(pedidos).toHaveLength(2);
    // El listado sigue abierto: reintentar no lo cierra.
    expect(screen.getByRole("listbox", { name: "Líneas y ramales" })).toBeTruthy();
  });

  it("con el teclado: Tab llega a «Reintentar», que no cierra el selector, y Esc ahí cierra y devuelve el foco", async () => {
    const { cliente } = api({ estado: 503 });
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    await screen.findByRole("button", { name: "Reintentar" });
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reintentar" }));
    expect(screen.getByRole("listbox", { name: "Líneas y ramales" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(disparador());
  });

  it("con el rol sin permiso para la red, el motivo lo dice", async () => {
    const { cliente } = api({ estado: 403 });
    montar(USUARIOS_DE_EJEMPLO.concesionario, cliente);
    await userEvent.click(disparador());
    expect(
      await screen.findByText("No se pudieron cargar los ramales. Tu rol no permite ver los ramales de la red."),
    ).toBeTruthy();
  });

  it("sin ramales en la red, lo dice sin inventar ninguno", async () => {
    const { cliente } = api({ estado: 200, cuerpo: { lineas: [] } });
    montar(USUARIOS_DE_EJEMPLO.cnrt, cliente);
    await userEvent.click(disparador());
    expect(await screen.findByText("Todavía no hay ramales cargados en la red de tus líneas.")).toBeTruthy();
    expect(textos().some((t) => t.includes("Ramal "))).toBe(false);
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});
