// Los surcos en la base (T2-09; REQ-TRA-005; ADR 0006 y 0011): solo se agregan, una versión no toca lo que ya regía ni se
// completa después, y un horario de pasajeros no rige sin su acto. Con `crm_app`, sin importar quién escriba.
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesTrafico } from "./migraciones.ts";

let base: BaseDePrueba;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Las 23:30 del 5 en la Argentina. */
const EN = "2027-04-06T02:30:00Z";
const TABLAS = ["surcos", "versiones_de_surco", "puntos_de_surco", "aprobaciones_de_surco"];

type Valores = Record<string, unknown>;
const insertar = (tabla: string, valores: Valores) => ({
  text: `insert into trafico.${tabla} (${Object.keys(valores).join(", ")})
         values (${Object.keys(valores).map((_, i) => `$${i + 1}`)})`,
  values: Object.values(valores),
});
const ALCANCE = { empresa_id: "concesionaria", operador_empresa_id: "op", linea: "belgrano" };
const surco = (n: number, tipo: string) =>
  insertar("surcos", {
    id: `sur_${uuid(n)}`,
    ...ALCANCE,
    tren: String(n),
    tipo,
    creado_por: "usuario:ana",
    creado_en: EN,
  });
const version = (n: number, numero: number, tipo: string, cambios: Valores = {}) =>
  insertar("versiones_de_surco", {
    id: `vsu_${uuid(n * 100 + numero)}`,
    surco_id: `sur_${uuid(n)}`,
    ...ALCANCE,
    tipo,
    version: numero,
    ramales: ["c3"],
    vigente_desde: "2027-04-10",
    dias: [1, 5],
    cantidad_de_puntos: 2,
    km_sin_velocidad: "[]",
    registrada_por: "usuario:ana",
    registrada_en: EN,
    ...cambios,
  });
const punto = (n: number, numero: number, orden: number, cambios: Valores = {}) =>
  insertar("puntos_de_surco", {
    version_id: `vsu_${uuid(n * 100 + numero)}`,
    ...ALCANCE,
    orden,
    ramal: "c3",
    km: orden * 10,
    llega_minuto: orden * 60,
    sale_minuto: orden * 60,
    ...cambios,
  });
const aprobacion = (n: number, numero: number, cambios: Valores = {}) =>
  insertar("aprobaciones_de_surco", {
    version_id: `vsu_${uuid(n * 100 + numero)}`,
    ...ALCANCE,
    tipo: "pasajeros",
    acto: "Resolución 1",
    fecha_del_acto: "2027-04-05",
    acuerdo_con_el_prestador: "Nota 1",
    registrada_por: "usuario:ana",
    registrada_en: EN,
    ...cambios,
  });

async function enUna(...ordenes: ReturnType<typeof insertar>[]) {
  const cliente = await base.poolApp.connect();
  try {
    await cliente.query("begin");
    for (const orden of ordenes) await cliente.query(orden);
    await cliente.query("commit");
  } catch (error) {
    await cliente.query("rollback");
    throw error;
  } finally {
    cliente.release();
  }
}
const completa = (n: number, numero: number, tipo: string, cambios: Valores = {}) => [
  version(n, numero, tipo, cambios),
  punto(n, numero, 1),
  punto(n, numero, 2),
];

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesTrafico]);
  await enUna(surco(1, "carga"), ...completa(1, 1, "carga"));
  await enUna(surco(2, "pasajeros"), ...completa(2, 1, "pasajeros"));
  await enUna(aprobacion(2, 1));
});
afterAll(() => base?.cerrar());

describe("los surcos en la base", () => {
  it("REQ-TRA-005: un registro no se cambia ni se borra, tampoco como dueña de la base", async () => {
    for (const tabla of TABLAS) {
      for (const orden of [
        `update trafico.${tabla} set empresa_id = 'otra'`,
        `delete from trafico.${tabla}`,
        `truncate trafico.${tabla} cascade`,
      ]) {
        await expect(base.pool.query(orden), orden).rejects.toMatchObject({ code: "42501" });
        await expect(base.poolApp.query(orden), orden).rejects.toMatchObject({ code: "42501" });
      }
    }
  });

  it("REQ-TRA-005: un surco nace con su versión, y una versión con su recorrido completo, que después no se agranda", async () => {
    await expect(enUna(surco(3, "carga"))).rejects.toMatchObject({ code: "23514" });
    const casos: ReturnType<typeof insertar>[][] = [
      [version(1, 2, "carga")],
      [version(1, 2, "carga"), punto(1, 2, 1)],
      [version(1, 2, "carga", { cantidad_de_puntos: 1 }), punto(1, 2, 1)],
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 3)],
      // El horario va hacia adelante.
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 2, { llega_minuto: 59, sale_minuto: 60 })],
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 2, { llega_minuto: 121, sale_minuto: 120 })],
      // Los ramales son los del recorrido: de ellos sale quién lo ve.
      [version(1, 2, "carga"), punto(1, 2, 1), punto(1, 2, 2, { ramal: "c4" })],
      [version(1, 2, "carga", { ramales: ["c3", "c4"] }), punto(1, 2, 1), punto(1, 2, 2)],
      [version(1, 2, "carga", { dias: [8] }), punto(1, 2, 1), punto(1, 2, 2)],
      [version(1, 2, "carga", { dias: [] }), punto(1, 2, 1), punto(1, 2, 2)],
      [version(1, 2, "carga", { dias: null }), punto(1, 2, 1), punto(1, 2, 2)],
    ];
    for (const [i, caso] of casos.entries()) {
      await expect(enUna(...caso), String(i)).rejects.toMatchObject({ code: "23514" });
    }
    await expect(enUna(punto(1, 1, 3))).rejects.toMatchObject({ code: "23514" });
    // Lleva el alcance de su surco.
    for (const cambios of [{ operador_empresa_id: "otro" }, { linea: "urquiza" }, { tipo: "servicio" }]) {
      await expect(enUna(...completa(1, 2, "carga", cambios)), JSON.stringify(cambios)).rejects.toMatchObject({
        code: "23503",
      });
    }
  });

  it("REQ-TRA-005: una versión sigue a la anterior y rige desde un día que todavía no empezó en la Argentina", async () => {
    await expect(enUna(...completa(1, 3, "carga"))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(...completa(1, 2, "carga", { vigente_desde: "2027-04-05" }))).rejects.toMatchObject({
      code: "23514",
    });
    await enUna(...completa(1, 2, "carga", { vigente_desde: "2027-04-06" }));
    await expect(enUna(...completa(1, 2, "carga"))).rejects.toMatchObject({ code: expect.stringMatching(/^23/) });
  });

  it("REQ-TRA-005: el acto se registra antes de la vigencia, sobre la última versión de un horario de pasajeros", async () => {
    const rige = async () =>
      (
        await base.poolApp.query(
          "select version, desde::text, hasta::text from trafico.vigencias_de_surco where surco_id = $1 order by version",
          [`sur_${uuid(2)}`],
        )
      ).rows;
    await enUna(...completa(2, 2, "pasajeros", { vigente_desde: "2027-04-12" }));
    expect(await rige()).toEqual([{ version: 1, desde: "2027-04-10", hasta: null }]);
    await expect(enUna(aprobacion(2, 2, { registrada_en: "2027-04-12T03:00:00Z" }))).rejects.toMatchObject({
      code: "23514",
    });
    await expect(enUna(aprobacion(2, 2, { fecha_del_acto: "2027-04-06" }))).rejects.toMatchObject({ code: "23514" });
    await expect(enUna(aprobacion(1, 2))).rejects.toMatchObject({ code: "23503" });
    await expect(enUna(aprobacion(1, 2, { tipo: "carga" }))).rejects.toMatchObject({ code: "23514" });
    await enUna(...completa(2, 3, "pasajeros", { vigente_desde: "2027-04-14" }));
    await expect(enUna(aprobacion(2, 2))).rejects.toMatchObject({ code: "23514" });
    await enUna(aprobacion(2, 3, { registrada_en: "2027-04-14T02:59:59Z" }));
    expect(await rige()).toEqual([
      { version: 1, desde: "2027-04-10", hasta: "2027-04-13" },
      { version: 3, desde: "2027-04-14", hasta: null },
    ]);
  });

  it("cada tabla lleva su alcance con índice, por empresa y por operador (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query<{ tabla: string; indexdef: string }>(
      "select tablename as tabla, indexdef from pg_indexes where schemaname = 'trafico'",
    );
    for (const tabla of TABLAS) {
      const suyos = rows.filter((r) => r.tabla === tabla).map((r) => r.indexdef);
      expect(
        suyos.some((d) => d.includes("(empresa_id, linea")),
        tabla,
      ).toBe(true);
      expect(
        suyos.some((d) => d.includes("(operador_empresa_id, linea")),
        tabla,
      ).toBe(true);
    }
  });
});
