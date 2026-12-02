// Las tablas de los pedidos de informe, los descargos, las órdenes del paso a nivel y el cierre del cruce irregular
// (0008, T1-25) contra una base efímera real (ADR 0006), como crm_app: nada se borra ni se modifica (solo se extiende la
// conservación), lo reservado vive en tablas marcadas `reservado`, y todo cuelga del suceso por su id.
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conservarHasta } from "../dominio/conservacion.ts";
import type { TablasDeSucesos } from "./esquema.ts";
import { fuenteDeMigracionesSucesos } from "./migraciones.ts";

let base: BaseDePrueba<TablasDeSucesos>;

const SUCESO = "suc_00000000-0000-4000-8000-000000000021";
const OTRO_SUCESO = "suc_00000000-0000-4000-8000-000000000022";
const PEDIDO = "pin_00000000-0000-4000-8000-000000000001";
const DESCARGO = "des_00000000-0000-4000-8000-000000000001";
const DOCUMENTO = "doc_00000000-0000-4000-8000-000000000021";
const ORDEN = "ord_00000000-0000-4000-8000-000000000001";
const CIERRE = "cie_00000000-0000-4000-8000-000000000001";
const CONSERVAR = conservarHasta({ finDeConcesion: "2077-02-28" });

const TABLAS = [
  "pedidos_de_informe",
  "pedidos_de_informe_reservados",
  "descargos_de_pedido",
  "descargos_reservados",
  "ordenes_de_paso_del_suceso",
  "cierres_de_cruce_del_suceso",
] as const;

const suceso = (id: string, numero: string) => ({
  id,
  numero,
  empresa_id: "concesionaria",
  linea: "belgrano",
  ramal: "c3",
  km: "312.750",
  clase: "accidente" as const,
  categoria: "colision" as const,
  subtipo: "paso_nivel",
  gravedad: "accidente_leve" as const,
  registro: "accidentes" as const,
  hora_suceso: "2027-07-06T10:00:00-03:00",
  hora_conocimiento: "2027-07-06T10:10:00-03:00",
  con_terceros: true,
  interrumpe: false,
  afecta_via_principal: true,
  registrado_por: "usuario:operador",
  conservar_hasta: CONSERVAR,
});

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeSucesos>();
  await base.migrar([fuenteDeMigracionesSucesos]);
  const db = base.dbApp;
  await db
    .insertInto("sucesos.sucesos")
    .values([suceso(SUCESO, "BEL-2027-0021"), suceso(OTRO_SUCESO, "BEL-2027-0022")])
    .execute();
  await db
    .insertInto("sucesos.pedidos_de_informe")
    .values({
      id: PEDIDO,
      suceso_id: SUCESO,
      notificado_en: "2027-07-07T09:00:00-03:00",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
  await db
    .insertInto("sucesos.pedidos_de_informe_reservados")
    .values({
      pedido_id: PEDIDO,
      suceso_id: SUCESO,
      agente_nombre: "Agente de prueba",
      agente_legajo: "L-1",
      contenido: JSON.stringify({ preguntas: "¿Qué pasó?" }),
      huella: "a".repeat(64),
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db
    .insertInto("sucesos.descargos_de_pedido")
    .values({
      id: DESCARGO,
      suceso_id: SUCESO,
      pedido_id: PEDIDO,
      firmado_en: "2027-07-08T08:00:00-03:00",
      recibido_en: "2027-07-08T09:00:00-03:00",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
  await db
    .insertInto("sucesos.descargos_reservados")
    .values({
      descargo_id: DESCARGO,
      suceso_id: SUCESO,
      contenido: JSON.stringify({ respuesta: "Frené" }),
      huella: "b".repeat(64),
      conservar_hasta: CONSERVAR,
    })
    .execute();
  await db
    .insertInto("sucesos.documentos_del_suceso")
    .values({
      id: DOCUMENTO,
      suceso_id: SUCESO,
      tipo: "constancia_escribano",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
  await db
    .insertInto("sucesos.ordenes_de_paso_del_suceso")
    .values({
      id: ORDEN,
      suceso_id: SUCESO,
      orden: "relevamiento",
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
  await db
    .insertInto("sucesos.cierres_de_cruce_del_suceso")
    .values({
      id: CIERRE,
      suceso_id: SUCESO,
      cruce_id: null,
      cerrado_en: "2027-07-08T09:30:00-03:00",
      documento_id: DOCUMENTO,
      conservar_hasta: CONSERVAR,
      registrado_por: "usuario:referente",
    })
    .execute();
});

afterAll(() => base?.cerrar());

describe("pedidos, descargos, órdenes y cierres", () => {
  it.each(TABLAS)(
    "REQ-SUC-016: sucesos.%s no se borra ni se modifica, y su conservación solo se extiende",
    async (tabla) => {
      const { rows } = await base.pool.query(
        "select has_table_privilege('crm_app', $1, 'DELETE') as borra, has_table_privilege('crm_app', $1, 'INSERT') as agrega",
        [`sucesos.${tabla}`],
      );
      expect(rows[0]).toEqual({ borra: false, agrega: true });
      await expect(base.pool.query(`delete from sucesos.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`update sucesos.${tabla} set suceso_id = $1`, [OTRO_SUCESO])).rejects.toMatchObject({
        code: "42501",
      });
      await expect(base.pool.query(`update sucesos.${tabla} set conservar_hasta = '2080-01-01'`)).rejects.toMatchObject(
        {
          code: "42501",
        },
      );
      await base.pool.query(`update sucesos.${tabla} set conservar_hasta = '2097-02-28'`);
    },
  );

  it("REQ-SUC-007: el agente y los contenidos van en tablas marcadas reservado; las públicas no tienen esos datos", async () => {
    const { rows } = await sql<{ tabla: string; comentario: string | null }>`
      select c.relname as tabla, obj_description(c.oid, 'pg_class') as comentario
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'sucesos' and c.relkind = 'r' and c.relname = any(${[...TABLAS]})
       order by c.relname`.execute(base.dbApp);
    const reservadas = rows.filter((r) => r.comentario?.startsWith("reservado")).map((r) => r.tabla);
    expect(reservadas).toEqual(["descargos_reservados", "pedidos_de_informe_reservados"]);
    const { rows: columnas } = await base.pool.query(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'sucesos' and table_name in ('pedidos_de_informe', 'descargos_de_pedido')
          and column_name in ('agente_nombre', 'agente_legajo', 'contenido', 'huella')`,
    );
    expect(columnas).toEqual([]);
  });

  it("REQ-SUC-007: un pedido tiene un solo descargo y lo reservado no se pasa a otro suceso", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.descargos_de_pedido")
        .values({
          id: "des_00000000-0000-4000-8000-000000000002",
          suceso_id: SUCESO,
          pedido_id: PEDIDO,
          firmado_en: "2027-07-08T08:00:00-03:00",
          recibido_en: "2027-07-08T09:00:00-03:00",
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:referente",
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.dbApp
        .insertInto("sucesos.pedidos_de_informe_reservados")
        .values({
          pedido_id: PEDIDO,
          suceso_id: OTRO_SUCESO,
          agente_legajo: "L-2",
          contenido: "{}",
          huella: "c".repeat(64),
          conservar_hasta: CONSERVAR,
        })
        .execute(),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^23/) });
  });

  it("REQ-SUC-007: un pedido reservado identifica al agente, y un descargo no se recibe antes de firmarse", async () => {
    await expect(
      base.pool.query(
        `insert into sucesos.pedidos_de_informe (id, suceso_id, notificado_en, conservar_hasta, registrado_por)
         values ('pin_00000000-0000-4000-8000-000000000009', $1, now(), $2, 'usuario:x')`,
        [SUCESO, CONSERVAR],
      ),
    ).resolves.toBeDefined();
    await expect(
      base.pool.query(
        `insert into sucesos.pedidos_de_informe_reservados (pedido_id, suceso_id, contenido, huella, conservar_hasta)
         values ('pin_00000000-0000-4000-8000-000000000009', $1, '{}', $2, $3)`,
        [SUCESO, "d".repeat(64), CONSERVAR],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into sucesos.descargos_de_pedido (id, suceso_id, pedido_id, firmado_en, recibido_en, conservar_hasta,
           registrado_por)
         values ('des_00000000-0000-4000-8000-000000000009', $1, 'pin_00000000-0000-4000-8000-000000000009',
           '2027-07-08T10:00:00-03:00', '2027-07-08T09:00:00-03:00', $2, 'usuario:x')`,
        [SUCESO, CONSERVAR],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-SUC-032: una orden por suceso y tipo, un cierre por suceso y su constancia es del mismo suceso", async () => {
    await expect(
      base.dbApp
        .insertInto("sucesos.ordenes_de_paso_del_suceso")
        .values({
          id: "ord_00000000-0000-4000-8000-000000000002",
          suceso_id: SUCESO,
          orden: "relevamiento",
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:x",
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      base.dbApp
        .insertInto("sucesos.cierres_de_cruce_del_suceso")
        .values({
          id: "cie_00000000-0000-4000-8000-000000000002",
          suceso_id: OTRO_SUCESO,
          cerrado_en: "2027-07-08T09:30:00-03:00",
          documento_id: DOCUMENTO,
          conservar_hasta: CONSERVAR,
          registrado_por: "usuario:x",
        })
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
  });
});
