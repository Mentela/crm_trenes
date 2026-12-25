// La migración 0027 (T1-497) contra una base efímera real que ya tenía tramos, un límite y filas del listado de ramales.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const CORRECCIONES = "red_ferroviaria.correcciones_de_filas_del_listado";
const TABLAS = ["tramos", "limites", "tramos_del_listado", "incorporaciones_del_listado"].map(
  (t) => `red_ferroviaria.${t}`,
);

let base: BaseDePrueba;
let antes: Record<string, unknown[]>;
const cargado = async () => {
  const todo: Record<string, unknown[]> = {};
  for (const tabla of TABLAS) {
    // Sin la columna nueva de los tramos; la de los límites es de la 0026.
    const { rows } = await base.pool.query(
      `select to_jsonb(t) - 'baja_cambio_id' as fila from ${tabla} t order by to_jsonb(t)::text`,
    );
    todo[tabla] = rows;
  }
  return todo;
};
const cambio = async (recurso: string, tipo: string, fundamento: string | null = "Mal cargado"): Promise<string> => {
  const acto = fundamento === null ? "Nota 1" : null;
  const { rows } = await base.poolApp.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
     values ($1, $2, '2026-01-01', $3, $4, $5, 'usuario:x', $6) returning id`,
    [recurso, tipo, acto, acto && "2026-01-01", fundamento, fundamento !== null],
  );
  return rows[0].id;
};
const darDeBaja = (tramo: number, cambioId: string | null) =>
  base.poolApp.query("update red_ferroviaria.tramos set baja_cambio_id = $2 where tramo_id = $1", [tramo, cambioId]);
const insertarTramo = (desde: number, hasta: number, fila: number, baja: string | null = null) =>
  base.poolApp.query(
    `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
       origen_fila, vigente_desde, baja_cambio_id)
     values ('urquiza', 'uc', $1, $2, 'anexo-i', 'urquiza', 21, $3, '2026-01-01', $4) returning id`,
    [desde, hasta, fila, baja],
  );
const insertarLimite = (km: number) =>
  base.poolApp.query(
    `insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde)
     values ('urquiza', 'uc', $1, 'empalme', 'C62', '2026-01-01')`,
    [km],
  );
const corregir = (fila: number, cambioId: string, hasta = 90) =>
  base.poolApp.query(
    `insert into ${CORRECCIONES} (fila_id, ramal, km_desde, km_hasta, longitud_impresa, situacion, cambio_id)
     values ($1, 'uc', 0, $2, 90, 'en-operacion', $3)`,
    [fila, hasta, cambioId],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0026" } : f)));
  await base.pool.query(`
    insert into red.lineas (codigo, nombre) values ('urquiza', 'Urquiza');
    insert into red.ramales (id, linea, nombre) values ('uc', 'urquiza', 'UC');
    insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde)
      values ('urquiza', 'uc', 400, 'fin-de-concesion', 'C62', '2026-01-01');
    insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
      origen_fila, vigente_desde) values ('urquiza', 'uc', 0, 100, 'anexo-i', 'urquiza', 21, 1, '2026-01-01');
    insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values ('urquiza', 'ramales', 'r.csv', repeat('a', 64), '2026-01-01', '{}', 'usuario:x');
    insert into red_ferroviaria.tramos_del_listado (linea, ramal, codigo_de_ramal, km_desde, km_hasta, longitud,
        longitud_impresa, situacion, alcance, tramo_id, archivo, pagina, fila, texto, importacion_id)
      values ('urquiza', 'uc', 'UC', 0, 100, 100, 100, 'en-operacion', 'concesion', 1, 'r.csv', 21, 1, 'x', 1),
             ('urquiza', 'uc', 'UC', 50, 200, 150, 150, 'en-operacion', 'fuera-de-la-concesion', null, 'r.csv', 21, 2, 'x', 1),
             ('urquiza', 'uc', 'UC', 60, 200, 140, 140, 'en-operacion', 'fuera-de-la-concesion', null, 'r.csv', 21, 3, 'x', 1);
    insert into red_ferroviaria.incorporaciones_del_listado (fila_id, superpuesta_con, cambio_id) values (2, 1, 1);`);
  antes = await cargado();
  await base.migrar(fuentes);
});
afterAll(() => base?.cerrar());

describe("0027-baja-de-tramos-y-correccion-de-filas", () => {
  it("REQ-RED-007: no toca nada de lo ya cargado y deja todos los tramos valiendo", async () => {
    for (const tabla of TABLAS) expect(antes[tabla], tabla).not.toEqual([]);
    expect(await cargado()).toEqual(antes);
    expect((await base.pool.query("select baja_cambio_id from red_ferroviaria.tramos")).rows).toEqual([
      { baja_cambio_id: null },
    ]);
  });

  it("REQ-RED-004: `crm_app` lee y agrega correcciones, y nadie las cambia ni las borra", async () => {
    const { rows } = await base.pool.query(`
      select pg_get_userbyid(n.relowner) = pg_get_userbyid(l.relowner) as mismo_dueno,
             has_table_privilege('crm_app', n.oid, 'select, insert') as lee_y_agrega,
             has_table_privilege('crm_app', n.oid, 'update') or has_table_privilege('crm_app', n.oid, 'delete')
               or has_table_privilege('crm_app', n.oid, 'truncate') as cambia
        from pg_class n, pg_class l
       where n.oid = '${CORRECCIONES}'::regclass and l.oid = 'red_ferroviaria.tramos'::regclass`);
    expect(rows[0]).toEqual({ mismo_dueno: true, lee_y_agrega: true, cambia: false });
    for (const otro of [
      cambio("fila-del-listado/1", "baja-de-tramo"),
      cambio("fila-del-listado/1", "correccion-de-fila", null),
      cambio("fila-del-listado/2", "correccion-de-fila"),
    ]) {
      await expect(corregir(1, await otro)).rejects.toMatchObject({ constraint: "correccion_de_fila_sin_motivo" });
    }
    const bueno = await cambio("fila-del-listado/1", "correccion-de-fila");
    await expect(corregir(1, bueno, 0)).rejects.toMatchObject({ code: "23514" });
    await corregir(1, bueno);
    await expect(base.pool.query(`update ${CORRECCIONES} set km_hasta = 1`)).rejects.toMatchObject({ code: "23001" });
    for (const orden of [`delete from ${CORRECCIONES}`, `truncate ${CORRECCIONES}`]) {
      await expect(base.pool.query(orden), orden).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-RED-007: la baja pide su cambio con motivo, y un tramo no nace dado de baja", async () => {
    await expect(darDeBaja(1, "999")).rejects.toMatchObject({ constraint: "baja_de_tramo_sin_motivo" });
    for (const otro of [
      cambio("tramo/1", "progresivas"),
      cambio("tramo/1", "baja-de-tramo", null),
      cambio("tramo/2", "baja-de-tramo"),
    ]) {
      await expect(darDeBaja(1, await otro)).rejects.toMatchObject({ constraint: "baja_de_tramo_sin_motivo" });
    }
    await expect(insertarTramo(300, 310, 9, "1")).rejects.toMatchObject({ constraint: "tramo_nuevo_dado_de_baja" });
  });

  it("REQ-RED-007: dado de baja no ocupa sus km ni frena un límite; la marca no se saca ni se cambia", async () => {
    await expect(insertarTramo(0, 40, 9)).rejects.toMatchObject({ code: "23P01" });
    await expect(insertarLimite(50)).rejects.toMatchObject({ constraint: "tramo_cruza_limite" });
    const baja = await cambio("tramo/1", "baja-de-tramo");
    await darDeBaja(1, baja);
    await expect(darDeBaja(1, await cambio("tramo/1", "baja-de-tramo"))).rejects.toMatchObject({ code: "23001" });
    await expect(darDeBaja(1, null)).rejects.toMatchObject({ code: "23001" });
    await insertarLimite(50);
    const { rows } = await insertarTramo(0, 50, 1);
    await expect(insertarTramo(0, 40, 9)).rejects.toMatchObject({ code: "23P01" });
    // Una fila que no entra no puede decir que se superpone con uno que ya no vale, ni con el que ya no toca.
    for (const con of [1, rows[0].id]) {
      await expect(
        base.poolApp.query(
          `insert into red_ferroviaria.incorporaciones_del_listado (fila_id, superpuesta_con, cambio_id) values (3, $1, $2)`,
          [con, baja],
        ),
      ).rejects.toMatchObject({ constraint: "fila_sin_superposicion" });
    }
  });

  it("REQ-RED-007: un tramo dado de baja no se reabre con otra versión ni cambiando su vigencia", async () => {
    const otraVersion = (tramoId: number | string) =>
      base.poolApp.query(
        `insert into red_ferroviaria.tramos (tramo_id, cambio_id, linea, ramal, km_desde, km_hasta, origen_tipo,
           origen_linea, origen_pagina, origen_fila, vigente_desde)
         values ($1, $2, 'urquiza', 'uc', 500, 510, 'anexo-i', 'urquiza', 21, 1, '2026-05-01')`,
        [tramoId, 1],
      );
    const vigencia = (hasta: string, tramoId: number | string) =>
      base.poolApp.query("update red_ferroviaria.tramos set vigente_hasta = $1 where tramo_id = $2", [hasta, tramoId]);
    await expect(otraVersion(1)).rejects.toMatchObject({ code: "23001", constraint: "tramo_dado_de_baja" });
    await expect(vigencia("2026-05-01", 1)).rejects.toMatchObject({ code: "23001", constraint: "tramo_dado_de_baja" });
    // En uno que vale, las dos cosas se pueden.
    const { rows } = await insertarTramo(300, 310, 8);
    await vigencia("2026-05-01", rows[0].id);
    await otraVersion(rows[0].id);
  });

  it("REQ-RED-007: una fila corregida se compara como quedó", async () => {
    await base.poolApp.query(
      `insert into ${CORRECCIONES} (fila_id, ramal, km_desde, km_hasta, longitud_impresa, situacion, cambio_id)
       values (3, 'uc', 20, 45, 25, 'en-operacion', $1)`,
      [await cambio("fila-del-listado/3", "correccion-de-fila")],
    );
    const { rows } = await base.pool.query(
      "select id from red_ferroviaria.tramos where km_hasta = 50 and baja_cambio_id is null",
    );
    await base.poolApp.query(
      `insert into red_ferroviaria.incorporaciones_del_listado (fila_id, superpuesta_con, cambio_id) values (3, $1, 1)`,
      [rows[0].id],
    );
  });
});
