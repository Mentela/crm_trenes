// `migracionesPendientes`: el worker y la API, con la credencial de la aplicación (ADR 0011), solo preguntan si la base
// está al día; migrar es del despliegue con la credencial del migrador.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migracionesPendientes } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

let raiz: string;
const bases: BaseDePrueba[] = [];

async function migracion(carpeta: string, archivo: string, sql: string) {
  const dir = path.join(raiz, carpeta, "db", "migraciones");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, archivo), sql);
}

async function base() {
  const nueva = await crearBaseDePrueba();
  bases.push(nueva);
  return nueva;
}

beforeAll(async () => {
  raiz = await mkdtemp(path.join(tmpdir(), "crm-pendientes-"));
  for (const [carpeta, nombre] of [
    ["plataforma/red", "@crm/red"],
    ["modulos/sucesos", "@crm/sucesos"],
  ] as const) {
    await mkdir(path.join(raiz, carpeta), { recursive: true });
    await writeFile(path.join(raiz, carpeta, "package.json"), JSON.stringify({ name: nombre }));
  }
  await migracion("plataforma/red", "0001-ramales.sql", "create table ramales (id text primary key);");
  await migracion("modulos/sucesos", "0001-sucesos.sql", "create table sucesos (id text primary key);");
});

afterAll(async () => {
  await Promise.all(bases.map((b) => b.cerrar()));
  if (raiz) await rm(raiz, { recursive: true, force: true });
});

describe("migraciones pendientes", () => {
  it("REQ-PLA-002: una base al día no tiene pendientes, y la aplicación lo puede consultar sin migrar", async () => {
    const alDia = await base();
    await alDia.migrar(raiz);

    expect(await migracionesPendientes(alDia.poolApp, raiz)).toEqual([]);
  });

  it("REQ-PLA-002: devuelve la migración que falta sin aplicarla", async () => {
    const atrasada = await base();
    await atrasada.migrar(raiz);
    await migracion("modulos/sucesos", "0002-km.sql", "alter table sucesos add column km numeric;");
    try {
      const pendientes = await migracionesPendientes(atrasada.poolApp, raiz);

      expect(pendientes.map((m) => `${m.esquema}/${m.nombre}`)).toEqual(["sucesos/0002-km.sql"]);
      expect(pendientes[0]?.huella).toMatch(/^[0-9a-f]{64}$/);
      const { rows } = await atrasada.pool.query(
        "select count(*)::int as columnas from information_schema.columns where table_schema = 'sucesos' and column_name = 'km'",
      );
      expect(rows[0]?.columnas).toBe(0);
    } finally {
      await rm(path.join(raiz, "modulos", "sucesos", "db", "migraciones", "0002-km.sql"));
    }
  });

  it("en una base que nunca se migró, todas están pendientes y no crea nada", async () => {
    const vacia = await base();

    const pendientes = await migracionesPendientes(vacia.poolApp, raiz);

    expect(pendientes.map((m) => `${m.esquema}/${m.nombre}`)).toEqual([
      "red/0001-ramales.sql",
      "sucesos/0001-sucesos.sql",
    ]);
    const { rows } = await vacia.pool.query("select to_regnamespace('plataforma') as esquema");
    expect(rows[0]?.esquema).toBeNull();
  });

  it("si una migración aplicada cambió, falla igual que el migrador", async () => {
    const alterada = await base();
    await alterada.migrar(raiz);
    const archivo = path.join(raiz, "plataforma", "red", "db", "migraciones", "0001-ramales.sql");
    await writeFile(archivo, "create table ramales (id text primary key, nombre text);");
    try {
      await expect(migracionesPendientes(alterada.poolApp, raiz)).rejects.toThrow(/cambió después de aplicarse/);
    } finally {
      await writeFile(archivo, "create table ramales (id text primary key);");
    }
  });
});
