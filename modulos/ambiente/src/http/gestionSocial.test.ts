// Gestión social (REQ-AMB-012): reuniones, convenios y permisos de paso con fecha, ramal y km, partes y documento con
// huella, con el aviso del vencimiento; reclamos de la comunidad con recepción, ubicación, estado y respuesta fechada, y
// la alerta del reclamo sin respuesta pasado el plazo configurado; autorización por recurso. Contra PostgreSQL + PostGIS
// y S3 reales (ADR 0006) con `fastify.inject`. Cada escenario usa su propia empresa para no depender de los demás.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recibirReclamo } from "../aplicacion/index.ts";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64 } from "../pruebas.test-utils.ts";
import { crearTareasDeAmbiente, VENCIMIENTO_DE_DOCUMENTOS } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de las reuniones, firmas y reclamos de los escenarios. */
const HOY = "2027-05-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const REGISTROS = "/ambiente/gestion-social/registros";
const RECLAMOS = "/ambiente/gestion-social/reclamos";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const documento = (clase: string) => {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% ${clase} ${++semilla}\n%%EOF\n`);
  return { bytes, cuerpo: { clase, tipo: "application/pdf", contenido: enBase64(bytes) } };
};

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>, estado = 201) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  return respuesta.json();
}

const nuevoRegistro = (cambios: Record<string, unknown> = {}) => ({
  clase: "convenio",
  fecha: "2027-04-10",
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  partes: ["Concesionaria", "Municipalidad de Tafí Viejo"],
  asunto: "Uso del cruce peatonal del km 2,5",
  venceEl: "2028-04-10",
  avisoDiasAntes: 30,
  documento: documento("convenio").cuerpo,
  ...cambios,
});

const nuevoReclamo = (cambios: Record<string, unknown> = {}) => ({
  recibidoEl: "2027-04-10",
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  reclamante: "Vecinos del barrio Las Talitas",
  canal: "nota",
  descripcion: "Ruido nocturno de las cuadrillas",
  ...cambios,
});

async function eventos(tipo: string, campo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${campo} = ${id} order by seq`.execute(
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

/** Corre una tarea programada como el worker: un Kysely sin tipos de tablas sobre el mismo pool, a la hora dada. */
async function correr(nombre: string, ahora: string) {
  const tarea = crearTareasDeAmbiente({ concesion: CONCESION, reloj: relojFijo(ahora) }).find(
    (t) => t.nombre === nombre,
  );
  if (!tarea) throw new Error(`falta la tarea ${nombre}`);
  const db = crearDb<object>(entorno.base.pool);
  await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
}

describe("reuniones, convenios y permisos de paso", () => {
  it("REQ-AMB-012: cada reunión, convenio o permiso de paso tiene fecha, ramal y km, partes y documento con huella", async () => {
    const usuario = concesionarioDe("social-alta");
    const acta = documento("acta");
    const reunion = await crear(
      usuario,
      REGISTROS,
      nuevoRegistro({
        clase: "reunion",
        venceEl: null,
        partes: ["Concesionaria", "Vecinos de Las Talitas"],
        asunto: "Presentación de la obra de renovación",
        documento: acta.cuerpo,
      }),
    );
    expect(reunion).toMatchObject({
      empresaId: "social-alta",
      clase: "reunion",
      fecha: "2027-04-10",
      linea: "belgrano",
      ramal: "c3",
      km: 2.5,
      partes: ["Concesionaria", "Vecinos de Las Talitas"],
      venceEl: null,
      vigencia: null,
      documento: { clase: "acta", huella: sha256(acta.bytes), tipo: "application/pdf", tamano: acta.bytes.length },
      conservarHasta: "2087-02-28",
      version: 1,
    });
    expect((await pedir(usuario, "GET", `${REGISTROS}/${reunion.id}`)).json()).toEqual(reunion);
    expect(await auditados(`ambiente.registro-social/${reunion.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-social-alta" },
    ]);
    const publicados = await eventos("ambiente.registro-social-registrado", "registroId", reunion.id);
    expect(publicados).toEqual([
      expect.objectContaining({ clase: "reunion", documentoClase: "acta", huella: sha256(acta.bytes) }),
    ]);
    // Las partes y el asunto pueden nombrar personas: no se publican.
    expect(publicados[0]).not.toHaveProperty("partes");
    expect(publicados[0]).not.toHaveProperty("asunto");

    const permiso = await crear(
      usuario,
      REGISTROS,
      nuevoRegistro({ clase: "permiso_de_paso", documento: documento("permiso").cuerpo }),
    );
    expect(permiso).toMatchObject({ clase: "permiso_de_paso", venceEl: "2028-04-10", vigencia: "vigente" });

    // Un acta no respalda un convenio, una reunión no vence y sin partes no entra.
    const mal = await pedir(
      usuario,
      "POST",
      REGISTROS,
      nuevoRegistro({ documento: documento("acta").cuerpo, partes: [" "], asunto: " " }),
    );
    expect(mal.statusCode).toBe(422);
    expect(mal.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "partes[0]",
      "asunto",
      "documento.clase",
    ]);
    const reunionQueVence = await pedir(
      usuario,
      "POST",
      REGISTROS,
      nuevoRegistro({ clase: "reunion", documento: documento("minuta").cuerpo }),
    );
    expect(reunionQueVence.json().errores).toEqual([
      { campo: "venceEl", mensaje: "Solo un convenio o un permiso de paso vence" },
    ]);
  });

  it("REQ-AMB-012: un convenio o permiso de paso con vencimiento avisa antes y al vencer, una sola vez por estado", async () => {
    const usuario = concesionarioDe("social-vence");
    const convenio = await crear(usuario, REGISTROS, nuevoRegistro({ venceEl: "2027-06-30", avisoDiasAntes: 30 }));
    expect(convenio.vigencia).toBe("vigente");
    const avisos = async () => {
      const { rows } = await sql<{ estado: string; clase: string }>`
        select estado, clase from ambiente.avisos_vencimiento where documento_id = ${convenio.id}
         order by avisado_en`.execute(entorno.db);
      return rows;
    };

    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-30T10:00:00-03:00");
    expect(await avisos()).toEqual([]);
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-31T10:00:00-03:00");
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-06-10T10:00:00-03:00");
    expect(await avisos()).toEqual([{ estado: "por_vencer", clase: "registro_social" }]);
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-07-01T10:00:00-03:00");
    expect(await avisos()).toEqual([
      { estado: "por_vencer", clase: "registro_social" },
      { estado: "vencido", clase: "registro_social" },
    ]);
    expect(await eventos("ambiente.vencimiento-de-documento-avisado", "documentoId", convenio.id)).toEqual([
      expect.objectContaining({ clase: "registro_social", estado: "por_vencer", venceEl: "2027-06-30", ramal: "c3" }),
      expect.objectContaining({ clase: "registro_social", estado: "vencido" }),
    ]);

    // Sin vencimiento no avisa nunca.
    const sinVencimiento = await crear(usuario, REGISTROS, nuevoRegistro({ venceEl: null }));
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2099-01-01T10:00:00-03:00");
    const { rows } =
      await sql`select 1 from ambiente.avisos_vencimiento where documento_id = ${sinVencimiento.id}`.execute(
        entorno.db,
      );
    expect(rows).toEqual([]);
  });

  it("REQ-AMB-012: la edición no cambia la clase ni el documento, y con una versión vieja da 409", async () => {
    const usuario = concesionarioDe("social-edicion");
    const convenio = await crear(usuario, REGISTROS, nuevoRegistro());
    const url = `${REGISTROS}/${convenio.id}`;
    const editado = await pedir(usuario, "PATCH", url, {
      version: 1,
      partes: ["Concesionaria", "Municipalidad de Tafí Viejo", "Escuela N.º 12"],
      venceEl: "2029-04-10",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({ version: 2, venceEl: "2029-04-10", documento: convenio.documento });
    expect(await eventos("ambiente.registro-social-actualizado", "registroId", convenio.id)).toEqual([
      expect.objectContaining({ cambios: ["partes", "venceEl"], version: 2 }),
    ]);
    expect((await pedir(usuario, "PATCH", url, { version: 1, asunto: "Otro" })).statusCode).toBe(409);
    expect((await pedir(usuario, "PATCH", url, { version: 2, clase: "reunion" })).statusCode).toBe(200);
    expect((await pedir(usuario, "GET", url)).json()).toMatchObject({ clase: "convenio", version: 2 });
  });
});

describe("reclamos de la comunidad", () => {
  it("REQ-AMB-012: cada reclamo tiene recepción, ubicación, estado y respuesta fechada", async () => {
    const usuario = concesionarioDe("social-reclamos");
    const respuesta = await pedir(usuario, "POST", RECLAMOS, nuevoReclamo({ contacto: "vecinos@ejemplo.org" }));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const reclamo = respuesta.json();
    expect(respuesta.headers.location).toBe(`${RECLAMOS}/${reclamo.id}`);
    expect(reclamo).toMatchObject({
      empresaId: "social-reclamos",
      recibidoEl: "2027-04-10",
      linea: "belgrano",
      ramal: "c3",
      km: 2.5,
      reclamante: "Vecinos del barrio Las Talitas",
      contacto: "vecinos@ejemplo.org",
      canal: "nota",
      estado: "recibido",
      plazoDias: 15,
      responderAntesDel: "2027-04-25",
      vencido: true,
      respuesta: null,
      respondidoEl: null,
      version: 1,
    });
    const url = `${RECLAMOS}/${reclamo.id}`;

    // A «respondido» solo se llega con la respuesta; «en tratamiento» se marca a mano.
    const saltar = await pedir(usuario, "PATCH", url, { version: 1, estado: "respondido" });
    expect(saltar.statusCode).toBe(409);
    expect(saltar.json()).toMatchObject({ codigo: "estado-de-reclamo-no-permitido" });
    const enTratamiento = await pedir(usuario, "PATCH", url, { version: 1, estado: "en_tratamiento" });
    expect(enTratamiento.json()).toMatchObject({ estado: "en_tratamiento", version: 2 });

    const antesDeRecibir = await pedir(usuario, "POST", `${url}/respuesta`, {
      version: 2,
      respuesta: "Se cambió el horario",
      respondidoEl: "2027-04-09",
    });
    expect(antesDeRecibir.statusCode).toBe(422);
    const respondido = await pedir(usuario, "POST", `${url}/respuesta`, {
      version: 2,
      respuesta: "Se cambió el horario de las cuadrillas a diurno",
      respondidoEl: "2027-04-20",
    });
    expect(respondido.statusCode, respondido.body).toBe(200);
    expect(respondido.json()).toMatchObject({
      estado: "respondido",
      respuesta: "Se cambió el horario de las cuadrillas a diurno",
      respondidoEl: "2027-04-20",
      respondidoPor: "usuario:u-social-reclamos",
      vencido: false,
      version: 3,
    });
    // Una sola respuesta: no se corrige.
    const otra = await pedir(usuario, "POST", `${url}/respuesta`, {
      version: 3,
      respuesta: "Otra",
      respondidoEl: "2027-04-21",
    });
    expect(otra.statusCode).toBe(409);
    const cerrado = await pedir(usuario, "PATCH", url, { version: 3, estado: "cerrado" });
    expect(cerrado.json()).toMatchObject({ estado: "cerrado", version: 4 });
    expect((await pedir(usuario, "PATCH", url, { version: 4, descripcion: "Otra cosa" })).statusCode).toBe(409);

    expect((await auditados(`ambiente.reclamo/${reclamo.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "modificar",
      "responder",
      "modificar",
    ]);
    expect(await eventos("ambiente.reclamo-de-la-comunidad-respondido", "reclamoId", reclamo.id)).toEqual([
      expect.objectContaining({ estado: "respondido", respondidoEl: "2027-04-20", responderAntesDel: "2027-04-25" }),
    ]);
    // Lo publicado no lleva los datos de quien reclama.
    const [recibido] = await eventos("ambiente.reclamo-de-la-comunidad-recibido", "reclamoId", reclamo.id);
    expect(recibido).not.toHaveProperty("reclamante");
    expect(recibido).not.toHaveProperty("contacto");
  });

  it("REQ-AMB-012: un reclamo sin respuesta pasado el plazo configurado genera una alerta, una sola vez", async () => {
    const usuario = concesionarioDe("social-plazo");
    // El plazo es el configurado al recibirlo: 5 días con esta configuración.
    const corto = await recibirReclamo({ ...entorno.dependencias, plazoDeRespuestaDeReclamosDias: 5 }, usuario, {
      ...nuevoReclamo({ recibidoEl: "2027-05-01" }),
      canal: "telefono",
    });
    expect(corto).toMatchObject({ plazoDias: 5, responderAntesDel: "2027-05-06", vencido: true });
    const respondido = await crear(usuario, RECLAMOS, nuevoReclamo({ recibidoEl: "2027-05-01" }));
    await pedir(usuario, "POST", `${RECLAMOS}/${respondido.id}/respuesta`, {
      version: 1,
      respuesta: "Resuelto",
      respondidoEl: "2027-05-02",
    });
    const enPlazo = await crear(usuario, RECLAMOS, nuevoReclamo({ recibidoEl: "2027-05-05" }));
    expect(enPlazo).toMatchObject({ responderAntesDel: "2027-05-20", vencido: false });

    const vencidos = (await pedir(usuario, "GET", `${RECLAMOS}?vencido=true`)).json();
    expect(vencidos.reclamos.map((r: { id: string }) => r.id)).toEqual([corto.id]);
    const otros = (await pedir(usuario, "GET", `${RECLAMOS}?vencido=false`)).json();
    expect(otros.reclamos.map((r: { id: string }) => r.id).sort()).toEqual([respondido.id, enPlazo.id].sort());

    const alertas = async (id: string) => eventos("ambiente.reclamo-de-la-comunidad-sin-respuesta", "reclamoId", id);
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-06T23:00:00-03:00");
    expect(await alertas(corto.id)).toEqual([]);
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-07T08:00:00-03:00");
    await correr(VENCIMIENTO_DE_DOCUMENTOS, "2027-05-08T08:00:00-03:00");
    expect(await alertas(corto.id)).toEqual([
      {
        reclamoId: corto.id,
        empresaId: "social-plazo",
        linea: "belgrano",
        ramal: "c3",
        recibidoEl: "2027-05-01",
        responderAntesDel: "2027-05-06",
      },
    ]);
    expect(await alertas(respondido.id)).toEqual([]);
    expect(await alertas(enPlazo.id)).toEqual([]);
    const { rows } = await sql<{ actor: string }>`
      select r.actor from auditoria.registro r
       where r.recurso like 'ambiente.aviso-reclamo/%' and r.despues->>'reclamoId' = ${corto.id}`.execute(
      entorno.dbDuena,
    );
    expect(rows).toEqual([{ actor: "sistema:ambiente.reclamo-sin-respuesta" }]);
  });

  it("REQ-AMB-012: la alerta corre cada hora con la tarea de vencimientos, sin sumar tareas al worker", () => {
    const tareas = crearTareasDeAmbiente({ concesion: CONCESION });
    expect(tareas.find((t) => t.nombre === VENCIMIENTO_DE_DOCUMENTOS)).toMatchObject({
      cron: "27 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
    });
    expect(tareas.map((t) => t.nombre)).toEqual([
      "ambiente.reloj-de-la-linea-de-base",
      "ambiente.reloj-del-sgas",
      "ambiente.vencimiento-de-documentos",
      "ambiente.remediacion-vencida",
      "ambiente.accion-correctiva-vencida",
    ]);
  });
});

describe("autorización de la gestión social", () => {
  it("REQ-AMB-012: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar la reunión, el convenio o el reclamo", async () => {
    const duena = concesionarioDe("social-duena");
    const reunion = await crear(
      duena,
      REGISTROS,
      nuevoRegistro({ clase: "reunion", venceEl: null, documento: documento("acta").cuerpo }),
    );
    const convenio = await crear(duena, REGISTROS, nuevoRegistro());
    const reclamo = await crear(duena, RECLAMOS, nuevoReclamo());
    const otra = USUARIOS.otraEmpresa;
    await crear(otra, REGISTROS, nuevoRegistro());
    await crear(otra, RECLAMOS, nuevoReclamo());

    const registros = (await pedir(otra, "GET", `${REGISTROS}?limite=200`)).json();
    expect(registros.registros.length).toBeGreaterThan(0);
    expect(registros.registros.every((r: { empresaId: string }) => r.empresaId === "operador-ejemplo")).toBe(true);
    const reclamos = (await pedir(otra, "GET", `${RECLAMOS}?limite=200`)).json();
    expect(reclamos.reclamos.length).toBeGreaterThan(0);
    expect(reclamos.reclamos.every((r: { empresaId: string }) => r.empresaId === "operador-ejemplo")).toBe(true);

    for (const id of [reunion.id, convenio.id]) {
      expect((await pedir(otra, "GET", `${REGISTROS}/${id}`)).statusCode).toBe(404);
      expect((await pedir(otra, "PATCH", `${REGISTROS}/${id}`, { version: 1, asunto: "Intruso" })).statusCode).toBe(
        404,
      );
    }
    const url = `${RECLAMOS}/${reclamo.id}`;
    expect((await pedir(otra, "GET", url)).statusCode).toBe(404);
    expect((await pedir(otra, "PATCH", url, { version: 1, estado: "en_tratamiento" })).statusCode).toBe(404);
    const responder = await pedir(otra, "POST", `${url}/respuesta`, {
      version: 1,
      respuesta: "Intruso",
      respondidoEl: "2027-04-20",
    });
    expect(responder.statusCode).toBe(404);
    expect((await pedir(duena, "GET", url)).json()).toMatchObject({ estado: "recibido", version: 1 });
    expect((await pedir(duena, "GET", `${REGISTROS}/${convenio.id}`)).json()).toMatchObject({ version: 1 });
  });

  it("REQ-AMB-012: el alta rechaza un ramal fuera del alcance y mover un registro o un reclamo a un ramal fuera del alcance se rechaza", async () => {
    const sub = USUARIOS.subcontratista;
    expect((await pedir(sub, "POST", REGISTROS, nuevoRegistro({ ramal: "c14" }))).statusCode).toBe(404);
    expect((await pedir(sub, "POST", RECLAMOS, nuevoReclamo({ ramal: "c14" }))).statusCode).toBe(404);

    const convenio = await crear(sub, REGISTROS, nuevoRegistro());
    const reclamo = await crear(sub, RECLAMOS, nuevoReclamo());
    expect(convenio).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
    expect(reclamo).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
    const moverRegistro = await pedir(sub, "PATCH", `${REGISTROS}/${convenio.id}`, { version: 1, ramal: "c14" });
    expect(moverRegistro.statusCode).toBe(404);
    const moverReclamo = await pedir(sub, "PATCH", `${RECLAMOS}/${reclamo.id}`, { version: 1, ramal: "c14" });
    expect(moverReclamo.statusCode).toBe(404);
    expect((await pedir(sub, "GET", `${REGISTROS}/${convenio.id}`)).json()).toMatchObject({ ramal: "c3", version: 1 });
    expect((await pedir(sub, "GET", `${RECLAMOS}/${reclamo.id}`)).json()).toMatchObject({ ramal: "c3", version: 1 });

    // Dentro de su alcance sí se mueve, y el km se vuelve a ubicar en el eje.
    const vecino = concesionarioDe("via-norte");
    const mover = await pedir(vecino, "PATCH", `${RECLAMOS}/${reclamo.id}`, { version: 1, ramal: "c14", km: 3 });
    expect(mover.json()).toMatchObject({ ramal: "c14", km: 3, version: 2 });
    expect((await pedir(sub, "GET", `${RECLAMOS}/${reclamo.id}`)).statusCode).toBe(404);
  });

  it("REQ-AMB-012: el alta toma la empresa del usuario y un rol de solo lectura no escribe", async () => {
    const usuario = concesionarioDe("social-empresa");
    expect(await crear(usuario, RECLAMOS, { ...nuevoReclamo(), empresaId: "otra" })).toMatchObject({
      empresaId: "social-empresa",
    });
    expect((await pedir(USUARIOS.cnrt, "POST", RECLAMOS, nuevoReclamo())).statusCode).toBe(403);
    expect((await pedir(USUARIOS.cnrt, "POST", REGISTROS, nuevoRegistro())).statusCode).toBe(403);
  });
});
