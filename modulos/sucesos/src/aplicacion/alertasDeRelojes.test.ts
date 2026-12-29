// La tarea de los relojes de 24 h del suceso a escala (T1-171; REQ-SUC-004 a REQ-SUC-006; técnico 8.3.1, contrato
// 7.6.4.1 y 24.3.1): no relee los relojes que ya tienen la alerta de su estado, lee en lotes con cursor y escribe un
// lote por sentencia. Contra PostgreSQL real (ADR 0006), con su propia base y el reloj inyectado. Los tests de este
// archivo corren en serie: cada uno usa sucesos de otros días y la consulta mira toda la base.
import { type Kysely, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import {
  avisarRelojesDelSuceso,
  consultaDeRelojesPorAvisar,
  relojesPorAvisar,
  SUBLOTE_DE_ALERTAS,
} from "./alertasDeRelojes.ts";

let entorno: Entorno;

// Martes 6 de julio de 2027, mediodía: la hora de las altas (los sucesos son anteriores).
const HOY = "2027-07-06T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const iso = (fecha: string) => new Date(fecha).toISOString();

/** Descarrilamiento con un herido que interrumpe la circulación: abre restitución, restablecimiento y hecho relevante. */
async function suceso(usuario: Usuario, conocimiento: string, km: number) {
  const alta = await entorno.pedir(usuario, "POST", "/sucesos", {
    linea: "belgrano",
    ramal: "c3",
    km,
    horaSuceso: new Date(new Date(conocimiento).getTime() - 10 * 60_000).toISOString(),
    horaConocimiento: conocimiento,
    clase: "accidente",
    categoria: "descarrilamiento",
    subtipo: "falla_tecnica",
    gravedad: "accidente_leve",
    conTerceros: true,
    victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
    interrumpe: true,
  });
  expect(alta.statusCode, alta.body).toBe(201);
  return (alta.json() as { id: string }).id;
}

async function sucesos(empresa: string, conocimiento: string, cuantos: number) {
  const ids: string[] = [];
  for (let i = 0; i < cuantos; i++) ids.push(await suceso(concesionarioDe(empresa), conocimiento, 100 + i));
  return ids;
}

/** Los relojes de 24 h de esos sucesos. */
async function relojesDe(ids: string[]) {
  const { rows } = await sql<{ id: string; vence: Date }>`
    select id, vence from sucesos.relojes_del_suceso
    where suceso_id = any(${ids}) and tipo in ('restitucion', 'restablecimiento', 'hecho_relevante')
    order by vence, id`.execute(entorno.db);
  return rows;
}

async function alertasDe(ids: string[]) {
  const { rows } = await sql<{ id: string; reloj_id: string; estado: string }>`
    select id, reloj_id, estado from sucesos.alertas_de_reloj_del_suceso where suceso_id = any(${ids})
    order by reloj_id, estado`.execute(entorno.db);
  return rows;
}

async function auditoriasDe(alertas: { id: string }[]) {
  const recursos = alertas.map((a) => `sucesos.alerta-de-reloj/${a.id}`);
  const { rows } = await sql<{ recurso: string }>`
    select recurso from auditoria.registro where recurso = any(${recursos})`.execute(entorno.db);
  return rows.map((r) => r.recurso);
}

async function eventosDe(ids: string[]) {
  const { rows } = await sql<{ datos: { relojId: string; estado: string } }>`
    select datos from eventos.outbox where tipo = 'sucesos.alerta-de-reloj' and datos->>'sucesoId' = any(${ids})
    order by seq`.execute(entorno.db);
  return rows.map((r) => r.datos);
}

/** Corre la tarea a esa hora; `db` permite pasar una conexión que cuenta las sentencias. */
const correr = (hora: string, opciones: { lote?: number; sublote?: number; db?: Kysely<TablasDeSucesos> } = {}) =>
  avisarRelojesDelSuceso(
    { db: opciones.db ?? entorno.db, concesion: entorno.dependencias.concesion, reloj: relojFijo(hora) },
    {
      ...(opciones.lote === undefined ? {} : { lote: opciones.lote }),
      ...(opciones.sublote === undefined ? {} : { sublote: opciones.sublote }),
    },
  );

/**
 * Una conexión que anota cada sentencia que pasa por Kysely (también las de `sql` y las transacciones): su tipo y, si
 * es un insert del query builder, la tabla (`InsertQueryNode:sucesos.alertas_de_reloj_del_suceso`).
 */
function contarSentencias() {
  const sentencias: string[] = [];
  const db = entorno.db.withPlugin({
    transformQuery(args) {
      const { node } = args;
      const tabla =
        node.kind === "InsertQueryNode" && node.into
          ? `:${node.into.table.schema?.name ?? ""}.${node.into.table.identifier.name}`
          : "";
      sentencias.push(`${node.kind}${tabla}`);
      return node;
    },
    async transformResult(args) {
      return args.result;
    },
  });
  return { db, sentencias };
}

/**
 * Espera a que un `vacuum` pueda sacar las versiones de fila que dejaron muertas las transacciones ya confirmadas
 * (T1-588): que ninguna otra conexión de esta base tenga una foto anterior a este momento. PostgreSQL no limpia lo que
 * una foto abierta todavía puede ver, y el mantenimiento automático (un `analyze`, por ejemplo) toma la suya cuando
 * quiere. Al llegar al tope falla y dice quién la retiene, sin su consulta.
 */
async function esperarQueSePuedaLimpiar() {
  const topeMs = 20_000;
  // Todo lo confirmado hasta acá tiene un número de transacción anterior a este.
  const { rows } = await sql<{ xid: string }>`select pg_current_xact_id()::xid::text as xid`.execute(entorno.db);
  const xid = rows[0]?.xid as string;
  const limite = Date.now() + topeMs;
  for (;;) {
    // `age` compara bien aunque el contador de transacciones dé la vuelta: más edad, más vieja.
    const { rows: retienen } = await sql<{ backend_type: string; application_name: string }>`
      select backend_type, application_name from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid() and age(backend_xmin) > age(${xid}::xid)
      order by backend_type, application_name`.execute(entorno.db);
    if (retienen.length === 0) return;
    if (Date.now() >= limite) {
      const quienes = retienen.map((r) => `${r.backend_type} (${r.application_name || "sin application_name"})`);
      throw new Error(`A los ${topeMs} ms sigue abierta una foto que no deja limpiar la tabla: ${quienes.join(", ")}`);
    }
    await new Promise((seguir) => setTimeout(seguir, 50));
  }
}

describe("tarea de los relojes de 24 h del suceso a escala", () => {
  it("REQ-SUC-004: con muchos relojes vencidos ya alertados, una corrida no inserta, no audita ni publica nada y la consulta no los devuelve", async () => {
    const ids = await sucesos("emp-arl-muchos", "2027-07-01T10:00:00-03:00", 8);
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(24);

    // Venció todo: la primera corrida deja la de vencido de cada reloj (sin la de la hora 18, que ya no sirve).
    const nuevas = await correr("2027-07-03T10:00:00-03:00");
    expect(nuevas.filter((a) => ids.includes(a.sucesoId))).toHaveLength(24);
    const alertas = await alertasDe(ids);
    expect(alertas.map((a) => a.estado)).toEqual(Array(24).fill("vencido"));

    // Días después, ninguno vuelve: la consulta los deja afuera en SQL y la corrida es una sola lectura vacía.
    const despues = new Date("2027-07-09T10:00:00-03:00");
    const devueltos = await relojesPorAvisar(entorno.db, despues, { limite: 1000 });
    expect(devueltos.map((r) => r.id)).toEqual([]);
    const { db, sentencias } = contarSentencias();
    expect(await correr(despues.toISOString(), { db })).toEqual([]);
    expect(sentencias).toEqual(["SelectQueryNode"]);
    expect(await alertasDe(ids)).toEqual(alertas);
    expect(await auditoriasDe(alertas)).toHaveLength(24);
    expect(await eventosDe(ids)).toHaveLength(24);
  });

  it("REQ-SUC-006: un reloj que pasa de por vencer a vencido deja su segunda alerta, y cada una sale una sola vez", async () => {
    const ids = await sucesos("emp-arl-paso", "2027-07-05T10:10:00-03:00", 1);
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(3);
    const porVencer = "2027-07-06T05:00:00-03:00";

    const primeras = await correr(porVencer);
    expect(primeras.map((a) => [a.relojId, a.estado])).toEqual(relojes.map((r) => [r.id, "por_vencer"]));
    // Avisado «por vencer», el reloj no vuelve hasta que vence.
    expect(await relojesPorAvisar(entorno.db, new Date(porVencer), { limite: 1000 })).toEqual([]);
    expect(await correr("2027-07-06T08:00:00-03:00")).toEqual([]);

    const vencido = new Date("2027-07-06T10:11:00-03:00");
    const pendientes = await relojesPorAvisar(entorno.db, vencido, { limite: 1000 });
    expect(pendientes.map((r) => [r.id, r.estado])).toEqual(relojes.map((r) => [r.id, "vencido"]));
    const segundas = await correr(vencido.toISOString());
    expect(segundas).toEqual(
      relojes.map((r) =>
        expect.objectContaining({ relojId: r.id, estado: "vencido", vence: iso("2027-07-06T10:10:00-03:00") }),
      ),
    );
    expect(await correr("2027-07-07T10:00:00-03:00")).toEqual([]);

    const alertas = await alertasDe(ids);
    expect(alertas).toHaveLength(6);
    expect(await auditoriasDe(alertas)).toHaveLength(6);
    const eventos = await eventosDe(ids);
    expect(eventos.map((e) => e.estado).sort()).toEqual([...Array(3).fill("por_vencer"), ...Array(3).fill("vencido")]);
  });

  it("REQ-SUC-005: con más relojes que el tamaño del lote, la corrida los procesa todos, lote por lote", async () => {
    const ids = await sucesos("emp-arl-lotes", "2027-07-02T10:00:00-03:00", 3);
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(9);

    const { db, sentencias } = contarSentencias();
    const nuevas = await correr("2027-07-10T10:00:00-03:00", { db, lote: 2 });
    // En el orden del cursor (vence, id): cada reloj una vez, solo la de vencido.
    expect(nuevas.map((a) => [a.relojId, a.estado])).toEqual(relojes.map((r) => [r.id, "vencido"]));
    // Cinco lecturas (el último lote, incompleto, cierra la corrida) y un insert por lote, no por reloj.
    expect(sentencias.filter((s) => s === "SelectQueryNode").length).toBe(5);
    expect(sentencias.filter((s) => s === "InsertQueryNode:sucesos.alertas_de_reloj_del_suceso")).toHaveLength(5);
    const alertas = await alertasDe(ids);
    expect(alertas).toHaveLength(9);
    expect(await auditoriasDe(alertas)).toHaveLength(9);
    expect(await eventosDe(ids)).toHaveLength(9);
  });

  it("REQ-SUC-006: dos corridas a la vez dejan una sola alerta, una auditoría y un evento por reloj y estado", async () => {
    const ids = await sucesos("emp-arl-paralelo", "2027-07-04T10:00:00-03:00", 4);
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(12);

    const hora = "2027-07-12T10:00:00-03:00";
    const [una, otra] = await Promise.all([correr(hora, { lote: 5 }), correr(hora, { lote: 3 })]);
    // Entre las dos, cada reloj sale una sola vez.
    const salidas = [...una, ...otra].map((a) => a.relojId).sort();
    expect(salidas).toEqual(relojes.map((r) => r.id).sort());

    const alertas = await alertasDe(ids);
    expect(alertas.map((a) => [a.reloj_id, a.estado])).toEqual(
      relojes
        .map((r) => r.id)
        .sort()
        .map((id) => [id, "vencido"]),
    );
    expect(await auditoriasDe(alertas)).toHaveLength(12);
    const eventos = await eventosDe(ids);
    expect(eventos.map((e) => e.relojId).sort()).toEqual(relojes.map((r) => r.id).sort());
  });

  it("REQ-SUC-004: un lote grande se escribe en sublotes chicos, cada uno con su transacción corta de alerta, auditoría y evento", async () => {
    // La auditoría bloquea la cabeza global de la cadena hasta el commit: un lote de 500 alertas en una sola
    // transacción frenaría a todas las escrituras auditadas del CRM. Cada sublote confirma antes del siguiente.
    expect(SUBLOTE_DE_ALERTAS).toBeGreaterThanOrEqual(2);
    expect(SUBLOTE_DE_ALERTAS).toBeLessThanOrEqual(25);
    const ids = await sucesos("emp-arl-sublotes", "2027-07-03T10:00:00-03:00", 3);
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(9);

    // Por cada insert de alertas: cuántas auditorías se escribieron después (hasta el insert siguiente) y cuántas
    // alertas de estos sucesos ya estaban confirmadas al insertar, vistas desde otra conexión del pool.
    const auditoriasPorInsert: number[] = [];
    const confirmadasAlInsertar: number[] = [];
    const insertsDeAlertas = new Set<unknown>();
    const db = entorno.db.withPlugin({
      transformQuery(args) {
        const { node } = args;
        if (node.kind === "InsertQueryNode" && node.into?.table.identifier.name === "alertas_de_reloj_del_suceso") {
          insertsDeAlertas.add(args.queryId);
          auditoriasPorInsert.push(0);
        } else if (node.kind === "RawNode" && node.sqlFragments.join("").includes("insert into auditoria.registro")) {
          const ultimo = auditoriasPorInsert.length - 1;
          auditoriasPorInsert[ultimo] = (auditoriasPorInsert[ultimo] ?? 0) + 1;
        }
        return node;
      },
      async transformResult(args) {
        if (insertsDeAlertas.has(args.queryId)) {
          const { rows } = await sql<{ n: string }>`
            select count(*) as n from sucesos.alertas_de_reloj_del_suceso
            where suceso_id = any(${ids})`.execute(entorno.db);
          confirmadasAlInsertar.push(Number(rows[0]?.n));
        }
        return args.result;
      },
    });

    const nuevas = await correr("2027-07-11T10:00:00-03:00", { db, sublote: 4 });
    expect(nuevas.map((a) => [a.relojId, a.estado])).toEqual(relojes.map((r) => [r.id, "vencido"]));
    // Un solo lote de lectura (9 < 500) en tres sublotes de 4, 4 y 1: un insert y sus auditorías por sublote.
    expect(auditoriasPorInsert).toEqual([4, 4, 1]);
    // Cada sublote ya confirmó cuando inserta el siguiente: la cabeza de la auditoría se soltó entre medio.
    expect(confirmadasAlInsertar).toEqual([0, 4, 8]);
    const alertas = await alertasDe(ids);
    expect(alertas).toHaveLength(9);
    expect(await auditoriasDe(alertas)).toHaveLength(9);
    expect(await eventosDe(ids)).toHaveLength(9);
  });

  it("REQ-SUC-004: con cientos de relojes vencidos ya alertados y ninguno por avisar, la consulta no los visita: salen del índice", async () => {
    // T1-324: el índice de 0019 tenía el predicado de la consulta y guardaba todos los vencidos que nunca se cumplen; cada
    // corrida los recorría y sondeaba su alerta. Ahora la tarea marca el reloj al dejar su alerta de vencido y el índice
    // de 0024 lo deja afuera.
    const [id] = await sucesos("emp-arl-indice", "2027-06-20T10:00:00-03:00", 1);
    // Cientos de relojes de 24 h abiertos, vencidos hace días, colgados del mismo suceso (otra clave cada uno).
    const N = 300;
    await sql`
      insert into sucesos.relojes_del_suceso (id, suceso_id, clave, tipo, inicio, vence, conservar_hasta)
      select 'rel_' || gen_random_uuid(), ${id}, 'restitucion:carga-' || i, 'restitucion',
        timestamptz '2027-06-20T10:00:00-03:00', timestamptz '2027-06-21T10:00:00-03:00' + i * interval '1 second',
        date '2037-12-31'
      from generate_series(1, ${N}) as i`.execute(entorno.db);
    const ids = [id as string];
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(N + 3);

    const nuevas = await correr("2027-06-25T10:00:00-03:00");
    expect(nuevas.filter((a) => a.sucesoId === id).map((a) => a.estado)).toEqual(Array(N + 3).fill("vencido"));
    // Cada reloj quedó marcado en la misma corrida, con la hora de la tarea, y la marca no toca las horas de carga.
    const { rows: marcas } = await sql<{ marcados: string; carga: string }>`
      select count(*) filter (where alertado_vencido_en = ${new Date("2027-06-25T10:00:00-03:00")}) as marcados,
        count(*) filter (where cumplimiento_registrado_en is not null or descarte_registrado_en is not null) as carga
      from sucesos.relojes_del_suceso where suceso_id = ${id}`.execute(entorno.db);
    expect(marcas).toEqual([{ marcados: String(N + 3), carga: "0" }]);

    // Más tarde no hay nada que avisar: la consulta no devuelve nada y el plan no lee ninguno de estos relojes. El
    // vacuum (en producción, el autovacuum) limpia del índice las entradas de las versiones de antes de la marca.
    // Solo puede si nadie tiene abierta una foto anterior a la marca: se espera eso, y recién ahí se limpia y se mide una
    // sola vez (T1-588).
    await esperarQueSePuedaLimpiar();
    await sql`vacuum analyze sucesos.relojes_del_suceso`.execute(entorno.db);
    const despues = new Date("2027-07-20T10:00:00-03:00");
    expect(await relojesPorAvisar(entorno.db, despues, { limite: 1000 })).toEqual([]);
    const compilada = consultaDeRelojesPorAvisar(entorno.db, despues, { limite: 1000 }).compile();
    const explicada = await entorno.db.executeQuery<{ "QUERY PLAN": unknown }>({
      ...compilada,
      sql: `explain (analyze, format json) ${compilada.sql}`,
    });
    // Los nodos del plan que leen relojes: los de la tabla y los de sus índices.
    type Nodo = Record<string, unknown> & { Plans?: Nodo[] };
    const lecturas: Nodo[] = [];
    const recorrer = (nodo: Nodo) => {
      const indice = nodo["Index Name"];
      if (
        nodo["Relation Name"] === "relojes_del_suceso" ||
        (typeof indice === "string" && indice.startsWith("relojes_"))
      )
        lecturas.push(nodo);
      for (const hijo of nodo.Plans ?? []) recorrer(hijo);
    };
    const plan = explicada.rows[0]?.["QUERY PLAN"] as [{ Plan: Nodo }];
    recorrer(plan[0].Plan);
    // Usa el índice nuevo (nada de recorrer la tabla) y no lee ninguna fila: los N vencidos alertados no están.
    expect(lecturas.filter((n) => n["Index Name"] !== undefined).map((n) => n["Index Name"])).toEqual([
      "relojes_de_24_horas_por_avisar",
    ]);
    const porIndice = ["Index Scan", "Index Only Scan", "Bitmap Heap Scan", "Bitmap Index Scan"];
    expect(lecturas.every((n) => porIndice.includes(String(n["Node Type"])))).toBe(true);
    const leidas = lecturas.map(
      (n) =>
        Number(n["Actual Rows"]) +
        Number(n["Rows Removed by Filter"] ?? 0) +
        Number(n["Rows Removed by Index Recheck"] ?? 0),
    );
    expect(leidas.every((filas) => filas === 0)).toBe(true);
  });

  it("REQ-SUC-006: una edición que lleva al futuro el vencimiento de un reloj ya alertado como vencido le deja su aviso de por vencer, y después sale del índice", async () => {
    // Igual que antes de la marca (T1-324): sin la alerta de la hora 18, el reloj que la edición vuelve a poner en curso
    // la recibe; la de vencido ya existe (`una_alerta_por_estado`) y no se repite.
    const [id] = await sucesos("emp-arl-edicion", "2027-06-28T08:00:00-03:00", 1);
    const ids = [id as string];
    const relojes = await relojesDe(ids);
    expect(relojes).toHaveLength(3);
    const marcas = async () => {
      const { rows } = await sql<{ id: string; alertado_vencido_en: Date | null }>`
        select id, alertado_vencido_en from sucesos.relojes_del_suceso
        where suceso_id = ${id} and tipo in ('restitucion', 'restablecimiento', 'hecho_relevante') order by id`.execute(
        entorno.db,
      );
      return rows.map((r) => (r.alertado_vencido_en ? r.alertado_vencido_en.toISOString() : null));
    };

    expect((await correr("2027-06-30T08:00:00-03:00")).filter((a) => a.sucesoId === id)).toHaveLength(3);
    expect(await marcas()).toEqual(Array(3).fill(iso("2027-06-30T08:00:00-03:00")));

    // La edición (a la hora del entorno, 6/7 12:00) corre el conocimiento: los tres relojes vencen el 7/7 a las 11:00.
    const usuario = concesionarioDe("emp-arl-edicion");
    const edicion = await entorno.pedir(usuario, "PATCH", `/sucesos/${id}`, {
      version: 1,
      horaConocimiento: "2027-07-06T11:00:00-03:00",
    });
    expect(edicion.statusCode, edicion.body).toBe(200);
    expect((await relojesDe(ids)).map((r) => new Date(r.vence).toISOString())).toEqual(
      Array(3).fill(iso("2027-07-07T11:00:00-03:00")),
    );
    expect(await marcas()).toEqual([null, null, null]);

    // A la hora 18 avisa «por vencer» y, como la de vencido ya existe, el reloj vuelve a quedar marcado.
    const porVencer = await correr("2027-07-07T06:00:00-03:00");
    expect(porVencer.filter((a) => a.sucesoId === id).map((a) => a.estado)).toEqual(Array(3).fill("por_vencer"));
    expect(await marcas()).toEqual(Array(3).fill(iso("2027-07-07T06:00:00-03:00")));
    const vencido = new Date("2027-07-07T12:00:00-03:00");
    expect((await relojesPorAvisar(entorno.db, vencido, { limite: 1000 })).filter((r) => r.suceso_id === id)).toEqual(
      [],
    );
    expect((await correr(vencido.toISOString())).filter((a) => a.sucesoId === id)).toEqual([]);

    // Con las dos alertas ya dadas, otra edición que vuelve a mover el vencimiento no lo devuelve al índice.
    const otra = await entorno.pedir(usuario, "PATCH", `/sucesos/${id}`, {
      version: 2,
      horaConocimiento: "2027-07-06T11:30:00-03:00",
    });
    expect(otra.statusCode, otra.body).toBe(200);
    expect(await marcas()).toEqual(Array(3).fill(iso("2027-07-07T06:00:00-03:00")));
    const alertas = await alertasDe(ids);
    expect(alertas.map((a) => a.estado)).toEqual(Array(3).fill(["por_vencer", "vencido"]).flat());
    expect(await auditoriasDe(alertas)).toHaveLength(6);
    expect(await eventosDe(ids)).toHaveLength(6);
  });

  it("REQ-SUC-006: una edición que lleva al futuro el vencimiento entre la lectura del lote y su sublote no deja el reloj marcado, y después recibe su aviso de por vencer", async () => {
    // El sublote marca los relojes con alerta de vencido con la misma regla que la edición (`sincronizarRelojes`): si
    // el vencimiento ya está en el futuro y el reloj no avisó «por vencer», queda sin marcar y en el índice.
    const [id] = await sucesos("emp-arl-carrera", "2027-06-14T08:00:00-03:00", 1);
    const ids = [id as string];
    expect(await relojesDe(ids)).toHaveLength(3);
    const usuario = concesionarioDe("emp-arl-carrera");

    // La edición entra, desde otra conexión, cuando la tarea ya leyó el lote (los tres relojes, vencidos) y antes de su
    // sublote: lleva el vencimiento de los tres al 7/7 a las 11:00. El sublote igual deja la alerta de vencido que
    // calculó con la lectura, pero ya no puede marcar el reloj.
    let editado = false;
    let lectura: unknown;
    const db = entorno.db.withPlugin({
      transformQuery(args) {
        if (lectura === undefined && args.node.kind === "SelectQueryNode") lectura = args.queryId;
        return args.node;
      },
      async transformResult(args) {
        if (!editado && args.queryId === lectura) {
          editado = true;
          const edicion = await entorno.pedir(usuario, "PATCH", `/sucesos/${id}`, {
            version: 1,
            horaConocimiento: "2027-07-06T11:00:00-03:00",
          });
          expect(edicion.statusCode, edicion.body).toBe(200);
        }
        return args.result;
      },
    });

    const vencidas = await correr("2027-06-16T08:00:00-03:00", { db });
    expect(editado).toBe(true);
    expect(vencidas.filter((a) => a.sucesoId === id).map((a) => a.estado)).toEqual(Array(3).fill("vencido"));
    const { rows } = await sql<{ alertado_vencido_en: Date | null }>`
      select alertado_vencido_en from sucesos.relojes_del_suceso
      where suceso_id = ${id} and tipo in ('restitucion', 'restablecimiento', 'hecho_relevante')`.execute(entorno.db);
    expect(rows.map((r) => r.alertado_vencido_en)).toEqual([null, null, null]);

    // A la hora 18 del vencimiento nuevo avisa «por vencer»: el reloj siguió en el índice.
    const porVencer = await correr("2027-07-07T06:00:00-03:00");
    expect(porVencer.filter((a) => a.sucesoId === id).map((a) => a.estado)).toEqual(Array(3).fill("por_vencer"));
    expect((await alertasDe(ids)).map((a) => a.estado)).toEqual(Array(3).fill(["por_vencer", "vencido"]).flat());
  });
});
