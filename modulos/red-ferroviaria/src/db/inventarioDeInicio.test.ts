// La migración del inventario de inicio y de las discrepancias del informe inicial contra una base efímera real (ADR
// 0006), migrada con todo el monorepo como crm_migrador (ADR 0011): la base es la última línea de defensa de que el
// inventario congelado no se edita (REQ-RED-022; contrato 9.6.7) y de que una discrepancia después del cierre del
// informe inicial está fuera de término (REQ-RED-023; contrato 6.3.5).
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const HUELLA = "b".repeat(64);

let base: BaseDePrueba;

// Congelan con el dueño de la base: desde T1-421 la aplicación no congela una línea sin un acta pendiente de otra persona
// (lo prueba `actaDeTdP.test.ts`).
const insertarInventario = (linea: string, huella = HUELLA) =>
  base.pool.query<{ id: string }>(
    `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
     values ($1, '2027-03-01', 'Acta TdP 1/2027', '{"elementos": []}', $2, 'usuario:x') returning id::text as id`,
    [linea, huella],
  );

// El inventario de inicio de una línea, si todavía no lo tiene: la base exige el de la línea antes de asentar una
// discrepancia o cerrar su informe inicial (REQ-RED-023; contrato 6.1.1 y 6.3.5).
const asegurarInventario = (linea: string, fechaDeTdP = "2027-03-01") =>
  base.pool.query(
    `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
     values ($1, $2, 'Acta TdP 1/2027', '{"elementos": []}', $3, 'usuario:x') on conflict (linea) do nothing`,
    [linea, fechaDeTdP, HUELLA],
  );

const insertarDiscrepancia = (linea: string, valores: Record<string, unknown> = {}) => {
  const v = {
    tipo: "correccion",
    atributo: "proteccion",
    valorOriginal: '"barrera-manual"',
    valorNuevo: '"senalizacion-pasiva"',
    observacion: null,
    relevadoEl: "2027-03-10",
    ...valores,
  };
  return base.poolApp.query(
    `insert into red_ferroviaria.discrepancias_del_informe_inicial
            (linea, elemento_tipo, elemento_id, ramal, km_desde, km_hasta, tipo, atributo, valor_original, valor_nuevo,
             observacion, relevado_el, acta, fotos, autor)
     values ($1, 'paso-a-nivel', 1, 'c', 1.5, 1.5, $2, $3, $4, $5, $6, $7, 'Acta 3', '[]', 'usuario:x')`,
    [linea, v.tipo, v.atributo, v.valorOriginal, v.valorNuevo, v.observacion, v.relevadoEl],
  );
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
});

afterAll(() => base?.cerrar());

describe("inventarios de inicio", () => {
  it("REQ-RED-022: el inventario congelado no se edita ni se borra, ni con la aplicación ni con el migrador", async () => {
    const id = (await insertarInventario("belgrano")).rows[0]?.id;
    for (const pool of [base.poolApp, base.pool]) {
      await expect(
        pool.query("update red_ferroviaria.inventarios_de_inicio set huella = $1 where id = $2", ["c".repeat(64), id]),
      ).rejects.toMatchObject({ message: expect.stringMatching(/UPDATE|permission denied/) });
      await expect(
        pool.query(`update red_ferroviaria.inventarios_de_inicio set contenido = '{"elementos": [1]}' where id = $1`, [
          id,
        ]),
      ).rejects.toBeTruthy();
      await expect(
        pool.query("delete from red_ferroviaria.inventarios_de_inicio where id = $1", [id]),
      ).rejects.toBeTruthy();
    }
    await expect(
      base.pool.query("update red_ferroviaria.inventarios_de_inicio set acta = 'Otra' where id = $1", [id]),
    ).rejects.toMatchObject({ code: "23001", message: expect.stringContaining("congelado") });
    await expect(base.pool.query("truncate red_ferroviaria.inventarios_de_inicio")).rejects.toMatchObject({
      code: "42501",
    });
    const { rows } = await base.pool.query<{ huella: string; acta: string }>(
      "select huella, acta from red_ferroviaria.inventarios_de_inicio where id = $1",
      [id],
    );
    expect(rows).toEqual([{ huella: HUELLA, acta: "Acta TdP 1/2027" }]);
  });

  it("REQ-RED-022: uno por línea y con una huella SHA-256", async () => {
    await insertarInventario("urquiza");
    await expect(insertarInventario("urquiza")).rejects.toMatchObject({ code: "23505" });
    await expect(insertarInventario("san-martin", "no-es-una-huella")).rejects.toMatchObject({ code: "23514" });
  });
});

describe("discrepancias del informe inicial", () => {
  beforeAll(async () => {
    for (const linea of ["belgrano", "san-martin", "urquiza"]) await asegurarInventario(linea);
  });

  it("REQ-RED-023: una corrección lleva el valor original y uno nuevo distinto; una observación, su texto", async () => {
    await expect(insertarDiscrepancia("belgrano")).resolves.toBeTruthy();
    await expect(insertarDiscrepancia("belgrano", { valorNuevo: '"barrera-manual"' })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(insertarDiscrepancia("belgrano", { valorOriginal: null })).rejects.toMatchObject({ code: "23514" });
    await expect(
      insertarDiscrepancia("belgrano", {
        tipo: "observacion-de-estado",
        atributo: null,
        valorOriginal: null,
        valorNuevo: null,
        observacion: "Barrera sin funcionar",
      }),
    ).resolves.toBeTruthy();
    await expect(
      insertarDiscrepancia("belgrano", { tipo: "observacion-de-estado", valorOriginal: null, valorNuevo: null }),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-023: cerrado el informe inicial de la línea, la base rechaza una discrepancia nueva como fuera de término", async () => {
    await expect(insertarDiscrepancia("san-martin")).resolves.toBeTruthy();
    await base.poolApp.query(
      `insert into red_ferroviaria.cierres_del_informe_inicial (linea, cerrado_el, acta, autor)
       values ('san-martin', '2027-03-20', 'Acta de cierre 1', 'usuario:x')`,
    );
    await expect(insertarDiscrepancia("san-martin")).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("fuera de término"),
    });
    // Otra línea sigue abierta.
    await expect(insertarDiscrepancia("urquiza")).resolves.toBeTruthy();
    // El cierre tampoco se edita ni se borra.
    await expect(
      base.pool.query("update red_ferroviaria.cierres_del_informe_inicial set cerrado_el = '2027-03-31'"),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(base.pool.query("delete from red_ferroviaria.cierres_del_informe_inicial")).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-RED-023: una discrepancia asentada no se edita ni se borra", async () => {
    await expect(
      base.pool.query("update red_ferroviaria.discrepancias_del_informe_inicial set valor_nuevo = '\"fonoluminosa\"'"),
    ).rejects.toMatchObject({ code: "23001" });
    await expect(
      base.pool.query("delete from red_ferroviaria.discrepancias_del_informe_inicial"),
    ).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      base.poolApp.query("delete from red_ferroviaria.discrepancias_del_informe_inicial"),
    ).rejects.toBeTruthy();
  });
});

describe("relevamiento y cierre del informe inicial desde la TdP", () => {
  const cerrar = (linea: string, cerradoEl: string) =>
    base.poolApp.query(
      `insert into red_ferroviaria.cierres_del_informe_inicial (linea, cerrado_el, acta, autor)
       values ($1, $2, 'Acta de cierre 2', 'usuario:x')`,
      [linea, cerradoEl],
    );

  it("REQ-RED-023: la base rechaza una discrepancia relevada antes de la TdP de la línea; desde la TdP la admite", async () => {
    await asegurarInventario("tdp-relevamiento", "2027-04-01");
    await expect(insertarDiscrepancia("tdp-relevamiento", { relevadoEl: "2027-03-31" })).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("anterior a la TdP"),
    });
    await expect(insertarDiscrepancia("tdp-relevamiento", { relevadoEl: "2027-04-01" })).resolves.toBeTruthy();
  });

  it("REQ-RED-023: la base rechaza una discrepancia de una línea sin inventario de inicio", async () => {
    await expect(insertarDiscrepancia("tdp-sin-inventario")).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("sin inventario de inicio"),
    });
    await expect(cerrar("tdp-sin-inventario", "2027-05-01")).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("sin inventario de inicio"),
    });
  });

  it("REQ-RED-023: la base rechaza un cierre anterior a la TdP o a la última discrepancia relevada de la línea", async () => {
    await asegurarInventario("tdp-cierre", "2027-04-01");
    await expect(cerrar("tdp-cierre", "2027-03-31")).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("anterior a la TdP"),
    });
    await insertarDiscrepancia("tdp-cierre", { relevadoEl: "2027-04-15" });
    await expect(cerrar("tdp-cierre", "2027-04-14")).rejects.toMatchObject({
      code: "23001",
      message: expect.stringContaining("anterior a la última discrepancia relevada"),
    });
    await expect(cerrar("tdp-cierre", "2027-04-15")).resolves.toBeTruthy();
  });
});
