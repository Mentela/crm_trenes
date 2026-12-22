// La base solo se admite con su marca `entorno=pruebas`, que se crea únicamente si ningún módulo tiene datos (T1-375).
// Contra PostgreSQL real (ADR 0006), con las credenciales separadas del ADR 0011.
import path from "node:path";
import { migracionesPendientes, migrarMonorepo } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { admitirBase } from "./base.ts";
import { type Desvio, levantarDesvio } from "./desvio.test-utils.ts";
import { NegativaDeCarga } from "./entorno.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
const PEDIDO = { semilla: "crm", referencia: new Date("2026-12-22T15:00:00Z") };
type Pedido = { semilla: string; referencia?: Date };

let base: BaseDePrueba;
beforeEach(async () => {
  base = await crearBaseDePrueba();
});
afterEach(() => base?.cerrar());

const urls = () => ({ urlApp: base.urlApp, urlMigracion: base.urlMigrador });
const admitir = (pedido: Pedido = PEDIDO, cambios: Partial<ReturnType<typeof urls>> = {}, preparar = async () => {}) =>
  admitirBase({ ...urls(), ...cambios }, pedido, preparar);

/** Todos los esquemas y las relaciones de la base, con la cantidad de filas de cada tabla propia. */
async function foto(pool = base.pool) {
  const { rows } = await pool.query<{ objeto: string; filas: string | null }>(
    `select n.nspname || coalesce('.' || c.relname, '') as objeto,
            case when c.relkind in ('r', 'p') then
              (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname),
                                                   false, true, '')))[1]::text end as filas
       from pg_namespace n left join pg_class c on c.relnamespace = n.oid
      where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
      order by 1`,
  );
  return rows;
}

/** Falla si la admite; comprueba que no escribió nada, ni preparó el almacén. Devuelve los motivos. */
async function negativa(pedido?: Pedido, cambios?: Partial<ReturnType<typeof urls>>) {
  const antes = await foto();
  let preparado = false;
  const error = await admitir(pedido, cambios, async () => {
    preparado = true;
  }).then(
    async (admitida) => {
      await admitida.soltar();
      return null;
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(NegativaDeCarga);
  expect(await foto()).toEqual(antes);
  expect(preparado).toBe(false);
  return (error as NegativaDeCarga).motivos.join("\n");
}

describe("admisión de la base", () => {
  it("marca una base sin migrar como entorno=pruebas, y la vuelve a admitir con la referencia de la primera carga", async () => {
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

  it("se niega con una base migrada y vacía, y dice cómo crear una nueva", async () => {
    await base.migrar(RAIZ);
    const motivos = await negativa();
    expect(motivos).toContain("el esquema ambiente");
    expect(motivos).toContain("create database");
    expect(motivos).toContain("create extension postgis");
    expect(motivos).toContain("README");
  });

  it("se niega con los maestros cargados y sin sucesos, como arranca producción", async () => {
    await base.migrar(RAIZ);
    await base.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
    expect(await negativa()).toContain("el esquema ambiente");
  });

  it("se niega con una base migrada a medias que no tiene la marca", async () => {
    await base.migrar([{ esquema: "auditoria", carpeta: path.join(RAIZ, "plataforma/auditoria/db/migraciones") }]);
    expect(await negativa()).toContain("el esquema auditoria");
  });

  it.each([
    ["un esquema ajeno vacío", "create schema ajeno", "el esquema ajeno"],
    ["el esquema de la marca, sin la marca", "create schema datos_de_prueba", "el esquema datos_de_prueba"],
    // Del administrador: el migrador ni siquiera la puede leer.
    ["una tabla ajena vacía", "create table public.nueva (id int)", "public.nueva"],
    ["una tabla ajena con filas", "create table public.nueva as select 1 as id", "public.nueva"],
    ["una tabla particionada", "create table public.nueva (id int) partition by list (id)", "public.nueva"],
    ["una vista", "create view public.nueva as select 1 as id", "public.nueva"],
    ["una vista materializada", "create materialized view public.nueva as select 1 as id", "public.nueva"],
    ["una secuencia", "create sequence public.nueva", "public.nueva"],
    ["una extensión que no es PostGIS", "create extension btree_gist", "la extensión btree_gist"],
  ])("se niega con %s", async (_caso, sentencia, objeto) => {
    await base.pool.query(sentencia);
    expect(await negativa()).toContain(objeto);
  });

  it("con la marca, completa una migración que quedó a medias", async () => {
    await (await admitir()).soltar();
    await base.migrar([{ esquema: "auditoria", carpeta: path.join(RAIZ, "plataforma/auditoria/db/migraciones") }]);
    expect(await migracionesPendientes(base.pool, RAIZ)).not.toEqual([]);
    const admitida = await admitir();
    await migrarMonorepo(admitida.pool, RAIZ);
    await admitida.soltar();
    expect(await migracionesPendientes(base.pool, RAIZ)).toEqual([]);
  });

  it("si el almacén falla no deja la marca: la repetición sin fecha usa la suya, no la de la que falló", async () => {
    const antes = await foto();
    const caido = async () => {
      throw new Error("almacén caído");
    };
    await expect(admitir(PEDIDO, {}, caido)).rejects.toThrow("almacén caído");
    expect(await foto()).toEqual(antes);
    const inicio = Date.now();
    const repetida = await admitir({ semilla: "crm" });
    await repetida.soltar();
    expect(repetida.referencia.getTime()).toBeGreaterThan(inicio - 60_000);
  });

  it("se niega con la marca entorno=produccion, aunque no tenga datos", async () => {
    await (await admitir()).soltar();
    await base.pool.query("update datos_de_prueba.marca set entorno = 'produccion'");
    expect(await negativa()).toContain("entorno=produccion");
  });

  it("se niega con una marca que puso otro y no puede leer", async () => {
    await base.pool.query("create schema datos_de_prueba; create table datos_de_prueba.marca (entorno text)");
    expect(await negativa()).toContain("no puso esta carga");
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
      expect(await negativa(PEDIDO, { urlApp: otra.urlApp })).toContain("no llega a la misma base");
      // También con la marca puesta: se controla en cada carga.
      await (await admitir()).soltar();
      expect(await negativa(PEDIDO, { urlApp: otra.urlApp })).toContain("no llega a la misma base");
    } finally {
      await otra.cerrar();
    }
  });

  it("se niega si la credencial de la aplicación no entra como crm_app (ADR 0011)", async () => {
    expect(await negativa(PEDIDO, { urlApp: base.urlMigrador })).toContain("entró como crm_migrador");
    const admitida = await admitir();
    const { rows } = await admitida.poolApp.query("select current_user as rol");
    await admitida.soltar();
    expect(rows).toEqual([{ rol: "crm_app" }]);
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
    await expect(admitir(PEDIDO, { urlMigracion: url.toString() })).rejects.toMatchObject({ code: "28P01" });
  });
});

describe("cada conexión nueva, después de admitir", () => {
  let otra: BaseDePrueba;
  let desvio: Desvio;
  beforeEach(async () => {
    otra = await crearBaseDePrueba();
    desvio = await levantarDesvio(base, otra);
  });
  afterEach(async () => {
    await desvio?.cerrar();
    await otra?.cerrar();
  });

  it.each(["pool", "poolApp"] as const)("%s no entrega una que ahora llega a otra base", async (cual) => {
    // Con permiso para escribir en la otra: si se entregara la conexión, la tabla recibiría la fila.
    await otra.pool.query("create table public.nueva (id int); grant insert on public.nueva to public");
    const admitida = await admitir(PEDIDO, {
      urlApp: desvio.url(base.urlApp),
      urlMigracion: desvio.url(base.urlMigrador),
    });
    try {
      await admitida[cual].query("select 1");
      desvio.desviar();
      await desvio.cortar(cual === "pool" ? "crm_migrador" : "crm_app");
      await expect(admitida[cual].query("insert into public.nueva values (1)")).rejects.toThrow(
        "no llega a la misma base",
      );
      expect(admitida.rechazo()?.message).toContain("Se cortó la carga");
    } finally {
      await admitida.soltar();
    }
    expect((await otra.pool.query("select * from public.nueva")).rows).toEqual([]);
  });

  it("si se cae la sesión que admitió la base, ya no se entrega ninguna", async () => {
    const admitida = await admitir();
    try {
      await base.pool.query(
        `select pg_terminate_backend(pid) from pg_stat_activity
          where datname = current_database() and usename in ('crm_migrador', 'crm_app')`,
      );
      await expect(admitida.pool.query("select 1")).rejects.toThrow();
      await expect(admitida.poolApp.query("select 1")).rejects.toThrow();
      await expect(admitida.poolApp.query("select 1")).rejects.toThrow("no llega a la misma base");
    } finally {
      await admitida.soltar();
    }
  });
});
