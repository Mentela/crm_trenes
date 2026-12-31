// Las tablas de la fiscalización (0007; REQ-ACC-020 y REQ-ACC-021), contra PostgreSQL real: nada se borra ni se vacía, lo
// que no tiene estado no cambia, y la aplicación tiene solo los privilegios que usa.
import path from "node:path";
import { descubrirFuentes, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeAcceso } from "./esquema.ts";

const CON_ESTADO = ["acreditaciones", "evidencias", "unidades"];
const SIN_ESTADO = [
  "aptitudes",
  "avisos_de_vencimiento",
  "cargas_de_evidencias",
  "compatibilidades_de_stc",
  "diametros_minimos",
  "mediciones_de_rueda",
];
const TABLAS = [...CON_ESTADO, ...SIN_ESTADO];

let base: BaseDePrueba<TablasDeAcceso>;
const evi = nuevoId("evi");
const app = (consulta: string, valores: unknown[] = []) => base.poolApp.query(consulta, valores);

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeAcceso>();
  const raiz = path.resolve(import.meta.dirname, "../../../..");
  await base.migrar((await descubrirFuentes(raiz)).filter((f) => ["auditoria", "acceso"].includes(f.esquema)));
  const ope = nuevoId("ope");
  const uni = nuevoId("uni");
  await app(
    `insert into acceso.operadores (id, empresa_id, operador_empresa_id, linea, razon_social, rnof_numero,
       rnof_inscripto_el, rnof_constancia, vinculado, vinculacion_vigente_desde, vinculacion_fundamento, es_la_concesionaria, alta_confirmada_en, alta_confirmada_por, conservar_hasta, registrado_por)
     values ($1, 'concesionaria', 'norte', 'belgrano', 'Norte SA', '1', '2026-01-01', 'D 1', false, '2026-01-01', 'DJ', false, now(), 'usuario:b',
       '2087-02-28', 'usuario:a')`,
    [ope],
  );
  const alcance = "empresa_id, operador_empresa_id, linea, conservar_hasta, registrado_por";
  const valores = "'concesionaria', 'norte', 'belgrano', '2087-02-28', 'usuario:a'";
  await app(
    `insert into acceso.unidades (id, operador_id, identificacion, tipo, tara_kg, registrado_en, ${alcance})
     values ($1, $2, 'V-1', 'vagon', 1, now(), ${valores})`,
    [uni, ope],
  );
  await app(
    `insert into acceso.cargas_de_evidencias (id, operador_id, condicion, clave, tipo, tamano, huella, sal,
       por_renovacion, registrado_en, ${alcance})
     values ($1, $2, 'inscripcion-rnof', 'k', 'application/pdf', 1, repeat('a', 64), repeat('b', 64), false, now(), ${valores})`,
    [evi, ope],
  );
  await app(
    `insert into acceso.evidencias (id, operador_id, condicion, vence_el, responsable, version_archivo, presentada_en,
       ${alcance})
     values ($1, $2, 'inscripcion-rnof', '2027-01-01', 'Calidad', 'v', now(), ${valores})`,
    [evi, ope],
  );
  await app(
    `insert into acceso.aptitudes (id, operador_id, numero, apto, desde, detectada_en, faltas, registrado_en, ${alcance})
     values ($1, $2, 1, true, now(), now(), '[]', now(), ${valores})`,
    [nuevoId("apt"), ope],
  );
  await app(
    `insert into acceso.avisos_de_vencimiento (id, operador_id, evidencia_id, vence_el, registrado_en, ${alcance})
     values ($1, $2, $3, '2027-01-01', now(), ${valores})`,
    [nuevoId("avi"), ope, evi],
  );
  await app(
    `insert into acceso.mediciones_de_rueda (id, unidad_id, diametro_mm, medida_el, registrado_en, ${alcance})
     values ($1, $2, 850, '2026-06-10', now(), ${valores})`,
    [nuevoId("med"), uni],
  );
  await app(
    `insert into acceso.acreditaciones (id, empresa_id, codigo, descripcion, exigible_desde, conservar_hasta,
       registrado_por, registrado_en)
     values ($1, 'concesionaria', 'otra', 'Otra', '2027-01-01', '2087-02-28', 'usuario:a', now())`,
    [nuevoId("acr")],
  );
  await app(
    `insert into acceso.diametros_minimos (id, empresa_id, tipo, minimo_mm, fundamento, rige_desde, conservar_hasta,
       registrado_por, registrado_en)
     values ($1, 'concesionaria', 'vagon', 800, 'N', '2027-01-01', '2087-02-28', 'usuario:a', now())`,
    [nuevoId("dmi")],
  );
  await app(
    `insert into acceso.compatibilidades_de_stc (id, empresa_id, operador_empresa_id, locomotora, identificador,
       version_de_la_terminal, compatible, verificada_en, evento_id, conservar_hasta, registrado_en)
     values ($1, 'concesionaria', 'norte', 'L-1', 'T', '1', true, now(), 'evt_1', '2087-02-28', now())`,
    [nuevoId("cst")],
  );
}, 60_000);

afterAll(() => base?.cerrar());

describe("tablas de la fiscalización (0007)", () => {
  it("REQ-ACC-020 y REQ-ACC-021: se conservan: DELETE y TRUNCATE se rechazan, también como dueña", async () => {
    for (const tabla of TABLAS) {
      for (const db of [base.dbApp, base.db]) {
        for (const borrado of [
          sql`delete from ${sql.table(`acceso.${tabla}`)}`,
          sql`truncate ${sql.table(`acceso.${tabla}`)} cascade`,
        ]) {
          await expect(borrado.execute(db), tabla).rejects.toMatchObject({ code: "42501" });
        }
      }
      expect((await app(`select conservar_hasta::text as hasta from acceso.${tabla}`)).rows).toEqual([
        { hasta: "2087-02-28" },
      ]);
    }
  });

  it("REQ-ACC-020 y REQ-ACC-021: lo que no tiene estado no cambia, y la aplicación tiene los permisos justos", async () => {
    for (const tabla of SIN_ESTADO) {
      await expect(base.pool.query(`update acceso.${tabla} set registrado_por = 'otro'`), tabla).rejects.toMatchObject(
        tabla === "compatibilidades_de_stc" ? { code: "42703" } : { code: "42501" },
      );
      await expect(base.pool.query(`update acceso.${tabla} set empresa_id = 'otra'`), tabla).rejects.toMatchObject({
        code: "42501",
      });
    }
    for (const tabla of TABLAS) {
      const { rows } = await base.pool.query(
        `select p from unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
          where has_table_privilege('crm_app', $1, p)`,
        [`acceso.${tabla}`],
      );
      expect(
        rows.map((r) => r.p),
        tabla,
      ).toEqual(["select", "insert", ...(CON_ESTADO.includes(tabla) ? ["update"] : [])]);
    }
  });

  it("REQ-ACC-021: de una unidad solo cambian el tipo y la tara, con la versión de a uno", async () => {
    const { rows } = await base.pool.query<{ columna: string }>(
      `select attname as columna from pg_attribute where attrelid = 'acceso.unidades'::regclass and attnum > 0`,
    );
    const fijas: Record<string, string> = {
      id: "'uni_00000000-0000-0000-0000-000000000000'",
      empresa_id: "'otra'",
      operador_empresa_id: "'sur'",
      linea: "'urquiza'",
      operador_id: "'ope_otro'",
      identificacion: "'V-9'",
      conservar_hasta: "'2090-01-01'",
      registrado_por: "'usuario:otro'",
      registrado_en: "now() + interval '1 day'",
    };
    // Una columna nueva tiene que decir acá si cambia o no.
    expect([...Object.keys(fijas), "tipo", "tara_kg", "version"].sort()).toEqual(rows.map((r) => r.columna).sort());
    for (const [columna, valor] of Object.entries(fijas)) {
      for (const db of [base.poolApp, base.pool]) {
        const cambio = db.query(`update acceso.unidades set ${columna} = ${valor}, version = version + 1`);
        await expect(cambio, columna).rejects.toMatchObject({ code: "42501" });
      }
    }
    for (const que of ["tara_kg = 2", "tara_kg = 2, version = version + 2", "version = version - 1"]) {
      await expect(app(`update acceso.unidades set ${que}`), que).rejects.toMatchObject({ code: "42501" });
    }
    await app("update acceso.unidades set tipo = 'coche', tara_kg = 2, version = version + 1");
  });

  it("REQ-ACC-020: una evidencia solo pasa de presentada a aceptada o rechazada, y de aceptada a revocada", async () => {
    const cambiar = (que: string) => app(`update acceso.evidencias set ${que} where id = $1`, [evi]);
    const resuelta = "resuelta_en = now(), resuelta_por = 'usuario:b'";
    const revocada =
      "estado = 'revocada', revocada_en = now(), revocada_por = 'usuario:b', motivo_de_la_revocacion = 'm'";
    for (const que of [
      "vence_el = '2090-01-01'",
      "responsable = 'otro'",
      "condicion = 'otra'",
      `${revocada}, ${resuelta}`,
      `estado = 'aceptada', ${resuelta}, vence_el = '2090-01-01'`,
      "operador_empresa_id = 'sur'",
    ]) {
      await expect(cambiar(que), que).rejects.toMatchObject({ code: "42501" });
    }
    await expect(cambiar("estado = 'aceptada'")).rejects.toMatchObject({ code: "23514" });
    await cambiar(`estado = 'aceptada', ${resuelta}`);
    await expect(cambiar("estado = 'presentada', resuelta_en = null, resuelta_por = null")).rejects.toMatchObject({
      code: "42501",
    });
    await cambiar(revocada);
    await expect(cambiar("estado = 'aceptada', revocada_en = null")).rejects.toMatchObject({ code: "42501" });
  });
});
