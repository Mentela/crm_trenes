// Recorrido completo con pg-boss de verdad: publicar → despachar el outbox → workers internos y de webhooks,
// con el reintento con backoff a cargo de pg-boss.
import { enTransaccion, sql } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eventoExterno } from "./definicion.ts";
import { crearDespachador, type Despachador } from "./despachador.ts";
import { verificarFirma } from "./firma.ts";
import { crearReceptor, desarrollo, type Entorno, prepararEntorno } from "./pruebas.test-utils.ts";
import { publicar } from "./publicar.ts";
import { crearSuscripcion } from "./suscripciones.ts";
import type { Evento } from "./tipos.ts";

// Los eventos de estos tests salen por webhook: se declaran externos, como en el contrato de un módulo (T1-550).
eventoExterno({ tipo: "sucesos.suceso-registrado", version: 1, motivo: "Evento de prueba que sale por webhook" });

let entorno: Entorno;
let receptor: Awaited<ReturnType<typeof crearReceptor>>;
let despachador: Despachador;
const recibidos: Evento[] = [];
const errores: unknown[] = [];

beforeAll(async () => {
  entorno = await prepararEntorno();
  receptor = await crearReceptor();
  despachador = crearDespachador({
    ...desarrollo,
    db: entorno.db,
    boss: entorno.boss,
    esperaBaseSegundos: 1,
    maxIntentos: 4,
    alFallar: (error) => errores.push(error),
    suscriptores: [
      {
        nombre: "regulatorio.hechos-relevantes",
        tipos: ["sucesos.*"],
        async manejar(evento, trx) {
          recibidos.push(evento);
          await sql`insert into prueba.efectos (suscriptor, evento_id) values ('regulatorio', ${evento.id})`.execute(
            trx,
          );
        },
      },
    ],
  });
  await despachador.iniciar({ cadaMs: 200, sondeoSegundos: 0.5 });
});

afterAll(async () => {
  await despachador?.detener();
  await receptor?.cerrar();
  await entorno?.cerrar();
});

describe("ciclo completo con pg-boss", () => {
  it("REQ-PLA-004: el worker entrega al handler interno una vez y reintenta el webhook ante 5xx hasta entregarlo", async () => {
    const suscripcion = await crearSuscripcion(
      entorno.db,
      {
        nombre: "Sistema de la CNRT",
        url: receptor.url,
        tipos: ["sucesos.*"],
      },
      { permitirHttp: true },
    );
    receptor.responder(500);

    const evento = await enTransaccion(entorno.db, (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "s1" } }),
    );

    await vi.waitFor(
      async () => {
        const entrega = await entorno.db
          .selectFrom("eventos.entregas")
          .selectAll()
          .where("evento_id", "=", evento.id)
          .executeTakeFirst();
        expect(entrega).toMatchObject({ estado: "entregada", intentos: 2, ultimo_codigo: 200 });
      },
      { timeout: 25_000, interval: 250 },
    );
    await vi.waitFor(() => expect(recibidos.map((e) => e.id)).toEqual([evento.id]), { timeout: 10_000 });

    expect(receptor.recibidos).toHaveLength(2);
    for (const recibido of receptor.recibidos) {
      expect(
        verificarFirma({
          secreto: suscripcion.secreto,
          timestamp: String(recibido.headers["x-crm-timestamp"]),
          cuerpo: recibido.cuerpo,
          firma: String(recibido.headers["x-crm-firma"]),
        }),
      ).toBe(true);
    }
    const efectos = await entorno.db.selectFrom("prueba.efectos").selectAll().execute();
    expect(efectos).toEqual([{ suscriptor: "regulatorio", evento_id: evento.id }]);
    expect(errores).toEqual([]);
  }, 40_000);

  it("después de detener, el outbox deja de despacharse", async () => {
    await despachador.detener();
    const evento = await enTransaccion(entorno.db, (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: {} }),
    );

    await new Promise((listo) => setTimeout(listo, 800));

    const fila = await entorno.db
      .selectFrom("eventos.outbox")
      .select("despachado_en")
      .where("id", "=", evento.id)
      .executeTakeFirstOrThrow();
    expect(fila.despachado_en).toBeNull();
  });
});
