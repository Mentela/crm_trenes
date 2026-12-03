// @vitest-environment jsdom
import { claimsDe, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { CODIGO_ROL_RESERVADO_NO_HABILITADO, ProveedorSesion, SIN_RESTRICCION, type UsuarioWeb } from "@crm/ui";
import { conectarSesion, crearClienteHttp } from "@crm/ui/sesion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RamalesDeLaRed } from "../logica/ramales.ts";
import { router } from "../rutas.tsx";
import { AlcanceConLaRed } from "../shell/ramales.tsx";
import { SelectorDeAlcance } from "../shell/SelectorDeAlcance.tsx";
import { AvisoDeRolNoHabilitado, TEXTO_DE_ROL_NO_HABILITADO } from "./AvisoDeRolNoHabilitado.tsx";
import { sesionDelCliente } from "./cliente.ts";
import { olvidarRolNoHabilitado } from "./rolNoHabilitado.ts";
import { alcanceDesdeToken, usuarioDesdeToken } from "./usuario.ts";

// T1-138: ante el 403 `rol-reservado-no-habilitado` (T1-109, contrato en plataforma/ui/SPEC.md) la shell muestra una
// sola alerta, la franja de asignación de roles. Las pantallas de apps/web (el estado del servidor del panorama y el
// selector de alcance) no suman su propio aviso de error para ese pedido; con los demás 403 lo siguen mostrando.
// Estándar de UI de delta4c-dev: un solo mensaje por problema.

function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.firma`;
}

/** La sesión de la web, con lo que usan el cliente HTTP, las guardas de ruta y la shell. */
function sesionDePrueba() {
  const acceso = token(claimsDe(USUARIOS_DE_EJEMPLO.concesionario));
  const usuario = usuarioDesdeToken(acceso);
  const alcance = alcanceDesdeToken(acceso);
  return {
    tokenDeAcceso: () => acceso,
    renovar: vi.fn(async () => true),
    vencer: vi.fn(async () => {}),
    usuario: () => usuario,
    alcancePermitido: () => alcance,
    tomarMotivo: () => undefined,
    suscribir: () => () => {},
  };
}

const ORIGEN = "https://crm.example/";

const RED: RamalesDeLaRed = {
  lineas: [{ codigo: "belgrano", nombre: "Belgrano", ramales: [{ id: "C3", nombre: "C3" }] }],
};

const problema = (codigo: string) =>
  new Response(JSON.stringify({ type: "about:blank", title: "Prohibido", status: 403, codigo }), {
    status: 403,
    headers: { "content-type": "application/problem+json" },
  });

/** Monta la web entera (rutas y shell) con la API respondiendo ese 403 a todo lo que se pida. */
async function montarConLaApiRespondiendo(codigo: string) {
  const pedidos: string[] = [];
  const traer = vi.fn(async (ruta: RequestInfo | URL) => {
    pedidos.push(new URL(String(ruta), location.href).pathname);
    return problema(codigo);
  });
  vi.stubGlobal("fetch", traer);
  const sesion = sesionDePrueba();
  conectarSesion(sesionDelCliente(sesion));
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Un router por test, con el árbol de rutas de la web, en memoria y ya en el panorama; la sesión entra al contexto
  // antes de resolver la ruta, porque la guarda `exigirSesion` la lee.
  const enrutador = createRouter({
    ...router.options,
    history: createMemoryHistory({ initialEntries: ["/"] }),
    context: { sesion: sesion as never },
  });
  await enrutador.load();
  render(
    <ProveedorSesion sesion={sesion as never}>
      <QueryClientProvider client={consultas}>
        <RouterProvider router={enrutador} context={{ sesion: sesion as never }} />
      </QueryClientProvider>
    </ProveedorSesion>,
  );
  await screen.findByRole("heading", { level: 1, name: "Panorama" });
  // Las dos consultas de apps/web en el panorama ya recibieron su respuesta.
  await waitFor(() => expect(pedidos).toEqual(expect.arrayContaining(["/api/salud", "/api/red/ramales"])));
  await waitFor(() => expect(consultas.isFetching()).toBe(0));
  return { sesion };
}

/** Abre el selector de alcance de la barra lateral, donde se ve lo que pasó con los ramales. */
async function abrirElSelector() {
  const [disparador] = screen.getAllByRole("button", { name: /^Alcance:/ });
  if (!disparador) throw new Error("No está el selector de alcance");
  await userEvent.click(disparador);
  await screen.findByRole("listbox", { name: "Líneas y ramales" });
}

// jsdom no implementa los métodos de <dialog> que la shell usa para el panel del teléfono y la hoja de atajos.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  olvidarRolNoHabilitado();
  localStorage.clear();
});

describe("una sola alerta ante el rol reservado no habilitado", () => {
  it("con el 403 rol-reservado-no-habilitado queda solo la franja de asignación de roles", async () => {
    const { sesion } = await montarConLaApiRespondiendo(CODIGO_ROL_RESERVADO_NO_HABILITADO);
    await abrirElSelector();

    const alertas = screen.getAllByRole("alert");
    expect(alertas).toHaveLength(1);
    const [franja] = alertas;
    expect(franja?.getAttribute("aria-label")).toBe("Asignación de roles");
    expect(franja?.textContent).toContain(TEXTO_DE_ROL_NO_HABILITADO);

    const pagina = document.body.textContent ?? "";
    expect(pagina).not.toContain("Tu sesión venció");
    expect(pagina).not.toContain("Tu rol no permite");
    expect(pagina).not.toContain("Sin conexión con el servidor");
    expect(pagina).not.toContain("No se pudieron cargar los ramales");
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(sesion.vencer).not.toHaveBeenCalled();
  });

  it("con otro 403 no hay franja de roles y cada pantalla sigue mostrando su aviso", async () => {
    await montarConLaApiRespondiendo("sin-permiso");
    await abrirElSelector();

    expect(screen.queryByRole("alert", { name: "Asignación de roles" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Sin conexión con el servidor");
    expect(
      screen.getByText("No se pudieron cargar los ramales. Tu rol no permite ver los ramales de la red."),
    ).toBeTruthy();
  });

  it("cuando corrigen la asignación, la franja se va y el selector vuelve a pedir los ramales", async () => {
    // Sin «Reintentar» en el selector (el 403 lo avisa la franja), los ramales se vuelven a pedir solos cuando el
    // token renovado trae otros roles y la franja deja de regir.
    const concesionario: UsuarioWeb = { id: "u-1", nombre: "Ana Pérez", empresa: "Otra", roles: ["concesionario"] };
    const oyentes = new Set<() => void>();
    const estado = { usuario: concesionario };
    const todo = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
    const sesion = {
      tokenDeAcceso: () => "token-1",
      renovar: vi.fn(async () => true),
      vencer: vi.fn(async () => {}),
      usuario: () => estado.usuario,
      alcancePermitido: () => todo,
      suscribir: (oyente: () => void) => {
        oyentes.add(oyente);
        return () => oyentes.delete(oyente);
      },
    };
    let asignacionCorregida = false;
    const pedidos: string[] = [];
    const traer = vi.fn(async (ruta: RequestInfo | URL) => {
      pedidos.push(String(ruta));
      if (!asignacionCorregida) return problema(CODIGO_ROL_RESERVADO_NO_HABILITADO);
      return new Response(JSON.stringify(RED), { status: 200 });
    });
    const cliente = crearClienteHttp({ ...sesionDelCliente(sesion), fetch: traer as typeof fetch, origen: ORIGEN });
    const consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ProveedorSesion sesion={sesion as never}>
        <QueryClientProvider client={consultas}>
          <AvisoDeRolNoHabilitado />
          <AlcanceConLaRed cliente={cliente}>
            <SelectorDeAlcance colapsada={false} />
          </AlcanceConLaRed>
        </QueryClientProvider>
      </ProveedorSesion>,
    );

    await screen.findByRole("alert", { name: "Asignación de roles" });
    await abrirElSelector();
    expect(screen.getByText("Los ramales se eligen cuando corrijan tu asignación de roles.")).toBeTruthy();
    expect(pedidos).toHaveLength(1);

    // Corrigen la empresa del usuario: el token renovado trae otros claims.
    asignacionCorregida = true;
    act(() => {
      estado.usuario = { ...concesionario, empresa: "Concesionaria" };
      for (const oyente of oyentes) oyente();
    });

    await waitFor(() => expect(pedidos).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(/corrijan tu asignación de roles/)).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByRole("option", { name: /Belgrano/ }));
    await abrirElSelector();
    expect(screen.getByRole("option", { name: /Ramal C3/ })).toBeTruthy();
  });
});
