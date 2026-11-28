// La migración de la condición legal y la autoridad vial de los PaN (0011) contra una base efímera real (ADR 0006),
// migrada con todo el monorepo: la base es la última línea de defensa de REQ-RED-014 y REQ-RED-015 (un cruce
// autorizado tiene antecedente, una sola versión rige cada día, valores del pliego) y nada se borra ni se pisa
// (contrato 24.3.3): a un PaN y a sus versiones solo se les pone la baja, una vez.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let pasoId: string;

const condicion = (desde: string, hasta: string | null, valor = "no-autorizado", antecedente: string | null = null) =>
  base.pool.query(
    `insert into red_ferroviaria.condiciones_legales_de_pasos (paso_a_nivel_id, condicion, antecedente, cambio_id,
       vigente_desde, vigente_hasta)
     values ($1, $2, $3, 1, $4, $5) returning id`,
    [pasoId, valor, antecedente, desde, hasta],
  );

const autoridad = (desde: string, hasta: string | null, nivel = "municipal") =>
  base.pool.query(
    `insert into red_ferroviaria.autoridades_viales_de_pasos (paso_a_nivel_id, nivel, nombre, cambio_id, vigente_desde,
       vigente_hasta)
     values ($1, $2, 'Municipalidad de Concordia', 1, $3, $4) returning id`,
    [pasoId, nivel, desde, hasta],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, denominacion, provincia, tipo, caracter, archivo,
       pagina, fila, texto, datos, importacion_id)
     values ('urquiza', 'uc', 245.3, 'Ruta 14', 'AR-E', 'vehicular', 'publico', 'pan.csv', 40, 1, '40;1', '{}', 1)
     returning id`,
  );
  pasoId = rows[0].id;
  await condicion("2026-01-01", "2026-03-01");
  await autoridad("2026-01-01", "2026-03-01");
});

afterAll(() => base?.cerrar());

describe("condiciones_legales_de_pasos, acciones legales, autoridades viales y señales colocadas", () => {
  it("REQ-RED-014: la base rechaza un cruce autorizado sin antecedente, una condición que no es del pliego y dos que rigen a la vez", async () => {
    await expect(condicion("2026-03-01", null, "autorizado")).rejects.toMatchObject({ code: "23514" });
    await expect(condicion("2026-03-01", null, "irregular")).rejects.toMatchObject({ code: "23514" });
    await expect(condicion("2026-02-01", null)).rejects.toMatchObject({ code: "23P01" });
    await condicion("2026-03-01", null, "autorizado", "Res. 7/1981");
  });

  it("REQ-RED-014: una acción legal lleva fecha, tipo y constancia", async () => {
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.acciones_legales_de_pasos (paso_a_nivel_id, fecha, tipo, constancia, actor)
         values ($1, '2026-02-01', 'Denuncia', ' ', 'usuario:1')`,
        [pasoId],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await base.pool.query(
      `insert into red_ferroviaria.acciones_legales_de_pasos (paso_a_nivel_id, fecha, tipo, constancia, actor)
       values ($1, '2026-02-01', 'Denuncia', 'Expte. 1', 'usuario:1')`,
      [pasoId],
    );
  });

  it("REQ-RED-015: la base rechaza una autoridad vial o una señal que no son del pliego y dos autoridades a la vez", async () => {
    await expect(autoridad("2026-03-01", null, "barrial")).rejects.toMatchObject({ code: "23514" });
    await expect(autoridad("2026-02-01", null)).rejects.toMatchObject({ code: "23P01" });
    await autoridad("2026-03-01", null, "provincial");
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.senales_colocadas_en_pasos (paso_a_nivel_id, senal, fecha, constancia, actor)
         values ($1, 'p2', '2026-02-01', 'OT 1', 'usuario:1')`,
        [pasoId],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const senal = `insert into red_ferroviaria.senales_colocadas_en_pasos (paso_a_nivel_id, senal, fecha, constancia,
         actor) values ($1, 'p3', '2026-02-01', 'OT 1', 'usuario:1')`;
    await base.pool.query(senal, [pasoId]);
    await expect(base.pool.query(senal, [pasoId])).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-RED-014: nada se borra ni se pisa; al PaN y a sus versiones solo se les pone la baja, una vez", async () => {
    for (const tabla of [
      "condiciones_legales_de_pasos",
      "acciones_legales_de_pasos",
      "autoridades_viales_de_pasos",
      "senales_colocadas_en_pasos",
    ]) {
      await expect(base.pool.query(`delete from red_ferroviaria.${tabla}`)).rejects.toThrow(/no admite DELETE/);
      await expect(base.pool.query(`truncate red_ferroviaria.${tabla}`)).rejects.toThrow(/no admite TRUNCATE/);
    }
    await expect(
      base.pool.query("update red_ferroviaria.condiciones_legales_de_pasos set condicion = 'no-autorizado'"),
    ).rejects.toThrow(/no se pisa/);
    await expect(base.pool.query("update red_ferroviaria.acciones_legales_de_pasos set tipo = 'otra'")).rejects.toThrow(
      /no se pisa/,
    );
    await expect(base.pool.query("update red_ferroviaria.senales_colocadas_en_pasos set senal = 'p1'")).rejects.toThrow(
      /no se pisa/,
    );
    await expect(
      base.pool.query("update red_ferroviaria.autoridades_viales_de_pasos set nombre = 'x'"),
    ).rejects.toThrow(/no se pisa/);
    await expect(base.pool.query("update red_ferroviaria.pasos_a_nivel set km = 1")).rejects.toThrow(/no se pisa/);

    await base.pool.query("update red_ferroviaria.pasos_a_nivel set vigente_hasta = '2026-06-01' where id = $1", [
      pasoId,
    ]);
    await expect(
      base.pool.query("update red_ferroviaria.pasos_a_nivel set vigente_hasta = '2026-07-01' where id = $1", [pasoId]),
    ).rejects.toThrow(/ya tiene su baja/);
    await expect(
      base.pool.query(
        "update red_ferroviaria.condiciones_legales_de_pasos set vigente_hasta = '2026-04-01' where vigente_desde = '2026-01-01'",
      ),
    ).rejects.toThrow(/ya tiene su baja/);
  });
});
