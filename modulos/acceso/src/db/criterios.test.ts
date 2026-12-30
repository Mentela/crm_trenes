// Los criterios de asignación en la base (0006, REQ-ACC-009; contrato 7.2.3.3), contra PostgreSQL real (ADR 0006): una
// versión publicada no se modifica ni la dueña, no se borra, la hora de publicación no retrocede y cada constancia lleva
// el mismo instante que su publicación.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { descubrirFuentes, exportarEsquemaCompleto } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criteriosDePrueba } from "../entorno.test-utils.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");
const id = (n: number, prefijo = "cri") => `${prefijo}_00000000-0000-4000-8000-00000000000${n}`;
const PUBLICADA = "2026-06-11T10:00:00Z";

/** Una sal por versión y por compromiso, todas distintas. */
const sal = (n: number, letra = "a") => `${letra}${n}`.padEnd(64, "0");

const insertar = (
  n: number,
  cambios: { factores?: object; publicadaEn?: string; contenido?: string | null; mediciones?: string | null } = {},
) =>
  base.poolApp.query(
    `insert into acceso.criterios (id, empresa_id, numero, factores, publicada_en, publicada_por, conservar_hasta,
       registrado_por, registrado_en, sal_del_contenido, sal_de_las_mediciones)
     values ($1, 'concesionaria', $2, $3, $4, $5, '2087-02-28', 'usuario:a', '2026-06-10T10:00:00Z', $6, $7)`,
    [
      id(n),
      n,
      JSON.stringify(cambios.factores ?? criteriosDePrueba().factores),
      cambios.publicadaEn ?? null,
      cambios.publicadaEn ? "usuario:a" : null,
      cambios.contenido === undefined ? sal(n) : cambios.contenido,
      cambios.mediciones === undefined ? sal(n, "b") : cambios.mediciones,
    ],
  );
const publicar = (n: number, en = PUBLICADA) =>
  base.poolApp.query("update acceso.criterios set publicada_en = $2, publicada_por = 'usuario:a' where id = $1", [
    id(n),
    en,
  ]);
const constancia = (n: number, en = PUBLICADA, linea = "belgrano") =>
  base.poolApp.query(
    `insert into acceso.constancias_de_criterios (id, criterios_id, empresa_id, operador_empresa_id, linea, publicada_en,
       conservar_hasta, registrado_por)
     values ($1, $2, 'concesionaria', 'cargas-norte', $4, $3, '2087-02-28', 'usuario:a')`,
    [id(n, "coc"), id(1), en, linea],
  );

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar((await descubrirFuentes(raiz)).filter((f) => f.esquema === "acceso"));
  await insertar(1);
  await insertar(2);
  await insertar(3);
  await publicar(1);
  await constancia(1);
});

afterAll(() => base?.cerrar());

describe("criterios de asignación en la base", () => {
  it.each([
    "publicada_en = now()",
    "publicada_en = null, publicada_por = null",
    "publicada_por = 'usuario:b'",
    "factores = factores",
    "cambios = 'otro'",
    "numero = 9",
    "empresa_id = 'otra'",
    "registrado_por = 'usuario:b'",
    "conservar_hasta = '2030-01-01'",
  ])("REQ-ACC-009: la base rechaza modificar una versión publicada, también a la dueña: %s", async (cambio) => {
    for (const pool of [base.pool, base.poolApp]) {
      await expect(pool.query(`update acceso.criterios set ${cambio} where id = '${id(1)}'`)).rejects.toMatchObject({
        code: "42501",
        message: expect.stringContaining("publicada"),
      });
    }
  });

  it("REQ-ACC-009: de un borrador solo cambia su publicación: ni su contenido ni su empresa", async () => {
    for (const cambio of [
      "cambios = 'otro'",
      "empresa_id = 'otra'",
      "numero = 9",
      "conservar_hasta = '2030-01-01'",
      `sal_del_contenido = '${sal(9)}'`,
      `sal_de_las_mediciones = '${sal(9)}'`,
    ]) {
      await expect(
        base.pool.query(
          `update acceso.criterios set ${cambio}, publicada_en = '2026-06-12T10:00:00Z', publicada_por = 'usuario:a'
            where id = '${id(2)}'`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-ACC-009: una versión nace en borrador y no se publica antes de cargarse ni de la publicación anterior", async () => {
    await expect(insertar(4, { publicadaEn: "2026-06-12T10:00:00Z" })).rejects.toMatchObject({ code: "42501" });
    await expect(publicar(2, PUBLICADA)).rejects.toMatchObject({ code: "42501" });
    await expect(publicar(2, "2026-06-10T11:00:00Z")).rejects.toMatchObject({ code: "42501" });
    await expect(publicar(2, "2026-06-10T09:00:00Z")).rejects.toMatchObject({ code: "42501" });
    await expect(
      base.poolApp.query("update acceso.criterios set publicada_en = now() where id = $1", [id(2)]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-ACC-009: no se publica una versión con un número anterior al de la última publicada", async () => {
    await publicar(3, "2026-06-12T10:00:00Z");
    await expect(publicar(2, "2026-06-13T10:00:00Z")).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-ACC-009: los cinco factores, con pesos enteros desde 1 que suman 100 y su medición, también por fuera del código", async () => {
    const { factores } = criteriosDePrueba();
    const { eficiencia, ...sinEficiencia } = factores;
    for (const malos of [
      {},
      [],
      sinEficiencia,
      { ...factores, otro: eficiencia },
      { ...factores, eficiencia: { ...eficiencia, peso: 21 } },
      { ...factores, eficiencia: { medicion: "Trenes" } },
      { ...factores, eficiencia: { peso: 20 } },
      { ...factores, eficiencia: { peso: 20, medicion: " " } },
      { ...factores, eficiencia: { peso: 0, medicion: "a" }, continuidad: { peso: 40, medicion: "b" } },
      { ...factores, eficiencia: { peso: 19.5, medicion: "a" }, continuidad: { peso: 20.5, medicion: "b" } },
    ]) {
      await expect(insertar(5, { factores: malos }), JSON.stringify(malos)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-ACC-019: cada versión lleva sus dos sales, de 32 bytes, distintas entre sí y de las de otra versión", async () => {
    for (const [cambios, code] of [
      [{ contenido: null }, "23502"],
      [{ mediciones: null }, "23502"],
      [{ contenido: "abc" }, "23514"],
      [{ mediciones: "A".repeat(64) }, "23514"],
      [{ contenido: sal(5), mediciones: sal(5) }, "23514"],
      [{ contenido: sal(1) }, "23505"],
      [{ mediciones: sal(1, "b") }, "23505"],
    ] as const) {
      await expect(insertar(5, cambios), JSON.stringify(cambios)).rejects.toMatchObject({ code });
    }
  });

  it("REQ-ACC-009: la constancia lleva el instante de su publicación, una por operador y línea, y no se modifica", async () => {
    await expect(constancia(2, "2026-06-11T10:00:01Z", "urquiza")).rejects.toMatchObject({ code: "23503" });
    await expect(constancia(2)).rejects.toMatchObject({ code: "23505" });
    await expect(base.pool.query("update acceso.constancias_de_criterios set linea = 'otra'")).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("REQ-ACC-019: la exportación final sin los reservados no lleva los factores de ninguna versión, y con ellos sale todo", async () => {
    const { medicion } = criteriosDePrueba().factores.eficiencia;
    const destino = await mkdtemp(path.join(tmpdir(), "crm-acceso-cri-"));
    const exportar = async (incluirReservados: boolean) => {
      const carpeta = path.join(destino, String(incluirReservados));
      await exportarEsquemaCompleto(base.db as never, {
        esquema: "acceso",
        destino: carpeta,
        formato: "json",
        incluirReservados,
      });
      return readFile(path.join(carpeta, "criterios.json"), "utf8");
    };
    try {
      const sinReservados = await exportar(false);
      // La 1 está publicada y la 2 es un borrador: de las dos quedan el número y las fechas.
      const filas = JSON.parse(sinReservados) as Record<string, unknown>[];
      expect(filas.map((f) => Number(f.numero)).sort()).toEqual([1, 2, 3]);
      expect(sinReservados).not.toContain(medicion);
      for (const fila of filas) expect(fila).not.toHaveProperty("factores");
      expect(await exportar(true)).toContain(medicion);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });

  it.each(["criterios", "constancias_de_criterios"])(
    "acceso.%s rechaza DELETE y TRUNCATE, lleva la empresa con índice y su conservación (contrato 24.3.3)",
    async (tabla) => {
      for (const pool of [base.pool, base.poolApp]) {
        await expect(pool.query(`delete from acceso.${tabla}`)).rejects.toMatchObject({ code: "42501" });
        await expect(pool.query(`truncate acceso.${tabla} cascade`)).rejects.toMatchObject({ code: "42501" });
      }
      const { rows } = await base.pool.query(
        "select indexdef from pg_indexes where schemaname = 'acceso' and tablename = $1",
        [tabla],
      );
      expect(rows.map((r) => r.indexdef as string).join("\n")).toMatch(/\(empresa_id/);
      const columnas = await base.pool.query(
        `select column_name from information_schema.columns where table_schema = 'acceso' and table_name = $1
          and is_nullable = 'NO' and column_name in ('conservar_hasta', 'empresa_id')`,
        [tabla],
      );
      expect(columnas.rows).toHaveLength(2);
    },
  );
});
