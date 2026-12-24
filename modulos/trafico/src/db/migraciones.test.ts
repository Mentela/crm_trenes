// El esquema `trafico` contra una base efímera real (ADR 0006): los registros no se borran, la empresa de una
// decisión no cambia, las comunicaciones y los avisos no se modifican, cada tabla lleva su alcance con índice y la
// aplicación (crm_app) solo tiene el DML que necesita.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesTrafico } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const DECISION = "dst_00000000-0000-4000-8000-000000000001";
const COMUNICACION = "cst_00000000-0000-4000-8000-000000000001";
const AVISO = "avt_00000000-0000-4000-8000-000000000001";

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([fuenteDeMigracionesTrafico]);
  await base.pool.query(`
    insert into trafico.decisiones_de_sistema
      (id, empresa_id, linea, firma_del_contrato, toma_de_posesion, decision, decidida_el, registrado_por)
    values ('${DECISION}', 'concesionaria', 'belgrano', '2026-11-02', '2027-03-01', 'mantener_bcyl', '2026-12-10',
      'usuario:u');
    insert into trafico.comunicaciones_de_sistema
      (id, empresa_id, decision_id, decision, comunicada_el, referencia, clave, version_archivo, huella, tipo, tamano,
       registrada_por)
    values ('${COMUNICACION}', 'concesionaria', '${DECISION}', 'mantener_bcyl', '2026-12-15', 'NO-1', 'trafico/x.pdf',
      'v1', repeat('a', 64), 'application/pdf', 10, 'usuario:u');
    insert into trafico.avisos_de_comunicacion (id, empresa_id, linea, decision_id, hito, umbral_dias, vence_el)
    values ('${AVISO}', 'concesionaria', 'belgrano', '${DECISION}', 'dia-120', 30, '2027-03-02');
  `);
});

afterAll(() => base?.cerrar());

const TABLAS = ["decisiones_de_sistema", "comunicaciones_de_sistema", "avisos_de_comunicacion"];

const insertarDecision = (valores: string) =>
  base.pool.query(`
    insert into trafico.decisiones_de_sistema
      (id, empresa_id, linea, firma_del_contrato, toma_de_posesion, decision, decidida_el, sistema, registrado_por)
    values (${valores}, 'usuario:u')`);

describe("esquema trafico", () => {
  it("la API y el worker descubren las migraciones del módulo", async () => {
    expect(await descubrirFuentes(raiz)).toContainEqual(fuenteDeMigracionesTrafico);
  });

  it.each(TABLAS)("REQ-TRA-002: la base rechaza el DELETE y el TRUNCATE en trafico.%s", async (tabla) => {
    await expect(base.pool.query(`delete from trafico.${tabla}`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(base.pool.query(`truncate trafico.${tabla} cascade`)).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("REQ-TRA-002: la aplicación tampoco puede borrar: ni siquiera tiene el permiso", async () => {
    for (const tabla of TABLAS) {
      await expect(base.poolApp.query(`delete from trafico.${tabla}`)).rejects.toMatchObject({ code: "42501" });
    }
    const { rows } = await base.poolApp.query("select count(*)::int as n from trafico.decisiones_de_sistema");
    expect(rows[0]?.n).toBe(1);
  });

  it("REQ-TRA-002: la empresa de una decisión no cambia nunca; el resto sí, con un cambio auditado", async () => {
    await expect(
      base.pool.query(`update trafico.decisiones_de_sistema set empresa_id = 'otra' where id = '${DECISION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("la empresa de un registro") });
    await base.poolApp.query(
      `update trafico.decisiones_de_sistema set fundamento = 'Licencias' where id = '${DECISION}'`,
    );
  });

  it("REQ-TRA-002: la constancia de una comunicación y un aviso emitido no se modifican: son evidencia", async () => {
    await expect(
      base.pool.query(
        `update trafico.comunicaciones_de_sistema set huella = repeat('b', 64) where id = '${COMUNICACION}'`,
      ),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.pool.query(`update trafico.avisos_de_comunicacion set umbral_dias = 7 where id = '${AVISO}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(
      base.poolApp.query(`update trafico.comunicaciones_de_sistema set referencia = 'x' where id = '${COMUNICACION}'`),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-TRA-002: un aviso se registra una sola vez por hito, umbral y vencimiento", async () => {
    await expect(
      base.pool.query(`
        insert into trafico.avisos_de_comunicacion (id, empresa_id, linea, decision_id, hito, umbral_dias, vence_el)
        values ('avt_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', '${DECISION}', 'dia-120', 30,
          '2027-03-02')`),
    ).rejects.toMatchObject({ code: "23505" });
  });

  const insertarAviso = (n: number, columnas: string, valores: string) =>
    base.pool.query(`
      insert into trafico.avisos_de_comunicacion (id, empresa_id, linea, vence_el, ${columnas})
      values ('avt_00000000-0000-4000-8000-0000000001${n}', 'concesionaria', 'urquiza', '2027-03-02', ${valores})`);

  it("REQ-TRA-002: un aviso sin decisión se registra una vez por línea y umbral, y lo vencido, una vez por día", async () => {
    const anticipado = "'dia-120', 30, 'decision'";
    await insertarAviso(10, "hito, umbral_dias, falta", anticipado);
    await expect(insertarAviso(11, "hito, umbral_dias, falta", anticipado)).rejects.toMatchObject({ code: "23505" });
    const vencido = (dia: string) => `'dia-120', '${dia}', 'decision'`;
    await insertarAviso(12, "hito, avisado_el, falta", vencido("2027-03-03"));
    await insertarAviso(13, "hito, avisado_el, falta", vencido("2027-03-04"));
    await expect(insertarAviso(14, "hito, avisado_el, falta", vencido("2027-03-04"))).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("REQ-TRA-002: la base rechaza un aviso que no dice qué falta, sin umbral ni día, o vencido antes del plazo", async () => {
    for (const [columnas, valores] of [
      ["hito, avisado_el", "'dia-120', '2027-03-05'"],
      ["hito, umbral_dias", "'dia-120', 7"],
      ["hito, umbral_dias, falta", "'dia-120', 7, 'comunicacion'"],
      ["hito, falta", "'dia-120', 'decision'"],
      ["hito, umbral_dias, avisado_el, falta", "'dia-120', 7, '2027-03-05', 'decision'"],
      ["hito, avisado_el, falta", "'dia-120', '2027-03-02', 'decision'"],
    ] as const) {
      await expect(insertarAviso(20, columnas, valores), valores).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-TRA-002: una sola decisión por línea y empresa", async () => {
    await expect(
      insertarDecision(
        `'dst_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', '2026-11-02', '2027-03-01', null, null, null`,
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-TRA-002: la base rechaza una decisión sin fecha, un alternativo sin nombre o una TdP antes de la firma", async () => {
    const id = "'dst_00000000-0000-4000-8000-000000000003', 'concesionaria', 'urquiza'";
    for (const resto of [
      `'2026-11-02', '2027-03-01', 'mantener_bcyl', null, null`,
      `'2026-11-02', '2027-03-01', 'sistema_alternativo', '2026-12-01', null`,
      `'2026-11-02', '2026-11-01', null, null, null`,
      `'2026-11-02', '2027-03-01', 'mantener_bcyl', '2026-11-01', null`,
    ]) {
      await expect(insertarDecision(`${id}, ${resto}`)).rejects.toMatchObject({ code: "23514" });
    }
    await expect(
      insertarDecision(
        `'dst_00000000-0000-4000-8000-000000000004', 'concesionaria', 'roca', '2026-11-02', '2027-03-01', null, null, null`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("cada tabla lleva empresa_id y, la decisión y el aviso, la línea, con índice (contrato 7.2.10.2)", async () => {
    const { rows } = await base.pool.query<{ tabla: string; definicion: string }>(
      `select tablename as tabla, indexdef as definicion from pg_indexes where schemaname = 'trafico'`,
    );
    const indices = (tabla: string) => rows.filter((r) => r.tabla === tabla).map((r) => r.definicion);
    expect(indices("decisiones_de_sistema").some((d) => d.includes("(empresa_id, linea)"))).toBe(true);
    expect(indices("avisos_de_comunicacion").some((d) => d.includes("(empresa_id, linea)"))).toBe(true);
    expect(indices("comunicaciones_de_sistema").some((d) => d.includes("(empresa_id)"))).toBe(true);
  });
});
