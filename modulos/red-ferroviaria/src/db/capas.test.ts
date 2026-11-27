// La migración de las capas de atributos (0007) contra una base efímera real (ADR 0006), migrada con todo el monorepo:
// la base es la última línea de defensa de REQ-RED-008 (dos segmentos de la misma capa no comparten km de la misma vía
// a la vez) y de REQ-RED-009 (la clase es I a IV), y los segmentos no se borran ni se pisan (contrato 24.3.3).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let cambioId: string;

function insertar(
  capa: string,
  kmDesde: number,
  kmHasta: number,
  opciones: { via?: string; valor?: object; ramal?: string; desde?: string; hasta?: string | null } = {},
) {
  const { via = "unica", valor = { kmPorHora: 30 }, ramal = "c", desde = "2026-07-01", hasta = null } = opciones;
  return base.pool.query(
    `insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, via, km_desde, km_hasta, valor, cambio_id,
       vigente_desde, vigente_hasta)
     values ('belgrano', $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9) returning id`,
    [ramal, capa, via, kmDesde, kmHasta, JSON.stringify(valor), cambioId, desde, hasta],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, autor, retroactivo)
     values ('ramal/c', 'segmento-de-capa', '2026-07-01', 'Técnico anexo III', 'usuario:x', false) returning id`,
  );
  cambioId = rows[0].id;
  await insertar("velocidad", 0, 10);
  await insertar("clase", 100, 200, { via: "ascendente", valor: { recibida: null, actual: "III", exigida: "III" } });
});

afterAll(() => base?.cerrar());

describe("segmentos_de_capa", () => {
  it("REQ-RED-008: la base rechaza dos segmentos vigentes de la misma capa y ramal que comparten km, aunque uno sea descendente", async () => {
    await expect(insertar("velocidad", 5, 15)).rejects.toMatchObject({ code: "23P01" });
    await expect(insertar("velocidad", 12, 9.999)).rejects.toMatchObject({ code: "23P01" });
    // La vía única ocupa la ascendente y la descendente.
    await expect(
      insertar("clase", 150, 160, { valor: { recibida: null, actual: "II", exigida: "III" } }),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  it("REQ-RED-008: acepta otra capa en los mismos km, el contiguo, otro ramal, la otra vía y uno que dejó de regir antes", async () => {
    await insertar("carga-por-eje", 0, 10, { valor: { toneladas: 20 } });
    await insertar("velocidad", 10, 20);
    await insertar("velocidad", 0, 10, { ramal: "cc" });
    await insertar("velocidad", 0, 10, { desde: "2020-01-01", hasta: "2026-07-01" });
    await insertar("clase", 200, 100, { via: "descendente", valor: { recibida: null, actual: "II", exigida: "III" } });
  });

  it("REQ-RED-009: la base rechaza una clase de vía que no es I, II, III ni IV", async () => {
    await expect(
      insertar("clase", 300, 400, { valor: { recibida: null, actual: "V", exigida: "III" } }),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("la base rechaza el DELETE, el TRUNCATE y pisar un segmento; la baja se pone una sola vez", async () => {
    await expect(base.pool.query("delete from red_ferroviaria.segmentos_de_capa")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.pool.query("truncate red_ferroviaria.segmentos_de_capa")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(base.pool.query("truncate red_ferroviaria.filas_del_anexo_iii")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.pool.query(
        `update red_ferroviaria.segmentos_de_capa set valor = '{"kmPorHora": 90}' where capa = 'velocidad'`,
      ),
    ).rejects.toMatchObject({ code: "23001" });
    const { rows } = await insertar("regimen", 0, 10, { valor: { regimen: "tarifa-regulada" } });
    await base.pool.query("update red_ferroviaria.segmentos_de_capa set vigente_hasta = '2027-01-01' where id = $1", [
      rows[0].id,
    ]);
    await expect(
      base.pool.query("update red_ferroviaria.segmentos_de_capa set vigente_hasta = '2028-01-01' where id = $1", [
        rows[0].id,
      ]),
    ).rejects.toMatchObject({ code: "23001" });
  });
});
