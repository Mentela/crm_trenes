// De los eventos del módulo, a un sistema externo le llega solo el del envío registrado (T1-551; REQ-SUC-014; contrato
// 7.6.5.1). Por la API, atendida con `crm_app`, y despachado como `crm_worker` (ADR 0011 y 0018) a un receptor HTTP local.
// La cola es una lista: solo lleva el id de la entrega, y lo que sale se decide en la base. Con pg-boss lo prueba
// `externos.test.ts` de `@crm/eventos`.
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { crearDb, crearPool, enTransaccion, sql } from "@crm/db";
import { crearDespachador, crearSuscripcion, publicar } from "@crm/eventos";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/sucesos/envios-a-la-cnrt";
const EMITIDO = "sucesos.documento-para-la-cnrt-emitido";
const ENVIADO = "sucesos.documento-enviado-a-la-cnrt";

const concesionario: Usuario = {
  ...concesionarioDe("emp-externos"),
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};
const jefeUp: Usuario = { ...concesionario, id: "u-jefe-externos", cargos: [{ cargo: "jefe_up", linea: "belgrano" }] };

type Boss = Parameters<typeof crearDespachador>[0]["boss"];
type Recibido = { id: string; tipo: string; datos: Record<string, unknown> };

let entorno: Entorno;
let ahora = "2027-09-09T12:00:00-03:00";
const recibidos: Recibido[] = [];
const porEntregar: string[] = [];
let despachador: ReturnType<typeof crearDespachador>;

const receptor = createServer((pedido, respuesta) => {
  const partes: Buffer[] = [];
  pedido.on("data", (parte: Buffer) => partes.push(parte));
  pedido.on("end", () => {
    recibidos.push(JSON.parse(Buffer.concat(partes).toString("utf8")));
    respuesta.end("ok");
  });
});
let poolWorker: ReturnType<typeof crearPool>;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: { ahora: () => new Date(ahora) }, conAlmacen: true });
  entorno.dependencias.db = entorno.base.dbApp;
  receptor.listen(0, "127.0.0.1");
  await once(receptor, "listening");
  const url = `http://127.0.0.1:${(receptor.address() as AddressInfo).port}/avisos`;
  await crearSuscripcion(entorno.db, { nombre: "Externo", url, tipos: ["*"] }, { permitirHttp: true });
  poolWorker = crearPool({ url: entorno.base.urlWorker, max: 2 });
  const cola = {
    createQueue: async () => {},
    insert: async (_cola: string, trabajos: { data: { entregaId: string } }[]) => {
      porEntregar.push(...trabajos.map((t) => t.data.entregaId));
    },
  };
  despachador = crearDespachador({
    db: crearDb<TablasDeSucesos>(poolWorker),
    boss: cola as unknown as Boss,
    permitirHttp: true,
    permitirRedPrivada: true,
  });
});
afterAll(async () => {
  receptor.closeAllConnections();
  receptor.close();
  await poolWorker?.end();
  await entorno?.cerrar();
});
beforeEach(() => {
  recibidos.length = 0;
});

/** Lo que hace el worker: despacha todo lo pendiente y manda cada entrega. Devuelve lo que llegó en esta pasada. */
async function loQueLlega(): Promise<Recibido[]> {
  const antes = recibidos.length;
  while (await despachador.despacharOutbox());
  for (const id of porEntregar.splice(0)) await despachador.entregar(id);
  return recibidos.slice(antes);
}

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 201) {
  const r = await respuesta;
  expect(r.statusCode, r.body.slice(0, 500)).toBe(estado);
  return r.json();
}
const hacer = (url: string, cuerpo: unknown, usuario = concesionario) =>
  ok(entorno.pedir(usuario, "POST", url, cuerpo));
const PDF = { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nacuse").toString("base64") };

/** Los tipos publicados, sin repetir, con lo que quedó guardado de cada uno. */
const publicados = async () =>
  (
    await sql<{ tipo: string; externo: boolean }>`
      select distinct tipo, externo from eventos.outbox order by tipo`.execute(entorno.db)
  ).rows;

describe("una suscripción externa con *", () => {
  it("REQ-SUC-014: al emitir un documento no recibe nada; al registrar el envío, ese evento y ningún otro", async () => {
    const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows).toEqual([{ usuario: "crm_app" }]);

    // Un accidente con lo que se carga después: cada paso publica su evento.
    const { id } = await hacer("/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-09-08T10:00:00-03:00",
      horaConocimiento: "2027-09-08T10:10:00-03:00",
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: "falla_tecnica",
      gravedad: "accidente_leve",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 2 },
      conTerceros: true,
      interrumpe: true,
      afectaViaPrincipal: true,
      marcas: { incendio: false, derrame: true, danoAmbiental: false },
      danosViaM: 0.4,
    });
    await hacer(`/sucesos/${id}/personas`, { rol: "testigo", nombre: "Juana Pérez" });
    await hacer(`/sucesos/${id}/evidencias`, {
      archivo: PDF,
      capturadaEn: "2027-09-08T11:00:00-03:00",
      nombreDeArchivo: "acta.pdf",
    });
    await hacer(`/sucesos/${id}/medidas`, {
      origen: "cnrt",
      descripcion: "Reponer la señal",
      responsable: "Jefe de Vía y Obras",
      vence: "2027-09-30",
    });
    const documento = await hacer(DOCUMENTOS, {
      tipo: "parte_diario",
      linea: "belgrano",
      periodo: "2027-09-08",
      corte: "2027-09-09T11:00:00-03:00",
    });
    const hastaEmitir = await publicados();
    expect(hastaEmitir.map((e) => e.tipo)).toEqual(
      expect.arrayContaining([
        EMITIDO,
        "sucesos.evidencia-registrada",
        "sucesos.medida-registrada",
        "sucesos.persona-registrada",
        "sucesos.suceso-registrado",
      ]),
    );
    expect(hastaEmitir.filter((e) => e.externo)).toEqual([]);
    expect(await loQueLlega()).toEqual([]);

    // Se registra al día siguiente, vencido el parte, con una hora declarada en plazo: queda a validar.
    ahora = "2027-09-10T12:00:00-03:00";
    const envio = await hacer(`${DOCUMENTOS}/${documento.id}/envios`, {
      huella: documento.huella,
      enviadoEn: "2027-09-09T13:00:00-03:00",
      canal: "correo_electronico",
      destinatario: "Ana Gómez <partes@cnrt.example>",
      constancia: "Message-ID 1@concesionaria.example",
      archivo: PDF,
    });
    const [recibido, ...otros] = await loQueLlega();
    expect(otros).toEqual([]);
    expect(recibido?.tipo).toBe(ENVIADO);

    // Campo por campo, nada que la CNRT no lea en el sistema desde ese momento. Un campo nuevo hace fallar esto.
    const visto = await ok(entorno.pedir(CNRT, "GET", `${DOCUMENTOS}/${documento.id}`), 200);
    const [vistoElEnvio] = visto.envios;
    expect(recibido?.datos).toEqual({
      documentoId: visto.id,
      empresaId: visto.empresa,
      linea: visto.linea,
      documento: visto.tipo,
      periodo: visto.periodo,
      huella: visto.huella,
      remision: visto.remision,
      envioId: vistoElEnvio.id,
      canal: vistoElEnvio.canal,
      enviadoEn: vistoElEnvio.enviadoEn,
      registradoEn: vistoElEnvio.registradoEn,
    });
    expect(visto.remision.estado).toBe("a_validar");

    // Lo que pasa después con ese envío no sale: ni la decisión ni la anulación.
    const { validacion } = await hacer(
      `${ENVIOS}/${envio.id}/validacion`,
      { decision: "rechazada", fundamento: "El acuse no trae la hora del servidor de correo del destinatario." },
      jefeUp,
    );
    await hacer(`${ENVIOS}/${envio.id}/anulacion`, {
      causa: "rebotado",
      motivo: "El correo volvió con un error del destinatario",
      validacionId: validacion.id,
    });
    expect((await publicados()).map((e) => e.tipo)).toEqual(
      expect.arrayContaining(["sucesos.envio-a-la-cnrt-anulado", "sucesos.envio-a-la-cnrt-validado"]),
    );
    expect(await loQueLlega()).toEqual([]);
    expect((await publicados()).filter((e) => e.externo)).toEqual([{ tipo: ENVIADO, externo: true }]);
  });

  it("REQ-SUC-014: publicados todos los eventos del módulo, sale solo el del envío", async () => {
    const todos = Object.values(EVENTOS_DE_SUCESOS);
    await enTransaccion(entorno.dependencias.db, async (trx) => {
      for (const evento of todos) await publicar(trx, { ...evento, datos: {} });
    });
    expect((await loQueLlega()).map((e) => e.tipo)).toEqual([ENVIADO]);
    expect(new Set((await publicados()).map((e) => e.tipo))).toEqual(new Set(todos.map((e) => e.tipo)));
  });
});
