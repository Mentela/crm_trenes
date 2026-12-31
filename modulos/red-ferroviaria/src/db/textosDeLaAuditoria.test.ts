// La tabla de los textos que la auditoría referencia (0029, T1-500; Ley 25.326, arts. 4 y 10), contra PostgreSQL real (ADR
// 0006), sobre una base que ya tenía filas de antes: como `crm_app` se agrega y se lee, y nada más; y las columnas de
// origen quedan marcadas `reservado`, así la exportación de cada esquema las saca (T1-469).
import path from "node:path";
import { auditar } from "@crm/auditoria";
import { descubrirFuentes, type Insertable, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conformidadesDelInformeInicial } from "../aplicacion/conformidades.ts";
import { darDeBajaDesvioParticular } from "../aplicacion/desvios.ts";
import type { TablasDeRedFerroviaria } from "./esquema.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const H = (c: string) => c.repeat(64);
const DOCUMENTO_VIEJO = "Pedro Ruiz, DNI 20333444";

let base: BaseDePrueba<TablasDeRedFerroviaria>;
let desvioId: string;
/** Lo guardado y auditado, antes y después de migrar. */
let antes: unknown;
let despues: unknown;
const tabla = sql.table("red_ferroviaria.textos_de_la_auditoria");

type Fila = Insertable<TablasDeRedFerroviaria["red_ferroviaria.textos_de_la_auditoria"]>;
const guardar = async (cambios: Partial<Fila> = {}) => {
  const id = nuevoId("trf");
  await base.dbApp
    .insertInto("red_ferroviaria.textos_de_la_auditoria")
    .values({
      id,
      recurso: "red-ferroviaria.obra-de-arte/1",
      campo: "inspector",
      texto: "Ana Pérez",
      linea: "belgrano",
      registrado_por: "usuario:u",
      ...cambios,
    })
    .execute();
  return id;
};

/** Las filas de cada tabla sin la columna nueva, y la cadena entera. */
const guardado = async () =>
  (
    await sql`
      select (select jsonb_agg(to_jsonb(d) order by d.id) from red_ferroviaria.desvios_particulares d) as desvios,
             (select jsonb_agg(to_jsonb(c) - 'documento_id' order by c.id)
                from red_ferroviaria.conformidades_de_correcciones c) as conformidades,
             (select jsonb_agg(to_jsonb(r) order by r.secuencia) from auditoria.registro r) as auditoria`.execute(
      base.db,
    )
  ).rows[0];

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeRedFerroviaria>();
  const fuentes = await descubrirFuentes(RAIZ);
  await base.migrar(fuentes.map((f) => (f.esquema === "red_ferroviaria" ? { ...f, hasta: "0028" } : f)));
  // Un desvío y una conformidad como se guardaban y se auditaban antes: con los datos de las personas en la cadena.
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.desvios_particulares (linea, ramal, km, titular, vigente_desde)
    values ('belgrano', 'c', 10, 'Hugo Titular', '2026-01-01') returning id::text as id`.execute(base.dbApp);
  desvioId = rows[0]?.id as string;
  await sql`
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, autor, retroactivo)
    values (${`desvio-particular/${desvioId}`}, 'habilitacion', '2026-01-01', 'Resolución 10/2026', '2026-01-01',
      'usuario:u', false)`.execute(base.dbApp);
  await sql`
    insert into red_ferroviaria.conformidades_de_correcciones
           (id, linea, huella_del_contenido, parte, representante, cargo, fecha_de_la_conformidad, acta_clave,
            acta_version, acta_huella, acta_tamano, medio, destinatarios, fecha_de_envio, constancia_clave,
            constancia_version, constancia_huella, constancia_tamano, cargada_por, auditoria_secuencia, auditoria_huella)
    values ('cdc_00000000-0000-0000-0000-000000000001', 'belgrano', ${H("a")}, 'bcyl', ${DOCUMENTO_VIEJO}, 'Gerente',
            '2027-03-18', 'red/acta.pdf', 'v1', ${H("b")}, 10, 'carta-documento', '["cnrt", "bcyl"]', '2027-03-19',
            'red/constancia.pdf', 'v1', ${H("c")}, 10, 'usuario:y', 1, ${H("d")})`.execute(base.dbApp);
  await base.dbApp.transaction().execute((trx) =>
    auditar<TablasDeRedFerroviaria>(trx, {
      actor: "usuario:u",
      accion: "crear",
      recurso: `red-ferroviaria.desvio-particular/${desvioId}`,
      despues: { desvioId, titular: "Hugo Titular" },
    }),
  );
  antes = await guardado();
  await base.migrar(fuentes);
  despues = await guardado();
});
afterAll(() => base?.cerrar());

describe("una base con filas de antes de la 0029", () => {
  it("REQ-PLA-003: migrar no cambia ninguna fila ni ningún registro de auditoría", () => {
    expect(JSON.stringify(antes)).toContain("Hugo Titular");
    expect(JSON.stringify(antes)).toContain(DOCUMENTO_VIEJO);
    expect(despues).toEqual(antes);
  });

  it("REQ-RED-023: una conformidad de antes se sigue leyendo como se guardó, sin partir el nombre ni el documento", async () => {
    const [conformidad] = await conformidadesDelInformeInicial(base.dbApp, { linea: "belgrano" });
    expect(conformidad?.constancia).toMatchObject({ representante: DOCUMENTO_VIEJO, documentoId: null });
  });

  it("REQ-RED-012: al dar de baja un desvío de antes, el titular queda guardado y el registro nuevo lleva su id", async () => {
    await darDeBajaDesvioParticular(
      base.dbApp,
      { desvioId, acto: "Resolución 11/2026", actoFecha: "2026-05-01", fundamento: "Se cargó tarde" },
      { actor: "usuario:otro" },
      relojFijo("2026-06-15T15:00:00Z"),
    );
    const { rows } = await sql<{ antes: object; despues: object }>`
      select antes, despues from auditoria.registro
       where recurso = ${`red-ferroviaria.desvio-particular/${desvioId}`} and accion <> 'crear'`.execute(base.db);
    const { rows: guardados } = await sql<{ id: string }>`
      select id, texto, linea, registrado_por from ${tabla}
       where recurso = ${`red-ferroviaria.desvio-particular/${desvioId}`}`.execute(base.dbApp);
    expect(guardados).toEqual([
      { id: expect.stringMatching(/^trf_/), texto: "Hugo Titular", linea: "belgrano", registrado_por: "usuario:otro" },
    ]);
    const textosGuardados = [{ campo: "titular", id: guardados[0]?.id }];
    expect(rows).toEqual([
      {
        antes: expect.objectContaining({ titular: "[reservado]", textosGuardados }),
        despues: expect.objectContaining({ titular: "[reservado]", textosGuardados }),
      },
    ]);
  });
});

describe("textos_de_la_auditoria (0029)", () => {
  it("REQ-PLA-003: no se cambia, no se borra ni se vacía, tampoco como dueña", async () => {
    const id = await guardar();
    for (const db of [base.dbApp, base.db]) {
      for (const cambio of [
        sql`update ${tabla} set texto = 'otro'`,
        sql`update ${tabla} set campo = 'titular'`,
        sql`update ${tabla} set registrado_en = now() + interval '1 day'`,
        sql`delete from ${tabla}`,
        sql`truncate ${tabla} cascade`,
      ]) {
        await expect(cambio.execute(db)).rejects.toMatchObject({
          code: expect.stringMatching(/^(42501|P0001|23\d{3})$/),
        });
      }
    }
    const { rows } = await sql`select texto from ${tabla} where id = ${id}`.execute(base.dbApp);
    expect(rows).toEqual([{ texto: "Ana Pérez" }]);
  });

  it("REQ-PLA-003: la aplicación tiene los permisos justos: leer y agregar", async () => {
    const { rows } = await sql<{ permiso: string }>`
      select p as permiso from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
       where has_table_privilege('crm_app', 'red_ferroviaria.textos_de_la_auditoria', p)`.execute(base.db);
    expect(rows.map((r) => r.permiso)).toEqual(["select", "insert"]);
  });

  it("REQ-PLA-003: cada fila dice de qué registro es, qué dato era y de qué línea", async () => {
    for (const cambio of [
      { id: "otro" },
      { campo: " " },
      { recurso: "" },
      { texto: " " },
      { linea: "" },
      { registrado_por: "" },
    ]) {
      await expect(guardar(cambio)).rejects.toMatchObject({ code: "23514" });
    }
  });

  it("REQ-PLA-011: los datos que pueden nombrar a una persona están marcados `reservado`, y el nombre y el cargo de quien da la conformidad no", async () => {
    const { rows } = await sql<{ columna: string }>`
      select c.relname || '.' || a.attname as columna
        from pg_attribute a join pg_class c on c.oid = a.attrelid
       where c.relnamespace = 'red_ferroviaria'::regnamespace and c.relkind = 'r' and a.attnum > 0
         and col_description(a.attrelid, a.attnum) ~* '^\\s*reservado\\M' order by 1`.execute(base.db);
    expect(rows.map((r) => r.columna).sort()).toEqual([
      "acciones_legales_de_pasos.constancia",
      "acciones_legales_de_pasos.tipo",
      "actas_de_tdp.sal",
      "actas_de_tdp.textos_omitidos",
      "calificaciones_de_obras_de_arte.inspector",
      "coordenadas_de_puntos.archivo",
      "decisiones_del_rtv.cargo",
      "decisiones_del_rtv.nombre",
      "desvios_particulares.descripcion",
      "desvios_particulares.titular",
      "discrepancias_del_informe_inicial.fotos",
      "filas_de_activos_lineales.archivo",
      "filas_del_anexo_iii.archivo",
      "importaciones.archivo",
      "importaciones.informe",
      "inventarios_de_inicio.contenido",
      "obras_de_arte.archivo",
      "pasos_a_nivel.archivo",
      "precauciones.contacto",
      "senales_colocadas_en_pasos.constancia",
      "textos_de_la_auditoria.texto",
      "tramos_del_listado.archivo",
    ]);
  });
});
