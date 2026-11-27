// La migración de la superestructura y las zonas (0008) contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: la base es la última línea de defensa de REQ-RED-021 (un km no está en dos zonas a la vez) y nada de lo
// que se carga se borra ni se pisa (contrato 24.3.3); la superestructura sale de una sola fila (REQ-RED-011).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let cambioId: string;

function limite(
  kmDesde: number,
  kmHasta: number,
  opciones: { zona?: number; ramal?: string; desde?: string; hasta?: string | null } = {},
) {
  const { zona = 1, ramal = "sm", desde = "2026-01-01", hasta = null } = opciones;
  return base.pool.query(
    `insert into red_ferroviaria.limites_de_zona (zona_id, linea, ramal, km_desde, km_hasta, cambio_id, vigente_desde,
       vigente_hasta)
     values ($1, 'san-martin', $2, $3, $4, $5, $6, $7) returning id`,
    [zona, ramal, kmDesde, kmHasta, cambioId, desde, hasta],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, autor, retroactivo)
     values ('zona/1', 'zona', '2026-01-01', 'PBCP San Martín anexo 1, divisiones', 'usuario:x', false) returning id`,
  );
  cambioId = rows[0].id;
  await base.pool.query(
    `insert into red_ferroviaria.zonas (linea, codigo, nombre, fuente)
     values ('san-martin', 'division-31', 'División 31', 'PBCP San Martín anexo 1')`,
  );
  await limite(0, 50);
  await base.pool.query(
    `insert into red_ferroviaria.cierres_de_zonas (linea, fecha, zonas, km_operativos, actor)
     values ('san-martin', '2026-01-01', 1, 50, 'usuario:x')`,
  );
  await base.pool.query(
    `insert into red_ferroviaria.filas_de_activos_lineales (linea, archivo, pagina, fila, texto, datos, importacion_id)
     values ('san-martin', 'activos lineales', 26, 1, '26;1;SM', '{}', 1)`,
  );
});

afterAll(() => base?.cerrar());

describe("zonas y limites_de_zona", () => {
  it("REQ-RED-021: la base rechaza dos zonas vigentes en los mismos km de un ramal, aunque uno sea descendente", async () => {
    await expect(limite(40, 60, { zona: 2 })).rejects.toMatchObject({ code: "23P01" });
    await expect(limite(60, 49.999, { zona: 2 })).rejects.toMatchObject({ code: "23P01" });
  });

  it("REQ-RED-021: acepta la zona contigua, otro ramal y la versión anterior que dejó de regir", async () => {
    await limite(50, 80, { zona: 2 });
    await limite(0, 50, { zona: 2, ramal: "sm-pilar" });
    await limite(0, 50, { zona: 3, desde: "2020-01-01", hasta: "2026-01-01" });
  });

  it("REQ-RED-021: el código de una zona es único en la línea", async () => {
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.zonas (linea, codigo, nombre, fuente)
         values ('san-martin', 'division-31', 'Otra', 'x')`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-RED-021: las zonas, sus límites y los cierres no se borran ni se pisan; la baja se pone una vez", async () => {
    for (const tabla of ["zonas", "limites_de_zona", "cierres_de_zonas", "filas_de_activos_lineales"]) {
      await expect(base.pool.query(`delete from red_ferroviaria.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`truncate red_ferroviaria.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(base.pool.query("update red_ferroviaria.zonas set nombre = 'Otra'")).rejects.toMatchObject({
      code: "23001",
    });
    const { rows } = await limite(200, 300);
    await expect(
      base.pool.query("update red_ferroviaria.limites_de_zona set km_hasta = 400 where id = $1", [rows[0].id]),
    ).rejects.toMatchObject({ code: "23001" });
    await base.pool.query("update red_ferroviaria.limites_de_zona set vigente_hasta = '2027-01-01' where id = $1", [
      rows[0].id,
    ]);
    await expect(
      base.pool.query("update red_ferroviaria.limites_de_zona set vigente_hasta = '2028-01-01' where id = $1", [
        rows[0].id,
      ]),
    ).rejects.toMatchObject({ code: "23001" });
  });

  it("REQ-RED-011: un segmento sale de una fila del anexo III o de una de activos lineales, no de las dos", async () => {
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, km_desde, km_hasta, valor, cambio_id,
           vigente_desde, fila_del_anexo_iii_id, fila_de_activos_lineales_id)
         values ('belgrano', 'c', 'superestructura', 0, 10, '{"balasto": "Piedra"}', $1, '2026-01-01', 1, 1)`,
        [cambioId],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("la aplicación (crm_app) agrega y pone la baja a los límites, pero no borra", async () => {
    const { rows } = await base.poolApp.query(`
      select has_table_privilege('red_ferroviaria.limites_de_zona', 'update') as baja,
             has_table_privilege('red_ferroviaria.limites_de_zona', 'delete') as borrar,
             has_table_privilege('red_ferroviaria.zonas', 'insert') as agregar,
             has_table_privilege('red_ferroviaria.cierres_de_zonas', 'insert') as cerrar,
             has_table_privilege('red_ferroviaria.filas_de_activos_lineales', 'insert') as cargar`);
    expect(rows[0]).toEqual({ baja: true, borrar: false, agregar: true, cerrar: true, cargar: true });
  });
});
