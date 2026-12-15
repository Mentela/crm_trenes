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
import { avisarRelojesDelSuceso, relojesPorAvisar, SUBLOTE_DE_ALERTAS } from "./alertasDeRelojes.ts";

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
});
