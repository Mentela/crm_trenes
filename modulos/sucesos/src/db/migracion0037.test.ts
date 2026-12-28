// La migración 0037 (T1-532) sobre una base con un hecho relevante ya descartado y con textos y huellas de la auditoría
// cargados: no cambia ninguna fila, deja guardar el fundamento de un descarte y marca `reservado` las dos columnas donde ya
// estaba. La tabla sigue inalterable para `crm_app`.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;
const SUCESO = nuevoId("suc");
const FUNDAMENTO = "La herida se atendió en el lugar y no afectó el servicio";
const TIPOS_ANTERIORES = ["valor_anterior", "acceso", "motivo_de_correccion"];
const TABLAS = ["sucesos", "relojes_del_suceso", "textos_de_la_auditoria", "huellas_de_la_auditoria"];

const guardar = (tipo: string) =>
  sql`insert into sucesos.textos_de_la_auditoria
    (id, tipo, recurso, campo, texto, suceso_id, conservar_hasta, registrado_por)
    values (${nuevoId("tau")}, ${tipo}, ${`sucesos.suceso/${SUCESO}`}, 'fundamento', 'Un texto', ${SUCESO},
      '2087-02-28', 'usuario:so')`.execute(base.dbApp);
const filas = async () => {
  const leidas: Record<string, object[]> = {};
  for (const tabla of TABLAS) {
    const { rows } = await sql<object>`select * from ${sql.table(`sucesos.${tabla}`)} order by id`.execute(base.db);
    leidas[tabla] = rows;
  }
  return leidas;
};
const marcadas = async () =>
  (
    await sql<{ columna: string }>`
      select c.relname || '.' || a.attname as columna from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'sucesos'::regnamespace
        and c.relname in ('sucesos', 'relojes_del_suceso', 'textos_de_la_auditoria')
        and col_description(a.attrelid, a.attnum) ~* '^\\s*reservado\\M' order by 1`.execute(base.db)
  ).rows.map((r) => r.columna);

let antes: Awaited<ReturnType<typeof filas>>;
let marcadasAntes: string[];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([{ ...fuenteDeMigracionesSucesos, hasta: "0036" }]);
  await sql`insert into sucesos.sucesos (id, numero, empresa_id, linea, ramal, km, clase, categoria, gravedad, registro,
      hora_suceso, hora_conocimiento, con_terceros, interrumpe, motivos_de_hecho_relevante, descarte_de_hecho_relevante,
      conservar_hasta, registrado_por)
    values (${SUCESO}, 'BEL-2027-0001', 'emp', 'belgrano', 'c3', 210.5, 'accidente', 'descarrilamiento', 'accidente_leve',
      'accidentes', '2027-07-06T10:00:00-03:00', '2027-07-06T10:10:00-03:00', false, true, array['Personas heridas'],
      ${FUNDAMENTO}, '2087-02-28', 'usuario:so')`.execute(base.dbApp);
  await sql`insert into sucesos.relojes_del_suceso (id, suceso_id, clave, tipo, inicio, vence, descartado_en,
      fundamento_del_descarte, conservar_hasta)
    values (${nuevoId("rel")}, ${SUCESO}, 'hecho_relevante', 'hecho_relevante', '2027-07-06T10:10:00-03:00',
      '2027-07-07T10:10:00-03:00', '2027-07-06T12:00:00-03:00', ${FUNDAMENTO}, '2087-02-28')`.execute(base.dbApp);
  for (const tipo of TIPOS_ANTERIORES) await guardar(tipo);
  await sql`insert into sucesos.huellas_de_la_auditoria (id, recurso, sal, huellas, conservar_hasta, registrado_por)
    values (${nuevoId("hau")}, 'sucesos.exportacion', ${"0".repeat(64)}, ${JSON.stringify({ a: "a".repeat(64) })},
      '2087-02-28', 'usuario:so')`.execute(base.dbApp);
  await expect(guardar("fundamento_de_descarte")).rejects.toMatchObject({ code: "23514" });
  antes = await filas();
  marcadasAntes = await marcadas();
  await base.migrar([fuenteDeMigracionesSucesos]);
}, 60_000);

afterAll(() => base?.cerrar());

describe("migración 0037: el fundamento del descarte de un hecho relevante", () => {
  it("REQ-SUC-006: con datos ya cargados no cambia ninguna fila: el fundamento de un descarte anterior sigue en el suceso y en el reloj", async () => {
    expect(antes.sucesos).toMatchObject([{ descarte_de_hecho_relevante: FUNDAMENTO }]);
    expect(antes.relojes_del_suceso).toMatchObject([{ fundamento_del_descarte: FUNDAMENTO }]);
    expect(antes.textos_de_la_auditoria).toHaveLength(TIPOS_ANTERIORES.length);
    expect(await filas()).toEqual(antes);
  });

  it("REQ-SUC-006: las dos columnas de donde sale el fundamento quedan marcadas `reservado` para toda exportación, y ninguna otra", async () => {
    expect(marcadasAntes).toEqual(["textos_de_la_auditoria.texto"]);
    expect(await marcadas()).toEqual([
      "relojes_del_suceso.fundamento_del_descarte",
      "sucesos.descarte_de_hecho_relevante",
      "textos_de_la_auditoria.texto",
    ]);
  });

  it("REQ-SUC-006: crm_app agrega el fundamento y no lo cambia ni lo borra; los tipos anteriores siguen y otro se rechaza", async () => {
    for (const tipo of [...TIPOS_ANTERIORES, "fundamento_de_descarte"]) await guardar(tipo);
    await expect(guardar("otro")).rejects.toMatchObject({ code: "23514" });
    const tabla = sql.table("sucesos.textos_de_la_auditoria");
    for (const cambio of [
      sql`update ${tabla} set texto = 'otro' where tipo = 'fundamento_de_descarte'`,
      sql`update ${tabla} set tipo = 'acceso' where tipo = 'fundamento_de_descarte'`,
      sql`delete from ${tabla} where tipo = 'fundamento_de_descarte'`,
      sql`truncate ${tabla}`,
    ]) {
      await expect(cambio.execute(base.dbApp)).rejects.toMatchObject({ code: "42501" });
    }
  });
});
