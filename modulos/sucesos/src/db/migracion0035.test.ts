// La migración 0035 (T1-442) sobre una base con sucesos y textos de la auditoría ya cargados: no cambia ninguna fila, deja
// guardar el motivo de una corrección y la tabla sigue inalterable para `crm_app`. `correcciones_de_ubicacion` nace vacía y
// `crm_app` solo le agrega y la lee.
import { type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;
const SUCESO = nuevoId("suc");

const guardar = (tipo: string) =>
  sql`insert into sucesos.textos_de_la_auditoria
    (id, tipo, recurso, campo, texto, suceso_id, conservar_hasta, registrado_por)
    values (${nuevoId("tau")}, ${tipo}, ${`sucesos.suceso/${SUCESO}`}, 'motivo', 'Un texto', ${SUCESO}, '2087-02-28',
      'usuario:so')`.execute(base.dbApp);
const filas = async () => ({
  sucesos: (await sql<object>`select * from sucesos.sucesos`.execute(base.db)).rows,
  textos: (await sql<object>`select * from sucesos.textos_de_la_auditoria order by id`.execute(base.db)).rows,
});
let antes: Awaited<ReturnType<typeof filas>>;

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([{ ...fuenteDeMigracionesSucesos, hasta: "0034" }]);
  // Marcado fuera de la concesión, como queda si la red no estaba cargada.
  await sql`insert into sucesos.sucesos (id, numero, empresa_id, linea, ramal, km, clase, categoria, gravedad, registro,
      hora_suceso, hora_conocimiento, con_terceros, interrumpe, fuera_de_la_concesion, conservar_hasta, registrado_por)
    values (${SUCESO}, 'BEL-2027-0001', 'emp', 'belgrano', 'c3', 210.5, 'accidente', 'descarrilamiento', 'accidente_leve',
      'accidentes', '2027-07-06T10:00:00-03:00', '2027-07-06T10:10:00-03:00', false, true, true, '2087-02-28',
      'usuario:so')`.execute(base.dbApp);
  await guardar("valor_anterior");
  await guardar("acceso");
  await expect(guardar("motivo_de_correccion")).rejects.toMatchObject({ code: "23514" });
  antes = await filas();
  await base.migrar([fuenteDeMigracionesSucesos]);
});

afterAll(() => base?.cerrar());

describe("migración 0035: el motivo de una corrección", () => {
  it("REQ-RED-001: no corrige ni cambia ningún suceso ni ningún texto ya guardado", async () => {
    expect(antes.sucesos).toMatchObject([{ fuera_de_la_concesion: true, version: 1 }]);
    expect(antes.textos).toHaveLength(2);
    expect(await filas()).toEqual(antes);
  });

  it("REQ-SUC-016: crm_app agrega el motivo y no lo cambia ni lo borra; otro tipo se sigue rechazando", async () => {
    await guardar("motivo_de_correccion");
    await expect(guardar("otro")).rejects.toMatchObject({ code: "23514" });
    const tabla = sql.table("sucesos.textos_de_la_auditoria");
    for (const cambio of [
      sql`update ${tabla} set texto = 'otro' where tipo = 'motivo_de_correccion'`,
      sql`delete from ${tabla} where tipo = 'motivo_de_correccion'`,
    ]) {
      await expect(cambio.execute(base.dbApp)).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("correcciones_de_ubicacion (0035)", () => {
  const tabla = sql.table("sucesos.correcciones_de_ubicacion");
  type Fila = Insertable<TablasDeSucesos["sucesos.correcciones_de_ubicacion"]>;
  const corregir = async (cambios: Partial<Fila> = {}) => {
    const id = nuevoId("cdu");
    await base.dbApp
      .insertInto("sucesos.correcciones_de_ubicacion")
      .values({
        id,
        suceso_id: SUCESO,
        version: 2,
        fuera_de_la_concesion_anterior: true,
        fuera_de_la_concesion_nueva: false,
        tramo_anterior: null,
        tramo_nuevo: "tra-c3",
        conservar_hasta: "2087-02-28",
        ...cambios,
      })
      .execute();
    return id;
  };

  it("REQ-SUC-016: la migración no inventa correcciones de lo ya registrado, y es de la dueña del esquema", async () => {
    const { rows } = await sql`
      select (select count(*)::int from ${tabla}) as filas,
        c.relowner = n.nspowner as de_la_duena, pg_get_userbyid(c.relowner) <> 'crm_app' as ajena_a_la_app
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.oid = 'sucesos.correcciones_de_ubicacion'::regclass`.execute(base.db);
    expect(rows).toEqual([{ filas: 0, de_la_duena: true, ajena_a_la_app: true }]);
  });

  it("REQ-SUC-016: crm_app la lee y le agrega, nada más; ni la dueña cambia, borra o vacía, y la conservación solo se extiende", async () => {
    const id = await corregir();
    const { rows: permisos } = await sql<{ permiso: string }>`
      select p as permiso from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where has_table_privilege('crm_app', 'sucesos.correcciones_de_ubicacion', p)`.execute(base.db);
    expect(permisos.map((p) => p.permiso)).toEqual(["SELECT", "INSERT"]);
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set tramo_nuevo = 'otro'`,
        sql`update ${tabla} set corregido_en = now() + interval '1 day'`,
        sql`update ${tabla} set conservar_hasta = '2080-12-31'`,
        sql`delete from ${tabla}`,
        sql`truncate ${tabla}`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    const extender = sql`update ${tabla} set conservar_hasta = '2099-12-31'`;
    await expect(extender.execute(base.dbApp)).rejects.toMatchObject({ code: "42501" });
    await extender.execute(base.db);
    const { rows } = await sql`select id, tramo_nuevo, conservar_hasta::text from ${tabla}`.execute(base.dbApp);
    expect(rows).toEqual([{ id, tramo_nuevo: "tra-c3", conservar_hasta: "2099-12-31" }]);
  });

  it("REQ-SUC-016: es de un suceso que existe, una por versión, y algo cambia", async () => {
    await corregir({ version: 3 });
    await expect(corregir({ version: 3 })).rejects.toMatchObject({ code: "23505" });
    await expect(corregir({ version: 4, suceso_id: nuevoId("suc") })).rejects.toMatchObject({ code: "23503" });
    // La primera versión de un suceso es la del alta: no corrige nada.
    await expect(corregir({ version: 1 })).rejects.toMatchObject({ code: "23514" });
    await expect(corregir({ version: 4, tramo_anterior: "tra-c3" })).rejects.toMatchObject({ code: "23514" });
    await expect(corregir({ version: 4, fuera_de_la_concesion_nueva: true, tramo_nuevo: null })).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("REQ-SUC-016: cada columna dice qué guarda, ninguna es reservada y ninguna dice quién corrigió ni por qué", async () => {
    const { rows } = await sql<{ columna: string; comentario: string | null }>`
      select attname as columna, col_description(attrelid, attnum) as comentario from pg_attribute
      where attrelid = 'sucesos.correcciones_de_ubicacion'::regclass and attnum > 0 and not attisdropped
      order by attnum`.execute(base.db);
    expect(rows.map((c) => c.columna)).toEqual([
      "id",
      "suceso_id",
      "version",
      "fuera_de_la_concesion_anterior",
      "fuera_de_la_concesion_nueva",
      "tramo_anterior",
      "tramo_nuevo",
      "corregido_en",
      "conservar_hasta",
    ]);
    for (const { columna, comentario } of rows) {
      expect(comentario, columna).toMatch(/\S/);
      expect(comentario, columna).not.toMatch(/^\s*reservado/i);
    }
  });
});
