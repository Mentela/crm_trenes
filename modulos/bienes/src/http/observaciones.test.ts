// Observaciones y discrepancias del concesionario sobre el estado de los bienes transferidos (REQ-BIE-005; contrato
// 6.1.3, 6.1.5 y 6.3.5) contra PostgreSQL real (ADR 0006), con `fastify.inject`: una observación por bien con texto,
// fotos (huella SHA-256, autor y hora de captura) y el dato del anexo que contradice; el bien queda «en discrepancia»;
// cerrado el informe inicial de la línea, una observación nueva se rechaza. Autorización a través del bien, auditoría,
// outbox y OpenAPI. T1-135: cada foto llega con su archivo, que queda en el almacén (MinIO real) con la huella que
// calcula el servidor; primero se registra la intención en la base y después se sube.
import { createHash } from "node:crypto";
import type { Almacen } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

/** Las claves que recibió `subir`, y si tiene que fallar (como un S3 caído). */
const almacenDePrueba = { subidas: [] as string[], fallar: false };

/** El almacén del módulo: el de MinIO, con un registro de lo que se sube y la opción de que la subida falle. */
const almacen: Almacen = {
  prepararBucket: () => (real as NonNullable<typeof real>).almacen.prepararBucket(),
  async subir(entrada) {
    almacenDePrueba.subidas.push(entrada.clave);
    if (almacenDePrueba.fallar) throw new Error("El S3 no responde");
    return (real as NonNullable<typeof real>).almacen.subir(entrada);
  },
  leer: (referencia) => (real as NonNullable<typeof real>).almacen.leer(referencia),
  urlFirmada: (referencia) => (real as NonNullable<typeof real>).almacen.urlFirmada(referencia),
};

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", { almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const OBSERVACIONES = "/bienes/observaciones";
const INFORMES = "/bienes/informes-conjuntos";

/** Una foto JPEG (empieza con la firma del formato) distinta para cada letra. */
const jpeg = (letra: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)]);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
/** La SHA-256 del archivo de la foto: la que calcula el servidor. */
const huella = (letra: string) => createHash("sha256").update(jpeg(letra)).digest("hex");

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
  tipo: "image/jpeg",
  contenido: base64(jpeg(letra)),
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

    // T1-135: la foto quedó en el almacén, en la clave de su intención de carga, con la huella del servidor.
    const [fila] = await entorno.dbAdmin
      .selectFrom("bienes.fotos_de_observacion")
      .select(["archivo_clave", "archivo_version", "tipo", "tamano", "estado", "huella"])
      .where("observacion_id", "=", observacion.id)
      .execute();
    expect(fila).toEqual({
      archivo_clave: `bienes/concesionaria/observaciones/${observacion.id}/fotos/${observacion.fotos[0].id}.jpg`,
      archivo_version: expect.any(String),
      tipo: "image/jpeg",
      tamano: String(jpeg("a").length),
      estado: "guardada",
      huella: huella("a"),
    });
    const guardado = await almacen.leer({ clave: String(fila?.archivo_clave), version: String(fila?.archivo_version) });
    expect(guardado.huella).toBe(huella("a"));
    expect(Buffer.from(guardado.contenido)).toEqual(Buffer.from(jpeg("a")));

    // Primero la base (la observación y la intención de carga, auditadas), después el almacén y su registro.
    const sinFotos = { ...observacion, fotos: [] };
    expect(await auditados(observacion.id)).toEqual([
      {
        accion: "crear",
        actor: "usuario:u-concesionario",
        antes: null,
        despues: {
          ...sinFotos,
          fotosPendientes: [
            {
              id: observacion.fotos[0].id,
              clave: fila?.archivo_clave,
              huella: huella("a"),
              tipo: "image/jpeg",
              tamano: jpeg("a").length,
            },
          ],
        },
      },
      {
        accion: "guardar-fotos",
        actor: "usuario:u-concesionario",
        antes: sinFotos,
        despues: { ...observacion, versiones: [{ id: observacion.fotos[0].id, version: fila?.archivo_version }] },
      },
    ]);
    const datos = {
      observacionId: observacion.id,
      bienId,
      empresaId: "concesionaria",
      texto: observacion.texto,
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
      pideDesafectacion: true,
      autor: "usuario:u-concesionario",
    };
    expect(await eventos(observacion.id)).toEqual([
      { tipo: "bienes.observacion-registrada", version: 1, datos: { ...datos, fotos: [] } },
      {
        tipo: "bienes.observacion-ampliada",
        version: 1,
        datos: {
          ...datos,
          fotos: [
            {
              huella: huella("a"),
              nombre: "foto-a.jpg",
              autor: "Ana Pérez (concesionario)",
              capturadaEn: "2027-03-09T13:30:00.000Z",
            },
          ],
        },
      },
    ]);
  });

  it("REQ-BIE-005: sin texto ni dato del anexo, o con una foto sin archivo, no se guarda; un bien que no es transferido no se observa", async () => {
    const { id: bienId } = await bien();
    const subidas = almacenDePrueba.subidas.length;
    const incompleta = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, {
      bienId,
      texto: "  ",
      fotos: [foto("b", { contenido: null, capturadaEn: "2027-03-11T10:00:00-03:00" })],
    });
    expect(incompleta.statusCode).toBe(422);
    expect(incompleta.json()).toMatchObject({ codigo: "observacion-invalida" });
    expect(campos(incompleta)).toEqual(["texto", "datoDelAnexo", "fotos/0/contenido", "fotos/0/capturadaEn"]);

    const { id: incorporado } = await bien({ clase: "incorporado" });
    const otraClase = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(incorporado));
    expect(otraClase.statusCode).toBe(422);
    expect(otraClase.json()).toMatchObject({ codigo: "bien-no-transferido" });
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.observaciones where bien_id in (${bienId}, ${incorporado})`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([{ n: 0 }]);
    expect(almacenDePrueba.subidas).toHaveLength(subidas);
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
    // La misma foto con otro nombre: la huella del servidor es la misma, y no llega al almacén.
    const subidas = almacenDePrueba.subidas.length;
    const repetida = await pedir(USUARIOS.colega, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("a", { nombre: "copia.jpg" })],
    });
    expect(repetida.statusCode).toBe(422);
    expect(campos(repetida)).toEqual(["fotos/0/huella"]);
    expect(almacenDePrueba.subidas).toHaveLength(subidas);

    const registros = await auditados(observacion.id);
    expect(registros.map((r) => [r.accion, r.actor])).toEqual([
      ["crear", "usuario:u-concesionario"],
      ["guardar-fotos", "usuario:u-concesionario"],
      ["registrar-carga-de-fotos", "usuario:u-colega"],
      ["guardar-fotos", "usuario:u-colega"],
    ]);
    expect((await eventos(observacion.id)).map((e) => [e.tipo, (e.datos.fotos as unknown[]).length])).toEqual([
      ["bienes.observacion-registrada", 0],
      ["bienes.observacion-ampliada", 1],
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
    // Solo lo del alta (T1-135: la observación y después la foto guardada).
    expect((await auditados(observacion.id)).map((r) => r.accion)).toEqual(["crear", "guardar-fotos"]);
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
    // Solo lo del alta (T1-135: la observación y después la foto guardada).
    expect((await auditados(observacion.id)).map((r) => r.accion)).toEqual(["crear", "guardar-fotos"]);
    expect((await eventos(observacion.id)).map((e) => e.tipo)).toEqual([
      "bienes.observacion-registrada",
      "bienes.observacion-ampliada",
    ]);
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

async function filasDeFotos(observacionId: string) {
  return entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "estado", "archivo_clave", "archivo_version", "huella"])
    .where("observacion_id", "=", observacionId)
    .orderBy("secuencia")
    .execute();
}

describe("el archivo de las fotos (T1-135)", () => {
  /** Una foto con otro contenido y tipo, armada a mano. */
  const conArchivo = (bytes: Uint8Array, tipo: string, nombre = "otra.jpg") => ({
    ...foto("x", { nombre }),
    tipo,
    contenido: base64(bytes),
  });

  it("REQ-BIE-005: la huella guardada es el SHA-256 del contenido subido; la del cliente es opcional y, si viene, tiene que coincidir", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.from("plano del andén")]);
    const huellaDelPng = createHash("sha256").update(png).digest("hex");
    const { id: bienId } = await bien();
    const observacion = await observar(
      pedido(bienId, {
        fotos: [foto("h", { huella: huella("h").toUpperCase() }), conArchivo(png, "image/png", "plano.png")],
      }),
    );
    expect(observacion.fotos.map((f: { huella: string }) => f.huella)).toEqual([huella("h"), huellaDelPng]);
    const filas = await filasDeFotos(observacion.id);
    expect(filas.map((f) => [f.estado, f.archivo_clave?.endsWith(".png")])).toEqual([
      ["guardada", false],
      ["guardada", true],
    ]);
    for (const fila of filas) {
      const leido = await almacen.leer({ clave: String(fila.archivo_clave), version: String(fila.archivo_version) });
      expect(createHash("sha256").update(leido.contenido).digest("hex")).toBe(fila.huella);
    }
  });

  it("REQ-BIE-005: una huella del cliente distinta da 422 y no se registra ni se sube nada", async () => {
    const { id: bienId } = await bien();
    const subidas = almacenDePrueba.subidas.length;
    const distinta = await pedir(
      USUARIOS.concesionario,
      "POST",
      OBSERVACIONES,
      pedido(bienId, { fotos: [foto("i"), foto("j", { huella: huella("k") })] }),
    );
    expect(distinta.statusCode, distinta.body).toBe(422);
    expect(distinta.json()).toMatchObject({ codigo: "huella-no-coincide" });
    expect(campos(distinta)).toEqual(["fotos/1/huella"]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.observaciones where bien_id = ${bienId}`.execute(entorno.dbAdmin);
    expect(rows).toEqual([{ n: 0 }]);

    const observacion = await observar(pedido(bienId));
    const alSumar = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("l", { huella: "no-es-una-huella" })],
    });
    expect(alSumar.statusCode, alSumar.body).toBe(422);
    expect(alSumar.json()).toMatchObject({ codigo: "huella-no-coincide" });
    expect(await filasDeFotos(observacion.id)).toHaveLength(1);
    expect(almacenDePrueba.subidas).toHaveLength(subidas + 1);
  });

  it("REQ-BIE-005: un PDF o un ejecutable con tipo image/jpeg, o un tipo que no es de imagen, dan 422 sin subir nada", async () => {
    const { id: bienId } = await bien();
    const subidas = almacenDePrueba.subidas.length;
    const pdf = new Uint8Array([...Buffer.from("%PDF-1.7\n")]);
    const ejecutable = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, ...Buffer.from("This program")]);
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "POST",
      OBSERVACIONES,
      pedido(bienId, {
        fotos: [
          conArchivo(pdf, "image/jpeg", "a.jpg"),
          conArchivo(ejecutable, "image/jpeg", "b.jpg"),
          conArchivo(pdf, "application/pdf", "c.pdf"),
          foto("m", { contenido: "esto no es base64!" }),
        ],
      }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "observacion-invalida" });
    expect(campos(respuesta)).toEqual(["fotos/0/contenido", "fotos/1/contenido", "fotos/2/tipo", "fotos/3/contenido"]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.observaciones where bien_id = ${bienId}`.execute(entorno.dbAdmin);
    expect(rows).toEqual([{ n: 0 }]);
    expect(almacenDePrueba.subidas).toHaveLength(subidas);
  });

  it("REQ-BIE-005: si la subida falla, la foto queda pendiente, sin versión del almacén, y no sale en la observación", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    almacenDePrueba.fallar = true;
    try {
      const fallida = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
        fotos: [foto("n")],
      });
      expect(fallida.statusCode, fallida.body).toBe(502);
      expect(fallida.json()).toMatchObject({ codigo: "foto-no-subida" });
      expect(fallida.body).not.toContain("S3 no responde");

      // En el alta: la observación queda registrada, sin la foto que no se subió.
      const { id: otroBien } = await bien();
      const alta = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(otroBien, { fotos: [foto("o")] }));
      expect(alta.statusCode, alta.body).toBe(502);
      const listado = await pedir(USUARIOS.concesionario, "GET", `${OBSERVACIONES}?bienId=${otroBien}`);
      expect(listado.json().observaciones.map((o: { fotos: unknown[] }) => o.fotos)).toEqual([[]]);
    } finally {
      almacenDePrueba.fallar = false;
    }
    const filas = await filasDeFotos(observacion.id);
    expect(filas.map((f) => [f.huella, f.estado, f.archivo_version])).toEqual([
      [huella("a"), "guardada", expect.any(String)],
      [huella("n"), "pendiente", null],
    ]);
    expect(almacenDePrueba.subidas).toContain(filas[1]?.archivo_clave);
    const leida = await pedir(USUARIOS.concesionario, "GET", `${OBSERVACIONES}/${observacion.id}`);
    expect(leida.json().fotos.map((f: { huella: string }) => f.huella)).toEqual([huella("a")]);
    // La intención quedó auditada; la foto no se publicó.
    expect((await auditados(observacion.id)).map((r) => r.accion)).toEqual([
      "crear",
      "guardar-fotos",
      "registrar-carga-de-fotos",
    ]);
    expect((await eventos(observacion.id)).map((e) => e.tipo)).toEqual([
      "bienes.observacion-registrada",
      "bienes.observacion-ampliada",
    ]);

    // La pendiente cuenta como foto cargada: la misma foto no se vuelve a registrar.
    const otraVez = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("n")],
    });
    expect(otraVez.statusCode).toBe(422);
    expect(campos(otraVez)).toEqual(["fotos/0/huella"]);
  });

  it("REQ-BIE-005: si falla la subida en el alta, el 502 nombra la observación que quedó registrada (Location y detalle)", async () => {
    const { id: bienId } = await bien();
    almacenDePrueba.fallar = true;
    let alta: Awaited<ReturnType<typeof pedir>>;
    try {
      alta = await pedir(USUARIOS.concesionario, "POST", OBSERVACIONES, pedido(bienId, { fotos: [foto("t")] }));
    } finally {
      almacenDePrueba.fallar = false;
    }
    expect(alta.statusCode, alta.body).toBe(502);
    expect(alta.json()).toMatchObject({ codigo: "foto-no-subida" });
    const listado = await pedir(USUARIOS.concesionario, "GET", `${OBSERVACIONES}?bienId=${bienId}`);
    const [registrada] = listado.json().observaciones as { id: string; fotos: unknown[] }[];
    expect(registrada?.fotos).toEqual([]);
    expect(alta.headers.location).toBe(`${OBSERVACIONES}/${registrada?.id}`);
    expect(alta.json().detail).toContain(String(registrada?.id));
    // Con la observación que nombra el error, la foto se suma ahí en vez de repetir el alta.
    const sumada = await pedir(USUARIOS.concesionario, "POST", `${alta.headers.location}/fotos`, {
      fotos: [foto("u")],
    });
    expect(sumada.statusCode, sumada.body).toBe(200);
    expect(sumada.json().fotos.map((f: { huella: string }) => f.huella)).toEqual([huella("u")]);
  });

  it("REQ-BIE-005: una pendiente que la conciliación marca fallida no ocupa la huella: la misma foto se vuelve a cargar", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    almacenDePrueba.fallar = true;
    try {
      const fallida = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
        fotos: [foto("s")],
      });
      expect(fallida.statusCode, fallida.body).toBe(502);
    } finally {
      almacenDePrueba.fallar = false;
    }
    // La conciliación encuentra que el archivo no llegó al almacén y la marca fallida.
    await entorno.dbAdmin
      .updateTable("bienes.fotos_de_observacion")
      .set({ estado: "fallida" })
      .where("observacion_id", "=", observacion.id)
      .where("estado", "=", "pendiente")
      .execute();
    const otraVez = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("s")],
    });
    expect(otraVez.statusCode, otraVez.body).toBe(200);
    expect(otraVez.json().fotos.map((f: { huella: string }) => f.huella)).toEqual([huella("a"), huella("s")]);
    const filas = await filasDeFotos(observacion.id);
    expect(filas.map((f) => [f.huella, f.estado, f.archivo_version === null])).toEqual([
      [huella("a"), "guardada", false],
      [huella("s"), "fallida", true],
      [huella("s"), "guardada", false],
    ]);
    expect(filas[1]?.archivo_clave).not.toBe(filas[2]?.archivo_clave);
  });

  it("REQ-BIE-005: hay un tope de fotos por pedido y por observación, y las pendientes cuentan para el tope", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    const tanda = (desde: number, cantidad: number) =>
      Array.from({ length: cantidad }, (_, i) => foto(`tope-${desde + i}`));
    const demasiadas = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: tanda(0, 11),
    });
    expect(demasiadas.statusCode, demasiadas.body).toBe(422);
    expect(campos(demasiadas)).toEqual(["fotos"]);

    // Cuatro tandas de diez que el almacén no guarda: 41 fotos contando la del alta, 40 pendientes.
    almacenDePrueba.fallar = true;
    try {
      for (let i = 0; i < 4; i++) {
        const tandaFallida = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
          fotos: tanda(10 * (i + 1), 10),
        });
        expect(tandaFallida.statusCode, tandaFallida.body).toBe(502);
      }
    } finally {
      almacenDePrueba.fallar = false;
    }
    const subidas = almacenDePrueba.subidas.length;
    const pasada = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: tanda(100, 10),
    });
    expect(pasada.statusCode, pasada.body).toBe(422);
    expect(campos(pasada)).toEqual(["fotos"]);
    expect(almacenDePrueba.subidas).toHaveLength(subidas);
    const justa = await pedir(USUARIOS.concesionario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: tanda(200, 9),
    });
    expect(justa.statusCode, justa.body).toBe(200);
    expect(justa.json().fotos).toHaveLength(10);
    expect(await filasDeFotos(observacion.id)).toHaveLength(50);
  });

  it("REQ-BIE-005: un pedido sin permiso o sobre una observación de otra empresa no llega al almacén", async () => {
    const { id: bienId } = await bien();
    const observacion = await observar(pedido(bienId));
    const subidas = almacenDePrueba.subidas.length;
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.contratista]) {
      const ajena = await pedir(usuario, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, { fotos: [foto("p")] });
      expect(ajena.statusCode, usuario.id).toBe(404);
    }
    const sinPermiso = await pedir(USUARIOS.cnrt, "POST", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [foto("p")],
    });
    expect(sinPermiso.statusCode).toBe(403);
    expect((await pedir(USUARIOS.cnrt, "POST", OBSERVACIONES, pedido(bienId, { fotos: [foto("p")] }))).statusCode).toBe(
      403,
    );
    expect((await pedir(USUARIOS.otraEmpresa, "POST", OBSERVACIONES, pedido(bienId))).statusCode).toBe(404);
    expect(almacenDePrueba.subidas).toHaveLength(subidas);
    expect(await filasDeFotos(observacion.id)).toHaveLength(1);
  });
});

describe("sin almacén y con un tamaño máximo bajo (T1-135)", () => {
  const TAMANO_MAXIMO = 4096;
  let sinAlmacen: Entorno;

  beforeAll(async () => {
    sinAlmacen = await prepararEntorno("2027-03-10T12:00:00-03:00", { tamanoMaximoDeArchivo: TAMANO_MAXIMO });
  });

  afterAll(() => sinAlmacen?.cerrar());

  const pedirSinAlmacen = async (metodo: "POST" | "GET", url: string, cuerpo?: unknown) =>
    sinAlmacen.app.inject({
      method: metodo,
      url,
      headers: {
        authorization: `Bearer ${await sinAlmacen.token(USUARIOS.concesionario)}`,
        "content-type": "application/json",
      },
      ...(cuerpo === undefined ? {} : { payload: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) }),
    });

  it("REQ-BIE-005: sin almacén, una observación con fotos y sumar fotos dan 503; sin fotos se sigue registrando", async () => {
    const alta = await pedirSinAlmacen("POST", INVENTARIO, {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 20",
      ramal: "c3",
      km: 20,
    });
    expect(alta.statusCode, alta.body).toBe(201);
    const bienId = alta.json().id;
    const conFotos = await pedirSinAlmacen("POST", OBSERVACIONES, pedido(bienId));
    expect(conFotos.statusCode, conFotos.body).toBe(503);
    expect(conFotos.json()).toMatchObject({ codigo: "almacen-no-configurado" });
    const sinFotos = await pedirSinAlmacen("POST", OBSERVACIONES, pedido(bienId, { fotos: [] }));
    expect(sinFotos.statusCode, sinFotos.body).toBe(201);
    const fotos = await pedirSinAlmacen("POST", `${OBSERVACIONES}/${sinFotos.json().id}/fotos`, {
      fotos: [foto("q")],
    });
    expect(fotos.statusCode, fotos.body).toBe(503);
    expect(fotos.json()).toMatchObject({ codigo: "almacen-no-configurado" });
    const { rows } = await sql<{ observaciones: number; fotos: number }>`
      select (select count(*)::int from bienes.observaciones) as observaciones,
             (select count(*)::int from bienes.fotos_de_observacion) as fotos`.execute(sinAlmacen.dbAdmin);
    expect(rows).toEqual([{ observaciones: 1, fotos: 0 }]);
  });

  it("REQ-BIE-005: el cuerpo se acota con el tamaño máximo inyectado: por encima, 413; por debajo, llega a la aplicación", async () => {
    // base64 ocupa 4/3 de los bytes, más el margen para el resto del cuerpo (64 KiB).
    const limite = Math.ceil(TAMANO_MAXIMO / 3) * 4 + 64 * 1024;
    const cuerpo = (largo: number) => {
      const base = JSON.stringify({ fotos: [{ ...foto("r"), contenido: "" }] });
      return base.replace('"contenido":""', `"contenido":"${"A".repeat(largo - Buffer.byteLength(base))}"`);
    };
    const id = "obs_00000000-0000-4000-8000-000000000000";
    const encima = await pedirSinAlmacen("POST", `${OBSERVACIONES}/${id}/fotos`, cuerpo(limite + 1));
    expect(encima.statusCode, encima.body).toBe(413);
    const debajo = await pedirSinAlmacen("POST", `${OBSERVACIONES}/${id}/fotos`, cuerpo(limite));
    expect(debajo.statusCode, debajo.body).toBe(503);
    const alta = await pedirSinAlmacen("POST", OBSERVACIONES, cuerpo(limite + 1));
    expect(alta.statusCode, alta.body).toBe(413);
  });
});
