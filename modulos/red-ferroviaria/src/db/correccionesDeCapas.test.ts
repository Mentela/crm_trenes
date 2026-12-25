// La migración 0022 (T1-444) contra una base efímera real y con el rol `crm_app`: una versión reemplazada no se borra ni
// se pisa, no cuenta para la superposición y sus días los cubre otra; la clase exigida no cambia sin acto.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
let base: BaseDePrueba;
let motivo: string;
let sinMotivo: string;
let km = 0;
let original: string;

const cambio = async (fundamento: string | null, acto: string | null, tipo = "correccion-de-clase") => {
  const { rows } = await base.pool.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, acto, acto_fecha, autor, retroactivo)
     values ('segmento/1', $3, '2026-01-01', $1, $2::text,
             case when $2::text is null then null else date '2026-01-01' end, 'usuario:x', false) returning id::text`,
    [fundamento, acto, tipo],
  );
  return rows[0].id as string;
};
type Fila = {
  via?: string;
  hastaKm?: number;
  de?: string;
  desde?: string;
  hasta?: string | null;
  exigida?: string;
  cambioId?: string;
};
const insertar = async (quien: { query: BaseDePrueba["poolApp"]["query"] }, fila: Fila = {}) => {
  const {
    de = null,
    desde = "2026-01-01",
    hasta = null,
    exigida = "III",
    cambioId = motivo,
    via = "unica",
    hastaKm = km + 10,
  } = fila;
  const { rows } = await quien.query(
    `insert into red_ferroviaria.segmentos_de_capa
       (segmento_id, linea, ramal, capa, km_desde, km_hasta, valor, cambio_id, vigente_desde, vigente_hasta, via)
     values ($1, 'urquiza', 'uc', 'clase', $2, $3, $4::jsonb, $5, $6, $7, $8) returning id::text`,
    [de, km, hastaKm, JSON.stringify({ recibida: null, actual: "II", exigida }), cambioId, desde, hasta, via],
  );
  return rows[0].id as string;
};

/** Reemplaza una versión (la original, si no se dice otra) en una transacción de `crm_app` y agrega las versiones pedidas. */
async function reemplazar(nuevas: Fila[], cambioId = motivo, version = original) {
  const cliente = await base.poolApp.connect();
  try {
    await cliente.query("begin");
    await cliente.query("update red_ferroviaria.segmentos_de_capa set reemplazada_por = $1 where id = $2", [
      cambioId,
      version,
    ]);
    for (const nueva of nuevas) await insertar(cliente as never, { de: original, ...nueva });
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  } finally {
    cliente.release();
  }
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  motivo = await cambio("Mal transcripto", null);
  sinMotivo = await cambio(null, "Resolución AC 1/2026");
});
afterAll(() => base?.cerrar());
beforeEach(async () => {
  km += 10;
  original = await insertar(base.poolApp);
});

describe("versiones reemplazadas de segmentos_de_capa", () => {
  it("REQ-RED-033: la versión nueva ocupa los días de la reemplazada, que queda guardada", async () => {
    await reemplazar([{ hasta: "2026-02-01" }, { desde: "2026-02-01" }]);
    const { rows } = await base.pool.query(
      `select reemplazada_por is not null as reemplazada from red_ferroviaria.segmentos_de_capa
        where segmento_id = $1 order by id`,
      [original],
    );
    expect(rows.map((r) => r.reemplazada)).toEqual([true, false, false]);
  });

  it("REQ-RED-033: no se confirma si algún día de la reemplazada queda sin versión", async () => {
    for (const nuevas of [[], [{ desde: "2026-02-01" }], [{ hasta: "2026-02-01" }, { desde: "2026-02-02" }]]) {
      await expect(reemplazar(nuevas)).rejects.toMatchObject({ code: "23514", constraint: "reemplazo_sin_version" });
    }
  });

  it("REQ-RED-033: el reemplazo lleva motivo, se pone una vez, no se saca y ninguna versión nace reemplazada", async () => {
    await expect(reemplazar([{}], sinMotivo)).rejects.toMatchObject({ constraint: "reemplazo_sin_motivo" });
    await reemplazar([{}]);
    for (const valor of [null, sinMotivo]) {
      await expect(
        base.poolApp.query("update red_ferroviaria.segmentos_de_capa set reemplazada_por = $1 where id = $2", [
          valor,
          original,
        ]),
      ).rejects.toMatchObject({ code: "23001" });
    }
    await expect(
      base.poolApp.query(
        `insert into red_ferroviaria.segmentos_de_capa
           (linea, ramal, capa, km_desde, km_hasta, valor, cambio_id, vigente_desde, reemplazada_por)
         values ('urquiza', 'uc', 'velocidad', 0, 1, '{"kmPorHora": 30}', $1, '2026-01-01', $1)`,
        [motivo],
      ),
    ).rejects.toMatchObject({ constraint: "version_nueva_ya_reemplazada" });
  });

  it("REQ-RED-008: dos versiones que valen siguen sin poder encimarse", async () => {
    await expect(insertar(base.poolApp, { de: original })).rejects.toMatchObject({ code: "23P01" });
    await reemplazar([{}]);
    await expect(insertar(base.poolApp)).rejects.toMatchObject({ code: "23P01" });
  });

  it("REQ-RED-009: reemplazar una versión tampoco cambia la clase exigida sin un acto", async () => {
    await expect(reemplazar([{ exigida: "II" }])).rejects.toMatchObject({ constraint: "clase_exigida_sin_acto" });
    const conActo = await cambio("Mal transcripta", "Resolución AC 2/2026");
    await reemplazar([{ exigida: "II", cambioId: conActo }]);
  });

  it("REQ-RED-009: reemplazar una versión con exigida tampoco le mueve los km ni la vía sin un acto", async () => {
    const conActo = await cambio("Mal medida", "Resolución AC 2/2026");
    for (const mueve of [{ hastaKm: km + 5 }, { via: "ascendente" }]) {
      await expect(reemplazar([mueve])).rejects.toMatchObject({ constraint: "clase_exigida_sin_acto" });
    }
    await reemplazar([{ via: "ascendente", hastaKm: km + 5, cambioId: conActo }]);
  });

  it("REQ-RED-009: la exigida se compara con lo que se reemplaza, no con una versión que ya se había reemplazado", async () => {
    const conActo = await cambio("Mal medida", "Resolución AC 2/2026");
    const vigentes = async () => {
      const { rows } = await base.pool.query(
        `select id::text from red_ferroviaria.segmentos_de_capa
          where segmento_id = $1 and reemplazada_por is null order by vigente_desde`,
        [original],
      );
      return rows.map((r) => r.id as string);
    };
    // La original, con otros km y otro inicio, queda reemplazada; un cambio que no los toca no pide el acto.
    await reemplazar([{ desde: "2025-12-01", hastaKm: km + 5, cambioId: conActo }]);
    const [corregida] = await vigentes();
    await base.poolApp.query("update red_ferroviaria.segmentos_de_capa set vigente_hasta = $1 where id = $2", [
      "2026-05-01",
      corregida,
    ]);
    await insertar(base.poolApp, { de: original, desde: "2026-05-01", hastaKm: km + 5 });
    // Volver a la exigida de la versión de antes tampoco pasa sin el acto: se reemplaza la que decía otra.
    const [, segunda] = await vigentes();
    const otra = { desde: "2026-05-01", hastaKm: km + 5 };
    await reemplazar([{ ...otra, exigida: "IV", cambioId: conActo }], motivo, segunda);
    const [, tercera] = await vigentes();
    await expect(reemplazar([otra], motivo, tercera)).rejects.toMatchObject({ constraint: "clase_exigida_sin_acto" });
  });

  it("REQ-RED-033: qué cambio respalda cada dato no se pisa después", async () => {
    await expect(
      base.poolApp.query("update red_ferroviaria.segmentos_de_capa set respaldos = $1 where id = $2", [
        JSON.stringify({ "valor/exigida": motivo }),
        original,
      ]),
    ).rejects.toMatchObject({ code: "23001" });
  });

  it("REQ-RED-033: solo corregir el inicio deja sin versión los días de antes, y con exigida pide el acto", async () => {
    const inicio = await cambio("Fecha mal cargada", null, "correccion-del-inicio");
    const conActo = await cambio("Fecha mal cargada", "Resolución AC 2/2026", "correccion-del-inicio");
    const adelante = { desde: "2026-02-01" };
    await expect(reemplazar([adelante], inicio)).rejects.toMatchObject({ constraint: "clase_exigida_sin_acto" });
    // Ni un hueco en el medio, ni quedarse sin ninguna.
    for (const nuevas of [[], [{ hasta: "2026-02-01" }, { desde: "2026-02-02" }], [{ hasta: "2026-02-01" }]]) {
      await expect(reemplazar(nuevas, conActo)).rejects.toMatchObject({ constraint: "reemplazo_sin_version" });
    }
    await expect(reemplazar([{ desde: "2025-12-01" }], inicio)).rejects.toMatchObject({
      constraint: "clase_exigida_sin_acto",
    });
    await reemplazar([adelante], conActo);
  });
});
