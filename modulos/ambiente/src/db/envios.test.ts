// `envios_con_archivos` y `cargas_de_archivos` (0016, T1-665) contra una base real: permisos mínimos, inalterables, un
// envío por empresa, persona y clave, y la exportación completa.
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, exportarEsquemaCompleto, type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuentesDelEntorno } from "../entorno.test-utils.ts";
import type { TablasDeAmbiente } from "./esquema.ts";

const ENVIOS = "ambiente.envios_con_archivos";
const CARGAS = "ambiente.cargas_de_archivos";
const SELLO = "c".repeat(64);

const huellaNueva = () => createHash("sha256").update(randomUUID()).digest("hex");

let base: BaseDePrueba;
beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(await fuentesDelEntorno());
});
afterAll(() => base?.cerrar());

const anotar = async (cambios: Partial<Insertable<TablasDeAmbiente[typeof ENVIOS]>> = {}) => {
  const id = nuevoId("env");
  await crearDb<TablasDeAmbiente>(base.poolApp)
    .insertInto(ENVIOS)
    .values({
      id,
      operacion: "punto-linea-base",
      registro_id: nuevoId("pto"),
      huella_de_la_clave: huellaNueva(),
      sello_del_contenido: SELLO,
      empresa_id: "concesionaria",
      enviado_por: "usuario:u",
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();
  return id;
};
const cargar = async (envioId: string, cambios: Partial<Insertable<TablasDeAmbiente[typeof CARGAS]>> = {}) => {
  const id = nuevoId("fot");
  await crearDb<TablasDeAmbiente>(base.poolApp)
    .insertInto(CARGAS)
    .values({
      id,
      envio_id: envioId,
      empresa_id: "concesionaria",
      orden: 1,
      clave: `ambiente/x/${id}.jpg`,
      tipo: "image/jpeg",
      tamano: 10,
      huella: "a".repeat(64),
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();
  return id;
};

describe("envíos con archivos (0016)", () => {
  it.each([ENVIOS, CARGAS])(
    "REQ-PLA-003: en %s crm_app lee y agrega, y nadie cambia, borra ni vacía",
    async (tabla) => {
      await cargar(await anotar());
      const { rows } = await sql<{ permiso: string }>`
      select p as permiso from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
       where has_table_privilege('crm_app', ${tabla}, p)`.execute(base.db);
      expect(rows.map((r) => r.permiso)).toEqual(["select", "insert"]);
      for (const db of [base.dbApp, base.db]) {
        for (const cambio of [
          sql`update ${sql.table(tabla)} set conservar_hasta = '2100-01-01'`,
          sql`delete from ${sql.table(tabla)}`,
          sql`truncate ${sql.table(tabla)} cascade`,
        ]) {
          await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
        }
      }
    },
  );

  it("REQ-PLA-003: una clave de idempotencia es de una persona en una empresa, y sin clave no hay tope", async () => {
    const huella_de_la_clave = huellaNueva();
    await anotar({ huella_de_la_clave });
    await expect(anotar({ huella_de_la_clave })).rejects.toMatchObject({ code: "23505" });
    await anotar({ huella_de_la_clave, enviado_por: "usuario:otra" });
    await anotar({ huella_de_la_clave, empresa_id: "otra-empresa" });
    await anotar({ huella_de_la_clave: null, sello_del_contenido: null });
    await anotar({ huella_de_la_clave: null, sello_del_contenido: null });
  });

  it("REQ-PLA-011: no entran la clave de idempotencia ni un texto en su lugar, y va siempre con su sello", async () => {
    for (const cambios of [
      { huella_de_la_clave: randomUUID() },
      { huella_de_la_clave: "Zulma Reservada" },
      { sello_del_contenido: "Zulma Reservada" },
      { huella_de_la_clave: null },
      { sello_del_contenido: null },
    ]) {
      await expect(anotar(cambios)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-PLA-003: una carga es de un envío de su empresa, con un lugar y una clave que no se repiten", async () => {
    const envio = await anotar();
    await cargar(envio, { clave: "ambiente/x/unica.jpg" });
    await expect(cargar(envio, { empresa_id: "otra-empresa", orden: 2 })).rejects.toMatchObject({ code: "23503" });
    await expect(cargar(envio)).rejects.toMatchObject({ code: "23505" });
    await expect(cargar(envio, { orden: 2, clave: "ambiente/x/unica.jpg" })).rejects.toMatchObject({ code: "23505" });
  });

  it("REQ-PLA-011: la exportación completa lleva los envíos y cada archivo anotado", async () => {
    const id = await anotar();
    const carga = await cargar(id);
    const destino = await mkdtemp(path.join(tmpdir(), "crm-ambiente-env-"));
    try {
      const carpeta = path.join(destino, "ambiente");
      await exportarEsquemaCompleto(base.db as never, { esquema: "ambiente", destino: carpeta, formato: "json" });
      const envios = JSON.parse(await readFile(path.join(carpeta, "envios_con_archivos.json"), "utf8"));
      expect(envios).toContainEqual(expect.objectContaining({ id, enviado_por: "usuario:u" }));
      const cargas = JSON.parse(await readFile(path.join(carpeta, "cargas_de_archivos.json"), "utf8"));
      expect(cargas).toContainEqual(expect.objectContaining({ id: carga, clave: `ambiente/x/${carga}.jpg` }));
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});
