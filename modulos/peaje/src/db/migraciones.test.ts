// El esquema `peaje` contra una base efímera real (ADR 0006): un valor del peaje máximo no se borra ni se edita, las
// reglas de forma también las sostiene la base y hay un único valor por línea, tramo y fecha.
import path from "node:path";
import { descubrirFuentes } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuenteDeMigracionesPeaje } from "./migraciones.ts";

let base: BaseDePrueba;
const raiz = path.resolve(import.meta.dirname, "../../../..");

const id = (n: number) => `pmx_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADJUDICACION = id(1);

type Fila = {
  id: string;
  linea?: string;
  causa?: string;
  valor?: string;
  componente?: string | null;
  ramal?: string | null;
  kmDesde?: number | null;
  kmHasta?: number | null;
  desde?: string;
  hasta?: string | null;
};

const insertar = (f: Fila) =>
  base.pool.query(
    `insert into peaje.valores_peaje_maximo
       (id, empresa_id, linea, causa, valor, componente_recomposicion, acto, acto_fecha, ramal, km_desde, km_hasta,
        vigente_desde, vigente_hasta, registrado_por)
     values ($1, 'concesionaria', $2, $3, $4, $5, 'Resolución 1/2027', '2027-01-15', $6, $7, $8, $9, $10, 'usuario:u')`,
    [
      f.id,
      f.linea ?? "belgrano",
      f.causa ?? "actualizacion_anual",
      f.valor ?? "0.01500",
      f.componente ?? null,
      f.ramal ?? null,
      f.kmDesde ?? null,
      f.kmHasta ?? null,
      f.desde ?? "2028-01-15",
      f.hasta ?? null,
    ],
  );

const tramo = (n: number, cambios: Partial<Fila> = {}) =>
  insertar({
    id: id(n),
    causa: "incremento_temporal_tramo",
    ramal: "c3",
    kmDesde: 10,
    kmHasta: 20,
    desde: "2028-06-01",
    hasta: "2028-12-01",
    ...cambios,
  });

beforeAll(async () => {
  base = await crearBaseDePrueba();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["red", "peaje"].includes(f.esquema));
  await base.migrar(fuentes);
  await insertar({ id: ADJUDICACION, causa: "adjudicacion", desde: "2027-01-15" });
});

afterAll(() => base?.cerrar());

describe("esquema peaje", () => {
  it("la API y el worker descubren las migraciones del módulo, después de las de red", async () => {
    const fuentes = await descubrirFuentes(raiz);
    expect(fuentes).toContainEqual(fuenteDeMigracionesPeaje);
    const esquemas = fuentes.map((f) => f.esquema);
    expect(esquemas.indexOf("red")).toBeLessThan(esquemas.indexOf("peaje"));
  });

  it("REQ-PEA-001: la base rechaza el DELETE, el UPDATE y el TRUNCATE de un valor ya registrado", async () => {
    await expect(base.pool.query("delete from peaje.valores_peaje_maximo")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite DELETE"),
    });
    await expect(
      base.pool.query(`update peaje.valores_peaje_maximo set valor = 0.02 where id = '${ADJUDICACION}'`),
    ).rejects.toMatchObject({ code: "42501", message: expect.stringContaining("no admite UPDATE") });
    await expect(base.pool.query("truncate peaje.valores_peaje_maximo")).rejects.toMatchObject({
      code: "42501",
      message: expect.stringContaining("no admite TRUNCATE"),
    });
  });

  it("REQ-PEA-001: la aplicación solo lee y agrega: ni siquiera tiene permiso de editar o borrar", async () => {
    await expect(
      base.poolApp.query(`update peaje.valores_peaje_maximo set valor = 0.02 where id = '${ADJUDICACION}'`),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(base.poolApp.query("delete from peaje.valores_peaje_maximo")).rejects.toMatchObject({
      code: "42501",
    });
    const { rows } = await base.poolApp.query("select valor::text from peaje.valores_peaje_maximo where id = $1", [
      ADJUDICACION,
    ]);
    expect(rows).toEqual([{ valor: "0.01500" }]);
  });

  it("REQ-PEA-001: guarda el valor con 5 decimales exactos, sin coma flotante", async () => {
    const { rows } = await base.pool.query(
      `select data_type, numeric_scale from information_schema.columns
        where table_schema = 'peaje' and table_name = 'valores_peaje_maximo' and column_name = 'valor'`,
    );
    expect(rows).toEqual([{ data_type: "numeric", numeric_scale: 5 }]);
  });

  it("REQ-PEA-001: la adjudicación es una sola por línea y dos valores de la línea no empiezan el mismo día", async () => {
    await expect(insertar({ id: id(2), causa: "adjudicacion", desde: "2027-06-01" })).rejects.toMatchObject({
      code: "23505",
    });
    await expect(insertar({ id: id(3), desde: "2027-01-15" })).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-PEA-001: dos incrementos superpuestos del mismo tramo no entran: un único valor por tramo y fecha", async () => {
    await tramo(10);
    // Se superpone en km y en fechas.
    await expect(
      tramo(11, { kmDesde: 15, kmHasta: 30, desde: "2028-11-01", hasta: "2029-03-01" }),
    ).rejects.toMatchObject({ code: "23P01" });
    // Contiguo en km o en fechas (rangos semiabiertos), o en otro ramal: entra.
    await tramo(12, { kmDesde: 20, kmHasta: 30 });
    await tramo(13, { desde: "2028-12-01", hasta: "2029-06-01" });
    await tramo(14, { ramal: "c14" });
  });

  it("REQ-PEA-001: la base exige la forma de cada causa aunque el código fallara", async () => {
    // Recomposición sin componente, y componente en otra causa.
    await expect(insertar({ id: id(20), causa: "recomposicion", desde: "2030-01-01" })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(insertar({ id: id(21), componente: "0.001", desde: "2030-01-02" })).rejects.toMatchObject({
      code: "23514",
    });
    // Un incremento de tramo sin tramo o sin fin; un valor de línea con tramo.
    await expect(tramo(22, { ramal: null, kmDesde: null, kmHasta: null })).rejects.toMatchObject({ code: "23514" });
    await expect(tramo(23, { hasta: null })).rejects.toMatchObject({ code: "23514" });
    await expect(
      insertar({ id: id(24), ramal: "c3", kmDesde: 0, kmHasta: 1, desde: "2030-01-03" }),
    ).rejects.toMatchObject({ code: "23514" });
    // Un tramo al revés, una vigencia al revés, un valor cero y el C-14 fuera de Belgrano.
    await expect(tramo(25, { kmDesde: 20, kmHasta: 10 })).rejects.toMatchObject({ code: "23514" });
    await expect(tramo(26, { desde: "2031-01-01", hasta: "2030-01-01" })).rejects.toMatchObject({ code: "23514" });
    await expect(insertar({ id: id(27), valor: "0", desde: "2030-01-04" })).rejects.toMatchObject({ code: "23514" });
    await expect(
      tramo(28, { linea: "urquiza", causa: "ramal_c14", desde: "2031-01-01", hasta: "2032-01-01" }),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("cada fila lleva su empresa y su línea, con índice por el alcance", async () => {
    const { rows } = await base.pool.query(
      `select indexdef from pg_indexes where schemaname = 'peaje' and indexname = 'valores_peaje_maximo_por_alcance'`,
    );
    expect(rows[0]?.indexdef).toContain("(empresa_id, linea, ramal)");
    const { rows: columnas } = await base.pool.query(
      `select column_name, is_nullable from information_schema.columns
        where table_schema = 'peaje' and table_name = 'valores_peaje_maximo' and column_name in ('empresa_id', 'linea')
        order by column_name`,
    );
    expect(columnas).toEqual([
      { column_name: "empresa_id", is_nullable: "NO" },
      { column_name: "linea", is_nullable: "NO" },
    ]);
  });
});
