// Versiones del PRE con su comunicación y coordinación, cambios significativos, situación del plan, simulacros y los
// avisos de sus relojes, contra PostgreSQL real (ADR 0006) con `fastify.inject`. Cada escenario usa su propia empresa
// para no depender de lo que registran los demás.
import type { Kysely } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avisarRelojesDelPlan } from "../aplicacion/index.ts";
import {
  CNRT,
  CONCESION,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearTareasDeSucesos, RELOJES_DEL_PLAN } from "../worker.ts";

let entorno: Entorno;

/** Hoy, para las reglas que miran la fecha: nada de lo registrado puede ser futuro. */
const HOY = "2027-06-15T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const BASE = "/sucesos/plan-de-respuesta";
const VERSIONES = `${BASE}/versiones`;
const CAMBIOS = `${BASE}/cambios-significativos`;
const SIMULACROS = `${BASE}/simulacros`;
const SITUACION = `${BASE}/situacion`;

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const crearVersion = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, VERSIONES, {
    linea: "belgrano",
    titulo: "Plan de respuesta ante emergencias de Belgrano",
    documento: "PRE-BEL rev. 1",
    revisadaEl: "2027-04-01",
    motivo: "Primera versión propia",
    responsable: "Gerencia de Seguridad Operacional",
    vigenteDesde: "2027-04-10",
    ...cambios,
  });

const crearSimulacro = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, SIMULACROS, {
    linea: "belgrano",
    ramal: "c3",
    km: 120.5,
    fecha: "2027-05-10",
    escenario: "Descarrilamiento con derrame en paso a nivel",
    participantes: [
      { tipo: "operador", nombre: "Operador Norte" },
      { tipo: "organismo", nombre: "Bomberos voluntarios de Metán" },
    ],
    resultados: "Respuesta en 18 minutos; falló la radio de la base",
    acciones: [
      {
        descripcion: "Reemplazar la radio",
        responsable: "Comunicaciones",
        vence: "2027-07-01",
        estado: "pendiente",
        evidencia: null,
      },
    ],
    ...cambios,
  });

describe("versiones del PRE", () => {
  it("REQ-SUC-019: sin versión propia comunicada, rige el PRE del anexo 1", async () => {
    const usuario = concesionarioDe("anexo-sa");
    const sinNada = await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`);
    expect(sinNada.statusCode, sinNada.body).toBe(200);
    expect(sinNada.json().vigente).toEqual({ origen: "anexo_1", version: null, documentos: ["SO-001", "SO-PE-001"] });

    // Registrada pero sin comunicar a la CNRT: sigue rigiendo el del anexo 1.
    await crearVersion(usuario);
    const situacion = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    expect(situacion.vigente.origen).toBe("anexo_1");
  });

  it("REQ-SUC-019: rige la versión comunicada a la CNRT desde su fecha, con la coordinación de cada operador", async () => {
    const usuario = concesionarioDe("vigente-sa");
    const version = await crearVersion(usuario);
    expect(version).toMatchObject({
      numero: 1,
      empresaId: "vigente-sa",
      linea: "belgrano",
      revisadaEl: "2027-04-01",
      vigenteDesde: "2027-04-10",
      comunicadaEl: null,
      coordinaciones: [],
      version: 1,
    });

    const comunicada = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: "2027-04-05",
      constancia: "Nota CNRT 123/27",
      version: 1,
    });
    expect(comunicada.statusCode, comunicada.body).toBe(200);
    expect(comunicada.json()).toMatchObject({
      comunicadaEl: "2027-04-05",
      constanciaCnrt: "Nota CNRT 123/27",
      version: 2,
    });

    for (const operador of ["Operador Norte", "Operador Sur"]) {
      const coordinada = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/coordinaciones`, {
        operador,
        coordinadaEl: "2027-04-08",
        constancia: `Acta con ${operador}`,
      });
      expect(coordinada.statusCode, coordinada.body).toBe(201);
    }
    const repetida = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/coordinaciones`, {
      operador: "Operador Norte",
      coordinadaEl: "2027-04-09",
      constancia: "Otra acta",
    });
    expect(repetida.statusCode).toBe(409);

    const situacion = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    expect(situacion.vigente).toMatchObject({
      origen: "propio",
      documentos: null,
      version: {
        id: version.id,
        numero: 1,
        vigenteDesde: "2027-04-10",
        comunicadaEl: "2027-04-05",
        constanciaCnrt: "Nota CNRT 123/27",
        coordinaciones: [
          { operador: "Operador Norte", coordinadaEl: "2027-04-08", constancia: "Acta con Operador Norte" },
          { operador: "Operador Sur", coordinadaEl: "2027-04-08", constancia: "Acta con Operador Sur" },
        ],
      },
    });

    expect(await entorno.eventos("sucesos.version-del-pre-comunicada", "versionId", version.id)).toEqual([
      expect.objectContaining({ comunicadaEl: "2027-04-05", numero: 1, empresaId: "vigente-sa" }),
    ]);
    expect(await entorno.auditados(`sucesos.version-del-pre/${version.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-vigente-sa" },
      { accion: "comunicar", actor: "usuario:u-vigente-sa" },
      { accion: "coordinar", actor: "usuario:u-vigente-sa" },
      { accion: "coordinar", actor: "usuario:u-vigente-sa" },
    ]);
  });

  it("REQ-SUC-019: la comunicación se registra una sola vez y con la versión que se leyó", async () => {
    const usuario = concesionarioDe("una-vez-sa");
    const version = await crearVersion(usuario);
    const vieja = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: "2027-04-05",
      constancia: "Nota",
      version: 7,
    });
    expect(vieja.statusCode).toBe(409);
    const invalida = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: "2027-03-01",
      constancia: " ",
      version: 1,
    });
    expect(invalida.statusCode).toBe(422);
    expect(invalida.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["comunicadaEl", "constancia"]);
    await pedir(usuario, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: "2027-04-05",
      constancia: "Nota",
      version: 1,
    });
    const otraVez = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: "2027-04-06",
      constancia: "Otra nota",
      version: 2,
    });
    expect(otraVez.statusCode).toBe(409);
  });

  it("REQ-SUC-020: cada revisión es una versión numerada con fecha, motivo y responsable", async () => {
    const usuario = concesionarioDe("revisa-sa");
    const primera = await crearVersion(usuario);
    const segunda = await crearVersion(usuario, {
      documento: "PRE-BEL rev. 2",
      revisadaEl: "2027-06-01",
      vigenteDesde: "2027-06-10",
      motivo: "Revisión por el nuevo puente",
      responsable: "Ing. Pérez",
    });
    expect([primera.numero, segunda.numero]).toEqual([1, 2]);
    expect(segunda).toMatchObject({
      revisadaEl: "2027-06-01",
      motivo: "Revisión por el nuevo puente",
      responsable: "Ing. Pérez",
    });
    // Urquiza numera aparte.
    expect((await crearVersion(usuario, { linea: "urquiza" })).numero).toBe(1);

    const sinMotivo = await pedir(usuario, "POST", VERSIONES, {
      linea: "belgrano",
      titulo: "PRE",
      documento: "PRE-BEL rev. 3",
      revisadaEl: "2027-06-20",
      motivo: " ",
      responsable: "",
      vigenteDesde: "2027-06-20",
    });
    expect(sinMotivo.statusCode).toBe(422);
    expect(sinMotivo.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "revisadaEl",
      "motivo",
      "responsable",
    ]);

    const listado = await pedir(usuario, "GET", `${VERSIONES}?linea=belgrano`);
    expect(listado.statusCode, listado.body).toBe(200);
    expect(
      listado
        .json()
        .versiones.map((v: { numero: number }) => v.numero)
        .sort(),
    ).toEqual([1, 2]);
    // El motivo y un responsable que no es un cargo del catálogo quedan en la versión, no en el evento (T1-456).
    const eventos = await entorno.eventos("sucesos.version-del-pre-registrada", "versionId", segunda.id);
    expect(eventos).toEqual([expect.objectContaining({ numero: 2, cambiosAtendidos: [] })]);
    for (const campo of ["motivo", "responsable"]) expect(eventos[0]).not.toHaveProperty(campo);
  });

  it("REQ-SUC-020: el reloj vence a los 12 meses de la última revisión y avisa antes", async () => {
    const usuario = concesionarioDe("reloj-revision-sa");
    await crearVersion(usuario, { revisadaEl: "2026-07-01", vigenteDesde: "2026-07-01" });
    const situacion = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    expect(situacion.revision).toMatchObject({
      base: "2026-07-01",
      vence: new Date("2027-07-01T23:59:59.999-03:00").toISOString(),
      avisoDesde: new Date("2027-06-01T23:59:59.999-03:00").toISOString(),
      estado: "por_vencer",
      ultimaVersion: 1,
    });
  });

  it("REQ-SUC-020: un cambio significativo abre una revisión pendiente hasta que una versión lo atiende", async () => {
    const usuario = concesionarioDe("cambio-sa");
    await crearVersion(usuario);
    const cambio = await crear(usuario, CAMBIOS, {
      linea: "belgrano",
      tipo: "infraestructura",
      descripcion: "Nuevo puente sobre el río Juramento",
      ocurridoEl: "2027-05-20",
    });
    expect(cambio).toMatchObject({ tipo: "infraestructura", pendiente: true, atendidoPor: null });

    let situacion = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    expect(situacion.revisionPendiente).toBe(true);
    expect(situacion.cambiosPendientes.map((c: { id: string }) => c.id)).toEqual([cambio.id]);

    // Una versión no puede atender un cambio de otra línea o que no existe.
    const ajeno = await pedir(usuario, "POST", VERSIONES, {
      linea: "urquiza",
      titulo: "PRE Urquiza",
      documento: "PRE-URQ rev. 1",
      revisadaEl: "2027-06-01",
      motivo: "Cambio",
      responsable: "Ing. Pérez",
      vigenteDesde: "2027-06-01",
      cambiosAtendidos: [cambio.id],
    });
    expect(ajeno.statusCode).toBe(422);

    const revision = await crearVersion(usuario, {
      documento: "PRE-BEL rev. 2",
      revisadaEl: "2027-06-01",
      vigenteDesde: "2027-06-05",
      motivo: "Cambio significativo: nuevo puente",
      cambiosAtendidos: [cambio.id],
    });
    expect(revision.cambiosAtendidos).toEqual([cambio.id]);
    situacion = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    expect(situacion.revisionPendiente).toBe(false);
    expect(situacion.cambiosPendientes).toEqual([]);

    const cambios = (await pedir(usuario, "GET", `${CAMBIOS}?linea=belgrano`)).json().cambios;
    expect(cambios).toEqual([expect.objectContaining({ id: cambio.id, pendiente: false, atendidoPor: revision.id })]);
    expect(await entorno.eventos("sucesos.cambio-significativo-registrado", "cambioId", cambio.id)).toHaveLength(1);
  });
});

describe("simulacros", () => {
  it("REQ-SUC-021: cada simulacro registra fecha, escenario, participantes, resultados y acciones con evidencia", async () => {
    const usuario = concesionarioDe("simula-sa");
    const simulacro = await crearSimulacro(usuario);
    expect(simulacro).toMatchObject({
      empresaId: "simula-sa",
      linea: "belgrano",
      ramal: "c3",
      km: 120.5,
      fecha: "2027-05-10",
      participantes: [
        { tipo: "operador", nombre: "Operador Norte" },
        { tipo: "organismo", nombre: "Bomberos voluntarios de Metán" },
      ],
      acciones: [{ descripcion: "Reemplazar la radio", estado: "pendiente", evidencia: null }],
      version: 1,
    });

    // Cumplir la acción exige la evidencia.
    const sinEvidencia = await pedir(usuario, "PATCH", `${SIMULACROS}/${simulacro.id}`, {
      version: 1,
      acciones: [{ ...simulacro.acciones[0], estado: "cumplida" }],
    });
    expect(sinEvidencia.statusCode).toBe(422);
    expect(sinEvidencia.json().errores).toEqual([expect.objectContaining({ campo: "acciones/0/evidencia" })]);

    const cumplida = await pedir(usuario, "PATCH", `${SIMULACROS}/${simulacro.id}`, {
      version: 1,
      acciones: [
        {
          ...simulacro.acciones[0],
          estado: "cumplida",
          evidencia: { referencia: "Remito 445", huella: "a".repeat(64) },
        },
      ],
    });
    expect(cumplida.statusCode, cumplida.body).toBe(200);
    expect(cumplida.json()).toMatchObject({
      version: 2,
      acciones: [{ estado: "cumplida", evidencia: { referencia: "Remito 445", huella: "a".repeat(64) } }],
    });

    const leido = await pedir(usuario, "GET", `${SIMULACROS}/${simulacro.id}`);
    expect(leido.json()).toEqual(cumplida.json());
    const vieja = await pedir(usuario, "PATCH", `${SIMULACROS}/${simulacro.id}`, { version: 1, resultados: "x" });
    expect(vieja.statusCode).toBe(409);

    expect(await entorno.eventos("sucesos.simulacro-actualizado", "simulacroId", simulacro.id)).toEqual([
      expect.objectContaining({ cambios: ["acciones"], accionesPendientes: 0, version: 2 }),
    ]);
    expect(await entorno.auditados(`sucesos.simulacro/${simulacro.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-simula-sa" },
      { accion: "modificar", actor: "usuario:u-simula-sa" },
    ]);
  });

  it("REQ-SUC-021: un simulacro sin operador ni organismo público no se registra", async () => {
    const respuesta = await pedir(concesionarioDe("simula-sa"), "POST", SIMULACROS, {
      linea: "belgrano",
      ramal: "c3",
      km: 1,
      fecha: "2027-05-10",
      escenario: "Incendio en la base",
      participantes: [{ tipo: "propio", nombre: "Personal de la base" }],
      resultados: "Bien",
      acciones: [],
    });
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json().errores).toEqual([expect.objectContaining({ campo: "participantes" })]);
  });

  it("REQ-SUC-021: la situación muestra el reloj de 12 meses desde el último simulacro", async () => {
    const usuario = concesionarioDe("reloj-simulacro-sa");
    const sinSimulacro = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    // Sin simulacros, corre desde la toma de posesión.
    expect(sinSimulacro.simulacro).toMatchObject({ base: "2027-03-01", estado: "en_curso", ultimo: null });
    const simulacro = await crearSimulacro(usuario, { fecha: "2027-05-10" });
    await crearSimulacro(usuario, { fecha: "2027-04-02" });
    const situacion = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano`)).json();
    expect(situacion.simulacro).toMatchObject({
      base: "2027-05-10",
      vence: new Date("2028-05-10T23:59:59.999-03:00").toISOString(),
      estado: "en_curso",
      ultimo: simulacro.id,
    });
  });
});

describe("alertas del plan", () => {
  it("REQ-SUC-021: pasados 12 meses sin simulacro la tarea programada deja una alerta, una sola vez", async () => {
    const usuario = concesionarioDe("alerta-sa");
    await crearSimulacro(usuario, { fecha: "2027-05-10" });
    await crearVersion(usuario, { revisadaEl: "2027-06-01", vigenteDesde: "2027-06-01" });

    const tarea = crearTareasDeSucesos({ concesion: CONCESION, reloj: relojFijo("2028-05-12T08:00:00-03:00") }).find(
      (t) => t.nombre === RELOJES_DEL_PLAN,
    );
    expect(tarea).toBeDefined();
    const contexto = {
      trabajoId: "t1",
      db: entorno.db as unknown as Kysely<object>,
      senal: new AbortController().signal,
    };
    await tarea?.manejar(contexto);
    await tarea?.manejar(contexto);

    const alertas = await entorno.eventos("sucesos.alerta-del-pre", "empresaId", "alerta-sa");
    expect(alertas).toEqual([
      // La revisión vence el 1 de junio de 2028: ya está dentro de los 30 días de aviso.
      expect.objectContaining({ linea: "belgrano", tipo: "revision", estado: "por_vencer" }),
      expect.objectContaining({
        linea: "belgrano",
        tipo: "simulacro",
        estado: "vencido",
        vence: new Date("2028-05-10T23:59:59.999-03:00").toISOString(),
      }),
    ]);
  });

  it("REQ-SUC-020: la revisión vencida avisa como vencida, además de por vencer", async () => {
    const usuario = concesionarioDe("alerta-revision-sa");
    await crearVersion(usuario, { revisadaEl: "2027-04-01", vigenteDesde: "2027-04-01" });
    await avisarRelojesDelPlan({ ...entorno.dependencias, reloj: relojFijo("2028-03-15T08:00:00-03:00") });
    await avisarRelojesDelPlan({ ...entorno.dependencias, reloj: relojFijo("2028-04-02T08:00:00-03:00") });
    const alertas = await entorno.eventos("sucesos.alerta-del-pre", "empresaId", "alerta-revision-sa");
    expect(alertas.filter((a) => a.tipo === "revision").map((a) => a.estado)).toEqual(["por_vencer", "vencido"]);
  });

  it("REQ-SUC-020 y REQ-SUC-021: una línea obligada sin ningún registro avisa a los 12 meses de la toma de posesión", async () => {
    const concesion = { ...CONCESION, obligadasAlPlan: [{ empresa: "sin-plan-sa", linea: "urquiza" }] };
    const tarea = crearTareasDeSucesos({ concesion, reloj: relojFijo("2028-03-02T08:00:00-03:00") }).find(
      (t) => t.nombre === RELOJES_DEL_PLAN,
    );
    const contexto = {
      trabajoId: "t2",
      db: entorno.db as unknown as Kysely<object>,
      senal: new AbortController().signal,
    };
    await tarea?.manejar(contexto);
    await tarea?.manejar(contexto);

    // Sin versión ni simulacro, los dos relojes corren desde la TdP: la tarea avisa aunque la empresa no cargó nada.
    const vence = new Date("2028-03-01T23:59:59.999-03:00").toISOString();
    const alertas = await entorno.eventos("sucesos.alerta-del-pre", "empresaId", "sin-plan-sa");
    expect(alertas).toEqual([
      expect.objectContaining({ linea: "urquiza", tipo: "revision", estado: "vencido", vence }),
      expect.objectContaining({ linea: "urquiza", tipo: "simulacro", estado: "vencido", vence }),
    ]);
  });
});

describe("autorización por recurso (contrato 7.2.10.2)", () => {
  it("otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar", async () => {
    const duena = concesionarioDe("duena-sa");
    const otra = concesionarioDe("otra-sa");
    const version = await crearVersion(duena);
    const simulacro = await crearSimulacro(duena);
    await crear(duena, CAMBIOS, {
      linea: "belgrano",
      tipo: "operacion",
      descripcion: "Nuevo servicio",
      ocurridoEl: "2027-05-01",
    });

    for (const url of [VERSIONES, SIMULACROS, CAMBIOS]) {
      const listado = await pedir(otra, "GET", url);
      expect(listado.statusCode, listado.body).toBe(200);
      expect(JSON.stringify(listado.json())).not.toContain("duena-sa");
    }
    expect((await pedir(otra, "GET", `${VERSIONES}/${version.id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "GET", `${SIMULACROS}/${simulacro.id}`)).statusCode).toBe(404);
    expect(
      (
        await pedir(otra, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
          comunicadaEl: "2027-04-05",
          constancia: "x",
          version: 1,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await pedir(otra, "POST", `${VERSIONES}/${version.id}/coordinaciones`, {
          operador: "x",
          coordinadaEl: "2027-04-05",
          constancia: "x",
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await pedir(otra, "PATCH", `${SIMULACROS}/${simulacro.id}`, { version: 1, resultados: "x" })).statusCode,
    ).toBe(404);
    // La situación de otra empresa tampoco se ve.
    expect((await pedir(otra, "GET", `${SITUACION}?linea=belgrano&empresa=duena-sa`)).statusCode).toBe(404);
    // El alta toma la empresa del usuario aunque el cuerpo diga otra (el esquema descarta lo que no declara).
    const conEmpresa = await crearVersion(otra, { empresaId: "duena-sa" });
    expect(conEmpresa.empresaId).toBe("otra-sa");
  });

  it("mover un simulacro a un ramal fuera del alcance se rechaza, y la empresa no cambia", async () => {
    const sub = subcontratistaDe("ramal-sa", ["c3"]);
    const simulacro = await crearSimulacro(sub);
    const fuera = await pedir(sub, "PATCH", `${SIMULACROS}/${simulacro.id}`, { version: 1, ramal: "c14" });
    expect(fuera.statusCode).toBe(404);
    const otraLinea = await pedir(sub, "PATCH", `${SIMULACROS}/${simulacro.id}`, {
      version: 1,
      linea: "urquiza",
      ramal: "u1",
    });
    expect(otraLinea.statusCode).toBe(404);
    const leido = (await pedir(sub, "GET", `${SIMULACROS}/${simulacro.id}`)).json();
    expect(leido).toMatchObject({ ramal: "c3", empresaId: "ramal-sa", version: 1 });
    // La empresa no se edita: el cuerpo no la declara y la base la rechaza igual.
    const empresa = await pedir(sub, "PATCH", `${SIMULACROS}/${simulacro.id}`, {
      version: 1,
      empresaId: "otra",
      resultados: "Corregido",
    });
    expect(empresa.statusCode, empresa.body).toBe(200);
    expect(empresa.json()).toMatchObject({ empresaId: "ramal-sa", resultados: "Corregido", version: 2 });
    await expect(
      entorno.db
        .updateTable("sucesos.simulacros_del_pre")
        .set({ empresa_id: "otra" })
        .where("id", "=", simulacro.id)
        .execute(),
    ).rejects.toMatchObject({ code: "42501" });
    // Dar de alta en un ramal fuera del alcance tampoco.
    expect(
      (
        await pedir(sub, "POST", SIMULACROS, {
          linea: "belgrano",
          ramal: "c14",
          km: 1,
          fecha: "2027-05-10",
          escenario: "x",
          participantes: [{ tipo: "operador", nombre: "x" }],
          resultados: "x",
          acciones: [],
        })
      ).statusCode,
    ).toBe(404);
    // El PRE es de toda la línea: quien solo tiene un ramal no lo registra.
    expect(
      (
        await pedir(sub, "POST", VERSIONES, {
          linea: "belgrano",
          titulo: "x",
          documento: "x",
          revisadaEl: "2027-04-01",
          motivo: "x",
          responsable: "x",
          vigenteDesde: "2027-04-01",
        })
      ).statusCode,
    ).toBe(404);
  });

  it("la CNRT lee todo pero no escribe", async () => {
    const duena = concesionarioDe("leida-sa");
    const version = await crearVersion(duena);
    expect((await pedir(CNRT, "GET", `${VERSIONES}/${version.id}`)).statusCode).toBe(200);
    expect((await pedir(CNRT, "GET", `${SITUACION}?linea=belgrano&empresa=leida-sa`)).statusCode).toBe(200);
    const escribe = await pedir(CNRT, "POST", `${VERSIONES}/${version.id}/comunicacion`, {
      comunicadaEl: "2027-04-05",
      constancia: "x",
      version: 1,
    });
    expect(escribe.statusCode).toBe(403);
  });
});

describe("la CNRT consulta el plan de otra empresa (contrato 7.6.2)", () => {
  // Base propia: la lista de empresas con plan en la línea tiene que ser exacta.
  let conConcesionaria: Entorno;
  const CONCESIONARIA = "conce-sa";

  beforeAll(async () => {
    conConcesionaria = await prepararEntorno({
      reloj: relojFijo(HOY),
      concesion: { ...CONCESION, empresa: CONCESIONARIA },
    });
  });

  afterAll(() => conConcesionaria?.cerrar());

  async function registrarComunicada(usuario: Usuario) {
    const alta = await conConcesionaria.pedir(usuario, "POST", VERSIONES, {
      linea: "belgrano",
      titulo: "Plan de respuesta ante emergencias de Belgrano",
      documento: "PRE-BEL rev. 2",
      revisadaEl: "2027-04-01",
      motivo: "Versión propia",
      responsable: "Gerencia de Seguridad Operacional",
      vigenteDesde: "2027-04-10",
    });
    expect(alta.statusCode, alta.body).toBe(201);
    const comunicada = await conConcesionaria.pedir(usuario, "POST", `${VERSIONES}/${alta.json().id}/comunicacion`, {
      comunicadaEl: "2027-04-05",
      constancia: "Nota CNRT 77/27",
      version: 1,
    });
    expect(comunicada.statusCode, comunicada.body).toBe(200);
    return comunicada.json();
  }

  it("REQ-SUC-019: sin pedir empresa, la CNRT ve el PRE de la concesionaria y las empresas con plan en la línea", async () => {
    await registrarComunicada(concesionarioDe(CONCESIONARIA));
    await registrarComunicada(concesionarioDe("otro-op-sa"));

    const situacion = await conConcesionaria.pedir(CNRT, "GET", `${SITUACION}?linea=belgrano`);
    expect(situacion.statusCode, situacion.body).toBe(200);
    expect(situacion.json()).toMatchObject({
      empresaId: CONCESIONARIA,
      empresas: [CONCESIONARIA, "otro-op-sa"],
      vigente: { origen: "propio", version: { empresaId: CONCESIONARIA, numero: 1 } },
    });

    // Con alcance restringido a una empresa, ve la de su alcance (y no un 404 por la empresa «cnrt»).
    const restringida: Usuario = { ...CNRT, alcance: { ...CNRT.alcance, empresas: ["otro-op-sa"] } };
    const suya = await conConcesionaria.pedir(restringida, "GET", `${SITUACION}?linea=belgrano`);
    expect(suya.statusCode, suya.body).toBe(200);
    expect(suya.json()).toMatchObject({ empresaId: "otro-op-sa", empresas: ["otro-op-sa"] });

    // Quien tiene plan propio sigue viendo el suyo, y la lista no le muestra empresas fuera de su alcance.
    const propia = (
      await conConcesionaria.pedir(concesionarioDe("otro-op-sa"), "GET", `${SITUACION}?linea=belgrano`)
    ).json();
    expect(propia).toMatchObject({ empresaId: "otro-op-sa", empresas: ["otro-op-sa"] });
  });

  it("REQ-SUC-019: los listados del plan se filtran por la empresa elegida", async () => {
    await registrarComunicada(concesionarioDe("filtro-a-sa"));
    await registrarComunicada(concesionarioDe("filtro-b-sa"));
    const listado = await conConcesionaria.pedir(CNRT, "GET", `${VERSIONES}?linea=belgrano&empresa=filtro-a-sa`);
    expect(listado.statusCode, listado.body).toBe(200);
    const empresas = listado.json().versiones.map((v: { empresaId: string }) => v.empresaId);
    expect(empresas).toEqual(["filtro-a-sa"]);
    for (const empresa of ["filtro-a-sa", "filtro-b-sa"]) {
      const alta = await conConcesionaria.pedir(concesionarioDe(empresa), "POST", SIMULACROS, {
        linea: "belgrano",
        ramal: "c3",
        km: 10,
        fecha: "2027-05-10",
        escenario: "Evacuación de formación",
        participantes: [{ tipo: "organismo", nombre: "Bomberos voluntarios" }],
        resultados: "Sin observaciones",
        acciones: [],
      });
      expect(alta.statusCode, alta.body).toBe(201);
    }
    const simulacros = await conConcesionaria.pedir(CNRT, "GET", `${SIMULACROS}?linea=belgrano&empresa=filtro-a-sa`);
    expect(simulacros.statusCode, simulacros.body).toBe(200);
    expect(simulacros.json().simulacros.map((s: { empresaId: string }) => s.empresaId)).toEqual(["filtro-a-sa"]);
    for (const url of [
      `${BASE}/capacitaciones?linea=belgrano&anio=2027&empresa=filtro-a-sa`,
      `${BASE}/personal?linea=belgrano&empresa=filtro-a-sa`,
    ]) {
      const respuesta = await conConcesionaria.pedir(CNRT, "GET", url);
      expect(respuesta.statusCode, `${url}: ${respuesta.body}`).toBe(200);
    }
  });
});

describe("OpenAPI", () => {
  it("cada ruta del plan de respuesta tiene su esquema en el contrato publicado", async () => {
    const documento = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    for (const ruta of [
      "/sucesos/plan-de-respuesta/situacion",
      "/sucesos/plan-de-respuesta/versiones",
      "/sucesos/plan-de-respuesta/versiones/{id}",
      "/sucesos/plan-de-respuesta/versiones/{id}/comunicacion",
      "/sucesos/plan-de-respuesta/versiones/{id}/coordinaciones",
      "/sucesos/plan-de-respuesta/cambios-significativos",
      "/sucesos/plan-de-respuesta/simulacros",
      "/sucesos/plan-de-respuesta/simulacros/{id}",
    ]) {
      expect(documento.paths[ruta], ruta).toBeDefined();
    }
  });
});
