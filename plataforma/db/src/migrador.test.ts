import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorDeMigracion, type FuenteDeMigraciones, huellaDe, migrar } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

let base: BaseDePrueba;
let temporal: string;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  temporal = await mkdtemp(path.join(tmpdir(), "crm-migrador-"));
});

afterAll(async () => {
  await base?.cerrar();
  if (temporal) await rm(temporal, { recursive: true, force: true });
});

/** Escribe una carpeta de migraciones de prueba y devuelve su fuente. */
async function fuente(esquema: string, archivos: Record<string, string>): Promise<FuenteDeMigraciones> {
  const carpeta = path.join(temporal, esquema);
  await mkdir(carpeta, { recursive: true });
  for (const [nombre, contenido] of Object.entries(archivos)) await writeFile(path.join(carpeta, nombre), contenido);
  return { esquema, carpeta };
}

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

async function registradas(...esquemas: string[]) {
  const { rows } = await base.pool.query<{ esquema: string; nombre: string; huella: string }>(
    "select esquema, nombre, huella from plataforma.migraciones where esquema = any($1) order by id",
    [esquemas],
  );
  return rows;
}

async function existeTabla(nombreCalificado: string) {
  const { rows } = await base.pool.query<{ existe: boolean }>("select to_regclass($1) is not null as existe", [
    nombreCalificado,
  ]);
  return rows[0]?.existe;
}

describe("migrador por esquema", () => {
  it("REQ-PLA-002: aplica migraciones de dos esquemas en orden y las registra en plataforma.migraciones con su huella", async () => {
    const ramales = "create table ramales (id text primary key, nombre text not null);\n";
    const cargar =
      "insert into ramales (id, nombre) values ('C', 'Ramal C');\nalter table ramales add column largo_km numeric;\n";
    const tramos =
      "create table tramos (id serial primary key, ramal text not null references alfa.ramales (id), km_inicio numeric not null);\n";
    const alfa = await fuente("alfa", { "0002-cargar-ramales.sql": cargar, "0001-crear-ramales.sql": ramales });
    const beta = await fuente("beta", { "0001-crear-tramos.sql": tramos });

    const aplicadas = await migrar(base.pool, [alfa, beta]);

    expect(aplicadas.map((m) => `${m.esquema}/${m.nombre}`)).toEqual([
      "alfa/0001-crear-ramales.sql",
      "alfa/0002-cargar-ramales.sql",
      "beta/0001-crear-tramos.sql",
    ]);
    expect(await registradas("alfa", "beta")).toEqual([
      { esquema: "alfa", nombre: "0001-crear-ramales.sql", huella: sha256(ramales) },
      { esquema: "alfa", nombre: "0002-cargar-ramales.sql", huella: sha256(cargar) },
      { esquema: "beta", nombre: "0001-crear-tramos.sql", huella: sha256(tramos) },
    ]);
    // Cada migración corre en su esquema: las tablas sin calificar no caen en public.
    expect(await existeTabla("alfa.ramales")).toBe(true);
    expect(await existeTabla("beta.tramos")).toBe(true);
    expect(await existeTabla("public.ramales")).toBe(false);
    const { rows } = await base.pool.query("select id, nombre, largo_km from alfa.ramales");
    expect(rows).toEqual([{ id: "C", nombre: "Ramal C", largo_km: null }]);
  });

  it("REQ-PLA-002: una segunda corrida no vuelve a aplicar lo ya registrado", async () => {
    const gamma = await fuente("gamma", { "0001-crear.sql": "create table cosas (id int primary key);" });
    expect(await migrar(base.pool, [gamma])).toHaveLength(1);

    expect(await migrar(base.pool, [gamma])).toEqual([]);
    expect(await registradas("gamma")).toHaveLength(1);
  });

  it("REQ-PLA-002: rechaza arrancar si una migración aplicada cambió de contenido y no aplica ninguna pendiente", async () => {
    const delta = await fuente("delta", { "0001-crear.sql": "create table cosas (id int primary key);" });
    await migrar(base.pool, [delta]);

    await fuente("delta", {
      "0001-crear.sql": "create table cosas (id int primary key, nombre text);",
      "0002-agregar.sql": "create table otras (id int primary key);",
    });

    const intento = migrar(base.pool, [delta]);
    await expect(intento).rejects.toBeInstanceOf(ErrorDeMigracion);
    await expect(intento).rejects.toThrow(/delta\/0001-crear\.sql.*cambió/);
    expect(await existeTabla("delta.otras")).toBe(false);
    expect(await registradas("delta")).toHaveLength(1);
  });

  it("REQ-PLA-002: rechaza arrancar si falta el archivo de una migración aplicada", async () => {
    const epsilon = await fuente("epsilon", { "0001-crear.sql": "create table cosas (id int primary key);" });
    await migrar(base.pool, [epsilon]);
    await unlink(path.join(epsilon.carpeta, "0001-crear.sql"));

    await expect(migrar(base.pool, [epsilon])).rejects.toThrow(/epsilon\/0001-crear\.sql.*no existe/);
  });

  it("REQ-PLA-002: una migración que falla se revierte entera y no queda registrada", async () => {
    const zeta = await fuente("zeta", {
      "0001-crear.sql": "create table cosas (id int primary key);",
      "0002-rota.sql": "create table a_medias (id int);\nselect 1 / 0;",
    });

    const intento = migrar(base.pool, [zeta]);
    await expect(intento).rejects.toBeInstanceOf(ErrorDeMigracion);
    await expect(intento).rejects.toThrow(/zeta\/0002-rota\.sql/);
    expect(await existeTabla("zeta.a_medias")).toBe(false);
    expect((await registradas("zeta")).map((m) => m.nombre)).toEqual(["0001-crear.sql"]);

    await fuente("zeta", { "0002-rota.sql": "create table a_medias (id int);" });
    expect((await migrar(base.pool, [zeta])).map((m) => m.nombre)).toEqual(["0002-rota.sql"]);
  });

  it("REQ-PLA-002: dos procesos que arrancan a la vez aplican cada migración una sola vez", async () => {
    const eta = await fuente("eta", {
      "0001-crear.sql": "create table cosas (id int primary key);",
      "0002-mas.sql": "create table mas (id int primary key);",
    });

    const [a, b] = await Promise.all([migrar(base.pool, [eta]), migrar(base.pool, [eta])]);

    expect(a.length + b.length).toBe(2);
    expect(await registradas("eta")).toHaveLength(2);
  });

  it("la huella no depende del fin de línea, así un checkout con CRLF no parece una migración alterada", async () => {
    expect(huellaDe("create table a ();\r\ncreate table b ();\r\n")).toBe(
      huellaDe("create table a ();\ncreate table b ();\n"),
    );
    const theta = await fuente("theta", { "0001-crear.sql": "create table a (id int);\ncreate table b (id int);\n" });
    await migrar(base.pool, [theta]);
    await fuente("theta", { "0001-crear.sql": "create table a (id int);\r\ncreate table b (id int);\r\n" });

    await expect(migrar(base.pool, [theta])).resolves.toEqual([]);
  });

  it("rechaza archivos que no siguen NNNN-descripcion.sql y esquemas con nombre inválido", async () => {
    const iota = await fuente("iota", { "crear.sql": "create table a (id int);" });
    await expect(migrar(base.pool, [iota])).rejects.toThrow(/crear\.sql/);

    const mal = { esquema: "Mal-Esquema", carpeta: iota.carpeta };
    await expect(migrar(base.pool, [mal])).rejects.toThrow(/Mal-Esquema/);
    await expect(migrar(base.pool, [{ esquema: "plataforma", carpeta: iota.carpeta }])).rejects.toThrow(/reservado/);
  });
});
