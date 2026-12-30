// La migración 0031 (T1-420; REQ-RED-012 y REQ-RED-033) contra una base efímera real que ya tenía estaciones cargadas, con
// y sin límites de patio y con posición.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { puntosALaFecha } from "../aplicacion/puntos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const PUNTOS = "red_ferroviaria.correcciones_de_puntos";
const POSICIONES = "red_ferroviaria.correcciones_de_posiciones";

let base: BaseDePrueba;
let antes: unknown[];
type Atributos = [tipo: string, inicio: string | null, fin: string | null];
const corregir = (anterior: Atributos, valor: Atributos, caso = "mal-cargado") =>
  base.poolApp.query(
    `insert into ${PUNTOS} (estacion_id, tipo_anterior, patio_km_inicio_anterior, patio_km_fin_anterior, tipo,
       patio_km_inicio, patio_km_fin, caso, vigente_desde, cambio_id)
     values (1, $1, $2, $3, $4, $5, $6, $7, '2026-01-01', 1)`,
    [...anterior, ...valor, caso],
  );
const ubicar = (anterior: (number | null)[], valor: (number | string | null)[], caso = "mal-cargado") =>
  base.poolApp.query(
    `insert into ${POSICIONES} (estacion_id, latitud_anterior, longitud_anterior, latitud, longitud, latitud_original,
       longitud_original, caso, vigente_desde, cambio_id)
     values (1, $1, $2, $3, $4, $5, $6, $7, '2026-01-01', 1)`,
    [...anterior, ...valor, caso],
  );
const cargado = async () =>
  (
    await base.pool.query(
      `select to_jsonb(p) as punto, to_jsonb(c) as posicion from red_ferroviaria.puntos_de_la_red p
         left join red_ferroviaria.coordenadas_de_puntos c using (estacion_id) order by p.estacion_id`,
    )
  ).rows;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0030" } : f)));
  await base.pool.query("insert into red.lineas (codigo, nombre) values ('urquiza', 'Urquiza')");
  await base.pool.query("insert into red.ramales (id, linea, nombre) values ('uc', 'urquiza', 'UC')");
  await base.pool.query("insert into red.estaciones (ramal, nombre) values ('uc', 'Una'), ('uc', 'Patio')");
  await base.pool.query(
    `insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde)
     select id, ramal, case nombre when 'Una' then 1 else 3 end, '2026-01-01' from red.estaciones`,
  );
  await base.pool.query(
    `insert into red_ferroviaria.puntos_de_la_red (estacion_id, linea, ramal, tipo, patio_km_inicio, patio_km_fin, fuente, actor)
     select id, 'urquiza', ramal, case nombre when 'Una' then 'estacion' else 'patio' end,
            case nombre when 'Patio' then 4 end, case nombre when 'Patio' then 2 end, 'Anexo 1', 'usuario:x'
       from red.estaciones`,
  );
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
     values ('urquiza', 'anexo-2', 'a2.csv', repeat('a', 64), '2026-01-01', '{}', 'usuario:x') returning id`,
  );
  await base.pool.query(
    `insert into red_ferroviaria.coordenadas_de_puntos (estacion_id, linea, archivo, pagina, fila, texto, datos,
       latitud_original, longitud_original, latitud, longitud, importacion_id)
     select id, 'urquiza', 'a2.csv', 55, 1, 'fila', '{}', 'S', 'O', -31.5, -58.25, $1 from red.estaciones where nombre = 'Una'`,
    [rows[0].id],
  );
  antes = await cargado();
  await base.migrar(fuentes);
});
afterAll(() => base?.cerrar());

describe("0031: las correcciones de una estación", () => {
  it("REQ-RED-012: no toca lo cargado, y se lee igual que antes, con y sin límites de patio", async () => {
    expect(antes).toHaveLength(2);
    expect(await cargado()).toEqual(antes);
    const puntos = await puntosALaFecha(base.db, { fecha: "2026-06-15" });
    expect(puntos.map((p) => [p.nombre, p.tipo, p.limitesDePatio, p.coordenadas])).toEqual([
      [
        ...["Una", "estacion", null],
        {
          ...{ latitud: -31.5, longitud: -58.25, latitudOriginal: "S", longitudOriginal: "O" },
          origen: { linea: "urquiza", archivo: "a2.csv", pagina: 55, fila: 1 },
        },
      ],
      ["Patio", "patio", { kmInicio: 4, kmFin: 2 }, null],
    ]);
  });

  it("REQ-RED-012: un patio lleva los dos límites, distintos, y los demás tipos ninguno; el valor cambia", async () => {
    const estacion: Atributos = ["estacion", null, null];
    for (const [anterior, valor, caso] of [
      [estacion, ["patio", null, null]],
      [estacion, ["patio", "2", null]],
      [estacion, ["patio", "2", "2"]],
      [estacion, ["puerto", "2", "4"]],
      [estacion, ["playa", null, null]],
      [estacion, estacion],
      [["patio", null, null], estacion],
      [estacion, ["puerto", null, null], "otro"],
    ] as [Atributos, Atributos, string?][]) {
      await expect(corregir(anterior, valor, caso), `${valor} ${caso}`).rejects.toMatchObject({ code: "23514" });
    }
    await corregir(estacion, ["patio", "2", "4"]);
  });

  it("REQ-RED-012: una posición va entera, dentro de rango y distinta; sacarla es solo de una mal cargada", async () => {
    const [A, NADA] = [
      [-31.5, -58.25],
      [null, null],
    ];
    for (const [anterior, valor, caso] of [
      [A, [-31, null, "S", "O"]],
      [A, [-31, -58, null, "O"]],
      [A, [-91, -58, "S", "O"]],
      [A, [-31, -181, "S", "O"]],
      [A, [-31.5, -58.25, "S", "O"]],
      [NADA, [null, null, null, null]],
      [A, [null, null, null, null], "cambio"],
      [
        [-31, null],
        [-31, -58, "S", "O"],
      ],
    ] as [(number | null)[], (number | string | null)[], string?][]) {
      await expect(ubicar(anterior, valor, caso), `${valor} ${caso}`).rejects.toMatchObject({ code: "23514" });
    }
    await ubicar(A as number[], [null, null, null, null]);
  });

  it("REQ-RED-033: no se borran, no se vacían y no se cambian, tampoco como dueño de la base", async () => {
    for (const tabla of [PUNTOS, POSICIONES]) {
      for (const orden of [`delete from ${tabla}`, `truncate ${tabla}`, `update ${tabla} set caso = 'cambio'`]) {
        await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
        await expect(base.pool.query(orden), orden).rejects.toThrow(/no admite|no se pisa/);
      }
      expect((await base.pool.query(`select caso from ${tabla}`)).rows).toEqual([{ caso: "mal-cargado" }]);
    }
  });
});
