// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FilaDelRegistro, RegistroDelSemestre, SemestresDelRegistro } from "./informes.ts";
import { consultaDe, json, montar, nunca, type Pedido, porRuta, type Responder } from "./pruebas.test-utils.tsx";
import RegistroSemestral from "./RegistroSemestral.tsx";

/** 12:00 del 10/9/2027 en la hora oficial: el primer semestre (TdP 1/3/2027) cerró el 31/8. */
const AHORA = new Date("2027-09-10T15:00:00Z");
const REGISTRO = "/api/sucesos/registro-semestral";
const SEMESTRES = "/api/sucesos/registro-semestral/semestres";

const LOS_DOS: SemestresDelRegistro = {
  hoy: "2027-09-10",
  semestres: [
    { numero: 2, desde: "2027-09-01", hasta: "2028-02-29", cerrado: false },
    { numero: 1, desde: "2027-03-01", hasta: "2027-08-31", cerrado: true },
  ],
};

const fila = (cambios: Partial<FilaDelRegistro> = {}): FilaDelRegistro => ({
  sucesoId: "suc_1",
  numero: "BEL-2027-0003",
  fecha: "2027-05-10T13:00:00.000Z",
  lugar: { linea: "belgrano", ramal: "c3", km: 210.5 },
  tipologia: {
    registro: "accidentes",
    clase: "accidente",
    categoria: "descarrilamiento",
    subtipo: null,
    gravedad: "accidente_leve",
  },
  causasPresuntas: ["Riel fisurado"],
  consecuencias: {
    victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
    conTerceros: false,
    interrumpe: true,
    interrupcionMinutos: 480,
    danosViaM: null,
    marcas: { incendio: false, derrame: false, danoAmbiental: false },
  },
  medidasAdoptadas: [
    {
      medidaId: "med_1",
      origen: "cnrt",
      descripcion: "Recorrida de ultrasonido del ramal",
      cumplidaEn: "2027-06-01T13:00:00.000Z",
      verificadaEn: null,
    },
  ],
  informeConjunto: null,
  ...cambios,
});

const registro = (semestre = 1, filas = [fila()]): RegistroDelSemestre => {
  const s = LOS_DOS.semestres.find((x) => x.numero === semestre) ?? LOS_DOS.semestres[1];
  return {
    semestre: { numero: semestre, desde: s?.desde ?? "", hasta: s?.hasta ?? "" },
    corte: AHORA.toISOString(),
    filtro: { linea: null },
    filas,
    huella: "a3f1c9e2b7d04f6a8c5e1b2d3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a",
    remision: {
      vence: semestre === 1 ? "2027-10-01T02:59:59.999Z" : "2028-03-31T02:59:59.999Z",
      avisoDesde: "2027-09-21T02:59:59.999Z",
    },
  };
};

const DOCUMENTOS = "/api/sucesos/documentos-a-la-cnrt";

const abrir = (r: Responder) =>
  montar((cliente) => <RegistroSemestral params={{}} ahora={AHORA} cliente={cliente} />, r);

const registros = (pedidos: Pedido[]) => pedidos.filter((p) => p.ruta.startsWith(`${REGISTRO}?`));
const encabezado = () => screen.getByRole("heading", { level: 1 }).closest("header")?.textContent ?? "";
const tabla = () => screen.findByRole("table", { name: "Accidentes e incidencias del semestre" });

const normal = (cambios: Record<string, (p: Pedido) => Response> = {}) =>
  porRuta({
    [SEMESTRES]: () => json(LOS_DOS),
    [REGISTRO]: (p) => json(registro(Number(consultaDe(p).semestre))),
    [DOCUMENTOS]: () => json({ veTodasLasEmpresas: true, documentos: [], siguiente: null }),
    ...cambios,
  });

afterEach(cleanup);

describe("registro semestral: estados de la página", () => {
  it("REQ-SUC-014: mientras llegan los semestres, lo dice sin mostrar filas", () => {
    abrir(() => nunca());
    expect(
      screen.getByRole("heading", { level: 1, name: "Registro semestral de accidentes e incidencias" }),
    ).toBeTruthy();
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain("Cargando los semestres…");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("REQ-SUC-014: mientras llega el registro del semestre elegido, lo dice", async () => {
    abrir(porRuta({ [SEMESTRES]: () => json(LOS_DOS), [REGISTRO]: () => nunca() }));
    expect(await screen.findByText("Cargando el registro del semestre 1…")).toBeTruthy();
  });

  it("REQ-SUC-014: si el registro no llega, lo dice y deja reintentar con el teclado", async () => {
    const usuario = userEvent.setup();
    let intentos = 0;
    abrir(normal({ [REGISTRO]: () => (++intentos === 1 ? json({ title: "Error" }, 503) : json(registro())) }));
    const alerta = await screen.findByRole("alert");
    expect(within(alerta).getByText("No pudimos traer el registro")).toBeTruthy();
    within(alerta).getByRole("button", { name: "Reintentar" }).focus();
    await usuario.keyboard("{Enter}");
    expect(await tabla()).toBeTruthy();
  });

  it("REQ-SUC-014: sin permiso, lo dice y no ofrece reintentar", async () => {
    abrir(porRuta({ [SEMESTRES]: () => json({ title: "Prohibido" }, 403) }));
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Tu rol no permite ver el registro semestral.");
    expect(within(alerta).queryByRole("button")).toBeNull();
  });

  it("REQ-SUC-014: antes de la toma de posesión no hay semestres y lo dice", async () => {
    abrir(porRuta({ [SEMESTRES]: () => json({ hoy: "2027-02-01", semestres: [] }) }));
    expect(await screen.findByRole("heading", { name: "Todavía no hay semestres" })).toBeTruthy();
  });

  it("REQ-SUC-014: un semestre sin accidentes ni incidencias lo dice", async () => {
    abrir(normal({ [REGISTRO]: () => json(registro(1, [])) }));
    expect(await screen.findByRole("heading", { name: "Sin accidentes ni incidencias" })).toBeTruthy();
    expect(encabezado()).toContain("0 sucesos");
  });
});

describe("registro semestral: el contenido", () => {
  it("REQ-SUC-014: arranca en el último semestre cerrado y muestra cada suceso con sus siete campos", async () => {
    const r = abrir(normal());
    const filas = within(await tabla()).getAllByRole("row");
    expect(consultaDe(registros(r.pedidos)[0] as Pedido)).toEqual({ semestre: "1", corte: AHORA.toISOString() });
    expect(
      filas.map((f) =>
        within(f)
          .queryAllByRole("columnheader")
          .map((c) => c.textContent),
      )[0],
    ).toEqual([
      "Suceso",
      "Fecha",
      "Lugar",
      "Tipología",
      "Causas presuntas",
      "Consecuencias",
      "Medidas adoptadas",
      "Informe conjunto",
    ]);
    const primera = filas[1] as HTMLElement;
    expect(within(primera).getByRole("link", { name: "BEL-2027-0003" }).getAttribute("href")).toBe(
      "/modulos/sucesos/suc_1",
    );
    expect(primera.textContent).toContain("Belgrano · ramal c3 · km 210,500");
    expect(primera.textContent).toContain("Riel fisurado");
    expect(primera.textContent).toContain("Interrumpió la circulación 480 min");
    expect(primera.textContent).toContain("Recorrida de ultrasonido del ramal");
    expect(primera.textContent).toContain("Sin firmar");
  });

  it("REQ-SUC-014: dice el período, el corte y la huella con que se puede verificar el contenido", async () => {
    abrir(normal());
    await tabla();
    expect(encabezado()).toContain("Semestre 1: del 01/03/2027 al 31/08/2027");
    expect(encabezado()).toContain("1 suceso");
    const datos = screen.getByRole("region", { name: "Contenido al corte" });
    expect(datos.textContent).toContain("10/09/2027 12:00");
    expect(datos.textContent).toContain("a3f1c9e2b7d04f6a");
  });

  it("REQ-SUC-014: muestra el reloj de remisión del semestre cerrado con su norma, sin darlo por cumplido", async () => {
    abrir(normal());
    await tabla();
    const reloj = await screen.findByRole("group", { name: "Remisión del registro a la CNRT" });
    expect(reloj.textContent).toContain("Técnico 8.4.1; contrato 7.6.5.1");
    expect(reloj.textContent).toContain("restan");
  });

  it("REQ-SUC-014: elegir el semestre en curso lo pide y explica que su remisión corre desde el cierre", async () => {
    const usuario = userEvent.setup();
    const r = abrir(normal());
    await tabla();
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Semestre" }), "2");
    await waitFor(() => expect(encabezado()).toContain("Semestre 2"));
    expect(consultaDe(registros(r.pedidos).at(-1) as Pedido).semestre).toBe("2");
    expect(screen.queryByRole("group", { name: "Remisión del registro a la CNRT" })).toBeNull();
    expect(screen.getByRole("region", { name: "Remisión a la CNRT" }).textContent).toContain(
      "corre desde el cierre del semestre, el 29/02/2028",
    );
  });

  it("REQ-SUC-014: pide el registro de la línea elegida en la barra", async () => {
    const r = montar((cliente) => <RegistroSemestral params={{}} ahora={AHORA} cliente={cliente} />, normal(), {
      lineas: ["san-martin"],
      ramales: [],
    });
    await tabla();
    expect(consultaDe(registros(r.pedidos)[0] as Pedido).linea).toBe("san-martin");
  });
});

describe("registro semestral: teclado y ARIA", () => {
  it("REQ-SUC-014: se recorre con el teclado: semestre, la tabla y cada suceso", async () => {
    const usuario = userEvent.setup();
    abrir(normal());
    await tabla();
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Semestre" }));
    await usuario.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("table", { name: "Accidentes e incidencias del semestre" }).closest("section"),
    );
    await usuario.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "BEL-2027-0003" }));
  });

  it("REQ-SUC-014: nombra las regiones para los lectores de pantalla", async () => {
    abrir(normal());
    await tabla();
    for (const nombre of ["Accidentes e incidencias", "Remisión a la CNRT", "Contenido al corte"]) {
      expect(screen.getByRole("region", { name: nombre })).toBeTruthy();
    }
  });
});

describe("registro semestral: el corte lo fija el reloj del servidor (T1-154)", () => {
  /** La hora del servidor: 12:00 del 10/9/2027 en la hora oficial. */
  const SERVIDOR = new Date("2027-09-10T15:00:00Z");
  /** El navegador, tres horas adelantado. */
  const NAVEGADOR = new Date("2027-09-10T18:00:00Z");

  /** Como la API: responde con la cabecera Date de su reloj. */
  const conHora = (respuesta: Response) => {
    const headers = new Headers(respuesta.headers);
    headers.set("date", SERVIDOR.toUTCString());
    return new Response(respuesta.body, { status: respuesta.status, headers });
  };

  /** Lo registrado en el semestre 1 y un suceso posterior a la hora del servidor. */
  const ANTES = fila();
  const DESPUES = fila({ sucesoId: "suc_9", numero: "BEL-2027-0009", fecha: "2027-09-10T16:30:00.000Z" });

  /** El servidor rechaza un corte futuro (422) y solo cuenta lo que pasó hasta el corte. */
  const servidor = porRuta({
    [SEMESTRES]: () => conHora(json(LOS_DOS)),
    [DOCUMENTOS]: () => conHora(json({ veTodasLasEmpresas: true, documentos: [], siguiente: null })),
    [REGISTRO]: (p) => {
      const corte = consultaDe(p).corte ?? "";
      if (Date.parse(corte) > SERVIDOR.getTime()) {
        return conHora(
          json({ title: "La fecha de corte es posterior a ahora", detail: "El corte tiene que haber pasado" }, 422),
        );
      }
      const filas = [ANTES, DESPUES].filter((f) => Date.parse(f.fecha) <= Date.parse(corte));
      return conHora(json({ ...registro(1, filas), corte }));
    },
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("REQ-SUC-014: con el reloj del navegador adelantado, el registro no incluye sucesos posteriores a la hora del servidor", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NAVEGADOR });
    const r = montar((cliente) => <RegistroSemestral params={{}} cliente={cliente} />, servidor);
    const filas = within(await tabla()).getAllByRole("row");
    const corte = consultaDe(registros(r.pedidos)[0] as Pedido).corte ?? "";
    expect(Date.parse(corte)).toBeLessThanOrEqual(SERVIDOR.getTime());
    expect(filas.map((f) => f.textContent).join(" ")).toContain("BEL-2027-0003");
    expect(filas.map((f) => f.textContent).join(" ")).not.toContain("BEL-2027-0009");
    expect(screen.queryByRole("alert")).toBeNull();
    // La pantalla muestra el corte que usó el servidor, no la hora del navegador.
    const datos = screen.getByRole("region", { name: "Contenido al corte" });
    expect(datos.textContent).toContain("10/09/2027 12:00");
    expect(datos.textContent).not.toContain("10/09/2027 15:00");
  });

  it("REQ-SUC-014: el corte queda fijo al cambiar de semestre: el mismo corte da el mismo contenido", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NAVEGADOR });
    const usuario = userEvent.setup();
    const r = montar((cliente) => <RegistroSemestral params={{}} cliente={cliente} />, servidor);
    await tabla();
    await usuario.selectOptions(screen.getByRole("combobox", { name: "Semestre" }), "2");
    await waitFor(() => expect(registros(r.pedidos)).toHaveLength(2));
    const [primero, segundo] = registros(r.pedidos).map((p) => consultaDe(p).corte);
    expect(segundo).toBe(primero);
  });
});
