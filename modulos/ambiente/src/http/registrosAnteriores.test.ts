// Lo que ya estaba cargado y auditado antes de T1-498 (REQ-PLA-003; Ley 25.326), contra PostgreSQL real y con la API
// atendida como `crm_app`. La base se migra hasta la 0014 de ambiente, se guarda un reclamo como lo guardaba el código de
// antes, con los datos en claro en la auditoría, y después se aplica la 0015. Migrar no toca nada, y al editar no se
// pierde el valor anterior.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { type Entorno, fuentesDelEntorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const QUIEN = USUARIOS.concesionario;
const ACTOR = `usuario:${QUIEN.id}`;
const DATOS = { reclamante: "Ulises Vecino", contacto: "ulises@ejemplo.test", descripcion: "Humo en lo de Ulises" };

let entorno: Entorno;
const id = nuevoId("rcl");
const recurso = `ambiente.reclamo/${id}`;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-05-10T12:00:00-03:00"), ambienteHasta: "0014" });
  await entorno.db.transaction().execute(async (trx) => {
    await trx
      .insertInto("ambiente.reclamos_comunidad")
      .values({
        id,
        empresa_id: QUIEN.empresa,
        linea: "belgrano",
        ramal: "c3",
        km: 2.5,
        recibido_el: "2027-05-01",
        canal: "nota",
        plazo_dias: 30,
        responder_antes_del: "2027-05-31",
        conservar_hasta: "2087-02-28",
        registrado_por: ACTOR,
        ...DATOS,
      })
      .execute();
    await auditar<TablasDeAmbiente>(trx, { actor: ACTOR, accion: "crear", recurso, despues: { id, ...DATOS } });
  });
});

afterAll(() => entorno?.cerrar());

/** Todo lo guardado y auditado, para comparar antes y después de migrar. */
async function guardado() {
  const { rows } = await sql`
    select (select jsonb_agg(to_jsonb(r) order by r.id) from ambiente.reclamos_comunidad r) as reclamos,
           (select jsonb_agg(to_jsonb(r) order by r.secuencia) from auditoria.registro r) as auditoria`.execute(
    entorno.dbDuena,
  );
  return rows[0];
}

describe("una base con registros cargados antes de la 0015", () => {
  it("REQ-PLA-003: migrar no toca ningún registro, y al editar uno de antes el valor que se pisa queda guardado con su id", async () => {
    const antes = await guardado();
    await entorno.base.migrar(await fuentesDelEntorno());
    expect(await guardado()).toEqual(antes);

    const respuesta = await entorno.app.inject({
      method: "PATCH",
      url: `/ambiente/gestion-social/reclamos/${id}`,
      headers: { authorization: `Bearer ${await entorno.token(QUIEN)}` },
      payload: { version: 1, reclamante: "Vera Vecina" },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    type Lado = { textosGuardados: { campo: string; id: string }[] };
    const { rows } = await sql<{ antes: Lado; despues: Lado }>`
      select antes, despues from auditoria.registro where recurso = ${recurso} and accion = 'modificar'`.execute(
      entorno.dbDuena,
    );
    expect(rows).toHaveLength(1);
    const { rows: filas } = await sql<{ id: string; texto: string }>`
      select id, texto from ambiente.textos_de_la_auditoria where recurso = ${recurso}`.execute(entorno.dbDuena);
    const dice = (lado: Lado | undefined) =>
      Object.fromEntries((lado?.textosGuardados ?? []).map((t) => [t.campo, filas.find((f) => f.id === t.id)?.texto]));
    expect(dice(rows[0]?.antes)).toEqual(DATOS);
    expect(dice(rows[0]?.despues)).toEqual({ ...DATOS, reclamante: "Vera Vecina" });
    for (const valor of [...Object.values(DATOS), "Vera Vecina"]) expect(JSON.stringify(rows)).not.toContain(valor);
    // Lo que no cambió no se guarda dos veces.
    expect(filas).toHaveLength(4);
  });
});
