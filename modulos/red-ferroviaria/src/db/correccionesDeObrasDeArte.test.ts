// La tabla `red_ferroviaria.correcciones_de_obras_de_arte` (migración 0025, T1-482) contra una base efímera real que ya
// tenía obras de arte cargadas.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const TABLA = "red_ferroviaria.correcciones_de_obras_de_arte";

let base: BaseDePrueba;
let antes: unknown[];
const agregar = (campo: string, anterior: string | null, valor: string | null, caso = "mal-cargado") =>
  base.poolApp.query(
    `insert into ${TABLA} (obra_de_arte_id, campo, caso, anterior, valor, vigente_desde, cambio_id)
     values (1, $1, $2, $3, $4, '2026-01-01', 1)`,
    [campo, caso, anterior, valor],
  );
const cargadas = async () =>
  (
    await base.pool.query(
      `select to_jsonb(o) as obra, (select jsonb_agg(c) from red_ferroviaria.calificaciones_de_obras_de_arte c
                                     where c.obra_de_arte_id = o.id) as calificaciones
         from red_ferroviaria.obras_de_arte o order by id`,
    )
  ).rows;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0024" } : f)));
  await base.pool.query("insert into red.lineas (codigo, nombre) values ('urquiza', 'Urquiza')");
  await base.pool.query("insert into red.ramales (id, linea, nombre) values ('uc', 'urquiza', 'UC')");
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
     values ('urquiza', 'obras-de-arte', 'oda.csv', repeat('a', 64), '2026-01-01', '{}', 'usuario:x') returning id`,
  );
  await base.pool.query(
    `insert into red_ferroviaria.obras_de_arte (linea, ramal, km, tipo, tablero, estados, alcance, sin_dato,
       vigente_desde, archivo, pagina, fila, texto, datos, importacion_id)
     values ('urquiza', 'uc', 250.3, 'puente-metalico', 'abierto', '{}', 'concesion', '{}', '2026-01-01', 'oda.csv', 30,
             1, 'fila', '{}', $1)`,
    [rows[0].id],
  );
  antes = await cargadas();
  await base.migrar(fuentes);
  await agregar("km", "250.300", "250.700");
});
afterAll(() => base?.cerrar());

describe("correcciones_de_obras_de_arte", () => {
  it("REQ-RED-017: la migración no toca las obras de arte ya cargadas", async () => {
    expect(antes).toHaveLength(1);
    expect(await cargadas()).toEqual(antes);
  });

  it("REQ-RED-033: no se borra, no se vacía y no se cambia, tampoco como dueño de la base", async () => {
    for (const orden of [`delete from ${TABLA}`, `truncate ${TABLA}`, `update ${TABLA} set valor = '1.000'`]) {
      await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(orden), orden).rejects.toThrow(/no admite|no se pisa/);
    }
    const { rows } = await base.pool.query(`select campo, anterior, valor from ${TABLA}`);
    expect(rows).toEqual([{ campo: "km", anterior: "250.300", valor: "250.700" }]);
  });

  it("REQ-RED-017: solo admite un valor distinto y de los que admite la obra de arte", async () => {
    for (const [campo, anterior, valor, caso] of [
      ["km", "250.300", "250.300"],
      ["km", "250.300", "250,7"],
      ["km", "250.300", null],
      ["tipo", "alcantarilla", "acueducto"],
      ["tablero", "abierto", "a medias"],
      ["longitud", null, "0.000"],
      ["luz", "20.000", "20"],
      ["material", "Acero", " "],
      ["material", null, null],
      ["provincia", "AR-E", "Entre Ríos"],
      ["estado.general", "B", "XX"],
      ["estado.vigas", "B", "R"],
      ["ramal", "uc", "u2"],
      ["material", "Acero", null, "cambio"],
      ["km", "250.300", "251.000", "otro"],
    ] as [string, string | null, string | null, string?][]) {
      await expect(agregar(campo, anterior, valor, caso), `${campo} ${valor}`).rejects.toMatchObject({ code: "23514" });
    }
    await agregar("estado.general", "B", "R EA");
    await agregar("material", "Acero", null);
  });

  it("REQ-RED-033: ninguna columna queda afuera de la exportación del concedente", async () => {
    const { rows } = await base.pool.query(
      `select a.attname from pg_attribute a where a.attrelid = '${TABLA}'::regclass and a.attnum > 0
          and coalesce(col_description(a.attrelid, a.attnum), '') ~* '^(reservado|credencial)'`,
    );
    expect(rows).toEqual([]);
  });
});
