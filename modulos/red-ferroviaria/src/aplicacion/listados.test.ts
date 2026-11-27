// Importación de los listados de ramales del anexo I contra una base efímera real (ADR 0006), migrada con todo el
// monorepo: cada fila queda como un tramo con su origen, lo impreso y lo calculado; lo que no cierra queda en el informe
// con archivo, página, fila, motivo y texto; importar dos veces da el mismo informe y no duplica (REQ-RED-002 y
// REQ-RED-004). Los fixtures son extractos de los listados del pliego (fixtures/listados/).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarLimite } from "./limites.ts";
import { importarListadoDeRamales } from "./listados.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { situacionesALaFecha } from "./situacion.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const FIXTURES = path.resolve(import.meta.dirname, "../../fixtures/listados");
const ACTOR = { actor: "usuario:carga-1" };
const VIGENCIA = "2026-07-01";

let base: BaseDePrueba;

const fixture = (nombre: string) => readFile(path.join(FIXTURES, nombre), "utf8");

const ENCABEZADO = "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion";

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const contar = async (consulta: ReturnType<typeof sql<{ cantidad: number }>>) =>
  (await consulta.execute(base.db)).rows[0]?.cantidad;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaRamal(trx, { id: "uc", linea: "urquiza", nombre: "Troncal UC" });
  });
  // PBCP Urquiza anexo 1, p. 22: la troncal UC termina en Garupá, km 582,400 (REQ-RED-007, T1-04).
  await registrarLimite(
    base.db,
    {
      ramal: "uc",
      km: "582,400",
      tipo: "fin-de-concesion",
      fuente: "PBCP Urquiza anexo 1, p. 22",
      descripcion: "Garupá",
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
});

afterAll(() => base?.cerrar());

describe("importarListadoDeRamales", () => {
  it("REQ-RED-002: cada fila queda como un tramo con todos sus campos y su origen, y el concesionado como tramo de la red", async () => {
    const archivo = "PBCP Urquiza anexo 1, p. 21–22";
    const resultado = await importarListadoDeRamales(
      base.db,
      { linea: "urquiza", archivo, contenido: await fixture("urquiza-anexo1-p21-22.csv"), vigenteDesde: VIGENCIA },
      ACTOR,
    );
    expect(resultado.tramosNuevos).toBe(7);
    expect(resultado.informe.filas).toEqual({ leidas: 16, cargadas: 7, observadas: 2, rechazadas: 6, totales: 3 });

    const { rows } = await sql<Record<string, unknown>>`
      select ramal, codigo_de_ramal, entre, km_desde::text, km_hasta::text, longitud::text, longitud_impresa::text,
             vias, km_via_impreso::text, situacion, alcance, tramo_id is not null as con_tramo, archivo, pagina, fila,
             texto, observaciones
        from red_ferroviaria.tramos_del_listado
       where linea = 'urquiza' and pagina = 22 and fila = 2`.execute(base.db);
    expect(rows).toEqual([
      {
        ramal: "u17",
        codigo_de_ramal: "U17",
        entre: "Paso de los Libres – Puente Internacional",
        km_desde: "251.113",
        km_hasta: "255.043",
        longitud: "3.930",
        longitud_impresa: "3.994",
        vias: null,
        km_via_impreso: null,
        situacion: "en-operacion",
        alcance: "concesion",
        con_tramo: true,
        archivo,
        pagina: 22,
        fila: 2,
        texto: "22;2;U17;Paso de los Libres – Puente Internacional;251,113;255,043;3,994;;;en operación",
        observaciones: ["longitud-distinta"],
      },
    ]);

    // El ramal que no estaba en la red se da de alta en la línea del listado.
    const ramales = await sql<{ id: string; linea: string }>`
      select id, linea from red.ramales where id in ('u2', 'u17', 'u34') order by id`.execute(base.db);
    expect(ramales.rows).toEqual([
      { id: "u17", linea: "urquiza" },
      { id: "u2", linea: "urquiza" },
      { id: "u34", linea: "urquiza" },
    ]);

    // Los tramos concesionados son tramos de la red con origen en la fila del anexo I.
    const red = await tramosALaFecha(base.db, { fecha: VIGENCIA });
    expect(red.map((t) => [t.ramal, t.kmDesde, t.kmHasta, t.origen])).toEqual(
      expect.arrayContaining([
        ["u17", 251.113, 255.043, { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 2 }],
        ["uc", 350, 582.4, { tipo: "anexo-i", linea: "urquiza", pagina: 21, fila: 2 }],
      ]),
    );
    expect(red).toHaveLength(6);
    expect(
      await contar(sql`select count(*)::int as cantidad from eventos.outbox
                        where tipo = 'red-ferroviaria.tramo-registrado'`),
    ).toBe(6);
    expect(
      await contar(sql`select count(*)::int as cantidad from eventos.outbox
                        where tipo = 'red-ferroviaria.listado-importado'
                          and datos->>'importacionId' = ${resultado.importacionId}`),
    ).toBe(1);
    expect(
      await contar(sql`select count(*)::int as cantidad from auditoria.registro
                        where recurso = ${`red-ferroviaria.importacion/${resultado.importacionId}`}`),
    ).toBe(1);
  });

  it("REQ-RED-005: cada tramo concesionado del listado nace con la situación que imprime, con la fila como fundamento", async () => {
    const { rows } = await sql<{ tramo_id: string; situacion: string; pagina: number; fila: number }>`
      select tramo_id::text as tramo_id, situacion, pagina, fila
        from red_ferroviaria.tramos_del_listado
       where linea = 'urquiza' and tramo_id is not null
       order by pagina, fila`.execute(base.db);
    expect(rows.length).toBeGreaterThan(0);
    const situaciones = await situacionesALaFecha(base.db, { fecha: VIGENCIA, tramoIds: rows.map((r) => r.tramo_id) });
    expect(situaciones.map((s) => [s.tramoId, s.situacion]).sort()).toEqual(
      rows.map((r) => [r.tramo_id, r.situacion]).sort(),
    );
    const [primera] = rows;
    expect(situaciones.find((s) => s.tramoId === primera?.tramo_id)).toMatchObject({
      causa: "Listado de ramales del anexo I",
      vigenteDesde: VIGENCIA,
      vigenteHasta: null,
      cambio: {
        acto: null,
        fundamento: `Listado de ramales, PBCP urquiza anexo 1, p. ${primera?.pagina}, fila ${primera?.fila} (PBCP Urquiza anexo 1, p. 21–22)`,
        autor: ACTOR.actor,
      },
    });
    const eventos = await contar(sql<{ cantidad: number }>`
      select count(*)::int as cantidad from eventos.outbox
       where tipo = 'red-ferroviaria.situacion-cambiada' and datos->>'linea' = 'urquiza'`);
    expect(eventos).toBe(rows.length);
  });

  it("REQ-RED-002: el tramo más allá de un límite se carga marcado «fuera de la concesión», sin tramo de la red", async () => {
    const { rows } = await sql<{ alcance: string; tramo_id: string | null; observaciones: string[] }>`
      select alcance, tramo_id, observaciones from red_ferroviaria.tramos_del_listado
       where linea = 'urquiza' and pagina = 21 and fila = 3`.execute(base.db);
    expect(rows).toEqual([
      { alcance: "fuera-de-la-concesion", tramo_id: null, observaciones: ["fuera-de-la-concesion"] },
    ]);
    const red = await tramosALaFecha(base.db, { fecha: VIGENCIA, ramal: "uc" });
    expect(red.map((t) => [t.kmDesde, t.kmHasta])).toEqual([
      [231, 350],
      [350, 582.4],
    ]);
  });

  it("REQ-RED-004: cada fila rechazada u observada queda en el informe con archivo, página, fila, motivo y texto original", async () => {
    const contenido = await fixture("urquiza-anexo1-p21-22.csv");
    const { informe } = await importarListadoDeRamales(
      base.db,
      { linea: "urquiza", archivo: "PBCP Urquiza anexo 1, p. 21–22", contenido, vigenteDesde: VIGENCIA },
      ACTOR,
    );
    const lineas = contenido.split("\n");
    expect(informe.entradas.map((e) => [e.pagina, e.fila, e.estado, e.motivo])).toEqual([
      [21, 3, "observada", "fuera-de-la-concesion"],
      [22, 2, "observada", "longitud-distinta"],
      [22, 3, "rechazada", "sin-ramal"],
      [22, 4, "rechazada", "longitud-cero"],
      [22, 5, "rechazada", "fila-desalineada"],
      [22, 6, "rechazada", "duplicado"],
      [22, 7, "rechazada", "progresiva-invalida"],
      [22, 8, "rechazada", "celda-vacia"],
    ]);
    for (const entrada of informe.entradas) {
      expect(entrada.archivo).toBe("PBCP Urquiza anexo 1, p. 21–22");
      expect(entrada.texto).toBe(lineas[entrada.lineaDelArchivo - 1]);
      expect(entrada.detalle).not.toBe("");
    }
    expect(informe.entradas[1]?.detalle).toBe(
      "El listado imprime 3,994 km y la diferencia de progresivas da 3,930 km (64 m de diferencia)",
    );
    // Los huecos entre tramos de un mismo ramal se listan con sus km (REQ-RED-002).
    expect(informe.huecos).toEqual([{ ramal: "u34", kmDesde: 45.2, kmHasta: 70, longitud: 24.8 }]);
  });

  it("REQ-RED-004: importar dos veces el mismo archivo da el mismo informe y no duplica tramos", async () => {
    const entrada = {
      linea: "urquiza",
      archivo: "PBCP Urquiza anexo 1, p. 21–22",
      contenido: await fixture("urquiza-anexo1-p21-22.csv"),
      vigenteDesde: VIGENCIA,
    };
    const contarTramos = () =>
      contar(sql`select (select count(*) from red_ferroviaria.tramos)::int
                      + (select count(*) from red_ferroviaria.tramos_del_listado)::int as cantidad`);
    const antes = await contarTramos();
    const primera = await importarListadoDeRamales(base.db, entrada, ACTOR);
    const segunda = await importarListadoDeRamales(base.db, entrada, ACTOR);
    expect(segunda.informe).toEqual(primera.informe);
    expect(segunda.huella).toBe(primera.huella);
    expect([primera.tramosNuevos, segunda.tramosNuevos]).toEqual([0, 0]);
    expect(await contarTramos()).toBe(antes);
    // Cada importación queda registrada con su informe.
    const { rows } = await sql<{ informe: unknown }>`
      select informe from red_ferroviaria.importaciones where id = ${segunda.importacionId}`.execute(base.db);
    expect(rows[0]?.informe).toEqual(segunda.informe);
  });

  it("REQ-RED-004: rechaza, sin corregir, la fila de un ramal de otra línea, la que pisa un tramo ya cargado y la ya cargada con otros datos", async () => {
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaRamal(trx, { id: "c99", linea: "belgrano", nombre: "Ramal C99" });
    });
    await registrarTramo(
      base.db,
      {
        ramal: "u34",
        kmDesde: 200,
        kmHasta: 250,
        origen: { tipo: "acto-de-afectacion", acto: "Resolución 1/2026", fecha: "2026-06-01" },
        vigenteDesde: "2026-06-01",
      },
      ACTOR,
    );
    const contenido = [
      ENCABEZADO,
      "22;20;C99;Otra línea;0,000;10,000;10,000;;;en operación",
      "22;21;U34;Pisa el acto;240,000;260,000;20,000;;;sin operación",
      // La fila 22/9 ya está cargada con km 0,000 a 45,200.
      "22;9;U34;Concordia – Chajarí;0,000;45,000;45,000;;;sin operación",
      "22;22;U34;Nueva;300,000;310,000;10,000;;;sin operación",
    ].join("\n");
    const { informe, tramosNuevos } = await importarListadoDeRamales(
      base.db,
      { linea: "urquiza", archivo: "agregado", contenido, vigenteDesde: VIGENCIA },
      ACTOR,
    );
    expect(tramosNuevos).toBe(1);
    expect(informe.entradas.map((e) => [e.fila, e.motivo, e.detalle])).toEqual([
      [20, "ramal-de-otra-linea", "El ramal c99 es de la línea belgrano, no de urquiza"],
      [21, "superposicion", expect.stringContaining("Se superpone con el tramo")],
      [9, "fila-ya-cargada-con-otros-datos", expect.stringContaining("La fila 9 de la página 22 ya está cargada")],
    ]);
    expect(informe.filas).toMatchObject({ cargadas: 1, rechazadas: 3 });
  });
});

describe("totales por línea", () => {
  it("REQ-RED-002: devuelve los totales calculados (en operación, sin operación y km de ramal) junto a los impresos", async () => {
    const { informe } = await importarListadoDeRamales(
      base.db,
      {
        linea: "belgrano",
        archivo: "PBCP Belgrano anexo 1, p. 22",
        contenido: await fixture("belgrano-anexo1-p22.csv"),
        vigenteDesde: VIGENCIA,
      },
      ACTOR,
    );
    expect(informe.totales).toMatchObject({
      enOperacion: { calculado: 158.913, impreso: 4166.919, diferencia: -4008.006 },
      sinOperacion: { calculado: 4.445, impreso: 2998.173, diferencia: -2993.728 },
      // Hallazgo 10: el listado imprime 7480,563 de total y sus subtotales suman 7.165,092.
      kmDeRamal: { calculado: 163.358, impreso: 7480.563, diferencia: -7317.205 },
      kmVia: { calculado: null, impreso: null, diferencia: null },
    });
  });

  it("REQ-RED-002: con el número de vías calcula el km-vía, total y por situación, junto al impreso", async () => {
    const { informe } = await importarListadoDeRamales(
      base.db,
      {
        linea: "san-martin",
        archivo: "PBCP San Martín anexo 1, p. 24",
        contenido: await fixture("san-martin-anexo1-p24.csv"),
        vigenteDesde: VIGENCIA,
      },
      ACTOR,
    );
    expect(informe.totales).toMatchObject({
      kmDeRamal: { calculado: 119.5, impreso: 5356.239 },
      kmVia: { calculado: 156, impreso: 5551.277 },
      kmViaEnOperacion: { calculado: 73, impreso: 2381.675 },
      kmViaSinOperacion: { calculado: 83, impreso: 3169.602 },
    });
  });
});

describe("entrada", () => {
  it("rechaza una importación sin archivo o sin fecha, y una línea que no existe", async () => {
    const entrada = { linea: "urquiza", archivo: "x", contenido: `${ENCABEZADO}\n`, vigenteDesde: VIGENCIA };
    expect(await errorDe(importarListadoDeRamales(base.db, { ...entrada, archivo: " " }, ACTOR))).toMatchObject({
      codigo: "importacion-invalida",
      estado: 422,
    });
    expect(
      await errorDe(importarListadoDeRamales(base.db, { ...entrada, vigenteDesde: "1/7/2026" }, ACTOR)),
    ).toMatchObject({ codigo: "importacion-invalida" });
    expect(await errorDe(importarListadoDeRamales(base.db, { ...entrada, linea: "mitre" }, ACTOR))).toMatchObject({
      estado: 404,
    });
    expect(
      await errorDe(importarListadoDeRamales(base.db, { ...entrada, contenido: "ramal;km\n" }, ACTOR)),
    ).toMatchObject({ codigo: "planilla-invalida", estado: 422 });
  });
});
