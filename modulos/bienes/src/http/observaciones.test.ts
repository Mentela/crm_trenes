// Observaciones y discrepancias del concesionario sobre el estado de los bienes transferidos (REQ-BIE-005; contrato
// 6.1.3, 6.1.5 y 6.3.5) contra PostgreSQL real (ADR 0006), con `fastify.inject`: una observación por bien con texto,
// fotos (huella SHA-256, autor y hora de captura) y el dato del anexo que contradice; el bien queda «en discrepancia»;
// cerrado el informe inicial de la línea, una observación nueva se rechaza. Autorización a través del bien, auditoría,
// outbox y OpenAPI.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const OBSERVACIONES = "/bienes/observaciones";
const INFORMES = "/bienes/informes-conjuntos";

const huella = (letra: string) => letra.repeat(64);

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
  return respuesta.json() as { id: string };
}

const foto = (letra: string, cambios: Record<string, unknown> = {}) => ({
  huella: huella(letra),
  nombre: `foto-${letra}.jpg`,
  autor: "Ana Pérez (concesionario)",
  capturadaEn: "2027-03-09T10:30:00-03:00",
  ...cambios,
});

const pedido = (bienId: string, cambios: Record<string, unknown> = {}) => ({
  bienId,
  texto: "El andén tiene el borde desprendido en 40 m",
  datoDelAnexo: { campo: "estado", valor: "Bueno" },
  fotos: [foto("a")],
  ...cambios,
});

async function observar(cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", OBSERVACIONES, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: unknown }>`
    select accion, actor, antes, despues from auditoria.registro where recurso = ${`bienes.observacion/${id}`}
     order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

async function eventos(id: string) {
  const { rows } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
    select tipo, version, datos from eventos.outbox
     where tipo like 'bienes.observacion-%' and datos->>'observacionId' = ${id} order by seq`.execute(entorno.dbAdmin);
  return rows;
}

async function enDiscrepancia(bienId: string, usuario: Usuario = USUARIOS.concesionario) {
  const listado = await pedir(usuario, "GET", `${RELEVAMIENTOS}?limite=200`);
  expect(listado.statusCode, listado.body).toBe(200);
  return (listado.json().bienes as { bienId: string; enDiscrepancia: boolean }[]).find((b) => b.bienId === bienId)
    ?.enDiscrepancia;
}

describe("alta de una observación", () => {
  it("REQ-BIE-005: se guarda por bien con texto, fotos (huella SHA-256, autor y hora de captura) y el dato del anexo; el bien queda en discrepancia", async () => {
    const { id: bienId } = await bien();
    expect(await enDiscrepancia(bienId)).toBe(false);
    const respuesta = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, {
      ...pedido(bienId, { pideDesafectacion: true }),
      empresaId: "otra-concesionaria",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const observacion = respuesta.json();
    expect(respuesta.headers.location).toBe(`${OBSERVACIONES}/${observacion.id}`);
    expect(observacion).toEqual({
      id: expect.stringMatching(/^obs_/),
      bienId,
      empresaId: "concesionaria",
      texto: "El andén tiene el borde desprendido en 40 m",
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
      pideDesafectacion: true,
      fotos: [
        {
          id: expect.stringMatching(/^fob_/),
          huella: huella("a"),
          nombre: "foto-a.jpg",
          autor: "Ana Pérez (concesionario)",
          capturadaEn: "2027-03-09T13:30:00.000Z",
          registradaPor: "usuario:u-concesionario",
          registradaEn: "2027-03-10T15:00:00.000Z",
        },
      ],
      registradaPor: "usuario:u-concesionario",
      registradaEn: "2027-03-10T15:00:00.000Z",
    });
    expect(await enDiscrepancia(bienId)).toBe(true);

    const leida = await pedir(USUARIOS.colega, "GET", `${OBSERVACIONES}/${observacion.id}`);
    expect(leida.statusCode, leida.body).toBe(200);
    expect(leida.json()).toEqual(observacion);

    expect(await auditados(observacion.id)).toEqual([
      { accion: "crear", actor: "usuario:u-concesionario", antes: null, despues: observacion },
    ]);
    expect(await eventos(observacion.id)).toEqual([
      {
        tipo: "bienes.observacion-registrada",
        version: 1,
        datos: {
          observacionId: observacion.id,
          bienId,
          empresaId: "concesionaria",
          texto: observacion.texto,
          datoDelAnexo: { campo: "estado", valor: "Bueno" },
          pideDesafectacion: true,
          fotos: [
            {
              huella: huella("a"),
              nombre: "foto-a.jpg",
              autor: "Ana Pérez (concesionario)",
              capturadaEn: "2027-03-09T13:30:00.000Z",
            },
          ],
          autor: "usuario:u-concesionario",
        },
      },
    ]);
  });

  it("REQ-BIE-005: sin texto ni dato del anexo, o con una foto sin huella, no se guarda; un bien que no es transferido no se observa", async () => {
    const { id: bienId } = await bien();
    const incompleta = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, {
      bienId,
      texto: "  ",
      fotos: [foto("b", { huella: "no-es-una-huella", capturadaEn: "2027-03-11T10:00:00-03:00" })],
    });
    expect(incompleta.statusCode).toBe(422);
    expect(incompleta.json()).toMatchObject({ codigo: "observacion-invalida" });
    expect(campos(incompleta)).toEqual(["texto", "datoDelAnexo", "fotos/0/huella", "fotos/0/capturadaEn"]);

    const { id: incorporado } = await bien({ clase: "incorporado" });
    const otraClase = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(incorporado));
    expect(otraClase.statusCode).toBe(422);
    expect(otraClase.json()).toMatchObject({ codigo: "bien-no-transferido" });
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.observaciones where bien_id in (${bienId}, ${incorporado})`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("REQ-BIE-005: se suman fotos a una observación hasta el cierre, sin repetir una foto", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    const sumadas = await pedir(USUARIOS.colega, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("c", { autor: "Juan Gómez (CNRT)" })],
    });
    expect(sumadas.statusCode, sumadas.body).toBe(200);
    expect(
      sumadas.json().fotos.map((f: { huella: string; registradaPor: string }) => [f.huella, f.registradaPor]),
    ).toEqual([
      [huella("a"), "usuario:u-concesionario"],
      [huella("c"), "usuario:u-colega"],
    ]);
    const repetida = await pedir(USUARIOS.colega, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("a")],
    });
    expect(repetida.statusCode).toBe(422);
    expect(campos(repetida)).toEqual(["fotos/0/huella"]);

    const registros = await auditados(observacion.id);
    expect(registros.map((r) => [r.accion, r.actor])).toEqual([
      ["crear", "usuario:u-concesionario"],
      ["modificar", "usuario:u-colega"],
    ]);
    expect((await eventos(observacion.id)).map((e) => [e.tipo, (e.datos.fotos as unknown[]).length])).toEqual([
      ["bienes.observacion-registrada", 1],
      ["bienes.observacion-ampliada", 1],
    ]);
  });
});

/** Edita un bien con su versión vigente (una versión nueva, REQ-BIE-001). */
async function editar(id: string, cambios: Record<string, unknown>) {
  const vigente = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${id}`);
  expect(vigente.statusCode, vigente.body).toBe(200);
  const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${id}`, {
    version: vigente.json().version,
    ...cambios,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(200);
}

const rechazoPorCierre = (respuesta: { statusCode: number; json(): unknown }) => {
  expect(respuesta.statusCode).toBe(422);
  expect(respuesta.json()).toMatchObject({ codigo: "informe-inicial-cerrado" });
};

describe("una sola oportunidad (contrato 6.3.5)", () => {
  // T1-133: dos bienes más de Urquiza, relevados antes del cierre: entran al informe que cierra el primer test y
  // después cambian de línea o de clase.
  let mudado: string;
  let observacionDelMudado: string;
  let reclasificado: string;

  beforeAll(async () => {
    const relevar = async (bienId: string) => {
      const relevado = await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, {
        bienId,
        existencia: "faltante",
        fecha: "2027-03-05",
        responsable: "Ana Pérez (CNRT)",
      });
      expect(relevado.statusCode, relevado.body).toBe(201);
    };
    mudado = (await bien({ linea: "urquiza", ramal: "u1", km: 11 })).id;
    observacionDelMudado = (await observar(pedido(mudado, { fotos: [foto("1")] }))).id;
    reclasificado = (await bien({ linea: "urquiza", ramal: "u1", km: 12 })).id;
    await relevar(mudado);
    await relevar(reclasificado);
  });

  it("REQ-BIE-005: cerrado el informe inicial, una observación nueva de estado sobre un bien transferido se rechaza", async () => {
    // Urquiza: una línea propia de este test, con todos sus bienes relevados para poder cerrar el informe.
    const { id: bienId } = await bien({ linea: "urquiza", ramal: "u1", km: 10 });
    const observacion = await observar(pedido(bienId));
    const relevado = await pedir(USUARIOS.concesionario, "POST", RELEVAMIENTOS, {
      bienId,
      existencia: "faltante",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    });
    expect(relevado.statusCode, relevado.body).toBe(201);
    const cierre = await pedir(USUARIOS.reservado, "POST", INFORMES, {
      linea: "urquiza",
      motivo: "Cierre del informe inicial de Urquiza (contrato 6.1)",
    });
    expect(cierre.statusCode, cierre.body).toBe(201);

    const nueva = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(bienId, { fotos: [foto("d")] }));
    expect(nueva.statusCode).toBe(422);
    expect(nueva.json()).toMatchObject({ codigo: "informe-inicial-cerrado" });
    const masFotos = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("e")],
    });
    expect(masFotos.statusCode).toBe(422);
    expect(masFotos.json()).toMatchObject({ codigo: "informe-inicial-cerrado" });
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.fotos_de_observacion where observacion_id = ${observacion.id}`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([{ n: 1 }]);

    // En otra línea, con el informe abierto, se sigue observando.
    const { id: enBelgrano } = await bien();
    await observar(pedido(enBelgrano));
  });

  it("REQ-BIE-005: un bien del informe cerrado que pasa a una línea con el informe abierto no se vuelve a observar", async () => {
    await editar(mudado, { linea: "belgrano", ramal: "c3", km: 30 });
    rechazoPorCierre(
      await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(mudado, { fotos: [foto("2")] })),
    );
    rechazoPorCierre(
      await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacionDelMudado}/fotos`, {
        fotos: [foto("3")],
      }),
    );
    const { rows } = await sql<{ observaciones: number; fotos: number }>`
      select (select count(*)::int from bienes.observaciones where bien_id = ${mudado}) as observaciones,
             (select count(*)::int from bienes.fotos_de_observacion where observacion_id = ${observacionDelMudado})
               as fotos`.execute(entorno.dbAdmin);
    expect(rows).toEqual([{ observaciones: 1, fotos: 1 }]);
  });

  it("REQ-BIE-005: un bien del informe cerrado que cambia de clase y vuelve a transferido no se vuelve a observar", async () => {
    await editar(reclasificado, { clase: "incorporado" });
    rechazoPorCierre(
      await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(reclasificado, { fotos: [foto("4")] })),
    );
    await editar(reclasificado, { clase: "transferido" });
    rechazoPorCierre(
      await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(reclasificado, { fotos: [foto("5")] })),
    );
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.observaciones where bien_id = ${reclasificado}`.execute(entorno.dbAdmin);
    expect(rows).toEqual([{ n: 0 }]);
  });
});

describe("autorización a través del bien", () => {
  it("REQ-BIE-005: un usuario de otra empresa no ve nada ajeno en el listado y recibe 404 al leer o modificar una observación", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    const listado = await pedir(USUARIOS.otraEmpresa, "GET", OBSERVACIONES);
    expect(listado.statusCode, listado.body).toBe(200);
    expect(listado.json()).toEqual({ observaciones: [], siguiente: null });
    const ajenoPorBien = await pedir(USUARIOS.otraEmpresa, "GET", `${OBSERVACIONES}?bienId=${bienId}`);
    expect(ajenoPorBien.json().observaciones).toEqual([]);

    const leida = await pedir(USUARIOS.otraEmpresa, "GET", `${OBSERVACIONES}/${observacion.id}`);
    expect(leida.statusCode).toBe(404);
    expect(leida.body).not.toContain(bienId);
    const fotos = await pedir(USUARIOS.otraEmpresa, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("f")],
    });
    expect(fotos.statusCode).toBe(404);
    const alta = await pedir(USUARIOS.otraEmpresa, "POST", OBSERVACIONES, pedido(bienId, { fotos: [foto("g")] }));
    expect(alta.statusCode).toBe(404);
    expect(await auditados(observacion.id)).toHaveLength(1);
  });

  it("REQ-BIE-005: un usuario de otra empresa con alcance sobre los bienes de la concesionaria no suma fotos a una observación", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    const fotos = await pedir(USUARIOS.contratista, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("6")],
    });
    expect(fotos.statusCode).toBe(404);
    const leida = await pedir(USUARIOS.concesionario, "GET", `${OBSERVACIONES}/${observacion.id}`);
    expect(leida.json()).toEqual(observacion);
    expect(await auditados(observacion.id)).toHaveLength(1);
    expect(await eventos(observacion.id)).toHaveLength(1);
  });

  it("REQ-BIE-005: el listado filtra el alcance en la consulta: un subcontratista del C-3 no ve lo del C-14, y la CNRT solo lee", async () => {
    const { id: enC3 } = await bien();
    const { id: enC14 } = await bien({ ramal: "c14", km: 200 });
    const enElC3 = await observar(pedido(enC3));
    const enElC14 = await observar(pedido(enC14));

    const listado = await pedir(USUARIOS.subcontratistaC3, "GET", `${OBSERVACIONES}?limite=200`);
    expect(listado.statusCode, listado.body).toBe(200);
    const ids = (listado.json().observaciones as { id: string }[]).map((o) => o.id);
    expect(ids).toContain(enElC3.id);
    expect(ids).not.toContain(enElC14.id);
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", `${OBSERVACIONES}/${enElC14.id}`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.soloUrquiza, "GET", `${OBSERVACIONES}/${enElC3.id}`)).statusCode).toBe(404);

    const porBien = await pedir(USUARIOS.cnrt, "GET", `${OBSERVACIONES}?bienId=${enC14}`);
    expect((porBien.json().observaciones as { id: string }[]).map((o) => o.id)).toEqual([enElC14.id]);
    expect((await pedir(USUARIOS.cnrt, "POST", OBSERVACIONES, pedido(enC3))).statusCode).toBe(403);
  });

  it("REQ-BIE-005: las rutas declaran su permiso y salen en el OpenAPI", async () => {
    expect((await pedir(null, "GET", OBSERVACIONES)).statusCode).toBe(401);
    const documento = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(documento.paths[OBSERVACIONES] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(documento.paths[`${OBSERVACIONES}/{id}`] ?? {})).toEqual(["get"]);
    expect(Object.keys(documento.paths[`${OBSERVACIONES}/{id}/fotos`] ?? {})).toEqual(["post"]);
  });
});
