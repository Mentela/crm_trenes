// La migración 0039 (T1-496; REQ-SUC-016 y REQ-SUC-017; contrato 24.3.3): qué cambió de un suceso desde el alta, en una
// tabla a la que solo se agrega y que admite valores solo de dos listas cerradas, la pública y la reservada. Contra PostgreSQL real (ADR 0006).
import path from "node:path";
import { descubrirFuentes, type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CON_VALORES, CON_VALORES_RESERVADOS, NO_SE_LISTAN, SIN_VALORES } from "../dominio/cambiosDelSuceso.ts";
import type { TablasDeSucesos } from "./esquema.ts";

const TABLA = "sucesos.cambios_del_suceso";
const tabla = sql.table(TABLA);
const SUCESO = `suc_${crypto.randomUUID()}`;
let base: BaseDePrueba<TablasDeSucesos>;

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  const fuentes = await descubrirFuentes(path.resolve(import.meta.dirname, "../../../.."));
  await base.migrar(fuentes.filter((f) => ["auditoria", "eventos", "informes", "sucesos"].includes(f.esquema)));
  await sql`insert into sucesos.sucesos (id, numero, empresa_id, linea, ramal, km, clase, categoria, gravedad, registro,
      hora_suceso, hora_conocimiento, con_terceros, interrumpe, conservar_hasta, registrado_por)
    values (${SUCESO}, 'BEL-2027-0001', 'emp', 'belgrano', 'c3', 1, 'incidente', 'incidencia', 'incidente', 'incidencias',
      now(), now(), false, false, '2087-02-28', 'usuario:so')`.execute(base.db);
}, 120_000);

afterAll(() => base?.cerrar());

const agregar = (cambios: Partial<Insertable<TablasDeSucesos[typeof TABLA]>> = {}) =>
  base.dbApp
    .insertInto(TABLA)
    .values({
      id: nuevoId("cds"),
      suceso_id: SUCESO,
      version: 3,
      campo: "km",
      con_valores: true,
      valor_anterior: "1",
      valor_nuevo: "2",
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();

it("REQ-SUC-016: crm_app la lee y le agrega, nada más; ni la dueña cambia, borra o vacía", async () => {
  await agregar();
  const { rows } = await sql<{ permiso: string }>`
    select p as permiso from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
    where has_table_privilege('crm_app', ${TABLA}, p)`.execute(base.db);
  expect(rows.map((p) => p.permiso)).toEqual(["SELECT", "INSERT"]);
  for (const db of [base.dbApp, base.db]) {
    for (const cambio of [
      sql`update ${tabla} set valor_nuevo = '3'`,
      sql`update ${tabla} set cambiado_en = now() + interval '1 day'`,
      sql`update ${tabla} set conservar_hasta = '2080-12-31'`,
      sql`delete from ${tabla}`,
      sql`truncate ${tabla}`,
    ]) {
      await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
    }
  }
});

it("REQ-SUC-017: la base rechaza un valor fuera de las dos listas o en la columna de la otra, el de un campo que no conoce y un cambio que no cambia nada", async () => {
  const conValor = { valor_anterior: null, valor_nuevo: "Ramón Ortiz" };
  const sinValor = { con_valores: false, valor_anterior: null, valor_nuevo: null };
  const conReservado = { ...sinValor, valor_anterior_reservado: "Ramón Ortiz", valor_nuevo_reservado: null };
  const rechazado = { code: "23514" };
  for (const campo of [...SIN_VALORES, ...CON_VALORES_RESERVADOS, "otro_campo"]) {
    await expect(agregar({ campo, ...conValor }), campo).rejects.toMatchObject(rechazado);
    await expect(agregar({ campo, con_valores: false, ...conValor }), campo).rejects.toMatchObject(rechazado);
  }
  for (const campo of [...SIN_VALORES, "otro_campo"]) {
    await expect(agregar({ campo, ...conReservado }), campo).rejects.toMatchObject(rechazado);
    await agregar({ campo, ...sinValor });
  }
  for (const campo of CON_VALORES_RESERVADOS) {
    await agregar({ campo, version: 4, ...conReservado });
    // Sin ninguno de los dos valores no dice qué cambió.
    await expect(agregar({ campo, version: 5, ...sinValor }), campo).rejects.toMatchObject(rechazado);
  }
  for (const campo of CON_VALORES) {
    await agregar({ campo, version: 4 });
    // Un valor público no se guarda también, ni en su lugar, como reservado.
    await expect(agregar({ campo, version: 5, ...conReservado }), campo).rejects.toMatchObject(rechazado);
    await expect(agregar({ campo, version: 5, valor_nuevo_reservado: "3" }), campo).rejects.toMatchObject(rechazado);
  }
  await expect(agregar({ version: 5, valor_nuevo: "1" })).rejects.toMatchObject({ code: "23514" });
  // Un mismo dato, una vez por versión; y la 1 es la del alta.
  await expect(agregar({ version: 4 })).rejects.toMatchObject({ code: "23505" });
  await expect(agregar({ version: 1 })).rejects.toMatchObject({ code: "23514" });
  await expect(agregar({ version: 5, suceso_id: nuevoId("suc") })).rejects.toMatchObject({ code: "23503" });
});

it("REQ-SUC-017: toda columna del suceso está clasificada: una nueva sin clasificar falla acá, y ninguna lista nombra una que no existe", async () => {
  const { rows } = await sql<{ columna: string }>`
    select attname as columna from pg_attribute
    where attrelid = 'sucesos.sucesos'::regclass and attnum > 0 and not attisdropped`.execute(base.db);
  const columnas = rows.map((r) => r.columna).sort();
  const campos = [...CON_VALORES, ...CON_VALORES_RESERVADOS, ...SIN_VALORES, ...NO_SE_LISTAN];
  const clasificadas = campos.map((c) => c.split(/[.[]/)[0] as string);
  // El conductor y el jefe de tren son datos del aviso y están en `personas_del_suceso`.
  const delSuceso = [...new Set(clasificadas)].filter((c) => c !== "conductor" && c !== "jefe_tren");
  expect(delSuceso.sort()).toEqual(columnas);
  // Una sola clasificación por campo; `magnitud` y `no_aplica` tienen dos, una por cada parte.
  expect(new Set(campos).size).toBe(campos.length);
});

it("REQ-SUC-016: cada columna dice qué guarda, las de los valores reservados están marcadas para la exportación, y ninguna dice quién cambió el dato ni por qué", async () => {
  const { rows } = await sql<{ columna: string; comentario: string | null }>`
    select attname as columna, col_description(attrelid, attnum) as comentario from pg_attribute
    where attrelid = ${TABLA}::regclass and attnum > 0 and not attisdropped order by attnum`.execute(base.db);
  expect(rows.map((c) => c.columna)).toEqual([
    "id",
    "suceso_id",
    "version",
    "campo",
    "con_valores",
    "valor_anterior",
    "valor_nuevo",
    "valor_anterior_reservado",
    "valor_nuevo_reservado",
    "cambiado_en",
    "conservar_hasta",
  ]);
  for (const { columna, comentario } of rows) {
    expect(comentario, columna).toMatch(/\S/);
    // El formato que lee la exportación de @crm/db.
    expect(/^\s*reservado\b/i.test(comentario ?? ""), columna).toBe(columna.endsWith("_reservado"));
  }
});
