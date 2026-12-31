// Permisos de crm_app sobre el esquema eventos (ADR 0011; ADR 0003; T1-227), con la base migrada como crm_migrador y
// atendida como crm_app (`base.dbApp`, `base.poolApp`). Verifica que `publicar`, dentro de la transacción del caso de
// uso, confirma (y revertida no deja nada) con solo USAGE en el esquema e INSERT sobre las columnas que inserta; que
// crm_app no puede insertar un evento ya despachado (`despachado_en`) ni con otra fecha de publicación; y que todo lo
// demás sobre el outbox, `recepciones`, `suscripciones` y `entregas` le da 42501. Esto último es lo que hoy deja al
// despachador del worker sin permisos como crm_app: va en otra tarea (Notas de T1-227).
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

  it("REQ-PLA-004: como crm_app, publicar con fecha del hecho y rutas reservadas usa solo las columnas otorgadas", async () => {
    // Todas las columnas que `publicar` inserta, en un caso de uso con varios eventos en la misma transacción.
    const ocurrido = new Date("2026-12-01T10:00:00Z");
    const [primero, segundo] = await enTransaccion(app, async (trx) => [
      await publicar(trx, {
        tipo: "sucesos.suceso-registrado",
        version: 2,
        ocurrido,
        datos: { sucesoId: "suc_app_3", denunciante: { dni: "30111222" } },
        reservados: ["denunciante.dni"],
      }),
      await publicar(trx, { tipo: "sucesos.suceso-cerrado", version: 1, datos: { sucesoId: "suc_app_3" } }),
    ]);

    const filas = await base.db
      .selectFrom("eventos.outbox")
      .select(["id", "version", "ocurrido", "reservados", "despachado_en"])
      .where("id", "in", [primero.id, segundo.id])
      .orderBy("seq")
      .execute();
    expect(filas).toEqual([
      { id: primero.id, version: 2, ocurrido, reservados: ["denunciante.dni"], despachado_en: null },
      { id: segundo.id, version: 1, ocurrido: segundo.ocurrido, reservados: [], despachado_en: null },
    ]);
  });

  it("REQ-PLA-004: como crm_app, el insert normal en el outbox anda", async () => {
    await base.poolApp.query(
      `insert into eventos.outbox (id, tipo, version, ocurrido, datos, reservados)
       values ('evt_app_directo', 'sucesos.suceso-registrado', 1, now(), '{}', '{}')`,
    );
    expect(await filasComoDueno("evt_app_directo")).toEqual([
      { id: "evt_app_directo", tipo: "sucesos.suceso-registrado", datos: {} },
    ]);
  });

  it.each([
    [
      "insert de un evento ya despachado (despachado_en)",
      `insert into eventos.outbox (id, tipo, version, ocurrido, datos, despachado_en)
       values ('evt_despachado', 'sucesos.suceso-registrado', 1, now(), '{}', now())`,
    ],
    [
      "insert con otra fecha de publicación (publicado_en)",
      `insert into eventos.outbox (id, tipo, version, ocurrido, datos, publicado_en)
       values ('evt_publicado', 'sucesos.suceso-registrado', 1, now(), '{}', now() - interval '1 day')`,
    ],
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
    [
      "insert en entregas agotadas",
      `insert into eventos.entregas_agotadas (id, suscriptor, evento_id, tipo, intentos, codigo, primera_vez_en, ultima_vez_en)
       values ('agt_x', 'a.b', 'evt_x', 'a.b', 1, 'Error', now(), now())`,
    ],
    ["cerrar una entrega agotada", "update eventos.entregas_agotadas set cerrada_en = now(), cierre = 'recibida'"],
    ["dar por reenviada una entrega agotada", "update eventos.entregas_agotadas set reenviada_en = now()"],
    ["cambiar el suscriptor de una entrega agotada", "update eventos.entregas_agotadas set suscriptor = 'x.y'"],
    ["cambiar el código de una entrega agotada", "update eventos.entregas_agotadas set codigo = 'Error'"],
    ["delete en entregas agotadas", "delete from eventos.entregas_agotadas"],
    ["truncate en entregas agotadas", "truncate eventos.entregas_agotadas"],
    ["leer los trabajos de pg-boss", "select * from pgboss.job"],
  ])("REQ-PLA-004: como crm_app, %s falla con permiso denegado", async (_caso, sentencia) => {
    expect(await codigoDe(base.poolApp.query(sentencia)), sentencia).toBe("42501");
  });

  it("REQ-PLA-004: como crm_app, leer las entregas agotadas y pedir un reenvío anda (T1-656)", async () => {
    expect((await base.poolApp.query("select * from eventos.entregas_agotadas")).rows).toEqual([]);
    expect((await base.poolApp.query("update eventos.entregas_agotadas set reenvio_pedido_en = now()")).rowCount).toBe(
      0,
    );
  });

  it("REQ-PLA-004: el catálogo muestra USAGE en el esquema e INSERT por columna en el outbox, y nada más sobre el outbox", async () => {
    const { rows } = await sql<Record<string, boolean>>`
      select has_schema_privilege('crm_app', 'eventos', 'USAGE') as usage_esquema,
             has_schema_privilege('crm_app', 'eventos', 'CREATE') as create_esquema,
             has_table_privilege('crm_app', 'eventos.outbox', 'INSERT') as insertar_tabla,
             has_column_privilege('crm_app', 'eventos.outbox', 'id', 'INSERT') as insertar_id,
             has_column_privilege('crm_app', 'eventos.outbox', 'tipo', 'INSERT') as insertar_tipo,
             has_column_privilege('crm_app', 'eventos.outbox', 'version', 'INSERT') as insertar_version,
             has_column_privilege('crm_app', 'eventos.outbox', 'ocurrido', 'INSERT') as insertar_ocurrido,
             has_column_privilege('crm_app', 'eventos.outbox', 'datos', 'INSERT') as insertar_datos,
             has_column_privilege('crm_app', 'eventos.outbox', 'reservados', 'INSERT') as insertar_reservados,
             has_column_privilege('crm_app', 'eventos.outbox', 'externo', 'INSERT') as insertar_externo,
             has_column_privilege('crm_app', 'eventos.outbox', 'despachado_en', 'INSERT') as insertar_despachado_en,
             has_column_privilege('crm_app', 'eventos.outbox', 'publicado_en', 'INSERT') as insertar_publicado_en,
             has_column_privilege('crm_app', 'eventos.outbox', 'seq', 'INSERT') as insertar_seq,
             has_any_column_privilege('crm_app', 'eventos.outbox', 'UPDATE') as actualizar_alguna_columna,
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
      // INSERT solo por columna: las que usa `publicar`, sin las del despacho ni las que pone la base.
      insertar_tabla: false,
      insertar_id: true,
      insertar_tipo: true,
      insertar_version: true,
      insertar_ocurrido: true,
      insertar_datos: true,
      insertar_reservados: true,
      insertar_externo: true,
      insertar_despachado_en: false,
      insertar_publicado_en: false,
      insertar_seq: false,
      actualizar_alguna_columna: false,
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
