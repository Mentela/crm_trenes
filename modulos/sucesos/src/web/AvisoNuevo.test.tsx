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

describe("aviso nuevo: foco, anuncios y errores ligados (WCAG 2.2 AA, T1-105)", () => {
  const fallas: { caso: string; responder: Responder; mensaje: string }[] = [
    { caso: "401", responder: () => json({ title: "Sin sesión" }, 401), mensaje: "Tu sesión venció." },
    {
      caso: "403",
      responder: () => json({ title: "Prohibido" }, 403),
      mensaje: "Tu rol no permite registrar sucesos.",
    },
    { caso: "503", responder: () => json({}, 503), mensaje: "El servidor no respondió." },
    {
      caso: "sin red",
      responder: () => Promise.reject(new TypeError("Failed to fetch")),
      mensaje: "El servidor no respondió.",
    },
  ];
  for (const { caso, responder, mensaje } of fallas) {
    it(`REQ-SUC-001: si el alta falla (${caso}), el mensaje se anuncia y el foco va a él (WCAG 2.4.3)`, async () => {
      const usuario = userEvent.setup();
      abrir(conRed(responder));
      await completarLoMinimo(usuario);
      await usuario.click(screen.getByRole("button", { name: "Registrar sin informar" }));
      const alerta = await screen.findByRole("alert");
      expect(alerta.textContent).toContain(mensaje);
      await waitFor(() => expect(document.activeElement).toBe(alerta));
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
    expect(screen.getAllByRole("button", { name: "Ahora" })).toHaveLength(1);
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
    return screen.findByRole("alert");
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
    const nueva = screen.getByRole("alert");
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
    return screen.findByRole("alert");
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

  it("REQ-SUC-001: tras un reintento, el aviso enfocado tiene nombre accesible y hay un solo role=alert, que no es el destino del foco", async () => {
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
    expect(screen.getAllByRole("alert")).toHaveLength(1);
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
    const alerta = await screen.findByRole("alert");
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    boton.focus();
    red.romper();
    await refetchFallido(consultas, pedidos);
    expect(screen.queryByText("No pudimos traer los ramales")).toBeNull();
    expect(screen.getByRole("alert")).toBe(alerta);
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
    const alerta = await screen.findByRole("alert");
    const boton = within(alerta).getByRole("button", { name: "Reintentar" });
    boton.focus();
    red.vaciar();
    await refetchSinLineas(consultas, pedidos);
    expect(screen.queryByText("No hay ramales en tu alcance")).toBeNull();
    expect(screen.getByRole("alert")).toBe(alerta);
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
