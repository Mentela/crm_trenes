// Rutas del relevamiento de los bienes transferidos (REQ-BIE-003) contra PostgreSQL real (ADR 0006), con
// `fastify.inject`: alta y edición con existencia, estados, contratos y gravámenes, fecha y responsable; el listado del
// informe conjunto con los bienes no relevados; autorización a través del bien, auditoría, outbox y OpenAPI.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, idDeTexto, prepararEntorno, textosDelRegistro, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function bien(cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", INVENTARIO, {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    ...cambios,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string; version: number };
}

const verificado = (bienId: string, cambios: Record<string, unknown> = {}) => ({
  bienId,
  existencia: "verificada",
  estadoFisico: "Bueno, techo con filtraciones",
  estadoJuridico: "Dominio del Estado nacional, sin litigios",
  contratosYGravamenes: [{ tipo: "contrato", descripcion: "Alquiler de un local", referencia: "Expte. 1/2025" }],
  fecha: "2027-02-25",
  responsable: "Ana Pérez (CNRT)",
  ...cambios,
});

async function relevar(cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", RELEVAMIENTOS, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: unknown }>`
    select accion, actor, antes, despues from auditoria.registro where recurso = ${`bienes.relevamiento/${id}`}
     order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

async function eventos(id: string) {
  const { rows } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
    select tipo, version, datos from eventos.outbox
     where tipo like 'bienes.relevamiento-%' and datos->>'relevamientoId' = ${id} order by seq`.execute(
    entorno.dbAdmin,
  );
  return rows;
}

describe("alta del relevamiento", () => {
  it("REQ-BIE-003: un bien transferido queda con existencia, estado físico y jurídico, contratos y gravámenes, fecha y responsable", async () => {
    const { id: bienId } = await bien();
    const respuesta = await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, {
      ...verificado(bienId),
      empresaId: "otra-concesionaria",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const relevamiento = respuesta.json();
    expect(respuesta.headers.location).toBe(`${RELEVAMIENTOS}/${relevamiento.id}`);
    expect(relevamiento).toEqual({
      id: expect.stringMatching(/^rlv_/),
      bienId,
      // La empresa es la del usuario autenticado: la del cuerpo se descarta.
      empresaId: "concesionaria",
      existencia: "verificada",
      estadoFisico: "Bueno, techo con filtraciones",
      estadoJuridico: "Dominio del Estado nacional, sin litigios",
      contratosYGravamenes: [{ tipo: "contrato", descripcion: "Alquiler de un local", referencia: "Expte. 1/2025" }],
      fecha: "2027-02-25",
      responsable: "Ana Pérez (CNRT)",
      version: 1,
      registradoPor: "usuario:u-concesionario",
      registradoEn: "2027-03-01T15:00:00.000Z",
      actualizadoPor: "usuario:u-concesionario",
      actualizadoEn: "2027-03-01T15:00:00.000Z",
    });
    // T1-499: los textos que pueden nombrar a una persona están en la tabla reservada; la auditoría lleva sus ids.
    const registros = await auditados(relevamiento.id);
    expect(registros).toEqual([
      expect.objectContaining({
        accion: "crear",
        actor: "usuario:u-concesionario",
        despues: {
          ...relevamiento,
          estadoJuridico: "[reservado]",
          contratosYGravamenes: [{ tipo: "contrato", descripcion: "[reservado]", referencia: "[reservado]" }],
          responsable: "[reservado]",
          textosGuardados: expect.arrayContaining([{ campo: "responsable", id: idDeTexto() }]),
        },
      }),
    ]);
    expect(await textosDelRegistro(entorno.dbAdmin, registros[0]?.despues)).toEqual({
      responsable: "Ana Pérez (CNRT)",
      estadoJuridico: "Dominio del Estado nacional, sin litigios",
      "contratosYGravamenes[0].descripcion": "Alquiler de un local",
      "contratosYGravamenes[0].referencia": "Expte. 1/2025",
    });
    expect(await eventos(relevamiento.id)).toEqual([
      {
        tipo: "bienes.relevamiento-registrado",
        version: 2,
        datos: {
          relevamientoId: relevamiento.id,
          bienId,
          empresaId: "concesionaria",
          version: 1,
          existencia: "verificada",
          estadoFisico: "Bueno, techo con filtraciones",
          contratosYGravamenes: [{ tipo: "contrato" }],
          fecha: "2027-02-25",
          autor: "usuario:u-concesionario",
        },
      },
    ]);
    const leido = await pedir(USUARIOS.cnrt, "GET", `${RELEVAMIENTOS}/${relevamiento.id}`);
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.json()).toEqual(relevamiento);
  });

  it("REQ-BIE-003: un bien faltante lleva fecha y responsable; un verificado sin estados se rechaza con todas las faltas", async () => {
    const { id: bienId } = await bien();
    const incompleto = await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, { bienId, existencia: "verificada" });
    expect(incompleto.statusCode).toBe(422);
    expect(incompleto.json().codigo).toBe("relevamiento-invalido");
    expect(campos(incompleto)).toEqual(["estadoFisico", "estadoJuridico", "fecha", "responsable"]);
    const faltante = await relevar({ bienId, existencia: "faltante", fecha: "2027-03-01", responsable: "Juan Gómez" });
    expect(faltante).toMatchObject({ existencia: "faltante", estadoFisico: null, contratosYGravamenes: [] });
  });

  it("REQ-BIE-003: solo los bienes transferidos se relevan para el informe conjunto", async () => {
    const { id: bienId } = await bien({ clase: "incorporado" });
    const respuesta = await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, verificado(bienId));
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json().codigo).toBe("bien-no-transferido");
  });

  it("REQ-BIE-003: un bien tiene un solo relevamiento: el segundo alta es un 409", async () => {
    const { id: bienId } = await bien();
    await relevar(verificado(bienId));
    const otra = await pedir(USUARIOS.colega, "POST", RELEVAMIENTOS, verificado(bienId));
    expect(otra.statusCode).toBe(409);
  });

  it("REQ-BIE-003: un bien inexistente, de otra empresa o fuera del ramal del usuario da 404; la CNRT no escribe (403)", async () => {
    const { id: bienId } = await bien({ ramal: "c14", km: 30 });
    expect((await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, verificado("bie_inexistente"))).statusCode).toBe(
      404,
    );
    expect((await pedir(USUARIOS.otraEmpresa, "POST", RELEVAMIENTOS, verificado(bienId))).statusCode).toBe(404);
    expect((await pedir(USUARIOS.subcontratistaC3, "POST", RELEVAMIENTOS, verificado(bienId))).statusCode).toBe(404);
    // El operador ve lo de la concesionaria, pero el relevamiento es de la empresa del bien: no lo carga otra empresa.
    expect((await pedir(USUARIOS.operador, "POST", RELEVAMIENTOS, verificado(bienId))).statusCode).toBe(404);
    expect((await pedir(USUARIOS.cnrt, "POST", RELEVAMIENTOS, verificado(bienId))).statusCode).toBe(403);
  });
});

describe("edición del relevamiento", () => {
  it("REQ-BIE-003: cambia con la versión que se editó, se audita con antes y después y publica los campos cambiados", async () => {
    const { id: bienId } = await bien();
    const creado = await relevar({ bienId, existencia: "no_relevada" });
    entorno.reloj.avanzar(60_000);
    const respuesta = await pedir(USUARIOS.colega, "PATCH", `${RELEVAMIENTOS}/${creado.id}`, {
      version: 1,
      existencia: "verificada",
      estadoFisico: "Regular",
      estadoJuridico: "Sin gravámenes",
      fecha: "2027-03-01",
      responsable: "Equipo conjunto",
      empresaId: "otra-concesionaria",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const editado = respuesta.json();
    expect(editado).toMatchObject({
      id: creado.id,
      empresaId: "concesionaria",
      existencia: "verificada",
      version: 2,
      registradoPor: "usuario:u-concesionario",
      actualizadoPor: "usuario:u-colega",
    });
    const registros = await auditados(creado.id);
    expect(registros).toEqual([
      expect.objectContaining({ accion: "crear" }),
      expect.objectContaining({
        accion: "modificar",
        actor: "usuario:u-colega",
        antes: creado,
        despues: {
          ...editado,
          estadoJuridico: "[reservado]",
          responsable: "[reservado]",
          textosGuardados: [
            { campo: "responsable", id: idDeTexto() },
            { campo: "estadoJuridico", id: idDeTexto() },
          ],
        },
      }),
    ]);
    expect(await textosDelRegistro(entorno.dbAdmin, registros[1]?.despues)).toEqual({
      responsable: "Equipo conjunto",
      estadoJuridico: "Sin gravámenes",
    });
    expect((await eventos(creado.id)).at(-1)).toMatchObject({
      tipo: "bienes.relevamiento-modificado",
      datos: { version: 2, cambios: ["existencia", "estadoFisico", "estadoJuridico", "fecha", "responsable"] },
    });
    const vieja = await pedir(USUARIOS.concesionario, "PATCH", `${RELEVAMIENTOS}/${creado.id}`, {
      version: 1,
      estadoFisico: "Malo",
    });
    expect(vieja.statusCode).toBe(409);
    const invalida = await pedir(USUARIOS.concesionario, "PATCH", `${RELEVAMIENTOS}/${creado.id}`, {
      version: 2,
      estadoFisico: null,
    });
    expect(invalida.statusCode).toBe(422);
    expect(campos(invalida)).toEqual(["estadoFisico"]);
  });
});

describe("informe conjunto: listado y alcance", () => {
  it("REQ-BIE-003: cada bien transferido figura con su existencia; sin relevamiento, «no relevada»", async () => {
    const sinRelevar = await bien({ descripcion: "Galpón sin relevar" });
    const relevado = await bien({ descripcion: "Galpón relevado" });
    await relevar(verificado(relevado.id));
    const incorporado = await bien({ clase: "incorporado", descripcion: "Bien incorporado" });

    const respuesta = await pedir(USUARIOS.concesionario, "GET", `${RELEVAMIENTOS}?limite=200`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const filas = respuesta.json().bienes as { bienId: string; existencia: string; relevamiento: unknown }[];
    expect(filas.find((f) => f.bienId === sinRelevar.id)).toMatchObject({
      existencia: "no_relevada",
      relevamiento: null,
    });
    expect(filas.find((f) => f.bienId === relevado.id)).toMatchObject({
      existencia: "verificada",
      relevamiento: expect.objectContaining({ bienId: relevado.id, responsable: "Ana Pérez (CNRT)" }),
    });
    expect(filas.some((f) => f.bienId === incorporado.id)).toBe(false);

    const noRelevados = await pedir(
      USUARIOS.concesionario,
      "GET",
      `${RELEVAMIENTOS}?existencia=no_relevada&limite=200`,
    );
    const ids = (noRelevados.json().bienes as { bienId: string; existencia: string }[]).map((f) => f.bienId);
    expect(ids).toContain(sinRelevar.id);
    expect(ids).not.toContain(relevado.id);
  });

  it("REQ-BIE-003: un usuario de otra empresa no ve nada ajeno en el listado y recibe 404 al leer o modificar", async () => {
    const { id: bienId } = await bien();
    const relevamiento = await relevar(verificado(bienId));
    const ajeno = await bien({ descripcion: "Bien de la otra empresa" }, USUARIOS.otraEmpresa);

    const listado = await pedir(USUARIOS.otraEmpresa, "GET", `${RELEVAMIENTOS}?limite=200`);
    expect(listado.statusCode).toBe(200);
    expect((listado.json().bienes as { bienId: string }[]).map((f) => f.bienId)).toEqual([ajeno.id]);

    const ajenoPorId = await pedir(USUARIOS.otraEmpresa, "GET", `${RELEVAMIENTOS}/${relevamiento.id}`);
    expect(ajenoPorId.statusCode).toBe(404);
    // El 404 es igual al de un relevamiento que no existe: no nombra el bien.
    expect(ajenoPorId.json()).toMatchObject({ title: "Relevamiento no encontrado", detail: relevamiento.id });
    expect(ajenoPorId.body).not.toContain(bienId);
    const patch = await pedir(USUARIOS.otraEmpresa, "PATCH", `${RELEVAMIENTOS}/${relevamiento.id}`, {
      version: 1,
      estadoFisico: "Malo",
    });
    expect(patch.statusCode).toBe(404);
    expect(
      (await pedir(USUARIOS.concesionario, "GET", `${RELEVAMIENTOS}/${relevamiento.id}`)).json().estadoFisico,
    ).toBe("Bueno, techo con filtraciones");
  });

  it("REQ-BIE-003: el alcance por ramal y línea se aplica a través del bien, en el listado y por id", async () => {
    const enC14 = await bien({ ramal: "c14", km: 40, descripcion: "En el C-14" });
    const relevamiento = await relevar(verificado(enC14.id));
    const enC3 = await bien({ descripcion: "En el C-3" });

    const listado = await pedir(USUARIOS.subcontratistaC3, "GET", `${RELEVAMIENTOS}?limite=200`);
    const ids = (listado.json().bienes as { bienId: string; ramal: string }[]).map((f) => f.bienId);
    expect(ids).toContain(enC3.id);
    expect(ids).not.toContain(enC14.id);
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", `${RELEVAMIENTOS}/${relevamiento.id}`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.soloUrquiza, "GET", `${RELEVAMIENTOS}/${relevamiento.id}`)).statusCode).toBe(404);
  });

  it("REQ-BIE-003: las rutas declaran su permiso y salen en el OpenAPI", async () => {
    expect((await pedir(null, "GET", RELEVAMIENTOS)).statusCode).toBe(401);
    const documento = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(documento.paths[RELEVAMIENTOS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(documento.paths[`${RELEVAMIENTOS}/{id}`] ?? {})).toEqual(["get", "patch"]);
  });
});
