// La migración de los pasos a nivel (0010) contra una base efímera real (ADR 0006), migrada con todo el monorepo: la
// base es la última línea de defensa de REQ-RED-013 (una sola versión de los atributos de un PaN rige cada día, valores
// del pliego) y nada de lo que se carga se borra ni se pisa (contrato 24.3.3).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");

let base: BaseDePrueba;
let pasoId: string;

function version(desde: string, hasta: string | null, proteccion: string | null = "barrera-manual") {
  return base.pool.query(
    `insert into red_ferroviaria.atributos_de_pasos_a_nivel (paso_a_nivel_id, proteccion, zona_urbana, cambio_id,
       vigente_desde, vigente_hasta)
     values ($1, $2, true, 1, $3, $4) returning id`,
    [pasoId, proteccion, desde, hasta],
  );
}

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
  await version("2026-01-01", "2026-03-01");
});

afterAll(() => base?.cerrar());

describe("pasos_a_nivel y atributos_de_pasos_a_nivel", () => {
  it("REQ-RED-013: la base rechaza dos versiones de los atributos de un PaN que rigen a la vez", async () => {
    await expect(version("2026-02-01", null)).rejects.toMatchObject({ code: "23P01" });
    await version("2026-03-01", null, "barrera-automatica");
  });

  it("REQ-RED-013: la base rechaza una protección, un tipo o una provincia que no son del pliego", async () => {
    await expect(version("2030-01-01", null, "semiautomatica")).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, tipo, provincia, archivo, pagina, fila, texto,
           datos, importacion_id)
         values ('urquiza', 'uc', 1, 'ferroviario', null, 'pan.csv', 40, 2, '', '{}', 1)`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, provincia, archivo, pagina, fila, texto, datos,
           importacion_id)
         values ('urquiza', 'uc', 1, 'Entre Ríos', 'pan.csv', 40, 3, '', '{}', 1)`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-004: una fila del anexo es una sola por línea, página y fila", async () => {
    await expect(
      base.pool.query(
        `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, archivo, pagina, fila, texto, datos,
           importacion_id)
         values ('urquiza', 'uc', 300, 'otro.csv', 40, 1, '', '{}', 2)`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-RED-013: un PaN y sus versiones no se borran ni se pisan; a una versión solo se le pone la baja, una vez", async () => {
    await expect(base.pool.query("delete from red_ferroviaria.pasos_a_nivel")).rejects.toThrow(/no admite DELETE/);
    await expect(base.pool.query("truncate red_ferroviaria.pasos_a_nivel")).rejects.toThrow(/no admite TRUNCATE/);
    await expect(base.pool.query("update red_ferroviaria.pasos_a_nivel set km = 1")).rejects.toThrow(/no se pisa/);
    await expect(base.pool.query("delete from red_ferroviaria.atributos_de_pasos_a_nivel")).rejects.toThrow(
      /no admite DELETE/,
    );
    await expect(base.pool.query("truncate red_ferroviaria.atributos_de_pasos_a_nivel")).rejects.toThrow(
      /no admite TRUNCATE/,
    );
    await expect(
      base.pool.query("update red_ferroviaria.atributos_de_pasos_a_nivel set proteccion = 'fonoluminosa'"),
    ).rejects.toThrow(/no se pisa/);
    await expect(
      base.pool.query(
        "update red_ferroviaria.atributos_de_pasos_a_nivel set vigente_hasta = '2027-01-01' where vigente_hasta is not null",
      ),
    ).rejects.toThrow(/ya tiene su baja/);
    await base.pool.query(
      "update red_ferroviaria.atributos_de_pasos_a_nivel set vigente_hasta = '2027-01-01' where vigente_hasta is null",
    );
  });

  it("REQ-RED-013: un campo fijo solo pasa de «sin dato» a un valor, una vez y con su completado registrado (0014)", async () => {
    const { rows } = await base.pool.query(
      `insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, denominacion, provincia, sin_dato, archivo, pagina,
         fila, texto, datos, importacion_id)
       values ('urquiza', 'uc', 250, 'Calle 9', 'AR-E', '{"tipo": "Paso a nivel", "caracter": ""}', 'pan.csv', 40, 9,
         '40;9', '{}', 1)
       returning id`,
    );
    const id = rows[0].id;
    const completar = (sentencia: string) =>
      base.pool.query(`update red_ferroviaria.pasos_a_nivel set ${sentencia} where id = $1`, [id]);
    const registrar = (campo: string, valor: string) =>
      base.pool.query(
        `insert into red_ferroviaria.datos_fijos_completados_de_pasos (paso_a_nivel_id, campo, valor, texto_del_anexo,
           fundamento, actor)
         values ($1, $2, $3, '', 'Relevamiento', 'usuario:1')`,
        [id, campo, valor],
      );
    // Sin su completado registrado, no.
    await expect(completar(`tipo = 'vehicular', sin_dato = sin_dato - 'tipo'`)).rejects.toThrow(
      /fundamento registrado/,
    );
    await registrar("tipo", "vehicular");
    // Ni con otro valor que el registrado, ni dejando el campo «sin dato», ni pisando el texto del anexo de otro.
    await expect(completar(`tipo = 'peatonal', sin_dato = sin_dato - 'tipo'`)).rejects.toThrow(/fundamento registrado/);
    await expect(completar(`tipo = 'vehicular'`)).rejects.toThrow(/no puede seguir «sin dato»/);
    await expect(completar(`sin_dato = sin_dato || '{"caracter": "otro"}'`)).rejects.toThrow(/no se pisa/);
    await completar(`tipo = 'vehicular', sin_dato = sin_dato - 'tipo'`);
    // Un valor cargado (del anexo o completado) no se pisa ni vuelve a «sin dato».
    await expect(completar(`provincia = 'AR-W'`)).rejects.toThrow(/provincia ya tiene valor/);
    await expect(completar(`tipo = null`)).rejects.toThrow(/tipo ya tiene valor/);
    // Una sola vez por PaN y campo.
    await expect(registrar("tipo", "peatonal")).rejects.toMatchObject({ code: "23505" });
    const { rows: leido } = await base.pool.query(
      "select tipo, caracter, sin_dato from red_ferroviaria.pasos_a_nivel where id = $1",
      [id],
    );
    expect(leido[0]).toEqual({ tipo: "vehicular", caracter: null, sin_dato: { caracter: "" } });
    await expect(base.pool.query("delete from red_ferroviaria.datos_fijos_completados_de_pasos")).rejects.toThrow(
      /no admite DELETE/,
    );
    await expect(
      base.pool.query("update red_ferroviaria.datos_fijos_completados_de_pasos set valor = 'peatonal'"),
    ).rejects.toThrow(/no se pisa/);
  });
});
