// Red ferroviaria del worker con la toma de posesión (T1-106): composicion.ts arma `ConsultasDeRed` con la toma de
// posesión y la empresa de la configuración de la concesión, como la API desde T1-99. La base es efímera, migrada con
// todo el monorepo como en el arranque; nunca mocks.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { migrarMonorepo, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { componerModulos, fechaCivilDeLaTomaDePosesion } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import type { Puertos } from "./registro.ts";
import { RAIZ_DEL_MONOREPO } from "./worker.ts";

/**
 * Una concesión distinta de la de desarrollo: la toma de posesión es a las 22 h del 31 de diciembre en Argentina, que
 * en UTC ya es 1 de enero. Si el worker tomara la fecha UTC, la clase exigida regiría un día tarde (técnico 26.2.6).
 */
const ENTORNO = {
  CONCESION_EMPRESA: "trenes-del-litoral",
  CONCESION_TOMA_DE_POSESION: "2024-12-31T22:00:00-03:00",
};

let base: BaseDePrueba;
let puertos: Puertos | undefined;

/** Un tramo del anexo I y un segmento de clase de vía con exigida distinta de la recibida, cargados como los guarda el módulo. */
async function cargarRed() {
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
  });
  await sql`
    insert into red_ferroviaria.tramos
      (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina, origen_fila, vigente_desde)
    values ('urquiza', 'u-troncal', 200, 290, 'anexo-i', 'urquiza', 22, 1, '2024-01-01')`.execute(base.db);
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, autor, retroactivo)
    values ('segmento-de-capa/nuevo', 'alta', '2024-01-01', 'Técnico anexo III', '2024-01-01', 'usuario:prueba', false)
    returning id::text as id`.execute(base.db);
  await sql`
    insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, km_desde, km_hasta, valor, cambio_id, vigente_desde)
    values ('urquiza', 'u-troncal', 'clase', 200, 290, ${JSON.stringify({ recibida: "II", actual: "II", exigida: "III" })}::jsonb,
            ${rows[0]?.id}::bigint, '2024-01-01')`.execute(base.db);
}

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await migrarMonorepo(base.pool, RAIZ_DEL_MONOREPO);
  await cargarRed();
  // Los puertos tal como los recibe la fábrica de un módulo en el worker.
  componerModulos({
    configuracion: leerConfiguracionDeLosModulos(ENTORNO),
    modulos: [
      {
        nombre: "sucesos",
        tareas: (recibidos) => {
          puertos = recibidos;
          return [];
        },
      },
    ],
  });
}, 60_000);

afterAll(async () => {
  await base?.cerrar();
});

async function ficha(fecha: string) {
  const { ficha: deLaRed } = puertos?.consultasDeRed ?? {};
  if (!deLaRed) throw new Error("El puerto de red del worker no trae la ficha");
  return deLaRed(base.db, { ramal: "u-troncal", km: 250, fecha, distanciaKm: 1 });
}

/** La clase meta del primer segmento de la ficha (técnico 26.2.6). */
async function metaDe(fecha: string) {
  const { clase } = await ficha(fecha);
  if (!Array.isArray(clase)) throw new Error(`La ficha del ${fecha} no trae la clase del km`);
  return clase[0]?.meta;
}

describe("red ferroviaria en el worker con la toma de posesión (T1-106)", () => {
  it("la ficha de un km con clase exigida devuelve la meta: pasado el plazo desde la TdP, la exigida", async () => {
    // Técnico 26.2.6: dos años desde la TdP (31/12/2024 en Argentina) rige la recibida; después, la exigida.
    expect(await metaDe("2026-12-30")).toEqual({ meta: "II", criterio: "recibida-hasta-el-plazo", obra: null });
    expect(await metaDe("2026-12-31")).toEqual({ meta: "III", criterio: "exigida", obra: null });
  });

  it("el responsable por defecto de cada km es la empresa concesionaria de la configuración", async () => {
    const { responsables } = await ficha("2026-03-01");
    expect(responsables?.mantenimiento).toMatchObject({ porDefecto: true, empresa: ENTORNO.CONCESION_EMPRESA });
  });
});

describe("fechaCivilDeLaTomaDePosesion del worker", () => {
  it("toma la fecha civil en Argentina, no la de UTC", () => {
    expect(fechaCivilDeLaTomaDePosesion(new Date("2024-12-31T22:00:00-03:00"))).toBe("2024-12-31");
    expect(fechaCivilDeLaTomaDePosesion(new Date("2027-03-01T00:00:00-03:00"))).toBe("2027-03-01");
    expect(fechaCivilDeLaTomaDePosesion(new Date("2027-03-01T02:30:00Z"))).toBe("2027-02-28");
  });
});

describe("la API y el worker le pasan a la red la misma toma de posesión (T1-106)", () => {
  // Un test no puede importar otra app (ADR 0001, `pnpm limites`): se compara el código de las dos composiciones.
  const raiz = path.resolve(import.meta.dirname, "../..");
  const leer = (archivo: string) => readFile(path.join(raiz, archivo), "utf8");
  const tdpQuePasa = (codigo: string) => /tomaDePosesion:\s*(\w+\([\w.]+\))/.exec(codigo)?.[1];

  it("las dos composiciones arman ConsultasDeRed con la fecha civil de `configuracion.concesion.tomaDePosesion`", async () => {
    const api = await leer("api/src/composicion.ts");
    const worker = await leer("worker/src/composicion.ts");
    expect(tdpQuePasa(api)).toBe("fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion)");
    expect(tdpQuePasa(worker)).toBe(tdpQuePasa(api));
  });
});
