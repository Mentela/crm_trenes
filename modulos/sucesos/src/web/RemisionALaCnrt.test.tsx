// @vitest-environment jsdom
// La presentación del parte y del registro a la CNRT (T1-451), montada en sus dos páginas. La API no corre acá: cada
// test dice qué responde, con las formas de `src/http/esquemasDeDocumentosALaCnrt.ts`.
import { SIN_RESTRICCION, type UsuarioWeb } from "@crm/ui";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ParteDiario from "./ParteDiario.tsx";
import {
  conRutasQueFallan,
  consultaDe,
  json,
  montar,
  nunca,
  type Pedido,
  porRuta,
  type Responder,
  refetchFallido,
} from "./pruebas.test-utils.tsx";
import RegistroSemestral from "./RegistroSemestral.tsx";
import { documentoDeEjemplo, envioDeEjemplo, HUELLA } from "./remision.test-utils.ts";
import type { DocumentoALaCnrt, EnvioAnulado } from "./remision.ts";

/** 09:00 del viernes 10/9/2027 en la hora oficial: el parte del 9/9 vence hoy a las 23:59. */
const AHORA = new Date("2027-09-10T12:00:00Z");
const DOCUMENTOS = "/api/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/api/sucesos/envios-a-la-cnrt";
const VENCE = "2027-09-11T02:59:59.999Z";

const PARTE = {
  dia: "2027-09-09",
  corte: "2027-09-10T02:59:59.999Z",
  completo: true,
  seRemite: true,
  filtro: { linea: null },
  novedadesDelDia: [],
  novedadesAnteriores: [],
  ampliaciones: [],
  cortesDeVia: [],
};

const REGISTRO = {
  semestre: { numero: 1, desde: "2027-03-01", hasta: "2027-08-31" },
  corte: AHORA.toISOString(),
  filtro: { linea: null },
  filas: [],
  huella: HUELLA,
  remision: { vence: "2027-10-01T02:59:59.999Z", avisoDesde: "2027-09-21T02:59:59.999Z" },
};
const SEMESTRES = {
  hoy: "2027-09-10",
  semestres: [{ numero: 1, desde: "2027-03-01", hasta: "2027-08-31", cerrado: true }],
};

const JEFE: UsuarioWeb = { id: "u-jefe", nombre: "Jefe de UP", empresa: "concesionaria", roles: ["concesionario"] };
const CNRT: UsuarioWeb = { id: "u-cnrt", nombre: "CNRT", empresa: "cnrt", roles: ["cnrt"] };

/** El 503 de `almacenDeEvidencias` cuando la API no tiene almacén (`aplicacion/evidencias.ts`). */
const ALMACEN_CAIDO = {
  codigo: "almacen-no-configurado",
  title: "El almacén de evidencias no está disponible",
  detail: "La API no tiene configurado el almacén de archivos con bloqueo de objetos",
};

/** Lo que hay en la API: el test lo cambia como lo cambiaría otra persona. */
type Estado = {
  documentos: DocumentoALaCnrt[];
  /** Si el alcance de quien pregunta tiene todas las empresas; si no, la lista va vacía. Por omisión, sí. */
  veTodas?: boolean;
  /** Los envíos anulados cuyo documento no ve quien pregunta (T1-633). Por omisión, ninguno. */
  anulados?: EnvioAnulado[];
};

const api =
  (estado: Estado, escritura: Responder = () => json({ title: "Sin respuesta prevista" }, 404)): Responder =>
  (p) => {
    const ruta = p.ruta.split("?")[0] ?? "";
    if (p.metodo === "POST") return escritura(p);
    if (ruta === DOCUMENTOS) {
      const { linea } = consultaDe(p);
      const veTodasLasEmpresas = estado.veTodas ?? true;
      const documentos = veTodasLasEmpresas ? estado.documentos.filter((d) => d.linea === linea) : [];
      return json({ veTodasLasEmpresas, documentos, siguiente: null });
    }
    if (ruta === `${ENVIOS}/anulados`) {
      return json({ veTodasLasEmpresas: estado.veTodas ?? true, envios: estado.anulados ?? [] });
    }
    const documento = estado.documentos.find((d) => ruta === `${DOCUMENTOS}/${d.id}`);
    if (documento) return json(documento);
    return porRuta({
      "/api/sucesos/parte-diario": () => json(PARTE),
      "/api/sucesos/registro-semestral": () => json(REGISTRO),
      "/api/sucesos/registro-semestral/semestres": () => json(SEMESTRES),
    })(p);
  };

const TODO = { lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

/** Abre el parte del día anterior, que es el que hay que remitir. */
async function abrirElParte(r: Responder, quien?: UsuarioWeb, permitido: Parameters<typeof montar>[2] = TODO) {
  const m = montar((cliente) => <ParteDiario params={{}} ahora={AHORA} cliente={cliente} />, r, permitido, quien);
  fireEvent.click(await screen.findByRole("button", { name: "Día anterior" }));
  await screen.findByText(/Completo: el día terminó/);
  return m;
}

const abrirElRegistro = (r: Responder, quien?: UsuarioWeb) =>
  montar((cliente) => <RegistroSemestral params={{}} ahora={AHORA} cliente={cliente} />, r, TODO, quien);

const panel = () => screen.getByRole("region", { name: "Remisión a la CNRT" });
const vencimiento = () => within(panel()).getByRole("group", { name: "Parte diario a la CNRT" });
const boton = (nombre: string) => within(panel()).findByRole("button", { name: nombre });
const cuerpoDe = (p: Pedido | undefined) => p?.cuerpo as Record<string, unknown>;
const documentosPedidos = (pedidos: Pedido[]) => pedidos.filter((p) => p.ruta.startsWith(`${DOCUMENTOS}?`)).length;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("remisión a la CNRT: estados", () => {
  it("REQ-SUC-018: mientras llegan los documentos lo dice, sin dar el plazo por vencido ni por cumplido", async () => {
    await abrirElParte((p) => (p.ruta.startsWith(DOCUMENTOS) ? nunca() : api({ documentos: [] })(p)));
    expect(within(panel()).getByText("Cargando los documentos del parte…")).toBeTruthy();
    expect(within(panel()).queryByRole("group")).toBeNull();
  });

  it("REQ-SUC-018: si no llegan, lo dice y deja reintentar", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    await abrirElParte((p) =>
      p.ruta.startsWith(DOCUMENTOS) && ++intentos === 1
        ? json({ title: "Error" }, 503)
        : api({ documentos: [documentoDeEjemplo()] })(p),
    );
    const alerta = await within(panel()).findByRole("alert");
    expect(alerta.textContent).toContain("No pudimos traer los documentos");
    expect(vencimiento().textContent).toContain("Vence el 10/09/2027 23:59");
    expect(within(panel()).queryByText(/^Estado:/)).toBeNull();
    await usuario.click(within(alerta).getByRole("button", { name: "Reintentar" }));
    expect(await within(panel()).findByRole("article")).toBeTruthy();
  });

  it("REQ-SUC-018: sin permiso para los documentos lo dice, sin reintento, y el parte se sigue viendo", async () => {
    await abrirElParte((p) =>
      p.ruta.startsWith(DOCUMENTOS) ? json({ title: "Prohibido" }, 403) : api({ documentos: [] })(p),
    );
    const alerta = await within(panel()).findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver los documentos para la CNRT.");
    expect(within(alerta).queryByRole("button")).toBeNull();
    expect(screen.getByRole("region", { name: "Del día" })).toBeTruthy();
    expect(vencimiento().textContent).toContain("Vence el 10/09/2027 23:59");
    expect(panel().textContent).toContain("no se sabe si ya se envió");
  });

  it("REQ-SUC-018: con los ramales limitados dice que no se ve la línea entera y no pide documentos", async () => {
    const m = await abrirElParte(api({ documentos: [] }), undefined, { lineas: ["belgrano"], ramales: ["c3"] });
    expect(panel().textContent).toContain("lleva la línea entera");
    expect(within(panel()).queryByRole("button")).toBeNull();
    expect(documentosPedidos(m.pedidos)).toBe(0);
    expect(vencimiento().textContent).toContain("SO-PE-001 V.1.5 y V.1.12");
    expect(vencimiento().textContent).toContain("Vence el 10/09/2027 23:59");
    expect(panel().textContent).toContain("no se ve si ya se emitió o se envió");
    expect(within(panel()).queryByText(/^Estado:/)).toBeNull();
  });

  it.each([
    ["pendiente", null, null, "Pendiente"],
    ["vencida", null, null, "Vencida"],
    ["cumplida", "2027-09-10T11:30:00.000Z", null, "Cumplida"],
    ["cumplida_tarde", "2027-09-11T11:30:00.000Z", null, "Cumplida con atraso"],
  ] as const)("REQ-SUC-018: una remisión %s se lee en palabras", async (estado, cumplidaEn, aValidarEn, texto) => {
    const remision = { vence: VENCE, estado, cumplidaEn, aValidarEn };
    await abrirElParte(api({ documentos: [documentoDeEjemplo({ remision })] }));
    expect((await within(panel()).findByText(/^Estado:/)).textContent).toBe(`Estado: ${texto}`);
    expect(within(panel()).getByRole("group", { name: "Parte diario a la CNRT" })).toBeTruthy();
  });

  it("REQ-SUC-018: una remisión a validar no se da por cumplida ni por vencida", async () => {
    const remision = {
      vence: VENCE,
      estado: "a_validar",
      cumplidaEn: null,
      aValidarEn: "2027-09-10T11:30:00.000Z",
    } as const;
    await abrirElParte(api({ documentos: [documentoDeEjemplo({ remision })] }));
    const reloj = await within(panel()).findByRole("group", { name: "Parte diario a la CNRT" });
    expect(reloj.textContent).toContain("A validar");
    expect(reloj.textContent).toContain("10/09/2027 08:30");
    expect(reloj.textContent).not.toMatch(/cumplid|vencido/);
  });

  it.each([
    ["en plazo", "2027-09-10T12:00:00Z", "Vence el 10/09/2027 23:59"],
    ["con el plazo pasado", "2027-09-11T12:00:00Z", "Venció el 10/09/2027 23:59"],
  ])(
    "REQ-SUC-018: %s, a quien ve solo su empresa la lista le llega vacía: el vencimiento con su norma, sin afirmar el estado",
    async (_, ahora, texto) => {
      // Contrato 7.2.10.2: la API no le muestra ninguno (`veTodasLasEmpresas`), aunque haya uno enviado.
      montar(
        (cliente) => <ParteDiario params={{}} ahora={new Date(ahora)} cliente={cliente} />,
        api({ documentos: [documentoDeEjemplo({ envios: [envioDeEjemplo()] })], veTodas: false }),
        { lineas: ["belgrano"], ramales: SIN_RESTRICCION },
        { id: "u-via", nombre: "Jefe de vía", empresa: "concesionaria", roles: ["concesionario"] },
      );
      fireEvent.change(await screen.findByLabelText("Día"), { target: { value: "2027-09-09" } });
      const reloj = await screen.findByRole("group", { name: "Parte diario a la CNRT" });
      expect(reloj.textContent).toContain("SO-PE-001 V.1.5 y V.1.12");
      expect(reloj.textContent).toContain(texto);
      expect(panel().textContent).toContain("lleva los sucesos de todas las empresas");
      expect(panel().textContent).toContain("con tu alcance no se ve si ya se emitió o se envió");
      // Emitir le daría 403.
      expect(within(panel()).queryByRole("button")).toBeNull();
      expect(within(panel()).queryByText(/^Estado:/)).toBeNull();
      expect(panel().textContent).not.toMatch(/pendiente|vencida|vencido/i);
    },
  );

  it.each([
    ["en plazo", "2027-09-10T12:00:00Z", "Pendiente", "Vence el 10/09/2027 23:59"],
    ["con el plazo pasado", "2027-09-11T12:00:00Z", "Vencida", "vencido hace"],
  ])(
    "REQ-SUC-018: %s y sin ningún documento emitido, a quien ve todas las empresas le dice el estado y le deja emitir",
    async (_, ahora, estado, plazo) => {
      montar(
        (cliente) => <ParteDiario params={{}} ahora={new Date(ahora)} cliente={cliente} />,
        api({ documentos: [] }),
      );
      fireEvent.change(await screen.findByLabelText("Día"), { target: { value: "2027-09-09" } });
      expect((await screen.findByText(/^Estado:/)).textContent).toBe(`Estado: ${estado}`);
      expect(vencimiento().textContent).toContain("SO-PE-001 V.1.5 y V.1.12");
      expect(vencimiento().textContent).toContain(plazo);
      expect(panel().textContent).toContain("No hay ningún parte emitido de Belgrano");
      expect(within(panel()).getByRole("button").textContent).toBe("Emitir el parte de Belgrano");
    },
  );

  it("REQ-SUC-018: a la CNRT, que ve solo lo enviado, no le dice que no hay ninguno emitido", async () => {
    montar(
      (cliente) => <ParteDiario params={{}} ahora={AHORA} cliente={cliente} />,
      api({ documentos: [] }),
      TODO,
      CNRT,
    );
    fireEvent.change(await screen.findByLabelText("Día"), { target: { value: "2027-09-09" } });
    await screen.findByText(/^Estado:/);
    expect(panel().textContent).toContain("No hay ningún parte de Belgrano con un envío registrado.");
    expect(panel().textContent).not.toContain("emitido");
  });

  it.each([
    ["el concesionario", JEFE, TODO],
    ["la CNRT", CNRT, TODO],
    ["quien tiene los ramales limitados", JEFE, { lineas: ["belgrano"], ramales: ["c3"] }],
  ] as const)(
    "REQ-SUC-018: de un día anterior a la toma de posesión, a %s le dice que no hay nada que remitir, sin estado, plazo ni «Emitir»",
    async (_, quien, permitido) => {
      const m = montar(
        (cliente) => <ParteDiario params={{}} ahora={AHORA} cliente={cliente} />,
        (p) =>
          p.ruta.startsWith("/api/sucesos/parte-diario")
            ? json({ ...PARTE, dia: consultaDe(p).dia, seRemite: false })
            : api({ documentos: [] })(p),
        permitido,
        quien,
      );
      fireEvent.change(await screen.findByLabelText("Día"), { target: { value: "2027-02-28" } });
      await screen.findByText(/Parte del 28\/02\/2027/);
      expect((await screen.findByRole("region", { name: "Remisión a la CNRT" })).textContent).toContain(
        "No hay nada que remitir: este día es anterior a la toma de posesión.",
      );
      expect(within(panel()).queryByRole("group")).toBeNull();
      expect(within(panel()).queryByRole("button")).toBeNull();
      expect(panel().textContent).not.toMatch(/Estado:|venc/i);
      expect(documentosPedidos(m.pedidos)).toBe(0);
    },
  );

  it("REQ-SUC-018: con la página abierta al pasar el vencimiento, la remisión pendiente pasa a vencida", async () => {
    vi.useFakeTimers({ now: new Date("2027-09-11T02:59:00Z"), shouldAdvanceTime: true });
    try {
      montar((cliente) => <ParteDiario params={{}} cliente={cliente} />, api({ documentos: [documentoDeEjemplo()] }));
      fireEvent.click(await screen.findByRole("button", { name: "Día anterior" }));
      const estado = await screen.findByText(/^Estado:/);
      expect(estado.textContent).toBe("Estado: Pendiente");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(90_000);
      });
      expect(within(panel()).getByText(/^Estado:/).textContent).toBe("Estado: Vencida");
      expect(vencimiento().textContent).toContain("vencido hace");
    } finally {
      vi.useRealTimers();
    }
  });

  it("REQ-SUC-018: con el reloj del navegador adelantado, no da por vencida la que el servidor tiene pendiente", async () => {
    vi.useFakeTimers({ now: new Date("2027-09-11T05:00:00Z"), toFake: ["Date"] });
    try {
      const conHora = (r: Response) => {
        r.headers.set("date", "Sat, 11 Sep 2027 01:00:00 GMT");
        return r;
      };
      const red = api({ documentos: [documentoDeEjemplo()] });
      montar(
        (cliente) => <ParteDiario params={{}} cliente={cliente} />,
        async (p) => conHora(await red(p)),
      );
      fireEvent.change(await screen.findByLabelText("Día"), { target: { value: "2027-09-09" } });
      expect((await screen.findByText(/^Estado:/)).textContent).toBe("Estado: Pendiente");
      expect(vencimiento().textContent).toContain("restan");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("remisión a la CNRT: quién ve qué acción", () => {
  const conEnvio = documentoDeEjemplo({ envios: [envioDeEjemplo({ destinatario: null, constancia: null })] });

  it("REQ-SUC-014: la CNRT ve el documento, el envío y el PDF, sin ninguna acción que escriba", async () => {
    await abrirElParte(api({ documentos: [conEnvio] }), CNRT);
    await within(panel()).findByRole("article", { name: "Envío del 10/09/2027 08:30" });
    expect(
      within(panel())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Bajar el PDF"]);
    expect(within(panel()).queryByText("Destinatario")).toBeNull();
  });

  it("REQ-SUC-014: del registro, la CNRT ve qué salió «[reservado]», sin la advertencia para quien lo manda", async () => {
    const registro = documentoDeEjemplo({
      tipo: "registro_semestral",
      periodo: "1",
      textosReservados: [{ numero: "BEL-2027-0003", campo: "causas" }],
    });
    abrirElRegistro(api({ documentos: [registro] }), CNRT);
    const lista = await screen.findByRole("list", { name: "Causas y medidas que salieron «[reservado]»" });
    expect(lista.textContent).toBe("BEL-2027-0003: causas presuntas");
    expect(panel().textContent).not.toMatch(/Antes de mandarlo|no reconoce todos los casos/);
    cleanup();
    abrirElRegistro(api({ documentos: [registro] }), JEFE);
    await screen.findByRole("list", { name: "Causas y medidas que salieron «[reservado]»" });
    expect(panel().textContent).toContain(
      "Antes de mandarlo, leé en el PDF todas las causas y las medidas. El filtro de datos personales no reconoce todos los casos",
    );
  });

  it("REQ-SUC-014: el concesionario ve emitir, bajar, registrar el envío y anular", async () => {
    await abrirElParte(api({ documentos: [conEnvio] }));
    await within(panel()).findByRole("article", { name: "Envío del 10/09/2027 08:30" });
    expect(
      within(panel())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Bajar el PDF", "Registrar el envío", "Anular el envío", "Emitir otro parte con otra fecha de corte"]);
  });

  it("REQ-SUC-014: antes de anular se avisa con qué causas la CNRT deja de ver el documento", async () => {
    await abrirElParte(api({ documentos: [conEnvio] }));
    await userEvent.click(await within(panel()).findByRole("button", { name: "Anular el envío" }));
    const causa = screen.getByRole("combobox", { name: "Causa" });
    const ayuda = (causa.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(ayuda).toBe(
      "Con «Cargado por error» o «Documento equivocado», si no queda otro envío, la CNRT deja de ver el documento. Con las demás, lo sigue viendo, con la causa.",
    );
  });

  it("REQ-SUC-014: a un concesionario que no es Jefe de UP no se le ofrece decidir: se le dice quién decide", async () => {
    const envio = envioDeEjemplo({ aValidar: true });
    await abrirElParte(api({ documentos: [documentoDeEjemplo({ envios: [envio] })] }), JEFE);
    expect(await within(panel()).findByText("Lo decide un Jefe de UP de la línea.")).toBeTruthy();
    expect(within(panel()).queryByRole("button", { name: "Aprobar o rechazar la hora" })).toBeNull();
    expect(within(panel()).getByRole("button", { name: "Anular el envío" })).toBeTruthy();
  });

  it("REQ-SUC-014: quien registró el envío a validar no ve cómo decidir y se le dice por qué", async () => {
    const envio = envioDeEjemplo({ aValidar: true, registradoPor: "usuario:u-jefe" });
    await abrirElParte(api({ documentos: [documentoDeEjemplo({ envios: [envio] })] }), JEFE);
    expect(await within(panel()).findByText(/Lo registraste vos: lo tiene que decidir otra persona/)).toBeTruthy();
    expect(within(panel()).queryByRole("button", { name: "Aprobar o rechazar la hora" })).toBeNull();
  });

  it("REQ-SUC-014: tampoco quien registró el envío rechazado, aunque sea de otro documento del período", async () => {
    const rechazado = envioDeEjemplo({
      id: "env_rechazado",
      registradoPor: "usuario:u-jefe",
      validacion: {
        id: "vec_1",
        decision: "rechazada",
        decididaEn: "2027-09-10T11:40:00.000Z",
        fundamento: "No prueba",
      },
      anulacion: {
        id: "ane_1",
        anuladoEn: "2027-09-10T11:45:00.000Z",
        causa: "documento_equivocado",
        anuladoPor: "usuario:u-jefe",
        motivo: "El acuse era de otro parte",
      },
    });
    const nuevo = envioDeEjemplo({
      id: "env_nuevo",
      aValidar: true,
      rechazoAnterior: {
        id: "vec_1",
        envioId: "env_rechazado",
        documentoId: "inf_viejo",
        decididaEn: "2027-09-10T11:40:00.000Z",
        fundamento: "No prueba",
      },
    });
    await abrirElParte(
      api({
        documentos: [
          documentoDeEjemplo({ id: "inf_nuevo", envios: [nuevo] }),
          documentoDeEjemplo({ id: "inf_viejo", envios: [rechazado], corte: "2027-09-10T10:00:00.000Z" }),
        ],
      }),
      JEFE,
    );
    expect(await within(panel()).findByText(/Registraste el envío que se rechazó antes/)).toBeTruthy();
    expect(within(panel()).queryByRole("button", { name: "Aprobar o rechazar la hora" })).toBeNull();
  });
});

describe("remisión a la CNRT: emitir y bajar", () => {
  it("REQ-SUC-018: emite el parte de la línea elegida con su corte en hora argentina y lleva el foco a lo que quedó hecho", async () => {
    const usuario = userEvent.setup();
    const estado: Estado = { documentos: [] };
    const m = await abrirElParte(
      api(estado, (p) => {
        const { linea, corte } = cuerpoDe(p) as { linea: string; corte: string };
        const nuevo = documentoDeEjemplo({ linea, corte: new Date(corte).toISOString() });
        estado.documentos = [nuevo];
        return json({ ...nuevo, nuevo: true }, 201);
      }),
    );
    await usuario.selectOptions(await screen.findByRole("combobox", { name: "Línea del documento" }), "Urquiza");
    await usuario.click(await boton("Emitir el parte de Urquiza"));
    const corte = screen.getByLabelText("Fecha de corte") as HTMLInputElement;
    expect(document.activeElement).toBe(corte);
    expect(corte.value).toBe("2027-09-10T09:00");
    fireEvent.change(corte, { target: { value: "2027-09-10T08:15" } });
    await usuario.click(await boton("Emitir"));
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Emitimos el parte del 09/09/2027"));
    expect(document.activeElement?.textContent).toContain("con corte 10/09/2027 08:15");
    expect(m.escrituras()).toEqual([
      {
        metodo: "POST",
        ruta: DOCUMENTOS,
        cuerpo: {
          tipo: "parte_diario",
          linea: "urquiza",
          periodo: "2027-09-09",
          corte: "2027-09-10T08:15:00-03:00",
        },
      },
    ]);
    expect(within(panel()).getByRole("article", { name: "Documento con corte 10/09/2027 08:15" })).toBeTruthy();
  });

  it("REQ-SUC-014: el registro se emite por el número del semestre; si ese corte ya estaba, lo dice", async () => {
    const usuario = userEvent.setup();
    const documento = documentoDeEjemplo({ tipo: "registro_semestral", periodo: "1" });
    const m = abrirElRegistro(api({ documentos: [documento] }, () => json({ ...documento, nuevo: false })));
    await usuario.click(await screen.findByRole("button", { name: "Emitir otro registro con otra fecha de corte" }));
    await usuario.click(await boton("Emitir"));
    expect(await within(panel()).findByText(/ya estaba emitido con corte 10\/09\/2027 08:00/)).toBeTruthy();
    expect(cuerpoDe(m.escrituras()[0])).toMatchObject({ tipo: "registro_semestral", periodo: "1", linea: "belgrano" });
  });

  // El mensaje que arma `emitirDocumentoALaCnrt`; su test por ruta es de `documentosALaCnrt.test.ts`.
  const CORTE_CORTO = "Tiene que ser desde el 10/09/2027 00:00, hora argentina: antes, el documento saldría incompleto";

  it("REQ-SUC-018: si la API rechaza el corte, el motivo va en el campo, con el foco, y el corte no se pierde", async () => {
    const usuario = userEvent.setup();
    await abrirElParte(
      api({ documentos: [] }, () =>
        json(
          {
            title: "El período no terminó a la fecha de corte",
            errores: [{ campo: "corte", mensaje: CORTE_CORTO }],
          },
          422,
        ),
      ),
    );
    await usuario.click(await boton("Emitir el parte de Belgrano"));
    fireEvent.change(screen.getByLabelText("Fecha de corte"), { target: { value: "2027-09-09T10:00" } });
    await usuario.click(await boton("Emitir"));
    const corte = (await screen.findByRole("alert")) && (screen.getByLabelText("Fecha de corte") as HTMLInputElement);
    expect(corte.value).toBe("2027-09-09T10:00");
    expect(corte.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(corte);
    expect(within(panel()).getByText(CORTE_CORTO)).toBeTruthy();
  });

  it("REQ-SUC-014: si dejó de ver todas las empresas con la página abierta, el 403 de la emisión le dice por qué", async () => {
    const usuario = userEvent.setup();
    await abrirElParte(
      api({ documentos: [] }, () =>
        json({ title: "Acción no permitida", detail: "Lo emite quien ve los sucesos de todas las empresas" }, 403),
      ),
    );
    await usuario.click(await boton("Emitir el parte de Belgrano"));
    await usuario.click(await boton("Emitir"));
    const alerta = await within(panel()).findByRole("alert");
    expect(alerta.textContent).toContain("Lo emite quien ve los sucesos de todas las empresas.");
    expect(alerta.contains(document.activeElement) || document.activeElement?.contains(alerta)).toBe(true);
  });

  it("REQ-SUC-014: si con el formulario abierto se sabe que ya no ve todas las empresas, al cancelar no queda «Emitir» y el foco no se pierde", async () => {
    const usuario = userEvent.setup();
    const estado: Estado = { documentos: [] };
    const { consultas } = await abrirElParte(api(estado));
    await usuario.click(await boton("Emitir el parte de Belgrano"));
    estado.veTodas = false;
    await act(() => consultas.invalidateQueries({ queryKey: ["sucesos", "documentos-a-la-cnrt"] }));
    const nota = await within(panel()).findByText(/con tu alcance no se ve si ya se emitió o se envió/);
    expect(within(panel()).queryByText(/^Estado:/)).toBeNull();
    await usuario.click(await boton("Cancelar"));
    expect(within(panel()).queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(nota);
  });

  describe("bajar", () => {
    const creados: Blob[] = [];
    const bajados: string[] = [];
    beforeEach(() => {
      creados.length = 0;
      bajados.length = 0;
      vi.stubGlobal(
        "URL",
        Object.assign(URL, {
          createObjectURL: (b: Blob) => {
            creados.push(b);
            return "blob:prueba";
          },
          revokeObjectURL: () => {},
        }),
      );
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        bajados.push(this.download);
      });
    });
    afterEach(() => vi.restoreAllMocks());

    it("REQ-SUC-018: baja el PDF con la sesión y sin perder el foco", async () => {
      const usuario = userEvent.setup();
      const documento = documentoDeEjemplo();
      const m = await abrirElParte((p) =>
        p.ruta.endsWith("/pdf") ? new Response("%PDF-1.7") : api({ documentos: [documento] })(p),
      );
      const bajar = await boton("Bajar el PDF");
      await usuario.click(bajar);
      await waitFor(() => expect(bajados).toEqual(["parte-diario-belgrano-2027-09-09-000001.pdf"]));
      expect(m.pedidos.at(-1)?.ruta).toBe(`${DOCUMENTOS}/${documento.id}/pdf`);
      expect(creados[0]?.type).toBe("application/pdf");
      expect(document.activeElement).toBe(bajar);
    });

    it("REQ-SUC-018: si no se puede bajar, lo dice al lado", async () => {
      const usuario = userEvent.setup();
      await abrirElParte((p) =>
        p.ruta.endsWith("/pdf") ? json(ALMACEN_CAIDO, 503) : api({ documentos: [documentoDeEjemplo()] })(p),
      );
      await usuario.click(await boton("Bajar el PDF"));
      expect((await within(panel()).findByRole("alert")).textContent).toContain(
        "No pudimos bajarlo. El almacén de evidencias no está disponible.",
      );
      expect(bajados).toEqual([]);
    });
  });
});

describe("remisión a la CNRT: registrar el envío", () => {
  const registro = documentoDeEjemplo({
    tipo: "registro_semestral",
    periodo: "1",
    textosReservados: [
      { numero: "BEL-2027-0003", campo: "causas" },
      { numero: "BEL-2027-0003", campo: "medidas" },
      { numero: "BEL-2027-0001 (via-norte)", campo: "medidas" },
    ],
  });
  const CONFIRMAR = "Leí en el PDF todas las causas y todas las medidas, no solo las reservadas.";

  async function completar(usuario: ReturnType<typeof userEvent.setup>) {
    fireEvent.change(screen.getByLabelText("Cuándo se mandó"), { target: { value: "2027-09-10T08:30" } });
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Canal" }), "correo_electronico");
    await usuario.type(screen.getByRole("textbox", { name: "Destinatario" }), "registro@cnrt.example");
    await usuario.type(screen.getByRole("textbox", { name: "Constancia" }), "Acuse 4471");
  }

  it("REQ-SUC-014: antes de registrar el envío muestra qué salió «[reservado]» y no lo manda sin confirmar la lectura (Ley 25.326)", async () => {
    const usuario = userEvent.setup();
    const m = abrirElRegistro(
      api({ documentos: [registro] }, () =>
        json({ ...envioDeEjemplo(), remision: { ...registro.remision, estado: "cumplida", cumplidaEn: AHORA } }, 201),
      ),
    );
    const lista = await screen.findByRole("list", { name: "Causas y medidas que salieron «[reservado]»" });
    expect(
      within(lista)
        .getAllByRole("listitem")
        .map((i) => i.textContent),
    ).toEqual(["BEL-2027-0003: causas presuntas y medidas adoptadas", "BEL-2027-0001 (via-norte): medidas adoptadas"]);
    await usuario.click(await boton("Registrar el envío"));
    await completar(usuario);
    await usuario.click(await boton("Registrar el envío"));
    const casilla = screen.getByRole("checkbox", { name: CONFIRMAR });
    expect(document.activeElement).toBe(casilla);
    expect(casilla.getAttribute("aria-invalid")).toBe("true");
    expect(m.escrituras()).toEqual([]);
    await usuario.click(casilla);
    await usuario.click(await boton("Registrar el envío"));
    expect(await within(panel()).findByText(/La remisión quedó cumplida/)).toBeTruthy();
    expect(m.escrituras()).toEqual([
      {
        metodo: "POST",
        ruta: `${DOCUMENTOS}/${registro.id}/envios`,
        cuerpo: {
          huella: HUELLA,
          enviadoEn: "2027-09-10T08:30:00-03:00",
          canal: "correo_electronico",
          destinatario: "registro@cnrt.example",
          constancia: "Acuse 4471",
          archivo: null,
        },
      },
    ]);
  });

  it("REQ-SUC-014: la casilla afirma solo la lectura; qué hacer si un texto identifica a alguien se lee aparte, antes de cada botón", async () => {
    const usuario = userEvent.setup();
    abrirElRegistro(api({ documentos: [registro] }));
    const abrir = await screen.findByRole("button", { name: "Registrar el envío" });
    const siNoSeMando = within(panel()).getByText(
      /no lo mandes\. La causa de un informe firmado y la descripción de una medida no se corrigen/,
    );
    expect(siNoSeMando.compareDocumentPosition(abrir) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await usuario.click(abrir);
    const casilla = screen.getByRole("checkbox", { name: CONFIRMAR });
    expect(casilla.closest("label")?.textContent).not.toMatch(/identifica/);
    // Quien ya lo mandó lo registra igual, sin declarar nada falso.
    const siSeMando = within(panel()).getByText(/Si ya lo mandaste, registrá igual el envío/);
    expect(casilla.getAttribute("aria-describedby")).toBe(siSeMando.id);
    const enviar = await boton("Registrar el envío");
    expect(siSeMando.compareDocumentPosition(enviar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("REQ-SUC-014: si nada salió «[reservado]», también pide leerlas: el filtro no reconoce todo", async () => {
    const usuario = userEvent.setup();
    abrirElRegistro(api({ documentos: [{ ...registro, textosReservados: [] }] }));
    expect(await screen.findByText("Ninguna causa ni medida salió «[reservado]».")).toBeTruthy();
    await usuario.click(await boton("Registrar el envío"));
    expect(screen.getByRole("checkbox", { name: CONFIRMAR })).toBeTruthy();
  });

  it("REQ-SUC-018: el parte no lleva causas ni medidas: no pide confirmar algo que no existe; manda el acuse en base64", async () => {
    const usuario = userEvent.setup();
    const m = await abrirElParte(
      api({ documentos: [documentoDeEjemplo()] }, () =>
        json({ ...envioDeEjemplo(), remision: documentoDeEjemplo().remision }, 201),
      ),
    );
    await usuario.click(await boton("Registrar el envío"));
    expect(screen.queryByRole("checkbox")).toBeNull();
    await completar(usuario);
    await usuario.upload(
      screen.getByLabelText("Archivo del acuse (opcional)"),
      new File(["%PDF-1.7"], "acuse.pdf", { type: "application/pdf" }),
    );
    await usuario.click(await boton("Registrar el envío"));
    await waitFor(() => expect(m.escrituras()).toHaveLength(1));
    expect(cuerpoDe(m.escrituras()[0]).archivo).toEqual({ tipo: "application/pdf", contenido: btoa("%PDF-1.7") });
  });

  it("REQ-SUC-018: vacío, dice qué falta en cada campo y lleva el foco al primero", async () => {
    const usuario = userEvent.setup();
    const m = await abrirElParte(api({ documentos: [documentoDeEjemplo()] }));
    await usuario.click(await boton("Registrar el envío"));
    await usuario.click(await boton("Registrar el envío"));
    expect(document.activeElement).toBe(screen.getByLabelText("Cuándo se mandó"));
    for (const falta of ["Elegí por dónde se mandó", "Poné el acuse, o el número de trámite o de nota"]) {
      expect(within(panel()).getByText(falta)).toBeTruthy();
    }
    expect(m.escrituras()).toEqual([]);
  });

  it("REQ-SUC-018: «Ahora» pone la hora argentina", async () => {
    const usuario = userEvent.setup();
    await abrirElParte(api({ documentos: [documentoDeEjemplo()] }));
    await usuario.click(await boton("Registrar el envío"));
    await usuario.click(await boton("Ahora en «Cuándo se mandó»"));
    expect((screen.getByLabelText("Cuándo se mandó") as HTMLInputElement).value).toBe("2027-09-10T09:00");
  });

  it("REQ-SUC-018: sin respuesta del servidor no se sabe si se guardó: recarga y conserva lo cargado", async () => {
    const usuario = userEvent.setup();
    const m = await abrirElParte(
      api({ documentos: [documentoDeEjemplo()] }, () => {
        throw new TypeError("sin red");
      }),
    );
    await usuario.click(await boton("Registrar el envío"));
    await completar(usuario);
    const antes = documentosPedidos(m.pedidos);
    await usuario.click(await boton("Registrar el envío"));
    const alerta = await within(panel()).findByRole("alert");
    expect(alerta.textContent).toContain("No sabemos si se guardó");
    expect(documentosPedidos(m.pedidos)).toBe(antes + 1);
    expect((screen.getByRole("textbox", { name: "Destinatario" }) as HTMLInputElement).value).toBe(
      "registro@cnrt.example",
    );
  });

  it("REQ-SUC-018: si se guardó pero no se puede releer, lo dice, y deja actualizar lo que se ve", async () => {
    const usuario = userEvent.setup();
    const documento = documentoDeEjemplo();
    const remision = { ...documento.remision, estado: "cumplida", cumplidaEn: "2027-09-10T11:30:00.000Z" } as const;
    const estado: Estado = { documentos: [documento] };
    let cortada = false;
    const red = api(estado, () => {
      estado.documentos = [{ ...documento, remision, envios: [envioDeEjemplo()] }];
      cortada = true;
      return json({ ...envioDeEjemplo(), remision }, 201);
    });
    const m = await abrirElParte((p) =>
      cortada && p.metodo === "GET" && p.ruta.startsWith(DOCUMENTOS) ? json({ title: "Error" }, 503) : red(p),
    );
    await usuario.click(await boton("Registrar el envío"));
    await completar(usuario);
    await usuario.click(await boton("Registrar el envío"));
    const region = await within(panel()).findByText(/Registramos el envío del 10\/09\/2027 08:30/);
    await waitFor(() => expect(region.textContent).toContain("no pudimos actualizar lo que se ve"));
    expect(region.textContent).toContain("el estado y los envíos figuran como estaban antes. No lo cargues de nuevo.");
    expect(document.activeElement).toBe(region);
    expect(within(panel()).getByText(/^Estado:/).textContent).toBe("Estado: Pendiente");

    // Sigue cortada: lo dice, con el foco en el botón. Al volver, se actualiza y el foco pasa a lo que quedó hecho.
    const actualizar = await boton("Actualizar lo que se ve");
    await usuario.click(actualizar);
    expect((await within(panel()).findByRole("alert")).textContent).toContain("Todavía no pudimos");
    expect(document.activeElement).toBe(actualizar);
    cortada = false;
    await usuario.click(actualizar);
    await waitFor(() => expect(within(panel()).getByText(/^Estado:/).textContent).toBe("Estado: Cumplida"));
    expect(within(panel()).queryByRole("button", { name: "Actualizar lo que se ve" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(region));
    expect(region.textContent).toContain("Registramos el envío");
    expect(region.textContent).not.toContain("no pudimos actualizar");
    expect(m.escrituras()).toHaveLength(1);
  });

  it("REQ-SUC-018: si se guardó y se cortó la conexión, no dice que lo actualizó; al volver, se actualiza solo y el foco no se pierde", async () => {
    const usuario = userEvent.setup();
    const documento = documentoDeEjemplo();
    const remision = { ...documento.remision, estado: "cumplida", cumplidaEn: "2027-09-10T11:30:00.000Z" } as const;
    const estado: Estado = { documentos: [documento] };
    try {
      await abrirElParte(
        api(estado, () => {
          estado.documentos = [{ ...documento, remision, envios: [envioDeEjemplo()] }];
          onlineManager.setOnline(false);
          return json({ ...envioDeEjemplo(), remision }, 201);
        }),
      );
      await usuario.click(await boton("Registrar el envío"));
      await completar(usuario);
      await usuario.click(await boton("Registrar el envío"));
      const region = await within(panel()).findByText(/Registramos el envío del 10\/09\/2027 08:30/);
      expect(region.textContent).toContain("no pudimos actualizar lo que se ve");
      expect(within(panel()).getByText(/^Estado:/).textContent).toBe("Estado: Pendiente");
      await usuario.click(await boton("Actualizar lo que se ve"));
      expect((await within(panel()).findByRole("alert")).textContent).toContain("Todavía no pudimos");

      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(within(panel()).getByText(/^Estado:/).textContent).toBe("Estado: Cumplida"));
      expect(region.textContent).not.toContain("no pudimos actualizar");
      expect(within(panel()).queryByRole("button", { name: "Actualizar lo que se ve" })).toBeNull();
      // El foco estaba en el botón que se fue (WCAG 2.4.3).
      expect(document.activeElement).toBe(region);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("REQ-SUC-018: si se guardó y se releyó bien, una relectura que falla después no dice que quedó sin actualizar", async () => {
    const usuario = userEvent.setup();
    const documento = documentoDeEjemplo();
    const estado: Estado = { documentos: [documento] };
    const red = conRutasQueFallan(
      api(estado, () => {
        estado.documentos = [{ ...documento, envios: [envioDeEjemplo()] }];
        return json({ ...envioDeEjemplo(), remision: documento.remision }, 201);
      }),
    );
    const { consultas } = await abrirElParte(red.responder);
    await usuario.click(await boton("Registrar el envío"));
    await completar(usuario);
    await usuario.click(await boton("Registrar el envío"));
    const region = await within(panel()).findByText(/Registramos el envío del 10\/09\/2027 08:30/);
    const envio = within(panel()).getByRole("article", { name: "Envío del 10/09/2027 08:30" });
    expect(envio.textContent).toContain("ConstanciaAcuse 4471");
    red.romper(DOCUMENTOS);
    await refetchFallido(consultas, ["sucesos", "documentos-a-la-cnrt"]);
    expect(region.textContent).toContain("Registramos el envío");
    expect(region.textContent).not.toContain("no pudimos actualizar");
    expect(within(panel()).queryByRole("button", { name: "Actualizar lo que se ve" })).toBeNull();
  });

  it("REQ-SUC-018: si se guardó sin poder releer y una lectura posterior sale bien, saca el aviso", async () => {
    const usuario = userEvent.setup();
    const estado: Estado = { documentos: [documentoDeEjemplo()] };
    let cortada = false;
    const red = api(estado, () => {
      cortada = true;
      return json({ ...envioDeEjemplo(), remision: documentoDeEjemplo().remision }, 201);
    });
    const { consultas } = await abrirElParte((p) =>
      cortada && p.metodo === "GET" && p.ruta.startsWith(DOCUMENTOS) ? json({ title: "Error" }, 503) : red(p),
    );
    await usuario.click(await boton("Registrar el envío"));
    await completar(usuario);
    await usuario.click(await boton("Registrar el envío"));
    const region = await within(panel()).findByText(/no pudimos actualizar lo que se ve/);
    cortada = false;
    const clave = ["sucesos", "documentos-a-la-cnrt"];
    await act(() => consultas.invalidateQueries({ queryKey: clave }));
    await waitFor(() => expect(region.textContent).not.toContain("no pudimos actualizar"));
    // Y no vuelve si después falla otra.
    cortada = true;
    await refetchFallido(consultas, clave);
    expect(region.textContent).toContain("Registramos el envío");
    expect(region.textContent).not.toContain("no pudimos actualizar");
  });

  it("REQ-SUC-018: cancelar cierra el formulario y devuelve el foco al botón", async () => {
    const usuario = userEvent.setup();
    await abrirElParte(api({ documentos: [documentoDeEjemplo()] }));
    await usuario.click(await boton("Registrar el envío"));
    await usuario.click(await boton("Cancelar"));
    expect(screen.queryByLabelText("Cuándo se mandó")).toBeNull();
    expect(document.activeElement).toBe(await boton("Registrar el envío"));
  });
});

describe("remisión a la CNRT: decidir sobre un envío cargado tarde", () => {
  const FUNDAMENTO = "El acuse muestra la hora declarada";
  const aValidar = envioDeEjemplo({
    aValidar: true,
    puedeValidar: true,
    archivo: { huella: HUELLA, tipo: "application/pdf" },
  });
  const documento = documentoDeEjemplo({
    envios: [aValidar],
    remision: { vence: VENCE, estado: "a_validar", cumplidaEn: null, aValidarEn: aValidar.enviadoEn },
  });

  async function decidir(usuario: ReturnType<typeof userEvent.setup>, decision = "aprobada") {
    await usuario.click(await boton("Aprobar o rechazar la hora"));
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Decisión" }), decision);
    await usuario.type(screen.getByRole("textbox", { name: "Fundamento" }), FUNDAMENTO);
    await usuario.click(await boton("Guardar la decisión"));
  }
  const fundamento = () => screen.getByRole("textbox", { name: "Fundamento" }) as HTMLTextAreaElement;

  it("REQ-SUC-014: otra persona la aprueba con su fundamento; sin rechazo anterior no manda ninguno", async () => {
    const usuario = userEvent.setup();
    const m = await abrirElParte(
      api({ documentos: [documento] }, () =>
        json(
          { ...aValidar, remision: { ...documento.remision, estado: "cumplida", cumplidaEn: aValidar.enviadoEn } },
          201,
        ),
      ),
      JEFE,
    );
    await decidir(usuario);
    expect(await within(panel()).findByText(/Aprobaste la hora declarada\. La remisión quedó cumplida/)).toBeTruthy();
    expect(m.escrituras()).toEqual([
      {
        metodo: "POST",
        ruta: `${ENVIOS}/${aValidar.id}/validacion`,
        cuerpo: { decision: "aprobada", fundamento: FUNDAMENTO },
      },
    ]);
  });

  it("REQ-SUC-014: tras un rechazo muestra el fundamento anterior y manda cuál es", async () => {
    const usuario = userEvent.setup();
    const envio = {
      ...aValidar,
      rechazoAnterior: {
        id: "vec_9",
        envioId: "env_viejo",
        documentoId: "inf_viejo",
        decididaEn: "2027-09-10T11:20:00.000Z",
        fundamento: "El acuse era de otro parte",
      },
    };
    const m = await abrirElParte(
      api({ documentos: [{ ...documento, envios: [envio] }] }, () =>
        json({ ...envio, remision: documento.remision }, 201),
      ),
      JEFE,
    );
    expect(await within(panel()).findByText(/El acuse era de otro parte/)).toBeTruthy();
    await decidir(usuario, "rechazada");
    await waitFor(() => expect(m.escrituras()).toHaveLength(1));
    expect(cuerpoDe(m.escrituras()[0])).toEqual({
      decision: "rechazada",
      fundamento: FUNDAMENTO,
      rechazoAnteriorId: "vec_9",
    });
  });

  it("REQ-SUC-014: si perdió el cargo con la página abierta, el 403 dice por qué y no se pierde lo escrito", async () => {
    const usuario = userEvent.setup();
    await abrirElParte(
      api({ documentos: [documento] }, () =>
        json({ title: "Acción no permitida", detail: "No ocupás el cargo de Jefe de UP en la línea" }, 403),
      ),
      JEFE,
    );
    await decidir(usuario);
    expect((await within(panel()).findByRole("alert")).textContent).toContain("No ocupás el cargo de Jefe de UP");
    expect(fundamento().value).toBe(FUNDAMENTO);
  });

  it("REQ-SUC-014: si otra persona ya decidió (409), lo dice, muestra su decisión y conserva lo escrito sin dejar mandarlo", async () => {
    const usuario = userEvent.setup();
    const estado: Estado = { documentos: [documento] };
    await abrirElParte(
      api(estado, () => {
        const validacion = {
          id: "vec_2",
          decision: "rechazada",
          decididaEn: "2027-09-10T11:50:00.000Z",
          fundamento: "La fecha del sello es otra",
        } as const;
        estado.documentos = [
          { ...documento, envios: [{ ...aValidar, aValidar: false, puedeValidar: false, validacion }] },
        ];
        return json({ title: "El envío ya se validó", detail: "Se decide una sola vez: lo validado no cambia" }, 409);
      }),
      JEFE,
    );
    await decidir(usuario);
    const alerta = await within(panel()).findByRole("alert");
    expect(alerta.textContent).toContain("El envío ya se validó");
    expect(alerta.textContent).toContain("Actualizamos lo que se ve");
    expect(within(panel()).getByText(/Rechazada el 10\/09\/2027 08:50\. La fecha del sello es otra/)).toBeTruthy();
    expect(fundamento().value).toBe(FUNDAMENTO);
    expect(within(panel()).queryByRole("button", { name: "Guardar la decisión" })).toBeNull();
    // El botón que abría el formulario ya no está: el foco pasa al envío, no se pierde en la página (WCAG 2.4.3).
    await usuario.click(await boton("Cerrar"));
    expect(screen.queryByRole("textbox", { name: "Fundamento" })).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "Aprobar o rechazar la hora" })).toBeNull();
    expect(document.activeElement).toBe(within(panel()).getByRole("article", { name: "Envío del 10/09/2027 08:30" }));
  });

  it("REQ-SUC-014: sin conexión tras el 409, no dice que actualizó lo que se ve", async () => {
    const usuario = userEvent.setup();
    try {
      await abrirElParte(
        api({ documentos: [documento] }, () => {
          onlineManager.setOnline(false);
          return json({ title: "El envío ya se validó" }, 409);
        }),
        JEFE,
      );
      await decidir(usuario);
      const alerta = await within(panel()).findByRole("alert");
      expect(alerta.textContent).toContain("Tampoco pudimos actualizar lo que se ve");
      expect(alerta.textContent).not.toContain("Actualizamos lo que se ve");
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("REQ-SUC-014: si tras el 409 tampoco se puede releer, no dice que lo actualizó", async () => {
    const usuario = userEvent.setup();
    const red = conRutasQueFallan(
      api({ documentos: [documento] }, () => json({ title: "El envío ya se validó" }, 409)),
    );
    await abrirElParte(red.responder, JEFE);
    await boton("Aprobar o rechazar la hora");
    red.romper(DOCUMENTOS);
    await decidir(usuario);
    const alerta = await within(panel()).findByRole("alert");
    expect(alerta.textContent).toContain("Tampoco pudimos actualizar lo que se ve");
    expect(fundamento().value).toBe(FUNDAMENTO);
  });
});

describe("remisión a la CNRT: anular", () => {
  const MOTIVO = "El correo volvió con error de casilla llena";
  const anular = async (usuario: ReturnType<typeof userEvent.setup>) => {
    await usuario.click(await boton("Anular el envío"));
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Causa" }), "rebotado");
    await usuario.type(screen.getByRole("textbox", { name: "Motivo" }), MOTIVO);
    await usuario.click(await boton("Anular el envío"));
  };

  it("REQ-SUC-014: pide la causa, que ve la CNRT, y el motivo; los manda y dice cómo quedó", async () => {
    const usuario = userEvent.setup();
    const envio = envioDeEjemplo();
    const m = await abrirElParte(
      api({ documentos: [documentoDeEjemplo({ envios: [envio] })] }, () =>
        json({ ...envio, remision: documentoDeEjemplo().remision }, 201),
      ),
    );
    await usuario.click(await boton("Anular el envío"));
    await usuario.click(await boton("Anular el envío"));
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Causa" }));
    expect(within(panel()).getByText("Elegí por qué no vale")).toBeTruthy();
    expect(m.escrituras()).toEqual([]);
    await usuario.click(await boton("Cancelar"));
    await anular(usuario);
    expect(await within(panel()).findByText(/Anulaste el envío\. La remisión sigue pendiente/)).toBeTruthy();
    expect(m.escrituras()).toEqual([
      { metodo: "POST", ruta: `${ENVIOS}/${envio.id}/anulacion`, cuerpo: { causa: "rebotado", motivo: MOTIVO } },
    ]);
  });

  it("REQ-SUC-014: si mientras tanto alguien decidió (409), muestra la decisión y el segundo intento la nombra", async () => {
    const usuario = userEvent.setup();
    const envio = envioDeEjemplo();
    const estado: Estado = { documentos: [documentoDeEjemplo({ envios: [envio] })] };
    const m = await abrirElParte(
      api(estado, (p) => {
        if (cuerpoDe(p).validacionId) return json({ ...envio, remision: documentoDeEjemplo().remision }, 201);
        const validacion = {
          id: "vec_3",
          decision: "aprobada",
          decididaEn: "2027-09-10T11:50:00.000Z",
          fundamento: "El sello coincide",
        } as const;
        estado.documentos = [documentoDeEjemplo({ envios: [{ ...envio, validacion }] })];
        return json({ title: "La decisión sobre el envío no es la que indicaste" }, 409);
      }),
    );
    await anular(usuario);
    expect(await within(panel()).findByText(/Al anularlo, la aprobación queda sin efecto/)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Motivo" }) as HTMLTextAreaElement).value).toBe(MOTIVO);
    await usuario.click(await boton("Anular el envío"));
    await waitFor(() => expect(m.escrituras()).toHaveLength(2));
    expect(cuerpoDe(m.escrituras()[1])).toEqual({ causa: "rebotado", motivo: MOTIVO, validacionId: "vec_3" });
  });

  it("REQ-SUC-014: si otra persona lo anuló (409), al cerrar el formulario el foco pasa al envío", async () => {
    const usuario = userEvent.setup();
    const envio = envioDeEjemplo();
    const estado: Estado = { documentos: [documentoDeEjemplo({ envios: [envio] })] };
    await abrirElParte(
      api(estado, () => {
        const anulacion = {
          id: "ane_1",
          anuladoEn: "2027-09-10T11:50:00.000Z",
          causa: "rebotado",
          anuladoPor: "usuario:u-otro",
          motivo: MOTIVO,
        } as const;
        estado.documentos = [documentoDeEjemplo({ envios: [{ ...envio, anulacion }] })];
        return json({ title: "El envío ya está anulado" }, 409);
      }),
    );
    await anular(usuario);
    expect((await within(panel()).findByRole("alert")).textContent).toContain("El envío ya está anulado");
    expect(panel().textContent).toContain("Este envío ya está anulado: no hay nada que guardar.");
    await usuario.click(await boton("Cerrar"));
    expect(document.activeElement).toBe(within(panel()).getByRole("article", { name: "Envío del 10/09/2027 08:30" }));
  });

  it.each([
    ["el primer rechazo", "rechazada", null, /se puede validar una sola vez más/],
    [
      "el segundo rechazo",
      "rechazada",
      { id: "vec_0", envioId: "env_0", documentoId: "inf_0", decididaEn: AHORA.toISOString(), fundamento: "No prueba" },
      /^Ya tiene una decisión.*no se puede validar y cumple a la hora en que se cargue/,
    ],
    [
      "la aprobación que siguió a un rechazo",
      "aprobada",
      { id: "vec_0", envioId: "env_0", documentoId: "inf_0", decididaEn: AHORA.toISOString(), fundamento: "No prueba" },
      /la aprobación queda sin efecto y, como ya hubo un rechazo, .*no se puede validar/,
    ],
  ] as const)(
    "REQ-SUC-014: al anular %s dice qué pasa con el próximo envío",
    async (_, decision, rechazoAnterior, texto) => {
      const usuario = userEvent.setup();
      const envio = envioDeEjemplo({
        rechazoAnterior,
        validacion: { id: "vec_1", decision, decididaEn: AHORA.toISOString(), fundamento: "No prueba" },
      });
      await abrirElParte(api({ documentos: [documentoDeEjemplo({ envios: [envio] })] }));
      await usuario.click(await boton("Anular el envío"));
      expect(within(panel()).getByText(texto)).toBeTruthy();
    },
  );

  it("REQ-SUC-014: la CNRT ve la causa de la anulación y no el motivo ni quién; una vieja dice «Sin dato»", async () => {
    const anulacion = { id: "ane_1", anuladoEn: "2027-09-10T11:50:00.000Z", anuladoPor: null, motivo: null };
    const envios = [
      envioDeEjemplo({ id: "env_1", anulacion: { ...anulacion, causa: "rebotado" } }),
      envioDeEjemplo({
        id: "env_2",
        enviadoEn: "2027-09-10T11:40:00.000Z",
        anulacion: { ...anulacion, causa: null },
      }),
    ];
    await abrirElParte(api({ documentos: [documentoDeEjemplo({ envios })] }), CNRT);
    const con = await within(panel()).findByRole("article", { name: "Envío del 10/09/2027 08:30" });
    expect(con.textContent).toContain("Causa de la anulaciónRebotó");
    expect(con.textContent).not.toContain("Motivo de la anulación");
    expect(con.textContent).not.toContain("Lo anuló");
    const sin = within(panel()).getByRole("article", { name: "Envío del 10/09/2027 08:40" });
    expect(sin.textContent).toContain("Causa de la anulaciónSin dato");
  });
});

describe("remisión a la CNRT: un envío anulado cuyo documento no se ve (T1-633)", () => {
  const anulado = (cambios: Partial<EnvioAnulado> = {}): EnvioAnulado => ({
    tipo: "parte_diario",
    linea: "belgrano",
    periodo: "2027-09-09",
    registradoEn: "2027-09-10T11:35:00.000Z",
    anuladoEn: "2027-09-10T11:50:00.000Z",
    causa: "cargado_por_error",
    ...cambios,
  });
  const lista = () => within(panel()).findByRole("list", { name: "Envíos anulados de Belgrano" });

  it.each([
    ["cargado_por_error", "Cargado por error"],
    ["documento_equivocado", "Documento equivocado"],
  ])(
    "REQ-SUC-014: anulado por %s y sin ningún documento a la vista, la CNRT ve que hubo un envío, cuándo se registró, cuándo se anuló y la causa",
    async (causa, texto) => {
      await abrirElParte(api({ documentos: [], anulados: [anulado({ causa })] }), CNRT);
      const envio = within(await lista()).getByRole("listitem");
      expect([...envio.querySelectorAll("dt")].map((t) => t.textContent)).toEqual(["Registrado", "Anulado", "Causa"]);
      expect([...envio.querySelectorAll("dd")].map((d) => d.textContent)).toEqual([
        "10/09/2027 08:35",
        "10/09/2027 08:50",
        texto,
      ]);
      expect(within(panel()).getByText(/^Estado:/).textContent).toBe("Estado: Pendiente");
      expect(panel().textContent).not.toContain("No hay ningún parte de Belgrano con un envío registrado");
      expect(panel().textContent).toContain(
        "No hay ningún parte de Belgrano a la vista: el envío registrado se anuló.",
      );
      expect(within(panel()).queryByRole("button")).toBeNull();
    },
  );

  it("REQ-SUC-014: con más de uno, lo dice en plural y los muestra todos", async () => {
    const anulados = [anulado(), anulado({ registradoEn: "2027-09-10T11:40:00.000Z" })];
    await abrirElParte(api({ documentos: [], anulados }), CNRT);
    expect(within(await lista()).getAllByRole("listitem")).toHaveLength(2);
    expect(panel().textContent).toContain("a la vista: los 2 envíos registrados se anularon.");
  });

  it("REQ-SUC-014: con otro documento a la vista, la CNRT ve los dos: el documento y el envío anulado", async () => {
    const documentos = [documentoDeEjemplo({ envios: [envioDeEjemplo()] })];
    await abrirElParte(api({ documentos, anulados: [anulado()] }), CNRT);
    expect(within(await lista()).getAllByRole("listitem")).toHaveLength(1);
    expect(within(panel()).getByRole("article", { name: "Envío del 10/09/2027 08:30" })).toBeTruthy();
  });

  it("REQ-SUC-014: sin ninguno anulado no aparece nada; el concesionario, que ve sus documentos, no los pide", async () => {
    const m = await abrirElParte(api({ documentos: [] }), CNRT);
    await within(panel()).findByText(/^Estado:/);
    expect(panel().textContent).not.toMatch(/anul/i);
    const pedidos = (p: Pedido[]) => p.filter((x) => x.ruta.startsWith(`${ENVIOS}/anulados`)).map((x) => x.ruta);
    expect(pedidos(m.pedidos)).toEqual([`${ENVIOS}/anulados?tipo=parte_diario&linea=belgrano&periodo=2027-09-09`]);
    cleanup();
    const suyo = await abrirElParte(api({ documentos: [], anulados: [anulado()] }), JEFE);
    await within(panel()).findByText(/^Estado:/);
    expect(pedidos(suyo.pedidos)).toEqual([]);
  });

  /** Las lecturas del día 9, en orden: `d` por la lista de documentos y `a` por la de anulados. */
  const lecturas = (pedidos: Pedido[]) =>
    pedidos
      .filter((p) => consultaDe(p).periodo === "2027-09-09")
      .flatMap((p) => {
        const ruta = p.ruta.split("?")[0];
        return ruta === DOCUMENTOS ? ["d"] : ruta === `${ENVIOS}/anulados` ? ["a"] : [];
      })
      .join("");
  const esLaLista = (p: Pedido) => p.ruta.startsWith(`${DOCUMENTOS}?`) && consultaDe(p).periodo === "2027-09-09";

  it("REQ-SUC-014: si el documento se vuelve a enviar entre las dos lecturas, la CNRT lo ve: nunca se le dice que no hubo ningún envío", async () => {
    const estado: Estado = { documentos: [] };
    const red = api(estado);
    let listas = 0;
    let responderLaSegunda = () => {};
    const m = await abrirElParte((p) => {
      if (!esLaLista(p) || ++listas === 1) return red(p);
      // Se reenvió después de la primera: ya no figura entre los anulados.
      estado.documentos = [documentoDeEjemplo({ envios: [envioDeEjemplo()] })];
      return new Promise<Response>((listo) => {
        responderLaSegunda = () => listo(red(p) as Response);
      });
    }, CNRT);
    await waitFor(() => expect(lecturas(m.pedidos)).toBe("dad"));
    // Mientras los relee sigue cargando: no pasa por «no hay ninguno».
    expect(within(panel()).getByText("Cargando los documentos del parte…")).toBeTruthy();
    expect(panel().textContent).not.toContain("No hay ningún parte");
    await act(async () => responderLaSegunda());
    expect(await within(panel()).findByRole("article", { name: "Envío del 10/09/2027 08:30" })).toBeTruthy();
    expect(panel().textContent).not.toContain("No hay ningún parte");
    expect(lecturas(m.pedidos)).toBe("dad");
  });

  it("REQ-SUC-014: si de verdad no hubo ninguno, relee los documentos una sola vez y lo dice", async () => {
    const m = await abrirElParte(api({ documentos: [] }), CNRT);
    expect(await within(panel()).findByText("No hay ningún parte de Belgrano con un envío registrado.")).toBeTruthy();
    await act(() => new Promise((listo) => setTimeout(listo, 50)));
    expect(lecturas(m.pedidos)).toBe("dad");
  });

  it("REQ-SUC-014: si la relectura falla, no afirma que no hubo ningún envío", async () => {
    const red = api({ documentos: [] });
    let listas = 0;
    await abrirElParte((p) => (esLaLista(p) && ++listas > 1 ? json({ title: "Error" }, 503) : red(p)), CNRT);
    expect((await within(panel()).findByRole("alert")).textContent).toContain("No pudimos traer los documentos");
    expect(panel().textContent).not.toContain("No hay ningún parte");
  });

  it("REQ-SUC-014: con algo que mostrar, con el alcance limitado o siendo el concesionario, no relee", async () => {
    const casos: [Estado, UsuarioWeb, string][] = [
      [{ documentos: [documentoDeEjemplo({ envios: [envioDeEjemplo()] })] }, CNRT, "da"],
      [{ documentos: [], anulados: [anulado()] }, CNRT, "da"],
      [{ documentos: [], veTodas: false }, CNRT, "d"],
      [{ documentos: [] }, JEFE, "d"],
    ];
    for (const [estado, quien, esperadas] of casos) {
      const m = await abrirElParte(api(estado), quien);
      await waitFor(() => expect(within(panel()).queryByText(/^Cargando los documentos/)).toBeNull());
      expect(lecturas(m.pedidos)).toBe(esperadas);
      cleanup();
    }
  });

  it("REQ-SUC-014: si no se pueden traer los anulados, no afirma que no hubo ningún envío", async () => {
    const red = api({ documentos: [] });
    await abrirElParte((p) => (p.ruta.startsWith(`${ENVIOS}/anulados`) ? json({ title: "Error" }, 503) : red(p)), CNRT);
    expect((await within(panel()).findByRole("alert")).textContent).toContain("No pudimos traer los documentos");
    expect(panel().textContent).not.toContain("No hay ningún parte");
  });

  it("REQ-SUC-014: antes de anular, el concesionario sabe que la CNRT ve que se anuló, con cualquier causa", async () => {
    await abrirElParte(api({ documentos: [documentoDeEjemplo({ envios: [envioDeEjemplo()] })] }), JEFE);
    await userEvent.click(await boton("Anular el envío"));
    expect(within(panel()).getByRole("form", { name: "Anular el envío" }).textContent).toContain(
      "La CNRT ve siempre que hubo un envío, cuándo se anuló y la causa.",
    );
  });
});

describe("remisión a la CNRT: un refetch fallido no borra lo cargado", () => {
  it("REQ-SUC-014: si falla volver a pedir el registro, los semestres y los documentos, el formulario y el foco siguen", async () => {
    const usuario = userEvent.setup();
    const documento = documentoDeEjemplo({ tipo: "registro_semestral", periodo: "1" });
    const red = conRutasQueFallan(api({ documentos: [documento] }));
    const { consultas } = abrirElRegistro(red.responder);
    await usuario.click(await screen.findByRole("button", { name: "Registrar el envío" }));
    const destinatario = screen.getByRole("textbox", { name: "Destinatario" }) as HTMLInputElement;
    await usuario.type(destinatario, "mesa@cnrt.example");
    red.romper("/api/sucesos/registro-semestral", "/api/sucesos/registro-semestral/semestres", DOCUMENTOS);
    await refetchFallido(consultas, ["sucesos", "registro-semestral", "semestres"]);
    await refetchFallido(consultas, ["sucesos", "registro-semestral", 1]);
    await refetchFallido(consultas, ["sucesos", "documentos-a-la-cnrt"]);
    expect(document.activeElement).toBe(destinatario);
    expect(destinatario.value).toBe("mesa@cnrt.example");
  });
});
