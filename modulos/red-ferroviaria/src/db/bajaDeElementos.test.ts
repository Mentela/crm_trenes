// La migración 0028 (T1-514) contra una base efímera real que ya tenía una estación, un paso a nivel, una obra de arte y
// segmentos de capa.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const BAJAS = "red_ferroviaria.bajas_de_elementos";
const TABLAS = [
  "red.estaciones",
  "red_ferroviaria.pasos_a_nivel",
  "red_ferroviaria.obras_de_arte",
  "red_ferroviaria.segmentos_de_capa",
  "red_ferroviaria.cambios",
];

let base: BaseDePrueba;
let antes: Record<string, unknown[]>;
const cargado = async () => {
  const todo: Record<string, unknown[]> = {};
  for (const tabla of TABLAS) {
    todo[tabla] = (await base.pool.query(`select to_jsonb(t) as fila from ${tabla} t order by id`)).rows;
  }
  return todo;
};
type Consulta = { query: BaseDePrueba["poolApp"]["query"] };
const cambio = async (
  recurso: string,
  tipo: string,
  { motivo = "Mal cargado", acto = null }: { motivo?: string | null; acto?: string | null } = {},
  en: Consulta = base.poolApp,
): Promise<string> => {
  const { rows } = await en.query(
    `insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, fundamento, autor, retroactivo)
     values ($1, $2, '2026-01-01', $3, $4, $5, 'usuario:x', $6) returning id`,
    [recurso, tipo, acto, acto === null ? null : "2026-01-01", motivo, motivo !== null],
  );
  return rows[0].id;
};
const darDeBaja = (
  tipo: string,
  id: number,
  cambioId: string,
  en: Consulta = base.poolApp,
  capa: string | null = null,
) =>
  en.query(
    `insert into ${BAJAS} (tipo, elemento_id, linea, ramal, km_desde, km_hasta, capa, cambio_id)
     values ($1, $2, 'urquiza', 'uc', 10, 10, $4, $3)`,
    [tipo, id, cambioId, capa],
  );
const marcar = (segmentoId: number, cambioId: string, en: Consulta = base.poolApp) =>
  en.query("update red_ferroviaria.segmentos_de_capa set reemplazada_por = $2 where segmento_id = $1", [
    segmentoId,
    cambioId,
  ]);
/** Corre `pasos` en una transacción de `crm_app` y la confirma: ahí corren los controles diferidos. */
async function enTransaccion(pasos: (c: Consulta) => Promise<unknown>) {
  const c = await base.poolApp.connect();
  try {
    await c.query("begin");
    await pasos(c);
    await c.query("commit");
  } catch (error) {
    await c.query("rollback");
    throw error;
  } finally {
    c.release();
  }
}
const sacarSegmento = (id: number, capa: string, mas: Parameters<typeof cambio>[2] = {}) =>
  enTransaccion(async (c) => {
    const cambioId = await cambio(`segmento/${id}`, "baja-de-segmento", mas, c);
    await darDeBaja("segmento-de-capa", id, cambioId, c, capa);
    await marcar(id, cambioId, c);
  });

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0027" } : f)));
  await base.pool.query(`
    insert into red.lineas (codigo, nombre) values ('urquiza', 'Urquiza');
    insert into red.ramales (id, linea, nombre) values ('uc', 'urquiza', 'UC'), ('u2', 'urquiza', 'U2');
    insert into red.estaciones (ramal, nombre) values ('uc', 'Federal');
    insert into red_ferroviaria.importaciones (linea, listado, archivo, huella, vigente_desde, informe, actor)
      values ('urquiza', 'pasos-a-nivel', 'p.csv', repeat('a', 64), '2026-01-01', '{}', 'usuario:x');
    insert into red_ferroviaria.pasos_a_nivel (linea, ramal, km, archivo, pagina, fila, texto, datos, importacion_id)
      values ('urquiza', 'uc', 10, 'p.csv', 40, 1, 'x', '{}', 1), ('urquiza', 'u2', 10, 'p.csv', 40, 2, 'x', '{}', 1);
    insert into red_ferroviaria.obras_de_arte (linea, ramal, km, alcance, estados, vigente_desde, archivo, pagina, fila, texto, datos,
        importacion_id) values ('urquiza', 'uc', 10, 'concesion', '{}', '2026-01-01', 'o.csv', 30, 1, 'x', '{}', 1);
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, fundamento, autor, retroactivo)
      values ('importacion/1', 'anexo-iii', '2026-01-01', 'anexo', 'usuario:x', true);
    insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, via, km_desde, km_hasta, valor, cambio_id,
        vigente_desde)
      values ('urquiza', 'uc', 'velocidad', 'unica', 0, 50, '{"kmPorHora": 30}', 1, '2026-01-01'),
             ('urquiza', 'uc', 'intervencion', 'unica', 0, 50, '{"intervencion": "renovacion"}', 1, '2026-01-01'),
             ('urquiza', 'uc', 'clase', 'unica', 0, 50, '{"recibida": null, "actual": "I", "exigida": "III"}', 1, '2026-01-01');`);
  antes = await cargado();
  await base.migrar(fuentes);
});
afterAll(() => base?.cerrar());

describe("0028-baja-de-elementos-mal-cargados", () => {
  it("REQ-RED-004: no toca nada de lo ya cargado, y `crm_app` lee y agrega bajas pero no las cambia ni las borra", async () => {
    for (const tabla of TABLAS) expect(antes[tabla], tabla).not.toEqual([]);
    expect(await cargado()).toEqual(antes);
    const { rows } = await base.pool.query(`
      select pg_get_userbyid(n.relowner) = pg_get_userbyid(l.relowner) as mismo_dueno,
             has_table_privilege('crm_app', n.oid, 'select, insert') as lee_y_agrega,
             has_table_privilege('crm_app', n.oid, 'update') or has_table_privilege('crm_app', n.oid, 'delete')
               or has_table_privilege('crm_app', n.oid, 'truncate') as cambia
        from pg_class n, pg_class l
       where n.oid = '${BAJAS}'::regclass and l.oid = 'red_ferroviaria.tramos'::regclass`);
    expect(rows[0]).toEqual({ mismo_dueno: true, lee_y_agrega: true, cambia: false });
  });

  it("REQ-RED-004: pide su cambio con motivo, el elemento en su ramal, y se registra una sola vez", async () => {
    await expect(darDeBaja("paso-a-nivel", 1, "999")).rejects.toMatchObject({
      constraint: "baja_de_elemento_sin_motivo",
    });
    for (const otro of [
      cambio("paso-a-nivel/1", "baja"),
      cambio("paso-a-nivel/2", "baja-de-paso-a-nivel"),
      cambio("obra-de-arte/1", "baja-de-obra-de-arte"),
      cambio("paso-a-nivel/1", "baja-de-paso-a-nivel", { motivo: null, acto: "Nota 1" }),
    ]) {
      await expect(darDeBaja("paso-a-nivel", 1, await otro)).rejects.toMatchObject({
        constraint: "baja_de_elemento_sin_motivo",
      });
    }
    for (const [tipo, id] of [
      ["paso-a-nivel", 2],
      ["paso-a-nivel", 99],
      ["obra-de-arte", 99],
      ["estacion", 99],
    ] as const) {
      const suyo = await cambio(`${tipo}/${id}`, `baja-de-${tipo}`);
      await expect(darDeBaja(tipo, id, suyo), `${tipo}/${id}`).rejects.toMatchObject({
        constraint: "baja_de_elemento_desconocido",
      });
    }
    for (const tipo of ["estacion", "paso-a-nivel", "obra-de-arte"]) {
      await darDeBaja(tipo, 1, await cambio(`${tipo}/1`, `baja-de-${tipo}`));
      await expect(darDeBaja(tipo, 1, await cambio(`${tipo}/1`, `baja-de-${tipo}`)), tipo).rejects.toMatchObject({
        constraint: "bajas_de_elementos_una_vez",
      });
    }
    await expect(base.pool.query(`update ${BAJAS} set km_desde = 1`)).rejects.toMatchObject({ code: "23001" });
    for (const orden of [`delete from ${BAJAS}`, `truncate ${BAJAS}`]) {
      await expect(base.pool.query(orden), orden).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-RED-033: el acto, si está, no va en blanco", async () => {
    for (const acto of ["", "   "]) {
      const suyo = await cambio("paso-a-nivel/2", "baja-de-paso-a-nivel", { acto });
      await expect(darDeBaja("paso-a-nivel", 2, suyo), `«${acto}»`).rejects.toMatchObject({
        constraint: "baja_de_elemento_con_acto_en_blanco",
      });
    }
  });

  it("REQ-RED-004: la baja de un segmento y la marca de sus versiones van juntas o no va ninguna", async () => {
    await expect(
      enTransaccion(async (c) => marcar(1, await cambio("segmento/1", "baja-de-segmento", {}, c), c)),
    ).rejects.toMatchObject({ constraint: "baja_de_segmento_incompleta" });
    await expect(
      enTransaccion(async (c) =>
        darDeBaja("segmento-de-capa", 1, await cambio("segmento/1", "baja-de-segmento", {}, c), c, "velocidad"),
      ),
    ).rejects.toMatchObject({ constraint: "baja_de_segmento_incompleta" });
    // Marcarla con otro cambio sigue pidiendo la versión que la reemplaza (0022 y 0023).
    await expect(
      enTransaccion(async (c) => marcar(1, await cambio("segmento/1", "correccion-de-velocidad", {}, c), c)),
    ).rejects.toMatchObject({ code: "23514" });
    const insertar = (segmento: number | null) =>
      base.poolApp.query(
        `insert into red_ferroviaria.segmentos_de_capa (segmento_id, linea, ramal, capa, via, km_desde, km_hasta, valor,
           cambio_id, vigente_desde)
         values ($1, 'urquiza', 'uc', 'velocidad', 'unica', 0, 50, '{"kmPorHora": 30}', 1, '2026-01-01')`,
        [segmento],
      );
    await expect(insertar(null)).rejects.toMatchObject({ code: "23P01" });
    await sacarSegmento(1, "velocidad");
    await sacarSegmento(2, "intervencion");
    await expect(insertar(1)).rejects.toMatchObject({ constraint: "segmento_dado_de_baja" });
    // Sus km quedan libres para otro.
    await insertar(null);
  });

  it("REQ-RED-009: un segmento con la clase exigida no sale sin un acto", async () => {
    await expect(sacarSegmento(3, "clase")).rejects.toMatchObject({ constraint: "clase_exigida_sin_acto" });
    for (const acto of ["", "   "]) {
      await expect(sacarSegmento(3, "clase", { acto }), `«${acto}»`).rejects.toMatchObject({ code: "23514" });
    }
    await sacarSegmento(3, "clase", { acto: "Nota AC 12/2026" });
  });
});
