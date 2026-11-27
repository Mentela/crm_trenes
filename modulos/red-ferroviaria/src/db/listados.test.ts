// La migración de la importación de listados (0005) contra una base efímera real (ADR 0006): una fila del listado es
// una sola por línea, página y fila; la longitud es la diferencia de progresivas; dentro de la concesión hay tramo y
// fuera no; y nada se borra ni se pisa (contrato 24.3.3).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let importacion: string;

function insertarFila(fila: number, opciones: { kmHasta?: number; longitud?: number; alcance?: string } = {}) {
  const { kmHasta = 10, longitud = 10, alcance = "fuera-de-la-concesion" } = opciones;
  return base.pool.query(
    `insert into red_ferroviaria.tramos_del_listado (linea, ramal, codigo_de_ramal, km_desde, km_hasta, longitud,
       longitud_impresa, situacion, alcance, archivo, pagina, fila, texto, importacion_id)
     values ('urquiza', 'uc', 'UC', 0, $1, $2, 10, 'en-operacion', $3, 'anexo', 22, $4, 'texto', $5)`,
    [kmHasta, longitud, alcance, fila, importacion],
  );
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
     values ('urquiza', 'ramales', 'anexo', repeat('a', 64), '2026-07-01', '{}', 'usuario:1') returning id`,
  );
  importacion = rows[0].id;
  await insertarFila(1);
});

afterAll(() => base?.cerrar());

describe("tramos_del_listado e importaciones", () => {
  it("REQ-RED-004: la base no deja cargar dos veces la misma fila de un listado", async () => {
    await expect(insertarFila(1)).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-RED-002: la base exige que la longitud sea la diferencia de progresivas y que el tramo tenga largo", async () => {
    await expect(insertarFila(2, { longitud: 9 })).rejects.toMatchObject({ code: "23514" });
    await expect(insertarFila(3, { kmHasta: 0, longitud: 0 })).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-002: una fila dentro de la concesión necesita su tramo de la red, y el tramo tiene que existir", async () => {
    await expect(insertarFila(4, { alcance: "concesion" })).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.tramos_del_listado (linea, ramal, codigo_de_ramal, km_desde, km_hasta, longitud,
           longitud_impresa, situacion, alcance, tramo_id, archivo, pagina, fila, texto, importacion_id)
         values ('urquiza', 'uc', 'UC', 0, 10, 10, 10, 'en-operacion', 'concesion', 999999, 'anexo', 22, 5, 'texto', $1)`,
        [importacion],
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("la base rechaza el DELETE, el TRUNCATE y el UPDATE de las importaciones y de sus filas", async () => {
    for (const tabla of ["tramos_del_listado", "importaciones"]) {
      await expect(base.pool.query(`delete from red_ferroviaria.${tabla}`)).rejects.toMatchObject({ code: "42501" });
      await expect(base.pool.query(`truncate red_ferroviaria.${tabla} cascade`)).rejects.toMatchObject({
        code: "42501",
      });
      await expect(base.pool.query(`update red_ferroviaria.${tabla} set archivo = 'otro'`)).rejects.toMatchObject({
        code: "23001",
      });
    }
  });
});
