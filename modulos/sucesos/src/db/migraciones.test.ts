// La migración del esquema `sucesos` contra una base efímera real (ADR 0006): los registros no se borran.
import path from "node:path";
import { descubrirFuentes, migrar } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await migrar(base.pool, [fuenteDeMigracionesSucesos]);
  // Una tabla de registros como las que agregan las tareas siguientes, con los dos triggers de la migración.
  await base.pool.query(`
    create table sucesos.registro_de_prueba (id int primary key, detalle text not null);
    create trigger rechazar_borrado before delete on sucesos.registro_de_prueba
      for each row execute function sucesos.rechazar_borrado();
    create trigger rechazar_truncate before truncate on sucesos.registro_de_prueba
      for each statement execute function sucesos.rechazar_borrado();
    insert into sucesos.registro_de_prueba values (1, 'descarrilamiento en el km 138,420');
  `);
});

afterAll(() => base?.cerrar());

describe("esquema sucesos", () => {
  it("la API y el worker descubren las migraciones del módulo en el esquema sucesos", async () => {
    const raiz = path.resolve(import.meta.dirname, "../../../..");
    const fuentes = await descubrirFuentes(raiz);
    expect(fuentes).toContainEqual(fuenteDeMigracionesSucesos);
  });

  it("la base rechaza el DELETE en una tabla de registros", async () => {
    await expect(base.pool.query("delete from sucesos.registro_de_prueba where id = 1")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
  });

  it("la base rechaza el TRUNCATE en una tabla de registros", async () => {
    await expect(base.pool.query("truncate sucesos.registro_de_prueba")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("el registro sigue ahí después de los intentos y se puede seguir agregando", async () => {
    await base.pool.query("insert into sucesos.registro_de_prueba values (2, 'corte de vía')");
    const { rows } = await base.pool.query("select id from sucesos.registro_de_prueba order by id");
    expect(rows).toEqual([{ id: 1 }, { id: 2 }]);
  });
});
