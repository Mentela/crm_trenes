// El esquema `bienes` contra una base efímera real (ADR 0006): un bien ni una versión se borran, una versión solo se
// cierra una vez, la empresa no cambia, la forma de la ubicación según el tipo también la sostiene la base y lo que ve
// la aplicación (crm_app) no incluye borrar.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesBienes } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const id = (n: number) => `bie_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const bien = (n: number, empresa = "concesionaria") =>
  base.pool.query(
    `insert into bienes.bienes (id, empresa_id, linea, ramal, registrado_por, registrado_en, actualizado_en)
     values ($1, $2, 'belgrano', 'c3', 'usuario:u', now(), now())`,
    [id(n), empresa],
  );

type Version = {
  bien: number;
  numero?: number;
  empresa?: string;
  tipo?: string;
  ramal?: string | null;
  km?: number | null;
  lat?: number | null;
  lon?: number | null;
  desde?: string;
  hasta?: string | null;
};

const version = (v: Version) =>
  base.pool.query(
    `insert into bienes.versiones_bien
       (bien_id, numero, empresa_id, clase, linea, tipo, descripcion, ramal, km, lat, lon, autor, vigente_desde,
        vigente_hasta)
     values ($1, $2, $3, 'transferido', 'belgrano', $4, 'Un bien', $5, $6, $7, $8, 'usuario:u', $9, $10)`,
    [
      id(v.bien),
      v.numero ?? 1,
      v.empresa ?? "concesionaria",
      v.tipo ?? "via",
      v.ramal === undefined ? "c3" : v.ramal,
      v.km === undefined ? 10 : v.km,
      v.lat ?? null,
      v.lon ?? null,
      v.desde ?? "2027-03-01T12:00:00Z",
      v.hasta ?? null,
    ],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "bienes"].includes(f.esquema));
  await base.migrar(fuentes);
  await bien(1);
  await version({ bien: 1 });
});

afterAll(() => base?.cerrar());

describe("esquema bienes", () => {
  it("la API y el worker descubren las migraciones del módulo, después de las de red", async () => {
    const fuentes = await descubrirFuentes(raiz);
    expect(fuentes).toContainEqual(fuenteDeMigracionesBienes);
    const esquemas = fuentes.map((f) => f.esquema);
    expect(esquemas.indexOf("red")).toBeLessThan(esquemas.indexOf("bienes"));
  });

  it("REQ-BIE-001: la base rechaza el DELETE y el TRUNCATE de un bien y de sus versiones", async () => {
    for (const tabla of ["bienes", "versiones_bien"]) {
      await expect(base.pool.query(`delete from bienes.${tabla}`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("no admite DELETE"),
      });
      await expect(base.pool.query(`truncate bienes.${tabla} cascade`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("no admite TRUNCATE"),
      });
    }
  });

  it("REQ-BIE-001: la aplicación lee, agrega y edita, pero ni siquiera tiene permiso de borrar", async () => {
    await expect(base.poolApp.query("delete from bienes.versiones_bien")).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("delete from bienes.bienes")).rejects.toMatchObject({ code: "42501" });
    const { rows } = await base.poolApp.query("select numero from bienes.versiones_bien where bien_id = $1", [id(1)]);
    expect(rows).toEqual([{ numero: 1 }]);
  });

  it("REQ-BIE-001: una versión no se modifica; solo se cierra una vez, y no antes de empezar", async () => {
    await bien(2);
    await version({ bien: 2 });
    await expect(
      base.pool.query("update bienes.versiones_bien set descripcion = 'Otro' where bien_id = $1", [id(2)]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("una versión no cambia") });
    await expect(
      base.pool.query("update bienes.versiones_bien set vigente_hasta = '2027-02-01T00:00:00Z' where bien_id = $1", [
        id(2),
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(
      "update bienes.versiones_bien set vigente_hasta = '2027-04-01T00:00:00Z' where bien_id = $1",
      [id(2)],
    );
    await expect(
      base.pool.query("update bienes.versiones_bien set vigente_hasta = '2027-05-01T00:00:00Z' where bien_id = $1", [
        id(2),
      ]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("ya está cerrada") });
  });

  it("REQ-BIE-001: un bien tiene una sola versión vigente y no repite un número", async () => {
    await expect(version({ bien: 1, numero: 2 })).rejects.toMatchObject({ code: "23505" });
    await expect(version({ bien: 1, numero: 1, hasta: "2028-01-01T00:00:00Z" })).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("la empresa de un bien no cambia, y cada versión repite la de su bien", async () => {
    await expect(
      base.pool.query("update bienes.bienes set empresa_id = 'otra' where id = $1", [id(1)]),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no cambian") });
    await bien(3);
    await expect(version({ bien: 3, empresa: "otra" })).rejects.toMatchObject({ code: "23503" });
  });

  it("REQ-BIE-001: la base exige la ubicación según el tipo aunque el código fallara", async () => {
    await bien(4);
    // Una vía sin ramal ni km, o con coordenadas; un ramal sin km.
    await expect(version({ bien: 4, ramal: null, km: null })).rejects.toMatchObject({ code: "23514" });
    await expect(version({ bien: 4, lat: -26.8, lon: -65.2 })).rejects.toMatchObject({ code: "23514" });
    await expect(version({ bien: 4, km: null })).rejects.toMatchObject({ code: "23514" });
    // Un vehículo con ramal; un inmueble sin ubicación; una coordenada sin la otra.
    await expect(version({ bien: 4, tipo: "vehiculo" })).rejects.toMatchObject({ code: "23514" });
    await expect(version({ bien: 4, tipo: "inmueble", ramal: null, km: null })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(version({ bien: 4, tipo: "inmueble", ramal: null, km: null, lat: -26.8 })).rejects.toMatchObject({
      code: "23514",
    });
    // Un vehículo por línea y un inmueble por coordenadas entran.
    await version({ bien: 4, tipo: "vehiculo", ramal: null, km: null });
    await bien(5);
    await version({ bien: 5, tipo: "inmueble", ramal: null, km: null, lat: -26.8, lon: -65.2 });
  });

  it("cada tabla lleva su empresa, línea y ramal, con índice por el alcance", async () => {
    const { rows } = await base.pool.query(
      `select indexname, indexdef from pg_indexes
        where schemaname = 'bienes' and indexname like '%_por_alcance' order by indexname`,
    );
    expect(rows.map((r) => r.indexname)).toEqual(["bienes_por_alcance", "versiones_bien_por_alcance"]);
    for (const r of rows) expect(r.indexdef).toContain("(empresa_id, linea, ramal)");
    const { rows: columnas } = await base.pool.query(
      `select table_name, column_name, is_nullable from information_schema.columns
        where table_schema = 'bienes' and column_name in ('empresa_id', 'linea', 'ramal')
        order by table_name, column_name`,
    );
    expect(columnas).toEqual([
      { table_name: "bienes", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "bienes", column_name: "linea", is_nullable: "NO" },
      { table_name: "bienes", column_name: "ramal", is_nullable: "YES" },
      { table_name: "versiones_bien", column_name: "empresa_id", is_nullable: "NO" },
      { table_name: "versiones_bien", column_name: "linea", is_nullable: "NO" },
      { table_name: "versiones_bien", column_name: "ramal", is_nullable: "YES" },
    ]);
  });
});
