// Qué puede hacer cada rol de la base con los avisos (ADR 0011, 0018 y 0024, punto 9; T1-570). Listas cerradas: un
// privilegio de más hace fallar el test.
import { sql } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearEntorno, dejar, type EntornoDeOperacion, filas } from "./entorno.test-utils.ts";

let entorno: EntornoDeOperacion;
beforeAll(async () => {
  entorno = await crearEntorno();
});
afterAll(() => entorno?.cerrar());

const consultar = async (consulta: string) =>
  (await entorno.base.pool.query<{ privilegio: string }>(consulta)).rows.map((f) => f.privilegio);

/** Lo efectivo (propio, heredado o de PUBLIC) sobre cada columna. */
const porColumna = (rol: string) =>
  consultar(`
    select a.attname || ': ' || p.privilegio as privilegio
      from pg_attribute a cross join unnest(array['INSERT', 'UPDATE', 'REFERENCES']) as p(privilegio)
     where a.attrelid = 'operacion.avisos'::regclass and a.attnum > 0 and not a.attisdropped
       and has_column_privilege('${rol}', a.attrelid, a.attnum, p.privilegio)
     order by 1`);

const CIERRE = ["cerrado_por: UPDATE", "resolucion: UPDATE", "resuelto_en: UPDATE"];

describe("permisos sobre operacion.avisos", () => {
  it("crm_app solo escribe las columnas del cierre", async () => {
    expect(await porColumna("crm_app")).toEqual(CIERRE);
  });

  it("crm_worker inserta sin las columnas del cierre, y actualiza la última revisión y el cierre", async () => {
    const alta = ["codigo", "desde", "disco", "id", "maquina", "ruta", "tipo", "ultima_revision"];
    expect(await porColumna("crm_worker")).toEqual(
      [...alta.map((c) => `${c}: INSERT`), "ultima_revision: UPDATE", ...CIERRE].sort(),
    );
  });

  it("crm_app, crm_worker y crm_exportacion leen la tabla entera; ninguno borra ni vacía, y nadie más tiene nada", async () => {
    const efectivos = await consultar(`
      select r.rol || ' ' || c.relname || ': ' || p.privilegio as privilegio
        from pg_class c
        cross join unnest(array['crm_app', 'crm_worker', 'crm_exportacion', 'public']) as r(rol)
        cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'])
             as p(privilegio)
       where c.relnamespace = 'operacion'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
         and has_table_privilege(r.rol, c.oid, p.privilegio)
       order by 1`);
    expect(efectivos).toEqual([
      "crm_app avisos: SELECT",
      "crm_exportacion avisos: SELECT",
      "crm_worker avisos: SELECT",
    ]);
    const esquema = await consultar(`
      select r.rol || ': ' || p.privilegio as privilegio
        from unnest(array['crm_app', 'crm_worker', 'crm_exportacion', 'public']) as r(rol)
        cross join unnest(array['USAGE', 'CREATE']) as p(privilegio)
       where has_schema_privilege(r.rol, 'operacion', p.privilegio) order by 1`);
    expect(esquema).toEqual(["crm_app: USAGE", "crm_exportacion: USAGE", "crm_worker: USAGE"]);
    const funciones = await consultar(`
      select r.rol || ' ' || p.proname as privilegio from pg_proc p
        cross join unnest(array['crm_app', 'crm_worker', 'crm_exportacion', 'public']) as r(rol)
       where p.pronamespace = 'operacion'::regnamespace and has_function_privilege(r.rol, p.oid, 'EXECUTE')`);
    expect(funciones).toEqual([]);
    expect(
      await consultar(
        "select defaclobjtype::text as privilegio from pg_default_acl where defaclnamespace = 'operacion'::regnamespace",
      ),
    ).toEqual([]);
  });

  const cierre = (resolucion: string, por: string | null, disco: string) =>
    sql`update operacion.avisos set resuelto_en = desde, resolucion = ${resolucion}, cerrado_por = ${por}
         where disco = ${disco}`;

  it("crm_app no puede abrir, tocar la revisión ni borrar; crm_worker tampoco borra ni cambia la ruta", async () => {
    await dejar(entorno.worker, { disco: "disco-permisos" });
    const denegadas: [EntornoDeOperacion["app"], string][] = [
      [entorno.app, "insert into operacion.avisos (id) values ('avi_x')"],
      [entorno.app, "update operacion.avisos set ultima_revision = now()"],
      [entorno.app, "update operacion.avisos set ruta = '/otra'"],
      [entorno.app, "delete from operacion.avisos"],
      [entorno.app, "truncate operacion.avisos"],
      [entorno.worker, "update operacion.avisos set ruta = '/otra'"],
      [entorno.worker, "update operacion.avisos set maquina = 'otra'"],
      [entorno.worker, "delete from operacion.avisos"],
      [entorno.worker, "truncate operacion.avisos"],
    ];
    for (const [db, sentencia] of denegadas) {
      await expect(sql.raw(sentencia).execute(db), sentencia).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("crm_app cierra solo a nombre de una persona, y crm_worker solo sin ella", async () => {
    const disco = "disco-quien-cierra";
    await dejar(entorno.worker, { disco });
    // Con el UPDATE permitido por columna, lo frena el trigger.
    await expect(cierre("ya-no-esta", null, disco).execute(entorno.app)).rejects.toMatchObject({ code: "42501" });
    await expect(cierre("volumen-destruido", "usuario:ana", disco).execute(entorno.worker)).rejects.toMatchObject({
      code: "42501",
    });
    expect((await filas(entorno, disco))[0]?.resuelto_en).toBeNull();
  });

  it("la base rechaza un cierre a medias, un motivo fuera de la lista y uno a mano sin persona", async () => {
    const disco = "disco-cierre-a-medias";
    await dejar(entorno.worker, { disco });
    const duena = entorno.base.db;
    for (const consulta of [
      cierre("otro", "usuario:ana", disco),
      cierre("volumen-destruido", null, disco),
      cierre("ya-no-esta", "usuario:ana", disco),
      sql`update operacion.avisos set resuelto_en = desde where disco = ${disco}`,
      sql`update operacion.avisos set cerrado_por = 'usuario:ana' where disco = ${disco}`,
    ]) {
      await expect(consulta.execute(duena)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("un aviso resuelto no se reabre ni cambia de quién lo cerró, tampoco con la dueña", async () => {
    const disco = "disco-inalterable";
    await dejar(entorno.worker, { disco });
    await cierre("volumen-destruido", "usuario:ana", disco).execute(entorno.app);
    const reabrir = sql`update operacion.avisos set resuelto_en = null, resolucion = null, cerrado_por = null
                         where disco = ${disco}`;
    for (const db of [entorno.app, entorno.worker, entorno.base.db]) {
      await expect(reabrir.execute(db)).rejects.toMatchObject({ code: "23000" });
      await expect(cierre("volumen-destruido", "usuario:beto", disco).execute(db)).rejects.toMatchObject({
        code: "23000",
      });
    }
  });
});
