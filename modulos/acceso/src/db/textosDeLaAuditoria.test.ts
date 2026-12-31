// La tabla de los textos que la auditoría referencia (0005, T1-502; Ley 25.326, arts. 4 y 10), contra PostgreSQL real
// (ADR 0006): como crm_app se agrega y se lee, y nada más; las columnas de origen quedan marcadas `reservado`, así que la
// exportación sin los reservados las saca; y la migración no toca nada de lo que ya estaba.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { auditar, verificarCadena } from "@crm/auditoria";
import { descubrirFuentes, exportarEsquemaCompleto, type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeAcceso } from "./esquema.ts";

let base: BaseDePrueba<TablasDeAcceso>;
const tabla = sql.table("acceso.textos_de_la_auditoria");
const raiz = path.resolve(import.meta.dirname, "../../../..");

/** Lo que había antes de la migración: la fila, con su auditoría en claro. */
let antes: { filas: unknown[]; registros: unknown[] };
const loQueHabia = async () => ({
  filas: (await sql`select *, xmin::text as xmin from acceso.solicitudes`.execute(base.db)).rows,
  registros: (await sql`select *, xmin::text as xmin from auditoria.registro order by secuencia`.execute(base.db)).rows,
});

type Fila = Insertable<TablasDeAcceso["acceso.textos_de_la_auditoria"]>;

const guardar = async (cambios: Partial<Fila> = {}) => {
  const id = nuevoId("tau");
  await base.dbApp
    .insertInto("acceso.textos_de_la_auditoria")
    .values({
      id,
      recurso: "acceso.operador/ope_1",
      campo: "razonSocial",
      texto: "Ana Pérez",
      empresa_id: "concesionaria",
      conservar_hasta: "2087-02-28",
      registrado_por: "usuario:u",
      ...cambios,
    })
    .execute();
  return id;
};

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeAcceso>();
  const fuentes = (await descubrirFuentes(raiz)).filter((f) => ["auditoria", "acceso"].includes(f.esquema));
  await base.migrar(fuentes.map((f) => (f.esquema === "acceso" ? { ...f, hasta: "0004" } : f)));
  await sql`
    insert into acceso.solicitudes (id, empresa_id, operador_empresa_id, linea, descripcion, conservar_hasta,
      registrado_por)
    values ('sol_00000000-0000-4000-8000-000000000001', 'cargas-norte', 'cargas-norte', 'belgrano',
      'Pedido de Vera Vieja', '2087-02-28', 'usuario:o')`.execute(base.dbApp);
  await base.dbApp.transaction().execute((trx) =>
    auditar<TablasDeAcceso>(trx, {
      actor: "usuario:o",
      accion: "crear",
      recurso: "acceso.solicitud/sol_00000000-0000-4000-8000-000000000001",
      despues: { descripcion: "Pedido de Vera Vieja" },
    }),
  );
  antes = await loQueHabia();
  await base.migrar(fuentes);
});

afterAll(() => base?.cerrar());

describe("textos_de_la_auditoria (0005)", () => {
  it("REQ-PLA-003: la migración no toca las filas ni la auditoría que ya estaban, y la cadena sigue válida", async () => {
    expect(antes.filas).toHaveLength(1);
    expect(antes.registros).toHaveLength(1);
    expect(await loQueHabia()).toEqual(antes);
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true });
  });

  it("REQ-PLA-003: no se cambia, no se borra ni se vacía, tampoco como dueña", async () => {
    const id = await guardar();
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set texto = 'otro'`,
        sql`update ${tabla} set conservar_hasta = '2030-01-01'`,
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
       where has_table_privilege('crm_app', 'acceso.textos_de_la_auditoria', p)`.execute(base.db);
    expect(rows.map((r) => r.permiso)).toEqual(["select", "insert"]);
  });

  it("REQ-PLA-003: cada fila dice de qué registro es, qué dato era y de qué empresa", async () => {
    for (const cambio of [
      { id: "otro" },
      { campo: " " },
      { recurso: "" },
      { texto: " " },
      { empresa_id: "" },
      { registrado_por: "" },
    ]) {
      await expect(guardar(cambio)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-PLA-011: las columnas de donde salen esos textos están marcadas `reservado`; las de fundamentos y motivos, no", async () => {
    const { rows } = await sql<{ columna: string }>`
      select c.relname || '.' || a.attname as columna
        from pg_attribute a join pg_class c on c.oid = a.attrelid
       where c.relnamespace = 'acceso'::regnamespace and c.relkind = 'r' and a.attnum > 0
         and col_description(a.attrelid, a.attnum) ~* '^\\s*reservado\\M' order by 1`.execute(base.db);
    expect(rows.map((r) => r.columna)).toEqual([
      "adendas.referencia",
      "cargas_de_evidencias.huella",
      "cargas_de_evidencias.sal",
      "convenios.clausula_acceso",
      "convenios.clausula_peaje",
      "convenios.clausula_resolucion_de_conflictos",
      "convenios.clausula_seguridad_y_mantenimiento",
      "criterios.cambios",
      "criterios.factores",
      "criterios.sal_de_las_mediciones",
      "criterios.sal_del_contenido",
      "evidencias.motivo_de_la_revocacion",
      "evidencias.motivo_del_rechazo",
      "evidencias.responsable",
      "operadores.razon_social",
      "operadores.rnof_constancia",
      "operadores.rnof_numero",
      "solicitudes.descripcion",
      "textos_de_la_auditoria.texto",
      "versiones.acto_de_aprobacion",
      "versiones.constancia_de_presentacion",
      "versiones.constancia_de_respuesta",
      "versiones.referencia",
      "versiones.titulo",
    ]);
  });

  it("REQ-PLA-011: la exportación final sin los reservados saca los textos y deja lo demás de cada fila", async () => {
    const id = await guardar({ texto: "Carlos Reservado" });
    const destino = await mkdtemp(path.join(tmpdir(), "crm-acceso-tau-"));
    try {
      const carpeta = path.join(destino, "acceso");
      await exportarEsquemaCompleto(base.db as never, { esquema: "acceso", destino: carpeta, formato: "json" });
      const leer = (archivo: string) => readFile(path.join(carpeta, archivo), "utf8");
      const guardados = await leer("textos_de_la_auditoria.json");
      expect(JSON.parse(guardados)).toContainEqual(expect.objectContaining({ id, campo: "razonSocial" }));
      expect(guardados).not.toContain("Carlos Reservado");
      const solicitudes = await leer("solicitudes.json");
      expect(JSON.parse(solicitudes)).toMatchObject([{ operador_empresa_id: "cargas-norte", estado: "recibida" }]);
      expect(solicitudes).not.toContain("Vera Vieja");
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});
