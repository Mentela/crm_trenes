// Indicadores, recurrencia y exposición de referencia en el tablero (T1-35; REQ-SUC-035 y REQ-SUC-036) contra
// PostgreSQL real (ADR 0006) con `fastify.inject`. Los pasos a nivel los da la implementación en memoria del puerto
// `ConsultasDeRed` (ADR 0009 §2). El alcance (empresa, línea y ramal) se filtra en la consulta: un subcontratista de
// otro ramal no cuenta ni ve los sucesos ajenos. Cada escenario usa su propia empresa.
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tableroDeSucesos } from "../aplicacion/index.ts";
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
  km: number;
  toleranciaKm: number;
  truncado: boolean;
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
    // A 50 m del suceso: el mismo km por distancia real (SO-PE-001 V.2.1).
    ids.mismoKm = (await alta(usuario, incidente({ ...el("2027-05-04"), km: 210.45 }))).id;
    // En el mismo km entero de la progresiva, pero a 400 m: no es el mismo km.
    ids.otroKm = (await alta(usuario, incidente({ ...el("2027-06-04"), km: 210.1 }))).id;
    ids.suceso = (await alta(usuario, incidente({ ...el("2027-08-05"), km: 210.5 }))).id;
    ids.posterior = (await alta(usuario, incidente({ ...el("2027-08-06"), km: 210.6 }))).id;
    // Otra empresa en el mismo km: el concesionario no la ve; la CNRT sí.
    ids.ajeno = (
      await alta(concesionarioDe("emp-recurrencia-otra"), incidente({ ...el("2027-07-04"), km: 210.55 }))
    ).id;

    ids.mismoPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-04-12"), km: 300.1 }))).id;
    // Más cerca del otro paso (300,40) y en otro km que el suceso.
    ids.otroPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-05-12"), km: 300.32 }))).id;
    ids.enPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-08-08"), km: 299.98 }))).id;
  });

  it("REQ-SUC-035: un suceso con sucesos en el mismo km en los 12 meses anteriores queda recurrente con sus antecedentes", async () => {
    const r = await recurrencia(usuario, ids.suceso);
    expect(r.recurrente).toBe(true);
    expect(r).toMatchObject({ km: 210.5, toleranciaKm: 0.1, truncado: false });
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

describe("recurrencia con el tope de antecedentes", () => {
  // El tope bajo para probar el corte: tres antecedentes como mucho (T1-142).
  const TOPE = 3;
  const empresa = "emp-recurrencia-tope";
  const usuario = concesionarioDe(empresa);
  const otra = concesionarioDe("emp-recurrencia-tope-otra");
  const enC14 = (cambios: Record<string, unknown>) => incidente({ ramal: "c14", ...cambios });

  beforeAll(() => {
    entorno.dependencias.limitesDeLectura = { antecedentesDeRecurrencia: TOPE };
  });
  afterAll(() => {
    delete entorno.dependencias.limitesDeLectura;
  });

  /** Altas de sucesos en c14 con los km dados, uno por día desde `dia` (`AAAA-MM-`), del más viejo al más nuevo. */
  async function altas(u: Usuario, mes: string, kms: number[]) {
    const ids: string[] = [];
    for (const [i, km] of kms.entries()) {
      ids.push((await alta(u, enC14({ ...el(`${mes}${String(10 + i).padStart(2, "0")}`), km }))).id);
    }
    return ids;
  }

  it("REQ-SUC-035: con más antecedentes que el tope devuelve los más recientes y lo marca truncado; con exactamente el tope, no", async () => {
    // Exactamente el tope: tres antecedentes a 100 m o menos del km 600.
    const tres = await altas(usuario, "2027-03-", [600.05, 599.95, 600.1]);
    const conTres = (await alta(usuario, enC14({ ...el("2027-08-01"), km: 600 }))).id;
    const r = await recurrencia(usuario, conTres);
    expect(r).toMatchObject({ recurrente: true, truncado: false });
    expect(r.antecedentes.map((a) => a.id)).toEqual([...tres].reverse());

    // Uno más: el tope más uno da los tres más recientes y `truncado`.
    const cuatro = await altas(usuario, "2027-02-", [650, 650.01, 650.02, 650.03]);
    const conCuatro = (await alta(usuario, enC14({ ...el("2027-08-01"), km: 650.04 }))).id;
    const t = await recurrencia(usuario, conCuatro);
    expect(t).toMatchObject({ recurrente: true, truncado: true });
    expect(t.antecedentes.map((a) => a.id)).toEqual(cuatro.slice(1).reverse());
  });

  it("REQ-SUC-035: los candidatos que no cuentan se descartan en la consulta y no ocupan el tope", async () => {
    // Tres antecedentes viejos a 100 m o menos, y tres más recientes a entre 100 y 200 m, que no cuentan.
    const validos = await altas(usuario, "2027-01-", [700.05, 699.95, 700.1]);
    await altas(usuario, "2027-06-", [700.15, 699.85, 700.2]);
    const id = (await alta(usuario, enC14({ ...el("2027-08-01"), km: 700 }))).id;
    const r = await recurrencia(usuario, id);
    expect(r).toMatchObject({ recurrente: true, truncado: false });
    expect(r.antecedentes.map((a) => a.id)).toEqual([...validos].reverse());
    expect(r.antecedentes.every((a) => a.motivos.join() === "km")).toBe(true);
  });

  it("REQ-SUC-035: los antecedentes fuera del alcance no aparecen, no cuentan para recurrente ni ocupan el tope", async () => {
    // Del usuario, tres viejos; de otra empresa, en el mismo lugar, tres más recientes.
    const propios = await altas(usuario, "2027-01-", [800.01, 800.02, 800.03]);
    const ajenos = await altas(otra, "2027-06-", [800.04, 800.05, 800.06]);
    const id = (await alta(usuario, enC14({ ...el("2027-08-01"), km: 800 }))).id;
    // Un subcontratista de la empresa restringido a Belgrano y al ramal C14.
    const sub = subcontratistaDe(empresa, ["c14"]);
    for (const u of [usuario, sub]) {
      const r = await recurrencia(u, id);
      expect(r).toMatchObject({ recurrente: true, truncado: false });
      expect(r.antecedentes.map((a) => a.id)).toEqual([...propios].reverse());
    }
    // La CNRT ve todos: los tres más recientes (los de la otra empresa), truncado.
    const cnrt = await recurrencia(CNRT, id);
    expect(cnrt).toMatchObject({ truncado: true });
    expect(cnrt.antecedentes.map((a) => a.id)).toEqual([...ajenos].reverse());
    // La otra empresa no ve el suceso.
    expect((await pedir(otra, "GET", `/sucesos/${id}/recurrencia`)).statusCode).toBe(404);

    // Con solo antecedentes ajenos, para el usuario no es recurrente.
    await altas(otra, "2027-05-", [900, 900.01]);
    const solo = (await alta(usuario, enC14({ ...el("2027-08-01"), km: 900.02 }))).id;
    expect(await recurrencia(sub, solo)).toMatchObject({ recurrente: false, antecedentes: [], truncado: false });
  });

  it("REQ-SUC-035: un suceso en un paso a nivel no cuenta por el paso un antecedente cercano que no fue en un paso", async () => {
    // El paso «Calle San Martín» está en el 300,05 de C3; el suceso en el 299,98.
    const descarrilamiento = (
      await alta(
        usuario,
        incidente({
          ...el("2027-07-20"),
          km: 300.12,
          clase: "accidente",
          categoria: "descarrilamiento",
          subtipo: "falla_tecnica",
          gravedad: "accidente_leve",
        }),
      )
    ).id;
    const enPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-08-08"), km: 299.98 }))).id;
    const r = await recurrencia(usuario, enPaso);
    expect(r.pasoANivel).toMatchObject({ pasoANivelId: "pan-c3-300" });
    // A 140 m del suceso y a 70 m del paso, pero un descarrilamiento: no es un antecedente del paso.
    expect(r).toMatchObject({ recurrente: false, antecedentes: [] });
    // El mismo descarrilamiento sí es antecedente de un suceso a 50 m, por el km.
    const cerca = (await alta(usuario, incidente({ ...el("2027-08-09"), km: 300.17 }))).id;
    expect((await recurrencia(usuario, cerca)).antecedentes.map((a) => [a.id, a.motivos])).toEqual([
      [descarrilamiento, ["km"]],
    ]);
  });
});

describe("recurrencia en lote en el tablero (T1-153)", () => {
  const empresa = "emp-recurrencia-lote";
  const usuario = concesionarioDe(empresa);
  const otra = concesionarioDe("emp-recurrencia-lote-otra");
  /** Restringido a Belgrano y al ramal C14. */
  const sub = subcontratistaDe(empresa, ["c14"]);

  type Resumen = {
    recurrente: boolean;
    antecedentes: number;
    truncado: boolean;
    toleranciaKm: number;
    pasoANivel: { denominacion: string } | null;
  };
  type Pagina = { sucesos: { id: string; recurrencia: Resumen }[]; siguiente: string | null };

  async function tablero(u: Usuario, consulta = "limite=200") {
    const r = await pedir(u, "GET", `/sucesos/tablero?${consulta}`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as Pagina;
  }
  const resumenDe = (p: Pagina, id: string) => p.sucesos.find((s) => s.id === id)?.recurrencia;

  it("REQ-SUC-034: si la red ferroviaria falla, el tablero sigue con todos los relojes, sin la recurrencia, y queda en el log", async () => {
    // Contrato 24.3.1: los relojes de los plazos no dependen de la recurrencia.
    const empresa = "emp-tablero-red-caida";
    const usuario = concesionarioDe(empresa);
    await alta(usuario, colisionEnPaso({ ...el("2027-04-12"), km: 300.1 }));
    await alta(usuario, colisionEnPaso({ ...el("2027-08-08"), km: 299.98 }));
    const { consultasDeRed } = entorno.dependencias;
    const errores: unknown[] = [];
    entorno.dependencias.consultasDeRed = Object.assign(Object.create(consultasDeRed), {
      pasosANivelCercanos: async () => {
        throw new Error("la red no responde");
      },
    });
    try {
      const p = await tableroDeSucesos(entorno.dependencias, usuario, {}, { error: (o) => void errores.push(o) });
      expect(p.sucesos).toHaveLength(2);
      const r = (await tablero(usuario)) as unknown as { sucesos: { recurrencia?: Resumen; relojes: unknown[] }[] };
      expect(r.sucesos).toHaveLength(2);
      for (const s of r.sucesos) {
        expect(s.relojes.length).toBeGreaterThan(0);
        expect(s).not.toHaveProperty("recurrencia");
      }
    } finally {
      entorno.dependencias.consultasDeRed = consultasDeRed;
    }
    // La clase del error y nada de su mensaje, que puede citar un valor de la base (T1-558).
    expect(errores).toEqual([{ error: { nombre: "Error" } }]);
    // De vuelta la red, vuelve la recurrencia.
    expect((await tablero(usuario)).sucesos.map((s) => s.recurrencia.recurrente).sort()).toEqual([false, true]);
  });

  /** Las consultas a la base y los pedidos de pasos a nivel a la red que hace `f`. */
  async function contando(f: () => Promise<unknown>) {
    const { db } = entorno.dependencias;
    const pasosAntes = entorno.red.consultas.length;
    let consultas = 0;
    entorno.dependencias.db = db.withPlugin({
      transformQuery: ({ node }) => node,
      // Una vez por consulta ejecutada (`transformQuery` también corre por cada subconsulta).
      transformResult: async ({ result }) => {
        consultas++;
        return result;
      },
    });
    try {
      await f();
    } finally {
      entorno.dependencias.db = db;
    }
    return { consultas, pasos: entorno.red.consultas.length - pasosAntes };
  }

  const ids = { conPropios: "", soloAjenos: "", enPaso: "", enPasoSinVecinos: "" };

  beforeAll(async () => {
    const enC14 = (dia: string, km: number, cambios: Record<string, unknown> = {}) =>
      incidente({ ...el(dia), ramal: "c14", km, ...cambios });
    // Dos antecedentes propios y, en el mismo lugar, tres de otra empresa.
    for (const dia of ["2027-04-10", "2027-05-10"]) await alta(usuario, enC14(dia, 100.05));
    for (const dia of ["2027-04-11", "2027-05-11", "2027-06-11"]) await alta(otra, enC14(dia, 100.02));
    // El mismo km y los mismos días en otro ramal y en otra línea de la empresa.
    await alta(usuario, incidente({ ...el("2027-06-12"), km: 100 }));
    await alta(usuario, incidente({ ...el("2027-06-13"), linea: "san-martin", ramal: "c14", km: 100 }));
    // Fuera de la ventana, posterior, y a 150 m: tampoco cuentan.
    await alta(usuario, enC14("2026-07-01", 100));
    ids.conPropios = (await alta(usuario, enC14("2027-08-02", 100))).id;
    await alta(usuario, enC14("2027-08-03", 100.15));
    // Cerca solo hay sucesos que el usuario no ve.
    await alta(otra, enC14("2027-06-20", 200));
    await alta(usuario, incidente({ ...el("2027-06-21"), km: 200 }));
    ids.soloAjenos = (await alta(usuario, enC14("2027-08-02", 200.01))).id;
    // En el paso «Calle San Martín» (300,05 de C3), con un antecedente del mismo paso y otro del paso vecino.
    await alta(usuario, colisionEnPaso({ ...el("2027-04-12"), km: 300.1 }));
    await alta(usuario, colisionEnPaso({ ...el("2027-05-12"), km: 300.32 }));
    ids.enPaso = (await alta(usuario, colisionEnPaso({ ...el("2027-08-02"), km: 299.98 }))).id;
    ids.enPasoSinVecinos = (await alta(usuario, colisionEnPaso({ ...el("2027-08-02"), km: 450 }))).id;
  });

  it("REQ-SUC-035: el tablero dice de cada suceso lo mismo que su recurrencia, para cada usuario", async () => {
    for (const u of [usuario, sub, CNRT]) {
      const { sucesos } = await tablero(u);
      expect(sucesos.length).toBeGreaterThan(3);
      for (const s of sucesos) {
        const r = await recurrencia(u, s.id);
        expect(s.recurrencia, s.id).toEqual({
          recurrente: r.recurrente,
          antecedentes: r.antecedentes.length,
          truncado: r.truncado,
          toleranciaKm: r.toleranciaKm,
          pasoANivel: r.recurrente && r.pasoANivel ? { denominacion: r.pasoANivel.denominacion } : null,
        });
      }
    }
    const propio = await tablero(usuario);
    expect(resumenDe(propio, ids.enPaso)).toMatchObject({
      recurrente: true,
      antecedentes: 1,
      pasoANivel: { denominacion: "Calle San Martín" },
    });
    expect(resumenDe(propio, ids.enPasoSinVecinos)).toMatchObject({ recurrente: false, antecedentes: 0 });
  });

  it("REQ-SUC-035: en el tablero no cuentan los antecedentes de otra empresa, otra línea ni otro ramal, ni lo vuelven recurrente", async () => {
    for (const u of [usuario, sub]) {
      const p = await tablero(u);
      expect(resumenDe(p, ids.conPropios)).toMatchObject({ recurrente: true, antecedentes: 2, truncado: false });
      expect(resumenDe(p, ids.soloAjenos)).toEqual({
        recurrente: false,
        antecedentes: 0,
        truncado: false,
        toleranciaKm: 0.1,
        pasoANivel: null,
      });
    }
    // Contraprueba: esos antecedentes existen, y quien ve las dos empresas los cuenta.
    const cnrt = await tablero(CNRT);
    expect(resumenDe(cnrt, ids.conPropios)).toMatchObject({ recurrente: true, antecedentes: 5 });
    expect(resumenDe(cnrt, ids.soloAjenos)).toMatchObject({ recurrente: true, antecedentes: 1 });
  });

  it("REQ-SUC-035: los antecedentes ajenos tampoco ocupan el tope ni marcan truncado en el tablero", async () => {
    entorno.dependencias.limitesDeLectura = { antecedentesDeRecurrencia: 2 };
    try {
      expect(resumenDe(await tablero(sub), ids.conPropios)).toMatchObject({ antecedentes: 2, truncado: false });
      expect(resumenDe(await tablero(CNRT), ids.conPropios)).toMatchObject({ antecedentes: 2, truncado: true });
    } finally {
      delete entorno.dependencias.limitesDeLectura;
    }
  });

  it("REQ-SUC-035: las consultas a la base no crecen con el tamaño de la página", async () => {
    // C14 no tiene pasos a nivel en el escenario: con más de un recurrente en la página grande.
    const chica = await contando(async () => {
      const p = await tablero(usuario, "ramal=c14&limite=1");
      expect(p.sucesos).toHaveLength(1);
    });
    const grande = await contando(async () => {
      const p = await tablero(usuario, "ramal=c14&limite=200");
      expect(p.sucesos.length).toBeGreaterThan(5);
      expect(p.sucesos.some((s) => s.recurrencia.recurrente)).toBe(true);
    });
    // La página, los relojes, los sucesos con vecinos y sus antecedentes.
    expect(grande).toEqual({ consultas: 4, pasos: 0 });
    expect(chica.consultas).toBeLessThanOrEqual(4);
    expect(chica.pasos).toBe(0);
  });

  it("REQ-SUC-035: a la red se le pide el paso a nivel solo de los sucesos en un paso con otro visible cerca", async () => {
    const enC3 = await contando(() => tablero(usuario, "ramal=c3"));
    // De los cuatro en un paso, solo el último de «Calle San Martín» tiene uno anterior a 200 m o menos.
    expect(enC3).toEqual({ consultas: 4, pasos: 1 });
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
