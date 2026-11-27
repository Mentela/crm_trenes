// Helpers con los que cada migración otorga a crm_app lo que necesita (ADR 0011, T0-40): grants explícitos, solo DML,
// y nunca privilegios por defecto en el esquema auditoria.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FuenteDeMigraciones } from "./index.ts";
import { type BaseDePrueba, crearBaseDePrueba } from "./pruebas.ts";

let base: BaseDePrueba;
let raiz: string;

async function fuente(esquema: string, migraciones: Record<string, string>): Promise<FuenteDeMigraciones> {
  const carpeta = path.join(raiz, esquema);
  await mkdir(carpeta, { recursive: true });
  for (const [nombre, sql] of Object.entries(migraciones)) await writeFile(path.join(carpeta, nombre), sql);
  return { esquema, carpeta };
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  raiz = await mkdtemp(path.join(tmpdir(), "crm-otorgar-"));
  await base.migrar([
    await fuente("deposito", {
      "0001-cosas.sql": `
        create table cosas (id int primary key, nombre text);
        create sequence numeros;
        create function doble(x int) returns int language sql as 'select x * 2';
        select plataforma.otorgar_a_app('cosas', array['select', 'insert']);
        select plataforma.otorgar_a_app('numeros', array['usage']);
        select plataforma.otorgar_ejecucion_a_app('doble(int)');`,
    }),
  ]);
});

afterAll(async () => {
  await base?.cerrar();
  if (raiz) await rm(raiz, { recursive: true, force: true });
});

describe("otorgar permisos a crm_app desde una migración", () => {
  it("REQ-PLA-003: crm_app recibe exactamente los privilegios otorgados, y nada más", async () => {
    await base.poolApp.query("insert into deposito.cosas (id, nombre) values (1, 'uno')");
    const { rows } = await base.poolApp.query("select nombre from deposito.cosas");
    expect(rows).toEqual([{ nombre: "uno" }]);
    expect((await base.poolApp.query("select nextval('deposito.numeros')::int as n")).rows[0]?.n).toBe(1);
    expect((await base.poolApp.query("select deposito.doble(21) as d")).rows[0]?.d).toBe(42);

    const [privilegios] = (
      await base.poolApp.query(
        `select has_table_privilege('deposito.cosas', 'UPDATE') as actualizar,
                has_table_privilege('deposito.cosas', 'DELETE') as borrar,
                has_table_privilege('deposito.cosas', 'TRUNCATE') as truncar,
                has_schema_privilege('deposito', 'CREATE') as crear`,
      )
    ).rows;
    expect(privilegios).toEqual({ actualizar: false, borrar: false, truncar: false, crear: false });
    await expect(base.poolApp.query("delete from deposito.cosas")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-PLA-003: la función otorgada deja de ser ejecutable por PUBLIC", async () => {
    const { rows } = await base.pool.query(
      "select has_function_privilege('public', 'deposito.doble(int)', 'EXECUTE') as publica",
    );
    expect(rows[0]?.publica).toBe(false);
  });

  it("rechaza privilegios que no son DML (TRUNCATE, TRIGGER, REFERENCES) y la migración se revierte", async () => {
    for (const privilegio of ["truncate", "trigger", "references"]) {
      const esquema = `no_dml_${privilegio}`;
      const intento = await fuente(esquema, {
        "0001-otorgar.sql": `create table t (id int); select plataforma.otorgar_a_app('t', array['select', '${privilegio}']);`,
      });
      await expect(base.migrar([intento])).rejects.toThrow(new RegExp(`${privilegio} no se otorga`));
      const { rows } = await base.pool.query("select to_regclass($1) as tabla", [`${esquema}.t`]);
      expect(rows[0]?.tabla).toBeNull();
    }
  });

  it("REQ-PLA-003: en el esquema auditoria, crm_app nunca recibe UPDATE ni DELETE", async () => {
    for (const privilegio of ["update", "delete"]) {
      const auditoria = await fuente(`auditoria_${privilegio}`, {
        "0001-registro.sql": `create table registro (id int); select plataforma.otorgar_a_app('registro', array['insert', '${privilegio}']);`,
      });
      // El esquema se llama auditoria: la carpeta cambia, el esquema no.
      await expect(base.migrar([{ ...auditoria, esquema: "auditoria" }])).rejects.toThrow(
        new RegExp(`${privilegio} no se otorga`),
      );
    }
    const { rows } = await base.pool.query("select to_regclass('auditoria.registro') as tabla");
    expect(rows[0]?.tabla).toBeNull();
  });

  it("REQ-PLA-003: el esquema auditoria nunca usa privilegios por defecto", async () => {
    const auditoria = await fuente("auditoria", {
      "0001-por-defecto.sql": "select plataforma.otorgar_por_defecto_a_app(array['select']);",
    });
    await expect(base.migrar([auditoria])).rejects.toThrow(/auditoria.*grants explícitos/);
  });

  it("los demás esquemas pueden otorgar privilegios por defecto para las tablas que creen después", async () => {
    const legajos = await fuente("legajos", {
      "0001-por-defecto.sql": "select plataforma.otorgar_por_defecto_a_app(array['select']);",
      "0002-legajos.sql": "create table legajos (id int); insert into legajos values (7);",
    });
    await base.migrar([legajos]);

    const { rows } = await base.poolApp.query("select id from legajos.legajos");
    expect(rows).toEqual([{ id: 7 }]);
    await expect(base.poolApp.query("insert into legajos.legajos values (8)")).rejects.toMatchObject({
      code: "42501",
    });
  });
});
