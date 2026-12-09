// Permisos de crm_app sobre el esquema eventos (ADR 0011; T1-227). La aplicación publica en el outbox dentro de la
// transacción del caso de uso (ADR 0003) y no necesita nada más: el despachador del worker lee y marca el outbox y
// maneja recepciones, suscripciones (con el secreto HMAC) y entregas con su propia credencial.
import path from "node:path";
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { publicar } from "./publicar.ts";
import type { TablasDeEventos } from "./tablas.ts";

const carpeta = path.resolve(import.meta.dirname, "../db/migraciones");

let base: BaseDePrueba<TablasDeEventos>;
let app: Kysely<TablasDeEventos>;

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeEventos>();
  await base.migrar([{ esquema: "eventos", carpeta }]);
  app = base.dbApp;
});

afterAll(async () => {
  await base?.cerrar();
});

/** Código de error de PostgreSQL de una promesa que debe fallar. */
async function codigoDe(promesa: Promise<unknown>): Promise<string | undefined> {
  const error = await promesa.then(
    () => undefined,
    (e: unknown) => e,
  );
  return (error as { code?: string } | undefined)?.code;
}

const filasComoDueno = (id: string) =>
  base.db.selectFrom("eventos.outbox").select(["id", "tipo", "datos"]).where("id", "=", id).execute();

describe("permisos de crm_app sobre eventos", () => {
  it("REQ-PLA-004: como crm_app, publicar dentro de la transacción confirma y el evento queda en el outbox", async () => {
    const evento = await enTransaccion(app, (trx) =>
      publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "suc_app_1" } }),
    );

    expect(await filasComoDueno(evento.id)).toEqual([
      { id: evento.id, tipo: "sucesos.suceso-registrado", datos: { sucesoId: "suc_app_1" } },
    ]);
  });

  it("REQ-PLA-004: como crm_app, si la transacción se revierte el evento no queda", async () => {
    let id = "";
    const intento = enTransaccion(app, async (trx) => {
      id = (await publicar(trx, { tipo: "sucesos.suceso-registrado", version: 1, datos: { sucesoId: "suc_app_2" } }))
        .id;
      throw new Error("falla después de publicar");
    });

    await expect(intento).rejects.toThrow("falla después de publicar");
    expect(id).toMatch(/^evt_/);
    expect(await filasComoDueno(id)).toEqual([]);
  });

  it.each([
    ["select en outbox", "select * from eventos.outbox"],
    ["update en outbox", "update eventos.outbox set despachado_en = now()"],
    ["delete en outbox", "delete from eventos.outbox"],
    ["truncate en outbox", "truncate eventos.outbox"],
    ["select en recepciones", "select * from eventos.recepciones"],
    ["insert en recepciones", "insert into eventos.recepciones (suscriptor, evento_id) values ('x', 'evt_x')"],
    ["update en recepciones", "update eventos.recepciones set suscriptor = 'y'"],
    ["delete en recepciones", "delete from eventos.recepciones"],
    ["select en suscripciones", "select secreto from eventos.suscripciones"],
    [
      "insert en suscripciones",
      "insert into eventos.suscripciones (id, nombre, url, secreto, tipos) values ('s', 'n', 'https://x', 'k', '{a.b}')",
    ],
    ["update en suscripciones", "update eventos.suscripciones set activa = false"],
    ["delete en suscripciones", "delete from eventos.suscripciones"],
    ["select en entregas", "select * from eventos.entregas"],
    ["insert en entregas", "insert into eventos.entregas (id, suscripcion_id, evento_id) values ('e', 's', 'evt_x')"],
    ["update en entregas", "update eventos.entregas set intentos = 9"],
    ["delete en entregas", "delete from eventos.entregas"],
  ])("REQ-PLA-004: como crm_app, %s falla con permiso denegado", async (_caso, sentencia) => {
    expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
  });

  it("REQ-PLA-004: el catálogo muestra USAGE en el esquema e INSERT en el outbox, y nada más sobre el outbox", async () => {
    const { rows } = await sql<Record<string, boolean>>`
      select has_schema_privilege('crm_app', 'eventos', 'USAGE') as usage_esquema,
             has_schema_privilege('crm_app', 'eventos', 'CREATE') as create_esquema,
             has_table_privilege('crm_app', 'eventos.outbox', 'INSERT') as insertar,
             has_table_privilege('crm_app', 'eventos.outbox', 'SELECT') as leer,
             has_table_privilege('crm_app', 'eventos.outbox', 'UPDATE') as actualizar,
             has_table_privilege('crm_app', 'eventos.outbox', 'DELETE') as borrar,
             has_table_privilege('crm_app', 'eventos.outbox', 'TRUNCATE') as truncar,
             has_any_column_privilege('crm_app', 'eventos.outbox', 'SELECT') as leer_alguna_columna,
             has_sequence_privilege('crm_app', pg_get_serial_sequence('eventos.outbox', 'seq'), 'USAGE') as usar_seq
    `.execute(base.db);

    expect(rows[0]).toEqual({
      usage_esquema: true,
      create_esquema: false,
      insertar: true,
      leer: false,
      actualizar: false,
      borrar: false,
      truncar: false,
      leer_alguna_columna: false,
      // La columna identity no pide USAGE sobre su secuencia para insertar: no se otorga.
      usar_seq: false,
    });
  });

  it("REQ-PLA-004: el esquema no abre tablas nuevas a crm_app por defecto", async () => {
    const { rows } = await sql<{ cantidad: number }>`
      select count(*)::int as cantidad from pg_default_acl d
      where d.defaclnamespace = 'eventos'::regnamespace
    `.execute(base.db);
    expect(rows[0]?.cantidad).toBe(0);
  });
});
