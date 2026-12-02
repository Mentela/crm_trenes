// Indicadores, recurrencia y exposición de referencia en el tablero (T1-35; REQ-SUC-035 y REQ-SUC-036) contra
// PostgreSQL real (ADR 0006) con `fastify.inject`. Los pasos a nivel los da la implementación en memoria del puerto
// `ConsultasDeRed` (ADR 0009 §2). El alcance (empresa, línea y ramal) se filtra en la consulta: un subcontratista de
// otro ramal no cuenta ni ve los sucesos ajenos. Cada escenario usa su propia empresa.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  RED_DEL_ESCENARIO,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

// Martes 10 de agosto de 2027, mediodía.
const HOY = "2027-08-10T12:00:00-03:00";

/** Dos pasos a nivel de Belgrano C3 cerca del km 300. */
const PASOS = [
  { pasoANivelId: "pan-c3-300", ramal: "c3", km: 300.05, denominacion: "Calle San Martín" },
  { pasoANivelId: "pan-c3-300b", ramal: "c3", km: 300.4, denominacion: "Calle Belgrano" },
];

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo(HOY),
    red: crearRedEnMemoria(RED_DEL_ESCENARIO, [], PASOS),
  });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

/** Un incidente que no interrumpe: solo corre el reloj del expediente (5 días hábiles). */
const incidente = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 120,
  horaSuceso: "2027-08-03T10:00:00-03:00",
  horaConocimiento: "2027-08-03T10:05:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

/** Un día del suceso con su hora de conocimiento cinco minutos después. */
const el = (dia: string) => ({ horaSuceso: `${dia}T10:00:00-03:00`, horaConocimiento: `${dia}T10:05:00-03:00` });

/** Una colisión con un vehículo en un paso a nivel, que no interrumpe. */
const colisionEnPaso = (cambios: Record<string, unknown> = {}) =>
  incidente({
    clase: "accidente",
    categoria: "colision",
    subtipo: "paso_nivel",
    gravedad: "accidente_leve",
    conTerceros: true,
    ...cambios,
  });

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const r = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; numero: string };
}

type Conteo = { cantidad: number } & Record<string, unknown>;
type Indicadores = {
  total: number;
  porClase: Conteo[];
  porCategoria: Conteo[];
  porTipologia: Conteo[];
  porGravedad: Conteo[];
  porLinea: Conteo[];
  porRamal: Conteo[];
  porMes: Conteo[];
};

async function indicadores(usuario: Usuario, consulta: string) {
  const r = await pedir(usuario, "GET", `/sucesos/indicadores?${consulta}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as Indicadores;
}

type Recurrencia = {
  recurrente: boolean;
  kilometro: number;
  pasoANivel: { pasoANivelId: string; denominacion: string } | null;
  ventana: { desde: string; hasta: string };
  antecedentes: { id: string; numero: string; motivos: string[] }[];
};

async function recurrencia(usuario: Usuario, id: string) {
  const r = await pedir(usuario, "GET", `/sucesos/${id}/recurrencia`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as Recurrencia;
}

const cantidadDe = (lista: Conteo[], clave: string, valor: string) => lista.find((c) => c[clave] === valor)?.cantidad;

describe("indicadores de sucesos", () => {
  const empresa = "emp-indicadores";
  const usuario = concesionarioDe(empresa);

  beforeAll(async () => {
    await alta(usuario, incidente(el("2027-05-04")));
    await alta(usuario, incidente({ ...el("2027-05-20"), km: 140 }));
    await alta(usuario, colisionEnPaso({ ...el("2027-06-10"), km: 250 }));
    await alta(usuario, incidente({ ...el("2027-07-01"), ramal: "c14", km: 40, gravedad: "incidente_grave" }));
    // Fuera del período.
    await alta(usuario, incidente(el("2027-08-02")));
    // De otra empresa, en el mismo ramal y período.
    await alta(concesionarioDe("emp-indicadores-otra"), incidente(el("2027-05-04")));
  });

  it("REQ-SUC-035: los indicadores cuentan los sucesos del período por tipo, gravedad, línea, ramal y mes", async () => {
    const i = await indicadores(usuario, "desde=2027-05-01&hasta=2027-07-31");

    expect(i.total).toBe(4);
    expect(cantidadDe(i.porClase, "id", "accidente")).toBe(1);
    expect(cantidadDe(i.porClase, "id", "incidente")).toBe(3);
    expect(cantidadDe(i.porCategoria, "id", "colision")).toBe(1);
    expect(cantidadDe(i.porCategoria, "id", "incidencia")).toBe(3);
    expect(cantidadDe(i.porCategoria, "id", "descarrilamiento")).toBe(0);
    expect(i.porTipologia.find((t) => t.subtipo === "paso_nivel")).toMatchObject({
      categoria: "colision",
      nombre: "Colisiones y choques · Con vehículo en paso a nivel",
      cantidad: 1,
    });
    expect(i.porGravedad.map((g) => [g.id, g.cantidad])).toEqual([
      ["accidente_grave", 0],
      ["accidente_leve", 1],
      ["incidente_grave", 1],
      ["incidente", 2],
    ]);
    expect(i.porLinea).toEqual([{ linea: "belgrano", cantidad: 4 }]);
    expect(i.porRamal).toEqual([
      { linea: "belgrano", ramal: "c14", cantidad: 1 },
      { linea: "belgrano", ramal: "c3", cantidad: 3 },
    ]);
    expect(i.porMes).toEqual([
      { mes: "2027-05", cantidad: 2 },
      { mes: "2027-06", cantidad: 1 },
      { mes: "2027-07", cantidad: 1 },
    ]);

    // Filtrados por ramal.
    expect((await indicadores(usuario, "desde=2027-05-01&hasta=2027-07-31&ramal=c14")).total).toBe(1);
  });

  it("REQ-SUC-035: un subcontratista de otro ramal no cuenta los sucesos ajenos; la CNRT ve todas las empresas", async () => {
    const sub = await indicadores(subcontratistaDe(empresa, ["c14"]), "desde=2027-05-01&hasta=2027-07-31");
    expect(sub.total).toBe(1);
    expect(sub.porRamal).toEqual([{ linea: "belgrano", ramal: "c14", cantidad: 1 }]);
    // Pedir el ramal ajeno no lo muestra.
    const ajeno = await indicadores(subcontratistaDe(empresa, ["c14"]), "desde=2027-05-01&hasta=2027-07-31&ramal=c3");
    expect(ajeno.total).toBe(0);
    expect(ajeno.porRamal).toEqual([]);

    const cnrt = await indicadores(CNRT, "desde=2027-05-04&hasta=2027-05-04&ramal=c3");
    expect(cnrt.total).toBeGreaterThanOrEqual(2);
  });

  it("REQ-SUC-035: un período mal formado, al revés o de más de diez años se rechaza", async () => {
    expect((await pedir(usuario, "GET", "/sucesos/indicadores?desde=2027-05-01")).statusCode).toBe(400);
    expect((await pedir(usuario, "GET", "/sucesos/indicadores?desde=2027-13-01&hasta=2027-12-31")).statusCode).toBe(
      422,
    );
    const alReves = await pedir(usuario, "GET", "/sucesos/indicadores?desde=2027-06-01&hasta=2027-05-31");
    expect(alReves.statusCode).toBe(422);
    expect(alReves.json().codigo).toBe("periodo-invalido");
    expect((await pedir(usuario, "GET", "/sucesos/indicadores?desde=2027-01-01&hasta=2037-01-01")).statusCode).toBe(
      422,
    );
  });
});

describe("recurrencia por km y paso a nivel", () => {
  const empresa = "emp-recurrencia";
  const usuario = concesionarioDe(empresa);
  const ids = {
    mismoKm: "",
    otroKm: "",
    posterior: "",
    ajeno: "",
    suceso: "",
    enPaso: "",
    mismoPaso: "",
    otroPaso: "",
  };

  beforeAll(async () => {
    ids.mismoKm = (await alta(usuario, incidente({ ...el("2027-05-04"), km: 210.1 }))).id;
    ids.otroKm = (await alta(usuario, incidente({ ...el("2027-06-04"), km: 211.2 }))).id;
    ids.suceso = (await alta(usuario, incidente({ ...el("2027-08-05"), km: 210.5 }))).id;
    ids.posterior = (await alta(usuario, incidente({ ...el("2027-08-06"), km: 210.6 }))).id;
    // Otra empresa en el mismo km: el concesionario no la ve; la CNRT sí.
    ids.ajeno = (await alta(concesionarioDe("emp-recurrencia-otra"), incidente({ ...el("2027-07-04"), km: 210.3 }))).id;

    ids.mismoPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-04-12"), km: 300.1 }))).id;
    // Más cerca del otro paso (300,40) y en otro km que el suceso.
    ids.otroPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-05-12"), km: 300.32 }))).id;
    ids.enPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-08-08"), km: 299.98 }))).id;
  });

  it("REQ-SUC-035: un suceso con sucesos en el mismo km en los 12 meses anteriores queda recurrente con sus antecedentes", async () => {
    const r = await recurrencia(usuario, ids.suceso);
    expect(r.recurrente).toBe(true);
    expect(r.kilometro).toBe(210);
    expect(r.pasoANivel).toBeNull();
    expect(r.ventana).toEqual({ desde: iso("2026-08-05T10:00:00-03:00"), hasta: iso("2027-08-05T10:00:00-03:00") });
    // Ni el de otro km, ni el posterior, ni el de otra empresa.
    expect(r.antecedentes.map((a) => [a.id, a.motivos])).toEqual([[ids.mismoKm, ["km"]]]);

    // El primero del km no tiene antecedentes.
    expect(await recurrencia(usuario, ids.mismoKm)).toMatchObject({ recurrente: false, antecedentes: [] });
  });

  it("REQ-SUC-035: un suceso en un paso a nivel cuenta los del mismo paso de la red, consultado a la fecha del suceso", async () => {
    const r = await recurrencia(usuario, ids.enPaso);
    expect(r.pasoANivel).toMatchObject({ pasoANivelId: "pan-c3-300", denominacion: "Calle San Martín" });
    expect(r.recurrente).toBe(true);
    expect(r.antecedentes.map((a) => [a.id, a.motivos])).toEqual([[ids.mismoPaso, ["paso_a_nivel"]]]);
    expect(entorno.red.consultas).toContainEqual(
      expect.objectContaining({ metodo: "pasosANivelCercanos", ramal: "c3", km: 299.98, fecha: "2027-08-08" }),
    );
  });

  it("REQ-SUC-035: la recurrencia solo muestra los antecedentes que el usuario puede ver", async () => {
    // La CNRT ve el antecedente de la otra empresa.
    const cnrt = await recurrencia(CNRT, ids.suceso);
    expect(cnrt.antecedentes.map((a) => a.id)).toEqual([ids.ajeno, ids.mismoKm]);
    // Un subcontratista de otro ramal no ve el suceso: 404, sin sus antecedentes.
    const ajeno = await pedir(subcontratistaDe(empresa, ["c14"]), "GET", `/sucesos/${ids.suceso}/recurrencia`);
    expect(ajeno.statusCode).toBe(404);
    expect(ajeno.body).not.toContain(ids.mismoKm);
    // Uno del ramal lo ve con los mismos antecedentes que el concesionario.
    const delRamal = await recurrencia(subcontratistaDe(empresa, ["c3"]), ids.suceso);
    expect(delRamal.antecedentes.map((a) => a.id)).toEqual([ids.mismoKm]);
    expect((await pedir(usuario, "GET", "/sucesos/suc_no-existe/recurrencia")).statusCode).toBe(404);
  });
});

describe("exposición de referencia en el tablero", () => {
  const empresa = "emp-exposicion";
  const usuario = concesionarioDe(empresa);
  let vencido = "";
  let enCurso = "";

  type Reloj = { clave: string; estado: string; exposicion: Record<string, unknown> | null };
  type Pagina = {
    escenario: { id: string } | null;
    advertencia: string;
    sucesos: { id: string; relojes: Reloj[] }[];
  };

  async function tablero(consulta = "") {
    const r = await pedir(usuario, "GET", `/sucesos/tablero${consulta}`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as Pagina;
  }

  const expediente = (p: Pagina, id: string) =>
    p.sucesos.find((s) => s.id === id)?.relojes.find((r) => r.clave === "expediente");

  beforeAll(async () => {
    vencido = (await alta(usuario, incidente(el("2027-07-20")))).id;
    enCurso = (await alta(usuario, incidente(el("2027-08-09")))).id;
  });

  it("REQ-SUC-036: cada reloj vencido muestra la multa de referencia en UP y en US$ con el tope de la línea", async () => {
    const p = await tablero();
    expect(p.escenario).toBeNull();
    expect(p.advertencia).toBe("Interpretación: validar con el asesor");
    expect(expediente(p, vencido)).toMatchObject({
      estado: "vencido",
      exposicion: {
        rotulo: "Exposición de referencia",
        exigible: false,
        up: 10_000,
        dias: null,
        usd: 21_630,
        norma: "Anexo IV 5.2",
        escenario: { id: "belgrano_tope", peajeMaximo: 0.02163 },
      },
    });
    // Un reloj que no venció no tiene exposición.
    expect(expediente(p, enCurso)).toMatchObject({ estado: "en_curso", exposicion: null });
  });

  it("REQ-SUC-036: cambiar el escenario de peaje recalcula los US$ y no cambia las UP", async () => {
    const conTope = expediente(await tablero(), vencido)?.exposicion;
    const p = await tablero("?escenario=belgrano_piso");
    expect(p.escenario).toMatchObject({ id: "belgrano_piso" });
    const conPiso = expediente(p, vencido)?.exposicion;
    expect(conPiso).toMatchObject({ up: 10_000, usd: 7_550, escenario: { id: "belgrano_piso" } });
    expect(conPiso?.up).toBe(conTope?.up);
    expect(conPiso?.usd).not.toBe(conTope?.usd);

    const desconocido = await pedir(usuario, "GET", "/sucesos/tablero?escenario=mitre_tope");
    expect(desconocido.statusCode).toBe(422);
  });

  it("REQ-SUC-036: los escenarios de peaje de cada línea están publicados con la regla de la UP", async () => {
    const r = await pedir(usuario, "GET", "/sucesos/escenarios-de-peaje");
    expect(r.statusCode, r.body).toBe(200);
    const cuerpo = r.json() as { upPorPeajeMaximo: number; advertencia: string; escenarios: { id: string }[] };
    expect(cuerpo.upPorPeajeMaximo).toBe(100);
    expect(cuerpo.escenarios.map((e) => e.id)).toEqual([
      "belgrano_piso",
      "belgrano_tope",
      "san_martin_piso",
      "san_martin_tope",
      "urquiza_piso",
      "urquiza_tope",
    ]);
  });
});
