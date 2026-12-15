// La 0002 convierte lo que ya hubiera cargado con la 0001 (eje en el ramal, puntos fijos y estaciones sin vigencia) en
// versiones que rigen desde siempre, sin perder la calibración.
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
