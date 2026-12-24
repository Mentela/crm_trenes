// Corrección del nombre de una línea, un ramal o una estación (T1-401), con la credencial con que
// atiende la aplicación (`base.dbApp`, crm_app) y el `auditar` real de @crm/auditoria: el nombre y su registro
// confirman juntos o no queda nada.
import path from "node:path";
import { auditar, verificarCadena } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CorreccionDeNombre,
  corregirNombre,
  darDeAltaLinea,
  darDeAltaRamal,
  registrarEstacion,
} from "./escritura.ts";
import { fuenteDeMigracionesRed } from "./migraciones.ts";
import type { EsquemaDePrueba } from "./pruebas.test-utils.ts";

const ACTOR = "usuario:ana";
const MOTIVO = "Error de tipeo en la carga inicial";

let base: BaseDePrueba<EsquemaDePrueba>;
let app: Kysely<EsquemaDePrueba>;
let duena: Kysely<EsquemaDePrueba>;
/** Ids de las estaciones sembradas en `corr-uno`: «Estacion mal» y «Vecina». */
let estacion: string;
let vecina: string;

beforeAll(async () => {
  base = await crearBaseDePrueba<EsquemaDePrueba>();
  await base.migrar([
    fuenteDeMigracionesRed,
    { esquema: "auditoria", carpeta: path.resolve(import.meta.dirname, "../../auditoria/db/migraciones") },
  ]);
  app = base.dbApp;
  duena = base.db;
  await enTransaccion(duena, async (trx) => {
    await darDeAltaLinea(trx, { codigo: "corr", nombre: "Linea mal" });
    await darDeAltaLinea(trx, { codigo: "corr-otra", nombre: "Otra línea" });
    await darDeAltaRamal(trx, { id: "corr-uno", linea: "corr", nombre: "Ramal mal" });
    await darDeAltaRamal(trx, { id: "corr-dos", linea: "corr", nombre: "Ramal dos" });
    await darDeAltaRamal(trx, { id: "corr-ajeno", linea: "corr-otra", nombre: "Homónimo" });
    const datos = { ramal: "corr-uno", km: 1, vigenteDesde: "2020-01-01" };
    estacion = (await registrarEstacion(trx, { ...datos, nombre: "Estacion mal" })).id;
    vecina = (await registrarEstacion(trx, { ...datos, nombre: "Vecina", km: 2 })).id;
    await registrarEstacion(trx, { ...datos, ramal: "corr-dos", nombre: "Homónima" });
  });
});

afterAll(async () => {
  await base?.cerrar();
});

/** Corrige en una transacción propia de crm_app, con el auditar real. */
const corregir = (datos: Partial<CorreccionDeNombre>) =>
  enTransaccion(app, (trx) =>
    corregirNombre(trx, { actor: ACTOR, motivo: MOTIVO, ...datos } as CorreccionDeNombre, auditar<EsquemaDePrueba>),
  );

/** Todo lo que hay en las tres tablas y lo auditado, leído con la dueña. */
async function foto() {
  const filas = async (consulta: string) => (await base.pool.query(consulta)).rows;
  return {
    lineas: await filas("select * from red.lineas order by codigo"),
    ramales: await filas("select * from red.ramales order by id"),
    estaciones: await filas("select * from red.estaciones order by id"),
    auditoria: await filas("select secuencia, recurso from auditoria.registro order by secuencia"),
  };
}

async function auditados(recurso: string) {
  const { rows } = await sql`
    select actor, accion, recurso, antes, despues from auditoria.registro
     where recurso = ${recurso} order by secuencia`.execute(duena);
  return rows;
}

async function errorDe(promesa: Promise<unknown>) {
  return promesa.then(
    () => undefined,
    (e: unknown) => e as { codigo?: string; estado?: number; errores?: { campo: string }[] },
  );
}

describe("corregirNombre", () => {
  it.each([
    ["linea", (): string => "corr", "lineas", "codigo", "Linea mal", "Línea bien"],
    ["ramal", (): string => "corr-uno", "ramales", "id", "Ramal mal", "Ramal bien"],
    ["estacion", (): string => estacion, "estaciones", "id", "Estacion mal", "Estación bien"],
  ] as const)(
    "REQ-RED-001: como crm_app, corrige el nombre de una %s, no cambia nada más y audita el anterior, el nuevo y el motivo",
    async (de, id, tabla, clave, anterior, nombre) => {
      const antes = await foto();
      await expect(corregir({ de, id: id(), nombre })).resolves.toEqual({ anterior, nombre });

      const despues = await foto();
      const esperadas = (antes[tabla] as Record<string, unknown>[]).map((f) =>
        String(f[clave]) === id() ? { ...f, nombre } : f,
      );
      expect(despues).toEqual({ ...antes, [tabla]: esperadas, auditoria: expect.any(Array) });
      expect(despues.auditoria).toHaveLength(antes.auditoria.length + 1);
      expect(await auditados(`red.${de}/${id()}`)).toEqual([
        {
          actor: ACTOR,
          accion: "corregir-nombre",
          recurso: `red.${de}/${id()}`,
          antes: { nombre: anterior },
          despues: { nombre, motivo: MOTIVO },
        },
      ]);
      expect(await verificarCadena(duena)).toMatchObject({ integra: true });
    },
  );

  it("REQ-RED-001: guarda el nombre y el motivo sin espacios al principio ni al final", async () => {
    await expect(
      corregir({ de: "ramal", id: "corr-dos", nombre: "  Ramal dos bis ", motivo: " Figura así en el anexo 1 " }),
    ).resolves.toEqual({ anterior: "Ramal dos", nombre: "Ramal dos bis" });
    expect(await auditados("red.ramal/corr-dos")).toMatchObject([
      { despues: { nombre: "Ramal dos bis", motivo: "Figura así en el anexo 1" } },
    ]);
  });

  it.each([undefined, null, "", "  \n ", 7])(
    "REQ-RED-001: sin motivo (%j) se rechaza con 422 y no cambia ni audita nada",
    async (motivo) => {
      const antes = await foto();
      const error = await errorDe(corregir({ de: "linea", id: "corr", nombre: "Otra cosa", motivo: motivo as string }));
      expect(error).toMatchObject({ codigo: "motivo-obligatorio", estado: 422, errores: [{ campo: "motivo" }] });
      expect(await foto()).toEqual(antes);
    },
  );

  it("REQ-RED-001: rechaza un nombre vacío, lo que no existe, el mismo nombre y uno ya usado, sin dejar nada", async () => {
    const antes = await foto();
    const casos: [Partial<CorreccionDeNombre>, string, number][] = [
      [{ de: "linea", id: "corr", nombre: " " }, "ubicacion-invalida", 400],
      [{ de: "tramo" as "ramal", id: "corr-uno", nombre: "X" }, "ubicacion-invalida", 400],
      [{ de: "toString" as "ramal", id: "corr-uno", nombre: "X" }, "ubicacion-invalida", 400],
      [{ de: "linea", id: "no-existe", nombre: "X" }, "no-encontrado", 404],
      [{ de: "ramal", id: "no-existe", nombre: "X" }, "no-encontrado", 404],
      [{ de: "estacion", id: "999999", nombre: "X" }, "no-encontrado", 404],
      [{ de: "estacion", id: "no-es-un-id", nombre: "X" }, "no-encontrado", 404],
      // Repetir la corrección no agrega otro registro de auditoría.
      [{ de: "estacion", id: vecina, nombre: "Vecina" }, "conflicto", 409],
      // El nombre es único: el de la línea, en la red; el del ramal, en su línea; el de la estación, en su ramal.
      [{ de: "linea", id: "corr", nombre: "Otra línea" }, "conflicto", 409],
      [{ de: "ramal", id: "corr-uno", nombre: "Ramal dos bis" }, "conflicto", 409],
      [{ de: "estacion", id: estacion, nombre: "Vecina" }, "conflicto", 409],
    ];
    for (const [datos, codigo, estado] of casos) {
      expect(await errorDe(corregir(datos)), JSON.stringify(datos)).toMatchObject({ codigo, estado });
    }
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-001: la auditoría nombra a la estación por su id guardado, aunque llegue con ceros adelante", async () => {
    const previos = (await auditados(`red.estacion/${estacion}`)).length;
    await corregir({ de: "estacion", id: `00${estacion}`, nombre: "Con ceros" });
    expect(await auditados(`red.estacion/${estacion}`)).toHaveLength(previos + 1);
    expect(await auditados(`red.estacion/00${estacion}`)).toEqual([]);
  });

  it("REQ-RED-001: un nombre usado en otra línea o en otro ramal no es un conflicto", async () => {
    await expect(corregir({ de: "ramal", id: "corr-uno", nombre: "Homónimo" })).resolves.toMatchObject({
      nombre: "Homónimo",
    });
    await expect(corregir({ de: "estacion", id: estacion, nombre: "Homónima" })).resolves.toMatchObject({
      nombre: "Homónima",
    });
  });

  it("REQ-RED-001: si la auditoría falla, o el caso de uso falla después, el nombre no cambia", async () => {
    const antes = await foto();
    const datos: CorreccionDeNombre = { de: "linea", id: "corr", nombre: "No queda", motivo: MOTIVO, actor: ACTOR };
    const sinAuditoria = enTransaccion(app, (trx) =>
      corregirNombre(trx, datos, async () => {
        throw new Error("falla al auditar");
      }),
    );
    await expect(sinAuditoria).rejects.toThrow("falla al auditar");
    const revertida = enTransaccion(app, async (trx) => {
      await corregirNombre(trx, datos, auditar<EsquemaDePrueba>);
      throw new Error("falla después");
    });
    await expect(revertida).rejects.toThrow("falla después");
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-001: rechaza una conexión que no es una transacción y una llamada sin auditar, sin cambiar nada", async () => {
    const antes = await foto();
    const datos: CorreccionDeNombre = { de: "linea", id: "corr", nombre: "No queda", motivo: MOTIVO, actor: ACTOR };
    await expect(corregirNombre(app, datos, auditar<EsquemaDePrueba>)).rejects.toThrow(/transacción del caso de uso/);
    const sinAuditar = enTransaccion(app, (trx) =>
      corregirNombre(trx, datos, undefined as unknown as typeof auditar<EsquemaDePrueba>),
    );
    await expect(sinAuditar).rejects.toThrow(/auditar/);
    expect(await foto()).toEqual(antes);
  });

  it("REQ-RED-001: dos correcciones a la vez se ordenan: la segunda audita como anterior el nombre que dejó la primera", async () => {
    const { anterior: inicial } = await corregir({ de: "estacion", id: vecina, nombre: "Vecina cero" });
    expect(inicial).toBe("Vecina");
    let soltar = () => {};
    const espera = new Promise<void>((r) => {
      soltar = r;
    });
    let bloqueada = () => {};
    const conBloqueo = new Promise<void>((r) => {
      bloqueada = r;
    });
    const primera = enTransaccion(app, async (trx) => {
      const datos = { de: "estacion", id: vecina, nombre: "Vecina uno", motivo: MOTIVO, actor: ACTOR } as const;
      const hecho = await corregirNombre(trx, datos, auditar<EsquemaDePrueba>);
      bloqueada();
      await espera;
      return hecho;
    });
    await conBloqueo;
    const segunda = corregir({ de: "estacion", id: vecina, nombre: "Vecina dos" });
    // Suelta la primera cuando la segunda ya espera su bloqueo; también si no llega a esperar, para no colgar el cierre.
    try {
      await expect
        .poll(
          async () =>
            (
              await base.pool.query(
                `select count(*)::int as n from pg_stat_activity
                  where datname = current_database() and wait_event_type = 'Lock' and query like '%for update%'`,
              )
            ).rows[0].n,
          { timeout: 10_000 },
        )
        .toBe(1);
    } finally {
      soltar();
    }
    expect(await primera).toEqual({ anterior: "Vecina cero", nombre: "Vecina uno" });
    expect(await segunda).toEqual({ anterior: "Vecina uno", nombre: "Vecina dos" });
  });
});
