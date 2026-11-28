// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import AvisoNuevo from "./AvisoNuevo.tsx";
import type { RamalesPorLinea } from "./modelo.ts";
import { json, montar, nunca, type Pedido, type Responder } from "./pruebas.test-utils.tsx";

/** 10:30 en la hora oficial argentina. */
const AHORA = new Date("2026-11-27T13:30:00Z");
const reloj = () => AHORA;

const RED: RamalesPorLinea = {
  lineas: [
    {
      codigo: "belgrano",
      nombre: "Belgrano",
      ramales: [
        { id: "c3", nombre: "Ramal C3" },
        { id: "c12", nombre: "Ramal C12" },
      ],
    },
    { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "u1", nombre: "Ramal U1" }] },
  ],
};

const suceso = (cambios: Record<string, unknown> = {}) => ({
  id: "suc-1",
  numero: "LB-2026-0007",
  estado: "registrado",
  version: 1,
  ramal: "c3",
  km: 12.4,
  fueraDeLaConcesion: false,
  datosFaltantes: [],
  ...cambios,
});

/** La red responde los ramales; las escrituras, lo que diga `escribir`. */
const conRed =
  (escribir: Responder = () => json(suceso(), 201)): Responder =>
  (pedido: Pedido) =>
    pedido.ruta === "/api/red/ramales" ? json(RED) : escribir(pedido);

const abrir = (responder: Responder = conRed()) =>
  montar((cliente) => <AvisoNuevo params={{}} reloj={reloj} cliente={cliente} />, responder);

const formulario = () => screen.findByRole("form", { name: "Aviso inicial" });

/** Lugar, hora y clasificación: lo que exige el alta. Quedan por completar nueve de los once. */
async function completarLoMinimo(usuario: ReturnType<typeof userEvent.setup>) {
  await formulario();
  await usuario.selectOptions(screen.getByRole("combobox", { name: "Línea" }), "belgrano");
  await usuario.selectOptions(screen.getByRole("combobox", { name: "Ramal" }), "c3");
  await usuario.type(screen.getByRole("textbox", { name: "Km" }), "12,4");
  fireEvent.change(screen.getByLabelText("Fecha y hora del suceso"), { target: { value: "2026-11-27T10:05" } });
  await usuario.selectOptions(screen.getByRole("combobox", { name: "Clase" }), "accidente");
  await usuario.selectOptions(screen.getByRole("combobox", { name: "Tipo de accidente" }), "descarrilamiento");
  await usuario.selectOptions(screen.getByRole("combobox", { name: "Gravedad" }), "accidente_leve");
}

/** Los nueve datos restantes: uno con «no aplica» y su fundamento. */
async function completarLosOnce(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.type(screen.getByRole("textbox", { name: "Tren" }), "2410");
  await usuario.type(screen.getByRole("textbox", { name: "Locomotora" }), "A-912");
  await usuario.type(screen.getByRole("textbox", { name: "Conductor" }), "Legajo 1234");
  await usuario.type(screen.getByRole("textbox", { name: "Jefe de tren" }), "Legajo 5678");
  await usuario.type(screen.getByRole("textbox", { name: "Origen" }), "Rosario");
  await usuario.type(screen.getByRole("textbox", { name: "Destino" }), "Tucumán");
  const via = screen.getByRole("group", { name: "¿Afecta la vía principal?" });
  await usuario.click(within(via).getByRole("radio", { name: "Sí" }));
  await usuario.type(screen.getByRole("textbox", { name: "Vagones afectados y su posición" }), "Vagones 4 y 5");
  await usuario.type(screen.getByRole("textbox", { name: "Metros de vía dañada" }), "0");
  await usuario.type(screen.getByRole("textbox", { name: "Estado del tiempo" }), "Despejado");
  const acceso = screen.getByRole("group", { name: "¿Hay acceso vehicular al lugar?" });
  await usuario.click(within(acceso).getByRole("radio", { name: "No" }));
  await usuario.click(screen.getByRole("checkbox", { name: "«Otra información útil» no aplica" }));
  await usuario.type(screen.getByRole("textbox", { name: "Por qué no aplica" }), "No hay más datos en el aviso");
}

afterEach(cleanup);

describe("aviso nuevo: estados de la pantalla", () => {
  it("REQ-SUC-001: mientras llegan los ramales, lo dice sin mostrar un formulario a medias", () => {
    abrir(() => nunca());
    expect(screen.getByRole("heading", { level: 1, name: "Aviso nuevo" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Cargando los ramales de tu alcance…");
    expect(screen.queryByRole("form")).toBeNull();
    expect(document.title).toBe("Aviso nuevo · CRM ferroviario");
  });

  it("REQ-SUC-001: si la red no responde, lo dice y deja reintentar", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir((pedido) => {
      if (pedido.ruta !== "/api/red/ramales") return json({}, 500);
      intentos++;
      return intentos === 1 ? json({ title: "Error interno" }, 503) : json(RED);
    });
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer los ramales")).toBeTruthy();
    expect(alerta.textContent).toContain("El servidor no respondió. Probá de nuevo en un momento.");
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await formulario()).toBeTruthy();
  });

  it("REQ-SUC-001: sin ramales en el alcance, explica por qué no puede registrar", async () => {
    abrir(() => json({ lineas: [] }));
    expect(await screen.findByRole("heading", { level: 2, name: "No hay ramales en tu alcance" })).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });
});

describe("aviso nuevo: estructura, teclado y teléfono", () => {
  it("REQ-SUC-001: secciones, campos y la lista de los once con sus nombres accesibles", async () => {
    abrir();
    const form = await formulario();
    for (const seccion of ["Lugar y hora", "Clasificación", "Los once datos del aviso"]) {
      expect(within(form).getByRole("region", { name: seccion })).toBeTruthy();
    }
    expect(screen.getByRole("combobox", { name: "Línea" })).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Ramal" }) as HTMLSelectElement).disabled).toBe(true);
    for (const n of ["2 Tren y locomotora", "6 Si afecta la vía principal", "11 Otra información útil"]) {
      expect(screen.getByRole("group", { name: n })).toBeTruthy();
    }
    const lista = screen.getByRole("complementary", { name: "Estado de los once" });
    const items = within(lista).getAllByRole("listitem");
    expect(items).toHaveLength(11);
    expect(items[4]?.textContent).toBe("5Lugar: ramal y kilómetroFalta");
    expect(
      within(items[4] as HTMLElement)
        .getByRole("link")
        .getAttribute("href"),
    ).toBe("#aviso-ramal");
    expect(within(lista).getByRole("status").textContent).toBe("Faltan 11 datos para informar.");
    expect(screen.getByRole("button", { name: "Registrar e informar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Registrar sin informar" }).getAttribute("type")).toBe("submit");
  });

  it("REQ-SUC-001: el km abre el teclado numérico y las cantidades de personas también", async () => {
    abrir();
    await formulario();
    const km = screen.getByRole("textbox", { name: "Km" });
    expect(km.getAttribute("inputmode")).toBe("decimal");
    expect(km.getAttribute("aria-describedby")).toMatch(/-ayuda/);
    expect(screen.getByRole("textbox", { name: "Víctimas fatales" }).getAttribute("inputmode")).toBe("numeric");
    expect(screen.getByRole("textbox", { name: "Metros de vía dañada" }).getAttribute("inputmode")).toBe("decimal");
  });

  it("REQ-SUC-001: la hora de conocimiento arranca en la hora oficial y «Ahora» la pone en el suceso", async () => {
    const usuario = userEvent.setup();
    abrir();
    await formulario();
    expect((screen.getByLabelText("Hora de conocimiento") as HTMLInputElement).value).toBe("2026-11-27T10:30");
    const suceso = screen.getByLabelText("Fecha y hora del suceso") as HTMLInputElement;
    expect(suceso.value).toBe("");
    const [ahoraDelSuceso] = screen.getAllByRole("button", { name: "Ahora" });
    await usuario.click(ahoraDelSuceso as HTMLElement);
    expect(suceso.value).toBe("2026-11-27T10:30");
  });

  it("REQ-SUC-001: se recorre con el teclado en el orden en que se completa", async () => {
    const usuario = userEvent.setup();
    abrir();
    await formulario();
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Línea" }), "belgrano");
    screen.getByRole("combobox", { name: "Línea" }).focus();
    const orden: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      orden.push(activo.getAttribute("name") ?? activo.textContent);
    }
    expect(orden).toEqual(["ramal", "km", "horaSuceso", "Ahora", "horaConocimiento", "Ahora", "clase"]);
  });

  it("REQ-SUC-001: con una sola línea y un solo ramal, arranca ubicado ahí", async () => {
    abrir((pedido) => (pedido.ruta === "/api/red/ramales" ? json({ lineas: [RED.lineas[1]] }) : json(suceso(), 201)));
    await formulario();
    expect((screen.getByRole("combobox", { name: "Línea" }) as HTMLSelectElement).value).toBe("urquiza");
    expect((screen.getByRole("combobox", { name: "Ramal" }) as HTMLSelectElement).value).toBe("u1");
  });
});

describe("aviso nuevo: registrar e informar", () => {
  it("REQ-SUC-001: sin la hora, el ramal y el km no registra, y dice qué falta junto a cada campo", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = abrir();
    await formulario();
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    expect(screen.getByRole("alert").textContent).toBe("Faltan corregir 6 datos antes de registrar.");
    const linea = screen.getByRole("combobox", { name: "Línea" });
    expect(document.activeElement).toBe(linea);
    expect(linea.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Indicá el km, como 12,400.")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Km" }).getAttribute("aria-describedby")).toMatch(/-error/);
    expect(escrituras()).toEqual([]);
  });

  it("REQ-SUC-001: no deja informar mientras falten datos de los once y lleva al primero", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = abrir();
    await completarLoMinimo(usuario);
    expect(screen.getByRole("complementary").textContent).toContain("Faltan 9 datos para informar.");
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "No se puede informar: faltan 9 datos de los once. Completalos o marcá «no aplica» con su fundamento.",
    );
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Tren" }));
    expect(
      screen.getByText("Falta «Estado del tiempo»: completalo o marcá «no aplica» con su fundamento."),
    ).toBeTruthy();
    expect(escrituras()).toEqual([]);
  });

  it("REQ-SUC-001: «no aplica» sin fundamento tampoco deja informar", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = abrir();
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("checkbox", { name: "«Estado del tiempo» no aplica" }));
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const fundamento = screen.getByRole("textbox", { name: "Por qué no aplica" });
    expect(fundamento.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Escribí por qué no aplica: «no aplica» lleva su fundamento.")).toBeTruthy();
    expect(escrituras()).toEqual([]);
  });

  it("REQ-SUC-001: registra sin informar con los faltantes, y los muestra en el resultado", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = abrir(conRed(() => json(suceso({ datosFaltantes: ["tren", "clima"] }), 201)));
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    expect(document.activeElement).toBe(titulo);
    expect(screen.getByText("LB-2026-0007")).toBeTruthy();
    expect(screen.getByText("Para informarlo faltan 2 datos de los once:")).toBeTruthy();
    expect(screen.getByText("Estado del tiempo")).toBeTruthy();
    const [alta, ...resto] = escrituras();
    expect(resto).toEqual([]);
    expect(alta).toMatchObject({
      metodo: "POST",
      ruta: "/api/sucesos",
      cuerpo: {
        linea: "belgrano",
        ramal: "c3",
        km: 12.4,
        horaSuceso: "2026-11-27T10:05:00-03:00",
        horaConocimiento: "2026-11-27T10:30:00-03:00",
        clase: "accidente",
        categoria: "descarrilamiento",
        gravedad: "accidente_leve",
        tren: null,
        noAplica: [],
      },
    });
  });

  it("REQ-SUC-001: con los once (o su «no aplica» fundado) registra y pasa a informado", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = abrir(
      conRed((pedido) =>
        pedido.ruta.endsWith("/informar") ? json(suceso({ estado: "informado", version: 2 })) : json(suceso(), 201),
      ),
    );
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    expect(screen.getByRole("complementary").textContent).toContain("Están los once: se puede informar.");
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    expect(await screen.findByRole("heading", { name: "Suceso registrado e informado" })).toBeTruthy();
    const [alta, informe] = escrituras();
    expect(alta?.cuerpo).toMatchObject({
      conductor: { nombre: "Legajo 1234" },
      afectaViaPrincipal: true,
      accesoVehicular: false,
      danosViaM: 0,
      noAplica: [{ dato: "otros_datos", fundamento: "No hay más datos en el aviso" }],
    });
    expect(informe).toEqual({ metodo: "POST", ruta: "/api/sucesos/suc-1/informar", cuerpo: { version: 1 } });
    await usuario.click(screen.getByRole("button", { name: "Cargar otro aviso" }));
    expect((await formulario()).querySelector<HTMLInputElement>("#aviso-km")?.value).toBe("");
    expect((screen.getByRole("combobox", { name: "Ramal" }) as HTMLSelectElement).value).toBe("c3");
  });

  it("REQ-SUC-001: si no pasa a informado, queda registrado, lo dice y deja reintentar", async () => {
    const usuario = userEvent.setup();
    let informes = 0;
    abrir(
      conRed((pedido) => {
        if (!pedido.ruta.endsWith("/informar")) return json(suceso(), 201);
        informes++;
        return informes === 1
          ? json({ title: "Otra persona lo cambió" }, 409)
          : json(suceso({ estado: "informado", version: 2 }));
      }),
    );
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Quedó registrado con el número LB-2026-0007");
    expect(alerta.textContent).toContain("Otra persona lo cambió");
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { name: "Suceso registrado e informado" })).toBeTruthy();
  });

  it("REQ-SUC-001: los errores de la API van junto al campo, sin perder lo escrito", async () => {
    const usuario = userEvent.setup();
    abrir(
      conRed(() =>
        json(
          {
            title: "Al aviso le faltan datos obligatorios",
            errores: [
              { campo: "km", mensaje: "El km no está en el ramal" },
              { campo: "victimas.heridosLeves", mensaje: "Es una cantidad de personas" },
            ],
          },
          422,
        ),
      ),
    );
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "No se registró. Al aviso le faltan datos obligatorios.",
    );
    const km = screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement;
    expect(km.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(km);
    expect(km.value).toBe("12,4");
    expect(screen.getByText("El km no está en el ramal")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Heridos leves" }).getAttribute("aria-invalid")).toBe("true");
  });

  it("REQ-SUC-001: si el servidor no responde, lo dice y los datos siguen en el formulario", async () => {
    const usuario = userEvent.setup();
    abrir(conRed(() => json({}, 502)));
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "No se registró. El servidor no respondió. Probá de nuevo en un momento. Tus datos siguen acá.",
      ),
    );
    expect((screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement).value).toBe("12,4");
  });
});
