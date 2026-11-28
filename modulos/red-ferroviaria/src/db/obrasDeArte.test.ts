// La migración de las obras de arte y los activos (0012) contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: la base es la última línea de defensa de REQ-RED-017 a REQ-RED-019 (valores del pliego, una sola
// calificación de inventario inicial por OdA, ubicación puntual o lineal) y nada se borra ni se pisa (contrato 24.3.3).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let obraId: string;

const obra = (fila: number, columnas = "tipo, tablero", valores = "'puente-metalico', 'abierto'") =>
  base.pool.query(
    `insert into red_ferroviaria.obras_de_arte (linea, ramal, km, ${columnas}, alcance, vigente_desde, archivo, pagina,
       fila, texto, datos, importacion_id)
     values ('san-martin', 'sb', 130.2, ${valores}, 'concesion', '2026-01-01', 'oda.csv', 28, $1, '28;1', '{}', 1)
     returning id`,
    [fila],
  );

const calificacion = (origen: string, inspector: string | null, valor = "bueno") =>
  base.pool.query(
    `insert into red_ferroviaria.calificaciones_de_obras_de_arte (obra_de_arte_id, calificacion, valor_original, fecha,
       origen, inspector, actor)
     values ($1, $2, 'B', '2026-01-01', $3, $4, 'usuario:prueba') returning id`,
    [obraId, valor, origen, inspector],
  );

const activo = (ubicacion: string, valores: string) =>
  base.pool.query(
    `insert into red_ferroviaria.activos (linea, ramal, clase, ${ubicacion}, descripcion, fuente, vigente_desde, actor)
     values ('belgrano', 'c', 'drenaje', ${valores}, 'Cuneta', 'Relevamiento', '2026-01-01', 'usuario:prueba')`,
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  obraId = (await obra(1)).rows[0].id;
  await calificacion("inventario-inicial", null);
});

afterAll(() => base?.cerrar());

describe("obras_de_arte, calificaciones_de_obras_de_arte y activos", () => {
  it("REQ-RED-017: la base rechaza un tipo, un tablero o una provincia que no son del pliego", async () => {
    await expect(obra(2, "tipo", "'pasarela'")).rejects.toMatchObject({ code: "23514" });
    await expect(obra(3, "tablero", "'semiabierto'")).rejects.toMatchObject({ code: "23514" });
    await expect(obra(4, "provincia", "'Santa Fe'")).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-018: la calificación del inventario inicial es una sola por OdA y una inspección lleva inspector", async () => {
    await expect(calificacion("inventario-inicial", null, "malo")).rejects.toMatchObject({ code: "23505" });
    await expect(calificacion("inspeccion", null)).rejects.toMatchObject({ code: "23514" });
    await expect(calificacion("inspeccion", "Ing. Pérez", "muy bueno")).rejects.toMatchObject({ code: "23514" });
    await calificacion("inspeccion", "Ing. Pérez", "regular");
  });

  it("REQ-RED-018: una calificación no se pisa ni se borra, y una OdA tampoco", async () => {
    await expect(
      base.pool.query(
        `update red_ferroviaria.calificaciones_de_obras_de_arte set calificacion = 'malo' where obra_de_arte_id = $1`,
        [obraId],
      ),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(
      base.pool.query(`delete from red_ferroviaria.calificaciones_de_obras_de_arte where obra_de_arte_id = $1`, [
        obraId,
      ]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.pool.query(`update red_ferroviaria.obras_de_arte set tablero = 'cerrado' where id = $1`, [obraId]),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(base.pool.query("truncate red_ferroviaria.obras_de_arte")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-RED-019: un activo es puntual o lineal, no las dos cosas ni ninguna, y de una clase de la taxonomía", async () => {
    await activo("km", "12.5");
    await activo("km_desde, km_hasta", "10, 12");
    await expect(activo("km, km_desde, km_hasta", "1, 10, 12")).rejects.toMatchObject({ code: "23514" });
    await expect(activo("km_desde, km_hasta", "12, 10")).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.activos (linea, ramal, clase, km, descripcion, fuente, vigente_desde, actor)
         values ('belgrano', 'c', 'obra-de-arte', 1, 'x', 'y', '2026-01-01', 'usuario:prueba')`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(base.pool.query("delete from red_ferroviaria.activos")).rejects.toMatchObject({ code: "42501" });
  });
});
