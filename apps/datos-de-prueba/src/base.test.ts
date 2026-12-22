// La base solo se admite con su marca `entorno=pruebas`, que se crea únicamente si ningún módulo tiene datos (T1-375).
// Contra PostgreSQL real (ADR 0006), con las credenciales separadas del ADR 0011.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { admitirBase, exigirRolDeLaAplicacion, FILAS_DE_LAS_MIGRACIONES, tablasConFilas } from "./base.ts";
import { NegativaDeCarga } from "./entorno.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const PEDIDO = { semilla: "crm", referencia: new Date("2026-12-22T15:00:00Z") };

let base: BaseDePrueba;
beforeEach(async () => {
  base = await crearBaseDePrueba();
});
afterEach(() => base?.cerrar());

const admitir = (pedido: { semilla: string; referencia?: Date } = PEDIDO, poolApp = base.poolApp) =>
  admitirBase(base.urlMigrador, poolApp, pedido);

/** Falla si la admite; comprueba que no dejó ni la marca. Devuelve los motivos. */
async function negativa(pedido?: { semilla: string; referencia?: Date }, poolApp?: BaseDePrueba["poolApp"]) {
  const marca = async () =>
    (await base.pool.query("select to_regclass('datos_de_prueba.marca')::text as t")).rows[0].t as string | null;
  const antes = await marca();
  const error = await admitir(pedido, poolApp).then(
    async (admitida) => {
      await admitida.soltar();
      return null;
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(NegativaDeCarga);
  expect(await marca()).toBe(antes);
  return (error as NegativaDeCarga).motivos.join("\n");
}

describe("admisión de la base", () => {
  it("marca una base sin datos como entorno=pruebas, y la vuelve a admitir con la referencia de la primera carga", async () => {
    const primera = await admitir();
    expect(primera.referencia).toEqual(PEDIDO.referencia);
    await primera.soltar();
    const { rows } = await base.pool.query("select entorno, semilla from datos_de_prueba.marca");
    expect(rows).toEqual([{ entorno: "pruebas", semilla: "crm" }]);

    // Migrada y con datos: la marca alcanza, y sin referencia se usa la guardada.
    await base.migrar(RAIZ);
    await base.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
    const segunda = await admitir({ semilla: "crm" });
    expect(segunda.referencia).toEqual(PEDIDO.referencia);
    await segunda.soltar();
  });

  it("recién migrada no tiene más filas que las que ponen las migraciones, y se admite", async () => {
    await base.migrar(RAIZ);
    expect(Object.fromEntries(await tablasConFilas(base.pool))).toEqual(FILAS_DE_LAS_MIGRACIONES);
    await (await admitir()).soltar();
  });

  it("se niega con los maestros cargados y sin sucesos, como arranca producción", async () => {
    await base.migrar(RAIZ);
    await base.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
    expect(await negativa()).toContain("red.lineas");
  });

  it("se niega con una tabla de un esquema ajeno, que ni siquiera puede leer", async () => {
    await base.pool.query("create schema ajeno; create table ajeno.cosas (id int); insert into ajeno.cosas values (1)");
    expect(await negativa()).toContain("ajeno.cosas");
  });

  it("se niega con más filas de las que pone una migración", async () => {
    await base.migrar(RAIZ);
    await base.pool.query(
      "insert into ambiente.tipos_residuo (codigo, nombre, peligroso, orden) values ('otro_mas', 'Otro', false, 99)",
    );
    expect(await negativa()).toContain("ambiente.tipos_residuo");
  });

  it("se niega con la marca entorno=produccion, aunque no tenga datos", async () => {
    await (await admitir()).soltar();
    await base.pool.query("update datos_de_prueba.marca set entorno = 'produccion'");
    expect(await negativa()).toContain("entorno=produccion");
  });

  it("se niega si alguna línea tiene un STC que no es el simulador, aunque tenga la marca", async () => {
    await (await admitir()).soltar();
    await base.migrar(RAIZ);
    const conectar = (linea: string, tipo: string, instrumento: string) =>
      base.pool.query(
        `insert into stc.sistemas_conectados (id, empresa_id, linea, tipo, nombre, instrumento_tipo,
           instrumento_referencia, instrumento_vigente_desde, instrumento_vence_el, rige_desde, conservar_hasta,
           registrado_por)
         values ('sco_' || gen_random_uuid(), 'concesionaria', $1, $2, 'x', ${instrumento}, '2026-01-01', '2087-01-01',
           'usuario:prueba')`,
        [linea, tipo],
      );
    await conectar("belgrano", "simulador", "null, null, null, null");
    await (await admitir()).soltar();
    await conectar("urquiza", "stc_bcyl", "'licencia', 'L-1', '2026-01-01', '2030-01-01'");
    expect(await negativa()).toContain("urquiza");
  });

  it("se niega con otra semilla u otra fecha de referencia que las de la carga anterior", async () => {
    await (await admitir()).soltar();
    expect(await negativa({ semilla: "otra" })).toContain("semilla");
    expect(await negativa({ semilla: "crm", referencia: new Date("2026-12-01T00:00:00Z") })).toContain("referencia");
  });

  it("se niega con una fecha de referencia a futuro: los módulos no aceptan sucesos que no pasaron", async () => {
    expect(await negativa({ semilla: "crm", referencia: new Date(Date.now() + 86_400_000) })).toContain("futuro");
  });

  it("se niega si la credencial de la aplicación está conectada a otra base, aunque las dos pasen lo demás", async () => {
    const otra = await crearBaseDePrueba();
    try {
      expect(await negativa(PEDIDO, otra.poolApp)).toContain("no están conectadas a la misma base");
      // También con la marca puesta: se controla en cada carga.
      await (await admitir()).soltar();
      expect(await negativa(PEDIDO, otra.poolApp)).toContain("no están conectadas a la misma base");
    } finally {
      await otra.cerrar();
    }
  });

  it("dos cargas a la vez sobre la misma base no se mezclan: la segunda se niega", async () => {
    const primera = await admitir();
    expect(await negativa()).toContain("otra carga");
    await primera.soltar();
    await (await admitir()).soltar();
  });

  it("dice qué pasa si la credencial de migración no entra", async () => {
    const url = new URL(base.urlMigrador);
    url.password = "otra";
    await expect(admitirBase(url.toString(), base.poolApp, PEDIDO)).rejects.toMatchObject({ code: "28P01" });
  });
});

describe("credencial de la aplicación", () => {
  it("acepta solo una conexión cuyo current_user es crm_app", async () => {
    await expect(exigirRolDeLaAplicacion(base.poolApp)).resolves.toBeUndefined();
    await expect(exigirRolDeLaAplicacion(base.pool)).rejects.toBeInstanceOf(NegativaDeCarga);
  });
});
