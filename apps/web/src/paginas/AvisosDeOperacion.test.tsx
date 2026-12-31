// @vitest-environment jsdom
import {
  CODIGO_ROL_RESERVADO_NO_HABILITADO,
  limpiarAvisos,
  ProveedorSesion,
  type RolWeb,
  type UsuarioWeb,
} from "@crm/ui";
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvisoDeOperacion } from "../logica/avisosDeOperacion.ts";
import { AvisosDeOperacion } from "./AvisosDeOperacion.tsx";

// T1-572 (ADR 0024, punto 7 y enmienda 3; Ley 25.326, art. 9): los avisos de operación en Panorama.

const CONSULTADO = "2026-12-30T15:00:00.000Z";
const MAQUINA = "worker-norte-7";
const RUTA = "/datos/exportaciones/crm-exportacion-a1b2";

const aviso = (cambios: Partial<AvisoDeOperacion> = {}): AvisoDeOperacion => ({
  id: "avi_0001",
  tipo: "resto-de-exportacion-sin-borrar",
  maquina: MAQUINA,
  disco: "disco-aaaa-1111",
  ruta: RUTA,
  codigo: "EACCES",
  desde: "2026-12-29T02:30:00.000Z",
  ultimaRevision: "2026-12-30T14:40:00.000Z",
  resueltoEn: null,
  resolucion: null,
  cerradoPor: null,
  ...cambios,
});
const resuelto = (cambios: Partial<AvisoDeOperacion> = {}) =>
  aviso({
    id: "avi_0002",
    maquina: "worker-sur-2",
    resueltoEn: "2026-12-30T13:00:00.000Z",
    resolucion: "ya-no-esta",
    cerradoPor: "sistema:operacion",
    ...cambios,
  });

const pagina =
  (avisos: AvisoDeOperacion[], siguiente: string | null = null, consultadoEn = CONSULTADO) =>
  () =>
    Response.json({ avisos, siguiente, consultadoEn });
const problema = (status: number, codigo: string, detail?: string) => () =>
  new Response(JSON.stringify({ type: "about:blank", title: "x", status, codigo, detail }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

type Respuesta = () => Response | Promise<Response>;

/** Monta el panel con la API contestando en orden (la última se repite) y anota cada pedido. */
function montar(respuestas: Respuesta[], roles: RolWeb[] = ["concesionario", "administracion"]) {
  const pedidos: { metodo: string; ruta: string; cuerpo: unknown }[] = [];
  const cliente = vi.fn(async (ruta: string, init?: RequestInit) => {
    const respuesta = respuestas[Math.min(pedidos.length, respuestas.length - 1)];
    pedidos.push({ metodo: init?.method ?? "GET", ruta, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (!respuesta) throw new Error("La pantalla pidió algo que el test no esperaba");
    return respuesta();
  });
  const usuario: UsuarioWeb = { id: "u-1", nombre: "Ana Pérez", empresa: "Concesionaria", roles };
  const sesion = { usuario: () => usuario, suscribir: () => () => {} };
  // Los valores por omisión de la web (main.tsx) para el reintento; la vigencia en cero, el caso más exigente.
  const consultas = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1, staleTime: 0 } } });
  const arbol = (visible: boolean) => (
    <StrictMode>
      <ProveedorSesion sesion={sesion}>
        <QueryClientProvider client={consultas}>
          {visible && <AvisosDeOperacion cliente={cliente} />}
        </QueryClientProvider>
      </ProveedorSesion>
    </StrictMode>
  );
  const vista = render(arbol(true));
  return { pedidos, consultas, mostrar: (visible: boolean) => vista.rerender(arbol(visible)) };
}

const pedirDeNuevo = () => screen.getByRole("button", { name: "Volver a pedir" });
const unRato = () => act(() => new Promise((listo) => setTimeout(listo, 50)));

beforeAll(() => {
  // jsdom no implementa los métodos de <dialog>.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

const consola = ["log", "info", "warn", "error", "debug"] as const;
beforeEach(() => {
  for (const nivel of consola) vi.spyOn(console, nivel);
});
afterEach(() => {
  // Ley 25.326, art. 9 (ADR 0024, punto 8): en ningún test la máquina o la carpeta salen de la página.
  const afuera = JSON.stringify([
    consola.flatMap((nivel) => vi.mocked(console[nivel]).mock.calls.map((c) => c.map(String))),
    { ...localStorage },
    { ...sessionStorage },
    location.href,
  ]);
  cleanup();
  limpiarAvisos();
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  expect(afuera).not.toContain(MAQUINA);
  expect(afuera).not.toContain(RUTA);
});

describe("quién los ve", () => {
  it.each<[string, RolWeb[]]>([
    ["el concesionario sin el rol administracion", ["concesionario"]],
    ["el subcontratista", ["subcontratista"]],
    ["el operador", ["operador"]],
    ["la CNRT", ["cnrt"]],
    ["quien ve los datos reservados", ["concesionario", "datos_reservados"]],
    ["quien no tiene ningún rol", []],
  ])("%s no ve el panel, y la pantalla no lo pide", async (_, roles) => {
    const { pedidos } = montar([pagina([aviso()])], roles);
    await unRato();
    expect(screen.queryByRole("region", { name: "Avisos de operación" })).toBeNull();
    expect(pedidos).toEqual([]);
  });

  it("con el rol y el alcance limitado (404) lo explica sin mostrarlo como un error", async () => {
    const { pedidos } = montar([problema(404, "no-encontrado")]);
    expect(await screen.findByText("Los avisos de operación son de toda la concesión")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(pedidos).toHaveLength(1);
  });

  it("ante el 403 de rol reservado no habilitado no suma otra alerta a la de la franja (T1-138)", async () => {
    montar([problema(403, CODIGO_ROL_RESERVADO_NO_HABILITADO)]);
    expect(await screen.findByText("Se ven cuando corrijan tu asignación de roles.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si al volver a pedirlos ya no los puede ver, saca los que estaban a la vista", async () => {
    montar([pagina([aviso()]), problema(404, "no-encontrado")]);
    await screen.findByText(MAQUINA);
    await userEvent.click(pedirDeNuevo());
    await screen.findByText("Los avisos de operación son de toda la concesión");
    expect(screen.queryByText(MAQUINA)).toBeNull();
  });
});

// Ley 25.326, art. 9: sin permiso para verlos, los avisos no se ocultan: se borran, también de la caché de TanStack Query.
const nadaEnMemoria = ({ consultas }: { consultas: QueryClient }) =>
  waitFor(() => expect(consultas.getQueryCache().getAll()).toEqual([]));

describe("cuando la API deja de permitir verlos", () => {
  it.each([
    [404, "no-encontrado", "Los avisos de operación son de toda la concesión"],
    [403, "prohibido", "Tu rol no permite ver los avisos de operación."],
    [403, CODIGO_ROL_RESERVADO_NO_HABILITADO, "Se ven cuando corrijan tu asignación de roles."],
    [401, "sin-token", "Tu sesión venció: ingresá de nuevo."],
  ])(
    "un %s (%s) borra los leídos: si el pedido siguiente falla por otra causa (500), no vuelven",
    async (estado, codigo, texto) => {
      const vista = montar([pagina([aviso()]), problema(estado, codigo), problema(500, "error-interno")]);
      await screen.findByText(MAQUINA);
      await userEvent.click(pedirDeNuevo());
      await screen.findByText(texto);
      await nadaEnMemoria(vista);
      expect(screen.queryByText(MAQUINA)).toBeNull();
      expect(document.activeElement).toBe(pedirDeNuevo());
      await unRato();
      expect(vista.pedidos).toHaveLength(2);

      await userEvent.click(pedirDeNuevo());
      expect((await screen.findByRole("alert")).textContent).toContain("No pudimos traer los avisos de operación");
      expect(screen.queryByText(MAQUINA)).toBeNull();
      expect(screen.queryByRole("article")).toBeNull();
      expect(document.activeElement).toBe(pedirDeNuevo());
      expect(vista.pedidos).toHaveLength(3);
    },
  );

  it("también si el 403 llega al pedir la página siguiente", async () => {
    const cursor = "abierto.1735500000000.avi_0001";
    const vista = montar([pagina([aviso()], cursor), problema(403, "prohibido")]);
    await userEvent.click(await screen.findByRole("button", { name: "Ver más avisos" }));
    await screen.findByText("Tu rol no permite ver los avisos de operación.");
    await nadaEnMemoria(vista);
    expect(screen.queryByText(MAQUINA)).toBeNull();
    expect(vista.pedidos).toHaveLength(2);
  });

  it("si al volver a pedirlos ya los puede ver, los muestra y avisa que se actualizaron", async () => {
    const { pedidos } = montar([pagina([aviso()]), problema(403, "prohibido"), pagina([resuelto()])]);
    await screen.findByText(MAQUINA);
    await userEvent.click(pedirDeNuevo());
    await screen.findByText("Tu rol no permite ver los avisos de operación.");
    await userEvent.click(pedirDeNuevo());
    await screen.findByText("worker-sur-2");
    expect(screen.getByTestId("anuncio-de-avisos").textContent).toBe("Avisos actualizados.");
    expect(pedidos).toHaveLength(3);
  });

  it("un 403 al entrar no le saca el foco a quien está en otro lado", async () => {
    montar([problema(403, "prohibido")]);
    await screen.findByText("Tu rol no permite ver los avisos de operación.");
    expect(document.activeElement).toBe(document.body);
  });
});

describe("cuándo los pide (ADR 0024, enmienda 3)", () => {
  it("una sola vez al entrar: ni al volver a la ventana, ni al volver la red, ni sola", async () => {
    const { pedidos } = montar([pagina([aviso()])]);
    await screen.findByText(MAQUINA);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    await unRato();
    expect(pedidos).toEqual([{ metodo: "GET", ruta: "/api/operacion/avisos", cuerpo: null }]);
  });

  it("si falla no reintenta sola, tampoco al volver a la ventana o a la red", async () => {
    const { pedidos } = montar([problema(500, "error-interno")]);
    await screen.findByText("No pudimos traer los avisos de operación");
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    await unRato();
    expect(pedidos).toHaveLength(1);
  });

  it("sin red no queda esperando para pedirlos cuando vuelva: falla en el momento", async () => {
    onlineManager.setOnline(false);
    const { pedidos } = montar([() => Promise.reject(new TypeError("Failed to fetch"))]);
    expect((await screen.findByRole("alert")).textContent).toContain("El servidor no respondió.");
    expect(pedidos).toHaveLength(1);
  });

  it("«Volver a pedir» los pide una vez más, conserva el foco y avisa que se actualizaron", async () => {
    const { pedidos } = montar([pagina([aviso()]), pagina([resuelto()], null, "2026-12-30T16:05:00.000Z")]);
    expect(await screen.findByText("30/12/2026 12:00", { selector: ".panel__detalle time" })).toBeTruthy();
    await userEvent.click(pedirDeNuevo());
    expect(await screen.findByText("30/12/2026 13:05", { selector: ".panel__detalle time" })).toBeTruthy();
    expect(pedidos).toHaveLength(2);
    expect(document.activeElement).toBe(pedirDeNuevo());
    expect(screen.getByTestId("anuncio-de-avisos").textContent).toBe("Avisos actualizados.");
  });

  it("al salir de Panorama no queda nada en memoria, y al volver a entrar se piden otra vez", async () => {
    const { pedidos, consultas, mostrar } = montar([pagina([aviso()])]);
    await screen.findByText(MAQUINA);
    mostrar(false);
    await waitFor(() => expect(consultas.getQueryCache().getAll()).toEqual([]));
    mostrar(true);
    await screen.findByText(MAQUINA);
    expect(pedidos).toHaveLength(2);
  });
});

describe("qué se ve", () => {
  it("mientras carga lo dice y no muestra ningún estado", async () => {
    let contestar: (r: Response) => void = () => {};
    montar([() => new Promise<Response>((r) => (contestar = r))]);
    expect(screen.getByText("Cargando los avisos de operación…")).toBeTruthy();
    expect(screen.queryByText("No hay avisos abiertos")).toBeNull();
    contestar(pagina([])());
    expect(await screen.findByText("No hay avisos abiertos")).toBeTruthy();
    expect(screen.queryByText("Cargando los avisos de operación…")).toBeNull();
  });

  it("de uno abierto: qué pasó, dónde, por qué, desde cuándo y cuándo se revisó, en hora de Argentina", async () => {
    montar([pagina([aviso()])]);
    const tarjeta = await screen.findByRole("article", { name: "Quedó una carpeta de exportación sin borrar" });
    const datos = [...tarjeta.querySelectorAll(".ficha__fila")].map((f) => [
      f.querySelector("dt")?.textContent,
      f.querySelector("dd")?.textContent,
    ]);
    expect(datos).toEqual([
      ["Máquina", MAQUINA],
      ["Carpeta", RUTA],
      ["Id del disco", "disco-aaaa-1111"],
      ["Causa", "El sistema no tiene permiso sobre la carpeta (EACCES)"],
      ["Desde", "28/12/2026 23:30"],
      ["Última revisión", "30/12/2026 11:40"],
    ]);
    expect(within(tarjeta).getByText("Abierto")).toBeTruthy();
    expect(within(tarjeta).queryByText("Sin revisar")).toBeNull();
  });

  it("de uno resuelto: cuándo, cómo y quién lo cerró, sin el botón de cerrar", async () => {
    const aMano = { id: "avi_0003", resolucion: "volumen-destruido", cerradoPor: "usuario:u-2" };
    montar([pagina([resuelto(), resuelto(aMano)])]);
    const [solo, porOtra] = await screen.findAllByRole("article");
    expect(solo?.textContent).toContain("Resuelto30/12/2026 10:00");
    expect(solo?.textContent).toContain("CómoEl sistema volvió a revisar y el problema ya no está");
    expect(solo?.textContent).toContain("Quién lo cerróEl sistema, solo");
    expect(porOtra?.textContent).toContain("CómoSe destruyó el disco");
    expect(porOtra?.textContent).toContain("Quién lo cerróOtra persona, con el usuario u-2");
    expect(screen.queryByRole("button", { name: /Cerrar a mano/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Resueltos en los últimos 30 días (2)" })).toBeTruthy();
    expect(screen.getByText("No hay avisos abiertos")).toBeTruthy();
  });

  it("la hora sin revisar se cuenta con la de la API, aunque el reloj del navegador esté mal", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2031-01-01T00:00:00Z"));
    const vieja = aviso({ id: "avi_0009", maquina: "worker-viejo", ultimaRevision: "2026-12-30T13:59:00.000Z" });
    montar([pagina([aviso(), vieja])]);
    const [alDia, apagado] = await screen.findAllByRole("article");
    expect(alDia && within(alDia).queryByText("Sin revisar")).toBeNull();
    expect(apagado && within(apagado).getByText("Sin revisar")).toBeTruthy();
    expect(apagado?.textContent).toContain("La última revisión fue hace más de una hora");
    // T1-427: esos avisos quedan con el nombre, la carpeta o el id de antes, y nadie los revisa aunque el worker ande.
    expect(apagado?.textContent).toContain(
      "También pasa si la máquina cambió de nombre o de carpeta temporal, o si perdió el id de su disco",
    );
  });

  it("con un error al entrar lo dice y deja reintentar, sin perder el foco", async () => {
    const { pedidos } = montar([problema(503, "auditoria-ocupada"), pagina([aviso()])]);
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer los avisos de operación");
    expect(alerta.textContent).toContain("auditoría, que ahora está ocupada");
    await userEvent.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    await screen.findByText(MAQUINA);
    expect(document.activeElement).toBe(pedirDeNuevo());
    expect(pedidos).toHaveLength(2);
  });

  it("si falla al volver a pedirlos, deja los que estaban y dice que son los de antes", async () => {
    montar([pagina([aviso()]), problema(500, "error-interno")]);
    await screen.findByText(MAQUINA);
    await userEvent.click(pedirDeNuevo());
    expect((await screen.findByRole("alert")).textContent).toContain("se ve lo último que se leyó");
    expect(screen.getByText(MAQUINA)).toBeTruthy();
  });

  it("una respuesta con otra forma es una falla, no «no hay avisos»", async () => {
    montar([() => Response.json({ avisos: [] })]);
    expect((await screen.findByRole("alert")).textContent).toContain("La API respondió algo inesperado.");
    expect(screen.queryByText("No hay avisos abiertos")).toBeNull();
  });
});

describe("cuando hay más de una página", () => {
  const CURSOR = "abierto.1735500000000.avi_0001";

  it("dice que faltan, los trae al pedirlos sin repetir ninguno y lleva el foco al primero nuevo", async () => {
    const yaResuelto = resuelto({ id: "avi_0001", maquina: MAQUINA });
    const { pedidos } = montar([
      pagina([aviso()], CURSOR),
      pagina([aviso({ id: "avi_0005", maquina: "worker-nuevo" }), yaResuelto]),
    ]);
    expect(await screen.findByText("Hay más avisos que todavía no se ven.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Abiertos (1 a la vista, hay más)" })).toBeTruthy();
    expect(pedidos).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Ver más avisos" }));
    expect(await screen.findByRole("heading", { name: "Abiertos (1)" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Resueltos en los últimos 30 días (1)" })).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.queryByText("Hay más avisos que todavía no se ven.")).toBeNull();
    expect(pedidos[1]?.ruta).toBe(`/api/operacion/avisos?despuesDe=${CURSOR}`);
    await waitFor(() => expect(document.activeElement?.textContent).toContain("worker-nuevo"));
  });

  it("si la página siguiente falla, lo dice, deja lo leído y se puede volver a pedir", async () => {
    montar([pagina([aviso()], CURSOR), problema(500, "error-interno"), pagina([resuelto()])]);
    await userEvent.click(await screen.findByRole("button", { name: "Ver más avisos" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos traer los que faltan.");
    expect(screen.getByText(MAQUINA)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Ver más avisos" }));
    expect(await screen.findByText("worker-sur-2")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("cerrar a mano (ADR 0024, punto 6)", () => {
  async function abrirElCierre() {
    await userEvent.click(
      await screen.findByRole("button", { name: `Cerrar a mano el aviso de ${MAQUINA}, en ${RUTA}` }),
    );
    return screen.getByRole("dialog", { name: "Cerrar el aviso a mano" });
  }
  const confirmar = (dialogo: HTMLElement) =>
    userEvent.click(within(dialogo).getByRole("button", { name: "Cerrar el aviso" }));

  it("pide confirmación: dice que no se deshace y que la carpeta se borra, no se renombra ni se mueve", async () => {
    const { pedidos } = montar([pagina([aviso()])]);
    const dialogo = await abrirElCierre();
    const texto = dialogo.textContent ?? "";
    expect(texto).toContain("La carpeta se tiene que borrar: no alcanza con cambiarle el nombre ni con moverla");
    expect(texto).toContain("no se deshace");
    // T1-427: el de una máquina que anda puede no cerrarse solo nunca (id provisorio, nombre o carpeta de antes).
    expect(texto).not.toContain("solo para una máquina dada de baja");
    expect(texto).not.toContain("se cierra solo");
    expect(texto).toContain("Es para una máquina dada de baja o para un aviso que el sistema ya no puede cerrar solo");
    expect(texto).toContain(
      "Si la máquina sigue andando, primero borrá la carpeta y esperá una hora, hasta la próxima revisión. Si después el " +
        "aviso sigue abierto, cerralo a mano.",
    );
    expect(texto).toContain(RUTA);
    await userEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pedidos).toHaveLength(1);
  });

  it("de la carpeta que no se pudo leer no dice que se borre: es la temporal entera de la máquina", async () => {
    const { pedidos } = montar([
      pagina([aviso({ tipo: "carpeta-de-exportacion-ilegible" })]),
      () => new Response(null, { status: 204 }),
    ]);
    const dialogo = await abrirElCierre();
    const texto = dialogo.textContent ?? "";
    expect(texto).not.toContain("borrá la carpeta");
    expect(texto).not.toContain("La carpeta se tiene que borrar");
    expect(texto).toContain("Si la máquina sigue andando, no borres la carpeta");
    expect(texto).toContain("Devolvele al sistema el permiso o el acceso para leerla");
    expect(texto).toContain(
      "esperá una hora, hasta la próxima revisión. Si después el aviso sigue abierto, cerralo a mano",
    );
    expect(texto).toContain("de menos de 7 horas puede ser de una exportación en curso");
    expect(texto).not.toContain("se cierre solo");
    const advertencia = document.getElementById(dialogo.getAttribute("aria-describedby") ?? "")?.textContent;
    expect(advertencia).toContain("No borres la carpeta entera");
    expect(advertencia).toContain("las que empiezan con «crm-exportacion-»");
    expect(advertencia).toContain("no alcanza con cambiarles el nombre ni con moverlas");
    expect(advertencia).toContain("no se deshace");

    // El motivo tampoco dice que se borró esa carpeta, ni al elegirlo ni en el aviso resuelto. El código es el mismo.
    expect(within(dialogo).queryByRole("radio", { name: "Se borró la carpeta" })).toBeNull();
    const motivo = "No queda adentro ninguna carpeta «crm-exportacion-»";
    await userEvent.click(within(dialogo).getByRole("radio", { name: motivo }));
    await confirmar(dialogo);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pedidos[1]?.cuerpo).toEqual({ motivo: "carpeta-borrada-a-mano" });
    expect(screen.getByRole("article").textContent).toContain(`Cómo${motivo}`);
  });

  it("de un aviso que la pantalla no conoce no dice qué borrar: manda a preguntar", async () => {
    montar([pagina([aviso({ tipo: "otro-tipo" })])]);
    const texto = (await abrirElCierre()).textContent ?? "";
    expect(texto).not.toContain("borrá la carpeta");
    expect(texto).not.toContain("se tiene que borrar");
    expect(texto).toContain("No borres nada todavía");
    expect(texto).toContain("preguntale a quien administra la máquina");
  });

  it("sin motivo no manda nada, lo señala y lleva el foco a la primera opción", async () => {
    const { pedidos } = montar([pagina([aviso()])]);
    const dialogo = await abrirElCierre();
    await confirmar(dialogo);
    expect(within(dialogo).getByText("Elegí qué se hizo con la carpeta.")).toBeTruthy();
    expect(document.activeElement).toBe(within(dialogo).getByRole("radio", { name: "Se borró la carpeta" }));
    expect(pedidos).toHaveLength(1);
  });

  it("manda el motivo elegido una sola vez y lo muestra resuelto sin volver a pedir la lista", async () => {
    let contestar: (r: Response) => void = () => {};
    const { pedidos } = montar([pagina([aviso()]), () => new Promise<Response>((r) => (contestar = r))]);
    const dialogo = await abrirElCierre();
    await userEvent.click(within(dialogo).getByRole("radio", { name: "Se destruyó el disco" }));
    await confirmar(dialogo);
    await confirmar(dialogo);
    contestar(new Response(null, { status: 204 }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(pedidos.slice(1)).toEqual([
      { metodo: "POST", ruta: "/api/operacion/avisos/avi_0001/cierre", cuerpo: { motivo: "volumen-destruido" } },
    ]);
    const tarjeta = screen.getByRole("article");
    expect(tarjeta.textContent).toContain("ResueltoRecién");
    expect(tarjeta.textContent).toContain("CómoSe destruyó el disco");
    expect(tarjeta.textContent).toContain("Quién lo cerróVos");
    expect(document.activeElement).toBe(tarjeta);
    expect(screen.getByText("No hay avisos abiertos")).toBeTruthy();
  });

  it("si ya estaba resuelto (409) lo explica y ofrece volver a pedir los avisos, sin perder el foco", async () => {
    const { pedidos } = montar([pagina([aviso()]), problema(409, "conflicto"), pagina([resuelto()])]);
    const dialogo = await abrirElCierre();
    await userEvent.click(within(dialogo).getByRole("radio", { name: "Se borró la carpeta" }));
    await confirmar(dialogo);
    expect((await within(dialogo).findByRole("alert")).textContent).toContain("Este aviso ya estaba resuelto");
    expect(within(dialogo).queryByRole("button", { name: "Cerrar el aviso" })).toBeNull();
    const volver = within(dialogo).getByRole("button", { name: "Volver a pedir los avisos" });
    expect(document.activeElement).toBe(volver);
    await userEvent.click(volver);
    await screen.findByText("worker-sur-2");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(pedirDeNuevo());
    expect(pedidos.map((p) => p.metodo)).toEqual(["GET", "POST", "GET"]);
  });

  it("con la auditoría ocupada (503) dice que no se cerró, no reintenta sola y deja probar de nuevo", async () => {
    const { pedidos } = montar([
      pagina([aviso()]),
      problema(503, "auditoria-ocupada"),
      () => new Response(null, { status: 204 }),
    ]);
    const dialogo = await abrirElCierre();
    await userEvent.click(within(dialogo).getByRole("radio", { name: "Se borró la carpeta" }));
    await confirmar(dialogo);
    const alerta = await within(dialogo).findByRole("alert");
    expect(alerta.textContent).toContain("No se cerró: la auditoría está ocupada");
    expect(alerta.textContent).toContain("probá de nuevo");
    await unRato();
    expect(pedidos).toHaveLength(2);
    await confirmar(dialogo);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("article").textContent).toContain("Se borró la carpeta");
  });

  describe("si la API ya no le permite verlos, al salir del diálogo no queda nada", () => {
    it.each([
      [
        403,
        "prohibido",
        "",
        "No se cerró: tu usuario no puede hacerlo.",
        "Tu rol no permite ver los avisos de operación.",
      ],
      [404, "no-encontrado", "", "No se cerró", "son de toda la concesión"],
    ])("un %s (%s) borra los leídos sin pedir nada más", async (estado, codigo, detail, noSeCerro, motivo) => {
      const vista = montar([pagina([aviso()]), problema(estado, codigo, detail), problema(500, "error-interno")]);
      const dialogo = await abrirElCierre();
      await userEvent.click(within(dialogo).getByRole("radio", { name: "Se borró la carpeta" }));
      await confirmar(dialogo);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const panel = screen.getByRole("region", { name: "Avisos de operación" });
      expect(panel.textContent).toContain(noSeCerro);
      expect(panel.textContent).toContain(motivo);
      expect(screen.queryByText(MAQUINA)).toBeNull();
      expect(screen.queryByRole("article")).toBeNull();
      expect(document.activeElement).toBe(pedirDeNuevo());
      await nadaEnMemoria(vista);
      await unRato();
      expect(vista.pedidos.map((p) => p.metodo)).toEqual(["GET", "POST"]);

      await userEvent.click(pedirDeNuevo());
      expect((await screen.findByRole("alert")).textContent).toContain("No pudimos traer los avisos de operación");
      expect(screen.queryByText(MAQUINA)).toBeNull();
    });

    it("tampoco vuelven con la respuesta de un pedido que había quedado en camino", async () => {
      let contestar: (r: Response) => void = () => {};
      const vista = montar([
        pagina([aviso()]),
        () => new Promise<Response>((r) => (contestar = r)),
        problema(403, "prohibido"),
      ]);
      await screen.findByText(MAQUINA);
      await userEvent.click(pedirDeNuevo());
      const dialogo = await abrirElCierre();
      await userEvent.click(within(dialogo).getByRole("radio", { name: "Se borró la carpeta" }));
      await confirmar(dialogo);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await nadaEnMemoria(vista);
      contestar(pagina([aviso()])());
      await unRato();
      expect(screen.queryByText(MAQUINA)).toBeNull();
      expect(vista.consultas.getQueryCache().getAll()).toEqual([]);
      expect(vista.pedidos).toHaveLength(3);
    });

    it("el 404 de un aviso que no existe no es eso: los demás siguen a la vista", async () => {
      // `noEncontrado` de @crm/nucleo pone el id en `detail`; el del alcance no lo lleva.
      const { pedidos } = montar([pagina([aviso()]), problema(404, "no-encontrado", "avi_0001")]);
      const dialogo = await abrirElCierre();
      await userEvent.click(within(dialogo).getByRole("radio", { name: "Se borró la carpeta" }));
      await confirmar(dialogo);
      const alerta = await within(dialogo).findByRole("alert");
      expect(alerta.textContent).toContain("No se cerró: no encontramos el aviso");
      expect(alerta.textContent).not.toContain("toda la concesión");
      await userEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
      expect(screen.getByRole("article").textContent).toContain(MAQUINA);
      expect(pedidos).toHaveLength(2);
    });
  });
});
