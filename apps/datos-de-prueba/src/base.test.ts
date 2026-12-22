// La base solo se admite con su marca `entorno=pruebas`, que se crea únicamente si ningún módulo tiene datos (T1-375).
// Contra PostgreSQL real (ADR 0006), con las credenciales separadas del ADR 0011.
import path from "node:path";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { admitirBase, exigirRolDeLaAplicacion, leerTablas } from "./base.ts";
import { NegativaDeCarga } from "./entorno.ts";
import { FILAS_DE_LAS_MIGRACIONES, TABLAS_DE_LAS_MIGRACIONES } from "./recienMigrada.ts";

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

  it("la lista de recienMigrada.ts es la de una base recién migrada, tabla por tabla y fila por fila, y se admite", async () => {
    await base.migrar(RAIZ);
    const tablas = await leerTablas(base.pool);
    // Si falla por una migración nueva, se anota la tabla o la fila en recienMigrada.ts.
    const esperadas = Object.entries(TABLAS_DE_LAS_MIGRACIONES).flatMap(([esquema, nombres]) =>
      nombres.map((nombre) => `${esquema}.${nombre}`),
    );
    expect([...tablas.keys()].sort()).toEqual(esperadas.sort());
    // El registro del migrador se compara con los archivos de las migraciones, no con la lista.
    const conFilas = [...tablas].filter(([tabla, filas]) => filas?.length && tabla !== "plataforma.migraciones");
    const enOrden = (filas: readonly object[] | null) => new Set(filas);
    expect(new Map(conFilas.map(([tabla, filas]) => [tabla, enOrden(filas)]))).toEqual(
      new Map(Object.entries(FILAS_DE_LAS_MIGRACIONES).map(([tabla, filas]) => [tabla, enOrden(filas)])),
    );
    await (await admitir()).soltar();
  });

  it.each([
    ["en un esquema ajeno", "create schema ajeno; create table ajeno.nueva (id int)", "ajeno.nueva"],
    ["en el esquema de un módulo", "create table sucesos.nueva (id int)", "sucesos.nueva"],
    [
      "en public",
      "reset role; create table public.nueva (id int); grant select on public.nueva to crm_migrador",
      "public.nueva",
    ],
    [
      "en el esquema de la marca",
      "create schema datos_de_prueba; create table datos_de_prueba.nueva (id int)",
      "nueva",
    ],
    ["particionada", "create table sucesos.nueva (id int) partition by list (id)", "sucesos.nueva"],
    ["materializada", "create materialized view red.nueva as select codigo from red.lineas", "red.nueva"],
  ])("se niega con una tabla vacía que no conoce, %s", async (_caso, sentencia, tabla) => {
    await base.migrar(RAIZ);
    // Del migrador: la puede leer y ver que está vacía, y se niega igual.
    await base.pool.query(`set role crm_migrador; ${sentencia}; reset role`);
    expect(await negativa()).toContain(tabla);
  });

  it.each([
    ["ambiente.tipos_residuo", "update ambiente.tipos_residuo set peligroso = true where codigo = 'chatarra'"],
    ["ambiente.aspectos_inspeccion", "update ambiente.aspectos_inspeccion set nombre = 'Otro' where codigo = 'agua'"],
    ["auditoria.cabeza", "update auditoria.cabeza set secuencia = 1"],
    ["pgboss.version", "update pgboss.version set cron_on = now()"],
    ["sucesos.cursor_de_la_conciliacion_de_cargas", "delete from sucesos.cursor_de_la_conciliacion_de_cargas"],
  ])("se niega con la misma cantidad de filas o menos si cambió una sembrada de %s", async (tabla, sentencia) => {
    await base.migrar(RAIZ);
    const administrador = await base.pool.connect();
    try {
      // Sin los triggers, que no dejan tocar un registro inalterable.
      await administrador.query("set session_replication_role = replica");
      expect((await administrador.query(sentencia)).rowCount).toBe(1);
    } finally {
      administrador.release(true);
    }
    expect(await negativa()).toContain(tabla);
  });

  it("las particiones de una tabla conocida cambian con la fecha: vacías se admiten, y con una fila se niega", async () => {
    await base.migrar(RAIZ);
    await base.pool.query(
      `create table auditoria.registro_2031_05 partition of auditoria.registro
         for values from ('2031-05-01') to ('2031-06-01')`,
    );
    await (await admitir()).soltar();
    await base.pool.query("drop schema datos_de_prueba cascade");
    await base.pool.query(
      `create table pgboss.queue_stats_futura partition of pgboss.queue_stats
         for values from ('2031-05-01') to ('2031-05-02')`,
    );
    await base.pool.query("insert into pgboss.queue_stats (name, captured_on) values ('x', '2031-05-01 12:00Z')");
    expect(await negativa()).toContain("pgboss.queue_stats");
  });

  it.each([
    ["que no está en el código", "insert into plataforma.migraciones (esquema, nombre, huella) values ('x', '1', 'x')"],
    ["con otro contenido", "update plataforma.migraciones set huella = 'x' where id = 1"],
  ])("se niega con una migración aplicada %s", async (_caso, sentencia) => {
    await base.migrar(RAIZ);
    await base.pool.query(sentencia);
    expect(await negativa()).toContain("plataforma.migraciones");
  });

  it("se niega si una política de filas le esconde los datos al migrador", async () => {
    await base.migrar(RAIZ);
    await base.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
    await base.pool.query("alter table red.lineas enable row level security, force row level security");
    expect(await negativa()).toContain("red.lineas");
  });

  it("admite una base migrada a medias: a la lista le pueden sobrar tablas", async () => {
    const carpeta = path.join(RAIZ, "plataforma/auditoria/db/migraciones");
    await base.migrar([{ esquema: "auditoria", carpeta }]);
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

  it("se niega con filas en una tabla que no conoce, aunque la pueda leer", async () => {
    await base.migrar(RAIZ);
    await base.pool.query("set role crm_migrador; create table red.nueva as select 1 as id; reset role");
    expect(await negativa()).toContain("red.nueva");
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
