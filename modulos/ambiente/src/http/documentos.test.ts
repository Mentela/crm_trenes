// Documentos ambientales con vencimiento (SGAS, licencias y legajos de terceros) contra PostgreSQL + PostGIS y S3
// reales (ADR 0006) con `fastify.inject`, y sus tareas programadas corridas como las corre el worker. Cada escenario
// usa su propia empresa para no depender de lo que cargan los demás.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, pngMinimo } from "../pruebas.test-utils.ts";
import { crearTareasDeAmbiente, RELOJ_DEL_SGAS, VENCIMIENTO_DE_DOCUMENTOS } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy, para las reglas de vigencia. */
const HOY = "2027-02-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const SGAS = "/ambiente/sgas/versiones";
const LICENCIAS = "/ambiente/licencias";
const TABLERO = `${LICENCIAS}/tablero`;
const LEGAJOS = "/ambiente/legajos";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

/** Un PDF mínimo distinto en cada llamada (la firma es lo que el almacén comprueba). */
const pdf = () => new TextEncoder().encode(`%PDF-1.4\n% documento ${++semilla}\n%%EOF\n`);
const documento = (contenido = pdf()) => ({ tipo: "application/pdf", contenido: enBase64(contenido) });
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const versionDelSgas = (cambios: Record<string, unknown> = {}) => ({
  vigenteDesde: "2027-01-15",
  responsable: "Ing. Ana Pérez",
  normasDeReferencia: ["Ley 25.675", "IFC ND1"],
  documento: documento(),
  ...cambios,
});

const licencia = (cambios: Record<string, unknown> = {}) => ({
  autoridad: "Secretaría de Ambiente de Tucumán",
  numero: "DIA-123/2027",
  alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Renovación de vía km 2 a 5" },
  emitidaEl: "2026-06-01",
  venceEl: "2027-12-31",
  documento: documento(),
  ...cambios,
});

const legajo = (cambios: Record<string, unknown> = {}) => ({
  razonSocial: "Vía Norte SA",
  cuit: "30-71234567-1",
  tipo: "contratista",
  linea: "belgrano",
  ramal: "c3",
  ...cambios,
});

const documentoDeLegajo = (tipo: string, cambios: Record<string, unknown> = {}) => ({
  tipo,
  descripcion: `${tipo} 1`,
  emitidoEl: "2027-01-01",
  venceEl: "2027-12-31",
  documento: documento(),
  ...cambios,
});

async function eventos(tipo: string, clave: string, valor: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${valor} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

/** Corre una tarea programada del módulo como el worker: un Kysely sin tipos de tablas sobre el mismo pool. */
async function correrTarea(nombre: string, ahora: string, configuracion: { empresasConSgas?: string[] } = {}) {
  const tarea = crearTareasDeAmbiente({ concesion: CONCESION, reloj: relojFijo(ahora), ...configuracion }).find(
    (t) => t.nombre === nombre,
  );
  if (!tarea) throw new Error(`falta la tarea ${nombre}`);
  const db = crearDb<object>(entorno.base.pool);
  await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
}

describe("versiones del SGAS", () => {
  it("REQ-AMB-004: cada versión tiene fecha, responsable, normas de referencia y documento con huella", async () => {
    const usuario = concesionarioDe("sgas-sa");
    const contenido = pdf();
    const respuesta = await pedir(usuario, "POST", SGAS, versionDelSgas({ documento: documento(contenido) }));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const version = respuesta.json();
    expect(respuesta.headers.location).toBe(`${SGAS}/${version.id}`);
    expect(version).toMatchObject({
      id: expect.stringMatching(/^sga_/),
      empresaId: "sgas-sa",
      numero: 1,
      vigenteDesde: "2027-01-15",
      responsable: "Ing. Ana Pérez",
      normasDeReferencia: ["Ley 25.675", "IFC ND1"],
      documento: { huella: sha256(contenido), tipo: "application/pdf", tamano: contenido.length },
      presentadaEn: null,
      registradaPor: "usuario:u-sgas-sa",
      conservarHasta: "2087-02-28",
    });
    expect(version.documento.clave).toMatch(/^ambiente\/documentos\/sgas\/sga_.*\.pdf$/);
    expect(await auditados(`ambiente.version-sgas/${version.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-sgas-sa" },
    ]);
    const [evento] = await eventos("ambiente.version-del-sgas-registrada", "versionId", version.id);
    expect(evento).toMatchObject({ empresaId: "sgas-sa", numero: 1, huella: sha256(contenido) });
    // Sin datos personales en el evento.
    expect(Object.keys(evento ?? {})).toEqual(expect.not.arrayContaining(["responsable"]));
  });

  it("REQ-AMB-004: una versión nueva no borra las anteriores y se sabe cuál regía en cada fecha", async () => {
    const usuario = concesionarioDe("historia-sa");
    const primera = await crear(usuario, SGAS, versionDelSgas({ vigenteDesde: "2027-01-01" }));
    const segunda = await crear(usuario, SGAS, versionDelSgas({ vigenteDesde: "2027-06-01", responsable: "Otro" }));
    expect(segunda.numero).toBe(2);

    const listado = (await pedir(usuario, "GET", SGAS)).json();
    expect(listado.versiones.map((v: { numero: number }) => v.numero)).toEqual([1, 2]);
    expect((await pedir(usuario, "GET", `${SGAS}/${primera.id}`)).json()).toMatchObject({
      numero: 1,
      responsable: "Ing. Ana Pérez",
    });

    const en = async (fecha: string) => pedir(usuario, "GET", `${SGAS}/vigente?fecha=${fecha}`);
    expect((await en("2026-12-31")).statusCode).toBe(404);
    expect((await en("2027-03-01")).json()).toMatchObject({ id: primera.id, numero: 1 });
    expect((await en("2027-06-01")).json()).toMatchObject({ id: segunda.id, numero: 2 });
    // Sin fecha, la de hoy.
    expect((await pedir(usuario, "GET", `${SGAS}/vigente`)).json()).toMatchObject({ id: primera.id });
  });

  it("REQ-AMB-004: una versión que regiría antes que la anterior, sin normas o sin PDF válido no entra", async () => {
    const usuario = concesionarioDe("invalida-sgas-sa");
    await crear(usuario, SGAS, versionDelSgas({ vigenteDesde: "2027-02-01" }));
    const anterior = await pedir(usuario, "POST", SGAS, versionDelSgas({ vigenteDesde: "2027-01-31" }));
    expect(anterior.statusCode).toBe(422);
    expect(anterior.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["vigenteDesde"]);
    const sinNormas = await pedir(usuario, "POST", SGAS, versionDelSgas({ normasDeReferencia: [] }));
    expect(sinNormas.statusCode).toBe(422);
    const noEsPdf = await pedir(
      usuario,
      "POST",
      SGAS,
      versionDelSgas({
        vigenteDesde: "2027-02-01",
        documento: { tipo: "application/pdf", contenido: enBase64(pngMinimo()) },
      }),
    );
    expect(noEsPdf.statusCode).toBe(415);
    const tipoAjeno = await pedir(
      usuario,
      "POST",
      SGAS,
      versionDelSgas({ vigenteDesde: "2027-02-01", documento: { tipo: "text/html", contenido: enBase64(pdf()) } }),
    );
    expect(tipoAjeno.statusCode).toBe(415);
    expect((await pedir(usuario, "GET", SGAS)).json().versiones).toHaveLength(1);
  });

  it("REQ-AMB-004: sin versión presentada, el reloj avisa antes de la TdP y al vencer, una vez por estado", async () => {
    const usuario = concesionarioDe("reloj-sgas-sa");
    await crear(usuario, SGAS, versionDelSgas());
    const avisos = async (empresa: string) =>
      (await eventos("ambiente.reloj-del-sgas-avisado", "empresaId", empresa)).map((d) => d.estado);

    await correrTarea(RELOJ_DEL_SGAS, "2027-01-15T12:00:00-03:00");
    expect(await avisos("reloj-sgas-sa")).toEqual([]);
    await correrTarea(RELOJ_DEL_SGAS, "2027-02-10T12:00:00-03:00");
    await correrTarea(RELOJ_DEL_SGAS, "2027-02-11T12:00:00-03:00");
    expect(await avisos("reloj-sgas-sa")).toEqual(["por_vencer"]);
    const [aviso] = await eventos("ambiente.reloj-del-sgas-avisado", "empresaId", "reloj-sgas-sa");
    expect(aviso).toMatchObject({ vence: CONCESION.tomaDePosesion.toISOString() });
    await correrTarea(RELOJ_DEL_SGAS, "2027-03-01T00:00:00-03:00");
    await correrTarea(RELOJ_DEL_SGAS, "2027-03-02T00:00:00-03:00");
    expect(await avisos("reloj-sgas-sa")).toEqual(["por_vencer", "vencido"]);

    // La empresa obligada de la configuración recibe el aviso aunque todavía no haya cargado ninguna versión.
    await correrTarea(RELOJ_DEL_SGAS, "2027-02-10T12:00:00-03:00", { empresasConSgas: ["obligada-sa"] });
    expect(await avisos("obligada-sa")).toEqual(["por_vencer"]);
  });

  it("REQ-AMB-004: con una versión presentada el reloj se cumple y no avisa", async () => {
    const usuario = concesionarioDe("presenta-sgas-sa");
    const version = await crear(usuario, SGAS, versionDelSgas());
    // La presentación con constancia la registra T1-78; acá se simula en la base.
    await sql`update ambiente.versiones_sgas set presentada_en = '2027-02-01T10:00:00-03:00' where id = ${version.id}`.execute(
      entorno.db,
    );
    await correrTarea(RELOJ_DEL_SGAS, "2027-02-20T12:00:00-03:00");
    await correrTarea(RELOJ_DEL_SGAS, "2027-03-02T12:00:00-03:00");
    expect(await eventos("ambiente.reloj-del-sgas-avisado", "empresaId", "presenta-sgas-sa")).toEqual([]);
  });
});

describe("licencias y permisos", () => {
  it("REQ-AMB-005: cada licencia tiene autoridad, número, alcance, emisión, vencimiento y documento con huella", async () => {
    const usuario = concesionarioDe("licencia-sa");
    const contenido = pdf();
    const respuesta = await pedir(usuario, "POST", LICENCIAS, licencia({ documento: documento(contenido) }));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const creada = respuesta.json();
    expect(respuesta.headers.location).toBe(`${LICENCIAS}/${creada.id}`);
    expect(creada).toMatchObject({
      id: expect.stringMatching(/^lic_/),
      empresaId: "licencia-sa",
      autoridad: "Secretaría de Ambiente de Tucumán",
      numero: "DIA-123/2027",
      alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Renovación de vía km 2 a 5" },
      emitidaEl: "2026-06-01",
      venceEl: "2027-12-31",
      avisoDiasAntes: 30,
      estado: "vigente",
      documento: { huella: sha256(contenido), tipo: "application/pdf" },
      version: 1,
      conservarHasta: "2087-02-28",
    });
    expect(await auditados(`ambiente.licencia/${creada.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-licencia-sa" },
    ]);
    const [evento] = await eventos("ambiente.licencia-ambiental-registrada", "licenciaId", creada.id);
    expect(evento).toMatchObject({ linea: "belgrano", ramal: "c3", alcance: "obra", venceEl: "2027-12-31" });

    // El alcance de toda una línea no lleva ramal.
    const deLinea = await crear(
      usuario,
      LICENCIAS,
      licencia({ alcance: { tipo: "linea", linea: "urquiza", objeto: "Gestión del tráfico" }, venceEl: "2027-02-20" }),
    );
    expect(deLinea).toMatchObject({ alcance: { ramal: null }, estado: "por_vencer" });
    const listado = (await pedir(usuario, "GET", `${LICENCIAS}?linea=urquiza`)).json();
    expect(listado.licencias.map((l: { id: string }) => l.id)).toEqual([deLinea.id]);
  });

  it("REQ-AMB-005: una licencia sin datos válidos o en un ramal de otra línea no entra", async () => {
    const usuario = concesionarioDe("licencia-invalida-sa");
    const sinDatos = await pedir(
      usuario,
      "POST",
      LICENCIAS,
      licencia({ autoridad: " ", emitidaEl: "2027-12-31", venceEl: "2027-01-01", avisoDiasAntes: 400 }),
    );
    expect(sinDatos.statusCode).toBe(400);
    const invalida = await pedir(
      usuario,
      "POST",
      LICENCIAS,
      licencia({ autoridad: " ", emitidaEl: "2027-12-31", venceEl: "2027-01-01" }),
    );
    expect(invalida.statusCode).toBe(422);
    expect(invalida.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["autoridad", "venceEl"]);
    const otraLinea = await pedir(
      usuario,
      "POST",
      LICENCIAS,
      licencia({ alcance: { tipo: "ramal", linea: "urquiza", ramal: "c3", objeto: "Mantenimiento" } }),
    );
    expect(otraLinea.statusCode).toBe(422);
    expect(otraLinea.json()).toMatchObject({ codigo: "ramal-fuera-de-la-linea" });
    const lineaInexistente = await pedir(
      usuario,
      "POST",
      LICENCIAS,
      licencia({ alcance: { tipo: "linea", linea: "mitre", objeto: "Operación" } }),
    );
    expect(lineaInexistente.statusCode).toBe(422);
    expect((await pedir(usuario, "GET", LICENCIAS)).json().licencias).toEqual([]);
  });

  it("REQ-AMB-005: avisa antes del vencimiento con la anticipación configurada y al vencer, una vez por estado", async () => {
    const usuario = concesionarioDe("vence-sa");
    const creada = await crear(usuario, LICENCIAS, licencia({ venceEl: "2027-03-31", avisoDiasAntes: 10 }));
    const avisos = async () =>
      (await eventos("ambiente.vencimiento-de-documento-avisado", "documentoId", creada.id)).map((d) => d.estado);

    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-03-20T12:00:00-03:00");
    expect(await avisos()).toEqual([]);
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-03-21T12:00:00-03:00");
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-03-22T12:00:00-03:00");
    expect(await avisos()).toEqual(["por_vencer"]);
    const [aviso] = await eventos("ambiente.vencimiento-de-documento-avisado", "documentoId", creada.id);
    expect(aviso).toMatchObject({ clase: "licencia", empresaId: "vence-sa", linea: "belgrano", venceEl: "2027-03-31" });
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-04-01T12:00:00-03:00");
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-04-02T12:00:00-03:00");
    expect(await avisos()).toEqual(["por_vencer", "vencido"]);
  });

  it("REQ-AMB-005: una licencia renovada no avisa: rige la nueva", async () => {
    const usuario = concesionarioDe("renueva-sa");
    const vieja = await crear(usuario, LICENCIAS, licencia({ venceEl: "2027-03-31" }));
    await crear(
      usuario,
      LICENCIAS,
      licencia({
        alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "  RENOVACIÓN de vía km 2 a 5" },
        emitidaEl: "2027-02-01",
        venceEl: "2028-03-31",
      }),
    );
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-04-02T12:00:00-03:00");
    expect(await eventos("ambiente.vencimiento-de-documento-avisado", "documentoId", vieja.id)).toEqual([]);
  });

  it("REQ-AMB-005: lo vinculado a un permiso vencido figura «sin permiso vigente» en el tablero", async () => {
    const usuario = concesionarioDe("tablero-sa");
    const vencida = await crear(
      usuario,
      LICENCIAS,
      licencia({
        alcance: { tipo: "instalacion", linea: "belgrano", ramal: "c14", objeto: "Taller de Tafí Viejo" },
        emitidaEl: "2026-01-01",
        venceEl: "2027-01-31",
      }),
    );
    const vigente = await crear(usuario, LICENCIAS, licencia());
    const tablero = (await pedir(usuario, "GET", TABLERO)).json();
    expect(tablero.objetos).toEqual([
      expect.objectContaining({
        linea: "belgrano",
        ramal: "c14",
        alcance: "instalacion",
        objeto: "Taller de Tafí Viejo",
        situacion: "sin_permiso_vigente",
        venceEl: "2027-01-31",
        licencias: [vencida.id],
      }),
      expect.objectContaining({ ramal: "c3", situacion: "con_permiso_vigente", licencias: [vigente.id] }),
    ]);
    const sin = (await pedir(usuario, "GET", `${TABLERO}?situacion=sin_permiso_vigente`)).json();
    expect(sin.objetos.map((o: { objeto: string }) => o.objeto)).toEqual(["Taller de Tafí Viejo"]);

    // Renovado, deja de figurar sin permiso.
    await crear(
      usuario,
      LICENCIAS,
      licencia({
        alcance: { tipo: "instalacion", linea: "belgrano", ramal: "c14", objeto: "taller de tafí viejo" },
        emitidaEl: "2027-02-01",
        venceEl: "2029-01-31",
      }),
    );
    expect((await pedir(usuario, "GET", `${TABLERO}?situacion=sin_permiso_vigente`)).json().objetos).toEqual([]);
    const pagina = (await pedir(usuario, "GET", `${TABLERO}?limite=1`)).json();
    expect(pagina.objetos).toHaveLength(1);
    const siguiente = (await pedir(usuario, "GET", `${TABLERO}?limite=1&despuesDe=${pagina.siguiente}`)).json();
    expect(siguiente.objetos[0].ramal).toBe("c3");
    expect(siguiente.siguiente).toBeNull();
  });

  it("REQ-AMB-005: la edición pide la versión, conserva la empresa y el documento y audita el cambio", async () => {
    const usuario = concesionarioDe("edita-licencia-sa");
    const creada = await crear(usuario, LICENCIAS, licencia());
    const url = `${LICENCIAS}/${creada.id}`;
    const editada = await pedir(usuario, "PATCH", url, { version: 1, numero: "DIA-124/2027", avisoDiasAntes: 60 });
    expect(editada.statusCode, editada.body).toBe(200);
    expect(editada.json()).toMatchObject({
      numero: "DIA-124/2027",
      avisoDiasAntes: 60,
      version: 2,
      empresaId: "edita-licencia-sa",
      documento: creada.documento,
    });
    expect((await pedir(usuario, "PATCH", url, { version: 1, numero: "X" })).statusCode).toBe(409);
    const invalida = await pedir(usuario, "PATCH", url, { version: 2, venceEl: "2020-01-01" });
    expect(invalida.statusCode).toBe(422);
    expect((await auditados(`ambiente.licencia/${creada.id}`)).map((a) => a.accion)).toEqual(["crear", "modificar"]);
    const [evento] = await eventos("ambiente.licencia-ambiental-actualizada", "licenciaId", creada.id);
    expect(evento).toMatchObject({ cambios: ["numero", "avisoDiasAntes"], version: 2 });
  });
});

describe("legajos ambientales de contratistas", () => {
  it("REQ-AMB-014: con un documento faltante o vencido el tercero figura «no habilitado ambientalmente»", async () => {
    const usuario = concesionarioDe("legajo-sa");
    const creado = await crear(usuario, LEGAJOS, legajo());
    expect(creado).toMatchObject({
      id: expect.stringMatching(/^leg_/),
      empresaId: "legajo-sa",
      cuit: "30712345671",
      habilitado: false,
      situacion: "no_habilitado_ambientalmente",
      faltantes: ["permiso", "seguro", "plan_de_gestion_ambiental"],
      documentos: [],
    });
    const url = `${LEGAJOS}/${creado.id}/documentos`;
    await crear(usuario, url, documentoDeLegajo("permiso"));
    await crear(usuario, url, documentoDeLegajo("plan_de_gestion_ambiental", { emitidoEl: null }));
    const contenido = pdf();
    const vencido = await crear(
      usuario,
      url,
      documentoDeLegajo("seguro", { emitidoEl: "2026-01-01", venceEl: "2027-01-31", documento: documento(contenido) }),
    );
    expect(vencido).toMatchObject({ habilitado: false, faltantes: [], vencidos: ["seguro"] });
    const seguro = vencido.documentos.find((d: { tipo: string }) => d.tipo === "seguro");
    expect(seguro).toMatchObject({
      venceEl: "2027-01-31",
      estado: "vencido",
      documento: { huella: sha256(contenido) },
    });

    const renovado = await crear(usuario, url, documentoDeLegajo("seguro", { avisoDiasAntes: 15 }));
    expect(renovado).toMatchObject({ habilitado: true, situacion: "habilitado_ambientalmente", vencidos: [] });
    expect(renovado.documentos).toHaveLength(4);
    const [evento] = (await eventos("ambiente.documento-de-legajo-agregado", "legajoId", creado.id)).slice(-1);
    expect(evento).toMatchObject({ tipo: "seguro", habilitado: true });

    const noHabilitados = (await pedir(usuario, "GET", `${LEGAJOS}?habilitado=false`)).json();
    expect(noHabilitados.legajos).toEqual([]);
    const habilitados = (await pedir(usuario, "GET", `${LEGAJOS}?habilitado=true`)).json();
    expect(habilitados.legajos.map((l: { id: string }) => l.id)).toEqual([creado.id]);
  });

  it("REQ-AMB-014: asignar un tercero no habilitado genera una alerta; uno habilitado, no", async () => {
    const usuario = concesionarioDe("asigna-sa");
    const creado = await crear(usuario, LEGAJOS, legajo({ cuit: "20-12345678-6", tipo: "explotador" }));
    const asignar = (cuerpo: Record<string, unknown>) =>
      pedir(usuario, "POST", `${LEGAJOS}/${creado.id}/asignaciones`, cuerpo);

    const conAlerta = await asignar({ destino: "inmueble", objeto: "Galpón estación Tucumán", linea: "belgrano" });
    expect(conAlerta.statusCode, conAlerta.body).toBe(201);
    expect(conAlerta.json()).toMatchObject({
      legajoId: creado.id,
      destino: "inmueble",
      habilitado: false,
      alerta: true,
      faltantes: ["permiso", "seguro", "plan_de_gestion_ambiental"],
    });
    const [alerta] = await eventos("ambiente.tercero-no-habilitado-asignado", "legajoId", creado.id);
    expect(alerta).toMatchObject({ asignacionId: conAlerta.json().id, destino: "inmueble", linea: "belgrano" });
    // Ley 25.326 (T1-498): el objeto puede nombrar a una persona; lo da la API y no el evento.
    expect(alerta).not.toHaveProperty("objeto");
    expect(conAlerta.json().objeto).toBe("Galpón estación Tucumán");

    for (const tipo of ["permiso", "seguro", "plan_de_gestion_ambiental"]) {
      await crear(usuario, `${LEGAJOS}/${creado.id}/documentos`, documentoDeLegajo(tipo));
    }
    const sinAlerta = await asignar({ destino: "obra", objeto: "Puente km 3", linea: "belgrano", ramal: "c3" });
    expect(sinAlerta.json()).toMatchObject({ habilitado: true, alerta: false, faltantes: [], vencidos: [] });
    expect(await eventos("ambiente.tercero-no-habilitado-asignado", "legajoId", creado.id)).toHaveLength(1);
    expect(await eventos("ambiente.legajo-ambiental-asignado", "legajoId", creado.id)).toHaveLength(2);

    const leido = (await pedir(usuario, "GET", `${LEGAJOS}/${creado.id}`)).json();
    expect(leido.asignaciones.map((a: { alerta: boolean }) => a.alerta)).toEqual([true, false]);
    expect((await asignar({ destino: "fiesta", objeto: "x" })).statusCode).toBe(400);
    expect((await asignar({ destino: "obra", objeto: "x", linea: "urquiza", ramal: "c3" })).statusCode).toBe(422);
  });

  it("REQ-AMB-014: los permisos, seguros y planes del legajo avisan antes de vencer", async () => {
    const usuario = concesionarioDe("legajo-vence-sa");
    const creado = await crear(usuario, LEGAJOS, legajo());
    const conDocumento = await crear(
      usuario,
      `${LEGAJOS}/${creado.id}/documentos`,
      documentoDeLegajo("seguro", { venceEl: "2027-05-31", avisoDiasAntes: 20 }),
    );
    const [doc] = conDocumento.documentos;
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-10T12:00:00-03:00");
    await correrTarea(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-11T12:00:00-03:00");
    const avisos = await eventos("ambiente.vencimiento-de-documento-avisado", "documentoId", doc.id);
    expect(avisos).toEqual([
      expect.objectContaining({ clase: "documento_legajo", estado: "por_vencer", empresaId: "legajo-vence-sa" }),
    ]);
  });

  it("REQ-AMB-014: un legajo por CUIT; la edición pide la versión y no cambia el CUIT", async () => {
    const usuario = concesionarioDe("cuit-sa");
    const creado = await crear(usuario, LEGAJOS, legajo({ linea: null, ramal: null }));
    expect(creado).toMatchObject({ linea: null, ramal: null });
    const repetido = await pedir(usuario, "POST", LEGAJOS, legajo({ cuit: "30712345671" }));
    expect(repetido.statusCode).toBe(409);
    expect((await pedir(usuario, "POST", LEGAJOS, legajo({ cuit: "30-71234567-2" }))).statusCode).toBe(422);
    // Otra empresa puede tener su propio legajo del mismo tercero.
    await crear(concesionarioDe("cuit-otra-sa"), LEGAJOS, legajo());

    const url = `${LEGAJOS}/${creado.id}`;
    const editado = await pedir(usuario, "PATCH", url, { version: 1, razonSocial: "Vía Norte SAU", linea: "urquiza" });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({ razonSocial: "Vía Norte SAU", linea: "urquiza", version: 2 });
    expect((await pedir(usuario, "PATCH", url, { version: 1, tipo: "proveedor" })).statusCode).toBe(409);
    // El CUIT no se edita: identifica al tercero (el campo de más se descarta).
    const conCuit = await pedir(usuario, "PATCH", url, { version: 2, cuit: "20123456786", tipo: "proveedor" });
    expect(conCuit.json()).toMatchObject({ cuit: "30712345671", tipo: "proveedor", version: 3 });
    const [evento] = await eventos("ambiente.legajo-ambiental-actualizado", "legajoId", creado.id);
    expect(evento).toMatchObject({ cambios: ["razonSocial", "linea"], version: 2 });
    expect(Object.keys(evento ?? {})).toEqual(expect.not.arrayContaining(["cuit", "razonSocial"]));
  });
});

describe("autorización por recurso", () => {
  it("REQ-AMB-005: otra empresa no ve nada ajeno y recibe 404 al leer o modificar SGAS, licencias y legajos", async () => {
    const usuario = concesionarioDe("duena-sa");
    const sgas = await crear(usuario, SGAS, versionDelSgas());
    const lic = await crear(usuario, LICENCIAS, licencia());
    const leg = await crear(usuario, LEGAJOS, legajo());
    const otra = USUARIOS.otraEmpresa;

    const ajenos = (lista: { empresaId: string }[]) => lista.filter((r) => r.empresaId !== "operador-ejemplo");
    expect(ajenos((await pedir(otra, "GET", SGAS)).json().versiones)).toEqual([]);
    expect(ajenos((await pedir(otra, "GET", LICENCIAS)).json().licencias)).toEqual([]);
    expect(ajenos((await pedir(otra, "GET", LEGAJOS)).json().legajos)).toEqual([]);
    expect(ajenos((await pedir(otra, "GET", TABLERO)).json().objetos)).toEqual([]);

    expect((await pedir(otra, "GET", `${SGAS}/${sgas.id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "GET", `${SGAS}/vigente?empresa=duena-sa`)).statusCode).toBe(404);
    expect((await pedir(otra, "GET", `${LICENCIAS}/${lic.id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "PATCH", `${LICENCIAS}/${lic.id}`, { version: 1, numero: "X" })).statusCode).toBe(404);
    expect((await pedir(otra, "GET", `${LEGAJOS}/${leg.id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "PATCH", `${LEGAJOS}/${leg.id}`, { version: 1, tipo: "proveedor" })).statusCode).toBe(
      404,
    );
    const documentoAjeno = await pedir(otra, "POST", `${LEGAJOS}/${leg.id}/documentos`, documentoDeLegajo("seguro"));
    expect(documentoAjeno.statusCode).toBe(404);
    const asignacionAjena = await pedir(otra, "POST", `${LEGAJOS}/${leg.id}/asignaciones`, {
      destino: "obra",
      objeto: "x",
    });
    expect(asignacionAjena.statusCode).toBe(404);

    expect((await pedir(usuario, "GET", `${LICENCIAS}/${lic.id}`)).json()).toMatchObject({ version: 1 });
    expect((await pedir(usuario, "GET", `${LEGAJOS}/${leg.id}`)).json()).toMatchObject({ version: 1, documentos: [] });
    // El dueño sí puede pedir el SGAS vigente de su empresa por nombre.
    expect((await pedir(usuario, "GET", `${SGAS}/vigente?empresa=duena-sa`)).json()).toMatchObject({ id: sgas.id });
  });

  it("REQ-AMB-005: el alta toma la empresa del usuario y rechaza un ramal fuera de su alcance", async () => {
    const sub = USUARIOS.subcontratista;
    // La empresa del cuerpo se descarta: vale la del usuario.
    const conEmpresa = await pedir(sub, "POST", LICENCIAS, { ...licencia(), empresaId: "concesionaria" });
    expect(conEmpresa.statusCode, conEmpresa.body).toBe(201);
    expect(conEmpresa.json().empresaId).toBe("via-norte");
    const fuera = await pedir(
      sub,
      "POST",
      LICENCIAS,
      licencia({ alcance: { tipo: "obra", linea: "belgrano", ramal: "c14", objeto: "Obra" } }),
    );
    expect(fuera.statusCode).toBe(404);
    const deLinea = await pedir(
      sub,
      "POST",
      LICENCIAS,
      licencia({ alcance: { tipo: "linea", linea: "belgrano", objeto: "Toda la línea" } }),
    );
    expect(deLinea.statusCode).toBe(404);
    // El SGAS es de toda la empresa: quien está acotado a un ramal no lo registra ni lo ve.
    expect((await pedir(sub, "POST", SGAS, versionDelSgas())).statusCode).toBe(404);
    expect((await pedir(sub, "GET", SGAS)).json().versiones).toEqual([]);
    // Un legajo sin ubicación tampoco.
    expect((await pedir(sub, "POST", LEGAJOS, legajo({ linea: null, ramal: null }))).statusCode).toBe(404);
  });

  it("REQ-AMB-005: mover una licencia a un ramal fuera del alcance se rechaza", async () => {
    const sub = USUARIOS.subcontratista;
    const propia = await crear(sub, LICENCIAS, licencia({ numero: "DIA-SUB-1" }));
    const movida = await pedir(sub, "PATCH", `${LICENCIAS}/${propia.id}`, {
      version: 1,
      alcance: { tipo: "obra", linea: "belgrano", ramal: "c14", objeto: "Renovación de vía km 2 a 5" },
    });
    expect(movida.statusCode).toBe(404);
    expect((await pedir(sub, "GET", `${LICENCIAS}/${propia.id}`)).json()).toMatchObject({
      alcance: { ramal: "c3" },
      version: 1,
    });
  });

  it("REQ-AMB-014: mover un legajo a un ramal fuera del alcance se rechaza", async () => {
    const sub = USUARIOS.subcontratista;
    const propio = await crear(sub, LEGAJOS, legajo({ cuit: "20-12345678-6" }));
    const movido = await pedir(sub, "PATCH", `${LEGAJOS}/${propio.id}`, { version: 1, ramal: "c14" });
    expect(movido.statusCode).toBe(404);
    const asignacionFuera = await pedir(sub, "POST", `${LEGAJOS}/${propio.id}/asignaciones`, {
      destino: "obra",
      objeto: "Puente",
      linea: "belgrano",
      ramal: "c14",
    });
    expect(asignacionFuera.statusCode).toBe(404);
    expect((await pedir(sub, "GET", `${LEGAJOS}/${propio.id}`)).json()).toMatchObject({ ramal: "c3", version: 1 });
  });

  it("REQ-AMB-014: la CNRT lee los legajos y las licencias pero no escribe", async () => {
    const usuario = concesionarioDe("leido-sa");
    const leg = await crear(usuario, LEGAJOS, legajo());
    const lic = await crear(usuario, LICENCIAS, licencia());
    expect((await pedir(USUARIOS.cnrt, "GET", `${LEGAJOS}/${leg.id}`)).statusCode).toBe(200);
    expect((await pedir(USUARIOS.cnrt, "GET", `${LICENCIAS}/${lic.id}`)).statusCode).toBe(200);
    expect((await pedir(USUARIOS.cnrt, "POST", LEGAJOS, legajo())).statusCode).toBe(403);
    const patch = await pedir(USUARIOS.cnrt, "PATCH", `${LICENCIAS}/${lic.id}`, { version: 1, numero: "X" });
    expect(patch.statusCode).toBe(403);
  });
});

describe("contrato", () => {
  it("las rutas del SGAS, las licencias y los legajos entran al OpenAPI", () => {
    const openapi = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(openapi.paths[SGAS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(openapi.paths[`${SGAS}/vigente`] ?? {})).toEqual(["get"]);
    expect(Object.keys(openapi.paths[`${SGAS}/{id}`] ?? {})).toEqual(["get"]);
    expect(Object.keys(openapi.paths[LICENCIAS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(openapi.paths[TABLERO] ?? {})).toEqual(["get"]);
    expect(Object.keys(openapi.paths[`${LICENCIAS}/{id}`] ?? {})).toEqual(["get", "patch"]);
    expect(Object.keys(openapi.paths[LEGAJOS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(openapi.paths[`${LEGAJOS}/{id}`] ?? {})).toEqual(["get", "patch"]);
    expect(Object.keys(openapi.paths[`${LEGAJOS}/{id}/documentos`] ?? {})).toEqual(["post"]);
    expect(Object.keys(openapi.paths[`${LEGAJOS}/{id}/asignaciones`] ?? {})).toEqual(["post"]);
  });

  it("el worker recibe las tareas de vencimientos y del reloj del SGAS, cada hora", () => {
    const tareas = crearTareasDeAmbiente({ concesion: CONCESION });
    expect(tareas.map((t) => [t.nombre, t.cron])).toEqual([
      ["ambiente.reloj-de-la-linea-de-base", "7 * * * *"],
      ["ambiente.reloj-del-sgas", "17 * * * *"],
      ["ambiente.vencimiento-de-documentos", "27 * * * *"],
      ["ambiente.remediacion-vencida", "37 * * * *"],
      ["ambiente.accion-correctiva-vencida", "47 * * * *"],
    ]);
  });
});
