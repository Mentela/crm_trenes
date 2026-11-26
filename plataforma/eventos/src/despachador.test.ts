import { enTransaccion, sql } from "@crm/db";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { COLA_INTERNA, COLA_WEBHOOKS, crearDespachador, type Suscriptor, type TrabajoInterno } from "./despachador.ts";
import { verificarFirma } from "./firma.ts";
import { crearReceptor, type Entorno, prepararEntorno } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { cambiarActividad, crearSuscripcion } from "./suscripciones.ts";
import type { Evento, NuevoEvento } from "./tipos.ts";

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
      crearDespachador({ db: entorno.db, boss: entorno.boss, suscriptores });
    expect(crear([contador("a.uno", ["*"], []), contador("a.uno", ["*"], [])])).toThrow(/repetido/);
    expect(crear([contador("a.uno", [], [])])).toThrow(/filtro/);
    expect(crear([contador("a.uno", ["Sucesos.*"], [])])).toThrow(/filtro/);
    expect(crear([contador("", ["*"], [])])).toThrow(/nombre/);

    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, suscriptores: [] });
    await expect(despachador.procesarInterno({ suscriptor: "nadie", eventoId: "evt_x" })).rejects.toThrow(
      /no está registrado/,
    );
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
    const suscripcion = await crearSuscripcion(entorno.db, {
      nombre: "ERP contable",
      url: receptor.url,
      tipos: ["sucesos.*"],
    });
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj });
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
    await crearSuscripcion(entorno.db, { nombre: "Operador", url: receptor.url, tipos: ["*"] });
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj });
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
    await crearSuscripcion(entorno.db, { nombre: "Rechaza", url: receptor.url, tipos: ["*"] });
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj });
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
    await crearSuscripcion(entorno.db, { nombre: "Limitado", url: receptor.url, tipos: ["*"] });
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj, maxIntentos: 2 });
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
    await crearSuscripcion(entorno.db, { nombre: "Caído", url: "http://127.0.0.1:9/no-hay-nadie", tipos: ["*"] });
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj, tiempoLimiteMs: 2000 });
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
    const suscripcion = await crearSuscripcion(entorno.db, { nombre: "CNRT", url: receptor.url, tipos: ["sucesos.*"] });
    const recibidos: Evento[] = [];
    const despachador = crearDespachador({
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
    const pausada = await crearSuscripcion(entorno.db, { nombre: "Pausada", url: receptor.url, tipos: ["*"] });
    await crearSuscripcion(entorno.db, { nombre: "Otra", url: receptor.url, tipos: ["peaje.*"] });
    await cambiarActividad(entorno.db, pausada.id, false);
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss, reloj });

    const primero = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: {} });
    await despachador.despacharOutbox();
    expect(await entregasDe(primero.id)).toEqual([]);

    expect(await cambiarActividad(entorno.db, pausada.id, true)).toMatchObject({ id: pausada.id, activa: true });
    const segundo = await publicarEvento({ tipo: "sucesos.suceso-registrado", version: 1, datos: {} });
    await despachador.despacharOutbox();
    expect((await entregasDe(segundo.id)).map((e) => e.suscripcion_id)).toEqual([pausada.id]);
  });

  it("crear una suscripción valida nombre, URL y filtros, y devuelve el secreto una sola vez", async () => {
    const creada = await crearSuscripcion(entorno.db, {
      nombre: "  Sistema externo  ",
      url: receptor.url,
      tipos: ["sucesos.*", "peaje.cobro-emitido"],
    });
    expect(creada).toEqual({
      id: expect.stringMatching(/^sus_/),
      nombre: "Sistema externo",
      url: receptor.url,
      tipos: ["sucesos.*", "peaje.cobro-emitido"],
      activa: true,
      secreto: expect.stringMatching(/^whsec_[A-Za-z0-9_-]{43}$/),
    });

    const campoDelError = async (entrada: Parameters<typeof crearSuscripcion>[1]) => {
      const error = await crearSuscripcion(entorno.db, entrada).catch((e: unknown) => e);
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
    const despachador = crearDespachador({ db: entorno.db, boss: entorno.boss });
    await expect(despachador.entregar("ent_inexistente")).rejects.toMatchObject({ codigo: "no-encontrado" });
  });
});
