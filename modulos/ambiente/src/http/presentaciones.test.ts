// Presentación a la AC de la línea de base y del SGAS con fecha y constancia (T1-78), contra PostgreSQL + PostGIS y S3
// reales (ADR 0006) con `fastify.inject`, y los relojes de la TdP corridos como los corre el worker. Cada escenario usa
// su propia empresa para no depender de lo que presentan los demás.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearTareasDeAmbiente, RELOJ_DE_LA_TDP, RELOJ_DEL_SGAS } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: la presentación no puede ser futura. La TdP es el 1 de marzo de 2027. */
const HOY = "2027-02-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const PUNTOS = "/ambiente/linea-de-base/puntos";
const VERSIONES = "/ambiente/linea-de-base/versiones";
const SGAS = "/ambiente/sgas/versiones";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const foto = () => ({
  tipo: "image/jpeg",
  contenido: enBase64(
    jpegConExif({
      fechaHora: "2027:01:10 10:30:00",
      desfase: "-03:00",
      posicion: { lat: -26.75, lon: -65.2 },
      relleno: ++semilla,
    }),
  ),
});

const pdf = () => new TextEncoder().encode(`%PDF-1.4\n% presentacion ${++semilla}\n%%EOF\n`);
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

const crearPunto = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, PUNTOS, {
    linea: "belgrano",
    ramal: "c3",
    km: 5.25,
    descripcion: "Alcantarilla con residuos acumulados",
    relevadoEl: "2027-01-10",
    fotos: [foto()],
    ...cambios,
  });

async function congelar(usuario: Usuario) {
  const respuesta = await pedir(usuario, "POST", VERSIONES, { linea: "belgrano" });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const registrarSgas = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, SGAS, {
    vigenteDesde: "2027-01-15",
    responsable: "Ing. Ana Pérez",
    normasDeReferencia: ["Ley 25.675", "IFC ND1"],
    documento: { tipo: "application/pdf", contenido: enBase64(pdf()) },
    ...cambios,
  });

const presentacion = (cambios: Record<string, unknown> = {}) => ({
  presentadaEn: "2027-02-08T10:30:00-03:00",
  medio: "expediente_electronico",
  referencia: "EX-2027-00012345-APN-CNRT",
  version: 1,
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

async function correrTarea(nombre: string, ahora: string) {
  const tarea = crearTareasDeAmbiente({ concesion: CONCESION, avisoDiasAntes: 15, reloj: relojFijo(ahora) }).find(
    (t) => t.nombre === nombre,
  );
  if (!tarea) throw new Error(`falta la tarea ${nombre}`);
  const db = crearDb<object>(entorno.base.pool);
  await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
}

describe("presentación de la línea de base a la AC", () => {
  it("REQ-AMB-003: presentar la versión la deja «presentada» con fecha, medio, constancia y la huella del paquete", async () => {
    const usuario = concesionarioDe("presenta-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);

    const respuesta = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/presentacion`, presentacion());
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      id: version.id,
      estado: "presentada",
      presentadaEn: "2027-02-08T13:30:00.000Z",
      version: 2,
      huella: version.huella,
      presentacion: {
        id: expect.stringMatching(/^pre_/),
        presentadaEn: "2027-02-08T13:30:00.000Z",
        medio: "expediente_electronico",
        referencia: "EX-2027-00012345-APN-CNRT",
        // La constancia de qué se entregó: la huella del paquete congelado con puntos, pasivos y fotos.
        huella: version.huella,
        documento: null,
        aTiempo: true,
        registradaPor: "usuario:u-presenta-lb-sa",
      },
    });
    const leida = (await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json();
    expect(leida.presentacion).toEqual(respuesta.json().presentacion);
    expect(leida.contenido).toEqual(version.contenido);

    expect((await auditados(`ambiente.version-linea-base/${version.id}`)).map((a) => a.accion)).toEqual([
      "congelar",
      "presentar",
    ]);
    const [evento] = await eventos("ambiente.linea-de-base-presentada-a-la-ac", "versionId", version.id);
    expect(evento).toMatchObject({
      presentacionId: respuesta.json().presentacion.id,
      empresaId: "presenta-lb-sa",
      linea: "belgrano",
      numero: 1,
      huella: version.huella,
      presentadaEn: "2027-02-08T13:30:00.000Z",
      medio: "expediente_electronico",
      referencia: "EX-2027-00012345-APN-CNRT",
      aTiempo: true,
      documentoHuella: null,
    });
  });

  it("REQ-AMB-003: el acuse de recibo adjunto queda en el almacén con su huella", async () => {
    const usuario = concesionarioDe("acuse-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);
    const acuse = pdf();

    const respuesta = await pedir(
      usuario,
      "POST",
      `${VERSIONES}/${version.id}/presentacion`,
      presentacion({ medio: "mesa_de_entradas", documento: { tipo: "application/pdf", contenido: enBase64(acuse) } }),
    );
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const { documento } = respuesta.json().presentacion;
    expect(documento).toMatchObject({ huella: sha256(acuse), tipo: "application/pdf", tamano: acuse.length });
    expect(documento.clave).toMatch(/^ambiente\/documentos\/presentaciones\//);
    const [evento] = await eventos("ambiente.linea-de-base-presentada-a-la-ac", "versionId", version.id);
    expect(evento).toMatchObject({ documentoHuella: sha256(acuse) });
  });

  it("REQ-AMB-003: con la presentación el reloj de la TdP se cumple y no avisa", async () => {
    const usuario = concesionarioDe("reloj-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);
    const presentada = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/presentacion`, presentacion());
    expect(presentada.statusCode, presentada.body).toBe(200);

    await correrTarea(RELOJ_DE_LA_TDP, "2027-02-20T12:00:00-03:00");
    await correrTarea(RELOJ_DE_LA_TDP, "2027-03-02T00:00:00-03:00");
    expect(await eventos("ambiente.reloj-de-la-linea-de-base-avisado", "empresaId", "reloj-lb-sa")).toEqual([]);
  });

  it("REQ-AMB-003: sin fecha válida, medio ni constancia, o con fecha futura o anterior al congelamiento, no se presenta", async () => {
    const usuario = concesionarioDe("faltas-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);
    const url = `${VERSIONES}/${version.id}/presentacion`;

    const futura = await pedir(usuario, "POST", url, presentacion({ presentadaEn: "2027-02-11T10:00:00-03:00" }));
    expect(futura.statusCode).toBe(422);
    expect(futura.json()).toMatchObject({ codigo: "presentacion-invalida" });
    expect(futura.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["presentadaEn"]);
    const antes = await pedir(usuario, "POST", url, presentacion({ presentadaEn: "2026-01-01T10:00:00-03:00" }));
    expect(antes.statusCode).toBe(422);
    const sinConstancia = await pedir(usuario, "POST", url, presentacion({ referencia: "   " }));
    expect(sinConstancia.statusCode).toBe(422);
    expect(sinConstancia.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["referencia"]);
    const sinMedio = await pedir(usuario, "POST", url, presentacion({ medio: undefined }));
    expect(sinMedio.statusCode).toBe(400);
    const vieja = await pedir(usuario, "POST", url, presentacion({ version: 7 }));
    expect(vieja.statusCode).toBe(409);

    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json()).toMatchObject({
      estado: "congelada",
      presentadaEn: null,
      presentacion: null,
    });
  });

  it("REQ-AMB-003: cada versión se presenta una vez, la última, y no después del acto de la AC", async () => {
    const usuario = concesionarioDe("una-vez-lb-sa");
    const punto = await crearPunto(usuario);
    const primera = await congelar(usuario);
    await pedir(usuario, "PATCH", `${PUNTOS}/${punto.id}`, { version: 1, descripcion: "Limpio" });
    const segunda = await congelar(usuario);

    const reemplazada = await pedir(usuario, "POST", `${VERSIONES}/${primera.id}/presentacion`, presentacion());
    expect(reemplazada.statusCode).toBe(409);
    expect(reemplazada.json()).toMatchObject({ codigo: "version-reemplazada" });

    const url = `${VERSIONES}/${segunda.id}/presentacion`;
    expect((await pedir(usuario, "POST", url, presentacion())).statusCode).toBe(200);
    const otraVez = await pedir(usuario, "POST", url, presentacion({ version: 2 }));
    expect(otraVez.statusCode).toBe(409);
    expect(otraVez.json()).toMatchObject({ codigo: "version-ya-presentada" });

    // El acto de la AC no puede ser anterior a la presentación que resuelve.
    const actoAntes = await pedir(usuario, "POST", `${VERSIONES}/${segunda.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-07",
      referencia: "Nota CNRT 1/2027",
      version: 2,
    });
    expect(actoAntes.statusCode).toBe(422);
    expect(actoAntes.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["fecha"]);
    const acto = await pedir(usuario, "POST", `${VERSIONES}/${segunda.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-09",
      referencia: "Nota CNRT 1/2027",
      version: 2,
    });
    expect(acto.statusCode, acto.body).toBe(200);
    // La presentación sigue ahí con su constancia después de que la AC se expide.
    expect(acto.json()).toMatchObject({
      estado: "aprobada",
      presentacion: { referencia: "EX-2027-00012345-APN-CNRT" },
    });
  });

  it("REQ-AMB-003: sobre una versión que la AC ya resolvió no se registra otra presentación", async () => {
    const usuario = concesionarioDe("resuelta-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);
    // Decisión de dominio (2026-11-28): la AC solo resuelve una versión que se le presentó por el CRM.
    const presentada = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/presentacion`, presentacion());
    expect(presentada.statusCode, presentada.body).toBe(200);
    const acto = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "observada",
      fecha: "2027-02-10",
      referencia: "Nota CNRT 2/2027",
      version: 2,
    });
    expect(acto.statusCode, acto.body).toBe(200);
    const respuesta = await pedir(
      usuario,
      "POST",
      `${VERSIONES}/${version.id}/presentacion`,
      presentacion({ version: 3 }),
    );
    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.json()).toMatchObject({ codigo: "version-ya-resuelta" });
  });

  it("REQ-AMB-003: una fecha que no existe en el calendario responde 422 y no guarda la presentación", async () => {
    const usuario = concesionarioDe("calendario-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);
    const url = `${VERSIONES}/${version.id}/presentacion`;

    for (const presentadaEn of [
      "2026-11-31T10:00:00-03:00",
      "2027-02-29T10:00:00-03:00",
      "2027-02-05T24:00:00-03:00",
    ]) {
      const respuesta = await pedir(usuario, "POST", url, presentacion({ presentadaEn }));
      expect(respuesta.statusCode, presentadaEn).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "presentacion-invalida" });
      expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["presentadaEn"]);
    }

    const { rows } = await sql<{ id: string }>`
      select id from ambiente.presentaciones_ac where version_linea_base_id = ${version.id}`.execute(entorno.db);
    expect(rows).toEqual([]);
    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json()).toMatchObject({
      estado: "congelada",
      presentadaEn: null,
      presentacion: null,
      version: 1,
    });
    expect((await auditados(`ambiente.version-linea-base/${version.id}`)).map((a) => a.accion)).toEqual(["congelar"]);
    expect(await eventos("ambiente.linea-de-base-presentada-a-la-ac", "versionId", version.id)).toEqual([]);
  });

  it("REQ-AMB-003: la AC no resuelve una versión que no se le presentó por el CRM (409 y nada cambia)", async () => {
    const usuario = concesionarioDe("sin-presentar-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);

    const acto = await pedir(usuario, "POST", `${VERSIONES}/${version.id}/acto-de-la-ac`, {
      resultado: "aprobada",
      fecha: "2027-02-10",
      referencia: "Nota CNRT 3/2027",
      version: 1,
    });
    expect(acto.statusCode).toBe(409);
    expect(acto.json()).toMatchObject({ codigo: "version-sin-presentar" });
    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json()).toMatchObject({
      estado: "congelada",
      acto: null,
      version: 1,
    });
    expect((await auditados(`ambiente.version-linea-base/${version.id}`)).map((a) => a.accion)).toEqual(["congelar"]);
    expect(await eventos("ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado", "versionId", version.id)).toEqual(
      [],
    );
  });

  it("REQ-AMB-003: otra empresa recibe 404, la CNRT no presenta y un ramal suelto no ve la versión", async () => {
    const usuario = concesionarioDe("ajena-lb-sa");
    await crearPunto(usuario);
    const version = await congelar(usuario);
    const url = `${VERSIONES}/${version.id}/presentacion`;
    expect((await pedir(USUARIOS.otraEmpresa, "POST", url, presentacion())).statusCode).toBe(404);
    expect((await pedir(USUARIOS.cnrt, "POST", url, presentacion())).statusCode).toBe(403);
    expect((await pedir(USUARIOS.subcontratista, "POST", url, presentacion())).statusCode).toBe(404);
    expect((await pedir(usuario, "GET", `${VERSIONES}/${version.id}`)).json().estado).toBe("congelada");
  });
});

describe("presentación del SGAS a la AC", () => {
  it("REQ-AMB-004: presentar la versión del SGAS la deja con fecha, medio, constancia y la huella del documento", async () => {
    const usuario = concesionarioDe("presenta-sgas-ac-sa");
    const version = await registrarSgas(usuario);

    const respuesta = await pedir(usuario, "POST", `${SGAS}/${version.id}/presentacion`, presentacion());
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      id: version.id,
      presentadaEn: "2027-02-08T13:30:00.000Z",
      version: 2,
      presentacion: {
        id: expect.stringMatching(/^pre_/),
        presentadaEn: "2027-02-08T13:30:00.000Z",
        medio: "expediente_electronico",
        referencia: "EX-2027-00012345-APN-CNRT",
        huella: version.documento.huella,
        documento: null,
        aTiempo: true,
        registradaPor: "usuario:u-presenta-sgas-ac-sa",
      },
    });
    expect((await pedir(usuario, "GET", `${SGAS}/${version.id}`)).json().presentacion).toEqual(
      respuesta.json().presentacion,
    );
    expect((await pedir(usuario, "GET", `${SGAS}/vigente?fecha=2027-02-10`)).json().presentacion).toMatchObject({
      referencia: "EX-2027-00012345-APN-CNRT",
    });

    expect((await auditados(`ambiente.version-sgas/${version.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "presentar",
    ]);
    const [evento] = await eventos("ambiente.sgas-presentado-a-la-ac", "versionId", version.id);
    expect(evento).toMatchObject({
      presentacionId: respuesta.json().presentacion.id,
      empresaId: "presenta-sgas-ac-sa",
      numero: 1,
      huella: version.documento.huella,
      presentadaEn: "2027-02-08T13:30:00.000Z",
      medio: "expediente_electronico",
      referencia: "EX-2027-00012345-APN-CNRT",
      aTiempo: true,
      documentoHuella: null,
    });
  });

  it("REQ-AMB-004: con la presentación el reloj del SGAS se cumple y no avisa", async () => {
    const usuario = concesionarioDe("reloj-sgas-ac-sa");
    const version = await registrarSgas(usuario);
    const acuse = pdf();
    const presentada = await pedir(
      usuario,
      "POST",
      `${SGAS}/${version.id}/presentacion`,
      presentacion({ documento: { tipo: "application/pdf", contenido: enBase64(acuse) } }),
    );
    expect(presentada.statusCode, presentada.body).toBe(200);
    expect(presentada.json().presentacion.documento).toMatchObject({ huella: sha256(acuse) });

    await correrTarea(RELOJ_DEL_SGAS, "2027-02-20T12:00:00-03:00");
    await correrTarea(RELOJ_DEL_SGAS, "2027-03-02T12:00:00-03:00");
    expect(await eventos("ambiente.reloj-del-sgas-avisado", "empresaId", "reloj-sgas-ac-sa")).toEqual([]);
  });

  it("REQ-AMB-004: cada versión se presenta una vez y la última; una versión nueva no borra la presentada", async () => {
    const usuario = concesionarioDe("una-vez-sgas-sa");
    const primera = await registrarSgas(usuario);
    expect((await pedir(usuario, "POST", `${SGAS}/${primera.id}/presentacion`, presentacion())).statusCode).toBe(200);
    const otraVez = await pedir(usuario, "POST", `${SGAS}/${primera.id}/presentacion`, presentacion({ version: 2 }));
    expect(otraVez.statusCode).toBe(409);
    expect(otraVez.json()).toMatchObject({ codigo: "version-ya-presentada" });

    const segunda = await registrarSgas(usuario, { vigenteDesde: "2027-02-01" });
    const sinPresentar = await registrarSgas(usuario, { vigenteDesde: "2027-02-05" });
    const reemplazada = await pedir(usuario, "POST", `${SGAS}/${segunda.id}/presentacion`, presentacion());
    expect(reemplazada.statusCode).toBe(409);
    expect(reemplazada.json()).toMatchObject({ codigo: "version-reemplazada" });
    expect(sinPresentar.presentacion).toBeNull();
    expect((await pedir(usuario, "GET", `${SGAS}/${primera.id}`)).json().presentacion).toMatchObject({
      referencia: "EX-2027-00012345-APN-CNRT",
    });
  });

  it("REQ-AMB-004: una presentación futura o sin constancia no se registra; otra empresa recibe 404", async () => {
    const usuario = concesionarioDe("faltas-sgas-sa");
    const version = await registrarSgas(usuario);
    const url = `${SGAS}/${version.id}/presentacion`;
    const futura = await pedir(usuario, "POST", url, presentacion({ presentadaEn: "2027-03-10T10:00:00-03:00" }));
    expect(futura.statusCode).toBe(422);
    const sinConstancia = await pedir(usuario, "POST", url, presentacion({ referencia: " " }));
    expect(sinConstancia.statusCode).toBe(422);
    expect((await pedir(USUARIOS.otraEmpresa, "POST", url, presentacion())).statusCode).toBe(404);
    expect((await pedir(USUARIOS.cnrt, "POST", url, presentacion())).statusCode).toBe(403);
    expect((await pedir(usuario, "GET", `${SGAS}/${version.id}`)).json()).toMatchObject({
      presentadaEn: null,
      presentacion: null,
      version: 1,
    });
  });
});

describe("contrato", () => {
  it("las rutas de la presentación entran al OpenAPI", () => {
    const openapi = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(openapi.paths[`${VERSIONES}/{id}/presentacion`] ?? {})).toEqual(["post"]);
    expect(Object.keys(openapi.paths[`${SGAS}/{id}/presentacion`] ?? {})).toEqual(["post"]);
  });
});
