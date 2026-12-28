// La tabla de los textos que la auditoría referencia (0015, T1-498; Ley 25.326, arts. 4 y 10), contra PostgreSQL real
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
import type { TablasDeAmbiente } from "./esquema.ts";

let base: BaseDePrueba<TablasDeAmbiente>;
const tabla = sql.table("ambiente.textos_de_la_auditoria");

type Fila = Insertable<TablasDeAmbiente["ambiente.textos_de_la_auditoria"]>;

const guardar = async (cambios: Partial<Fila> = {}) => {
  const id = nuevoId("tau");
  await base.dbApp
    .insertInto("ambiente.textos_de_la_auditoria")
    .values({
      id,
      recurso: "ambiente.reclamo/rcl_1",
      campo: "reclamante",
      texto: "Ana Pérez",
      empresa_id: "concesionaria",
      registrado_por: "usuario:u",
      conservar_hasta: "2087-02-28",
      ...cambios,
    })
    .execute();
  return id;
};

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeAmbiente>();
  await base.migrar(await fuentesDelEntorno());
});

afterAll(() => base?.cerrar());

describe("textos_de_la_auditoria (0015)", () => {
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
       where has_table_privilege('crm_app', 'ambiente.textos_de_la_auditoria', p)`.execute(base.db);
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

  it("REQ-PLA-011: los datos de personas y los textos que pueden nombrarlas están marcados `reservado`", async () => {
    const { rows } = await sql<{ columna: string }>`
      select a.attrelid::regclass::text || '.' || a.attname as columna
        from pg_attribute a join pg_class c on c.oid = a.attrelid
       where c.relnamespace = 'ambiente'::regnamespace and c.relkind = 'r' and a.attnum > 0
         and col_description(a.attrelid, a.attnum) ~* '^\\s*reservado\\M' order by 1`.execute(base.db);
    expect(rows.map((r) => r.columna)).toEqual([
      "ambiente.acciones_correctivas.analisis_de_causa",
      "ambiente.acciones_correctivas.descripcion",
      "ambiente.acciones_correctivas.responsable",
      "ambiente.asignaciones_legajo.objeto",
      "ambiente.avisos_seguridad_trabajo.constancia",
      "ambiente.avisos_seguridad_trabajo.destinatario",
      "ambiente.comunicaciones_pasivo.huella",
      "ambiente.comunicaciones_pasivo.texto",
      "ambiente.comunicaciones_pasivo.texto_huella",
      "ambiente.documentos_legajo.descripcion",
      "ambiente.documentos_pedido_informacion.descripcion",
      "ambiente.evidencias_accion_correctiva.descripcion",
      "ambiente.evidencias_inspeccion.descripcion",
      "ambiente.evidencias_medida_contencion.descripcion",
      "ambiente.evidencias_remediacion.descripcion",
      "ambiente.incidentes_ambientales.impacto_descripcion",
      "ambiente.inspecciones_ambientales.responsable",
      "ambiente.inspecciones_ambientales.sitio_nombre",
      "ambiente.legajos_ambientales.cuit",
      "ambiente.legajos_ambientales.razon_social",
      "ambiente.licencias.objeto",
      "ambiente.licencias.objeto_clave",
      "ambiente.medidas_contencion.descripcion",
      "ambiente.medidas_contencion.responsable",
      "ambiente.pedidos_informacion.asunto",
      "ambiente.pedidos_informacion.requirente",
      "ambiente.reclamos_comunidad.contacto",
      "ambiente.reclamos_comunidad.descripcion",
      "ambiente.reclamos_comunidad.reclamante",
      "ambiente.reclamos_comunidad.respuesta",
      "ambiente.registros_sociales.asunto",
      "ambiente.registros_sociales.partes",
      "ambiente.remediaciones_pasivos.acciones",
      "ambiente.remediaciones_pasivos.responsable",
      "ambiente.respuestas_pedido_informacion.huella",
      "ambiente.respuestas_pedido_informacion.texto",
      "ambiente.respuestas_pedido_informacion.texto_huella",
      "ambiente.retiros_residuos.destino",
      "ambiente.retiros_residuos.obra",
      "ambiente.retiros_residuos.transportista",
      "ambiente.textos_de_la_auditoria.texto",
      "ambiente.verificaciones_eficacia.observaciones",
      "ambiente.versiones_sgas.responsable",
    ]);
  });

  it("REQ-PLA-011: las huellas y sus sales están marcadas `reservado` como tabla entera, y es la única", async () => {
    const { rows } = await sql<{ tabla: string }>`
      select c.oid::regclass::text as tabla from pg_class c
       where c.relnamespace = 'ambiente'::regnamespace and c.relkind = 'r'
         and obj_description(c.oid, 'pg_class') ~* '^\\s*reservado\\M'`.execute(base.db);
    expect(rows).toEqual([{ tabla: "ambiente.huellas_de_la_auditoria" }]);
  });

  it("REQ-PLA-011: la exportación final saca la columna del texto y deja el id y el campo", async () => {
    const id = await guardar({ texto: "Carlos Reservado" });
    const destino = await mkdtemp(path.join(tmpdir(), "crm-ambiente-tau-"));
    try {
      const carpeta = path.join(destino, "ambiente");
      await exportarEsquemaCompleto(base.db as never, { esquema: "ambiente", destino: carpeta, formato: "json" });
      const contenido = await readFile(path.join(carpeta, "textos_de_la_auditoria.json"), "utf8");
      expect(JSON.parse(contenido)).toContainEqual(expect.objectContaining({ id, campo: "reclamante" }));
      expect(contenido).not.toContain("Carlos Reservado");
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});

describe("huellas_de_la_auditoria (0015)", () => {
  const NOMBRE = "ambiente.huellas_de_la_auditoria";
  const huellas = sql.table(NOMBRE);
  const HUELLAS = { texto: "a".repeat(64), conjunto: "b".repeat(64) };
  const guardarHuellas = async (cambios: Partial<Insertable<TablasDeAmbiente[typeof NOMBRE]>> = {}) => {
    const id = nuevoId("hau");
    await base.dbApp
      .insertInto(NOMBRE)
      .values({
        id,
        recurso: "ambiente.pedido-informacion/pin_1",
        sal: "0".repeat(64),
        huellas: JSON.stringify(HUELLAS),
        empresa_id: "concesionaria",
        registrado_por: "usuario:u",
        conservar_hasta: "2087-02-28",
        ...cambios,
      })
      .execute();
    return id;
  };

  it("REQ-PLA-003: crm_app agrega y lee, nada más; ni la dueña cambia, borra o vacía", async () => {
    const id = await guardarHuellas();
    const { rows: permisos } = await sql<{ permiso: string }>`
      select p as permiso from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
       where has_table_privilege('crm_app', ${NOMBRE}, p)`.execute(base.db);
    expect(permisos.map((p) => p.permiso)).toEqual(["select", "insert"]);
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${huellas} set sal = ${"1".repeat(64)}`,
        sql`update ${huellas} set huellas = ${JSON.stringify({ ...HUELLAS, texto: "c".repeat(64) })}`,
        sql`update ${huellas} set recurso = 'otro'`,
        sql`delete from ${huellas}`,
        sql`truncate ${huellas} cascade`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({ code: "42501" });
      }
    }
    const { rows } = await sql`select id, sal, huellas from ${huellas}`.execute(base.dbApp);
    expect(rows).toEqual([{ id, sal: "0".repeat(64), huellas: HUELLAS }]);
  });

  it("REQ-PLA-003: la sal es de 32 bytes y no se repite, y van la huella del texto y la del conjunto, las dos y nada más", async () => {
    await guardarHuellas({ sal: "2".repeat(64) });
    await expect(guardarHuellas({ sal: "2".repeat(64) })).rejects.toMatchObject({ code: "23505" });
    const otra = { sal: "3".repeat(64) };
    for (const malo of [
      { sal: "0".repeat(62) },
      { sal: "G".repeat(64) },
      { ...otra, huellas: "{}" },
      { ...otra, huellas: "[]" },
      { ...otra, huellas: JSON.stringify({ texto: HUELLAS.texto }) },
      { ...otra, huellas: JSON.stringify({ ...HUELLAS, conjunto: "corta" }) },
      { ...otra, huellas: JSON.stringify({ ...HUELLAS, conjunto: null }) },
      { ...otra, huellas: JSON.stringify({ ...HUELLAS, otra: "a".repeat(64) }) },
      { ...otra, recurso: " " },
      { ...otra, empresa_id: "" },
      { ...otra, registrado_por: "" },
    ]) {
      await expect(guardarHuellas(malo)).rejects.toMatchObject({ code: "23514" });
    }
  });
});
