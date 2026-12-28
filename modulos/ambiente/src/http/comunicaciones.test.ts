// Envíos a la AC con hora y constancia (T1-79): la comunicación del pasivo preexistente no conocido (REQ-AMB-007) y la
// respuesta a un pedido de información (REQ-AMB-017), contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con
// `fastify.inject`. Cada escenario usa su propia empresa para no depender de los demás.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { calendarioAdministrativo } from "@crm/plazos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DependenciasDeLineaDeBase } from "../aplicacion/comun.ts";
import {
  comunicarPasivoALaAc,
  editarPasivoDetectado,
  leerPasivoDetectado,
  listarPasivosDetectados,
} from "../aplicacion/pasivosDetectados.ts";
import { editarPedido, leerPedido, listarPedidos, registrarPedido, responderPedido } from "../aplicacion/pedidos.ts";
import { compromisoDeHuellas } from "../dominio/compromisoDeHuellas.ts";
import { huellaDeComunicacion, huellaDeRespuesta } from "../dominio/comunicaciones.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: jueves 20 de mayo de 2027, después de la TdP (1/3/2027). */
const HOY = "2027-05-20T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const DETECTADOS = "/ambiente/pasivos-detectados";
const PEDIDOS = "/ambiente/pedidos-de-informacion";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const foto = () => {
  const bytes = jpegConExif({
    fechaHora: "2027:03:15 10:30:00",
    desfase: "-03:00",
    posicion: { lat: -26.75, lon: -65.2 },
    relleno: ++semilla,
  });
  return { bytes, cuerpo: { tipo: "image/jpeg", contenido: enBase64(bytes) } };
};

const pdf = () => {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% respuesta ${++semilla}\n%%EOF\n`);
  return { bytes, cuerpo: { tipo: "application/pdf", contenido: enBase64(bytes) } };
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

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

async function eventos(tipo: string, clave: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

/** Un pasivo detectado y clasificado como preexistente no conocido. */
async function preexistente(usuario: Usuario, detectadoEn: string) {
  const detectado = await crear(usuario, DETECTADOS, {
    linea: "belgrano",
    ramal: "c3",
    kmInicio: 2.1,
    kmFin: 2.3,
    tipo: "basural",
    descripcion: "Residuos enterrados junto a la vía",
    detectadoEn,
  });
  return crear(
    usuario,
    `${DETECTADOS}/${detectado.id}/clasificacion`,
    { clasificacion: "preexistente_no_conocido", fundamento: "No estaba en la línea de base", version: 1 },
    200,
  );
}

const TEXTO = "Se informa a la AC el pasivo preexistente no conocido detectado en el ramal C3, km 2,1 a 2,3.";

const comunicacion = (pasivo: { version: number }, cambios: Record<string, unknown> = {}) => ({
  texto: TEXTO,
  enviadaEn: "2027-05-10T10:00:00-03:00",
  medio: "expediente_electronico",
  referencia: "EX-2027-00045678-APN-CNRT",
  version: pasivo.version,
  ...cambios,
});

/** El id y el compromiso de la fila que guarda esas huellas exactas, calculado con su sal. */
async function compromisoDe(recurso: string, huellas: Record<string, string>) {
  const { rows } = await sql<{ id: string; sal: string; huellas: Record<string, string> }>`
    select id, sal, huellas from ambiente.huellas_de_la_auditoria where recurso = ${recurso}`.execute(entorno.dbDuena);
  expect(rows.map((r) => r.huellas)).toEqual([huellas]);
  return { id: rows[0]?.id, compromiso: compromisoDeHuellas({ sal: rows[0]?.sal ?? "", huellas }) };
}

const comunicar = (usuario: Usuario, pasivo: { id: string; version: number }, cambios = {}) =>
  pedir(usuario, "POST", `${DETECTADOS}/${pasivo.id}/comunicacion`, comunicacion(pasivo, cambios));

describe("comunicación a la AC del pasivo preexistente no conocido", () => {
  it("REQ-AMB-007: la comunicación sale con hora y constancia (huella del texto y de las fotos) y cumple el reloj de 20 DH", async () => {
    const usuario = concesionarioDe("comunica-sa");
    // Detectado el lunes 19/4/2027: vence al final del lunes 17/5.
    const pasivo = await preexistente(usuario, "2027-04-19T08:00:00-03:00");
    const [f1, f2] = [foto(), foto()];
    const respuesta = await comunicar(usuario, pasivo, {
      enviadaEn: "2027-05-17T18:00:00-03:00",
      fotos: [f1.cuerpo, f2.cuerpo],
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const comunicado = respuesta.json();
    const venceEn = new Date("2027-05-17T23:59:59.999-03:00").toISOString();
    const textoHuella = sha256(TEXTO);
    expect(comunicado).toMatchObject({
      reloj: { venceEn, estado: "cumplido" },
      eximicionEnRiesgo: false,
      comunicacion: {
        id: expect.stringMatching(/^cpa_/),
        texto: TEXTO,
        textoHuella,
        fotos: [
          { huella: sha256(f1.bytes), tipo: "image/jpeg", tamano: f1.bytes.length },
          { huella: sha256(f2.bytes), tipo: "image/jpeg", tamano: f2.bytes.length },
        ],
        huella: huellaDeComunicacion({
          pasivoDetectadoId: pasivo.id,
          textoHuella,
          fotos: [sha256(f1.bytes), sha256(f2.bytes)],
        }),
        enviadaEn: "2027-05-17T21:00:00.000Z",
        medio: "expediente_electronico",
        referencia: "EX-2027-00045678-APN-CNRT",
        avisoVenceEn: venceEn,
        cumplimiento: "cumplido",
        registradaPor: "usuario:u-comunica-sa",
      },
    });
    // Las fotos quedan en el almacén tal cual se enviaron.
    for (const [i, original] of [f1, f2].entries()) {
      const guardada = await entorno.dependencias.almacen.leer({
        clave: comunicado.comunicacion.fotos[i].clave,
        version: comunicado.comunicacion.fotos[i].version,
      });
      expect(sha256(guardada.contenido)).toBe(sha256(original.bytes));
    }
    expect((await pedir(usuario, "GET", `${DETECTADOS}/${pasivo.id}`)).json()).toEqual(comunicado);
    expect((await auditados(`ambiente.pasivo-detectado/${pasivo.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "clasificar",
      "comunicar-a-la-ac",
    ]);
    const [evento] = await eventos("ambiente.pasivo-preexistente-comunicado-a-la-ac", "pasivoDetectadoId", pasivo.id);
    expect(evento).toMatchObject({
      comunicacionId: comunicado.comunicacion.id,
      empresaId: "comunica-sa",
      huellasGuardadas: await compromisoDe(`ambiente.pasivo-detectado/${pasivo.id}`, {
        texto: textoHuella,
        conjunto: comunicado.comunicacion.huella,
      }),
      fotos: [sha256(f1.bytes), sha256(f2.bytes)],
      avisoVenceEn: venceEn,
      cumplimiento: "cumplido",
      eximicionEnRiesgo: false,
    });
    // Lo publicado no lleva el texto ni las huellas con las que se lo podría probar (Ley 25.326, T1-498).
    for (const campo of ["texto", "textoHuella", "huella"]) expect(evento).not.toHaveProperty(campo);
  });

  it("REQ-AMB-007: enviada después del vencimiento queda «cumplido tarde» y el pasivo, «eximición en riesgo»", async () => {
    const usuario = concesionarioDe("tarde-sa");
    // Detectado el lunes 15/3/2027: vence el jueves 15/4.
    const pasivo = await preexistente(usuario, "2027-03-15T10:00:00-03:00");
    const sinAviso = await preexistente(usuario, "2027-03-16T10:00:00-03:00");
    const aTiempo = await preexistente(usuario, "2027-05-18T10:00:00-03:00");
    // Vencido sin aviso, la eximición ya está en riesgo.
    expect(pasivo).toMatchObject({ reloj: { estado: "vencido" }, comunicacion: null, eximicionEnRiesgo: true });

    const respuesta = await comunicar(usuario, pasivo, { enviadaEn: "2027-04-16T09:00:00-03:00" });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      reloj: { estado: "cumplido_tarde" },
      comunicacion: { cumplimiento: "cumplido_tarde", fotos: [] },
      eximicionEnRiesgo: true,
    });
    const [evento] = await eventos("ambiente.pasivo-preexistente-comunicado-a-la-ac", "pasivoDetectadoId", pasivo.id);
    expect(evento).toMatchObject({ cumplimiento: "cumplido_tarde", eximicionEnRiesgo: true });

    const listado = (await pedir(usuario, "GET", `${DETECTADOS}?clasificacion=preexistente_no_conocido`)).json();
    const riesgo = Object.fromEntries(
      listado.pasivos.map((p: { id: string; eximicionEnRiesgo: boolean }) => [p.id, p.eximicionEnRiesgo]),
    );
    expect(riesgo).toEqual({ [pasivo.id]: true, [sinAviso.id]: true, [aTiempo.id]: false });
  });

  it("REQ-AMB-007: solo se comunica un preexistente no conocido, una vez, con hora válida y la versión vigente", async () => {
    const usuario = concesionarioDe("reglas-com-sa");
    const sinClasificar = await crear(usuario, DETECTADOS, {
      linea: "belgrano",
      ramal: "c3",
      kmInicio: 3,
      kmFin: 3.1,
      tipo: "derrame",
      descripcion: "Mancha de hidrocarburo",
      detectadoEn: "2027-05-03T10:00:00-03:00",
    });
    const noPreexistente = await comunicar(usuario, sinClasificar);
    expect(noPreexistente.statusCode).toBe(409);
    expect(noPreexistente.json().codigo).toBe("pasivo-no-preexistente");

    const pasivo = await preexistente(usuario, "2027-05-03T10:00:00-03:00");
    const invalido = await comunicar(usuario, pasivo, {
      texto: "   ",
      enviadaEn: "2027-05-02T10:00:00-03:00",
      referencia: " ",
    });
    expect(invalido.statusCode).toBe(422);
    expect(invalido.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "texto",
      "enviadaEn",
      "referencia",
    ]);
    const futuro = await comunicar(usuario, pasivo, { enviadaEn: "2027-05-21T10:00:00-03:00" });
    expect(futuro.statusCode).toBe(422);
    const pdfComoFoto = await comunicar(usuario, pasivo, { fotos: [pdf().cuerpo] });
    expect(pdfComoFoto.statusCode).toBe(400);
    const vieja = await comunicar(usuario, { id: pasivo.id, version: pasivo.version - 1 });
    expect(vieja.statusCode).toBe(409);
    expect(vieja.json().codigo).toBe("conflicto");

    expect((await comunicar(usuario, pasivo)).statusCode).toBe(200);
    const segunda = await comunicar(usuario, pasivo);
    expect(segunda.statusCode).toBe(409);
    expect(segunda.json().codigo).toBe("pasivo-ya-comunicado");
  });

  it("REQ-AMB-007: comunicado, el pasivo no cambia su detección ni su clasificación; el resto se corrige", async () => {
    const usuario = concesionarioDe("fijo-sa");
    const pasivo = await preexistente(usuario, "2027-05-03T10:00:00-03:00");
    expect((await comunicar(usuario, pasivo)).statusCode).toBe(200);
    const url = `${DETECTADOS}/${pasivo.id}`;
    const deteccion = await pedir(usuario, "PATCH", url, {
      version: pasivo.version,
      detectadoEn: "2027-05-04T10:00:00-03:00",
    });
    expect(deteccion.statusCode).toBe(409);
    expect(deteccion.json().codigo).toBe("pasivo-ya-comunicado");
    const reclasificado = await pedir(usuario, "POST", `${url}/clasificacion`, {
      version: pasivo.version,
      clasificacion: "generado_por_obras_o_servicios",
      fundamento: "Lo dejó la obra",
    });
    expect(reclasificado.statusCode).toBe(409);
    expect(reclasificado.json().codigo).toBe("pasivo-ya-comunicado");
    const descripcion = await pedir(usuario, "PATCH", url, { version: pasivo.version, descripcion: "Basural" });
    expect(descripcion.statusCode, descripcion.body).toBe(200);
    expect(descripcion.json()).toMatchObject({ descripcion: "Basural", reloj: { estado: "cumplido" } });
  });

  it("REQ-AMB-007: el pasivo de otra empresa no existe para quien comunica (404) y nada se sube", async () => {
    const pasivo = await preexistente(concesionarioDe("ajeno-com-sa"), "2027-05-03T10:00:00-03:00");
    const ajeno = await comunicar(USUARIOS.otraEmpresa, pasivo, { fotos: [foto().cuerpo] });
    expect(ajeno.statusCode).toBe(404);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from ambiente.comunicaciones_pasivo where pasivo_detectado_id = ${pasivo.id}`.execute(
      entorno.db,
    );
    expect(rows[0]?.n).toBe(0);
  });
});

const nuevoPedido = (cambios: Record<string, unknown> = {}) => ({
  recibidoEn: "2027-05-10T10:00:00-03:00",
  requirente: "Gerencia de Medio Ambiente de la AC",
  referencia: "NO-2027-555-APN",
  asunto: "Mapas de la traza y actas de reuniones del ramal C3",
  plazo: { cantidad: 10, unidad: "dias_habiles" },
  linea: "belgrano",
  ramal: "c3",
  ...cambios,
});

const respuestaAlPedido = (pedido: { version: number }, cambios: Record<string, unknown> = {}) => ({
  texto: "Se acompañan el plano de la traza y el acta de la reunión con vecinos.",
  enviadaEn: "2027-05-19T11:00:00-03:00",
  medio: "mesa_de_entradas",
  referencia: "Nota GA 123/2027",
  version: pedido.version,
  ...cambios,
});

async function pedidoConDocumentos(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const pedido = await crear(usuario, PEDIDOS, nuevoPedido(cambios));
  const [mapa, acta] = [pdf(), pdf()];
  await crear(usuario, `${PEDIDOS}/${pedido.id}/documentos`, {
    origen: "subido",
    clase: "mapa",
    descripcion: "Plano de la traza",
    documento: mapa.cuerpo,
  });
  const conDocumentos = await crear(usuario, `${PEDIDOS}/${pedido.id}/documentos`, {
    origen: "subido",
    clase: "acta",
    descripcion: "Acta de la reunión con vecinos",
    documento: acta.cuerpo,
  });
  return { pedido: conDocumentos, mapa, acta };
}

const responder = (usuario: Usuario, pedido: { id: string; version: number }, cambios = {}) =>
  pedir(usuario, "POST", `${PEDIDOS}/${pedido.id}/respuesta`, respuestaAlPedido(pedido, cambios));

describe("respuesta a un pedido de información de la AC", () => {
  it("REQ-AMB-017: la respuesta sale con hora y constancia: la huella del texto y la de cada documento vinculado", async () => {
    const usuario = concesionarioDe("responde-sa");
    const { pedido, mapa, acta } = await pedidoConDocumentos(usuario);
    expect(pedido.respuesta).toBeNull();
    const respuesta = await responder(usuario, pedido);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const respondido = respuesta.json();
    const textoHuella = sha256(respuestaAlPedido(pedido).texto);
    const documentos = [
      { documentoId: pedido.documentos[0].id, clase: "mapa", huella: sha256(mapa.bytes) },
      { documentoId: pedido.documentos[1].id, clase: "acta", huella: sha256(acta.bytes) },
    ];
    expect(respondido).toMatchObject({
      reloj: { venceEn: pedido.reloj.venceEn, estado: "cumplido" },
      respuesta: {
        id: expect.stringMatching(/^rpi_/),
        textoHuella,
        documentos,
        huella: huellaDeRespuesta({ pedidoId: pedido.id, textoHuella, documentos }),
        enviadaEn: "2027-05-19T14:00:00.000Z",
        medio: "mesa_de_entradas",
        referencia: "Nota GA 123/2027",
        venceEn: pedido.reloj.venceEn,
        cumplimiento: "cumplido",
        registradaPor: "usuario:u-responde-sa",
      },
    });
    expect((await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json()).toEqual(respondido);
    expect((await auditados(`ambiente.pedido-informacion/${pedido.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "agregar-documento",
      "agregar-documento",
      "responder",
    ]);
    const [evento] = await eventos("ambiente.respuesta-a-pedido-de-informacion-enviada", "pedidoId", pedido.id);
    expect(evento).toMatchObject({
      respuestaId: respondido.respuesta.id,
      empresaId: "responde-sa",
      huellasGuardadas: await compromisoDe(`ambiente.pedido-informacion/${pedido.id}`, {
        texto: textoHuella,
        conjunto: respondido.respuesta.huella,
      }),
      documentos: documentos.map(({ documentoId, huella }) => ({ documentoId, huella })),
      cumplimiento: "cumplido",
    });
    for (const campo of ["texto", "textoHuella", "huella"]) expect(evento).not.toHaveProperty(campo);
  });

  it("REQ-AMB-017: los documentos de la respuesta no se pueden reemplazar ni sumar después del envío", async () => {
    const usuario = concesionarioDe("cerrada-sa");
    const { pedido } = await pedidoConDocumentos(usuario);
    expect((await responder(usuario, pedido)).statusCode).toBe(200);
    const otro = await pedir(usuario, "POST", `${PEDIDOS}/${pedido.id}/documentos`, {
      origen: "subido",
      clase: "mapa",
      descripcion: "Plano corregido",
      documento: pdf().cuerpo,
    });
    expect(otro.statusCode).toBe(409);
    expect(otro.json().codigo).toBe("pedido-ya-respondido");
    // Ni por fuera del código: la base rechaza reemplazar el archivo vinculado o vincular otro.
    await expect(
      sql`update ambiente.documentos_pedido_informacion set documento_huella = ${"b".repeat(64)}
           where pedido_id = ${pedido.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
    const leido = (await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json();
    expect(leido.documentos.map((d: { id: string }) => d.id)).toEqual(
      pedido.documentos.map((d: { id: string }) => d.id),
    );
    expect(leido.respuesta.documentos.map((d: { huella: string }) => d.huella)).toEqual(
      pedido.documentos.map((d: { documento: { huella: string } }) => d.documento.huella),
    );

    // Respondido, no cambian la recepción ni el plazo; sí lo que no se juzgó con el reloj.
    const plazo = await pedir(usuario, "PATCH", `${PEDIDOS}/${pedido.id}`, {
      version: pedido.version,
      plazo: { cantidad: 30, unidad: "dias_habiles" },
    });
    expect(plazo.statusCode).toBe(409);
    expect(plazo.json().codigo).toBe("pedido-ya-respondido");
    const asunto = await pedir(usuario, "PATCH", `${PEDIDOS}/${pedido.id}`, {
      version: pedido.version,
      asunto: "Mapas y actas del ramal C3",
    });
    expect(asunto.statusCode, asunto.body).toBe(200);
    const segunda = await responder(usuario, asunto.json());
    expect(segunda.statusCode).toBe(409);
    expect(segunda.json().codigo).toBe("pedido-ya-respondido");
  });

  it("REQ-AMB-017: sin documentos no sale; con hora inválida o versión vieja tampoco", async () => {
    const usuario = concesionarioDe("sin-docs-sa");
    const vacio = await crear(usuario, PEDIDOS, nuevoPedido());
    const sinDocumentos = await responder(usuario, vacio);
    expect(sinDocumentos.statusCode).toBe(422);
    expect(sinDocumentos.json().codigo).toBe("respuesta-sin-documentos");

    const { pedido } = await pedidoConDocumentos(usuario);
    const antes = await responder(usuario, pedido, { enviadaEn: "2027-05-09T10:00:00-03:00", medio: "fax" });
    expect(antes.statusCode).toBe(400);
    const anterior = await responder(usuario, pedido, { enviadaEn: "2027-05-09T10:00:00-03:00" });
    expect(anterior.statusCode).toBe(422);
    expect(anterior.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["enviadaEn"]);
    const vieja = await responder(usuario, { id: pedido.id, version: pedido.version + 1 });
    expect(vieja.statusCode).toBe(409);
    expect(vieja.json().codigo).toBe("conflicto");
  });

  it("REQ-AMB-017: enviada después del plazo queda «cumplido tarde» y ya no figura como vencida", async () => {
    const usuario = concesionarioDe("resp-tarde-sa");
    const { pedido } = await pedidoConDocumentos(usuario, {
      recibidoEn: "2027-04-26T09:00:00-03:00",
      plazo: { cantidad: 5, unidad: "dias_corridos" },
    });
    const pendiente = await pedidoConDocumentos(usuario, {
      recibidoEn: "2027-04-26T09:00:00-03:00",
      plazo: { cantidad: 5, unidad: "dias_corridos" },
    });
    const respuesta = await responder(usuario, pedido);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({
      reloj: { estado: "cumplido_tarde" },
      respuesta: { cumplimiento: "cumplido_tarde" },
    });
    const ids = (url: string) =>
      pedir(usuario, "GET", url).then((r) => r.json().pedidos.map((p: { id: string }) => p.id));
    expect(await ids(`${PEDIDOS}?vencido=true`)).toEqual([pendiente.pedido.id]);
    expect(await ids(`${PEDIDOS}?vencido=false`)).toEqual([pedido.id]);
  });

  it("REQ-AMB-017: el pedido de otra empresa no existe para quien responde (404)", async () => {
    const { pedido } = await pedidoConDocumentos(concesionarioDe("ajeno-resp-sa"));
    const ajeno = await responder(USUARIOS.otraEmpresa, pedido);
    expect(ajeno.statusCode).toBe(404);
  });
});

describe("el reloj de un envío fuera de plazo, leído después", () => {
  it("REQ-AMB-007: el pasivo comunicado tarde sigue mostrando el reloj «cumplido tarde» al leerlo y en el listado", async () => {
    const usuario = concesionarioDe("lee-tarde-sa");
    // Detectado el lunes 15/3/2027: vence el jueves 15/4; se comunica el viernes 16/4.
    const pasivo = await preexistente(usuario, "2027-03-15T10:00:00-03:00");
    expect((await comunicar(usuario, pasivo, { enviadaEn: "2027-04-16T09:00:00-03:00" })).statusCode).toBe(200);
    const leido = (await pedir(usuario, "GET", `${DETECTADOS}/${pasivo.id}`)).json();
    expect(leido).toMatchObject({
      reloj: { estado: "cumplido_tarde" },
      comunicacion: { cumplimiento: "cumplido_tarde" },
    });
    const listado = (await pedir(usuario, "GET", DETECTADOS)).json();
    expect(listado.pasivos.find((p: { id: string }) => p.id === pasivo.id)).toMatchObject({
      reloj: { estado: "cumplido_tarde" },
    });
  });

  it("REQ-AMB-017: el pedido respondido tarde sigue mostrando el reloj «cumplido tarde» al leerlo y en el listado", async () => {
    const usuario = concesionarioDe("lee-resp-tarde-sa");
    const { pedido } = await pedidoConDocumentos(usuario, {
      recibidoEn: "2027-04-26T09:00:00-03:00",
      plazo: { cantidad: 5, unidad: "dias_corridos" },
    });
    expect((await responder(usuario, pedido)).statusCode).toBe(200);
    const leido = (await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json();
    expect(leido).toMatchObject({ reloj: { estado: "cumplido_tarde" }, respuesta: { cumplimiento: "cumplido_tarde" } });
    const listado = (await pedir(usuario, "GET", PEDIDOS)).json();
    expect(listado.pedidos.find((p: { id: string }) => p.id === pedido.id)).toMatchObject({
      reloj: { estado: "cumplido_tarde" },
    });
  });
});

describe("corrección después del envío con el calendario de hábiles inyectado", () => {
  /** Las dependencias del módulo con un asueto administrativo cargado después del envío. */
  const conAsueto = (fecha: string): DependenciasDeLineaDeBase => ({
    ...entorno.dependencias,
    calendarioAdministrativo: calendarioAdministrativo([
      { anio: 2027, inhabilesAdministrativos: [{ fecha, nombre: "Asueto administrativo" }] },
    ]),
  });

  const rechazo = async (accion: Promise<unknown>) => {
    try {
      await accion;
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      return { estado: (error as ErrorDeDominio).estado, codigo: (error as ErrorDeDominio).codigo };
    }
    return null;
  };

  it("REQ-AMB-017: si el vencimiento recalculado de un pedido respondido cambia, la edición responde 409 con motivo propio", async () => {
    const usuario = concesionarioDe("asueto-resp-sa");
    // Recibido el lunes 10/5/2027, 10 hábiles: vence el lunes 24/5; un asueto el 14/5 lo correría al 26/5.
    const { pedido } = await pedidoConDocumentos(usuario);
    const respondido = (await responder(usuario, pedido)).json();
    const cambio = { version: respondido.version, asunto: "Mapas y actas del ramal C3" };
    expect(await rechazo(editarPedido(conAsueto("2027-05-14"), usuario, pedido.id, cambio))).toEqual({
      estado: 409,
      codigo: "vencimiento-recalculado",
    });
    // Nada cambió, ni el vencimiento con el que se juzgó la respuesta.
    const leido = (await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json();
    expect(leido).toMatchObject({ asunto: pedido.asunto, version: respondido.version, reloj: respondido.reloj });
    // Un asueto fuera del plazo no cambia el vencimiento: la corrección sale.
    const editado = await editarPedido(conAsueto("2027-07-14"), usuario, pedido.id, cambio);
    expect(editado).toMatchObject({ asunto: cambio.asunto, reloj: { venceEn: respondido.reloj.venceEn } });
  });

  it("REQ-AMB-017: sin respuesta enviada, la edición recalcula el vencimiento con el calendario que recibe", async () => {
    const usuario = concesionarioDe("asueto-pend-sa");
    const { pedido } = await pedidoConDocumentos(usuario);
    const editado = await editarPedido(conAsueto("2027-05-14"), usuario, pedido.id, {
      version: pedido.version,
      asunto: "Mapas de la traza",
    });
    expect(editado.reloj.venceEn).toBe(new Date("2027-05-26T23:59:59.999-03:00").toISOString());
    expect(pedido.reloj.venceEn).toBe(new Date("2027-05-24T23:59:59.999-03:00").toISOString());
  });

  it("REQ-AMB-007: si el vencimiento recalculado de un pasivo comunicado cambia, la edición responde 409 con motivo propio", async () => {
    const usuario = concesionarioDe("asueto-com-sa");
    const pasivo = await preexistente(usuario, "2027-05-03T10:00:00-03:00");
    const comunicado = (await comunicar(usuario, pasivo)).json();
    const cambio = { version: comunicado.version, descripcion: "Basural" };
    expect(await rechazo(editarPasivoDetectado(conAsueto("2027-05-14"), usuario, pasivo.id, cambio))).toEqual({
      estado: 409,
      codigo: "vencimiento-recalculado",
    });
    const leido = (await pedir(usuario, "GET", `${DETECTADOS}/${pasivo.id}`)).json();
    expect(leido).toMatchObject({
      descripcion: comunicado.descripcion,
      version: comunicado.version,
      reloj: comunicado.reloj,
    });
    const editado = await editarPasivoDetectado(conAsueto("2027-07-14"), usuario, pasivo.id, cambio);
    expect(editado).toMatchObject({ descripcion: "Basural", reloj: { venceEn: comunicado.reloj.venceEn } });
  });
});

describe("estado, vencimiento y filtro de vencidos con el calendario de hábiles inyectado", () => {
  /** Las dependencias del módulo con asuetos administrativos de 2027 cargados después del alta. */
  const conAsuetos = (...fechas: string[]): DependenciasDeLineaDeBase => ({
    ...entorno.dependencias,
    calendarioAdministrativo: calendarioAdministrativo([
      { anio: 2027, inhabilesAdministrativos: fechas.map((fecha) => ({ fecha, nombre: "Asueto administrativo" })) },
    ]),
  });
  const sinAsuetos = (): DependenciasDeLineaDeBase => entorno.dependencias;
  const finDel = (dia: string) => new Date(`${dia}T23:59:59.999-03:00`).toISOString();
  const SIETE_HABILES = { cantidad: 7, unidad: "dias_habiles" } as const;

  /** El reloj del pedido leído y si figura en el listado con `vencido=true` y con `vencido=false`. */
  async function vistaDelPedido(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string) {
    const leido = await leerPedido(deps, usuario, id);
    const figura = async (vencido: boolean) => {
      const listado = await listarPedidos(deps, usuario, { vencido });
      const enListado = listado.pedidos.find((p) => p.id === id);
      // En el listado, el mismo reloj que al leerlo.
      if (enListado) expect(enListado.reloj).toEqual(leido.reloj);
      return enListado !== undefined;
    };
    return { reloj: leido.reloj, enVencidos: await figura(true), enNoVencidos: await figura(false) };
  }

  it("REQ-AMB-017: sin respuesta, el estado, venceEn y el filtro de vencidos usan el vencimiento recalculado con el calendario", async () => {
    const usuario = concesionarioDe("t134-pedido-sa");
    // Recibido el lunes 10/5/2027, 7 hábiles: vence al final del miércoles 19/5; hoy (jueves 20/5) está vencido.
    const pedido = await crear(usuario, PEDIDOS, nuevoPedido({ plazo: SIETE_HABILES }));
    expect(pedido.reloj).toEqual({ venceEn: finDel("2027-05-19"), estado: "vencido" });
    expect(await vistaDelPedido(sinAsuetos(), usuario, pedido.id)).toEqual({
      reloj: { venceEn: finDel("2027-05-19"), estado: "vencido" },
      enVencidos: true,
      enNoVencidos: false,
    });
    // Un asueto el viernes 14/5, cargado después del alta, corre el vencimiento al jueves 20/5: ya no está vencido.
    expect(await vistaDelPedido(conAsuetos("2027-05-14"), usuario, pedido.id)).toEqual({
      reloj: { venceEn: finDel("2027-05-20"), estado: "por_vencer" },
      enVencidos: false,
      enNoVencidos: true,
    });

    // Al revés: dado de alta con el asueto, si el calendario ya no lo tiene, el pedido figura vencido.
    const otro = await registrarPedido(conAsuetos("2027-05-14"), usuario, {
      ...nuevoPedido(),
      plazo: SIETE_HABILES,
    } as Parameters<typeof registrarPedido>[2]);
    expect(otro.reloj).toEqual({ venceEn: finDel("2027-05-20"), estado: "por_vencer" });
    expect(await vistaDelPedido(sinAsuetos(), usuario, otro.id)).toEqual({
      reloj: { venceEn: finDel("2027-05-19"), estado: "vencido" },
      enVencidos: true,
      enNoVencidos: false,
    });
  });

  it("REQ-AMB-017: respondido, el vencimiento es el de la hora del envío, aunque el calendario cambie después", async () => {
    const usuario = concesionarioDe("t134-respondido-sa");
    const { pedido } = await pedidoConDocumentos(usuario, { plazo: SIETE_HABILES });
    // Con el asueto del 14/5 vence el 20/5: la respuesta de hoy a la mañana sale a tiempo.
    const respondido = await responderPedido(
      conAsuetos("2027-05-14"),
      usuario,
      pedido.id,
      respuestaAlPedido(pedido, { enviadaEn: "2027-05-20T10:00:00-03:00" }) as Parameters<typeof responderPedido>[3],
    );
    expect(respondido.reloj).toEqual({ venceEn: finDel("2027-05-20"), estado: "cumplido" });
    expect(respondido.respuesta).toMatchObject({ venceEn: finDel("2027-05-20"), cumplimiento: "cumplido" });
    // El pedido guarda el vencimiento con el que se juzgó la respuesta, y la base lo congela.
    const { rows } = await sql<{ vence_en: Date }>`
      select vence_en from ambiente.pedidos_informacion where id = ${pedido.id}`.execute(entorno.db);
    expect(rows[0]?.vence_en.toISOString()).toBe(finDel("2027-05-20"));
    for (const deps of [sinAsuetos(), conAsuetos("2027-05-14"), conAsuetos("2027-05-13", "2027-05-14")]) {
      expect(await vistaDelPedido(deps, usuario, pedido.id)).toEqual({
        reloj: { venceEn: finDel("2027-05-20"), estado: "cumplido" },
        enVencidos: false,
        enNoVencidos: true,
      });
    }
  });

  it("REQ-AMB-017: el listado filtrado por vencimiento recalculado pagina sin saltear ni repetir pedidos", async () => {
    const usuario = concesionarioDe("t134-pagina-sa");
    const creados: string[] = [];
    for (let i = 0; i < 3; i++) creados.push((await crear(usuario, PEDIDOS, nuevoPedido({ plazo: SIETE_HABILES }))).id);
    const deps = conAsuetos("2027-05-14");
    const vistos: string[] = [];
    let despuesDe: string | null = null;
    do {
      const pagina: Awaited<ReturnType<typeof listarPedidos>> = await listarPedidos(deps, usuario, {
        vencido: false,
        limite: 1,
        ...(despuesDe ? { despuesDe } : {}),
      });
      vistos.push(...pagina.pedidos.map((p) => p.id));
      despuesDe = pagina.siguiente;
    } while (despuesDe);
    expect(vistos).toEqual([...creados].sort());
    expect((await listarPedidos(deps, usuario, { vencido: true })).pedidos).toEqual([]);
    expect((await listarPedidos(sinAsuetos(), usuario, { vencido: true })).pedidos.map((p) => p.id)).toEqual(
      [...creados].sort(),
    );
  });

  it("REQ-AMB-017: el filtro de vencidos se resuelve en la consulta con el calendario inyectado y pagina páginas llenas sin saltear ni repetir", async () => {
    const usuario = concesionarioDe("t163-vencidos-sa");
    // Dados de alta con un asueto el viernes 14/5: el `vence_en` guardado sale de ese calendario, no del que se lista.
    const alta = conAsuetos("2027-05-14");
    const registrar = async (recibidoEn: string, plazo: { cantidad: number; unidad: string }) =>
      (
        await registrarPedido(alta, usuario, { ...nuevoPedido({ recibidoEn, plazo }) } as Parameters<
          typeof registrarPedido
        >[2])
      ).id;
    const SIETE = { cantidad: 7, unidad: "dias_habiles" };
    const TRES = { cantidad: 3, unidad: "dias_habiles" };
    const CINCO_CORRIDOS = { cantidad: 5, unidad: "dias_corridos" };
    const DIEZ = { cantidad: 10, unidad: "dias_habiles" };
    const sinResponder = [
      // Hoy es el jueves 20/5 al mediodía. Cerca del borde: lo que cuenta es la fecha civil argentina de la recepción.
      await registrar("2027-05-09T22:00:00-03:00", SIETE),
      await registrar("2027-05-10T10:00:00-03:00", SIETE),
      await registrar("2027-05-10T23:59:59-03:00", SIETE),
      await registrar("2027-05-11T00:00:00-03:00", SIETE),
      await registrar("2027-05-11T09:00:00-03:00", SIETE),
      await registrar("2027-05-14T09:00:00-03:00", TRES),
      await registrar("2027-05-15T09:00:00-03:00", TRES),
      await registrar("2027-05-17T09:00:00-03:00", TRES),
      await registrar("2027-05-13T09:00:00-03:00", CINCO_CORRIDOS),
      await registrar("2027-05-14T09:00:00-03:00", CINCO_CORRIDOS),
      await registrar("2027-05-15T09:00:00-03:00", CINCO_CORRIDOS),
      await registrar("2027-05-05T09:00:00-03:00", DIEZ),
      await registrar("2027-05-06T09:00:00-03:00", DIEZ),
      await registrar("2027-05-07T09:00:00-03:00", DIEZ),
    ];
    // Respondidos, uno tarde y otro a tiempo: ninguno sale nunca como vencido.
    const respondidos: string[] = [];
    for (const [recibidoEn, enviadaEn] of [
      ["2027-05-03T10:00:00-03:00", "2027-05-19T11:00:00-03:00"],
      ["2027-05-18T10:00:00-03:00", "2027-05-19T11:00:00-03:00"],
    ] as const) {
      const { pedido } = await pedidoConDocumentos(usuario, { recibidoEn, plazo: SIETE });
      expect((await responder(usuario, pedido, { enviadaEn })).statusCode).toBe(200);
      respondidos.push(pedido.id);
    }
    const todos = [...sinResponder, ...respondidos].sort();

    /** Todas las páginas con `siguiente`: cada una llena salvo la última, sin repetidos, con el reloj de `leerPedido`. */
    async function recorrer(deps: DependenciasDeLineaDeBase, vencido: boolean) {
      const vistos: string[] = [];
      let despuesDe: string | null = null;
      for (;;) {
        const pagina: Awaited<ReturnType<typeof listarPedidos>> = await listarPedidos(deps, usuario, {
          vencido,
          limite: 3,
          ...(despuesDe ? { despuesDe } : {}),
        });
        vistos.push(...pagina.pedidos.map((p) => p.id));
        for (const p of pagina.pedidos) expect(p.reloj).toEqual((await leerPedido(deps, usuario, p.id)).reloj);
        if (!pagina.siguiente) break;
        expect(pagina.pedidos).toHaveLength(3);
        despuesDe = pagina.siguiente;
      }
      expect(new Set(vistos).size).toBe(vistos.length);
      return vistos;
    }

    const vencidosSegun = async (deps: DependenciasDeLineaDeBase) => {
      const vencidos: string[] = [];
      for (const id of todos) if ((await leerPedido(deps, usuario, id)).reloj.estado === "vencido") vencidos.push(id);
      return vencidos;
    };

    const calendarios = [sinAsuetos(), alta, conAsuetos("2027-05-13", "2027-05-14", "2027-05-17")];
    const resultados: string[][] = [];
    for (const deps of calendarios) {
      const esperados = await vencidosSegun(deps);
      expect(await recorrer(deps, true)).toEqual(esperados);
      expect(await recorrer(deps, false)).toEqual(todos.filter((id) => !esperados.includes(id)));
      for (const id of respondidos) expect(esperados).not.toContain(id);
      resultados.push(esperados);
    }
    // Los calendarios cambian el resultado respecto del `vence_en` guardado (el del alta): el filtro no lo usa.
    expect(resultados[0]).not.toEqual(resultados[1]);
    expect(resultados[2]).not.toEqual(resultados[1]);
    expect(resultados[0]?.length).toBeGreaterThan(3);
  });

  it("REQ-AMB-007: el aviso del pasivo usa el vencimiento recalculado hasta la comunicación y el guardado después", async () => {
    const usuario = concesionarioDe("t134-pasivo-sa");
    // Detectado el miércoles 21/4/2027, 20 hábiles: vence al final del miércoles 19/5; hoy está vencido.
    const pasivo = await preexistente(usuario, "2027-04-21T10:00:00-03:00");
    expect(pasivo.reloj).toEqual({ venceEn: finDel("2027-05-19"), estado: "vencido" });
    const vista = async (deps: DependenciasDeLineaDeBase) => {
      const leido = await leerPasivoDetectado(deps, usuario, pasivo.id);
      const listado = await listarPasivosDetectados(deps, usuario);
      expect(listado.pasivos.find((p) => p.id === pasivo.id)?.reloj).toEqual(leido.reloj);
      return { reloj: leido.reloj, eximicionEnRiesgo: leido.eximicionEnRiesgo };
    };
    // Con un asueto el 14/5, cargado después de la clasificación, vence el jueves 20/5.
    expect(await vista(conAsuetos("2027-05-14"))).toEqual({
      reloj: { venceEn: finDel("2027-05-20"), estado: "por_vencer" },
      eximicionEnRiesgo: false,
    });

    // Comunicado hoy con ese calendario, sale a tiempo y el vencimiento queda congelado.
    const comunicado = await comunicarPasivoALaAc(
      conAsuetos("2027-05-14"),
      usuario,
      pasivo.id,
      comunicacion(pasivo, { enviadaEn: "2027-05-20T10:00:00-03:00" }) as Parameters<typeof comunicarPasivoALaAc>[3],
    );
    expect(comunicado.reloj).toEqual({ venceEn: finDel("2027-05-20"), estado: "cumplido" });
    expect(comunicado.comunicacion).toMatchObject({ avisoVenceEn: finDel("2027-05-20"), cumplimiento: "cumplido" });
    const { rows } = await sql<{ aviso_vence_en: Date }>`
      select aviso_vence_en from ambiente.pasivos_detectados where id = ${pasivo.id}`.execute(entorno.db);
    expect(rows[0]?.aviso_vence_en.toISOString()).toBe(finDel("2027-05-20"));
    for (const deps of [sinAsuetos(), conAsuetos("2027-05-13", "2027-05-14")]) {
      expect(await vista(deps)).toEqual({
        reloj: { venceEn: finDel("2027-05-20"), estado: "cumplido" },
        eximicionEnRiesgo: false,
      });
    }
  });
});

describe("exportación de los envíos a la AC", () => {
  it("REQ-AMB-017: la comunicación y la respuesta salen en la exportación con la huella de cada foto y documento y sin la del texto ni la del conjunto, solo para quien ve su registro", async () => {
    const usuario = concesionarioDe("exporta-envios-sa");
    const pasivo = await preexistente(usuario, "2027-05-03T10:00:00-03:00");
    const comunicado = (await comunicar(usuario, pasivo, { fotos: [foto().cuerpo] })).json();
    const { pedido } = await pedidoConDocumentos(usuario);
    const respondido = (await responder(usuario, pedido)).json();

    const filas = async (quien: Usuario, tabla: string) => {
      const respuesta = await pedir(quien, "GET", "/ambiente/exportacion?formato=json");
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      const archivos: { archivo: string; contenido: string }[] = respuesta.json().archivos;
      const archivo = archivos.find((a) => a.archivo === `${tabla}.json`);
      return JSON.parse(archivo?.contenido ?? "null") as Record<string, unknown>[];
    };
    // Con la huella del texto, o con la del conjunto y lo demás a la vista, se podría probar qué decía (T1-498).
    for (const [tabla, envio, lista, enviados] of [
      ["comunicaciones_pasivo", comunicado.comunicacion, "fotos", comunicado.comunicacion.fotos],
      ["respuestas_pedido_informacion", respondido.respuesta, "documentos", respondido.respuesta.documentos],
    ] as const) {
      const salieron = await filas(usuario, tabla);
      expect(salieron).toEqual([expect.objectContaining({ id: envio.id, referencia: envio.referencia })]);
      const [fila] = salieron;
      const huellas = (de: { huella: string }[]) => de.map((d) => d.huella);
      expect(huellas(JSON.parse(String(fila?.[lista])))).toEqual(huellas(enviados));
      for (const columna of ["texto", "texto_huella", "huella"]) expect(fila).not.toHaveProperty(columna);
    }
    const ajenas = await filas(USUARIOS.otraEmpresa, "comunicaciones_pasivo");
    expect(ajenas.some((f) => f.id === comunicado.comunicacion.id)).toBe(false);
  });
});
