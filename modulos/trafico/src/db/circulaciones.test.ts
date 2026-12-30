// Las circulaciones en la base (T2-05; REQ-TRA-004; ADR 0006 y 0011): la máquina de estados y la separación de funciones
// valen sin importar quién escriba, y nada se cambia ni se borra. Con `crm_app`.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ESTADOS_DE_CIRCULACION,
  ESTADOS_INFORMADOS,
  type FuenteDeTransicion,
  TRANSICIONES,
} from "../dominio/circulaciones.ts";
import { desfaseEnSegundos } from "../dominio/desfases.ts";
import { fuenteDeMigracionesTrafico } from "./migraciones.ts";

let base: BaseDePrueba;
/** Una circulación cargada con la migración 0005, antes de la 0006 (T2-88). */
const ANTERIOR = 900;
/** Una con fracción de segundo en la salida, cargada con la 0006, antes de la 0007 (T2-102). */
const CON_FRACCION = 901;
beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([{ ...fuenteDeMigracionesTrafico, hasta: "0005" }]);
  await enUna(
    circulacion(ANTERIOR, { tren: "5012 " }),
    paso(ANTERIOR, 1, null, "programada", { hora_del_hecho: "2027-03-01T10:00:00Z" }),
    paso(ANTERIOR, 2, "programada", "alistada", { fuente: "operador", hora_del_hecho: "2026-03-01T15:00:00Z" }),
    paso(ANTERIOR, 3, "alistada", "lista_para_partir", { hora_del_hecho: "2027-03-01T15:00:30Z" }),
  );
  await base.migrar([{ ...fuenteDeMigracionesTrafico, hasta: "0006" }]);
  await enUna(
    circulacion(CON_FRACCION, { salida_programada: "2027-03-01T15:00:00.500Z" }),
    paso(CON_FRACCION, 1, null, "programada"),
  );
  await base.migrar([fuenteDeMigracionesTrafico]);
});
afterAll(() => base?.cerrar());

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const cir = (n: number) => `cir_${uuid(n)}`;
const EN = "2027-03-01T15:00:00Z";
let siguiente = 0;

const insertar = (tabla: string, valores: Record<string, unknown>): [string, unknown[]] => [
  `insert into trafico.${tabla} (${Object.keys(valores).join(", ")}) values (${Object.keys(valores).map((_, i) => `$${i + 1}`)})`,
  Object.values(valores),
];
const alcance = { empresa_id: "concesionaria", operador_empresa_id: "op", linea: "belgrano", ramal: "c3" };
const circulacion = (n: number, cambios = {}) =>
  insertar("circulaciones", {
    id: cir(n),
    ...alcance,
    tren: "5012",
    salida_programada: EN,
    programada_por: "usuario:ana",
    programada_en: EN,
    ...cambios,
  });
const paso = (n: number, orden: number, desde: string | null, hacia: string, cambios = {}) =>
  insertar("transiciones_de_circulacion", {
    id: `trc_${uuid(++siguiente)}`,
    circulacion_id: cir(n),
    ...alcance,
    orden,
    desde,
    hacia,
    fuente: orden === 1 ? "cct" : "stc",
    informada_por: "usuario:ana",
    hora_del_hecho: EN,
    hora_de_recepcion: EN,
    ...cambios,
  });
async function enUna(...sentencias: [string, unknown[]][]) {
  const c = await base.poolApp.connect();
  try {
    await c.query("begin");
    for (const [texto, valores] of sentencias) await c.query(texto, valores);
    await c.query("commit");
  } catch (error) {
    await c.query("rollback");
    throw error;
  } finally {
    c.release();
  }
}
/** Marca de cada paso de una circulación, como quedó en la base. */
const marcas = async (n: number) =>
  (
    await base.poolApp.query<{ desfase_segundos: number | null }>(
      "select desfase_segundos from trafico.transiciones_de_circulacion where circulacion_id = $1 order by orden",
      [cir(n)],
    )
  ).rows.map((f) => f.desfase_segundos);
const programada = (n: number) => enUna(circulacion(n), paso(n, 1, null, "programada"));

describe("las circulaciones en la base", () => {
  it("REQ-TRA-004: nace programada, una vez, por el CCT y con el alcance de su circulación", async () => {
    await expect(enUna(circulacion(1))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(circulacion(1), paso(1, 1, null, "alistada"))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(circulacion(1), paso(1, 1, null, "programada", { fuente: "stc" }))).rejects.toMatchObject({
      code: "23514",
    });
    await expect(enUna(circulacion(1), paso(1, 1, null, "programada", { linea: "urquiza" }))).rejects.toMatchObject({
      code: "23503",
    });
    await programada(1);
    await expect(enUna(paso(1, 1, null, "programada"))).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-TRA-004: admite las mismas transiciones que el dominio, una sola por orden y cada una desde la anterior", async () => {
    /** El camino más corto hasta cada estado. */
    const hasta: Record<string, string[]> = { programada: ["programada"] };
    for (const estado of ESTADOS_DE_CIRCULACION) {
      for (const hacia of TRANSICIONES[estado]) hasta[hacia] ??= [...(hasta[estado] as string[]), hacia];
    }
    let n = 100;
    for (const desde of ESTADOS_DE_CIRCULACION) {
      for (const hacia of ESTADOS_INFORMADOS) {
        const camino = hasta[desde] as string[];
        n += 1;
        const intento = enUna(
          circulacion(n),
          ...camino.map((estado, i) => paso(n, i + 1, camino[i - 1] ?? null, estado)),
          paso(n, camino.length + 1, desde, hacia),
        );
        if (TRANSICIONES[desde].includes(hacia)) await intento;
        else await expect(intento, `${desde} > ${hacia}`).rejects.toMatchObject({ code: "23514" });
      }
    }
    await programada(2);
    // Está programada: no sale de «alistada», no se saltea un orden ni se repite.
    await expect(enUna(paso(2, 2, "alistada", "lista_para_partir"))).rejects.toMatchObject({ code: "23503" });
    await expect(enUna(paso(2, 3, "programada", "alistada"))).rejects.toMatchObject({ code: "23503" });
    await enUna(paso(2, 2, "programada", "alistada"));
    await expect(enUna(paso(2, 2, "programada", "cancelada"))).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-TRA-004: un operador no cancela, y una persona no cancela sin motivo", async () => {
    await programada(3);
    const cancelar = (cambios: object) => enUna(paso(3, 2, "programada", "cancelada", cambios));
    await expect(cancelar({ fuente: "operador", motivo: "x" })).rejects.toMatchObject({ code: "23514" });
    await expect(cancelar({ fuente: "carga_manual" })).rejects.toMatchObject({ code: "23514" });
    await cancelar({ fuente: "carga_manual", motivo: "Sin locomotora" });
  });

  it("REQ-TRA-004: la base rechaza «con AUV», «en marcha» y «cerrada» informadas por un operador, y las admite de los otros canales", async () => {
    const camino = ["programada", "alistada", "lista_para_partir", "con_auv", "en_marcha", "arribada", "cerrada"];
    let n = 300;
    for (const hacia of ["con_auv", "en_marcha", "cerrada"]) {
      const orden = camino.indexOf(hacia) + 1;
      const llevar = async (fuente: string) => {
        n += 1;
        await enUna(
          circulacion(n),
          ...camino.slice(0, orden - 1).map((estado, i) => paso(n, i + 1, camino[i - 1] ?? null, estado)),
        );
        return enUna(paso(n, orden, camino[orden - 2] as string, hacia, { fuente }));
      };
      // La restricción que lo rechaza es la de la separación de funciones, no la de la máquina de estados.
      await expect(llevar("operador"), hacia).rejects.toMatchObject({
        code: "23514",
        constraint: "el_operador_no_controla",
      });
      for (const fuente of ["stc", "carga_manual"]) await llevar(fuente);
    }
  });

  it("REQ-TRA-004: nada se cambia ni se borra, ni con la dueña; y cada tabla lleva su alcance con índice", async () => {
    for (const [tabla, columna] of [
      ["circulaciones", "tren"],
      ["transiciones_de_circulacion", "motivo"],
    ]) {
      for (const sentencia of [
        `update trafico.${tabla} set ${columna} = 'x'`,
        `delete from trafico.${tabla}`,
        `truncate trafico.${tabla} cascade`,
      ]) {
        await expect(base.poolApp.query(sentencia), sentencia).rejects.toMatchObject({ code: "42501" });
        await expect(base.pool.query(sentencia), sentencia).rejects.toMatchObject({
          code: "42501",
          message: expect.stringContaining("no admite"),
        });
      }
      const { rowCount } = await base.pool.query(
        "select 1 from pg_indexes where schemaname = 'trafico' and tablename = $1 and indexdef like '%(empresa_id, linea, ramal)%'",
        [tabla],
      );
      expect(rowCount, tabla).toBe(1);
    }
  });

  it("REQ-TRA-036: lo que ya estaba guardado también queda marcado, con sus dos horas como llegaron", async () => {
    expect(await marcas(ANTERIOR)).toEqual([null, -365 * 86_400, null]);
    const { rows } = await base.poolApp.query(
      "select hora_del_hecho, hora_de_recepcion from trafico.transiciones_de_circulacion where circulacion_id = $1 and orden = 2",
      [cir(ANTERIOR)],
    );
    expect(rows).toEqual([
      { hora_del_hecho: new Date("2026-03-01T15:00:00Z"), hora_de_recepcion: new Date("2027-03-01T15:00:00Z") },
    ]);
  });

  it("REQ-TRA-036: la base marca lo mismo que el dominio, y la marca no la pone quien escribe", async () => {
    const recepcion = new Date(EN);
    const casos = [0, 30_000, 30_001, -30_000, -30_001, 86_400_000, -365 * 86_400_000, 45_123].flatMap((ms) =>
      (["stc", "carga_manual", "operador"] as FuenteDeTransicion[]).map((fuente) => ({
        fuente,
        hecho: new Date(recepcion.getTime() + ms),
      })),
    );
    for (const [i, { fuente, hecho }] of casos.entries()) {
      await programada(400 + i);
      await enUna(paso(400 + i, 2, "programada", "alistada", { fuente, hora_del_hecho: hecho }));
      const esperada = desfaseEnSegundos(fuente, hecho, recepcion);
      expect(await marcas(400 + i), `${fuente} ${hecho.toISOString()}`).toEqual([null, esperada]);
    }
    await expect(enUna(paso(400, 3, "alistada", "lista_para_partir", { desfase_segundos: 0 }))).rejects.toMatchObject({
      code: "428C9",
    });
  });

  it("REQ-TRA-004: un número de tren nuevo no entra con espacios en los bordes; lo que ya estaba queda como vino", async () => {
    for (const tren of ["5012 ", " 5012"]) {
      await expect(enUna(circulacion(5, { tren }), paso(5, 1, null, "programada"))).rejects.toMatchObject({
        code: "23514",
      });
    }
    const { rows } = await base.poolApp.query("select tren from trafico.circulaciones where id = $1", [cir(ANTERIOR)]);
    expect(rows).toEqual([{ tren: "5012 " }]);
  });

  it("REQ-TRA-004: una salida nueva no entra con fracción de segundo; la que ya estaba queda como vino", async () => {
    for (const salida of ["2027-03-01T15:00:00.500Z", "2027-03-01T15:00:00.000001Z"]) {
      await expect(
        enUna(circulacion(6, { salida_programada: salida }), paso(6, 1, null, "programada")),
        salida,
      ).rejects.toMatchObject({ code: "23514", constraint: "salida_sin_fraccion_de_segundo" });
    }
    const { rows } = await base.poolApp.query("select salida_programada from trafico.circulaciones where id = $1", [
      cir(CON_FRACCION),
    ]);
    expect(rows).toEqual([{ salida_programada: new Date("2027-03-01T15:00:00.500Z") }]);
  });

  it("REQ-PLA-003: el motivo no va marcado reservado: queda en claro, igual que en la auditoría (T1-503)", async () => {
    const { rows } = await base.pool.query<{ marca: string }>(
      `select col_description('trafico.transiciones_de_circulacion'::regclass, attnum) as marca
         from pg_attribute where attrelid = 'trafico.transiciones_de_circulacion'::regclass and attname = 'motivo'`,
    );
    expect(rows[0]?.marca).toMatch(/^en claro: /);
  });
});
