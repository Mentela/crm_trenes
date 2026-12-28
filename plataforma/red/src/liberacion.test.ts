// Liberar el nombre de una estación mal cargada (T1-528), como crm_app y con el `auditar` real: la estación queda guardada
// como se cargó, su nombre lo puede usar otra y dos que valen nunca se llaman igual en un ramal, tampoco en carrera.
import path from "node:path";
import { auditar, verificarCadena } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cambiarKmDeEstacion,
  corregirNombre,
  darDeAltaLinea,
  darDeAltaRamal,
  darDeBajaEstacion,
  type LiberacionDeNombre,
  liberarNombreDeEstacion,
  registrarEstacion,
} from "./escritura.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import type { EsquemaDePrueba } from "./pruebas.test-utils.ts";
import { tramoEntre } from "./ubicacion.ts";

const ACTOR = "usuario:ana";
const MOTIVO = "La estación existe: se había dado de baja por error";
const RAMAL = "lib-uno";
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
    await darDeAltaLinea(trx, { codigo: "lib", nombre: "Línea" });
    await darDeAltaRamal(trx, { id: RAMAL, linea: "lib", nombre: "Uno" });
    await darDeAltaRamal(trx, { id: "lib-dos", linea: "lib", nombre: "Dos" });
  });
});

afterAll(async () => {
  await base?.cerrar();
});

const cargarEn = async (trx: Trx, nombre: string, km = 1, ramal = RAMAL) =>
  (await registrarEstacion(trx, { ramal, nombre, km, vigenteDesde: DESDE })).id;
const cargar = (nombre: string, km = 1) => enTransaccion(app, (trx) => cargarEn(trx, nombre, km));
const liberarEn = (trx: Trx, estacion: string, otros: Partial<LiberacionDeNombre> = {}) =>
  liberarNombreDeEstacion(trx, { estacion, motivo: MOTIVO, actor: ACTOR, ...otros }, auditar<EsquemaDePrueba>);
const liberar = (estacion: string, otros: Partial<LiberacionDeNombre> = {}) =>
  enTransaccion(app, (trx) => liberarEn(trx, estacion, otros));
/** Lo que hace quien repone una estación sacada por error: nombra la baja, libera y vuelve a cargar, todo junto. */
const reponer = (estacion: string, km: number) =>
  enTransaccion(app, async (trx) => {
    const { nombre } = await liberarEn(trx, estacion);
    return cargarEn(trx, nombre, km);
  });

const filas = async (consulta: string, valores: unknown[] = []) => (await base.pool.query(consulta, valores)).rows;
const llamadas = (nombre: string) =>
  filas(
    `select e.id::text as id, e.nombre, e.nombre_liberado as liberado,
            (select array_agg(k.km::float8 order by k.id) from red.km_de_estaciones k where k.estacion = e.id) as km
       from red.estaciones e where e.ramal = $1 and e.nombre = $2 order by e.id`,
    [RAMAL, nombre],
  );
const auditados = (id: string) =>
  filas("select actor, accion, antes, despues from auditoria.registro where recurso = $1 order by secuencia", [
    `red.estacion/${id}`,
  ]);
const errorDe = (promesa: Promise<unknown>) =>
  promesa.then(
    () => undefined,
    (e: unknown) => e as { codigo?: string; estado?: number; code?: string },
  );

/** Espera a que `cuantas` sesiones de esta base esperen un candado. */
const esperando = (cuantas: number) =>
  expect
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
    .toBe(cuantas);

/** Corre `primera` y la deja sin confirmar hasta que `segunda` espera un candado; devuelve cómo terminó cada una. */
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
  const otra = segunda().then(
    () => undefined,
    (e: unknown) => e,
  );
  try {
    await esperando(1);
  } finally {
    soltar();
  }
  await una;
  return (await otra) as { codigo?: string; estado?: number } | undefined;
}

describe("liberarNombreDeEstacion", () => {
  it("REQ-RED-012: sin liberarlo, el nombre sigue ocupado: ni la carga ni la base lo repiten", async () => {
    const id = await cargar("Ocupada");
    expect(await errorDe(cargar("Ocupada", 9))).toMatchObject({ codigo: "conflicto", estado: 409 });
    const directo = base.poolApp.query("insert into red.estaciones (ramal, nombre) values ($1, 'Ocupada')", [RAMAL]);
    expect(await errorDe(directo)).toMatchObject({ code: "23505" });
    expect(await llamadas("Ocupada")).toEqual([{ id, nombre: "Ocupada", liberado: false, km: [1] }]);
  });

  it("REQ-RED-012: libera el nombre, la estación sigue guardada como se cargó y otra entra con el mismo nombre", async () => {
    const mala = await cargar("Federal", 10);
    const buena = await enTransaccion(app, async (trx) => {
      await expect(liberarEn(trx, mala, { motivo: ` ${MOTIVO} ` })).resolves.toEqual({
        ramal: RAMAL,
        nombre: "Federal",
      });
      return cargarEn(trx, "Federal", 12);
    });
    expect(buena).not.toBe(mala);
    expect(await llamadas("Federal")).toEqual([
      { id: mala, nombre: "Federal", liberado: true, km: [10] },
      { id: buena, nombre: "Federal", liberado: false, km: [12] },
    ]);
    expect(await auditados(mala)).toEqual([
      {
        actor: ACTOR,
        accion: "liberar-nombre",
        antes: { nombre: "Federal", nombreLiberado: false },
        despues: { nombre: "Federal", nombreLiberado: true, motivo: MOTIVO },
      },
    ]);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
    // La que vale ocupa el nombre: una tercera no entra hasta liberar también la segunda.
    expect(await errorDe(cargar("Federal", 13))).toMatchObject({ codigo: "conflicto", estado: 409 });
    await expect(reponer(buena, 13)).resolves.toMatch(/^\d+$/);
    expect((await llamadas("Federal")).map((e) => e.liberado)).toEqual([true, true, false]);
  });

  it("REQ-RED-012: las estaciones de un tramo traen solo la que vale, no las dos con el mismo nombre", async () => {
    const mala = await cargar("Tramo", 501);
    const buena = await reponer(mala, 502);
    const tramo = await tramoEntre(app, { ramal: RAMAL, kmDesde: 500, kmHasta: 503, fecha: "2026-01-01" });
    expect(tramo.estaciones).toEqual([{ id: buena, nombre: "Tramo", km: 502 }]);
  });

  it("REQ-RED-012: la que tiene el nombre liberado ya no se corrige, ni cambia de km, ni se da de baja", async () => {
    const mala = await cargar("Quieta", 20);
    await liberar(mala);
    const cambios: ((trx: Trx) => Promise<unknown>)[] = [
      (trx) =>
        corregirNombre(
          trx,
          { de: "estacion", id: mala, nombre: "Otra", motivo: MOTIVO, actor: ACTOR },
          auditar<EsquemaDePrueba>,
        ),
      (trx) => cambiarKmDeEstacion(trx, { estacion: mala, km: 21, vigenteDesde: "2024-01-01" }),
      (trx) => darDeBajaEstacion(trx, { estacion: mala, desde: "2024-01-01" }),
    ];
    for (const cambio of cambios) {
      expect(await errorDe(enTransaccion(app, cambio))).toMatchObject({ codigo: "no-encontrado", estado: 404 });
    }
    expect(await llamadas("Quieta")).toEqual([{ id: mala, nombre: "Quieta", liberado: true, km: [20] }]);
  });

  it("REQ-RED-012: corregir el nombre de otra estación puede usar el liberado, y no el de una que vale", async () => {
    const mala = await cargar("Corregible", 30);
    const vecina = await cargar("Vecina", 31);
    const corregir = () =>
      enTransaccion(app, (trx) =>
        corregirNombre(
          trx,
          { de: "estacion", id: vecina, nombre: "Corregible", motivo: MOTIVO, actor: ACTOR },
          auditar<EsquemaDePrueba>,
        ),
      );
    expect(await errorDe(corregir())).toMatchObject({ codigo: "conflicto", estado: 409 });
    await liberar(mala);
    await expect(corregir()).resolves.toEqual({ anterior: "Vecina", nombre: "Corregible" });
    expect((await llamadas("Corregible")).map((e) => e.liberado)).toEqual([true, false]);
  });

  it("REQ-RED-012: rechaza sin motivo, una que no está, una ya liberada y una que existió y se cerró, sin dejar nada", async () => {
    const id = await cargar("Rechazos", 40);
    const liberada = await cargar("Ya liberada", 41);
    await liberar(`00${liberada}`);
    const cerrada = await cargar("Cerrada", 42);
    await enTransaccion(app, (trx) => darDeBajaEstacion(trx, { estacion: cerrada, desde: "2024-01-01" }));
    const foto = async () => [
      await filas("select * from red.estaciones order by id"),
      await filas("select secuencia from auditoria.registro order by secuencia"),
    ];
    const antes = await foto();
    const casos: [string, Partial<LiberacionDeNombre>, string, number][] = [
      [id, { motivo: " \t " }, "motivo-obligatorio", 422],
      [id, { motivo: undefined as unknown as string }, "motivo-obligatorio", 422],
      ["999999", {}, "no-encontrado", 404],
      ["no-es-un-id", {}, "no-encontrado", 404],
      [liberada, {}, "conflicto", 409],
      [cerrada, {}, "conflicto", 409],
    ];
    for (const [estacion, otros, codigo, estado] of casos) {
      expect(await errorDe(liberar(estacion, otros)), `${estacion} ${codigo}`).toMatchObject({ codigo, estado });
    }
    expect(await foto()).toEqual(antes);
    // «007» encuentra la estación 7 y se audita con el id guardado.
    expect(await auditados(liberada)).toHaveLength(1);
  });

  it("REQ-RED-012: si la auditoría o el caso de uso fallan, o no hay transacción o auditar, el nombre sigue ocupado", async () => {
    const id = await cargar("Revertida", 50);
    const datos: LiberacionDeNombre = { estacion: id, motivo: MOTIVO, actor: ACTOR };
    const sinAuditoria = enTransaccion(app, (trx) =>
      liberarNombreDeEstacion(trx, datos, async () => {
        throw new Error("falla al auditar");
      }),
    );
    await expect(sinAuditoria).rejects.toThrow("falla al auditar");
    const despues = enTransaccion(app, async (trx) => {
      await liberarEn(trx, id);
      await cargarEn(trx, "Revertida", 51);
      throw new Error("falla después");
    });
    await expect(despues).rejects.toThrow("falla después");
    await expect(liberarNombreDeEstacion(app, datos, auditar<EsquemaDePrueba>)).rejects.toThrow(/transacción del caso/);
    const sinAuditar = enTransaccion(app, (trx) =>
      liberarNombreDeEstacion(trx, datos, undefined as unknown as typeof auditar<EsquemaDePrueba>),
    );
    await expect(sinAuditar).rejects.toThrow(/auditar/);
    expect(await llamadas("Revertida")).toEqual([{ id, nombre: "Revertida", liberado: false, km: [50] }]);
    expect(await auditados(id)).toEqual([]);
  });
});

describe("la base cuida el nombre aunque no se use la función", () => {
  it("REQ-RED-012: como crm_app, no se devuelve un nombre liberado, no se cambia ni se carga una estación ya liberada", async () => {
    const id = await cargar("Directa", 60);
    const intento = (sentencia: string) => errorDe(base.poolApp.query(sentencia));
    // Liberar no sirve para cambiarle el nombre de paso.
    expect(
      await intento(`update red.estaciones set nombre = 'X', nombre_liberado = true where id = ${id}`),
    ).toMatchObject({ code: "23001" });
    await liberar(id);
    for (const cambio of ["nombre_liberado = false", "nombre = 'X'", "nombre = 'X', nombre_liberado = false"]) {
      expect(await intento(`update red.estaciones set ${cambio} where id = ${id}`), cambio).toMatchObject({
        code: "23001",
      });
    }
    expect(
      await intento(`insert into red.estaciones (ramal, nombre, nombre_liberado) values ('${RAMAL}', 'X', true)`),
    ).toMatchObject({ code: "23514" });
    expect(await llamadas("Directa")).toEqual([{ id, nombre: "Directa", liberado: true, km: [60] }]);
  });
});

describe("dos a la vez", () => {
  const conflicto = { codigo: "conflicto", estado: 409 };

  it("REQ-RED-012: dos reposiciones de la misma baja no se traban: entra la primera y la otra responde 409", async () => {
    const mala = await cargar("Carrera", 70);
    const segunda = await enCarrera(
      async (trx) => {
        await liberarEn(trx, mala);
        await cargarEn(trx, "Carrera", 71);
      },
      () => reponer(mala, 72),
    );
    expect(segunda).toMatchObject(conflicto);
    expect((await llamadas("Carrera")).map(({ liberado, km }) => ({ liberado, km }))).toEqual([
      { liberado: true, km: [70] },
      { liberado: false, km: [71] },
    ]);
    expect(await auditados(mala)).toHaveLength(1);
  });

  it("REQ-RED-012: si la primera reposición se revierte, entra la segunda", async () => {
    const mala = await cargar("Revierte", 73);
    let soltar = (_: Error) => {};
    const falla = new Promise<never>((_, rechazar) => {
      soltar = rechazar;
    });
    let escribio = () => {};
    const hecha = new Promise<void>((r) => {
      escribio = r;
    });
    const primera = errorDe(
      enTransaccion(app, async (trx) => {
        await liberarEn(trx, mala);
        await cargarEn(trx, "Revierte", 74);
        escribio();
        await falla;
      }),
    );
    await Promise.race([hecha, primera]);
    const segunda = reponer(mala, 75);
    try {
      await esperando(1);
    } finally {
      soltar(new Error("se revierte"));
    }
    expect(await primera).toMatchObject({ message: "se revierte" });
    const id = await segunda;
    expect((await llamadas("Revierte")).map((e) => e.id)).toEqual([mala, id]);
  });

  it("REQ-RED-012: una carga común a la vez que una reposición no deja dos que valen con el mismo nombre", async () => {
    const mala = await cargar("Mezcla", 80);
    await liberar(mala);
    const segunda = await enCarrera(
      (trx) => cargarEn(trx, "Mezcla", 81),
      () => cargar("Mezcla", 82),
    );
    expect(segunda).toMatchObject(conflicto);
    expect((await llamadas("Mezcla")).filter((e) => !e.liberado)).toHaveLength(1);
  });

  it("REQ-RED-012: una corrección del nombre que espera a la liberación no lo cambia: 404", async () => {
    const mala = await cargar("Espera", 90);
    const segunda = await enCarrera(
      (trx) => liberarEn(trx, mala),
      () =>
        enTransaccion(app, (trx) =>
          corregirNombre(
            trx,
            { de: "estacion", id: mala, nombre: "Cambiada", motivo: MOTIVO, actor: ACTOR },
            auditar<EsquemaDePrueba>,
          ),
        ),
    );
    expect(segunda).toMatchObject({ codigo: "no-encontrado", estado: 404 });
    expect(await llamadas("Espera")).toHaveLength(1);
  });

  it("REQ-RED-012: una liberación que espera a una corrección libera y devuelve el nombre corregido", async () => {
    const mala = await cargar("Mal escrita", 91);
    let liberado: unknown;
    const segunda = await enCarrera(
      (trx) =>
        corregirNombre(
          trx,
          { de: "estacion", id: mala, nombre: "Bien escrita", motivo: MOTIVO, actor: ACTOR },
          auditar<EsquemaDePrueba>,
        ),
      async () => {
        liberado = await liberar(mala);
      },
    );
    expect(segunda).toBeUndefined();
    expect(liberado).toEqual({ ramal: RAMAL, nombre: "Bien escrita" });
  });
});

it("REQ-RED-012: el nombre se repite entre ramales como siempre", async () => {
  await cargar("En los dos", 95);
  await expect(enTransaccion(app, (trx) => cargarEn(trx, "En los dos", 1, "lib-dos"))).resolves.toMatch(/^\d+$/);
  const { rows } = await sql`select 1 from red.estaciones where nombre = 'En los dos'`.execute(app);
  expect(rows).toHaveLength(2);
});
