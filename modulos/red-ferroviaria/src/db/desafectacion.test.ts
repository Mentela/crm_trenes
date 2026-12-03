// La migración de los pedidos de desafectación contra una base efímera real (ADR 0006), migrada con todo el monorepo
// como crm_migrador (ADR 0011): la base es la última línea de defensa del reloj de 30 días y de la respuesta única
// (REQ-RED-032; contrato 6.3.4).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;

function insertarPedido(valores: { pedidoEl?: string; venceEl?: string } = {}) {
  const { pedidoEl = "2026-03-02", venceEl = "2026-04-01" } = valores;
  return base.pool.query<{ id: string }>(
    `insert into red_ferroviaria.pedidos_de_desafectacion
            (linea, comunicacion, razones, pedido_el, vence_el, obras_informadas, autor)
     values ('belgrano', 'Nota 1', 'Sin interés', $1, $2, '[]', 'usuario:x') returning id::text as id`,
    [pedidoEl, venceEl],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
});

afterAll(() => base?.cerrar());

describe("pedidos de desafectación", () => {
  it("REQ-RED-032: la base exige que el reloj de la respuesta venza 30 días corridos después del pedido", async () => {
    await expect(insertarPedido({ venceEl: "2026-03-31" })).rejects.toMatchObject({ code: "23514" });
    await expect(insertarPedido({ pedidoEl: "2026-12-15", venceEl: "2027-01-14" })).resolves.toBeTruthy();
  });

  it("REQ-RED-032: si el día 30 es inhábil la base admite el día hábil siguiente, nunca antes del día 30 ni un fin de semana (contrato 1.2.1.15)", async () => {
    // Día 30: sábado 2026-04-04; el lunes 6 es el hábil siguiente.
    await expect(insertarPedido({ pedidoEl: "2026-03-05", venceEl: "2026-04-06" })).resolves.toBeTruthy();
    await expect(insertarPedido({ pedidoEl: "2026-03-05", venceEl: "2026-04-04" })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(insertarPedido({ pedidoEl: "2026-03-05", venceEl: "2026-04-05" })).rejects.toMatchObject({
      code: "23514",
    });
    // Día 30: feriado del lunes 2026-05-25; el martes 26 es el hábil siguiente.
    await expect(insertarPedido({ pedidoEl: "2026-04-25", venceEl: "2026-05-26" })).resolves.toBeTruthy();
    // Ningún tramo de días inhábiles seguidos llega a diez días.
    await expect(insertarPedido({ pedidoEl: "2026-03-02", venceEl: "2026-04-13" })).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("REQ-RED-032: la aplicación (crm_app) no agrega tramos a un pedido ya respondido", async () => {
    const id = (await insertarPedido()).rows[0]?.id;
    const agregar = (tramoId: number) =>
      base.poolApp.query(
        "insert into red_ferroviaria.tramos_de_pedidos_de_desafectacion (pedido_id, tramo_id) values ($1, $2)",
        [id, tramoId],
      );
    await expect(agregar(10)).resolves.toBeTruthy();
    await base.pool.query(
      `update red_ferroviaria.pedidos_de_desafectacion
          set resultado = 'rechazado', respuesta_acto = 'Nota MT 9/2026', respuesta_acto_fecha = '2026-03-20',
              respuesta_autor = 'usuario:x', respondido_en = now()
        where id = $1`,
      [id],
    );
    await expect(agregar(11)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("ya tiene su respuesta"),
    });
    const { rows } = await base.pool.query<{ n: number }>(
      "select count(*)::int as n from red_ferroviaria.tramos_de_pedidos_de_desafectacion where pedido_id = $1",
      [id],
    );
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-RED-032: la respuesta se registra una sola vez, completa y no anterior al pedido; el pedido no se pisa", async () => {
    const id = (await insertarPedido()).rows[0]?.id;
    const responder = (acto: string | null, fecha: string, vigenteDesde: string | null) =>
      base.pool.query(
        `update red_ferroviaria.pedidos_de_desafectacion
            set resultado = 'aprobado', respuesta_acto = $2, respuesta_acto_fecha = $3, respuesta_vigente_desde = $4,
                respuesta_autor = 'usuario:x', respondido_en = now()
          where id = $1`,
        [id, acto, fecha, vigenteDesde],
      );
    await expect(responder(null, "2026-03-20", "2026-03-20")).rejects.toMatchObject({ code: "23514" });
    await expect(responder("R 1", "2026-03-01", "2026-03-20")).rejects.toMatchObject({ code: "23514" });
    await expect(responder("R 1", "2026-03-20", null)).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query("update red_ferroviaria.pedidos_de_desafectacion set razones = 'otras' where id = $1", [id]),
    ).rejects.toMatchObject({ code: "23001" });
    await responder("R 1", "2026-03-20", "2026-03-20");
    await expect(responder("R 2", "2026-03-21", "2026-03-21")).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("ya tiene su respuesta"),
    });
  });

  it("la base rechaza el DELETE y el TRUNCATE de los pedidos y de sus tramos", async () => {
    const id = (await insertarPedido()).rows[0]?.id;
    await base.pool.query(
      "insert into red_ferroviaria.tramos_de_pedidos_de_desafectacion (pedido_id, tramo_id) values ($1, 1)",
      [id],
    );
    await expect(
      base.pool.query("update red_ferroviaria.tramos_de_pedidos_de_desafectacion set tramo_id = 2"),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(base.pool.query("delete from red_ferroviaria.pedidos_de_desafectacion")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.pool.query("delete from red_ferroviaria.tramos_de_pedidos_de_desafectacion"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(
        "truncate red_ferroviaria.pedidos_de_desafectacion, red_ferroviaria.tramos_de_pedidos_de_desafectacion",
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("la aplicación (crm_app) lee, agrega y registra la respuesta, pero no borra", async () => {
    const { rows } = await base.poolApp.query(`
      select has_table_privilege('red_ferroviaria.pedidos_de_desafectacion', 'select') as leer,
             has_table_privilege('red_ferroviaria.pedidos_de_desafectacion', 'insert') as agregar,
             has_table_privilege('red_ferroviaria.pedidos_de_desafectacion', 'update') as responder,
             has_table_privilege('red_ferroviaria.pedidos_de_desafectacion', 'delete') as borrar,
             has_table_privilege('red_ferroviaria.tramos_de_pedidos_de_desafectacion', 'update') as editar_tramos,
             has_table_privilege('red_ferroviaria.tramos_de_pedidos_de_desafectacion', 'delete') as borrar_tramos`);
    expect(rows[0]).toEqual({
      leer: true,
      agregar: true,
      responder: true,
      borrar: false,
      editar_tramos: false,
      borrar_tramos: false,
    });
  });
});
