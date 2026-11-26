import { type Kysely, migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type EsquemaRed, enTramo, fuenteDeMigracionesRed, lineaWgs84, tramoEntre } from "./index.ts";

// Un módulo guarda sus elementos (pasos a nivel, obras de arte, sucesos) por ramal y km, en su propio esquema.
type Esquema = EsquemaRed & { "prueba.elementos": { id: string; ramal: string; km: string } };

let base: BaseDePrueba<Esquema>;
let db: Kysely<Esquema>;

const ELEMENTOS = 5_000;

beforeAll(async () => {
  base = await crearBaseDePrueba<Esquema>();
  db = base.db;
  await migrar(base.pool, [fuenteDeMigracionesRed]);
  await db.insertInto("red.lineas").values({ codigo: "prueba", nombre: "Línea de prueba" }).execute();
  await db
    .insertInto("red.ramales")
    .values([
      {
        id: "A",
        linea: "prueba",
        nombre: "Ramal A",
        eje: lineaWgs84([
          [-60, -30],
          [-60, -31],
        ]),
      },
      {
        id: "B",
        linea: "prueba",
        nombre: "Ramal B",
        eje: lineaWgs84([
          [-61, -30],
          [-61, -31],
        ]),
      },
    ])
    .execute();
  // Puntos fijos cada 500 m (técnico 25.2.14.2) a lo largo de los ~110 km de cada eje.
  await sql`
    insert into red.puntos_fijos (ramal, km, ubicacion)
    select r.id, d / 1000.0, ST_Project(ST_StartPoint(r.eje)::geography, d, pi())::geometry
    from red.ramales r, generate_series(0, 110000, 500) d`.execute(db);
  // 5.000 estaciones de la red y 5.000 elementos de un módulo, repartidos entre los dos ramales.
  await sql`
    insert into red.estaciones (ramal, nombre, km)
    select case when i % 2 = 0 then 'A' else 'B' end, 'Estación ' || i, (i * 0.022)::numeric(10, 3)
    from generate_series(1, ${ELEMENTOS}::int) i`.execute(db);
  await base.pool.query(`
    create schema prueba;
    create table prueba.elementos (
      id bigint generated always as identity primary key,
      ramal text not null references red.ramales (id),
      km numeric(10, 3) not null
    );
    create index on prueba.elementos (ramal, km);`);
  await sql`
    insert into prueba.elementos (ramal, km)
    select case when i % 2 = 0 then 'A' else 'B' end, (i * 0.0217)::numeric(10, 3)
    from generate_series(1, ${ELEMENTOS}::int) i`.execute(db);
  await sql`analyze`.execute(db);
});

afterAll(async () => {
  await base?.cerrar();
});

describe("consulta de un tramo con la red cargada", () => {
  it(`REQ-PLA-007: trae el tramo entre dos km y sus elementos en < 300 ms con ${ELEMENTOS} elementos sembrados`, async () => {
    const inicio = performance.now();
    const tramo = await tramoEntre(db, "A", 20, 80);
    const elementos = await db
      .selectFrom("prueba.elementos")
      .select(["id", "km"])
      .where(enTramo(tramo))
      .orderBy("km")
      .execute();
    const milisegundos = performance.now() - inicio;

    expect(milisegundos).toBeLessThan(300);
    // Estaciones de A: km = i × 0,022 con i par → entre 20 y 80 hay i = 910, 912, …, 3636.
    expect(tramo.estaciones).toHaveLength(1_364);
    expect(tramo.estaciones.every((e) => e.km >= 20 && e.km <= 80)).toBe(true);
    // Elementos de A: km = i × 0,0217 con i par → i = 922, 924, …, 3686 (km 20,0074 a 79,9862).
    expect(elementos).toHaveLength(1_383);
    expect(elementos.every((e) => Number(e.km) >= 20 && Number(e.km) <= 80)).toBe(true);
  });

  it("enTramo filtra por ramal y por km, incluyendo los extremos, con otros nombres de columna", async () => {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from prueba.elementos e
      where ${enTramo({ ramal: "B", kmDesde: 0.022, kmHasta: 0.065 }, { ramal: "e.ramal", km: "e.km" })}`.execute(db);
    // B tiene los i impares; con km redondeado al metro: 1 (km 0,022), 3 (km 0,065) y 5 (km 0,109).
    expect(rows[0]?.n).toBe(2);
  });
});
