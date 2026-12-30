import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { enTransaccion, sql } from "@crm/db";
import { NOMBRE_DE_SUSCRIPTOR, suscriptorInvalido } from "@crm/eventos";
import { aProblema, ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eventoExterno } from "./definicion.ts";
import {
  COLA_INTERNA,
  COLA_WEBHOOKS,
  crearDespachador,
  type Despachador,
  type Suscriptor,
  type TrabajoInterno,
} from "./despachador.ts";
import { verificarFirma } from "./firma.ts";
import { crearReceptor, desarrollo, type Entorno, prepararEntorno } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { cambiarActividad, crearSuscripcion } from "./suscripciones.ts";
import type { Evento, NuevoEvento } from "./tipos.ts";

// Los eventos de estos tests salen por webhook: se declaran externos, como en el contrato de un módulo (T1-550).
for (const tipo of [
  "sucesos.suceso-registrado",
  "sucesos.victima-registrada",
  "trafico.tren-circulado",
  "obras.obra-iniciada",
]) {
  eventoExterno({ tipo, version: 1, motivo: "Evento de prueba que sale por webhook" });
}

let entorno: Entorno;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;

beforeAll(async () => {
  entorno = await prepararEntorno();
  receptor = await crearReceptor();
  await entorno.boss.createQueue(COLA_INTERNA);
  await entorno.boss.createQueue(COLA_WEBHOOKS);
});

afterAll(async () => {
  await receptor?.cerrar();
  await entorno?.cerrar();
});

beforeEach(async () => {
  // Cada test arranca sin eventos pendientes, trabajos ni suscripciones de los anteriores.
  await entorno.db
    .updateTable("eventos.outbox")
    .set({ despachado_en: sql<Date>`now()` })
    .where("despachado_en", "is", null)
    .execute();
  await vaciar(COLA_INTERNA);
  await vaciar(COLA_WEBHOOKS);
  await entorno.db.updateTable("eventos.suscripciones").set({ activa: false }).execute();
  receptor.recibidos.length = 0;
});

const publicarEvento = (evento: NuevoEvento) => enTransaccion(entorno.db, (trx) => publicar(trx, evento));

/** Saca todos los trabajos disponibles de una cola (como haría un worker). */
async function vaciar<T>(cola: string): Promise<T[]> {
  const trabajos: T[] = [];
  for (;;) {
    const lote = await entorno.boss.fetch<T>(cola, { batchSize: 50 });
    if (!lote.length) return trabajos;
    await entorno.boss.complete(
      cola,
      lote.map((t) => t.id),
    );
    trabajos.push(...lote.map((t) => t.data));
  }
}

function contador(nombre: string, tipos: string[], recibidos: Evento[]): Suscriptor {
  return {
    nombre,
    tipos,
    async manejar(evento, trx) {
      recibidos.push(evento);
      await sql`insert into prueba.efectos (suscriptor, evento_id) values (${nombre}, ${evento.id})`.execute(trx);
    },
  };
}

const efectos = async (eventoId: string) =>
  (
    await entorno.db
      .selectFrom("prueba.efectos")
      .select("suscriptor")
      .where("evento_id", "=", eventoId)
      .orderBy("suscriptor")
      .execute()
  ).map((e) => e.suscriptor);

describe("suscriptores internos", () => {
  it("REQ-PLA-004: un handler interno recibe cada evento una sola vez aunque el despacho se repita", async () => {
    const recibidos: Evento[] = [];
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      suscriptores: [contador("regulatorio.hechos", ["sucesos.*"], recibidos)],
    });
    const evento = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "s1" } });

    expect(await despachador.despacharOutbox()).toBe(1);
    // El despacho se repite: el evento vuelve a quedar pendiente y se encola otra vez.
    await entorno.db.updateTable("eventos.outbox").set({ despachado_en: null }).where("id", "=", evento.id).execute();
    expect(await despachador.despacharOutbox()).toBe(1);

    const trabajos = (await vaciar<TrabajoInterno>(COLA_INTERNA)).filter((t) => t.eventoId === evento.id);
    expect(trabajos).toEqual([
      { suscriptor: "regulatorio.hechos", eventoId: evento.id },
      { suscriptor: "regulatorio.hechos", eventoId: evento.id },
    ]);
    const procesados = [];
    for (const trabajo of trabajos) procesados.push(await despachador.procesarInterno(trabajo));

    expect(procesados).toEqual([true, false]);
    expect(recibidos.map((e) => e.id)).toEqual([evento.id]);
    expect(recibidos[0]).toEqual(evento);
    expect(await efectos(evento.id)).toEqual(["regulatorio.hechos"]);
  });

  it("REQ-PLA-004: dos procesos del mismo trabajo a la vez corren el handler una sola vez", async () => {
    const recibidos: Evento[] = [];
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      suscriptores: [contador("peaje.circulaciones", ["trafico.*"], recibidos)],
    });
    const evento = await publicarEvento({ tipo: "trafico.tren-circulado", version: 1, datos: {} });
    const trabajo = { suscriptor: "peaje.circulaciones", eventoId: evento.id };

    const resultados = await Promise.all([despachador.procesarInterno(trabajo), despachador.procesarInterno(trabajo)]);

    expect(resultados.sort()).toEqual([false, true]);
    expect(await efectos(evento.id)).toEqual(["peaje.circulaciones"]);
  });

  it("REQ-PLA-004: si el handler falla no queda marcado y el reintento lo procesa una vez", async () => {
    let fallar = true;
    const recibidos: Evento[] = [];
    const base = contador("regulatorio.reintentos", ["sucesos.*"], recibidos);
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      suscriptores: [
        {
          ...base,
          async manejar(evento, trx) {
            await base.manejar(evento, trx);
            if (fallar) throw new Error("el handler falla");
          },
        },
      ],
    });
    const evento = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: {} });
    const trabajo = { suscriptor: "regulatorio.reintentos", eventoId: evento.id };

    await expect(despachador.procesarInterno(trabajo)).rejects.toThrow("el handler falla");
    expect(await efectos(evento.id)).toEqual([]);

    fallar = false;
    expect(await despachador.procesarInterno(trabajo)).toBe(true);
    expect(await despachador.procesarInterno(trabajo)).toBe(false);
    expect(await efectos(evento.id)).toEqual(["regulatorio.reintentos"]);
  });

  it("encola solo para los suscriptores cuyo filtro coincide con el tipo", async () => {
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      suscriptores: [
        contador("a.todo", ["*"], []),
        contador("b.exacto", ["sucesos.suceso-registrado"], []),
        contador("c.prefijo", ["sucesos.*"], []),
        contador("d.otro", ["trafico.*", "obras.obra-iniciada"], []),
      ],
    });
    const evento = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: {} });
    await despachador.despacharOutbox();

    const trabajos = (await vaciar<TrabajoInterno>(COLA_INTERNA)).filter((t) => t.eventoId === evento.id);
    expect(trabajos.map((t) => t.suscriptor).sort()).toEqual(["a.todo", "b.exacto", "c.prefijo"]);
  });

  it("dos despachos a la vez no toman el mismo evento", async () => {
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      suscriptores: [contador("a.todo", ["*"], [])],
    });
    await despachador.despacharOutbox();
    await vaciar(COLA_INTERNA);
    const eventos = [];
    for (let i = 0; i < 6; i++) eventos.push(await publicarEvento({ tipo: "obras.avance", version: 1, datos: { i } }));

    const [uno, otro] = await Promise.all([despachador.despacharOutbox(), despachador.despacharOutbox()]);

    expect(uno + otro).toBe(6);
    const trabajos = await vaciar<TrabajoInterno>(COLA_INTERNA);
    expect(trabajos.map((t) => t.eventoId).sort()).toEqual(eventos.map((e) => e.id).sort());
    expect(await despachador.despacharOutbox()).toBe(0);
  });

  it("rechaza suscriptores con nombre repetido o filtros inválidos, y trabajos de un suscriptor desconocido", async () => {
    const crear = (suscriptores: Suscriptor[]) => () =>
      crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, suscriptores });
    expect(crear([contador("a.uno", ["*"], []), contador("a.uno", ["*"], [])])).toThrow(/repetido/);
    expect(crear([contador("a.uno", [], [])])).toThrow(/filtro/);
    expect(crear([contador("a.uno", ["Sucesos.*"], [])])).toThrow(/filtro/);
    expect(crear([contador("", ["*"], [])])).toThrow(/nombre/);

    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, suscriptores: [] });
    await expect(despachador.procesarInterno({ suscriptor: "nadie", eventoId: "evt_x" })).rejects.toThrow(
      /no está registrado/,
    );
  });
});

describe("suscriptorInvalido", () => {
  it.each([
    ["ninguna falla", "a.uno", ["*", "a.*", "a.uno"], undefined],
    ["un nombre sin propósito", "uno", ["*"], 'Suscriptor con nombre inválido "uno": usá <modulo>.<proposito>'],
    ["ningún filtro", "a.uno", [], "El suscriptor a.uno tiene un filtro inválido: usá *, modulo.* o un tipo exacto"],
    [
      "un filtro mal",
      "a.uno",
      ["A.*"],
      "El suscriptor a.uno tiene un filtro inválido: usá *, modulo.* o un tipo exacto",
    ],
  ])("REQ-PLA-004: con %s dice qué está mal, sin lanzar", (_caso, nombre, tipos, esperado) => {
    expect(suscriptorInvalido({ nombre, tipos })).toBe(esperado);
    expect(NOMBRE_DE_SUSCRIPTOR.test(nombre)).toBe(nombre === "a.uno");
  });
});

describe("suscripciones externas", () => {
  const reloj = relojFijo("2027-03-01T12:00:00.000Z");

  async function entregasDe(eventoId: string) {
    return entorno.db
      .selectFrom("eventos.entregas")
      .selectAll()
      .where("evento_id", "=", eventoId)
      .orderBy("suscripcion_id")
      .execute();
  }

  it("REQ-PLA-004: la entrega externa lleva firma HMAC verificable con el secreto de la suscripción", async () => {
    const suscripcion = await crearSuscripcion(
      entorno.db,
      {
        nombre: "ERP contable",
        url: receptor.url,
        tipos: ["sucesos.*"],
      },
      { permitirHttp: true },
    );
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj });
    const evento = await publicarEvento({
      tipo: "sucesos.suceso-registrado",
      version: 1,
      ocurrido: new Date("2027-03-01T11:59:00.000Z"),
      datos: { sucesoId: "s9", km: 120.5 },
    });
    await despachador.despacharOutbox();
    const [entrega] = await entregasDe(evento.id);
    if (!entrega) throw new Error("no se creó la entrega");
    expect(await vaciar(COLA_WEBHOOKS)).toEqual([{ entregaId: entrega.id }]);

    const resultado = await despachador.entregar(entrega.id);

    expect(resultado).toEqual({ estado: "entregada", intentos: 1, codigo: 200, reintentar: false });
    expect(receptor.recibidos).toHaveLength(1);
    const [recibido] = receptor.recibidos;
    if (!recibido) throw new Error("el receptor no recibió nada");
    expect(recibido.metodo).toBe("POST");
    expect(recibido.headers).toMatchObject({
      "content-type": "application/json",
      "x-crm-evento": "sucesos.suceso-registrado",
      "x-crm-evento-id": evento.id,
      "x-crm-entrega": entrega.id,
      "x-crm-suscripcion": suscripcion.id,
      "x-crm-timestamp": String(Math.floor(reloj.ahora().getTime() / 1000)),
    });
    expect(
      verificarFirma({
        secreto: suscripcion.secreto,
        timestamp: String(recibido.headers["x-crm-timestamp"]),
        cuerpo: recibido.cuerpo,
        firma: String(recibido.headers["x-crm-firma"]),
        ahora: reloj.ahora(),
      }),
    ).toBe(true);
    expect(
      verificarFirma({
        secreto: "whsec_otro",
        timestamp: String(recibido.headers["x-crm-timestamp"]),
        cuerpo: recibido.cuerpo,
        firma: String(recibido.headers["x-crm-firma"]),
        ahora: reloj.ahora(),
      }),
    ).toBe(false);
    expect(JSON.parse(recibido.cuerpo)).toEqual({
      id: evento.id,
      tipo: "sucesos.suceso-registrado",
      version: 1,
      ocurrido: "2027-03-01T11:59:00.000Z",
      datos: { sucesoId: "s9", km: 120.5 },
    });

    // Repetir la entrega ya hecha no vuelve a enviar.
    expect(await despachador.entregar(entrega.id)).toEqual({
      estado: "entregada",
      intentos: 1,
      codigo: 200,
      reintentar: false,
    });
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("REQ-PLA-004: la entrega se reintenta ante 5xx y queda entregada cuando el receptor responde 2xx", async () => {
    await crearSuscripcion(entorno.db, { nombre: "Operador", url: receptor.url, tipos: ["*"] }, { permitirHttp: true });
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj });
    const evento = await publicarEvento({ tipo: "trafico.tren-circulado", version: 1, datos: { tren: "T1" } });
    await despachador.despacharOutbox();
    const [entrega] = await entregasDe(evento.id);
    if (!entrega) throw new Error("no se creó la entrega");
    receptor.responder(503, 502);

    expect(await despachador.entregar(entrega.id)).toEqual({
      estado: "pendiente",
      intentos: 1,
      codigo: 503,
      reintentar: true,
    });
    expect(await despachador.entregar(entrega.id)).toMatchObject({ estado: "pendiente", intentos: 2, codigo: 502 });
    expect(await despachador.entregar(entrega.id)).toEqual({
      estado: "entregada",
      intentos: 3,
      codigo: 200,
      reintentar: false,
    });

    expect(receptor.recibidos).toHaveLength(3);
    // Los reintentos mandan el mismo evento y la misma entrega: el receptor puede descartar duplicados.
    expect(new Set(receptor.recibidos.map((r) => r.headers["x-crm-entrega"]))).toEqual(new Set([entrega.id]));
    expect(new Set(receptor.recibidos.map((r) => r.cuerpo)).size).toBe(1);
    expect(await entregasDe(evento.id)).toMatchObject([{ estado: "entregada", intentos: 3, ultimo_codigo: 200 }]);
  });

  it("un 4xx que no es transitorio marca la entrega como fallida sin reintentar", async () => {
    await crearSuscripcion(entorno.db, { nombre: "Rechaza", url: receptor.url, tipos: ["*"] }, { permitirHttp: true });
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj });
    const evento = await publicarEvento({ tipo: "obras.obra-iniciada", version: 1, datos: {} });
    await despachador.despacharOutbox();
    const [entrega] = await entregasDe(evento.id);
    if (!entrega) throw new Error("no se creó la entrega");
    receptor.responder(400);

    expect(await despachador.entregar(entrega.id)).toEqual({
      estado: "fallida",
      intentos: 1,
      codigo: 400,
      reintentar: false,
    });
    expect(await despachador.entregar(entrega.id)).toMatchObject({ estado: "fallida", intentos: 1 });
    expect(receptor.recibidos).toHaveLength(1);
  });

  it("un 429 se reintenta y al agotar los intentos la entrega queda fallida", async () => {
    await crearSuscripcion(entorno.db, { nombre: "Limitado", url: receptor.url, tipos: ["*"] }, { permitirHttp: true });
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj, maxIntentos: 2 });
    const evento = await publicarEvento({ tipo: "obras.obra-iniciada", version: 1, datos: {} });
    await despachador.despacharOutbox();
    const [entrega] = await entregasDe(evento.id);
    if (!entrega) throw new Error("no se creó la entrega");
    receptor.responder(429, 500);

    expect(await despachador.entregar(entrega.id)).toMatchObject({ estado: "pendiente", reintentar: true });
    expect(await despachador.entregar(entrega.id)).toEqual({
      estado: "fallida",
      intentos: 2,
      codigo: 500,
      reintentar: false,
    });
  });

  it("un receptor caído cuenta como error transitorio y queda registrado", async () => {
    await crearSuscripcion(
      entorno.db,
      { nombre: "Caído", url: "http://127.0.0.1:9/no-hay-nadie", tipos: ["*"] },
      { permitirHttp: true },
    );
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      reloj,
      tiempoLimiteMs: 2000,
    });
    const evento = await publicarEvento({ tipo: "obras.obra-iniciada", version: 1, datos: {} });
    await despachador.despacharOutbox();
    const [entrega] = await entregasDe(evento.id);
    if (!entrega) throw new Error("no se creó la entrega");

    expect(await despachador.entregar(entrega.id)).toEqual({
      estado: "pendiente",
      intentos: 1,
      codigo: null,
      reintentar: true,
    });
    const [fila] = await entregasDe(evento.id);
    expect(fila?.ultimo_error).toEqual(expect.any(String));
    expect(fila?.ultimo_codigo).toBeNull();
  });

  it("REQ-PLA-004: los datos marcados como reservados nunca salen en una entrega externa", async () => {
    const suscripcion = await crearSuscripcion(
      entorno.db,
      { nombre: "CNRT", url: receptor.url, tipos: ["sucesos.*"] },
      { permitirHttp: true },
    );
    const recibidos: Evento[] = [];
    const despachador = crearDespachador({
      ...desarrollo,
      db: entorno.db,
      boss: entorno.boss,
      reloj,
      suscriptores: [contador("seguridad.legajos", ["sucesos.*"], recibidos)],
    });
    const datos = {
      sucesoId: "s7",
      victima: { nombre: "Juan Pérez", dni: "20111222" },
      testigos: [{ nombre: "Ana Gómez", telefono: "1155556666" }],
    };
    const evento = await publicarEvento({
      tipo: "sucesos.victima-registrada",
      version: 1,
      datos,
      reservados: ["victima.dni", "testigos"],
    });
    await despachador.despacharOutbox();
    const [entrega] = await entregasDe(evento.id);
    if (!entrega) throw new Error("no se creó la entrega");

    await despachador.entregar(entrega.id);
    for (const trabajo of await vaciar<TrabajoInterno>(COLA_INTERNA)) await despachador.procesarInterno(trabajo);

    const [recibido] = receptor.recibidos;
    if (!recibido) throw new Error("el receptor no recibió nada");
    expect(recibido.headers["x-crm-suscripcion"]).toBe(suscripcion.id);
    expect(JSON.parse(recibido.cuerpo).datos).toEqual({ sucesoId: "s7", victima: { nombre: "Juan Pérez" } });
    for (const dato of ["20111222", "Ana Gómez", "1155556666", "testigos", "dni", "reservados"]) {
      expect(recibido.cuerpo).not.toContain(dato);
    }
    // Adentro del sistema el handler sí recibe los datos completos.
    expect(recibidos.find((e) => e.id === evento.id)?.datos).toEqual(datos);
  });

  it("una suscripción pausada o con otro filtro no recibe entregas; al reactivarla vuelve a recibir", async () => {
    const pausada = await crearSuscripcion(
      entorno.db,
      { nombre: "Pausada", url: receptor.url, tipos: ["*"] },
      { permitirHttp: true },
    );
    await crearSuscripcion(
      entorno.db,
      { nombre: "Otra", url: receptor.url, tipos: ["peaje.*"] },
      { permitirHttp: true },
    );
    await cambiarActividad(entorno.db, pausada.id, false);
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj });

    const primero = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: {} });
    await despachador.despacharOutbox();
    expect(await entregasDe(primero.id)).toEqual([]);

    expect(await cambiarActividad(entorno.db, pausada.id, true)).toMatchObject({ id: pausada.id, activa: true });
    const segundo = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: {} });
    await despachador.despacharOutbox();
    expect((await entregasDe(segundo.id)).map((e) => e.suscripcion_id)).toEqual([pausada.id]);
  });

  it("crear una suscripción valida nombre, URL y filtros, y devuelve el secreto una sola vez", async () => {
    const creada = await crearSuscripcion(
      entorno.db,
      {
        nombre: "  Sistema externo  ",
        url: receptor.url,
        tipos: ["sucesos.*", "peaje.cobro-emitido"],
      },
      { permitirHttp: true },
    );
    expect(creada).toEqual({
      id: expect.stringMatching(/^sus_/),
      nombre: "Sistema externo",
      url: receptor.url,
      tipos: ["sucesos.*", "peaje.cobro-emitido"],
      activa: true,
      secreto: expect.stringMatching(/^whsec_[A-Za-z0-9_-]{43}$/),
    });

    const campoDelError = async (entrada: Parameters<typeof crearSuscripcion>[1]) => {
      const error = await crearSuscripcion(entorno.db, entrada, { permitirHttp: true }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ codigo: "suscripcion-invalida", estado: 400 });
      return (error as ErrorDeDominio).errores?.map((e) => e.campo);
    };
    expect(await campoDelError({ nombre: " ", url: receptor.url, tipos: ["*"] })).toEqual(["nombre"]);
    expect(await campoDelError({ nombre: "X", url: "ftp://servidor/archivo", tipos: ["*"] })).toEqual(["url"]);
    expect(await campoDelError({ nombre: "X", url: "no es una url", tipos: ["*"] })).toEqual(["url"]);
    expect(await campoDelError({ nombre: "X", url: receptor.url, tipos: [] })).toEqual(["tipos"]);
    expect(await campoDelError({ nombre: "X", url: receptor.url, tipos: ["Sucesos"] })).toEqual(["tipos"]);
  });

  it("cambiar la actividad de una suscripción que no existe responde no encontrado", async () => {
    await expect(cambiarActividad(entorno.db, "sus_inexistente", false)).rejects.toMatchObject({
      codigo: "no-encontrado",
      estado: 404,
    });
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss });
    await expect(despachador.entregar("ent_inexistente")).rejects.toMatchObject({ codigo: "no-encontrado" });
  });
});

describe("seguridad de las entregas externas", () => {
  const reloj = relojFijo("2027-03-01T12:00:00.000Z");
  const puerto = () => new URL(receptor.url).port;
  let destinos = 0;

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** Da de alta una suscripción a `url`, publica un evento y devuelve el id de la entrega creada. */
  async function entregaHacia(url: string, despachador: Despachador) {
    // Un tipo por destino, para que los otros tests no le creen entregas. No se pausa: no saldría (T1-437).
    const tipo = `seguridad.prueba-${++destinos}`;
    eventoExterno({ tipo, version: 1, motivo: "Evento de prueba que sale por webhook" });
    const suscripcion = await crearSuscripcion(
      entorno.db,
      { nombre: "Destino", url, tipos: [tipo] },
      { permitirHttp: true },
    );
    const evento = await publicarEvento({ tipo, version: 1, datos: {} });
    await despachador.despacharOutbox();
    const { id } = await entorno.db
      .selectFrom("eventos.entregas")
      .select("id")
      .where("evento_id", "=", evento.id)
      .where("suscripcion_id", "=", suscripcion.id)
      .executeTakeFirstOrThrow();
    return id;
  }

  const filaDe = (id: string) =>
    entorno.db.selectFrom("eventos.entregas").selectAll().where("id", "=", id).executeTakeFirstOrThrow();

  it("REQ-PLA-004: el alta rechaza una URL http:// salvo con la opción de desarrollo permitirHttp", async () => {
    const error = await crearSuscripcion(entorno.db, { nombre: "X", url: receptor.url, tipos: ["*"] }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ErrorDeDominio);
    expect(error).toMatchObject({ codigo: "suscripcion-invalida", estado: 400 });
    expect((error as ErrorDeDominio).errores).toEqual([{ campo: "url", mensaje: "La URL del webhook es https" }]);

    await expect(
      crearSuscripcion(entorno.db, { nombre: "Segura", url: "https://erp.ejemplo.com.ar/webhooks", tipos: ["*"] }),
    ).resolves.toMatchObject({ url: "https://erp.ejemplo.com.ar/webhooks", activa: true });
    await expect(
      crearSuscripcion(entorno.db, { nombre: "Local", url: receptor.url, tipos: ["*"] }, { permitirHttp: true }),
    ).resolves.toMatchObject({ url: receptor.url });
  });

  // Ley 25.326, art. 9: una clave no se guarda en claro. El aviso ya va firmado (ADR 0003).
  const SIN_CREDENCIALES = {
    campo: "url",
    mensaje: "Sacá de la URL el usuario y la clave (lo que está antes de la @): el aviso ya va firmado",
  };
  const NO_ES_HTTPS = { campo: "url", mensaje: "La URL del webhook es https" };

  it.each([
    ["usuario y clave", "https://fulano:s3creta@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["usuario sin clave", "https://fulano@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["usuario y dos puntos, sin clave", "https://fulano:@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["clave sin usuario", "https://:s3creta@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["una arroba codificada en el usuario", "https://fulano%40correo:s3creta@erp.ejemplo/", [SIN_CREDENCIALES]],
    ["una arroba suelta en la clave", "https://fulano:s3cr@eta@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["barras invertidas", "https:\\\\fulano:s3creta@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["ninguna barra", "https:fulano:s3creta@erp.ejemplo/avisos", [SIN_CREDENCIALES]],
    ["espacios alrededor y un salto de línea", " https://fulano:s3\ncreta@erp.ejemplo/avisos ", [SIN_CREDENCIALES]],
    ["http y sin permitirHttp", "http://fulano:s3creta@erp.ejemplo/avisos", [NO_ES_HTTPS, SIN_CREDENCIALES]],
    // Con estas falla `new URL`, y su error repite la dirección entera en `input`.
    ["la arroba del servidor codificada", "https://fulano:s3creta%40erp.ejemplo/avisos", [NO_ES_HTTPS]],
    ["un servidor que no se puede leer", "https://fulano:s3creta@[mal/avisos", [NO_ES_HTTPS]],
  ])(
    "REQ-PLA-004: el alta rechaza una dirección con credenciales, no la repite ni guarda nada: %s",
    async (_caso, url, errores) => {
      const filas = () => entorno.db.selectFrom("eventos.suscripciones").selectAll().orderBy("id").execute();
      const antes = await filas();
      const salidas = [
        ...(["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m)),
        vi.spyOn(process.stdout, "write"),
        vi.spyOn(process.stderr, "write"),
      ];
      let error: unknown;
      let escrito: unknown[];
      try {
        error = await crearSuscripcion(entorno.db, { nombre: "X", url, tipos: ["*"] }).catch((e: unknown) => e);
        escrito = salidas.flatMap((s) => s.mock.calls);
      } finally {
        for (const salida of salidas) salida.mockRestore();
      }

      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect(error).toMatchObject({ codigo: "suscripcion-invalida", estado: 400, errores });
      expect((error as ErrorDeDominio).errores).toHaveLength(errores.length);
      // Lo que sale por la API, lo que el log puede sacar del error (también lo que no es enumerable) y lo ya escrito.
      expect(error).not.toHaveProperty("cause");
      for (const texto of [
        JSON.stringify(aProblema(error)),
        inspect(error, { showHidden: true, depth: null }),
        inspect(escrito, { depth: null }),
      ]) {
        expect(texto).not.toMatch(/fulano|s3|creta|erp\.ejemplo|\[mal/);
      }
      expect(await filas()).toEqual(antes);
    },
  );

  it("REQ-PLA-004: el alta rechaza el usuario y la clave también con permitirHttp", async () => {
    const url = receptor.url.replace("http://", "http://fulano:s3creta@");
    const antes = await entorno.db.selectFrom("eventos.suscripciones").select("id").execute();
    await expect(
      crearSuscripcion(entorno.db, { nombre: "X", url, tipos: ["*"] }, { permitirHttp: true }),
    ).rejects.toMatchObject({ codigo: "suscripcion-invalida", estado: 400, errores: [SIN_CREDENCIALES] });
    expect(await entorno.db.selectFrom("eventos.suscripciones").select("id").execute()).toHaveLength(antes.length);
  });

  it.each([
    "https://erp.ejemplo.com.ar/avisos/@crm",
    "https://erp.ejemplo.com.ar/avisos?para=mesa@ejemplo.com.ar",
    "https://erp.ejemplo.com.ar:8443/avisos/mesa%40ejemplo#a@b",
  ])(
    "REQ-PLA-004: una arroba fuera del servidor no es una credencial, y la dirección se guarda igual: %s",
    async (url) => {
      const { id } = await crearSuscripcion(entorno.db, { nombre: "Con arroba", url, tipos: ["*"] });
      const fila = await entorno.db
        .selectFrom("eventos.suscripciones")
        .select("url")
        .where("id", "=", id)
        .executeTakeFirstOrThrow();
      expect(fila.url).toBe(url);
    },
  );

  it("REQ-PLA-004: una suscripción ya guardada con usuario y clave se puede reactivar y sigue despachando", async () => {
    const tipo = `seguridad.prueba-${++destinos}`;
    eventoExterno({ tipo, version: 1, motivo: "Evento de prueba que sale por webhook" });
    const url = receptor.url.replace("http://", "http://fulano:s3creta@");
    await entorno.db
      .insertInto("eventos.suscripciones")
      .values({ id: "sus_de_antes", nombre: "De antes", url, secreto: "whsec_de_antes", tipos: [tipo], activa: false })
      .execute();
    expect(await cambiarActividad(entorno.db, "sus_de_antes", true)).toMatchObject({ url, activa: true });
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj });
    const evento = await publicarEvento({ tipo, version: 1, datos: {} });
    await despachador.despacharOutbox();
    const { id } = await entorno.db
      .selectFrom("eventos.entregas")
      .select("id")
      .where("evento_id", "=", evento.id)
      .where("suscripcion_id", "=", "sus_de_antes")
      .executeTakeFirstOrThrow();

    expect(await despachador.entregar(id)).toMatchObject({ estado: "entregada", codigo: 200 });
    expect(receptor.recibidos).toHaveLength(1);
    expect(receptor.recibidos[0]?.headers.authorization).toBe(
      `Basic ${Buffer.from("fulano:s3creta").toString("base64")}`,
    );
  });

  it("REQ-PLA-004: en producción las opciones de desarrollo no se pueden activar", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const antes = await entorno.db.selectFrom("eventos.suscripciones").select("id").execute();

    await expect(
      crearSuscripcion(entorno.db, { nombre: "X", url: receptor.url, tipos: ["*"] }, { permitirHttp: true }),
    ).rejects.toThrow(/producción/);
    expect(await entorno.db.selectFrom("eventos.suscripciones").select("id").execute()).toHaveLength(antes.length);
    expect(() => crearDespachador({ db: entorno.db, boss: entorno.boss, permitirHttp: true })).toThrow(/producción/);
    expect(() => crearDespachador({ db: entorno.db, boss: entorno.boss, permitirRedPrivada: true })).toThrow(
      /producción/,
    );
    // Sin las opciones, producción funciona como siempre.
    await expect(
      crearSuscripcion(entorno.db, { nombre: "Segura", url: "https://erp.ejemplo.com.ar/hooks", tipos: ["*"] }),
    ).resolves.toMatchObject({ activa: true });
    expect(() => crearDespachador({ db: entorno.db, boss: entorno.boss })).not.toThrow();
  });

  it.each([
    ["loopback IPv4", () => `http://127.0.0.1:${puerto()}/webhooks/crm`],
    ["el nombre localhost", () => `http://localhost:${puerto()}/webhooks/crm`],
    ["0.0.0.0", () => `http://0.0.0.0:${puerto()}/webhooks/crm`],
    ["el servicio de metadatos de la nube", () => "http://169.254.169.254/latest/meta-data/"],
    ["una red privada 10/8", () => "http://10.0.0.8/webhooks"],
    ["una red privada 172.16/12", () => "http://172.16.5.4/webhooks"],
    ["una red privada 192.168/16", () => "http://192.168.1.10/webhooks"],
    ["la red compartida 100.64/10", () => "http://100.64.0.1/webhooks"],
    ["loopback IPv6", () => `http://[::1]:${puerto()}/webhooks/crm`],
    ["una IPv4 mapeada en IPv6", () => `http://[::ffff:127.0.0.1]:${puerto()}/webhooks/crm`],
    ["una dirección local única fd00::/8", () => "http://[fd00:ec2::254]/latest/meta-data/"],
    ["link-local IPv6", () => "http://[fe80::1]/webhooks"],
  ])("REQ-PLA-004: no entrega a %s y registra el motivo sin detalles de la red", async (_caso, url) => {
    const despachador = crearDespachador({
      db: entorno.db,
      boss: entorno.boss,
      reloj,
      permitirHttp: true,
      tiempoLimiteMs: 1000,
    });
    const entregaId = await entregaHacia(url(), despachador);

    expect(await despachador.entregar(entregaId)).toEqual({
      estado: "fallida",
      intentos: 1,
      codigo: null,
      reintentar: false,
    });
    expect(receptor.recibidos).toEqual([]);
    const fila = await filaDe(entregaId);
    expect(fila.ultimo_error).toBe("Destino no permitido: el receptor resuelve a una dirección privada o reservada");
    // Repetir el trabajo no vuelve a intentarlo.
    expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "fallida", intentos: 1 });
  });

  it("REQ-PLA-004: el host se resuelve y verifica en cada envío, y la conexión va a la dirección verificada", async () => {
    const resolver = vi.fn(async (_host: string) => [{ address: "127.0.0.1", family: 4 as const }]);
    const url = `http://receptor.crm.prueba:${puerto()}/webhooks/crm`;

    // Sin red privada: el alta no resolvió nada; al enviar, el host resuelve a loopback y no sale nada.
    const estricto = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj, permitirHttp: true, resolver });
    const bloqueada = await entregaHacia(url, estricto);
    expect(resolver).not.toHaveBeenCalled();
    expect(await estricto.entregar(bloqueada)).toMatchObject({ estado: "fallida", codigo: null, reintentar: false });
    expect(resolver).toHaveBeenCalledWith("receptor.crm.prueba");
    expect(receptor.recibidos).toEqual([]);

    // Con red privada (desarrollo): cada intento vuelve a resolver y se conecta a esa dirección, aunque el
    // nombre no exista en el DNS real.
    resolver.mockClear();
    const permisivo = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj, resolver });
    const entregaId = await entregaHacia(url, permisivo);
    receptor.responder(503);
    expect(await permisivo.entregar(entregaId)).toMatchObject({ estado: "pendiente", codigo: 503 });
    expect(await permisivo.entregar(entregaId)).toMatchObject({ estado: "entregada", codigo: 200 });
    expect(resolver).toHaveBeenCalledTimes(2);
    expect(receptor.recibidos.map((r) => r.headers.host)).toEqual([
      `receptor.crm.prueba:${puerto()}`,
      `receptor.crm.prueba:${puerto()}`,
    ]);
  });

  it("REQ-PLA-004: si el DNS devuelve una dirección pública y otra privada, la entrega se rechaza (rebinding)", async () => {
    const resolver = vi.fn(async (_host: string) => [
      { address: "93.184.216.34", family: 4 as const },
      { address: "127.0.0.1", family: 4 as const },
    ]);
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj, permitirHttp: true, resolver });
    const entregaId = await entregaHacia(`http://doble.crm.prueba:${puerto()}/webhooks/crm`, despachador);

    expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "fallida", reintentar: false });
    expect(receptor.recibidos).toEqual([]);
    expect((await filaDe(entregaId)).ultimo_error).toMatch(/^Destino no permitido/);
  });

  it("REQ-PLA-004: el despachador no entrega a una URL http:// guardada si no tiene permitirHttp", async () => {
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj, permitirRedPrivada: true });
    const entregaId = await entregaHacia(receptor.url, despachador);

    expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "fallida", intentos: 1, reintentar: false });
    expect(receptor.recibidos).toEqual([]);
    expect((await filaDe(entregaId)).ultimo_error).toBe("Destino no permitido: la URL del receptor no es https");
  });

  it("un error de red queda registrado por su código, sin la dirección del receptor", async () => {
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj });
    const entregaId = await entregaHacia("http://127.0.0.1:9/no-hay-nadie", despachador);

    expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "pendiente", reintentar: true });
    const { ultimo_error } = await filaDe(entregaId);
    expect(ultimo_error).toBe("Error de red (ECONNREFUSED)");
  });

  it("un host que no resuelve o no tiene direcciones es transitorio y se reintenta", async () => {
    const sinNombre = Object.assign(new Error("getaddrinfo ENOTFOUND nadie.crm.prueba"), { code: "ENOTFOUND" });
    const resolver = vi.fn<(host: string) => Promise<{ address: string; family: 4 | 6 }[]>>();
    resolver.mockRejectedValueOnce(sinNombre).mockResolvedValueOnce([]);
    const despachador = crearDespachador({ ...desarrollo, db: entorno.db, boss: entorno.boss, reloj, resolver });
    const entregaId = await entregaHacia(`http://nadie.crm.prueba:${puerto()}/webhooks/crm`, despachador);

    expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "pendiente", reintentar: true });
    expect((await filaDe(entregaId)).ultimo_error).toBe("No se pudo resolver el host del receptor (ENOTFOUND)");
    expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "pendiente", intentos: 2 });
    expect((await filaDe(entregaId)).ultimo_error).toBe("No se pudo resolver el host del receptor (ENOTFOUND)");
    expect(receptor.recibidos).toEqual([]);
  });

  it("un receptor que no responde a tiempo queda como «Tiempo agotado» y se reintenta", async () => {
    const mudo = createServer(() => {
      // acepta la conexión y no responde nunca
    });
    mudo.listen(0, "127.0.0.1");
    await once(mudo, "listening");
    try {
      const { port } = mudo.address() as AddressInfo;
      const despachador = crearDespachador({
        ...desarrollo,
        db: entorno.db,
        boss: entorno.boss,
        reloj,
        tiempoLimiteMs: 300,
      });
      const entregaId = await entregaHacia(`http://127.0.0.1:${port}/webhooks/crm`, despachador);

      expect(await despachador.entregar(entregaId)).toMatchObject({ estado: "pendiente", codigo: null });
      expect((await filaDe(entregaId)).ultimo_error).toBe("Tiempo agotado");
    } finally {
      mudo.closeAllConnections();
      mudo.close();
    }
  });
});
