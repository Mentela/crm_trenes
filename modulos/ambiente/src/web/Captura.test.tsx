// @vitest-environment jsdom
import type { ColaSinConexion } from "@crm/ui";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jpegConExif, jpegSinExif } from "../pruebas.test-utils.ts";
import { CapturaDePasivo, CapturaDePunto, type Dispositivo } from "./Captura.tsx";
import { aBase64, RUTA_DE_PASIVOS, RUTA_DE_PUNTOS } from "./modelo.ts";
import {
  CUADRILLA,
  conConexion,
  json,
  montar,
  nuevaCola,
  type Responder,
  sinRed,
  TODO,
} from "./pruebas.test-utils.tsx";

/** La hora del teléfono cuando se sacó la foto; el envío pasa días después. */
const SACADA = Date.parse("2026-11-26T10:00:00Z");
const AHORA = new Date("2026-11-27T13:30:00Z");

const dispositivo: Dispositivo = { posicion: async () => ({ lat: -26.75, lon: -65.2 }), ahora: () => AHORA };

const foto = (nombre = "IMG_0001.jpg", bytes: Uint8Array = jpegSinExif()) =>
  new File([bytes as Uint8Array<ArrayBuffer>], nombre, { type: "image/jpeg", lastModified: SACADA });

const sinPedidos: Responder = () => json({ puntos: [], pasivos: [], siguiente: null });

const capturarPunto = (responder: Responder = sinPedidos, opciones?: Parameters<typeof montar>[2]) =>
  montar((cola) => <CapturaDePunto params={{}} cola={cola} dispositivo={dispositivo} />, responder, opciones);

async function completarPunto(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.type(screen.getByRole("textbox", { name: "Ramal" }), "c3");
  await usuario.type(screen.getByRole("textbox", { name: "Km" }), "12,4");
  await usuario.type(screen.getByRole("textbox", { name: "Descripción" }), "Banquina con residuos de balasto");
  await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
  await screen.findByRole("img", { name: "Foto 1: IMG_0001.jpg" });
}

const entradas = (cola: ColaSinConexion) => cola.entradasDe(CUADRILLA);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("captura de campo de un punto de la línea de base", () => {
  it("REQ-AMB-001: título, pestañas, grupos y campos con sus nombres accesibles", async () => {
    capturarPunto();
    expect(screen.getByRole("heading", { level: 1, name: "Capturar punto" })).toBeTruthy();
    const pestanas = screen.getByRole("navigation", { name: "Secciones de campo" });
    expect(within(pestanas).getByRole("link", { name: "Capturar punto" }).getAttribute("aria-current")).toBe("page");
    const ubicacion = screen.getByRole("group", { name: "Ubicación" });
    expect(within(ubicacion).getByRole("combobox", { name: "Línea" })).toBeTruthy();
    expect(within(ubicacion).getByRole("textbox", { name: "Ramal" })).toBeTruthy();
    expect(within(ubicacion).getByRole("textbox", { name: "Km" })).toBeTruthy();
    expect((within(ubicacion).getByLabelText("Relevado el") as HTMLInputElement).value).toBe("2026-11-27");
    expect(screen.getByRole("group", { name: "Fotos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar punto" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Nada pendiente de envío" })).toBeTruthy();
  });

  it("REQ-AMB-001: se recorre con el teclado en el orden en que se completa", async () => {
    const usuario = userEvent.setup();
    capturarPunto();
    screen.getByRole("combobox", { name: "Línea" }).focus();
    const orden: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      await usuario.tab();
      const activo = document.activeElement as HTMLElement;
      orden.push(activo.getAttribute("name") ?? activo.textContent);
    }
    expect(orden).toEqual(["ramal", "km", "relevadoEl", "descripcion", "fotos", "Guardar punto"]);
  });

  it("REQ-AMB-001: sin completar, dice qué falta junto a cada campo y lleva el foco al primero", async () => {
    const usuario = userEvent.setup();
    const { escrituras } = capturarPunto();
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    expect(screen.getByRole("alert").textContent).toBe("Faltan corregir 4 datos antes de guardar.");
    const ramal = screen.getByRole("textbox", { name: "Ramal" });
    expect(document.activeElement).toBe(ramal);
    expect(ramal.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Km" }).getAttribute("aria-describedby")).toMatch(/-error/);
    expect(screen.getByText("Sumá al menos una foto: sin foto no entra a la línea de base.")).toBeTruthy();
    expect(escrituras()).toEqual([]);
  });

  it("REQ-AMB-001: cada foto muestra la hora y la posición con que va a quedar, del archivo o del teléfono", async () => {
    const usuario = userEvent.setup();
    capturarPunto();
    const conExif = jpegConExif({ fechaHora: "2026:11:20 09:15:00", posicion: { lat: -26.7, lon: -65.3 } });
    await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), [foto("exif.jpg", conExif), foto()]);
    const lista = await screen.findByRole("list", { name: "Fotos adjuntas" });
    const [primera, segunda] = within(lista).getAllByRole("listitem");
    expect(primera?.textContent).toContain("Tomada el 20/11 09:15 · hora de la foto");
    expect(primera?.textContent).toContain("posición de la foto");
    expect(segunda?.textContent).toContain("Tomada el 26/11 07:00 · hora del teléfono");
    expect(segunda?.textContent).toContain("-26,75000; -65,20000 · posición del teléfono");
    await usuario.click(screen.getByRole("button", { name: "Quitar exif.jpg" }));
    expect(within(lista).getAllByRole("listitem")).toHaveLength(1);
  });

  it("REQ-AMB-001: un archivo que no es JPEG ni PNG no se previsualiza y no deja guardar", async () => {
    const usuario = userEvent.setup({ applyAccept: false });
    capturarPunto();
    const gif = new File([new Uint8Array([0x47, 0x49, 0x46])], "plano.gif", {
      type: "image/gif",
      lastModified: SACADA,
    });
    await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), gif);
    const lista = await screen.findByRole("list", { name: "Fotos adjuntas" });
    expect(within(lista).queryByRole("img")).toBeNull();
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    expect(screen.getByText("plano.gif: tiene que ser una foto JPEG o PNG.")).toBeTruthy();
  });

  it("REQ-AMB-001: sin conexión, queda en la cola como pendiente con la hora y la posición de la captura", async () => {
    conConexion(false);
    const usuario = userEvent.setup();
    const { cola, escrituras } = capturarPunto();
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));

    expect(await screen.findByText(/Sin conexión: quedó guardado en el teléfono como pendiente/)).toBeTruthy();
    const pendientes = await screen.findByRole("list", { name: "Registros guardados en el teléfono" });
    const item = within(pendientes).getByRole("listitem");
    expect(item.textContent).toContain("Punto en el ramal c3, km 12,400");
    expect(item.textContent).toContain("Pendiente de envío");
    expect(escrituras()).toEqual([]);

    const [entrada] = await entradas(cola);
    expect(entrada?.ruta).toBe(RUTA_DE_PUNTOS);
    expect(JSON.parse(entrada?.cuerpo ?? "{}").fotos[0].dispositivo).toEqual({
      tomadaEn: new Date(SACADA).toISOString(),
      posicion: { lat: -26.75, lon: -65.2 },
    });
    // El formulario queda listo para el próximo, en el mismo ramal.
    expect((screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement).value).toBe("");
    expect((screen.getByRole("textbox", { name: "Ramal" }) as HTMLInputElement).value).toBe("c3");
  });

  it("REQ-AMB-001: al volver la conexión se envía una sola vez, con su clave de idempotencia y la hora de captura", async () => {
    conConexion(false);
    const usuario = userEvent.setup();
    const { cola, escrituras } = capturarPunto(({ metodo }) =>
      metodo === "POST" ? json({ id: "pt_1" }, 201) : json({}),
    );
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    await screen.findByRole("list", { name: "Registros guardados en el teléfono" });
    const [entrada] = await entradas(cola);

    conConexion(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(await screen.findByRole("heading", { name: "Nada pendiente de envío" })).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(async () => expect(await entradas(cola)).toEqual([]));

    expect(escrituras()).toHaveLength(1);
    const [envio] = escrituras();
    expect(envio?.url.pathname).toBe(RUTA_DE_PUNTOS);
    expect(envio?.encabezados.get("idempotency-key")).toBe(entrada?.clave);
    const cuerpo = envio?.cuerpo as { fotos: { dispositivo: { tomadaEn: string } }[] } | undefined;
    expect(cuerpo?.fotos[0]?.dispositivo.tomadaEn).toBe(new Date(SACADA).toISOString());
  });

  it("REQ-AMB-001: un rechazo de la API al enviar se muestra junto al registro y se puede descartar", async () => {
    conConexion(false);
    const usuario = userEvent.setup();
    const { cola } = capturarPunto(({ metodo }) =>
      metodo === "POST"
        ? json({ title: "El punto no cumple con la línea de base", detail: "km: el km no está en el ramal c3" }, 422)
        : json({}),
    );
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    await screen.findByRole("list", { name: "Registros guardados en el teléfono" });

    conConexion(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    const rechazado = await screen.findByText("Rechazado");
    const item = rechazado.closest("li") as HTMLElement;
    expect(item.textContent).toContain("Punto en el ramal c3, km 12,400");
    expect(item.textContent).toContain("La API lo rechazó (422): km: el km no está en el ramal c3");

    await usuario.click(within(item).getByRole("button", { name: "Descartar «Punto en el ramal c3, km 12,400»" }));
    expect(await screen.findByRole("heading", { name: "Nada pendiente de envío" })).toBeTruthy();
    expect(await entradas(cola)).toEqual([]);
  });

  it("REQ-AMB-001: con conexión se registra en el momento y el formulario queda para el próximo", async () => {
    const usuario = userEvent.setup();
    const { escrituras, cola } = capturarPunto(({ metodo }) =>
      metodo === "POST" ? json({ id: "pt_1" }, 201) : json({}),
    );
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    expect(await screen.findByText("Punto registrado en la línea de base.")).toBeTruthy();
    expect(escrituras()).toHaveLength(1);
    expect(escrituras()[0]?.encabezados.get("idempotency-key")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Fotos adjuntas" })).toBeNull();
    expect(await entradas(cola)).toEqual([]);
  });

  it("REQ-AMB-001: si la API rechaza el alta en línea, la falta queda junto al campo y lo escrito no se pierde", async () => {
    const usuario = userEvent.setup();
    capturarPunto(({ metodo }) =>
      metodo === "POST"
        ? json(
            {
              title: "El punto no cumple con la línea de base",
              errores: [{ campo: "km", mensaje: "El km no está en el ramal c3" }],
            },
            422,
          )
        : json({}),
    );
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "No se guardó. El punto no cumple con la línea de base",
    );
    const km = screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement;
    expect(km.value).toBe("12,4");
    expect(document.activeElement).toBe(km);
    expect(screen.getByText("El km no está en el ramal c3")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Foto 1: IMG_0001.jpg" })).toBeTruthy();
  });

  it("REQ-AMB-001: si el servidor falla en línea, lo dice y conserva lo escrito", async () => {
    const usuario = userEvent.setup();
    capturarPunto(({ metodo }) => (metodo === "POST" ? json({ title: "Error" }, 503) : json({})));
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "No se guardó. El servidor no respondió. Probá de nuevo en un momento. Tus datos siguen acá.",
    );
    expect((screen.getByRole("textbox", { name: "Km" }) as HTMLInputElement).value).toBe("12,4");
  });

  it("REQ-AMB-001: si la señal se corta en el envío, también queda pendiente", async () => {
    const usuario = userEvent.setup();
    const { cola } = capturarPunto(({ metodo }) => (metodo === "POST" ? sinRed() : json({})));
    await completarPunto(usuario);
    await usuario.click(screen.getByRole("button", { name: "Guardar punto" }));
    expect(await screen.findByText(/Sin conexión: quedó guardado/)).toBeTruthy();
    expect(await entradas(cola)).toHaveLength(1);
  });

  it("REQ-AMB-001: solo ofrece las líneas y los ramales del alcance del usuario", async () => {
    capturarPunto(sinPedidos, { permitido: { lineas: ["belgrano"], ramales: ["c3", "c14"] } });
    const linea = screen.getByRole("combobox", { name: "Línea" });
    expect(
      within(linea)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Belgrano"]);
    const ramal = screen.getByRole("combobox", { name: "Ramal" });
    expect(
      within(ramal)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Elegí el ramal", "Ramal c3", "Ramal c14"]);
  });

  it("sin líneas asignadas, no ofrece el formulario y dice qué hacer", () => {
    capturarPunto(sinPedidos, { permitido: { lineas: [], ramales: [] } });
    expect(screen.getByRole("heading", { name: "No hay dónde relevar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar punto" })).toBeNull();
  });
});

describe("captura de campo de un pasivo de la línea de base", () => {
  const capturarPasivo = (responder: Responder = sinPedidos) =>
    montar((cola) => <CapturaDePasivo params={{}} cola={cola} dispositivo={dispositivo} />, responder);

  it("REQ-AMB-002: con «Otro» exige descripción y sin conexión deja el pasivo pendiente", async () => {
    conConexion(false);
    const usuario = userEvent.setup();
    const { cola } = capturarPasivo();
    expect(screen.getByRole("heading", { level: 1, name: "Capturar pasivo" })).toBeTruthy();
    await usuario.type(screen.getByRole("textbox", { name: "Ramal" }), "c3");
    await usuario.type(screen.getByRole("textbox", { name: "Km de inicio" }), "12,4");
    await usuario.type(screen.getByRole("textbox", { name: "Km de fin" }), "12,65");
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Tipo" }), "Otro");
    await usuario.type(screen.getByRole("textbox", { name: "Extensión estimada (m)" }), "250");
    await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
    await screen.findByRole("img", { name: "Foto 1: IMG_0001.jpg" });
    await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));

    const descripcion = screen.getByRole("textbox", { name: "Descripción (obligatoria con el tipo «Otro»)" });
    expect(document.activeElement).toBe(descripcion);
    expect(screen.getByText("Con el tipo «Otro», describí el pasivo.")).toBeTruthy();

    await usuario.type(descripcion, "Acopio de durmientes de quebracho");
    await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
    expect(await screen.findByText("Pasivo (otro) en el ramal c3, km 12,400 a 12,650")).toBeTruthy();
    const [entrada] = await entradas(cola);
    expect(entrada?.ruta).toBe(RUTA_DE_PASIVOS);
    expect(JSON.parse(entrada?.cuerpo ?? "{}")).toMatchObject({
      linea: "belgrano",
      ramal: "c3",
      kmInicio: 12.4,
      kmFin: 12.65,
      tipo: "otro",
      descripcion: "Acopio de durmientes de quebracho",
      extensionEstimadaM: 250,
      relevadoEl: "2026-11-27",
    });
  });
});

describe("un número que no entra en su columna (T1-683)", () => {
  const LIMITES = "Con dos decimales como máximo, como 12,35, y hasta 9.999.999.999,99 metros";
  const capturarPasivo = (responder: Responder = sinPedidos, opciones?: Parameters<typeof montar>[2]) =>
    montar((cola) => <CapturaDePasivo params={{}} cola={cola} dispositivo={dispositivo} />, responder, opciones);
  const campoDeExtension = () => screen.getByRole("textbox", { name: "Extensión estimada (m)" }) as HTMLInputElement;

  /** Un pasivo cargado antes de T1-683, que la API de ahora rechaza por sus decimales. */
  async function conUnRechazado() {
    const cola = nuevaCola();
    const contenido = aBase64(jpegSinExif());
    const cuerpo = {
      linea: "belgrano",
      ramal: "c3",
      kmInicio: 12.4,
      kmFin: 12.65,
      tipo: "basural",
      descripcion: null,
      extensionEstimadaM: 12.345,
      relevadoEl: "2026-11-20",
      fotos: [
        {
          tipo: "image/jpeg",
          contenido,
          dispositivo: { tomadaEn: "2026-11-20T13:00:00.000Z", posicion: { lat: -26.7, lon: -65.3 } },
        },
      ],
    };
    const { clave } = await cola.encolar(
      { ruta: RUTA_DE_PASIVOS, metodo: "POST", cuerpo, descripcion: "Pasivo viejo", sinConexion: true },
      CUADRILLA,
    );
    const pedir = async () => json({ detail: `extensionEstimadaM: ${LIMITES}` }, 422);
    await cola.enviarPendientes({ usuario: () => CUADRILLA, pedir });
    return { cola, clave, cuerpo };
  }

  afterEach(() => history.replaceState(null, "", "/"));

  it("REQ-AMB-002: lo dice junto al campo, no encola ni manda nada, y corregido sale", async () => {
    const usuario = userEvent.setup();
    const { cola, escrituras } = capturarPasivo(({ metodo }) => (metodo === "POST" ? json({}, 201) : json({})));
    await usuario.type(screen.getByRole("textbox", { name: "Ramal" }), "c3");
    await usuario.type(screen.getByRole("textbox", { name: "Km de inicio" }), "12,4");
    await usuario.type(screen.getByRole("textbox", { name: "Km de fin" }), "12,65");
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Tipo" }), "Basural");
    await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
    await screen.findByRole("img", { name: "Foto 1: IMG_0001.jpg" });
    for (const texto of ["0,004", "12345678901"]) {
      await usuario.clear(campoDeExtension());
      await usuario.type(campoDeExtension(), texto);
      await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
      const error = screen.getByText(`${LIMITES}.`).closest("[id]") as HTMLElement;
      expect(campoDeExtension().getAttribute("aria-describedby")).toContain(error.id);
      expect(campoDeExtension().getAttribute("aria-invalid")).toBe("true");
      expect(document.activeElement).toBe(campoDeExtension());
      // Lo escrito no se redondea ni se borra.
      expect(campoDeExtension().value).toBe(texto);
    }
    expect(escrituras()).toEqual([]);
    expect(await entradas(cola)).toEqual([]);
    await usuario.clear(campoDeExtension());
    await usuario.type(campoDeExtension(), "0,01");
    await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
    expect(await screen.findByText("Pasivo registrado en la línea de base.")).toBeTruthy();
    expect(escrituras()[0]?.cuerpo).toMatchObject({ extensionEstimadaM: 0.01 });
  });

  it("REQ-AMB-002: un rechazado se ve con su motivo y se abre para corregirlo", async () => {
    const { cola, clave } = await conUnRechazado();
    capturarPasivo(sinPedidos, { cola });
    const item = (await screen.findByText("Rechazado")).closest("li") as HTMLElement;
    expect(item.textContent).toContain(`La API lo rechazó (422): Extensión estimada: ${LIMITES}`);
    const corregir = within(item).getByRole("link", { name: "Corregir «Pasivo viejo»" });
    expect(corregir.getAttribute("href")).toBe(`/modulos/ambiente/campo/pasivo?corregir=${clave}`);
  });

  it.each([true, false])(
    "REQ-AMB-002: corregir conserva los datos y las fotos con su fecha, y al guardar reemplaza al rechazado (con señal: %s)",
    async (conSenal) => {
      const { cola, clave, cuerpo } = await conUnRechazado();
      history.replaceState(null, "", `/modulos/ambiente/campo/pasivo?corregir=${clave}`);
      conConexion(conSenal);
      const usuario = userEvent.setup();
      const { escrituras } = capturarPasivo(({ metodo }) => (metodo === "POST" ? json({}, 201) : json({})), { cola });
      expect(await screen.findByText(/Estás corrigiendo «Pasivo viejo»/)).toBeTruthy();
      expect(campoDeExtension().value).toBe("12,345");
      expect(screen.getByText(`${LIMITES}.`)).toBeTruthy();
      expect(screen.getByRole("list", { name: "Fotos adjuntas" }).textContent).toContain("Tomada el 20/11 10:00");

      await usuario.clear(campoDeExtension());
      await usuario.type(campoDeExtension(), "12,35");
      await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
      await screen.findByText(conSenal ? "Pasivo registrado en la línea de base." : /Sin conexión: quedó guardado/);
      expect(screen.queryByText(/Estás corrigiendo/)).toBeNull();
      expect(location.search).toBe("");
      const quedan = await entradas(cola);
      expect(quedan.map((e) => e.estado)).toEqual(conSenal ? [] : ["pendiente"]);
      const enviado = conSenal ? escrituras()[0]?.cuerpo : JSON.parse(quedan[0]?.cuerpo ?? "{}");
      expect(enviado).toEqual({ ...cuerpo, extensionEstimadaM: 12.35 });
      // Es otro envío: lleva otra clave.
      const nueva = conSenal ? escrituras()[0]?.encabezados.get("idempotency-key") : quedan[0]?.clave;
      expect(nueva).toBeTruthy();
      expect(nueva).not.toBe(clave);
    },
  );

  it("REQ-AMB-002: si el corregido no se guarda, el rechazado sigue en la lista", async () => {
    const { cola, clave } = await conUnRechazado();
    history.replaceState(null, "", `/modulos/ambiente/campo/pasivo?corregir=${clave}`);
    const usuario = userEvent.setup();
    capturarPasivo(({ metodo }) => (metodo === "POST" ? json({ title: "Error" }, 503) : json({})), { cola });
    await screen.findByText(/Estás corrigiendo «Pasivo viejo»/);
    await usuario.clear(campoDeExtension());
    await usuario.type(campoDeExtension(), "12,35");
    await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Tus datos siguen acá.");
    expect((await entradas(cola)).map((e) => [e.clave, e.estado])).toEqual([[clave, "rechazado"]]);
    expect(screen.getByText(/Estás corrigiendo/)).toBeTruthy();
  });

  it("REQ-AMB-002: después de guardar el corregido, la captura siguiente vuelve a la fecha de hoy", async () => {
    const { cola, clave, cuerpo } = await conUnRechazado();
    history.replaceState(null, "", `/modulos/ambiente/campo/pasivo?corregir=${clave}`);
    const usuario = userEvent.setup();
    const { escrituras } = capturarPasivo(({ metodo }) => (metodo === "POST" ? json({}, 201) : json({})), { cola });
    await screen.findByText(/Estás corrigiendo «Pasivo viejo»/);
    const fecha = screen.getByLabelText("Relevado el") as HTMLInputElement;
    expect(fecha.value).toBe("2026-11-20");
    await usuario.clear(campoDeExtension());
    await usuario.type(campoDeExtension(), "12,35");
    await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
    await screen.findByText("Pasivo registrado en la línea de base.");
    // El corregido sale con su fecha; la de hoy es para lo que se cargue después.
    expect(escrituras()[0]?.cuerpo).toMatchObject({ relevadoEl: cuerpo.relevadoEl });
    expect(fecha.value).toBe("2026-11-27");
  });

  describe("«Corregir» con una captura sin guardar", () => {
    const CON_FOTOS =
      "Hay una captura sin guardar. Si abrís «Pasivo viejo», se pierden los datos y las fotos que cargaste, y al sacarlas de nuevo cambia su hora. ¿Abrirlo igual?";
    const SOLO_DATOS =
      "Hay una captura sin guardar. Si abrís «Pasivo viejo», se pierden los datos que cargaste. ¿Abrirlo igual?";

    /** Cómo contesta la persona, y si el navegador llega a seguir el enlace (jsdom no navega). */
    function alPreguntar(respuesta: boolean) {
      const confirmar = vi.fn((_pregunta?: string) => respuesta);
      vi.stubGlobal("confirm", confirmar);
      const abiertos: string[] = [];
      const seguir = (e: MouseEvent) => {
        const enlace = (e.target as Element).closest("a");
        if (!enlace) return;
        if (!e.defaultPrevented) abiertos.push(enlace.getAttribute("href") ?? "");
        e.preventDefault();
      };
      document.addEventListener("click", seguir);
      soltar = () => document.removeEventListener("click", seguir);
      return { confirmar, abiertos };
    }
    let soltar = () => {};
    afterEach(() => soltar());

    const enlace = () => screen.findByRole("link", { name: "Corregir «Pasivo viejo»" });

    it("REQ-AMB-002: con fotos pregunta antes de abrirlo y, si dice que no, sigue todo cargado", async () => {
      const { cola } = await conUnRechazado();
      const { confirmar, abiertos } = alPreguntar(false);
      const usuario = userEvent.setup();
      capturarPasivo(sinPedidos, { cola });
      await usuario.type(screen.getByRole("textbox", { name: "Km de inicio" }), "7,5");
      await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
      await screen.findByRole("img", { name: "Foto 1: IMG_0001.jpg" });
      // Con el teclado, como con el dedo: el foco queda en el enlace.
      (await enlace()).focus();
      await usuario.keyboard("{Enter}");
      expect(confirmar.mock.calls).toEqual([[CON_FOTOS]]);
      expect(abiertos).toEqual([]);
      expect(document.activeElement).toBe(await enlace());
      expect((screen.getByRole("textbox", { name: "Km de inicio" }) as HTMLInputElement).value).toBe("7,5");
      expect(screen.getByRole("img", { name: "Foto 1: IMG_0001.jpg" })).toBeTruthy();
    });

    it("REQ-AMB-002: si acepta, lo abre", async () => {
      const { cola, clave } = await conUnRechazado();
      const { confirmar, abiertos } = alPreguntar(true);
      const usuario = userEvent.setup();
      capturarPasivo(sinPedidos, { cola });
      await usuario.type(
        screen.getByRole("textbox", { name: "Descripción (obligatoria con el tipo «Otro»)" }),
        "Basural",
      );
      await usuario.click(await enlace());
      expect(confirmar.mock.calls).toEqual([[SOLO_DATOS]]);
      expect(abiertos).toEqual([`/modulos/ambiente/campo/pasivo?corregir=${clave}`]);
    });

    it("REQ-AMB-002: mientras se leen las fotos ya hay algo que perder", async () => {
      const { cola } = await conUnRechazado();
      const { confirmar, abiertos } = alPreguntar(false);
      const usuario = userEvent.setup();
      const sinPosicionTodavia: Dispositivo = { ...dispositivo, posicion: () => new Promise(() => {}) };
      montar((c) => <CapturaDePasivo params={{}} cola={c} dispositivo={sinPosicionTodavia} />, sinPedidos, { cola });
      await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
      await screen.findByText(/Leyendo las fotos/);
      await usuario.click(await enlace());
      expect(confirmar.mock.calls).toEqual([[CON_FOTOS]]);
      expect(abiertos).toEqual([]);
    });

    it("REQ-AMB-002: sin nada cargado, o si lo borró, lo abre sin preguntar", async () => {
      const { cola } = await conUnRechazado();
      const { confirmar, abiertos } = alPreguntar(false);
      const usuario = userEvent.setup();
      capturarPasivo(sinPedidos, { cola });
      await usuario.click(await enlace());
      await usuario.type(screen.getByRole("textbox", { name: "Km de inicio" }), "7");
      await usuario.clear(screen.getByRole("textbox", { name: "Km de inicio" }));
      await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
      await usuario.click(await screen.findByRole("button", { name: "Quitar IMG_0001.jpg" }));
      await usuario.click(await enlace());
      expect(confirmar).not.toHaveBeenCalled();
      expect(abiertos).toHaveLength(2);
    });

    it("REQ-AMB-002: al corregir otro pregunta solo si cambió algo; recién guardada una captura, no pregunta", async () => {
      const { cola, clave } = await conUnRechazado();
      const { clave: otra } = await cola.encolar(
        {
          ruta: RUTA_DE_PASIVOS,
          metodo: "POST",
          cuerpo: JSON.parse((await entradas(cola))[0]?.cuerpo ?? "{}"),
          descripcion: "El otro",
          sinConexion: true,
        },
        CUADRILLA,
      );
      await cola.enviarPendientes({ usuario: () => CUADRILLA, pedir: async () => json({ detail: "No" }, 422) });
      history.replaceState(null, "", `/modulos/ambiente/campo/pasivo?corregir=${otra}`);
      const { confirmar, abiertos } = alPreguntar(false);
      const usuario = userEvent.setup();
      capturarPasivo(({ metodo }) => (metodo === "POST" ? json({}, 201) : json({})), { cola });
      await screen.findByText(/Estás corrigiendo «El otro»/);
      await usuario.click(await enlace());
      expect(confirmar).not.toHaveBeenCalled();
      expect(abiertos).toEqual([`/modulos/ambiente/campo/pasivo?corregir=${clave}`]);

      await usuario.clear(campoDeExtension());
      await usuario.type(campoDeExtension(), "12,35");
      await usuario.click(await enlace());
      // Las fotos del que se corrige siguen en el teléfono: no se pierden.
      expect(confirmar.mock.calls).toEqual([[SOLO_DATOS]]);
      expect(abiertos).toHaveLength(1);

      await usuario.click(screen.getByRole("button", { name: "Guardar pasivo" }));
      await screen.findByText("Pasivo registrado en la línea de base.");
      await usuario.click(await enlace());
      expect(confirmar).toHaveBeenCalledTimes(1);
      expect(abiertos).toHaveLength(2);
    });
  });

  it.each([
    ["REQ-AMB-001", CapturaDePunto, ["Km"]],
    ["REQ-AMB-002", CapturaDePasivo, ["Km de inicio", "Km de fin"]],
  ] as const)("%s: los km dicen que no llevan punto para los miles", (_, Pantalla, campos) => {
    montar((c) => <Pantalla params={{}} cola={c} dispositivo={dispositivo} />, sinPedidos);
    for (const nombre of campos) {
      const ayuda = screen.getByRole("textbox", { name: nombre }).getAttribute("aria-describedby") ?? "";
      expect(document.getElementById(ayuda)?.textContent).toMatch(
        /^Con hasta tres decimales, como 12,\d{3}\. Sin punto para los miles\.$/,
      );
    }
  });

  it("si lo que se iba a corregir ya no está, lo dice y deja cargar uno nuevo", async () => {
    history.replaceState(null, "", "/modulos/ambiente/campo/pasivo?corregir=otra");
    capturarPasivo();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "El registro que ibas a corregir ya no está en este teléfono.",
    );
    expect(campoDeExtension().value).toBe("");
  });
});

describe("lo que se corrige ya no está en el alcance (T1-683, contrato 7.2.10.2)", () => {
  type Alcance = NonNullable<NonNullable<Parameters<typeof montar>[2]>["permitido"]>;
  const UNO: Alcance = { lineas: ["belgrano"], ramales: ["c3"] };
  // El original pudo haberse guardado y perderse la respuesta: con otra ubicación, quedaría dos veces.
  const SIN_LA_LINEA =
    "Ya no tenés asignada la línea San Martín. Puede que ya se haya guardado: elegí otra línea solo si la que cargaste estaba mal; si no, descartá este registro.";
  const SIN_EL_RAMAL =
    "Ya no tenés asignado el ramal sm1. Puede que ya se haya guardado: elegí otro ramal solo si el que cargaste estaba mal; si no, descartá este registro.";
  const PANTALLA = { punto: CapturaDePunto, pasivo: CapturaDePasivo };
  const PROPIO = {
    punto: { km: 12.4 },
    pasivo: { kmInicio: 12.4, kmFin: 12.65, tipo: "basural", extensionEstimadaM: 12.35 },
  };

  /** Abre «Corregir» sobre un registro capturado sin señal que la API rechazó con 404 al enviarlo. */
  async function corregir(
    clase: "punto" | "pasivo",
    permitido: Alcance | undefined,
    cambios: Record<string, unknown> = {},
  ) {
    const cola = nuevaCola();
    const cuerpo = {
      linea: "san-martin",
      ramal: "sm1",
      ...PROPIO[clase],
      descripcion: "Rezago junto a la vía",
      relevadoEl: "2026-11-20",
      fotos: [
        {
          tipo: "image/jpeg",
          contenido: aBase64(jpegSinExif()),
          dispositivo: { tomadaEn: "2026-11-20T13:00:00.000Z", posicion: { lat: -26.7, lon: -65.3 } },
        },
      ],
      ...cambios,
    };
    const ruta = clase === "punto" ? RUTA_DE_PUNTOS : RUTA_DE_PASIVOS;
    const { clave } = await cola.encolar(
      { ruta, metodo: "POST", cuerpo, descripcion: "Registro viejo", sinConexion: true },
      CUADRILLA,
    );
    await cola.enviarPendientes({
      usuario: () => CUADRILLA,
      pedir: async () => json({ detail: "No existe el ramal." }, 404),
    });
    history.replaceState(null, "", `/modulos/ambiente/campo/${clase}?corregir=${clave}`);
    const Pantalla = PANTALLA[clase];
    const montado = montar(
      (c) => <Pantalla params={{}} cola={c} dispositivo={dispositivo} />,
      ({ metodo }) => (metodo === "POST" ? json({}, 201) : json({ puntos: [], pasivos: [], siguiente: null })),
      { cola, permitido },
    );
    await screen.findByText(/Estás corrigiendo «Registro viejo»/);
    return { ...montado, cuerpo, usuario: userEvent.setup() };
  }

  const seleccion = (nombre: string) => screen.getByRole("combobox", { name: nombre }) as HTMLSelectElement;
  /** Lo que la persona lee en el `select`, no el valor que guarda la pantalla. */
  const seLee = (nombre: string) => seleccion(nombre).selectedOptions[0]?.textContent;
  const opcionesDe = (nombre: string) => [...seleccion(nombre).options].map((o) => o.textContent);
  const seDescribeCon = (campo: HTMLElement) =>
    (campo.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
  const guardar = (usuario: ReturnType<typeof userEvent.setup>) =>
    usuario.click(screen.getByRole("button", { name: /^Guardar/ }));

  afterEach(() => history.replaceState(null, "", "/"));

  it.each([
    ["REQ-AMB-001", "punto"],
    ["REQ-AMB-002", "pasivo"],
  ] as const)(
    "%s: con una sola línea y un solo ramal, el %s no muestra una ubicación que no es la que se manda",
    async (_, clase) => {
      const { usuario, cola, escrituras, cuerpo } = await corregir(clase, UNO);
      expect(seLee("Línea")).toBe("Elegí la línea");
      expect(seLee("Ramal")).toBe("Elegí el ramal");
      expect(opcionesDe("Línea")).toEqual(["Elegí la línea", "Belgrano"]);
      expect(opcionesDe("Ramal")).toEqual(["Elegí el ramal", "Ramal c3"]);
      expect(seDescribeCon(seleccion("Línea"))).toBe(SIN_LA_LINEA);
      expect(seDescribeCon(seleccion("Ramal"))).toBe(SIN_EL_RAMAL);
      expect(seleccion("Ramal").getAttribute("aria-invalid")).toBe("true");

      // Sin elegir no se guarda: ni se manda ni entra a la cola.
      await guardar(usuario);
      expect(screen.getByRole("alert").textContent).toBe("Faltan corregir 2 datos antes de guardar.");
      expect(document.activeElement).toBe(seleccion("Línea"));
      expect(seDescribeCon(seleccion("Ramal"))).toBe(SIN_EL_RAMAL);
      expect(escrituras()).toEqual([]);
      expect((await entradas(cola)).map((e) => e.estado)).toEqual(["rechazado"]);

      await usuario.selectOptions(seleccion("Línea"), "Belgrano");
      await usuario.selectOptions(seleccion("Ramal"), "Ramal c3");
      expect(screen.queryByText(SIN_LA_LINEA)).toBeNull();
      expect(screen.queryByText(SIN_EL_RAMAL)).toBeNull();
      await guardar(usuario);
      await screen.findByText(/registrado en la línea de base\./);
      expect(escrituras().map((p) => p.cuerpo)).toEqual([{ ...cuerpo, linea: "belgrano", ramal: "c3" }]);
      expect(await entradas(cola)).toEqual([]);
    },
  );

  it("REQ-AMB-001: si vuelve a la opción vacía, se ve vacía y no se guarda", async () => {
    const { usuario, escrituras } = await corregir("punto", UNO);
    await usuario.selectOptions(seleccion("Línea"), "Belgrano");
    await usuario.selectOptions(seleccion("Ramal"), "");
    expect(seLee("Ramal")).toBe("Elegí el ramal");
    await guardar(usuario);
    expect(document.activeElement).toBe(seleccion("Ramal"));
    expect(escrituras()).toEqual([]);
  });

  it("REQ-AMB-001: con varias líneas y ramales, los dos quedan sin elegir y dicen por qué", async () => {
    const { usuario, escrituras, cuerpo } = await corregir("punto", {
      lineas: ["belgrano", "urquiza"],
      ramales: ["c3", "c14"],
    });
    expect(opcionesDe("Línea")).toEqual(["Elegí la línea", "Belgrano", "Urquiza"]);
    expect(seLee("Línea")).toBe("Elegí la línea");
    expect(seDescribeCon(seleccion("Línea"))).toBe(SIN_LA_LINEA);
    expect(seLee("Ramal")).toBe("Elegí el ramal");
    expect(seDescribeCon(seleccion("Ramal"))).toBe(SIN_EL_RAMAL);
    await usuario.selectOptions(seleccion("Línea"), "Urquiza");
    await usuario.selectOptions(seleccion("Ramal"), "Ramal c14");
    await guardar(usuario);
    await screen.findByText("Punto registrado en la línea de base.");
    expect(escrituras()[0]?.cuerpo).toEqual({ ...cuerpo, linea: "urquiza", ramal: "c14" });
  });

  it("REQ-AMB-001: si solo perdió el ramal, la línea queda como estaba", async () => {
    const { usuario, escrituras, cuerpo } = await corregir("punto", { lineas: ["san-martin"], ramales: ["sm2"] });
    expect(seLee("Línea")).toBe("San Martín");
    expect(opcionesDe("Línea")).toEqual(["San Martín"]);
    expect(seLee("Ramal")).toBe("Elegí el ramal");
    await guardar(usuario);
    expect(screen.getByRole("alert").textContent).toBe("Falta corregir 1 dato antes de guardar.");
    expect(document.activeElement).toBe(seleccion("Ramal"));
    await usuario.selectOptions(seleccion("Ramal"), "Ramal sm2");
    await guardar(usuario);
    await screen.findByText("Punto registrado en la línea de base.");
    expect(escrituras()[0]?.cuerpo).toEqual({ ...cuerpo, ramal: "sm2" });
  });

  it("REQ-AMB-001: con una línea y todos sus ramales, falta la línea y el ramal se lee tal cual para cambiarlo", async () => {
    const { usuario, escrituras, cuerpo } = await corregir("punto", { lineas: ["belgrano"], ramales: TODO.ramales });
    expect(seLee("Línea")).toBe("Elegí la línea");
    expect(seDescribeCon(seleccion("Línea"))).toBe(SIN_LA_LINEA);
    const ramal = screen.getByRole("textbox", { name: "Ramal" }) as HTMLInputElement;
    expect(ramal.value).toBe("sm1");
    await usuario.selectOptions(seleccion("Línea"), "Belgrano");
    await usuario.clear(ramal);
    await usuario.type(ramal, "c3");
    await guardar(usuario);
    await screen.findByText("Punto registrado en la línea de base.");
    expect(escrituras()[0]?.cuerpo).toEqual({ ...cuerpo, linea: "belgrano", ramal: "c3" });
  });

  it.each([
    ["sin restricción", undefined],
    ["con esa sola línea y ese solo ramal", { lineas: ["san-martin"], ramales: ["sm1"] }],
    ["con varias que la incluyen", { lineas: ["belgrano", "san-martin"], ramales: ["c3", "sm1"] }],
  ] as [string, Alcance | undefined][])(
    "REQ-AMB-001: si sigue en el alcance (%s), se abre con su ubicación y sale igual",
    async (_, permitido) => {
      const { usuario, escrituras, cuerpo } = await corregir("punto", permitido);
      expect(seLee("Línea")).toBe("San Martín");
      if (permitido) expect(seLee("Ramal")).toBe("Ramal sm1");
      else expect((screen.getByRole("textbox", { name: "Ramal" }) as HTMLInputElement).value).toBe("sm1");
      if (permitido?.ramales.length === 1) {
        expect(opcionesDe("Línea")).toEqual(["San Martín"]);
        expect(opcionesDe("Ramal")).toEqual(["Ramal sm1"]);
      }
      expect(screen.queryByText(/Ya no tenés/)).toBeNull();
      await guardar(usuario);
      await screen.findByText("Punto registrado en la línea de base.");
      expect(escrituras()[0]?.cuerpo).toEqual(cuerpo);
    },
  );

  it("REQ-AMB-001: si el alcance cambia con una captura nueva abierta, tampoco manda la ubicación que no se ve", async () => {
    const usuario = userEvent.setup();
    const { cambiarAlcance, escrituras } = capturarPunto(
      ({ metodo }) => (metodo === "POST" ? json({}, 201) : json({ puntos: [], siguiente: null })),
      { permitido: { lineas: ["san-martin"], ramales: ["sm1"] } },
    );
    await usuario.type(screen.getByRole("textbox", { name: "Km" }), "12,4");
    await usuario.type(screen.getByRole("textbox", { name: "Descripción" }), "Banquina con residuos");
    await usuario.upload(screen.getByLabelText("Sacar o elegir fotos"), foto());
    await screen.findByRole("img", { name: "Foto 1: IMG_0001.jpg" });
    cambiarAlcance(UNO);
    expect(seLee("Línea")).toBe("Elegí la línea");
    // Todavía no es un registro guardado: no hay nada que descartar.
    expect(seDescribeCon(seleccion("Ramal"))).toBe("Ya no tenés asignado el ramal sm1. Elegí otro.");
    await guardar(usuario);
    expect(escrituras()).toEqual([]);
    await usuario.selectOptions(seleccion("Línea"), "Belgrano");
    await usuario.selectOptions(seleccion("Ramal"), "Ramal c3");
    await guardar(usuario);
    await screen.findByText("Punto registrado en la línea de base.");
    expect(escrituras()[0]?.cuerpo).toMatchObject({ linea: "belgrano", ramal: "c3" });
  });

  it("REQ-AMB-002: un tipo que ya no está en el catálogo se ve sin elegir, con su falta, y no se manda", async () => {
    const { usuario, escrituras } = await corregir("pasivo", undefined, { tipo: "tipo_viejo" });
    expect(seLee("Tipo")).toBe("Elegí el tipo");
    expect(seDescribeCon(seleccion("Tipo"))).toBe("Elegí el tipo de pasivo.");
    await guardar(usuario);
    expect(document.activeElement).toBe(seleccion("Tipo"));
    expect(escrituras()).toEqual([]);
  });
});

describe("lista de lo guardado en el teléfono", () => {
  it("mientras lee la cola, anuncia la carga", () => {
    const cola = {
      entradasDe: () => new Promise(() => {}),
      suscribir: () => () => {},
      enviarPendientes: async () => ({}),
    };
    capturarPunto(sinPedidos, { cola: cola as unknown as ColaSinConexion });
    expect(screen.getByText("Cargando lo guardado en el teléfono…").getAttribute("role")).toBe("status");
  });

  it("si el navegador no deja leerla, lo dice sin romper el formulario", async () => {
    const cola = {
      entradasDe: () => Promise.reject(new Error("IndexedDB bloqueado")),
      suscribir: () => () => {},
      enviarPendientes: () => Promise.reject(new Error("IndexedDB bloqueado")),
    };
    capturarPunto(sinPedidos, { cola: cola as unknown as ColaSinConexion });
    expect(await screen.findByText("No pudimos leer lo guardado en el teléfono")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar punto" })).toBeTruthy();
  });
});
