// La migración de la conformidad de las correcciones del informe inicial contra una base efímera real (ADR 0006),
// migrada con todo el monorepo como crm_migrador (ADR 0011): la conformidad y las correcciones que cubre son solo de
// alta (T1-210; ADR 0017, A + D), una corrección tiene a lo sumo una y solo una corrección de la misma línea la lleva.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const H = (c: string) => c.repeat(64);

let base: BaseDePrueba;

const insertarDiscrepancia = async (linea: string, tipo = "correccion") =>
  (
    await base.poolApp.query<{ id: string }>(
      `insert into red_ferroviaria.discrepancias_del_informe_inicial
              (linea, elemento_tipo, elemento_id, ramal, km_desde, km_hasta, tipo, atributo, valor_original, valor_nuevo,
               observacion, relevado_el, acta, fotos, autor)
       values ($1, 'paso-a-nivel', 1, 'c', 1.5, 1.5, $2, $3, $4, $5, $6, '2027-03-10', 'Acta 3', '[]', 'usuario:x')
       returning id::text as id`,
      tipo === "correccion"
        ? [linea, tipo, "proteccion", '"barrera-manual"', '"senalizacion-pasiva"', null]
        : [linea, tipo, null, null, null, "Barrera rota"],
    )
  ).rows[0]?.id as string;

let numero = 0;
const insertarConformidad = async (linea = "belgrano", destinatarios = '["cnrt", "bcyl"]') => {
  numero += 1;
  const id = `cdc_00000000-0000-0000-0000-${String(numero).padStart(12, "0")}`;
  await base.poolApp.query(
    `insert into red_ferroviaria.conformidades_de_correcciones
            (id, linea, huella_del_contenido, parte, representante, cargo, fecha_de_la_conformidad, acta_clave,
             acta_version, acta_huella, acta_tamano, medio, destinatarios, fecha_de_envio, constancia_clave,
             constancia_version, constancia_huella, constancia_tamano, cargada_por, auditoria_secuencia,
             auditoria_huella)
     values ($1, $2, $3, 'bcyl', 'Pedro Ruiz', 'Gerente', '2027-03-18', 'red/acta.pdf', 'v1', $4, 10,
             'carta-documento', $5, '2027-03-19', 'red/constancia.pdf', 'v1', $6, 10, 'usuario:y', 1, $7)`,
    [id, linea, H("a"), H("b"), destinatarios, H("c"), H("d")],
  );
  return id;
};

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  // La base exige el inventario de inicio de la línea, con la TdP no posterior al relevamiento (REQ-RED-023).
  // Lo congela el dueño de la base: la aplicación necesita un acta pendiente de otra persona (T1-421).
  for (const linea of ["belgrano", "urquiza"]) {
    await base.pool.query(
      `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
       values ($1, '2027-03-01', 'Acta TdP 1/2027', '{"elementos": []}', $2, 'usuario:x')`,
      [linea, H("e")],
    );
  }
});

afterAll(() => base?.cerrar());

describe("conformidades de correcciones", () => {
  it("REQ-RED-022: la conformidad y lo que cubre no se editan ni se borran, ni con la aplicación ni con el migrador", async () => {
    const discrepancia = await insertarDiscrepancia("belgrano");
    const conformidad = await insertarConformidad();
    await base.poolApp.query(
      "insert into red_ferroviaria.correcciones_conformes (discrepancia_id, conformidad_id) values ($1, $2)",
      [discrepancia, conformidad],
    );
    for (const pool of [base.poolApp, base.pool]) {
      await expect(
        pool.query("update red_ferroviaria.conformidades_de_correcciones set parte = 'cnrt' where id = $1", [
          conformidad,
        ]),
      ).rejects.toBeTruthy();
      await expect(
        pool.query("delete from red_ferroviaria.conformidades_de_correcciones where id = $1", [conformidad]),
      ).rejects.toBeTruthy();
      await expect(
        pool.query("update red_ferroviaria.correcciones_conformes set conformidad_id = $1", [conformidad]),
      ).rejects.toBeTruthy();
      await expect(pool.query("delete from red_ferroviaria.correcciones_conformes")).rejects.toBeTruthy();
      await expect(pool.query("truncate red_ferroviaria.correcciones_conformes cascade")).rejects.toBeTruthy();
      await expect(pool.query("truncate red_ferroviaria.conformidades_de_correcciones cascade")).rejects.toBeTruthy();
    }
    const { rows } = await base.pool.query("select count(*)::int as n from red_ferroviaria.correcciones_conformes");
    expect(rows[0]).toEqual({ n: 1 });
  });

  it("REQ-RED-023: una corrección tiene a lo sumo una conformidad; una observación de estado o una corrección de otra línea, ninguna", async () => {
    const discrepancia = await insertarDiscrepancia("belgrano");
    const primera = await insertarConformidad();
    const segunda = await insertarConformidad();
    const cubrir = (d: string, c: string) =>
      base.poolApp.query(
        "insert into red_ferroviaria.correcciones_conformes (discrepancia_id, conformidad_id) values ($1, $2)",
        [d, c],
      );
    await cubrir(discrepancia, primera);
    await expect(cubrir(discrepancia, segunda)).rejects.toMatchObject({ code: "23505" });
    await expect(
      cubrir(await insertarDiscrepancia("belgrano", "observacion-de-estado"), segunda),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(cubrir(await insertarDiscrepancia("urquiza"), segunda)).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-023: la huella se comunica a la CNRT y a BCyL (contrato 34.3)", async () => {
    await expect(insertarConformidad("belgrano", '["cnrt"]')).rejects.toMatchObject({ code: "23514" });
  });
});
