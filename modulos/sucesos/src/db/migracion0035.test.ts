// La migración 0035 (T1-442) sobre una base con sucesos y textos de la auditoría ya cargados: no cambia ninguna fila, deja
// guardar el motivo de una corrección y la tabla sigue inalterable para `crm_app`.
import { sql } from "@crm/db";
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
