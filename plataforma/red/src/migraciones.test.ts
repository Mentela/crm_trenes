// La 0002 convierte lo que ya hubiera cargado con la 0001 (eje en el ramal, puntos fijos y estaciones sin vigencia) en
// versiones que rigen desde siempre, sin perder la calibración. La 0006 agrega el nombre liberado, y la 0007 la marca
// de un km mal cargado, sin tocar ninguna fila.
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { migrar, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import { kmACoordenada, tramoEntre } from "./ubicacion.ts";

let base: BaseDePrueba;
let soloLaPrimera: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  soloLaPrimera = await mkdtemp(path.join(tmpdir(), "red-0001-"));
  const primera = "0001-lineas-ramales-estaciones.sql";
  await copyFile(path.join(fuenteDeMigracionesRed.carpeta, primera), path.join(soloLaPrimera, primera));
});

afterAll(async () => {
  await base?.cerrar();
  if (soloLaPrimera) await rm(soloLaPrimera, { recursive: true, force: true });
});

describe("migración 0002 sobre datos de la 0001", () => {
  it("REQ-RED-033: lo cargado antes de la vigencia rige desde siempre y se sigue ubicando igual", async () => {
    await migrar(base.pool, [{ esquema: "red", carpeta: soloLaPrimera }]);
    await sql`
      insert into red.lineas (codigo, nombre) values ('vieja', 'Línea vieja');
      insert into red.ramales (id, linea, nombre, eje)
        values ('viejo', 'vieja', 'Ramal viejo',
                public.st_setsrid(public.st_makeline(public.st_makepoint(-60, -32), public.st_makepoint(-60, -31.9)), 4326));
      insert into red.puntos_fijos (ramal, km, ubicacion) values
        ('viejo', 10, public.st_setsrid(public.st_makepoint(-60, -32), 4326)),
        ('viejo', 20, public.st_setsrid(public.st_makepoint(-60, -31.9), 4326));
      insert into red.estaciones (ramal, nombre, km) values ('viejo', 'Vieja', 15);`.execute(base.db);

    // Tope en la 0002: lo que se prueba es esa migración; las siguientes (0003, permisos de crm_app) no cambian datos.
    const aplicadas = await migrar(base.pool, [fuenteDeMigracionesRed], { hasta: { red: "0002" } });
    expect(aplicadas.map((m) => m.nombre)).toEqual(["0002-eje-opcional-y-vigencia.sql"]);
    // Las lecturas de hoy piden el esquema de hoy: `tramoEntre` mira el nombre liberado (0006).
    await migrar(base.pool, [fuenteDeMigracionesRed]);

    const medio = await kmACoordenada(base.db, { ramal: "viejo", km: 15, fecha: "1990-01-01" });
    expect(medio).toMatchObject({
      sinEje: false,
      wgs84: { lon: expect.closeTo(-60, 6), lat: expect.closeTo(-31.95, 3) },
    });
    const tramo = await tramoEntre(base.db, { ramal: "viejo", kmDesde: 10, kmHasta: 20, fecha: "2030-01-01" });
    expect(tramo.estaciones).toMatchObject([{ nombre: "Vieja", km: 15 }]);
    const { rows } = await sql<{ desde: string }>`
      select vigente_desde::text as desde from red.ejes
      union all select vigente_desde::text from red.puntos_fijos
      union all select vigente_desde::text from red.km_de_estaciones`.execute(base.db);
    expect(rows.map((r) => r.desde)).toEqual(["-infinity", "-infinity", "-infinity", "-infinity"]);
  });
});

describe("migración 0006 con estaciones ya cargadas", () => {
  let cargada: BaseDePrueba;
  beforeAll(async () => {
    cargada = await crearBaseDePrueba();
  });
  afterAll(async () => {
    await cargada?.cerrar();
  });

  it("REQ-RED-012: no cambia ni reescribe ninguna fila, y ningún nombre queda libre solo por migrar", async () => {
    await migrar(cargada.pool, [fuenteDeMigracionesRed], { hasta: { red: "0005" } });
    await sql`
      insert into red.lineas (codigo, nombre) values ('l', 'Línea');
      insert into red.ramales (id, linea, nombre) values ('r1', 'l', 'Uno'), ('r2', 'l', 'Dos');
      insert into red.estaciones (ramal, nombre) values ('r1', 'Federal'), ('r1', 'Vecina'), ('r2', 'Federal');
      insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde)
        select id, ramal, id, '2020-01-01' from red.estaciones;`.execute(cargada.db);
    // `xmin` y `ctid` cambian si la fila se vuelve a escribir.
    const foto = async () =>
      (
        await cargada.pool.query(
          `select e.xmin::text, e.ctid::text, e.id, e.ramal, e.nombre, k.xmin::text as km_xmin, k.km
             from red.estaciones e join red.km_de_estaciones k on k.estacion = e.id order by e.id`,
        )
      ).rows;
    const antes = await foto();
    expect(antes).toHaveLength(3);

    const aplicadas = await migrar(cargada.pool, [fuenteDeMigracionesRed], { hasta: { red: "0006" } });
    expect(aplicadas.map((m) => m.nombre)).toEqual(["0006-liberar-el-nombre-de-una-estacion.sql"]);
    expect(await foto()).toEqual(antes);
    const { rows } = await sql`select 1 from red.estaciones where nombre_liberado`.execute(cargada.db);
    expect(rows).toEqual([]);
    await expect(
      cargada.pool.query("insert into red.estaciones (ramal, nombre) values ('r1', 'Federal')"),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("migración 0007 sobre estaciones ya cargadas", () => {
  let cargada: BaseDePrueba;
  beforeAll(async () => {
    cargada = await crearBaseDePrueba();
  });
  afterAll(async () => {
    await cargada?.cerrar();
  });

  it("REQ-RED-012: no reescribe ni marca ninguna versión, y quien leía red.km_de_estaciones lee lo mismo que antes", async () => {
    await migrar(cargada.pool, [fuenteDeMigracionesRed], { hasta: { red: "0006" } });
    await sql`
      insert into red.lineas (codigo, nombre) values ('l', 'Línea');
      insert into red.ramales (id, linea, nombre) values ('r1', 'l', 'Uno');
      insert into red.estaciones (ramal, nombre) values ('r1', 'Federal'), ('r1', 'Vecina');
      insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde, vigente_hasta)
        select id, ramal, id, '-infinity'::date, '2020-01-01'::date from red.estaciones
        union all select id, ramal, id + 10, '2020-01-01'::date, null::date from red.estaciones;`.execute(cargada.db);
    // `xmin` y `ctid` cambian si la fila se vuelve a escribir.
    const fisicas = async (tabla: string) =>
      (await cargada.pool.query(`select id, xmin::text, ctid::text from red.${tabla} order by id`)).rows;
    const leidas = async () => (await cargada.pool.query("select * from red.km_de_estaciones order by id")).rows;
    const [antesFisicas, antesLeidas] = [await fisicas("km_de_estaciones"), await leidas()];
    expect(antesLeidas).toHaveLength(4);

    const aplicadas = await migrar(cargada.pool, [fuenteDeMigracionesRed], { hasta: { red: "0007" } });
    expect(aplicadas.map((m) => m.nombre)).toEqual(["0007-km-de-estacion-mal-cargado.sql"]);
    expect(await fisicas("versiones_de_km_de_estaciones")).toEqual(antesFisicas);
    expect(await leidas()).toEqual(antesLeidas);
    // Dos versiones que valen siguen sin poder regir el mismo día.
    await expect(
      cargada.pool.query(
        "insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde) select id, ramal, 5, '2021-01-01' from red.estaciones",
      ),
    ).rejects.toMatchObject({ code: "23P01" });
  });
});
