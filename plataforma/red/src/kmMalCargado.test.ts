// Corregir desde su primer día el km mal cargado de una estación (T1-613), como crm_app y con el `auditar` real: la versión
// equivocada queda guardada y marcada con su motivo y su autor, otra rige sus mismos días y ninguna lectura de
// `red.km_de_estaciones` vuelve a ver la equivocada. Si la línea tiene su acta, confirmada o pendiente, no se corrige.
import path from "node:path";
import { auditar, verificarCadena } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { conflicto } from "@crm/nucleo";
import type { KyselyPlugin } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CorreccionDeKmMalCargado,
  cambiarKmDeEstacion,
  corregirKmMalCargado,
  darDeAltaLinea,
  darDeAltaRamal,
  darDeBajaEstacion,
  liberarNombreDeEstacion,
  registrarEstacion,
  type UbicacionDeLaEstacion,
} from "./escritura.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import type { EsquemaDePrueba } from "./pruebas.test-utils.ts";
import { tramoEntre } from "./ubicacion.ts";

const ACTOR = "usuario:ana";
const MOTIVO = "El listado decía 12 y se cargó 10";
const RAMAL = "mal-uno";
const DESDE = "2020-01-01";

type Trx = Transaction<EsquemaDePrueba>;

let base: BaseDePrueba<EsquemaDePrueba>;
let app: Kysely<EsquemaDePrueba>;

beforeAll(async () => {
  base = await crearBaseDePrueba<EsquemaDePrueba>();
  await base.migrar([
    fuenteDeMigracionesRed,
    { esquema: "auditoria", carpeta: path.resolve(import.meta.dirname, "../../auditoria/db/migraciones") },
  ]);
  app = base.dbApp;
  await enTransaccion(base.db, async (trx) => {
    for (const linea of ["mal", "con-acta"]) await darDeAltaLinea(trx, { codigo: linea, nombre: linea });
    await darDeAltaRamal(trx, { id: RAMAL, linea: "mal", nombre: "Uno" });
    await darDeAltaRamal(trx, { id: "acta-uno", linea: "con-acta", nombre: "Uno" });
  });
  // Las actas son de `modulos/red-ferroviaria`, que este paquete no conoce: acá, una tabla con lo que hace falta.
  await base.pool.query(`
    create schema prueba;
    create table prueba.actas (linea text not null, estado text not null);
    grant usage on schema prueba to crm_app;
    grant select, insert, delete on prueba.actas to crm_app`);
});

afterAll(async () => {
  await base?.cerrar();
});

const candadoDelActa = (trx: Trx, linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`acta/${linea}`}, 0))`.execute(trx);

/** Lo que hace el módulo con `red_ferroviaria.actas_de_tdp`: toma el candado de la línea y rechaza si hay un acta viva. */
async function exigirSinActa(trx: Trx, { linea }: UbicacionDeLaEstacion) {
  await candadoDelActa(trx, linea);
  const { rows } = await sql<{ estado: string }>`
    select estado from prueba.actas where linea = ${linea} and estado in ('pendiente', 'confirmada')`.execute(trx);
  if (rows[0]) throw conflicto(`${linea} tiene un acta ${rows[0].estado}`);
}

const cargar = (nombre: string, km: number, ramal = RAMAL) =>
  enTransaccion(app, async (trx) => (await registrarEstacion(trx, { ramal, nombre, km, vigenteDesde: DESDE })).id);
const corregirEn = (trx: Trx, estacion: string, km: number, otros: Partial<CorreccionDeKmMalCargado> = {}) =>
  corregirKmMalCargado(
    trx,
    { estacion, km, dia: DESDE, motivo: MOTIVO, actor: ACTOR, ...otros },
    { exigirSinActa, auditar: auditar<EsquemaDePrueba> },
  );
const corregir = (estacion: string, km: number, otros: Partial<CorreccionDeKmMalCargado> = {}) =>
  enTransaccion(app, (trx) => corregirEn(trx, estacion, km, otros));

const filas = async (consulta: string, valores: unknown[] = []) => (await base.pool.query(consulta, valores)).rows;
/** Todas las versiones guardadas, la mal cargada incluida, en el orden en que se escribieron. */
const guardadas = async (estacion: string) =>
  (
    await filas(
      `select km::float8 as km, vigente_desde::text as desde, vigente_hasta::text as hasta,
              mal_cargado_motivo as motivo, mal_cargado_por as por
         from red.versiones_de_km_de_estaciones where estacion = $1 order by id`,
      [estacion],
    )
  ).map((f) => [f.km, f.desde, f.hasta, f.motivo, f.por]);
/** Lo que ve quien lee `red.km_de_estaciones`, como crm_app. */
const seLeen = async (estacion: string) => {
  const { rows } = await sql<{ km: number; desde: string; hasta: string | null }>`
    select km::float8 as km, vigente_desde::text as desde, vigente_hasta::text as hasta
      from red.km_de_estaciones where estacion = ${estacion}::bigint order by vigente_desde`.execute(app);
  return rows.map((f) => [f.km, f.desde, f.hasta]);
};
const enElTramo = async (estacion: string, fecha: string) =>
  (await tramoEntre(app, { ramal: RAMAL, kmDesde: -1000, kmHasta: 1000, fecha })).estaciones
    .filter((e) => e.id === estacion)
    .map((e) => e.km);
const auditados = (id: string) =>
  filas("select actor, accion, antes, despues from auditoria.registro where recurso = $1 order by secuencia", [
    `red.estacion/${id}`,
  ]);
const errorDe = (promesa: Promise<unknown>) =>
  promesa.then(
    () => undefined,
    (e: unknown) => e as { codigo?: string; estado?: number; code?: string; constraint?: string; message: string },
  );

/** Corre `primera` y la deja sin confirmar hasta que `segunda` espera un candado; devuelve el error de la segunda. */
async function enCarrera(primera: (trx: Trx) => Promise<unknown>, segunda: () => Promise<unknown>) {
  let soltar = () => {};
  const espera = new Promise<void>((r) => {
    soltar = r;
  });
  let escribio = () => {};
  const hecha = new Promise<void>((r) => {
    escribio = r;
  });
  const una = enTransaccion(app, async (trx) => {
    await primera(trx);
    escribio();
    await espera;
  });
  await Promise.race([hecha, una]);
  const otra = errorDe(segunda());
  try {
    await expect
      .poll(
        async () =>
          (
            await filas(
              `select count(*)::int as n from pg_stat_activity
                where datname = current_database() and wait_event_type = 'Lock'`,
            )
          )[0].n,
        { timeout: 10_000 },
      )
      .toBe(1);
  } finally {
    soltar();
  }
  await una;
  return otra;
}

describe("corregirKmMalCargado", () => {
  it("REQ-RED-012: el km se corrige desde el primer día: la versión equivocada queda marcada, con motivo y autor, y la reemplaza otra", async () => {
    const id = await cargar("Federal", 10);
    await expect(corregir(id, 12, { motivo: ` ${MOTIVO} ` })).resolves.toEqual({
      linea: "mal",
      ramal: RAMAL,
      kmAnterior: 10,
      km: 12,
      vigenteDesde: DESDE,
      vigenteHasta: null,
    });
    expect(await guardadas(id)).toEqual([
      [10, DESDE, null, MOTIVO, ACTOR],
      [12, DESDE, null, null, null],
    ]);
    expect(await seLeen(id)).toEqual([[12, DESDE, null]]);
    expect(await enElTramo(id, DESDE)).toEqual([12]);
    expect(await enElTramo(id, "2026-01-01")).toEqual([12]);
    expect(await auditados(id)).toEqual([
      {
        actor: ACTOR,
        accion: "corregir-km-mal-cargado",
        antes: { km: 10, vigenteDesde: DESDE, vigenteHasta: null },
        despues: { km: 12, vigenteDesde: DESDE, vigenteHasta: null, motivo: MOTIVO },
      },
    ]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });

  it("REQ-RED-012: cuándo se marcó es la hora de la transacción que corrige, y solo en la versión marcada", async () => {
    const id = await cargar("Hora de la marca", 15);
    const marcas = await enTransaccion(app, async (trx) => {
      await corregirEn(trx, id, 16);
      const { rows } = await sql<{ km: number; ahora: boolean | null }>`
        select km::float8 as km, mal_cargado_en = now() as ahora
          from red.versiones_de_km_de_estaciones where estacion = ${id}::bigint order by id`.execute(trx);
      return rows;
    });
    expect(marcas).toEqual([
      { km: 15, ahora: true },
      { km: 16, ahora: null },
    ]);
  });

  it("REQ-RED-012: con otra versión después, la nueva rige los mismos días que la equivocada y la otra no cambia", async () => {
    const id = await cargar("Dos versiones", 20);
    await enTransaccion(app, (trx) => cambiarKmDeEstacion(trx, { estacion: id, km: 21, vigenteDesde: "2022-01-01" }));
    // Cualquier día en que regía la equivocada la nombra.
    await expect(corregir(id, 19, { dia: "2021-06-01" })).resolves.toMatchObject({
      kmAnterior: 20,
      vigenteDesde: DESDE,
      vigenteHasta: "2022-01-01",
    });
    expect(await seLeen(id)).toEqual([
      [19, DESDE, "2022-01-01"],
      [21, "2022-01-01", null],
    ]);
    await corregir(id, 22, { dia: "2022-01-01" });
    expect(await seLeen(id)).toEqual([
      [19, DESDE, "2022-01-01"],
      [22, "2022-01-01", null],
    ]);
  });

  it("REQ-RED-012: la corregida se puede volver a corregir, cambiar desde otro día y dar de baja", async () => {
    const id = await cargar("Otra vez", 30);
    await corregir(id, 31);
    await corregir(id, 32);
    await enTransaccion(app, (trx) => cambiarKmDeEstacion(trx, { estacion: id, km: 33, vigenteDesde: "2023-01-01" }));
    await enTransaccion(app, (trx) => darDeBajaEstacion(trx, { estacion: id, desde: "2024-01-01" }));
    expect(await guardadas(id)).toEqual([
      [30, DESDE, null, MOTIVO, ACTOR],
      [31, DESDE, null, MOTIVO, ACTOR],
      [32, DESDE, "2023-01-01", null, null],
      [33, "2023-01-01", "2024-01-01", null, null],
    ]);
    expect(await enElTramo(id, "2024-01-01")).toEqual([]);
    // Cerrada con fecha no queda abierta por la que está marcada: su nombre no se libera.
    const liberar = enTransaccion(app, (trx) =>
      liberarNombreDeEstacion(trx, { estacion: id, motivo: MOTIVO, actor: ACTOR }, auditar<EsquemaDePrueba>),
    );
    expect(await errorDe(liberar)).toMatchObject({ codigo: "conflicto", estado: 409 });
  });

  it("REQ-RED-012: una estación que rige desde siempre también se corrige", async () => {
    const [{ id }] = await filas(
      `insert into red.estaciones (ramal, nombre) values ('${RAMAL}', 'De siempre') returning id::text as id`,
    );
    await base.pool.query(
      `insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde) values (${id}, '${RAMAL}', 40, '-infinity')`,
    );
    await expect(corregir(id, 41)).resolves.toMatchObject({ vigenteDesde: "0001-01-01", vigenteHasta: null });
    expect(await seLeen(id)).toEqual([[41, "-infinity", null]]);
  });

  it.each(["pendiente", "confirmada"])(
    "REQ-RED-012: con el acta %s de la línea no se corrige y no cambia nada; descartada, sí",
    async (estado) => {
      const id = await cargar(`Con acta ${estado}`, 50, "acta-uno");
      await base.pool.query("insert into prueba.actas values ('con-acta', $1)", [estado]);
      try {
        expect(await errorDe(corregir(id, 51))).toMatchObject({ codigo: "conflicto", estado: 409 });
        expect(await guardadas(id)).toEqual([[50, DESDE, null, null, null]]);
        expect(await auditados(id)).toEqual([]);
        await base.pool.query("update prueba.actas set estado = 'descartada'");
        await expect(corregir(id, 51)).resolves.toMatchObject({ linea: "con-acta", ramal: "acta-uno", km: 51 });
      } finally {
        await base.pool.query("delete from prueba.actas");
      }
    },
  );

  it("REQ-RED-012: rechaza lo que no se puede corregir, sin dejar nada", async () => {
    const id = await cargar("Rechazos", 60);
    const liberada = await cargar("Liberada", 61);
    await enTransaccion(app, (trx) =>
      liberarNombreDeEstacion(trx, { estacion: liberada, motivo: MOTIVO, actor: ACTOR }, auditar<EsquemaDePrueba>),
    );
    const foto = async () => [
      await filas("select * from red.versiones_de_km_de_estaciones order by id"),
      await filas("select secuencia from auditoria.registro order by secuencia"),
    ];
    const antes = await foto();
    const casos: [string, number, Partial<CorreccionDeKmMalCargado>, string, number][] = [
      [id, 62, { motivo: " \t " }, "motivo-obligatorio", 422],
      [id, 62, { motivo: undefined as unknown as string }, "motivo-obligatorio", 422],
      [id, Number.NaN, {}, "ubicacion-invalida", 400],
      [id, 62, { dia: "2020-02-30" }, "ubicacion-invalida", 400],
      [id, 62, { dia: "2019-12-31" }, "no-encontrado", 404],
      [id, 60.0001, {}, "conflicto", 409],
      ["999999", 62, {}, "no-encontrado", 404],
      ["no-es-un-id", 62, {}, "no-encontrado", 404],
      [liberada, 62, {}, "no-encontrado", 404],
    ];
    for (const [estacion, km, otros, codigo, estado] of casos) {
      expect(await errorDe(corregir(estacion, km, otros)), `${estacion} ${km} ${codigo}`).toMatchObject({
        codigo,
        estado,
      });
    }
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-012: sin transacción, sin quien controle el acta o sin auditoría, no corrige", async () => {
    const id = await cargar("Revertida", 70);
    const datos: CorreccionDeKmMalCargado = { estacion: id, km: 71, dia: DESDE, motivo: MOTIVO, actor: ACTOR };
    const con = { exigirSinActa, auditar: auditar<EsquemaDePrueba> };
    await expect(corregirKmMalCargado(app as unknown as Trx, datos, con)).rejects.toThrow(/transacción del caso/);
    for (const falta of ["exigirSinActa", "auditar"] as const) {
      const sinEso = { ...con, [falta]: undefined } as unknown as typeof con;
      await expect(
        enTransaccion(app, (trx) => corregirKmMalCargado(trx, datos, sinEso)),
        falta,
      ).rejects.toThrow(falta);
    }
    const falla = async () => {
      throw new Error("falla al auditar");
    };
    await expect(
      enTransaccion(app, (trx) => corregirKmMalCargado(trx, datos, { exigirSinActa, auditar: falla })),
    ).rejects.toThrow("falla al auditar");
    expect(await guardadas(id)).toEqual([[70, DESDE, null, null, null]]);
  });
});

describe("la base cuida la historia aunque no se use la función", () => {
  const TABLA = "red.versiones_de_km_de_estaciones";
  const intento = (sentencia: string) => errorDe(base.poolApp.query(sentencia));

  it("REQ-RED-012: como crm_app, una versión no se marca sin otra que la reemplace, sin motivo ni autor, ni cambiándole la baja", async () => {
    const id = await cargar("Directa", 80);
    const marcar = (cambio: string) => intento(`update ${TABLA} set ${cambio} where estacion = ${id}`);
    expect(await marcar("mal_cargado_motivo = 'x', mal_cargado_por = 'usuario:x'")).toMatchObject({
      code: "23514",
      constraint: "km_mal_cargado_sin_reemplazo",
    });
    for (const cambio of [
      "mal_cargado_motivo = 'x'",
      "mal_cargado_por = 'usuario:x'",
      "mal_cargado_motivo = ' ', mal_cargado_por = 'usuario:x'",
      "mal_cargado_motivo = 'x', mal_cargado_por = ' '",
    ]) {
      expect(await marcar(cambio), cambio).toMatchObject({ code: "23514", constraint: "km_mal_cargado_con_motivo" });
    }
    expect(
      await marcar("mal_cargado_motivo = 'x', mal_cargado_por = 'usuario:x', vigente_hasta = '2021-01-01'"),
    ).toMatchObject({ code: "23001" });
    expect(await guardadas(id)).toEqual([[80, DESDE, null, null, null]]);
  });

  it("REQ-RED-012: como crm_app, la marca no se cambia ni se saca, y a la marcada no se le pone la baja", async () => {
    const id = await cargar("Marcada", 81);
    await corregir(id, 82);
    const antes = await guardadas(id);
    for (const cambio of [
      "mal_cargado_motivo = null, mal_cargado_por = null",
      "mal_cargado_motivo = 'otro'",
      "vigente_hasta = '2021-01-01'",
    ]) {
      const sentencia = `update ${TABLA} set ${cambio} where estacion = ${id} and mal_cargado_motivo is not null`;
      expect(await intento(sentencia), cambio).toMatchObject({ code: "23001" });
    }
    for (const sentencia of [
      `update ${TABLA} set km = 1 where estacion = ${id}`,
      `update ${TABLA} set mal_cargado_en = now() where estacion = ${id}`,
      `update ${TABLA} set reemplaza_a = null where estacion = ${id}`,
      `delete from ${TABLA} where estacion = ${id}`,
    ]) {
      expect(await intento(sentencia), sentencia).toMatchObject({ code: "42501" });
    }
    // Ni quien migra: el trigger, no el permiso.
    for (const cambio of ["km = 1", "reemplaza_a = null"]) {
      const directo = errorDe(base.pool.query(`update ${TABLA} set ${cambio} where estacion = ${id}`));
      expect(await directo, cambio).toMatchObject({ code: "23001" });
    }
    expect(await guardadas(id)).toEqual(antes);
  });

  it("REQ-RED-012: como crm_app, solo se reemplaza una marcada de la misma estación, una vez, y con sus mismos días", async () => {
    const id = await cargar("Reemplazada", 83);
    const otra = await cargar("Otra", 84);
    await corregir(id, 85);
    const [marcada, vigente] = (
      await filas(`select id::text as id from ${TABLA} where estacion = $1 order by id`, [id])
    ).map((f) => f.id as string);
    const reemplazar = (estacion: string, a: string) =>
      intento(`insert into ${TABLA} (estacion, ramal, km, reemplaza_a) values (${estacion}, '${RAMAL}', 1, ${a})`);
    // La que vale no se reemplaza sin marcarla, ni una estación toma los días de la versión de otra.
    expect(await reemplazar(id, vigente as string)).toMatchObject({ code: "23514" });
    expect(await reemplazar(otra, marcada as string)).toMatchObject({ code: "23514" });
    expect(await reemplazar(id, marcada as string)).toMatchObject({ code: "23505" });
    // Los días los pone la base: pedir otros no agranda ni achica lo que se corrige.
    await enTransaccion(app, async (trx) => {
      await sql`update red.versiones_de_km_de_estaciones set mal_cargado_motivo = 'x', mal_cargado_por = 'usuario:x'
                 where id = ${vigente}::bigint`.execute(trx);
      await sql`insert into red.versiones_de_km_de_estaciones (estacion, ramal, km, vigente_desde, reemplaza_a)
                values (${id}::bigint, ${RAMAL}, 86, '1990-01-01', ${vigente}::bigint)`.execute(trx);
    });
    expect(await seLeen(id)).toEqual([[86, DESDE, null]]);
  });

  it("REQ-RED-012: por la vista se agrega como antes: la estación y su km en una sentencia, con el id que pone la base", async () => {
    const { rows } = await base.poolApp.query(
      `with n as (insert into red.estaciones (ramal, nombre) values ('${RAMAL}', 'De una vez') returning id, ramal)
       insert into red.km_de_estaciones (estacion, ramal, km, vigente_desde) select id, ramal, 88, $1 from n
       returning id::text as id, estacion::text as estacion`,
      [DESDE],
    );
    const { estacion, id } = rows[0];
    expect(await filas(`select id::text as id from ${TABLA} where estacion = $1`, [estacion])).toEqual([{ id }]);
    expect(await seLeen(estacion)).toEqual([[88, DESDE, null]]);
    const conId = `insert into red.km_de_estaciones (id, estacion, ramal, km, vigente_desde)
                   values (999999, ${estacion}, '${RAMAL}', 1, '2019-01-01')`;
    expect(await errorDe(base.pool.query(conId))).toMatchObject({ code: "428C9" });
    expect(await intento(conId)).toMatchObject({ code: "42501" });
  });

  it("REQ-RED-012: ninguna versión nace marcada, tampoco con la credencial dueña", async () => {
    const id = await cargar("Nace", 87);
    const directo = base.pool.query(
      `insert into ${TABLA} (estacion, ramal, km, vigente_desde, mal_cargado_motivo, mal_cargado_por, mal_cargado_en)
       values (${id}, '${RAMAL}', 1, '2019-01-01', 'x', 'usuario:x', now())`,
    );
    expect(await errorDe(directo)).toMatchObject({ code: "23514" });
  });
});

describe("dos a la vez", () => {
  it("REQ-RED-012: un acta que se registra mientras se corrige frena la corrección: el control corre con el candado tomado", async () => {
    const id = await cargar("Acta en carrera", 90, "acta-uno");
    try {
      const error = await enCarrera(
        async (trx) => {
          await candadoDelActa(trx, "con-acta");
          await sql`insert into prueba.actas values ('con-acta', 'pendiente')`.execute(trx);
        },
        () => corregir(id, 91),
      );
      expect(error).toMatchObject({ codigo: "conflicto", estado: 409 });
      expect(await guardadas(id)).toEqual([[90, DESDE, null, null, null]]);
    } finally {
      await base.pool.query("delete from prueba.actas");
    }
  });

  it("REQ-RED-012: dos correcciones de la misma versión se ordenan y la segunda corrige lo que dejó la primera", async () => {
    const id = await cargar("Dos correcciones", 92);
    const error = await enCarrera(
      (trx) => corregirEn(trx, id, 93),
      () => corregir(id, 94),
    );
    expect(error).toBeUndefined();
    expect((await guardadas(id)).map((v) => v[0])).toEqual([92, 93, 94]);
    expect(await seLeen(id)).toEqual([[94, DESDE, null]]);
  });

  // La mudanza no toma el candado del acta: la corrección espera a la versión misma y la vuelve a leer al soltarse.
  const mudar = (estacion: string, km: number) => (trx: Trx) =>
    cambiarKmDeEstacion(trx, { estacion, km, vigenteDesde: "2024-01-01" });

  it("REQ-RED-012: una corrección que esperaba a un cambio de km, sin el candado del acta, da 404 si su día es posterior a la mudanza", async () => {
    const id = await cargar("Mudanza y día posterior", 100);
    expect(await enCarrera(mudar(id, 101), () => corregir(id, 102, { dia: "2025-01-01" }))).toMatchObject({
      codigo: "no-encontrado",
      estado: 404,
    });
    expect(await guardadas(id)).toEqual([
      [100, DESDE, "2024-01-01", null, null],
      [101, "2024-01-01", null, null, null],
    ]);
    expect(await auditados(id)).toEqual([]);
  });

  it("REQ-RED-012: una corrección que esperaba a un cambio de km, sin el candado del acta, audita la baja que puso la mudanza si su día es anterior", async () => {
    const id = await cargar("Mudanza y día anterior", 103);
    expect(await enCarrera(mudar(id, 104), () => corregir(id, 105, { dia: "2021-01-01" }))).toBeUndefined();
    expect(await seLeen(id)).toEqual([
      [105, DESDE, "2024-01-01"],
      [104, "2024-01-01", null],
    ]);
    expect(await auditados(id)).toMatchObject([
      {
        antes: { km: 103, vigenteDesde: DESDE, vigenteHasta: "2024-01-01" },
        despues: { km: 105, vigenteDesde: DESDE, vigenteHasta: "2024-01-01" },
      },
    ]);
  });

  it("REQ-RED-012: un cambio de km que esperaba a la corrección, sin el candado del acta, no deja dos que rigen", async () => {
    const id = await cargar("Cambio en carrera", 95);
    const error = await enCarrera(
      (trx) => corregirEn(trx, id, 96),
      () => enTransaccion(app, (trx) => cambiarKmDeEstacion(trx, { estacion: id, km: 97, vigenteDesde: "2024-01-01" })),
    );
    expect(error).toMatchObject({ codigo: "vigencia-superpuesta", estado: 409 });
    expect(await seLeen(id)).toEqual([[96, DESDE, null]]);
  });
});

describe("la baja de una estación que espera a otro cambio del km", () => {
  const BAJA = "2025-01-01";
  const darDeBaja = (estacion: string, desde = BAJA) =>
    enTransaccion(app, (trx) => darDeBajaEstacion(trx, { estacion, desde }));
  const pidDe = async (trx: Trx) =>
    (await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx)).rows[0]?.pid as number;

  /** Hace `cambio` y lo deja sin confirmar hasta que se llama a `confirmar`. */
  async function sinConfirmar(cambio: (trx: Trx) => Promise<unknown>) {
    const hecho = Promise.withResolvers<number>();
    const soltar = Promise.withResolvers<void>();
    const fin = enTransaccion(app, async (trx) => {
      await cambio(trx);
      hecho.resolve(await pidDe(trx));
      await soltar.promise;
    });
    fin.catch(hecho.reject);
    const pid = await hecho.promise;
    return {
      pid,
      confirmar: () => {
        soltar.resolve();
        return fin;
      },
    };
  }

  /**
   * Da de baja mientras se corrige el km una vez tras otra. Cada corrección se hace cuando la baja dejó de esperar a la
   * anterior y todavía no volvió a buscar, y se confirma recién cuando la base dice que la baja la espera a ella.
   */
  async function bajaEntreCorrecciones(estacion: string, kms: number[]) {
    const corregirA = (km: number) => sinConfirmar((trx) => corregirEn(trx, estacion, km));
    const [primera, ...siguientes] = kms;
    const enCurso = [await corregirA(primera as number)];
    // La búsqueda que esperó vuelve sin filas: ahí se mete la corrección siguiente.
    const intercalar: KyselyPlugin = {
      transformQuery: ({ node }) => node,
      transformResult: async ({ result }) => {
        const km = result.rows.length === 0 ? siguientes.shift() : undefined;
        if (km !== undefined) enCurso.push(await corregirA(km));
        return result;
      },
    };
    const pidDeLaBaja = Promise.withResolvers<number>();
    const baja = errorDe(
      enTransaccion(app, async (trx) => {
        pidDeLaBaja.resolve(await pidDe(trx));
        await darDeBajaEstacion(trx.withPlugin(intercalar), { estacion, desde: BAJA });
      }),
    );
    const pid = await pidDeLaBaja.promise;
    let esperas = 0;
    try {
      for (; esperas < kms.length; esperas++) {
        await expect
          .poll(
            async () => {
              const [{ pids }] = await filas("select pg_blocking_pids($1) as pids", [pid]);
              return pids.length === 1 && pids[0] === enCurso[esperas]?.pid;
            },
            { timeout: 10_000, message: `la baja espera a la corrección ${esperas + 1}` },
          )
          .toBe(true);
        await enCurso[esperas]?.confirmar();
      }
    } finally {
      await Promise.all(enCurso.map((c) => c.confirmar()));
    }
    return baja;
  }

  it("REQ-RED-012: si esperaba a una corrección, da de baja la versión corregida y no responde que la estación no existe", async () => {
    const id = await cargar("Baja y corrección", 110);
    expect(await bajaEntreCorrecciones(id, [111])).toBeUndefined();
    expect(await guardadas(id)).toEqual([
      [110, DESDE, null, MOTIVO, ACTOR],
      [111, DESDE, BAJA, null, null],
    ]);
    expect(await enElTramo(id, "2024-12-31")).toEqual([111]);
    expect(await enElTramo(id, BAJA)).toEqual([]);
  });

  it("REQ-RED-012: si después espera a otra corrección, da de baja la que dejó la última", async () => {
    const id = await cargar("Baja y dos correcciones", 112);
    expect(await bajaEntreCorrecciones(id, [113, 114])).toBeUndefined();
    expect(await guardadas(id)).toEqual([
      [112, DESDE, null, MOTIVO, ACTOR],
      [113, DESDE, null, MOTIVO, ACTOR],
      [114, DESDE, BAJA, null, null],
    ]);
  });

  it("REQ-RED-012: si las correcciones no paran, deja de esperar con un 409, que no dice que la estación no existe, y no cambia nada", async () => {
    const id = await cargar("Baja sin fin", 120);
    expect(await bajaEntreCorrecciones(id, [121, 122, 123, 124, 125])).toMatchObject({
      codigo: "conflicto",
      estado: 409,
    });
    expect(await seLeen(id)).toEqual([[125, DESDE, null]]);
    // Repetirla alcanza.
    await darDeBaja(id);
    expect(await seLeen(id)).toEqual([[125, DESDE, BAJA]]);
  });

  it("REQ-RED-012: si esperaba a otra baja, sigue respondiendo 404 y vale la primera", async () => {
    const id = await cargar("Dos bajas", 130);
    const error = await enCarrera(
      (trx) => darDeBajaEstacion(trx, { estacion: id, desde: BAJA }),
      () => darDeBaja(id, "2026-01-01"),
    );
    expect(error).toMatchObject({ codigo: "no-encontrado", estado: 404 });
    expect(await seLeen(id)).toEqual([[130, DESDE, BAJA]]);
  });

  it("REQ-RED-012: si lo que esperaba corrigió el km y liberó el nombre, responde 404 y no la cierra", async () => {
    const id = await cargar("Corregida y liberada", 131);
    const error = await enCarrera(
      async (trx) => {
        await corregirEn(trx, id, 132);
        await liberarNombreDeEstacion(trx, { estacion: id, motivo: MOTIVO, actor: ACTOR }, auditar<EsquemaDePrueba>);
      },
      () => darDeBaja(id),
    );
    expect(error).toMatchObject({ codigo: "no-encontrado", estado: 404 });
    expect(await seLeen(id)).toEqual([[132, DESDE, null]]);
  });

  it("REQ-RED-012: si esperaba a una mudanza, responde como si llegara después: la cierra, o 409 si la baja va antes de mudarse", async () => {
    const mudar = (estacion: string, km: number) => (trx: Trx) =>
      cambiarKmDeEstacion(trx, { estacion, km, vigenteDesde: "2024-01-01" });
    const id = await cargar("Baja y mudanza", 133);
    expect(await enCarrera(mudar(id, 134), () => darDeBaja(id))).toBeUndefined();
    expect(await seLeen(id)).toEqual([
      [133, DESDE, "2024-01-01"],
      [134, "2024-01-01", BAJA],
    ]);
    const otra = await cargar("Baja antes de la mudanza", 135);
    expect(await enCarrera(mudar(otra, 136), () => darDeBaja(otra, "2023-01-01"))).toMatchObject({
      codigo: "vigencia-superpuesta",
      estado: 409,
    });
    expect(await seLeen(otra)).toEqual([
      [135, DESDE, "2024-01-01"],
      [136, "2024-01-01", null],
    ]);
  });

  it("REQ-RED-012: una estación que no está o ya estaba dada de baja da 404", async () => {
    const id = await cargar("Ya cerrada", 137);
    await darDeBaja(id);
    for (const estacion of ["999999", id]) {
      expect(await errorDe(darDeBaja(estacion, "2026-01-01")), estacion).toMatchObject({
        codigo: "no-encontrado",
        estado: 404,
      });
    }
  });
});
