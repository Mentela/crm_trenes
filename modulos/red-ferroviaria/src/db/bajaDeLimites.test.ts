// La migración 0026 (T1-433) contra una base efímera real que ya tenía límites, tramos, estaciones, pasos a nivel, obras
// de arte y filas del listado de ramales.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const INCORPORACIONES = "red_ferroviaria.incorporaciones_del_listado";
const TABLAS = [
  "red_ferroviaria.limites",
  "red_ferroviaria.tramos",
  "red.estaciones",
  "red_ferroviaria.puntos_de_la_red",
  "red_ferroviaria.pasos_a_nivel",
  "red_ferroviaria.obras_de_arte",
  "red_ferroviaria.tramos_del_listado",
];

let base: BaseDePrueba;
let antes: Record<string, unknown[]>;
/** Cada fila de cada tabla, sin la columna nueva. */
const cargado = async () => {
  const todo: Record<string, unknown[]> = {};
  for (const tabla of TABLAS) {
    const { rows } = await base.pool.query(
      `select to_jsonb(t) - 'baja_cambio_id' as fila from ${tabla} t order by t.id`,
    );
    todo[tabla] = rows;
  }
  return todo;
};
const cambio = async (
  limite: number,
  { tipo = "baja-de-limite", fundamento = "Mal cargado" as string | null } = {},
) => {
  const { rows } = await base.poolApp.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
     values ($1, $2, '2026-01-01', $3, $4, $5, 'usuario:x', $6) returning id`,
    [
      `limite/${limite}`,
      tipo,
      fundamento ? null : "Nota 1",
      fundamento ? null : "2026-01-01",
      fundamento,
      fundamento !== null,
    ],
  );
  return rows[0].id as string;
};
const darDeBaja = (limite: number, cambioId: string | null) =>
  base.poolApp.query("update red_ferroviaria.limites set baja_cambio_id = $2 where id = $1", [limite, cambioId]);
const insertarLimite = (km: number, bajaId: string | null = null) =>
  base.poolApp.query(
    `insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde, baja_cambio_id)
     values ('urquiza', 'uc', $1, 'empalme', 'C62', '2026-01-01', $2) returning id`,
    [km, bajaId],
  );
const insertarTramo = (desde: number, hasta: number, fila: number) =>
  base.poolApp.query(
    `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
       origen_fila, vigente_desde) values ('urquiza', 'uc', $1, $2, 'anexo-i', 'urquiza', 21, $3, '2026-01-01') returning id`,
    [desde, hasta, fila],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0025" } : f)));
  await base.pool.query(`
    insert into red.lineas (codigo, nombre) values ('urquiza', 'Urquiza');
    insert into red.ramales (id, linea, nombre) values ('uc', 'urquiza', 'UC');
    insert into red.estaciones (ramal, nombre) values ('uc', 'Apóstoles');
    insert into red_ferroviaria.puntos_de_la_red (estacion_id, tipo, linea, ramal, fuente, actor)
      select id, 'estacion', 'urquiza', 'uc', 'PBCP', 'usuario:x' from red.estaciones;
    insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde)
      values ('urquiza', 'uc', 100, 'fin-de-concesion', 'C62', '2026-01-01');
    insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
      origen_fila, vigente_desde) values ('urquiza', 'uc', 0, 100, 'anexo-i', 'urquiza', 21, 1, '2026-01-01');
    insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values ('urquiza', 'ramales', 'r.csv', repeat('a', 64), '2026-01-01', '{}', 'usuario:x');
    insert into red_ferroviaria.tramos_del_listado (linea, ramal, codigo_de_ramal, km_desde, km_hasta, longitud,
        longitud_impresa, situacion, alcance, tramo_id, archivo, pagina, fila, texto, importacion_id)
      values ('urquiza', 'uc', 'UC', 0, 100, 100, 100, 'en-operacion', 'concesion', 1, 'r.csv', 21, 1, 'x', 1),
             ('urquiza', 'uc', 'UC', 100, 200, 100, 100, 'en-operacion', 'fuera-de-la-concesion', null, 'r.csv', 21, 2, 'x', 1);
    insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, tipo, caracter, sin_dato, archivo, pagina,
        fila, texto, datos, importacion_id)
      values ('urquiza', 'uc', 50, 'vehicular', 'publico', '{"denominacion": "", "provincia": ""}', 'p.csv',
              40, 1, 'x', '{}', 1);
    insert into red_ferroviaria.obras_de_arte (linea, ramal, km, tipo, tablero, estados, alcance, sin_dato, vigente_desde,
        archivo, pagina, fila, texto, datos, importacion_id)
      values ('urquiza', 'uc', 150, 'puente-metalico', 'abierto', '{}', 'fuera-de-la-concesion', '{}', '2026-01-01',
              'o.csv', 30, 1, 'x', '{}', 1);`);
  antes = await cargado();
  await base.migrar(fuentes);
});
afterAll(() => base?.cerrar());

describe("0026-baja-de-limites-mal-cargados", () => {
  it("REQ-RED-007: no toca nada de lo ya cargado y deja todos los límites valiendo", async () => {
    for (const tabla of TABLAS) expect(antes[tabla], tabla).not.toEqual([]);
    expect(await cargado()).toEqual(antes);
    const { rows } = await base.pool.query("select baja_cambio_id from red_ferroviaria.limites");
    expect(rows).toEqual([{ baja_cambio_id: null }]);
  });

  it("REQ-RED-007: la tabla nueva es del dueño del esquema, `crm_app` solo lee y agrega, y las columnas tienen comentario", async () => {
    const { rows } = await base.pool.query(`
      select pg_get_userbyid(n.relowner) = pg_get_userbyid(l.relowner) as mismo_dueno,
             has_table_privilege('crm_app', n.oid, 'select, insert') as lee_y_agrega,
             has_table_privilege('crm_app', n.oid, 'update') or has_table_privilege('crm_app', n.oid, 'delete')
               or has_table_privilege('crm_app', n.oid, 'truncate') as cambia,
             (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
               where a.attrelid = n.oid and a.attnum > 0 and col_description(n.oid, a.attnum) is not null) as comentadas,
             (select col_description(l.oid, a.attnum) from pg_attribute a
               where a.attrelid = l.oid and a.attname = 'baja_cambio_id') as de_la_baja
        from pg_class n, pg_class l
       where n.oid = '${INCORPORACIONES}'::regclass and l.oid = 'red_ferroviaria.limites'::regclass`);
    expect(rows[0]).toEqual({
      mismo_dueno: true,
      lee_y_agrega: true,
      cambia: false,
      comentadas: ["fila_id", "tramo_id", "superpuesta_con", "cambio_id"],
      de_la_baja: expect.stringContaining("mal cargado"),
    });
  });

  it("REQ-RED-033: la baja pide su cambio con motivo, y un límite no nace dado de baja", async () => {
    await expect(darDeBaja(1, "999")).rejects.toMatchObject({ constraint: "baja_de_limite_sin_motivo" });
    for (const otro of [cambio(1, { tipo: "progresivas" }), cambio(1, { fundamento: null }), cambio(2)]) {
      await expect(darDeBaja(1, await otro)).rejects.toMatchObject({ constraint: "baja_de_limite_sin_motivo" });
    }
    await expect(insertarLimite(300, "1")).rejects.toMatchObject({ constraint: "limite_nuevo_dado_de_baja" });
  });

  it("REQ-RED-007: dado de baja no frena un tramo ni ocupa su punto; la marca no se saca ni se cambia", async () => {
    await expect(insertarTramo(90, 200, 9)).rejects.toMatchObject({ constraint: "tramo_cruza_limite" });
    await expect(insertarLimite(100)).rejects.toMatchObject({ code: "23P01" });
    await darDeBaja(1, await cambio(1));
    await expect(darDeBaja(1, await cambio(1))).rejects.toMatchObject({ code: "23001" });
    await expect(darDeBaja(1, null)).rejects.toMatchObject({ code: "23001" });
    await expect(base.pool.query("update red_ferroviaria.limites set km = 1")).rejects.toMatchObject({ code: "23001" });

    const { rows } = await insertarTramo(100, 200, 2);
    await insertarLimite(100);
    await expect(insertarLimite(100)).rejects.toMatchObject({ code: "23P01" });
    const incorporar = (fila: number, tramo: string | number) =>
      base.poolApp.query(`insert into ${INCORPORACIONES} (fila_id, tramo_id, cambio_id) values ($1, $2, 1)`, [
        fila,
        tramo,
      ]);
    // Una fila que ya era de la concesión, o un tramo que no sale de la fila.
    for (const [fila, tramo] of [
      [1, 1],
      [2, 1],
      [2, 999],
    ] as const) {
      await expect(incorporar(fila, tramo)).rejects.toMatchObject({ constraint: "incorporacion_de_otra_fila" });
    }
    // La que no entró dice con qué tramo se superpone, y tiene que ser cierto. No puede haber entrado y no.
    const sinEntrar = (fila: number, con: string | number, tramo: string | null = null) =>
      base.poolApp.query(
        `insert into ${INCORPORACIONES} (fila_id, tramo_id, superpuesta_con, cambio_id) values ($1, $2, $3, 1)`,
        [fila, tramo, con],
      );
    for (const [fila, con] of [
      [1, 1],
      [2, 1],
      [2, 999],
    ] as const) {
      await expect(sinEntrar(fila, con)).rejects.toMatchObject({ constraint: "fila_sin_superposicion" });
    }
    await expect(sinEntrar(2, rows[0].id, rows[0].id)).rejects.toMatchObject({
      constraint: "incorporaciones_del_listado_entra_o_no",
    });
    await expect(
      base.poolApp.query(`insert into ${INCORPORACIONES} (fila_id, cambio_id) values (2, 1)`),
    ).rejects.toMatchObject({ code: "23514" });
    const prueba = await base.poolApp.connect();
    try {
      await prueba.query("begin");
      await prueba.query(`insert into ${INCORPORACIONES} (fila_id, superpuesta_con, cambio_id) values (2, $1, 1)`, [
        rows[0].id,
      ]);
      await prueba.query("rollback");
    } finally {
      prueba.release();
    }
    await incorporar(2, rows[0].id);
    await expect(incorporar(2, rows[0].id)).rejects.toMatchObject({ code: "23505" });
    for (const orden of [`delete from ${INCORPORACIONES}`, `truncate ${INCORPORACIONES}`]) {
      await expect(base.pool.query(orden), orden).rejects.toMatchObject({ code: "42501" });
    }
    await expect(base.pool.query(`update ${INCORPORACIONES} set tramo_id = 1`)).rejects.toMatchObject({
      code: "23001",
    });
  });

  it("REQ-RED-007: un tramo puede cruzar el km de un límite dado de baja", async () => {
    const { rows } = await insertarLimite(400);
    await expect(insertarTramo(350, 450, 7)).rejects.toMatchObject({ constraint: "tramo_cruza_limite" });
    await darDeBaja(rows[0].id, await cambio(rows[0].id));
    await insertarTramo(350, 450, 7);
  });

  it("REQ-RED-007: ninguna columna nueva queda afuera de la exportación del concedente", async () => {
    const { rows } = await base.pool.query(
      `select a.attname from pg_attribute a
        where a.attrelid in ('${INCORPORACIONES}'::regclass, 'red_ferroviaria.limites'::regclass) and a.attnum > 0
          and coalesce(col_description(a.attrelid, a.attnum), '') ~* '^(reservado|credencial)'`,
    );
    expect(rows).toEqual([]);
  });
});
