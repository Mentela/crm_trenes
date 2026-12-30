// @vitest-environment jsdom
import { GiroDeCarga, PieDeError } from "@crm/ui";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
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
    await usuario.click(screen.getByRole("button", { name: "Ahora en la hora del suceso" }));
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
        if (pedido.metodo === "GET") return json(suceso());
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
    const alerta = await screen.findByRole("region", { name: "No pasó a informado" });
    expect(alerta.textContent).toContain("Quedó registrado con el número LB-2026-0007");
    expect(alerta.textContent).toContain("Otra persona lo cambió");
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    // T1-327: la relectura trae la misma versión que la API rechazó con el 409: no se vuelve a pedir el informe.
    const conflicto = await screen.findByText(/La API rechazó la versión 1 del suceso LB-2026-0007/);
    expect(informes).toBe(1);
    const aviso = screen.getByRole("region", { name: "No pasó a informado" });
    expect(aviso.contains(conflicto)).toBe(true);
    expect(within(aviso).getByRole("link", { name: "Ver el suceso" }).getAttribute("href")).toBe(
      "/modulos/sucesos/suc-1",
    );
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
    const mensaje = await screen.findByText(/^No se pudo confirmar si se registró\./);
    expect(mensaje.textContent).toBe(
      "No se pudo confirmar si se registró. El servidor no respondió. Probá de nuevo en un momento. Tus datos " +
        "siguen acá. «Verificar y reenviar» primero busca si quedó registrado y solo lo reenvía si no está.",
    );
    expect((screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement).value).toBe("12,4");
  });
});

describe("aviso nuevo: foco, anuncios y errores ligados (WCAG 2.2 AA, T1-105)", () => {
  const fallas: { caso: string; responder: Responder; mensaje: string }[] = [
    {
      caso: "401",
      responder: () => json({ title: "Sin sesión" }, 401),
      mensaje: "No se registró. Tu sesión venció.",
    },
    {
      caso: "403",
      responder: () => json({ title: "Prohibido" }, 403),
      mensaje: "No se registró. Tu rol no permite registrar sucesos.",
    },
    {
      caso: "503",
      responder: () => json({}, 503),
      mensaje: "No se pudo confirmar si se registró. El servidor no respondió.",
    },
    {
      caso: "sin red",
      responder: () => Promise.reject(new TypeError("Failed to fetch")),
      mensaje: "No se pudo confirmar si se registró. El servidor no respondió.",
    },
  ];
  for (const { caso, responder, mensaje } of fallas) {
    it(`REQ-SUC-001: si el alta falla (${caso}), el mensaje se anuncia y el foco va a él (WCAG 2.4.3)`, async () => {
      const usuario = userEvent.setup();
      abrir(conRed(responder));
      await completarLoMinimo(usuario);
      await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
      // T1-327: se lee por el foco, sin ser también role=alert (un solo anuncio).
      const texto = await screen.findByText((_, elemento) => elemento?.textContent?.startsWith(mensaje) ?? false, {
        selector: "p",
      });
      const aviso = texto.closest<HTMLElement>("[tabindex='-1']");
      await waitFor(() => expect(document.activeElement).toBe(aviso));
      expect(aviso?.getAttribute("role")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  }

  it("REQ-SUC-001: después de «Cargar otro aviso», el foco queda en el primer campo y no en el body (WCAG 2.4.3)", async () => {
    const usuario = userEvent.setup();
    abrir();
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await usuario.click(await screen.findByRole("button", { name: "Cargar otro aviso" }));
    await formulario();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Línea" })));
  });

  it("REQ-SUC-001: las preguntas de sí o no ligan su error a los radios y el foco de la validación lo anuncia", async () => {
    const usuario = userEvent.setup();
    abrir();
    await completarLoMinimo(usuario);
    for (const [nombre, valor] of [
      ["Tren", "2410"],
      ["Locomotora", "A-912"],
      ["Conductor", "Legajo 1234"],
      ["Jefe de tren", "Legajo 5678"],
      ["Origen", "Rosario"],
      ["Destino", "Tucumán"],
    ] as const) {
      await usuario.type(screen.getByRole("textbox", { name: nombre }), valor);
    }
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const grupo = screen.getByRole("group", { name: "¿Afecta la vía principal?" });
    const si = within(grupo).getByRole("radio", { name: "Sí" });
    expect(document.activeElement).toBe(si);
    const error = "Falta «Si afecta la vía principal»: completalo o marcá «no aplica» con su fundamento.";
    for (const elemento of [grupo, ...within(grupo).getAllByRole("radio")]) {
      const ids = (elemento.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
      expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain(error);
    }
    expect(si.getAttribute("aria-invalid")).toBe("true");
  });

  it("REQ-SUC-001: los dos «Ahora» tienen nombres accesibles distintos", async () => {
    const usuario = userEvent.setup();
    abrir();
    await formulario();
    const botones = screen.getAllByRole("button", { name: /^Ahora/ });
    expect(botones).toHaveLength(2);
    const conocimiento = screen.getByRole("button", { name: "Ahora en la hora de conocimiento" });
    expect(screen.queryAllByRole("button", { name: "Ahora" })).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Hora de conocimiento"), { target: { value: "2026-11-27T09:00" } });
    await usuario.click(conocimiento);
    expect((screen.getByLabelText("Hora de conocimiento") as HTMLInputElement).value).toBe("2026-11-27T10:30");
  });

  it("REQ-SUC-001: el pie de error de los controles propios repite el de `Campo`, con su ícono decorativo", async () => {
    const usuario = userEvent.setup();
    abrir();
    await formulario();
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const pies = ["aviso-linea-error", "aviso-clase-error", "aviso-km-error", "aviso-afectaViaPrincipal-error"].map(
      (id) => document.getElementById(id),
    );
    for (const pie of pies) {
      expect(pie?.className).toBe("campo__error");
      expect(pie?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("REQ-SUC-001: el pie de error de los controles propios es el `PieDeError` de @crm/ui, sin copia en el módulo (T1-332)", async () => {
    const usuario = userEvent.setup();
    abrir();
    await formulario();
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const pie = document.getElementById("aviso-afectaViaPrincipal-error");
    const mensaje = pie?.querySelector("span")?.textContent ?? "";
    expect(mensaje.length).toBeGreaterThan(0);
    expect(pie?.outerHTML).toBe(
      renderToStaticMarkup(<PieDeError id="aviso-afectaViaPrincipal-error">{mensaje}</PieDeError>),
    );
    const via = screen.getByRole("group", { name: "¿Afecta la vía principal?" });
    for (const radio of within(via).getAllByRole("radio")) {
      expect(radio.getAttribute("aria-describedby")).toContain("aviso-afectaViaPrincipal-error");
      expect(radio.getAttribute("aria-invalid")).toBe("true");
    }
  });
  it("REQ-SUC-001: la ayuda de «Gravedad» y de «Vagones afectados» existe y es la que nombra su aria-describedby", async () => {
    const usuario = userEvent.setup();
    abrir();
    await completarLoMinimo(usuario);
    const controles = [
      screen.getByRole("combobox", { name: "Gravedad" }),
      screen.getByRole("textbox", { name: "Vagones afectados y su posición" }),
    ];
    for (const control of controles) {
      const idAyuda = `${control.id}-ayuda`;
      expect((control.getAttribute("aria-describedby") ?? "").split(" ")).toContain(idAyuda);
      const ayuda = document.getElementById(idAyuda);
      expect(ayuda?.tagName).toBe("SMALL");
      expect(ayuda?.className).toBe("campo__ayuda");
      expect((ayuda?.textContent ?? "").trim().length).toBeGreaterThan(0);
    }
  });
});

describe("aviso nuevo: ayuda para no escribir nombres de personas (T1-586; Ley 25.326, arts. 4 y 9)", () => {
  const AYUDA = "No escribas nombres de personas: lo que pongas acá queda a la vista.";
  /** Los datos que salen en claro en las exportaciones, por grupo: cada grupo muestra la ayuda una sola vez. */
  const GRUPOS = [
    ["Tren", "Locomotora"],
    ["Origen", "Destino"],
    ["Vagones afectados y su posición"],
    ["Estado del tiempo"],
  ];
  const campo = (nombre: string) => screen.getByRole("textbox", { name: nombre });
  const descripciones = (nombre: string) =>
    (campo(nombre).getAttribute("aria-describedby") ?? "")
      .split(" ")
      .filter(Boolean)
      .map((id) => document.getElementById(id));

  it("REQ-SUC-004 y REQ-PLA-003: la ayuda se ve sin tocar nada, una vez por grupo, y describe a cada campo del grupo", async () => {
    abrir();
    await formulario();
    expect(screen.getAllByText(AYUDA)).toHaveLength(GRUPOS.length);
    for (const nombres of GRUPOS) {
      const ayudas = nombres.map((n) => descripciones(n).find((e) => e?.textContent === AYUDA));
      expect(ayudas[0], nombres.join(" y ")).toBeTruthy();
      // La misma para los campos del grupo, y dentro de su `fieldset`.
      expect(new Set(ayudas).size).toBe(1);
      expect(
        campo(nombres[0] ?? "")
          .closest("fieldset")
          ?.contains(ayudas[0] ?? null),
      ).toBe(true);
      // Con la forma de las demás ayudas, y ni oculta ni en un `title`.
      expect(ayudas[0]?.className).toBe("campo__ayuda");
      expect(ayudas[0]?.closest("[hidden], [aria-hidden='true'], .oculto-visual")).toBeNull();
    }
  });

  it("REQ-PLA-003: los vagones conservan su ejemplo, y el conductor y el jefe de tren, que sí piden un nombre, no llevan la ayuda", async () => {
    abrir();
    await formulario();
    expect(descripciones("Vagones afectados y su posición").map((e) => e?.textContent)).toEqual([
      "Por ejemplo: vagones 4 y 5 descarrilados, en posición 12 y 13.",
      AYUDA,
    ]);
    for (const nombre of ["Conductor", "Jefe de tren"]) {
      expect(descripciones(nombre).map((e) => e?.textContent)).not.toContain(AYUDA);
    }
  });

  it("REQ-SUC-004 y REQ-PLA-003: con un error, el campo se describe con la ayuda y con el error", async () => {
    const usuario = userEvent.setup();
    abrir();
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    for (const [nombre, id] of [
      ["Tren", "aviso-tren-error"],
      ["Origen", "aviso-origen-error"],
      ["Estado del tiempo", "aviso-clima-error"],
    ] as const) {
      const elementos = descripciones(nombre);
      expect(elementos.map((e) => e?.textContent)).toContain(AYUDA);
      expect(elementos.at(-1)?.id).toBe(id);
      expect(campo(nombre).getAttribute("aria-invalid")).toBe("true");
    }
  });

  it("REQ-SUC-004 y REQ-PLA-003: es una ayuda y no una validación: con un nombre escrito, el aviso se guarda igual", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir();
    await completarLoMinimo(usuario);
    await usuario.type(campo("Tren"), "Tren de Juan Pérez");
    await usuario.type(campo("Estado del tiempo"), "Según Juan Pérez, llovía");
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    expect(await screen.findByRole("region", { name: "Suceso registrado" })).toBeTruthy();
    const alta = pedidos.find((p) => p.ruta === "/api/sucesos");
    expect(alta?.cuerpo).toMatchObject({ tren: "Tren de Juan Pérez", clima: "Según Juan Pérez, llovía" });
  });
});

describe("aviso nuevo: reintento seguro del paso a informado (T1-105)", () => {
  /** Alta 201 y la relectura del suceso; el paso a informado, lo que digan `informes` en orden. */
  const conInformes = (informes: (() => Response)[], relectura: () => Response = () => json(suceso())) => {
    let n = 0;
    return conRed((pedido) => {
      if (pedido.ruta.endsWith("/informar")) {
        const responder = informes[Math.min(n, informes.length - 1)] as () => Response;
        n++;
        return responder();
      }
      if (pedido.metodo === "GET") return relectura();
      return json(suceso(), 201);
    });
  };

  async function registrarEInformar(usuario: ReturnType<typeof userEvent.setup>) {
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    return screen.findByRole("region", { name: /pasó a informado/ });
  }

  const informes = (pedidos: Pedido[]) => pedidos.filter((p) => p.ruta.endsWith("/informar"));

  it("REQ-SUC-001: tras un 409, «Reintentar» relee el suceso y, si cambió, muestra el conflicto sin reenviar la versión vieja", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conInformes([() => json({ title: "Otra persona lo cambió" }, 409)], () => json(suceso({ version: 2 }))),
    );
    const alerta = await registrarEInformar(usuario);
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    const conflicto = await screen.findByText(/Otra persona cambió el suceso LB-2026-0007/);
    expect(pedidos.some((p) => p.metodo === "GET" && p.ruta === "/api/sucesos/suc-1")).toBe(true);
    expect(informes(pedidos)).toHaveLength(1);
    const nueva = screen.getByRole("region", { name: "No pasó a informado" });
    expect(nueva.contains(conflicto)).toBe(true);
    expect(within(nueva).queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(within(nueva).getByRole("link", { name: "Ver el suceso" }).getAttribute("href")).toBe(
      "/modulos/sucesos/suc-1",
    );
    await waitFor(() => expect(nueva.closest("[tabindex='-1']")).toBe(document.activeElement));
  });

  it("REQ-SUC-001: tras un 422 no ofrece reintentar: dice qué falta y lleva al suceso", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conInformes([
        () =>
          json(
            {
              title: "Al suceso le faltan datos para informarlo",
              errores: [{ campo: "tren", mensaje: "Falta el tren" }],
            },
            422,
          ),
      ]),
    );
    const alerta = await registrarEInformar(usuario);
    expect(alerta.textContent).toContain("Al suceso le faltan datos para informarlo");
    expect(alerta.textContent).toContain("Falta el tren");
    expect(within(alerta).queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(within(alerta).getByRole("link", { name: "Ver el suceso" })).toBeTruthy();
    expect(informes(pedidos)).toHaveLength(1);
  });

  it("REQ-SUC-001: con 5xx no afirma que no pasó: dice que no se pudo confirmar y verifica antes de reenviar", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conInformes([() => json({}, 502)], () => json(suceso({ estado: "informado", version: 2 }))),
    );
    const alerta = await registrarEInformar(usuario);
    expect(within(alerta).getByText("No se pudo confirmar si pasó a informado")).toBeTruthy();
    expect(alerta.textContent).not.toContain("No pasó a informado");
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    const titulo = await screen.findByRole("heading", { name: "Suceso registrado e informado" });
    expect(informes(pedidos)).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(titulo));
  });

  it("REQ-SUC-001: un «Reintentar» que pasa a informado deja el foco en el título y no en el body (WCAG 2.4.3)", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conInformes([() => json({}, 503), () => json(suceso({ estado: "informado", version: 2 }))]),
    );
    const alerta = await registrarEInformar(usuario);
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    const titulo = await screen.findByRole("heading", { name: "Suceso registrado e informado" });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    const [primero, segundo] = informes(pedidos);
    expect(primero?.cuerpo).toEqual({ version: 1 });
    expect(segundo?.cuerpo).toEqual({ version: 1 });
    const relectura = pedidos.findIndex((p) => p.metodo === "GET" && p.ruta === "/api/sucesos/suc-1");
    expect(relectura).toBeGreaterThan(pedidos.indexOf(primero as Pedido));
    expect(relectura).toBeLessThan(pedidos.indexOf(segundo as Pedido));
  });
});

describe("aviso nuevo: reintento accesible y un solo anuncio (T1-105, revisión de la PR #340)", () => {
  /** Alta 201, la relectura (GET) y el paso a informado, cada uno con su respuesta. */
  const conPasos = (
    informar: (n: number) => Response | Promise<Response>,
    releer: () => Response | Promise<Response>,
  ) => {
    let n = 0;
    return conRed((pedido) => {
      if (pedido.ruta.endsWith("/informar")) return informar(n++);
      if (pedido.metodo === "GET") return releer();
      return json(suceso(), 201);
    });
  };

  async function registrarEInformar(usuario: ReturnType<typeof userEvent.setup>) {
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    return screen.findByRole("region", { name: /pasó a informado/ });
  }

  it("REQ-SUC-001: mientras corre «Reintentar», el foco no se va al body y se anuncia «Reintentando…» (WCAG 2.4.3)", async () => {
    const usuario = userEvent.setup();
    abrir(conPasos(() => json({}, 503), nunca));
    const alerta = await registrarEInformar(usuario);
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    await usuario.click(boton);
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(boton);
    expect(boton.hasAttribute("disabled")).toBe(false);
    expect(boton.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Reintentando…");
  });

  it("REQ-SUC-001: un segundo clic en «Reintentar» mientras verifica no vuelve a pedir nada", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conPasos(() => json({}, 503), nunca));
    const alerta = await registrarEInformar(usuario);
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    await usuario.click(boton);
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    await usuario.click(boton);
    expect(pedidos.filter((p) => p.metodo === "GET" && p.ruta === "/api/sucesos/suc-1")).toHaveLength(1);
  });

  it("REQ-SUC-001: mientras verifica, «Reintentar» muestra el giro de carga de @crm/ui y lo quita al terminar", async () => {
    const usuario = userEvent.setup();
    let liberar: (r: Response) => void = () => {};
    const relectura = new Promise<Response>((resolver) => {
      liberar = resolver;
    });
    abrir(
      conPasos(
        () => json({}, 503),
        () => relectura,
      ),
    );
    const alerta = await registrarEInformar(usuario);
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    expect(boton.querySelector(".boton__giro")).toBeNull();
    await usuario.click(boton);
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    const giro = boton.querySelector("svg.boton__giro");
    expect(giro).not.toBeNull();
    expect(giro?.getAttribute("aria-hidden")).toBe("true");
    liberar(json(suceso()));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Reintentar" }).getAttribute("aria-busy")).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "Reintentar" }).querySelector(".boton__giro")).toBeNull();
  });

  it("REQ-SUC-001: el giro de «Reintentar» es el `GiroDeCarga` de @crm/ui, sin copia del trazo en el módulo (T1-332)", async () => {
    const usuario = userEvent.setup();
    abrir(conPasos(() => json({}, 503), nunca));
    const alerta = await registrarEInformar(usuario);
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    await usuario.click(boton);
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    expect(boton.querySelector("svg.boton__giro")?.outerHTML).toBe(renderToStaticMarkup(<GiroDeCarga />));
  });

  it("REQ-SUC-001: el conflicto del 409 separa su mensaje de «Reintentar» con un espacio", async () => {
    const usuario = userEvent.setup();
    abrir(
      conPasos(
        () => json({ title: "Otra persona lo cambió" }, 409),
        () => json(suceso()),
      ),
    );
    const alerta = await registrarEInformar(usuario);
    expect(alerta.textContent).toContain("Otra persona lo cambió. «Reintentar» vuelve a leer el suceso");
  });

  it("REQ-SUC-001: tras un reintento, el aviso enfocado tiene nombre accesible y no es ni contiene un role=alert (un solo anuncio, T1-327)", async () => {
    const usuario = userEvent.setup();
    abrir(
      conPasos(
        () => json({ title: "Otra persona lo cambió" }, 409),
        () => json(suceso({ version: 2 })),
      ),
    );
    const alerta = await registrarEInformar(usuario);
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    await screen.findByText(/Otra persona cambió el suceso LB-2026-0007/);
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    const enfocado = document.activeElement as HTMLElement;
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(enfocado.getAttribute("role")).not.toBe("alert");
    expect(enfocado.getAttribute("aria-label")).toBe("No pasó a informado");
    expect(screen.getByRole("region", { name: "No pasó a informado" })).toBe(enfocado);
  });
});

describe("aviso nuevo: el resultado nombra el ramal (T1-131)", () => {
  it("REQ-SUC-001: el resultado muestra la ubicación con el nombre del ramal del catálogo y no con su id", async () => {
    const usuario = userEvent.setup();
    abrir();
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const resultado = await screen.findByRole("region", { name: "Suceso registrado" });
    const ubicacion = within(resultado).getByText("Ubicación").nextElementSibling;
    expect(ubicacion?.textContent).toBe("Ramal C3, km 12,400");
  });

  it("REQ-SUC-001: si el ramal del suceso no está en el catálogo, muestra su id con una aclaración", async () => {
    const usuario = userEvent.setup();
    abrir(conRed(() => json(suceso({ ramal: "x9" }), 201)));
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const resultado = await screen.findByRole("region", { name: "Suceso registrado" });
    const ubicacion = within(resultado).getByText("Ubicación").nextElementSibling;
    expect(ubicacion?.textContent).toBe("Ramal con id x9 (no figura entre los ramales de tu alcance), km 12,400");
  });
});

describe("aviso nuevo: la confirmación lleva al detalle del suceso (T1-159)", () => {
  const enlaceAlDetalle = (resultado: HTMLElement) =>
    within(resultado).getByRole("link", { name: "Ver el detalle del suceso" });

  it("REQ-SUC-001: registrado sin informar, la confirmación enlaza al detalle del suceso creado", async () => {
    const usuario = userEvent.setup();
    abrir(conRed(() => json(suceso({ id: "suc/1", datosFaltantes: ["tren"] }), 201)));
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    const enlace = enlaceAlDetalle(screen.getByRole("region", { name: "Suceso registrado" }));
    expect(enlace.tagName).toBe("A");
    expect(enlace.getAttribute("href")).toBe("/modulos/sucesos/suc%2F1");
  });

  it("REQ-SUC-001: registrado e informado, la confirmación también enlaza al detalle", async () => {
    const usuario = userEvent.setup();
    abrir(
      conRed((pedido) =>
        pedido.ruta.endsWith("/informar") ? json(suceso({ estado: "informado", version: 2 })) : json(suceso(), 201),
      ),
    );
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    await screen.findByRole("heading", { name: "Suceso registrado e informado" });
    const resultado = screen.getByRole("region", { name: "Suceso registrado e informado" });
    expect(enlaceAlDetalle(resultado).getAttribute("href")).toBe("/modulos/sucesos/suc-1");
  });

  it("REQ-SUC-001: fuera de la concesión, la confirmación enlaza al detalle para revisarlo", async () => {
    const usuario = userEvent.setup();
    abrir(conRed(() => json(suceso({ fueraDeLaConcesion: true }), 201)));
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await screen.findByText(/La ubicación cae fuera de la concesión/);
    const resultado = screen.getByRole("region", { name: "Suceso registrado" });
    expect(enlaceAlDetalle(resultado).getAttribute("href")).toBe("/modulos/sucesos/suc-1");
  });
});

describe("aviso nuevo: un refetch fallido de los ramales no desmonta lo que hay (T1-341)", () => {
  /** Los ramales responden bien hasta que el test los hace fallar; las escrituras, lo que diga `escribir`. */
  function conRedQueFalla(escribir: Responder) {
    let fallar = false;
    const responder: Responder = (pedido) => {
      if (pedido.ruta !== "/api/red/ramales") return escribir(pedido);
      return fallar ? json({ title: "Error interno" }, 503) : json(RED);
    };
    return { responder, romper: () => (fallar = true) };
  }

  /** Vuelve a pedir los ramales (como al volver a la ventana con la consulta vieja) y espera a que falle. */
  async function refetchFallido(consultas: ReturnType<typeof abrir>["consultas"], pedidos: Pedido[]) {
    const antes = pedidos.filter((p) => p.ruta === "/api/red/ramales").length;
    await act(async () => {
      await consultas.invalidateQueries({ queryKey: ["red", "ramales"] });
      // TanStack Query avisa a los componentes en una tarea aparte (notifyManager): se le da tiempo a que lo haga.
      await new Promise((listo) => setTimeout(listo, 20));
    });
    expect(pedidos.filter((p) => p.ruta === "/api/red/ramales")).toHaveLength(antes + 1);
    expect(consultas.getQueryState(["red", "ramales"])?.status).toBe("error");
  }

  it("REQ-SUC-001: con el resultado a la vista, un refetch fallido de los ramales no lo desmonta ni mueve el foco (WCAG 3.2.2)", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueFalla(() => json(suceso(), 201));
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    expect(document.activeElement).toBe(titulo);
    red.romper();
    await refetchFallido(consultas, pedidos);
    expect(screen.queryByText("No pudimos traer los ramales")).toBeNull();
    const resultado = screen.getByRole("region", { name: "Suceso registrado" });
    expect(within(resultado).getByText("LB-2026-0007")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Suceso registrado" })).toBe(titulo);
    expect(document.activeElement).toBe(titulo);
  });

  it("REQ-SUC-001: con «Reintentar» del informe a la vista, un refetch fallido de los ramales lo deja y conserva el foco", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueFalla((pedido) =>
      pedido.ruta.endsWith("/informar") ? json({ title: "Otra persona lo cambió" }, 409) : json(suceso(), 201),
    );
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const alerta = await screen.findByRole("region", { name: "No pasó a informado" });
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    boton.focus();
    red.romper();
    await refetchFallido(consultas, pedidos);
    expect(screen.queryByText("No pudimos traer los ramales")).toBeNull();
    expect(screen.getByRole("region", { name: "No pasó a informado" })).toBe(alerta);
    expect(alerta.textContent).toContain("Quedó registrado con el número LB-2026-0007");
    expect(within(alerta).getByRole("button", { name: "Reintentar" })).toBe(boton);
    expect(document.activeElement).toBe(boton);
  });

  it("REQ-SUC-001: con el formulario a medio llenar, un refetch fallido de los ramales no borra lo escrito", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueFalla(() => json(suceso(), 201));
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    const km = screen.getByRole("textbox", { name: "Km" });
    km.focus();
    red.romper();
    await refetchFallido(consultas, pedidos);
    expect(screen.queryByText("No pudimos traer los ramales")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Km" })).toBe(km);
    expect((km as HTMLInputElement).value).toBe("12,4");
    expect((screen.getByRole("combobox", { name: "Ramal" }) as HTMLSelectElement).value).toBe("c3");
    expect(document.activeElement).toBe(km);
  });
});

describe("aviso nuevo: un refetch de los ramales que vuelve sin líneas no desmonta el resultado (T1-351)", () => {
  /** Los ramales responden la red hasta que el test se los quita al usuario; las escrituras, lo que diga `escribir`. */
  function conRedQueSeVacia(escribir: Responder) {
    let vacia = false;
    const responder: Responder = (pedido) => {
      if (pedido.ruta !== "/api/red/ramales") return escribir(pedido);
      return json(vacia ? { lineas: [] } : RED);
    };
    return { responder, vaciar: () => (vacia = true) };
  }

  /** Vuelve a pedir los ramales y espera a que la respuesta sin líneas quede en la consulta. */
  async function refetchSinLineas(consultas: ReturnType<typeof abrir>["consultas"], pedidos: Pedido[]) {
    const antes = pedidos.filter((p) => p.ruta === "/api/red/ramales").length;
    await act(async () => {
      await consultas.invalidateQueries({ queryKey: ["red", "ramales"] });
      // TanStack Query avisa a los componentes en una tarea aparte (notifyManager): se le da tiempo a que lo haga.
      await new Promise((listo) => setTimeout(listo, 20));
    });
    expect(pedidos.filter((p) => p.ruta === "/api/red/ramales")).toHaveLength(antes + 1);
    expect(consultas.getQueryData<RamalesPorLinea>(["red", "ramales"])?.lineas).toEqual([]);
  }

  it("REQ-SUC-001: con el resultado a la vista, un refetch que vuelve sin ramales no lo desmonta ni mueve el foco (WCAG 3.2.2)", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueSeVacia(() => json(suceso(), 201));
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
    const resultado = screen.getByRole("region", { name: "Suceso registrado" });
    expect(within(resultado).getByText("LB-2026-0007")).toBeTruthy();
    const ubicacion = within(resultado).getByText("Ubicación").nextElementSibling;
    expect(ubicacion?.textContent).toBe("Ramal C3, km 12,400");
    expect(screen.getByRole("heading", { level: 2, name: "Suceso registrado" })).toBe(titulo);
    expect(document.activeElement).toBe(titulo);
  });

  it("REQ-SUC-001: con «Reintentar» del informe a la vista, un refetch sin ramales lo deja y conserva el foco", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueSeVacia((pedido) =>
      pedido.ruta.endsWith("/informar") ? json({ title: "Otra persona lo cambió" }, 409) : json(suceso(), 201),
    );
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const alerta = await screen.findByRole("region", { name: "No pasó a informado" });
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    boton.focus();
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
    expect(screen.getByRole("region", { name: "No pasó a informado" })).toBe(alerta);
    expect(within(alerta).getByRole("button", { name: "Reintentar" })).toBe(boton);
    expect(document.activeElement).toBe(boton);
  });

  it("REQ-SUC-001: sin aviso enviado, un refetch que vuelve sin ramales explica que no puede registrar", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueSeVacia(() => json(suceso(), 201));
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    expect(screen.getByRole("heading", { level: 2, name: "No hay ramales en tu alcance" })).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("REQ-SUC-001: tras «Cargar otro aviso» sin ramales en el alcance, explica que no puede registrar", async () => {
    const usuario = userEvent.setup();
    const red = conRedQueSeVacia(() => json(suceso(), 201));
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    await usuario.click(screen.getByRole("button", { name: "Cargar otro aviso" }));
    expect(await screen.findByRole("heading", { level: 2, name: "No hay ramales en tu alcance" })).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });
});

describe("aviso nuevo: un refetch sin líneas durante el envío no desmonta el formulario (T1-351)", () => {
  /** Una respuesta que el test resuelve cuando quiere. */
  function diferida() {
    let resolver: (r: Response) => void = () => {};
    const promesa = new Promise<Response>((listo) => {
      resolver = listo;
    });
    return { promesa, resolver };
  }

  /** Los ramales responden la red hasta que el test se los quita; las escrituras, lo que diga `escribir`. */
  function conRedQueSeVacia(escribir: Responder) {
    let vacia = false;
    const responder: Responder = (pedido) => {
      if (pedido.ruta !== "/api/red/ramales") return escribir(pedido);
      return json(vacia ? { lineas: [] } : RED);
    };
    return { responder, vaciar: () => (vacia = true) };
  }

  async function refetchSinLineas(consultas: ReturnType<typeof abrir>["consultas"], pedidos: Pedido[]) {
    const antes = pedidos.filter((p) => p.ruta === "/api/red/ramales").length;
    await act(async () => {
      await consultas.invalidateQueries({ queryKey: ["red", "ramales"] });
      await new Promise((listo) => setTimeout(listo, 20));
    });
    expect(pedidos.filter((p) => p.ruta === "/api/red/ramales")).toHaveLength(antes + 1);
    expect(consultas.getQueryData<RamalesPorLinea>(["red", "ramales"])?.lineas).toEqual([]);
  }

  it("REQ-SUC-001: con el alta pendiente, un refetch que vuelve sin ramales no desmonta el formulario y el número se muestra", async () => {
    const usuario = userEvent.setup();
    const alta = diferida();
    const red = conRedQueSeVacia(() => alta.promesa);
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await waitFor(() => expect(pedidos.some((p) => p.metodo === "POST")).toBe(true));
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
    expect(screen.getByRole("form", { name: "Aviso inicial" })).toBeTruthy();
    await act(async () => alta.resolver(json(suceso(), 201)));
    const resultado = await screen.findByRole("region", { name: "Suceso registrado" });
    expect(within(resultado).getByText("LB-2026-0007")).toBeTruthy();
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
  });

  it("REQ-SUC-001: con el informe pendiente, un refetch que vuelve sin ramales no desmonta el formulario y el número se muestra", async () => {
    const usuario = userEvent.setup();
    const informe = diferida();
    const red = conRedQueSeVacia((pedido) =>
      pedido.ruta.endsWith("/informar") ? informe.promesa : json(suceso(), 201),
    );
    const { consultas, pedidos } = abrir(red.responder);
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    await waitFor(() => expect(pedidos.some((p) => p.ruta.endsWith("/informar"))).toBe(true));
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
    expect(screen.getByRole("form", { name: "Aviso inicial" })).toBeTruthy();
    await act(async () => informe.resolver(json(suceso({ estado: "informado", version: 2 }))));
    const resultado = await screen.findByRole("region", { name: /Suceso/ });
    expect(within(resultado).getByText("LB-2026-0007")).toBeTruthy();
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
  });
});

describe("aviso nuevo: el alta sin confirmar se verifica antes de reenviar (T1-327)", () => {
  const VERIFICACION = "/api/sucesos/altas-propias/verificacion";
  const esVerificacion = (p: Pedido) => p.metodo === "POST" && p.ruta === VERIFICACION;
  const altas = (pedidos: Pedido[]) => pedidos.filter((p) => p.metodo === "POST" && p.ruta === "/api/sucesos");

  /**
   * El alta responde, en orden, lo que digan `altas` (la última se repite); la verificación, lo que diga `verificar`;
   * el paso a informado, informado.
   */
  function conAltas(respuestas: (() => Response | Promise<Response>)[], verificar: () => Response | Promise<Response>) {
    let n = 0;
    return conRed((pedido) => {
      if (esVerificacion(pedido)) return verificar();
      if (pedido.ruta.endsWith("/informar")) return json(suceso({ estado: "informado", version: 2 }));
      const responder = respuestas[Math.min(n, respuestas.length - 1)] as () => Response | Promise<Response>;
      n++;
      return responder();
    });
  }

  const sinRed = () => Promise.reject(new TypeError("Failed to fetch"));

  async function altaSinConfirmar(usuario: ReturnType<typeof userEvent.setup>, informar = false) {
    await completarLoMinimo(usuario);
    if (informar) await completarLosOnce(usuario);
    await usuario.click(
      screen.getByRole("button", { name: informar ? "Registrar e informar" : "Registrar sin informar" }),
    );
    return screen.findByRole("button", { name: "Verificar y reenviar" });
  }

  for (const [caso, falla] of [
    ["503", () => json({}, 503)],
    ["sin red", sinRed],
  ] as const) {
    it(`REQ-SUC-001: si el alta falla (${caso}), dice que no se pudo confirmar si se registró y conserva los datos`, async () => {
      const usuario = userEvent.setup();
      const { pedidos } = abrir(conAltas([falla], () => json({ sucesos: [] })));
      const verificar = await altaSinConfirmar(usuario);
      const mensaje = verificar.closest<HTMLElement>("[tabindex='-1']");
      expect(mensaje?.textContent).toContain("No se pudo confirmar si se registró.");
      expect(mensaje?.textContent).not.toContain("No se registró");
      expect(mensaje?.textContent).toContain("Tus datos siguen acá.");
      expect((screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement).value).toBe("12,4");
      expect(altas(pedidos)).toHaveLength(1);
      expect(pedidos.some(esVerificacion)).toBe(false);
    });
  }

  it("REQ-SUC-001: si la verificación encuentra el alta, pasa al resultado con su número sin reenviarla", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conAltas([() => json({}, 503)], () => json({ sucesos: [suceso({ numero: "LB-2026-0008" })] })),
    );
    await usuario.click(await altaSinConfirmar(usuario));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    expect(screen.getByText("Número").nextElementSibling?.textContent).toBe("LB-2026-0008");
    expect(screen.getByText(/El alta anterior sí había llegado/).textContent).toBe(
      "El alta anterior sí había llegado: no se volvió a enviar. Este es el suceso que quedó registrado.",
    );
    expect(altas(pedidos)).toHaveLength(1);
    const verificacion = pedidos.find(esVerificacion);
    const { alta, transcurridoMs, ...resto } = (verificacion?.cuerpo ?? {}) as {
      alta: Record<string, unknown>;
      transcurridoMs: number;
    };
    expect(resto).toEqual({});
    expect(alta).toEqual(altas(pedidos)[0]?.cuerpo);
    const { ramal, km, horaSuceso, horaConocimiento } = alta;
    expect({ ramal, km, horaSuceso, horaConocimiento }).toEqual({
      ramal: "c3",
      km: 12.4,
      horaSuceso: "2026-11-27T10:05:00-03:00",
      horaConocimiento: "2026-11-27T10:30:00-03:00",
    });
    expect(Number.isInteger(transcurridoMs) && transcurridoMs >= 0).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(titulo));
  });

  it("REQ-SUC-001: si la verificación no encuentra el alta, la reenvía una sola vez", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([sinRed, () => json(suceso(), 201)], () => json({ sucesos: [] })));
    await usuario.click(await altaSinConfirmar(usuario));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    expect(altas(pedidos)).toHaveLength(2);
    expect(pedidos.filter(esVerificacion)).toHaveLength(1);
    const [primera, segunda] = altas(pedidos);
    expect(segunda?.cuerpo).toEqual(primera?.cuerpo);
    expect(pedidos.indexOf(pedidos.find(esVerificacion) as Pedido)).toBeLessThan(pedidos.indexOf(segunda as Pedido));
    expect(screen.queryByText(/El alta anterior sí había llegado/)).toBeNull();
  });

  it("REQ-SUC-001: si la verificación también falla, lo dice y no reenvía", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([() => json({}, 502)], () => json({}, 503)));
    await usuario.click(await altaSinConfirmar(usuario));
    const mensaje = await screen.findByText(/^No se pudo verificar si se registró\./);
    expect(mensaje.textContent).toContain("No se reenvió");
    expect(altas(pedidos)).toHaveLength(1);
    const aviso = mensaje.closest<HTMLElement>("[tabindex='-1']");
    await waitFor(() => expect(document.activeElement).toBe(aviso));
    const verificar = within(aviso as HTMLElement).getByRole("button", { name: "Verificar y reenviar" });
    expect(verificar.getAttribute("aria-busy")).toBeNull();
  });

  it("REQ-SUC-001: con el alta sin confirmar, «Registrar sin informar» también verifica antes de reenviar", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([() => json({}, 503)], () => json({ sucesos: [suceso()] })));
    await altaSinConfirmar(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const titulo = await screen.findByRole("heading", { level: 2, name: "Suceso registrado" });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    expect(altas(pedidos)).toHaveLength(1);
    expect(pedidos.filter(esVerificacion)).toHaveLength(1);
  });

  it("REQ-SUC-001: si el alta sin confirmar era para informar y la verificación la encuentra, la informa sin reenviar el alta", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([() => json({}, 503)], () => json({ sucesos: [suceso()] })));
    await usuario.click(await altaSinConfirmar(usuario, true));
    const titulo = await screen.findByRole("heading", { name: "Suceso registrado e informado" });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    expect(altas(pedidos)).toHaveLength(1);
    expect(pedidos.filter((p) => p.ruta.endsWith("/informar"))).toEqual([
      { metodo: "POST", ruta: "/api/sucesos/suc-1/informar", cuerpo: { version: 1 } },
    ]);
  });

  it("REQ-SUC-001: mientras verifica, «Verificar y reenviar» conserva el foco, se marca ocupado y lo anuncia", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([() => json({}, 503)], nunca));
    const boton = await altaSinConfirmar(usuario);
    await usuario.click(boton);
    await waitFor(() => expect(boton.getAttribute("aria-busy")).toBe("true"));
    expect(document.activeElement).toBe(boton);
    expect(boton.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Verificando si se registró…").getAttribute("role")).toBe("status");
    await usuario.click(boton);
    expect(pedidos.filter(esVerificacion)).toHaveLength(1);
  });

  /** Como `abrir`, con el reloj monotónico de la pantalla (`performance.now()`) en manos del test. */
  const abrirConMonotonico = (responder: Responder, monotonico: () => number) =>
    montar((cliente) => <AvisoNuevo params={{}} reloj={reloj} cliente={cliente} monotonico={monotonico} />, responder);

  /** El cuerpo JSON de un pedido anotado. */
  const cuerpoDe = (pedido: Pedido | undefined) => (pedido?.cuerpo ?? {}) as Record<string, unknown>;

  /** Los textos que nombra el `aria-describedby` de un elemento, unidos con espacios. */
  const descripcionDe = (elemento: HTMLElement) =>
    (elemento.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");

  it("REQ-SUC-001: la verificación mide con el reloj monotónico el tiempo desde el PRIMER envío de esa alta", async () => {
    const usuario = userEvent.setup();
    let ahora = 1_000;
    const { pedidos } = abrirConMonotonico(
      conAltas([() => json({}, 503)], () => json({ sucesos: [] })),
      () => ahora,
    );
    await altaSinConfirmar(usuario);
    ahora = 61_000;
    await usuario.click(screen.getByRole("button", { name: "Verificar y reenviar" }));
    await waitFor(() => expect(altas(pedidos)).toHaveLength(2));
    const verificar = await screen.findByRole("button", { name: "Verificar y reenviar" });
    await waitFor(() => expect(verificar.getAttribute("aria-busy")).toBeNull());
    ahora = 121_000;
    await usuario.click(screen.getByRole("button", { name: "Verificar y reenviar" }));
    await waitFor(() => expect(pedidos.filter(esVerificacion)).toHaveLength(2));
    expect(pedidos.filter(esVerificacion).map((p) => (p.cuerpo as { transcurridoMs: number }).transcurridoMs)).toEqual([
      60_000, 120_000,
    ]);
  });

  it("REQ-SUC-001: si el reenvío de un formulario cambiado también falla, la próxima verificación mide desde ese reenvío y no desde el primer envío del cuerpo viejo", async () => {
    const usuario = userEvent.setup();
    let ahora = 1_000;
    let verificaciones = 0;
    const { pedidos } = abrirConMonotonico(
      conAltas([() => json({}, 503)], () => {
        // La primera verificación tarda: el reenvío del cuerpo cambiado sale recién a los 70 s.
        if (++verificaciones === 1) ahora = 70_000;
        return json({ sucesos: [] });
      }),
      () => ahora,
    );
    await altaSinConfirmar(usuario);
    await usuario.type(screen.getByRole("textbox", { name: "Tren" }), "2410");
    ahora = 61_000;
    await usuario.click(screen.getByRole("button", { name: "Verificar y reenviar" }));
    await waitFor(() => expect(altas(pedidos)).toHaveLength(2));
    const verificar = await screen.findByRole("button", { name: "Verificar y reenviar" });
    await waitFor(() => expect(verificar.getAttribute("aria-busy")).toBeNull());
    ahora = 121_000;
    await usuario.click(screen.getByRole("button", { name: "Verificar y reenviar" }));
    await waitFor(() => expect(pedidos.filter(esVerificacion)).toHaveLength(2));
    const [primera, segunda] = pedidos.filter(esVerificacion).map(cuerpoDe);
    expect(primera?.transcurridoMs).toBe(60_000);
    // La segunda busca el cuerpo nuevo y su ventana arranca en el reenvío (70 s), no en el primer envío (1 s).
    expect(((segunda?.alta ?? {}) as { tren?: string }).tren).toBe("2410");
    expect(segunda?.transcurridoMs).toBe(51_000);
  });

  it("REQ-SUC-001: si el alta estaba y el formulario cambió después de la falla, muestra la encontrada y avisa que esos cambios no se guardaron, con enlace para editarla", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conAltas([() => json({}, 503)], () => json({ sucesos: [suceso({ id: "suc-8", numero: "LB-2026-0008" })] })),
    );
    await altaSinConfirmar(usuario, true);
    await usuario.clear(screen.getByRole("textbox", { name: "Tren" }));
    await usuario.type(screen.getByRole("textbox", { name: "Tren" }), "2411");
    await usuario.click(screen.getByRole("button", { name: "Verificar y reenviar" }));
    const resultado = await screen.findByRole("region", { name: "Suceso registrado" });
    expect(screen.getByText("Número").nextElementSibling?.textContent).toBe("LB-2026-0008");
    // La verificación busca con el cuerpo que se envió, no con el formulario de ahora.
    const [enviada] = altas(pedidos);
    expect(cuerpoDe(enviada).tren).toBe("2410");
    expect(cuerpoDe(pedidos.find(esVerificacion)).alta).toEqual(enviada?.cuerpo);
    const aviso = within(resultado).getByText(/Los cambios que hiciste después de la falla no se guardaron/);
    const editar = within(aviso.closest("p") as HTMLElement).getByRole("link", {
      name: "Editar el suceso LB-2026-0008",
    });
    expect(editar.getAttribute("href")).toBe("/modulos/sucesos/suc-8");
    // No se reenvía el alta ni se informa un contenido que no es el que quedó en el formulario.
    expect(altas(pedidos)).toHaveLength(1);
    expect(pedidos.filter((p) => p.ruta.endsWith("/informar"))).toEqual([]);
  });

  it("REQ-SUC-001: si el formulario no cambió, el alta encontrada no avisa de cambios perdidos", async () => {
    const usuario = userEvent.setup();
    abrir(conAltas([() => json({}, 503)], () => json({ sucesos: [suceso()] })));
    await usuario.click(await altaSinConfirmar(usuario));
    await screen.findByRole("region", { name: "Suceso registrado" });
    expect(screen.queryByText(/Los cambios que hiciste después de la falla/)).toBeNull();
  });

  it("REQ-SUC-001: si el alta no estaba, reenvía una sola vez el cuerpo ACTUAL del formulario", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([sinRed, () => json(suceso(), 201)], () => json({ sucesos: [] })));
    await altaSinConfirmar(usuario);
    await usuario.type(screen.getByRole("textbox", { name: "Tren" }), "2410");
    await usuario.click(screen.getByRole("button", { name: "Verificar y reenviar" }));
    await screen.findByRole("region", { name: "Suceso registrado" });
    const [primera, segunda] = altas(pedidos);
    expect(altas(pedidos)).toHaveLength(2);
    expect(cuerpoDe(pedidos.find(esVerificacion)).alta).toEqual(primera?.cuerpo);
    expect(cuerpoDe(primera).tren).toBeNull();
    expect(segunda?.cuerpo).toEqual({ ...cuerpoDe(primera), tren: "2410" });
    expect(screen.queryByText(/Los cambios que hiciste después de la falla/)).toBeNull();
  });

  it("REQ-SUC-001: la región del resultado y su título enfocado describen el número y el motivo (aria-describedby)", async () => {
    const usuario = userEvent.setup();
    abrir(conAltas([() => json({}, 503)], () => json({ sucesos: [suceso({ numero: "LB-2026-0008" })] })));
    await usuario.type(await screen.findByRole("textbox", { name: "Tren" }), "2410");
    await usuario.click(await altaSinConfirmar(usuario));
    const resultado = await screen.findByRole("region", { name: "Suceso registrado" });
    const titulo = within(resultado).getByRole("heading", { level: 2, name: "Suceso registrado" });
    await waitFor(() => expect(document.activeElement).toBe(titulo));
    for (const elemento of [resultado, titulo]) {
      const descripcion = descripcionDe(elemento);
      expect(descripcion).toContain("Número LB-2026-0008");
      expect(descripcion).toContain("El alta anterior sí había llegado: no se volvió a enviar.");
    }
  });

  it("REQ-SUC-001: un alta normal también describe su número en la región del resultado", async () => {
    const usuario = userEvent.setup();
    abrir();
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const resultado = await screen.findByRole("region", { name: "Suceso registrado" });
    expect(descripcionDe(resultado)).toContain("Número LB-2026-0007");
  });

  it("REQ-SUC-001: durante el reenvío desde «Verificar y reenviar», el foco queda en el botón y no cae en el body", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(conAltas([() => json({}, 503), nunca], () => json({ sucesos: [] })));
    const boton = await altaSinConfirmar(usuario);
    await usuario.click(boton);
    await waitFor(() => expect(altas(pedidos)).toHaveLength(2));
    expect(boton.isConnected).toBe(true);
    expect(document.activeElement).toBe(boton);
    expect(boton.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status", { name: "Reenviando el alta…" }).textContent).toBe("Reenviando el alta…");
  });

  it("REQ-SUC-001: durante la verificación y el reenvío desde el formulario, el foco va al mensaje de estado, con nombre accesible", async () => {
    const usuario = userEvent.setup();
    let responderVerificacion: (r: Response) => void = () => {};
    const { pedidos } = abrir(
      conAltas(
        [() => json({}, 503), nunca],
        () =>
          new Promise<Response>((resolver) => {
            responderVerificacion = resolver;
          }),
      ),
    );
    await altaSinConfirmar(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const verificando = await screen.findByRole("status", { name: "Verificando si se registró…" });
    await waitFor(() => expect(document.activeElement).toBe(verificando));
    expect(verificando.getAttribute("tabindex")).toBe("-1");
    await act(async () => responderVerificacion(json({ sucesos: [] })));
    await waitFor(() => expect(altas(pedidos)).toHaveLength(2));
    const reenviando = screen.getByRole("status", { name: "Reenviando el alta…" });
    expect(document.activeElement).toBe(reenviando);
  });

  it("REQ-SUC-001: el mensaje del alta sin confirmar que recibe el foco tiene nombre accesible", async () => {
    const usuario = userEvent.setup();
    abrir(conAltas([() => json({}, 503)], () => json({ sucesos: [] })));
    await altaSinConfirmar(usuario);
    const mensaje = screen.getByRole("region", { name: /^No se pudo confirmar si se registró\./ });
    await waitFor(() => expect(document.activeElement).toBe(mensaje));
    expect(within(mensaje).getByRole("button", { name: "Verificar y reenviar" }).textContent).toBe(
      "Verificar y reenviar",
    );
  });

  it("REQ-SUC-001: si la verificación responde un 422, muestra el error junto al campo, deja corregir y el reenvío manda el cuerpo nuevo sin volver a verificar el viejo", async () => {
    const usuario = userEvent.setup();
    const rechazo = {
      title: "La API rechazó el aviso",
      errores: [{ campo: "/alta/km", mensaje: "El km no está en el ramal" }],
    };
    const { pedidos } = abrir(conAltas([sinRed, () => json(suceso(), 201)], () => json(rechazo, 422)));
    await usuario.click(await altaSinConfirmar(usuario));
    // Un 4xx definitivo: el cuerpo enviado no pasa la validación del alta, así que no pudo registrarse.
    expect((await screen.findByRole("alert")).textContent).toBe("No se registró. La API rechazó el aviso.");
    const km = screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement;
    expect(km.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("El km no está en el ramal")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(km));
    expect(screen.queryByRole("button", { name: "Verificar y reenviar" })).toBeNull();
    await usuario.clear(km);
    await usuario.type(km, "13");
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await screen.findByRole("region", { name: "Suceso registrado" });
    expect(pedidos.filter(esVerificacion)).toHaveLength(1);
    const [primera, segunda] = altas(pedidos);
    expect(altas(pedidos)).toHaveLength(2);
    expect(segunda?.cuerpo).toEqual({ ...cuerpoDe(primera), km: 13 });
  });

  for (const [caso, respuesta] of [
    ["un 404 (la ruta no está: un proxy o un despliegue a medias)", () => json({ title: "No encontrado" }, 404)],
    ["un 405", () => json({ title: "Método no permitido" }, 405)],
    ["un 410", () => json({ title: "Ya no está" }, 410)],
    ["un 415", () => json({ title: "Tipo de contenido no soportado" }, 415)],
    ["un 400 sin errores de campo", () => json({ title: "Cuerpo inválido" }, 400)],
    [
      "un 400 sobre transcurridoMs y no sobre el alta",
      () => json({ title: "Cuerpo inválido", errores: [{ campo: "/transcurridoMs", mensaje: "Fuera de rango" }] }, 400),
    ],
  ] as const) {
    it(`REQ-SUC-001: si la verificación responde ${caso}, no dice que no se registró: sigue sin confirmar y no reenvía`, async () => {
      const usuario = userEvent.setup();
      const { pedidos } = abrir(conAltas([sinRed, () => json(suceso(), 201)], respuesta));
      await usuario.click(await altaSinConfirmar(usuario));
      const verificar = await screen.findByRole("region", { name: /^No se pudo verificar si se registró\./ });
      expect(verificar.textContent).toMatch(
        /^No se pudo verificar si se registró\. .+ No se reenvió, para no registrarlo dos veces: probá verificar de nuevo en un momento\. Tus datos siguen acá\./,
      );
      expect(within(verificar).getByRole("button", { name: "Verificar y reenviar" }).textContent).toBe(
        "Verificar y reenviar",
      );
      // Ningún error junto al campo: el atributo no está (aria-invalid solo se pone con error).
      expect((screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement).getAttribute("aria-invalid")).toBe(null);
      // El próximo intento vuelve a verificar el alta anterior: no la reenvía a ciegas (contrato 24.3.1).
      await usuario.click(within(verificar).getByRole("button", { name: "Verificar y reenviar" }));
      await waitFor(() => expect(pedidos.filter(esVerificacion)).toHaveLength(2));
      expect(altas(pedidos)).toHaveLength(1);
    });
  }

  it("REQ-SUC-001: si la verificación responde un 400 con errores de campo del alta, no pudo registrarse: muestra el error junto al campo y el próximo envío no vuelve a verificar", async () => {
    const usuario = userEvent.setup();
    const rechazo = { title: "Cuerpo inválido", errores: [{ campo: "/alta/km", mensaje: "El km pasa el tope" }] };
    const { pedidos } = abrir(conAltas([sinRed, () => json(suceso(), 201)], () => json(rechazo, 400)));
    await usuario.click(await altaSinConfirmar(usuario));
    expect((await screen.findByRole("alert")).textContent).toBe("No se registró. Cuerpo inválido.");
    const km = screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement;
    expect(km.getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("button", { name: "Verificar y reenviar" })).toBeNull();
    await usuario.clear(km);
    await usuario.type(km, "13");
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    await screen.findByRole("region", { name: "Suceso registrado" });
    expect(pedidos.filter(esVerificacion)).toHaveLength(1);
    expect(altas(pedidos)).toHaveLength(2);
  });

  it("REQ-SUC-001: si la persona ya corrigió el formulario y la verificación rechaza el cuerpo viejo, no marca errores del valor que ya no está: reenvía el cuerpo nuevo", async () => {
    const usuario = userEvent.setup();
    const rechazo = {
      title: "La API rechazó el aviso",
      errores: [{ campo: "/alta/km", mensaje: "El km no está en el ramal" }],
    };
    const { pedidos } = abrir(conAltas([sinRed, () => json(suceso(), 201)], () => json(rechazo, 422)));
    await altaSinConfirmar(usuario);
    const km = screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement;
    await usuario.clear(km);
    await usuario.type(km, "13");
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    // Con un solo clic llega al resultado: no se frenó a marcar el km viejo, reenvió el nuevo.
    await screen.findByRole("region", { name: "Suceso registrado" });
    expect(pedidos.filter(esVerificacion)).toHaveLength(1);
    const [primera, segunda] = altas(pedidos);
    expect(altas(pedidos)).toHaveLength(2);
    expect(segunda?.cuerpo).toEqual({ ...cuerpoDe(primera), km: 13 });
  });
});

describe("aviso nuevo: la validación de la pantalla lleva los topes del esquema del alta (T1-327)", () => {
  /** Registra sin informar y devuelve las altas que llegaron a la API. */
  async function registrar(usuario: ReturnType<typeof userEvent.setup>, pedidos: Pedido[]) {
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    return pedidos.filter((p) => p.metodo === "POST" && p.ruta === "/api/sucesos");
  }

  for (const [caso, campo, valor] of [
    ["un km por encima de 999 999,999", "Km", "999999,9995"],
    ["unos metros de vía por encima de 99 999 999,9", "Metros de vía dañada", "100000000"],
  ] as const) {
    it(`REQ-SUC-001: validarAviso rechaza ${caso}, como el esquema del alta, sin mandarlo a la API`, async () => {
      const usuario = userEvent.setup();
      const { pedidos } = abrir();
      await completarLoMinimo(usuario);
      const control = screen.getByRole("textbox", { name: campo }) as HTMLInputElement;
      await usuario.clear(control);
      await usuario.type(control, valor);
      expect(await registrar(usuario, pedidos)).toHaveLength(0);
      expect(control.getAttribute("aria-invalid")).toBe("true");
      expect(document.activeElement).toBe(control);
    });
  }

  it("REQ-SUC-001: en el borde de los topes del esquema, validarAviso deja registrar", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir();
    await completarLoMinimo(usuario);
    const km = screen.getByRole("textbox", { name: "Km" });
    await usuario.clear(km);
    await usuario.type(km, "999999,999");
    await usuario.type(screen.getByRole("textbox", { name: "Metros de vía dañada" }), "99999999,9");
    const enviadas = await registrar(usuario, pedidos);
    await screen.findByRole("region", { name: "Suceso registrado" });
    expect(enviadas).toHaveLength(1);
    const cuerpo = enviadas[0]?.cuerpo as { km: number; danosViaM: number };
    expect([cuerpo.km, cuerpo.danosViaM]).toEqual([999_999.999, 99_999_999.9]);
  });
});

describe("aviso nuevo: los «Ahora» por su campo, el 409 y un solo anuncio (T1-327)", () => {
  it("REQ-SUC-001: el primer «Ahora» se nombra por su campo y su nombre empieza por el texto visible (WCAG 2.5.3)", async () => {
    const usuario = userEvent.setup();
    abrir();
    await formulario();
    const boton = screen.getByRole("button", { name: "Ahora en la hora del suceso" });
    expect(boton.textContent).toBe("Ahora");
    expect(boton.getAttribute("aria-label")?.startsWith(boton.textContent ?? "")).toBe(true);
    const conocimiento = screen.getByRole("button", { name: "Ahora en la hora de conocimiento" });
    expect(conocimiento.getAttribute("aria-label")?.startsWith(conocimiento.textContent ?? "")).toBe(true);
    await usuario.click(boton);
    expect((screen.getByLabelText("Fecha y hora del suceso") as HTMLInputElement).value).toBe("2026-11-27T10:30");
  });

  it("REQ-SUC-001: tras un 409, si la relectura trae la misma versión, «Reintentar» no vuelve a informar y muestra el conflicto", async () => {
    const usuario = userEvent.setup();
    const { pedidos } = abrir(
      conRed((pedido) => {
        if (pedido.ruta.endsWith("/informar")) return json({ title: "Otra persona lo cambió" }, 409);
        if (pedido.metodo === "GET") return json(suceso());
        return json(suceso(), 201);
      }),
    );
    await completarLoMinimo(usuario);
    await completarLosOnce(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
    const aviso = await screen.findByRole("region", { name: "No pasó a informado" });
    await usuario.click(within(aviso).getByRole("button", { name: "Reintentar" }));
    const conflicto = await screen.findByText(/La API rechazó la versión 1 del suceso LB-2026-0007/);
    expect(pedidos.filter((p) => p.ruta.endsWith("/informar"))).toHaveLength(1);
    expect(pedidos.filter((p) => p.metodo === "GET" && p.ruta === "/api/sucesos/suc-1")).toHaveLength(1);
    const region = screen.getByRole("region", { name: "No pasó a informado" });
    expect(region.contains(conflicto)).toBe(true);
    expect(within(region).queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(within(region).getByRole("link", { name: "Ver el suceso" }).getAttribute("href")).toBe(
      "/modulos/sucesos/suc-1",
    );
    await waitFor(() => expect(document.activeElement).toBe(region));
  });

  for (const [caso, respuesta, nombre] of [
    ["409", () => json({ title: "Otra persona lo cambió" }, 409), "No pasó a informado"],
    ["503", () => json({}, 503), "No se pudo confirmar si pasó a informado"],
  ] as const) {
    it(`REQ-SUC-001: cuando el informe falla (${caso}), el aviso recibe el foco y se lee por él, sin role=alert`, async () => {
      const usuario = userEvent.setup();
      abrir(conRed((pedido) => (pedido.ruta.endsWith("/informar") ? respuesta() : json(suceso(), 201))));
      await completarLoMinimo(usuario);
      await completarLosOnce(usuario);
      await usuario.click(screen.getByRole("button", { name: "Registrar e informar" }));
      const aviso = await screen.findByRole("region", { name: nombre });
      await waitFor(() => expect(document.activeElement).toBe(aviso));
      expect(aviso.textContent).toContain("Quedó registrado con el número LB-2026-0007");
      expect(screen.queryAllByRole("alert")).toHaveLength(0);
    });
  }

  it("REQ-SUC-001: el mensaje del alta que recibe el foco no es role=alert, y el que no lo recibe sí", async () => {
    const usuario = userEvent.setup();
    abrir(conRed(() => json({ title: "La API no aceptó el aviso" }, 422)));
    await completarLoMinimo(usuario);
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    const mensaje = await screen.findByText("No se registró. La API no aceptó el aviso.");
    const aviso = mensaje.closest<HTMLElement>("[tabindex='-1']");
    await waitFor(() => expect(document.activeElement).toBe(aviso));
    expect(screen.queryByRole("alert")).toBeNull();
    await usuario.clear(screen.getByRole("textbox", { name: "Km" }));
    await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
    expect(screen.getByRole("alert").textContent).toBe("Falta corregir 1 dato antes de registrar.");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Km" }));
  });
});
