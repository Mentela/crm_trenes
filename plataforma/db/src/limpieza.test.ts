import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { ANTIGUEDAD_PARA_LIMPIAR, limpiarBasesHuerfanas, nombreDePrueba } from "./limpieza.ts";
import { PLANTILLA_DE_PRUEBAS, prepararPlantilla } from "./plantilla.ts";
import { crearBaseDePrueba, limpiarUnaVezPorProceso } from "./pruebas.ts";

// Estos tests corren en el PostgreSQL compartido, a la vez que otros procesos que también limpian al arrancar. Por
// eso solo se crean bases que la regla deja quietas para los demás (recientes, sin hora, con una conexión o con otro
// prefijo), o viejas que cualquiera puede borrar: lo que se comprueba es el estado final, no quién la borró.
const urlBase = process.env.DATABASE_URL as string;
const HACE_TRES_HORAS = Date.now() - 3 * 60 * 60 * 1000;

async function consultar<Fila extends pg.QueryResultRow>(sentencia: string, valores: unknown[] = []) {
  const cliente = new pg.Client({ connectionString: urlBase });
  await cliente.connect();
  try {
    return (await cliente.query<Fila>(sentencia, valores)).rows;
  } finally {
    await cliente.end();
  }
}

function urlDe(nombre: string) {
  const url = new URL(urlBase);
  url.pathname = `/${nombre}`;
  return url.toString();
}

async function existe(nombre: string) {
  return (await consultar("select 1 from pg_database where datname = $1", [nombre])).length === 1;
}

const creadas: string[] = [];
async function crear(nombre: string, { plantilla = false } = {}) {
  creadas.push(nombre);
  await consultar(`create database "${nombre}"`);
  if (plantilla) await consultar(`alter database "${nombre}" is_template true`);
  return nombre;
}

afterAll(async () => {
  for (const nombre of creadas) {
    if (!(await existe(nombre))) continue;
    await consultar(`alter database "${nombre}" is_template false`).catch(() => {});
    await consultar(`drop database if exists "${nombre}"`);
  }
});

describe("limpieza de las bases de prueba que dejó una corrida cortada", () => {
  it("REQ-PLA-002: el nombre lleva la hora de creación (segundos unix) después del prefijo", () => {
    const ahora = Date.UTC(2026, 11, 17, 12, 0, 0);
    expect(nombreDePrueba("crm_prueba_", 8, ahora)).toMatch(/^crm_prueba_1797508800_[0-9a-f]{16}$/);
    expect(nombreDePrueba("crm_plantilla_test_", 6)).toMatch(/^crm_plantilla_test_\d{10}_[0-9a-f]{12}$/);
    expect(ANTIGUEDAD_PARA_LIMPIAR).toBe(2 * 60 * 60 * 1000);
  });

  it("REQ-PLA-002: una base de prueba con hora de hace más de 2 h y sin conexiones se borra", async () => {
    const vieja = await crear(nombreDePrueba("crm_prueba_", 8, HACE_TRES_HORAS));

    await limpiarBasesHuerfanas(urlBase);

    expect(await existe(vieja)).toBe(false);
  });

  it("REQ-PLA-002: una reciente, o una vieja con una conexión abierta, no se borra", async () => {
    const reciente = await crear(nombreDePrueba("crm_prueba_", 8));
    const ocupada = await crear(nombreDePrueba("crm_prueba_", 8, HACE_TRES_HORAS));
    const conexion = new pg.Client({ connectionString: urlDe(ocupada) });
    await conexion.connect();
    try {
      const borradas = await limpiarBasesHuerfanas(urlBase);

      expect(borradas).not.toContain(reciente);
      expect(borradas).not.toContain(ocupada);
      expect(await existe(reciente)).toBe(true);
      expect(await existe(ocupada)).toBe(true);
    } finally {
      await conexion.end();
    }
  });

  it("REQ-PLA-002: una base sin hora en el nombre y sin conexiones no se borra (puede ser de una rama de antes corriendo)", async () => {
    const sinHora = await crear(`crm_prueba_${randomBytes(8).toString("hex")}`);
    const plantillaSinHora = await crear(`crm_plantilla_test_${randomBytes(6).toString("hex")}`, { plantilla: true });

    const borradas = await limpiarBasesHuerfanas(urlBase);

    expect(borradas).not.toContain(sinHora);
    expect(await existe(sinHora)).toBe(true);
    expect(await existe(plantillaSinHora)).toBe(true);
  });

  it("REQ-PLA-002: nunca toca crm_plantilla_pruebas ni una base vieja con otro prefijo", async () => {
    await prepararPlantilla(urlBase, PLANTILLA_DE_PRUEBAS);
    const otroPrefijo = await crear(nombreDePrueba("crm_otra_", 8, HACE_TRES_HORAS));
    const sinGuionBajo = await crear(nombreDePrueba("crm_pruebas", 8, HACE_TRES_HORAS));

    const borradas = await limpiarBasesHuerfanas(urlBase);

    expect(borradas).not.toContain(PLANTILLA_DE_PRUEBAS);
    expect(await existe(PLANTILLA_DE_PRUEBAS)).toBe(true);
    expect(await existe(otroPrefijo)).toBe(true);
    expect(await existe(sinGuionBajo)).toBe(true);
  });

  it("REQ-PLA-002: una plantilla propia vieja (y su provisoria) se desmarca y se borra", async () => {
    const plantilla = await crear(nombreDePrueba("crm_plantilla_test_", 6, HACE_TRES_HORAS), { plantilla: true });
    const provisoria = await crear(`${plantilla}_${randomBytes(4).toString("hex")}`);

    await limpiarBasesHuerfanas(urlBase);

    expect(await existe(plantilla)).toBe(false);
    expect(await existe(provisoria)).toBe(false);
  });

  it("REQ-PLA-002: un error al borrar una base se avisa y no corta la limpieza ni la corrida", async () => {
    // crm_migrador no es dueño de las bases de prueba: cada borrado falla con 42501. Con `ahora` adelantado, la
    // reciente cuenta como vieja solo para esta llamada, que no puede borrar nada de nadie.
    const reciente = await crear(nombreDePrueba("crm_prueba_", 8));
    const base = await crearBaseDePrueba();
    const avisos: string[] = [];
    try {
      const borradas = await limpiarBasesHuerfanas(base.urlMigrador, {
        ahora: Date.now() + ANTIGUEDAD_PARA_LIMPIAR + 60_000,
        avisar: (mensaje) => avisos.push(mensaje),
      });

      expect(borradas).toEqual([]);
      expect(avisos.some((aviso) => aviso.includes(reciente))).toBe(true);
      expect(await existe(reciente)).toBe(true);
    } finally {
      await base.cerrar();
    }
  });

  it("REQ-PLA-002: la limpieza corre una sola vez por proceso, y crearBaseDePrueba ya la corrió", async () => {
    let veces = 0;
    const contar = async () => {
      veces++;
      return [];
    };
    // Otra URL del mismo servidor: una clave propia de este test.
    const otraUrl = `${urlBase}${urlBase.includes("?") ? "&" : "?"}application_name=limpieza_una_vez`;

    await Promise.all([limpiarUnaVezPorProceso(otraUrl, contar), limpiarUnaVezPorProceso(otraUrl, contar)]);
    await limpiarUnaVezPorProceso(otraUrl, contar);
    expect(veces).toBe(1);

    const base = await crearBaseDePrueba();
    await base.cerrar();
    await limpiarUnaVezPorProceso(urlBase, contar);
    expect(veces).toBe(1);
  });

  it("REQ-PLA-002: si la limpieza falla entera, se avisa y no corta la corrida", async () => {
    const otraUrl = `${urlBase}${urlBase.includes("?") ? "&" : "?"}application_name=limpieza_que_falla`;
    const avisos: unknown[] = [];

    await limpiarUnaVezPorProceso(
      otraUrl,
      async () => {
        throw new Error("sin conexión");
      },
      (mensaje) => avisos.push(mensaje),
    );

    expect(avisos).toEqual([expect.stringContaining("sin conexión")]);
  });
});
