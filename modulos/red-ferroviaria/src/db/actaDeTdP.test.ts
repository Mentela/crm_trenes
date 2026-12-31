// La tabla de las Actas de TdP (migración 0020; T1-421; REQ-RED-022) contra una base efímera: la base también exige que
// confirme otra persona, que se responda una sola vez y que se congele lo que se registró. Se prueba con el dueño de la
// base, que pasa por las mismas restricciones que la aplicación, menos la de congelar: esa, con crm_app y crm_worker.
import path from "node:path";
import { crearPool } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const A = "a".repeat(64);
const B = "b".repeat(64);
let base: BaseDePrueba;
let claves = 0;

const registrar = async (linea: string, mas: { estado?: string } = {}): Promise<string> => {
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.actas_de_tdp (linea, fecha_del_acta, referencia_del_acta, archivo_clave,
       archivo_version, archivo_huella, archivo_tamano, huella_del_inventario, huella_del_resto, registrada_por, estado, formato, sal)
     values ($1, '2026-06-15', 'Acta 1', $2, 'v1', $3, 10, $3, $4, 'usuario:ana', $5, 2, $4) returning id`,
    [linea, `acta-${++claves}.pdf`, A, B, mas.estado ?? "pendiente"],
  );
  return rows[0].id;
};
const congelar = async (linea: string, huella = A): Promise<string> => {
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
     values ($1, '2026-06-15', 'Acta 1', jsonb_build_object('sal', $3::text), $2, 'usuario:beto') returning id`,
    [linea, huella, B],
  );
  return rows[0].id;
};
const confirmar = (id: string, inventario: string | null, quien: string) =>
  base.pool.query(
    `update red_ferroviaria.actas_de_tdp
        set estado = 'confirmada', respondida_por = $2, respondida_en = now(), inventario_id = $3 where id = $1`,
    [id, quien, inventario],
  );
const descartar = (id: string, motivo: string | null) =>
  base.pool.query(
    `update red_ferroviaria.actas_de_tdp
        set estado = 'descartada', respondida_por = 'usuario:ana', respondida_en = now(), motivo_del_descarte = $2
      where id = $1`,
    [id, motivo],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
});
afterAll(() => base?.cerrar());

describe("actas de TdP", () => {
  it("REQ-RED-022: la base rechaza que confirme quien registró, con cualquier escritura de su id", async () => {
    const acta = await registrar("urquiza");
    const inventario = await congelar("urquiza");
    for (const quien of ["usuario:ana", " Usuario:ANA ", "usuario: Ana"]) {
      await expect(confirmar(acta, inventario, quien)).rejects.toMatchObject({
        constraint: "actas_de_tdp_confirma_otra_persona",
      });
    }
    await confirmar(acta, inventario, "usuario:beto");
    // Respondida, no cambia más.
    await expect(descartar(acta, "Tarde")).rejects.toMatchObject({ code: "23001" });
  });

  it("REQ-RED-022: se confirma solo con el inventario de esa acta y de esa red", async () => {
    const acta = await registrar("belgrano");
    await expect(confirmar(acta, null, "usuario:beto")).rejects.toMatchObject({ code: "23514" });
    const deOtraLinea = await congelar("san-martin");
    await expect(confirmar(acta, deOtraLinea, "usuario:beto")).rejects.toMatchObject({ code: "23514" });
    const deOtraRed = await congelar("belgrano", B);
    await expect(confirmar(acta, deOtraRed, "usuario:beto")).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-RED-022: ni la API ni el worker congelan una línea sin un acta pendiente de otra persona", async () => {
    const worker = crearPool({ url: base.urlWorker, max: 1 });
    const congelarComo = (pool: typeof worker, autor: string, huella = A) =>
      pool.query(
        `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
         values ('roca', '2026-06-15', 'Acta 1', '{}', $1, $2)`,
        [huella, autor],
      );
    try {
      for (const pool of [base.poolApp, worker]) {
        await expect(congelarComo(pool, "usuario:beto")).rejects.toMatchObject({ code: "42501" });
      }
      await registrar("roca");
      for (const pool of [base.poolApp, worker]) {
        await expect(congelarComo(pool, "usuario: Ana")).rejects.toMatchObject({ code: "42501" });
        await expect(congelarComo(pool, "usuario:beto", B)).rejects.toMatchObject({ code: "42501" });
      }
      await congelarComo(base.poolApp, "usuario:beto");
    } finally {
      await worker.end();
    }
  });

  it("REQ-RED-022: nace pendiente, una sola por línea; se descarta con motivo, no se borra ni se cambia", async () => {
    await expect(registrar("mitre", { estado: "confirmada" })).rejects.toMatchObject({ code: "23514" });
    const acta = await registrar("mitre");
    await expect(registrar("mitre")).rejects.toMatchObject({ constraint: "actas_de_tdp_una_pendiente" });
    await expect(descartar(acta, null)).rejects.toMatchObject({ constraint: "actas_de_tdp_respuesta_completa" });
    await expect(
      base.pool.query("update red_ferroviaria.actas_de_tdp set referencia_del_acta = 'Otra' where id = $1", [acta]),
    ).rejects.toMatchObject({ code: "23001" });
    await descartar(acta, "Mal cargada");
    await registrar("mitre");
    await expect(base.pool.query("delete from red_ferroviaria.actas_de_tdp")).rejects.toThrow();
    await expect(base.pool.query("truncate red_ferroviaria.actas_de_tdp")).rejects.toThrow();
  });
});
