// La tabla de los textos que la auditoría referencia (0021, T1-499; Ley 25.326, arts. 4 y 10), contra PostgreSQL real
// (ADR 0006): como crm_app se agrega y se lee, y nada más. Y las columnas de origen, marcadas `reservado`: con la marca,
// la exportación de cada esquema las saca (T1-469).
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportarEsquemaCompleto, type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fuentesDelEntorno } from "../entorno.test-utils.ts";
import type { TablasDeBienes } from "./esquema.ts";

let base: BaseDePrueba<TablasDeBienes>;
const tabla = sql.table("bienes.textos_de_la_auditoria");

type Fila = Insertable<TablasDeBienes["bienes.textos_de_la_auditoria"]>;

const guardar = async (cambios: Partial<Fila> = {}) => {
  const id = nuevoId("tau");
  await base.dbApp
    .insertInto("bienes.textos_de_la_auditoria")
    .values({
      id,
      recurso: "bienes.relevamiento/rlv_1",
      campo: "responsable",
      texto: "Ana Pérez",
      empresa_id: "concesionaria",
      registrado_por: "usuario:u",
      ...cambios,
    })
    .execute();
  return id;
};

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeBienes>();
  await base.migrar(await fuentesDelEntorno());
});

afterAll(() => base?.cerrar());

describe("textos_de_la_auditoria (0021)", () => {
  it("REQ-PLA-003: no se cambia, no se borra ni se vacía, tampoco como dueña", async () => {
    const id = await guardar();
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set texto = 'otro'`,
        sql`update ${tabla} set campo = 'detalle'`,
        sql`update ${tabla} set registrado_en = now() + interval '1 day'`,
        sql`delete from ${tabla}`,
        sql`truncate ${tabla} cascade`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    const { rows } = await sql`select id, texto from ${tabla}`.execute(base.dbApp);
    expect(rows).toEqual([{ id, texto: "Ana Pérez" }]);
  });

  it("REQ-PLA-003: la aplicación tiene los permisos justos: leer y agregar", async () => {
    const { rows } = await sql<{ permiso: string }>`
      select p as permiso from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
       where has_table_privilege('crm_app', 'bienes.textos_de_la_auditoria', p)`.execute(base.db);
    expect(rows.map((r) => r.permiso)).toEqual(["select", "insert"]);
  });

  it("REQ-PLA-003: cada fila dice de qué registro es, qué dato era y de qué empresa", async () => {
    for (const cambio of [
      { campo: " " },
      { recurso: "" },
      { texto: " " },
      { empresa_id: "" },
      { registrado_por: "" },
    ]) {
      await expect(guardar(cambio)).rejects.toMatchObject({ code: "23514" });
    }
    await expect(guardar({ id: "otro" })).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-PLA-011: los datos de personas están marcados `reservado`, y nombre y cargo de quien firma o constata no", async () => {
    const { rows } = await sql<{ columna: string }>`
      select a.attrelid::regclass::text || '.' || a.attname as columna
        from pg_attribute a join pg_class c on c.oid = a.attrelid
       where c.relnamespace = 'bienes'::regnamespace and c.relkind = 'r' and a.attnum > 0
         and col_description(a.attrelid, a.attnum) ~* '^\\s*reservado\\M' order by 1`.execute(base.db);
    expect(rows.map((r) => r.columna)).toEqual([
      "bienes.bienes.origen_archivo",
      "bienes.fotos_de_observacion.autor",
      "bienes.fotos_de_observacion.nombre",
      "bienes.informes_conjuntos.contenido",
      "bienes.inventarios_iniciales.contenido",
      "bienes.ocupaciones.detalle",
      // T1-536 y T1-534: los motivos del cierre manual de las fotos y de un PDF del acta.
      "bienes.pedidos_de_cierre_de_fotos.motivo",
      "bienes.pedidos_de_cierre_de_fotos.motivo_del_rechazo",
      "bienes.pedidos_de_cierre_de_fotos.motivo_del_retiro",
      "bienes.pedidos_de_cierre_de_pdf.motivo",
      "bienes.pedidos_de_cierre_de_pdf.motivo_de_la_respuesta",
      "bienes.pedidos_de_congelamiento.motivo",
      // T1-564: el valor al azar de la huella; con él se pueden probar los nombres.
      "bienes.pedidos_de_congelamiento.sal",
      "bienes.reclamos_de_la_ac.descripcion",
      "bienes.relevamientos.contratos_y_gravamenes",
      "bienes.relevamientos.estado_juridico",
      "bienes.relevamientos.responsable",
      "bienes.textos_de_la_auditoria.texto",
    ]);
  });

  it("REQ-PLA-011: la exportación final saca la columna del texto y deja el id y el campo", async () => {
    const id = await guardar({ texto: "Carlos Reservado" });
    const destino = await mkdtemp(path.join(tmpdir(), "crm-bienes-tau-"));
    try {
      const carpeta = path.join(destino, "bienes");
      await exportarEsquemaCompleto(base.db as never, { esquema: "bienes", destino: carpeta, formato: "json" });
      const contenido = await readFile(path.join(carpeta, "textos_de_la_auditoria.json"), "utf8");
      expect(JSON.parse(contenido)).toContainEqual(expect.objectContaining({ id, campo: "responsable" }));
      expect(contenido).not.toContain("Carlos Reservado");
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});
