// La tarea programada del reloj del informe conjunto (REQ-BIE-003) contra PostgreSQL real (ADR 0006), con el reloj
// fijado por el test: avisa 30 días antes del día 120 desde la firma y al vencer, una sola vez por empresa, línea y
// estado, con los bienes que siguen sin relevar, auditado y publicado.
import { crearDb, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearTareasDeBienes, RELOJ_DEL_INFORME_CONJUNTO } from "../worker.ts";

let entorno: Entorno;

// Firma del contrato: 15 de enero de 2027. El día 120 es el 15 de mayo; avisa desde el 16 de abril.
const FIRMA = "2027-01-15";
const VENCE = "2027-05-16T02:59:59.999Z";

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

async function correrLaTarea(instante: string) {
  const [tarea] = crearTareasDeBienes({ firmaDelContrato: FIRMA, reloj: relojFijo(instante) });
  expect(tarea?.nombre).toBe(RELOJ_DEL_INFORME_CONJUNTO);
  if (!tarea) throw new Error("falta la tarea del reloj");
  // Como el worker: un Kysely sin tipos de tablas sobre el mismo pool.
  await tarea.manejar({ trabajoId: "t", db: crearDb<object>(entorno.base.pool), senal: new AbortController().signal });
}

async function avisos() {
  const { rows } = await sql<{ empresa_id: string; linea: string; estado: string; vence: Date; sin_relevar: number }>`
    select empresa_id, linea, estado, vence, sin_relevar from bienes.avisos_informe_conjunto
     order by empresa_id, linea, estado`.execute(entorno.dbAdmin);
  return rows.map((r) => ({ ...r, vence: new Date(r.vence).toISOString() }));
}

async function alta(cuerpo: Record<string, unknown>, usuario = USUARIOS.concesionario) {
  const respuesta = await entorno.app.inject({
    method: "POST",
    url: "/bienes/inventario",
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    payload: { linea: "belgrano", tipo: "estacion", descripcion: "Estación", ramal: "c3", km: 10, ...cuerpo },
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string };
}

describe("reloj del informe conjunto", () => {
  it("REQ-BIE-003: la tarea está en src/worker.ts y exige la fecha de firma del contrato", () => {
    const [tarea] = crearTareasDeBienes({ firmaDelContrato: FIRMA });
    expect(tarea).toMatchObject({
      nombre: "bienes.reloj-del-informe-conjunto",
      zonaHoraria: "America/Argentina/Buenos_Aires",
    });
    expect(() => crearTareasDeBienes({ firmaDelContrato: "15/01/2027" })).toThrow(/firma del contrato/);
  });

  it("REQ-BIE-003: vence a los 120 días de la firma y avisa 30 días antes, una sola vez por empresa, línea y estado", async () => {
    const relevado = await alta({ clase: "transferido" });
    await alta({ clase: "transferido" });
    await alta({ clase: "transferido", linea: "urquiza", ramal: "u1", km: 10 });
    await alta({ clase: "incorporado" });
    await alta({ clase: "transferido" }, USUARIOS.otraEmpresa);
    const relevamiento = await entorno.app.inject({
      method: "POST",
      url: "/bienes/relevamientos",
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
      payload: { bienId: relevado.id, existencia: "faltante", fecha: "2027-03-01", responsable: "Equipo conjunto" },
    });
    expect(relevamiento.statusCode, relevamiento.body).toBe(201);

    // Antes de los 30 días previos al vencimiento: nada.
    await correrLaTarea("2027-04-15T23:00:00-03:00");
    expect(await avisos()).toEqual([]);

    // Desde el 16 de abril: «por vencer», una vez por empresa y línea con bienes transferidos.
    await correrLaTarea("2027-04-16T09:00:00-03:00");
    await correrLaTarea("2027-04-20T09:00:00-03:00");
    const porVencer = [
      { empresa_id: "concesionaria", linea: "belgrano", estado: "por_vencer", vence: VENCE, sin_relevar: 1 },
      { empresa_id: "concesionaria", linea: "urquiza", estado: "por_vencer", vence: VENCE, sin_relevar: 1 },
      { empresa_id: "otra-concesionaria", linea: "belgrano", estado: "por_vencer", vence: VENCE, sin_relevar: 1 },
    ];
    expect(await avisos()).toEqual(porVencer);

    // El 15 de mayo todavía está por vencer; el 16, vencido.
    await correrLaTarea("2027-05-15T23:59:00-03:00");
    expect(await avisos()).toHaveLength(3);
    await correrLaTarea("2027-05-16T00:00:00-03:00");
    await correrLaTarea("2027-05-17T00:00:00-03:00");
    const todos = await avisos();
    expect(todos.filter((a) => a.estado === "vencido")).toEqual(porVencer.map((a) => ({ ...a, estado: "vencido" })));
    expect(todos).toHaveLength(6);

    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'bienes.informe-conjunto-avisado' order by seq`.execute(
      entorno.dbAdmin,
    );
    expect(eventos).toHaveLength(6);
    expect(eventos[0]?.datos).toEqual({
      empresaId: "concesionaria",
      linea: "belgrano",
      estado: "por_vencer",
      vence: VENCE,
      sinRelevar: 1,
    });
    const { rows: auditoria } = await sql<{ n: number }>`
      select count(*)::int as n from auditoria.registro
       where actor = 'sistema:bienes.reloj-del-informe-conjunto' and accion = 'avisar'`.execute(entorno.dbAdmin);
    expect(auditoria[0]?.n).toBe(6);
  });
});
