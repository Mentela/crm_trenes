// Las reglas de `dominio/numeros.ts` contra la definición real de cada columna, leída de la base migrada (T1-683): si una
// migración cambia la precisión o suma una columna `numeric`, este test falla hasta que la regla diga lo mismo.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CANTIDAD_DE_RESIDUO, EXTENSION_ESTIMADA, faltaDeNumero, KM, type ReglaDeNumero } from "../dominio/numeros.ts";

const REGLA_DE_CADA_COLUMNA: Record<string, ReglaDeNumero> = {
  "incidentes_ambientales.km": KM,
  "inspecciones_ambientales.km": KM,
  "pasivos_detectados.km_fin": KM,
  "pasivos_detectados.km_inicio": KM,
  "pasivos_linea_base.extension_estimada_m": EXTENSION_ESTIMADA,
  "pasivos_linea_base.km_fin": KM,
  "pasivos_linea_base.km_inicio": KM,
  "puntos_linea_base.km": KM,
  "reclamos_comunidad.km": KM,
  "registros_sociales.km": KM,
  "retiros_residuos.cantidad": CANTIDAD_DE_RESIDUO,
  "retiros_residuos.km": KM,
};

let base: BaseDePrueba;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const raiz = path.resolve(import.meta.dirname, "../../../..");
  await base.migrar((await descubrirFuentes(raiz)).filter((f) => ["red", "ambiente"].includes(f.esquema)));
});

afterAll(() => base?.cerrar());

describe("reglas de números y columnas de la base", () => {
  it("REQ-AMB-001: cada columna numérica del módulo tiene la regla que dice su definición", async () => {
    const { rows } = await base.pool.query<{ columna: string; precision: number; escala: number; positiva: boolean }>(`
      select c.table_name || '.' || c.column_name as columna, c.numeric_precision as precision, c.numeric_scale as escala,
             exists (select 1 from pg_constraint r
                      where r.conrelid = format('ambiente.%I', c.table_name)::regclass and r.contype = 'c'
                        and pg_get_constraintdef(r.oid) = format('CHECK ((%s > (0)::numeric))', c.column_name)) as positiva
        from information_schema.columns c
       where c.table_schema = 'ambiente' and c.data_type = 'numeric'`);
    const reales = Object.fromEntries(
      rows.map((c) => [c.columna, { precision: c.precision, escala: c.escala, mayorQueCero: c.positiva }]),
    );
    const reglas = Object.entries(REGLA_DE_CADA_COLUMNA).map(([columna, { precision, escala, mayorQueCero }]) => [
      columna,
      { precision, escala, mayorQueCero },
    ]);
    expect(reales).toEqual(Object.fromEntries(reglas));
  });

  it.each([
    ["km", KM],
    ["extensión", EXTENSION_ESTIMADA],
    ["cantidad", CANTIDAD_DE_RESIDUO],
  ])("REQ-AMB-002: %s: la regla acepta un número si la base lo guarda igual, y solo entonces", async (_, regla) => {
    const { precision, escala } = regla;
    const unidad = 10 ** -escala;
    const tope = 10 ** (precision - escala);
    const maximo = Number(`${"9".repeat(precision - escala)}.${"9".repeat(escala)}`);
    const casos = [0, unidad, unidad / 2, unidad / 10, 1e-10, 1.005, 4.35, 0.1 + 0.2, 12.345, 5.2500000001];
    for (const valor of [...casos, 999999.9999999999, maximo, tope, 12_345_678_901, 1e21]) {
      const guardado = await base.pool
        .query<{ igual: boolean }>(`select $1::numeric(${precision}, ${escala}) = $1::numeric as igual`, [valor])
        .then(({ rows }) => rows[0]?.igual === true)
        .catch((error: { code?: string }) => {
          expect(error.code).toBe("22003");
          return false;
        });
      const entra = guardado && (valor > 0 || !regla.mayorQueCero);
      expect(faltaDeNumero(valor, regla) === null, String(valor)).toBe(entra);
    }
  });
});
