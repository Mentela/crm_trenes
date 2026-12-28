// Lo que ya estaba cargado y auditado antes de T1-498 (REQ-PLA-003; Ley 25.326), contra PostgreSQL real y con la API
// atendida como `crm_app`. La base se migra hasta la 0014 de ambiente, se guarda un reclamo como lo guardaba el código de
// antes, con los datos en claro en la auditoría, y después se aplica la 0015. Migrar no toca nada, y al editar no se
// pierde el valor anterior.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { compromisoDeHuellas } from "../dominio/compromisoDeHuellas.ts";
import { type Entorno, fuentesDelEntorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const QUIEN = USUARIOS.concesionario;
const ACTOR = `usuario:${QUIEN.id}`;
const DATOS = { reclamante: "Ulises Vecino", contacto: "ulises@ejemplo.test", descripcion: "Humo en lo de Ulises" };

/** Un pedido de la AC ya respondido, con las huellas en claro en su auditoría y en su evento, como quedaba antes. */
const PEDIDO = nuevoId("pin");
const TEXTO = "Se informa lo de Ulises Vecino";
const TEXTO_HUELLA = createHash("sha256").update(TEXTO, "utf8").digest("hex");
const CONJUNTO = "b".repeat(64);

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
    const comun = {
      empresa_id: QUIEN.empresa,
      linea: "belgrano",
      ramal: "c3",
      vence_en: "2027-06-01T02:59:59.999Z",
      conservar_hasta: "2087-02-28",
    };
    await trx
      .insertInto("ambiente.pedidos_informacion")
      .values({
        ...comun,
        id: PEDIDO,
        recibido_en: "2027-05-03T10:00:00-03:00",
        requirente: "Mesa de la AC",
        asunto: "Actas",
        plazo_cantidad: 28,
        plazo_unidad: "dias_corridos",
        registrado_por: ACTOR,
      })
      .execute();
    const respuestaId = nuevoId("rpi");
    await trx
      .insertInto("ambiente.respuestas_pedido_informacion")
      .values({
        ...comun,
        id: respuestaId,
        pedido_id: PEDIDO,
        texto: TEXTO,
        texto_huella: TEXTO_HUELLA,
        huella: CONJUNTO,
        documentos: JSON.stringify([{ documentoId: "dpi_1", clase: "acta", huella: "a".repeat(64) }]),
        enviada_en: "2027-05-09T10:00:00-03:00",
        medio: "mesa_de_entradas",
        referencia: "Nota 1",
        a_tiempo: true,
        registrada_por: ACTOR,
      })
      .execute();
    const enClaro = { textoHuella: TEXTO_HUELLA, huella: CONJUNTO };
    await auditar<TablasDeAmbiente>(trx, {
      actor: ACTOR,
      accion: "responder",
      recurso: `ambiente.pedido-informacion/${PEDIDO}`,
      despues: { id: respuestaId, ...enClaro },
    });
    await publicar(trx, {
      tipo: EVENTOS_DE_AMBIENTE.respuestaAPedidoEnviada.tipo,
      version: 1,
      datos: { pedidoId: PEDIDO, ...enClaro },
    });
  });
});

afterAll(() => entorno?.cerrar());

/** Todo lo guardado y auditado, para comparar antes y después de migrar. */
async function guardado() {
  const { rows } = await sql`
    select (select jsonb_agg(to_jsonb(r) order by r.id) from ambiente.reclamos_comunidad r) as reclamos,
           (select jsonb_agg(to_jsonb(r) order by r.id) from ambiente.pedidos_informacion r) as pedidos,
           (select jsonb_agg(to_jsonb(r) order by r.id) from ambiente.respuestas_pedido_informacion r) as respuestas,
           (select jsonb_agg(to_jsonb(r) order by r.id) from eventos.outbox r) as eventos,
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

  it("REQ-PLA-003: al editar un pedido respondido antes de la 0015, la auditoría compromete las huellas del envío en vez de repetirlas, y la constancia sigue como estaba", async () => {
    for (const [version, asunto] of [
      [1, "Actas del ramal C3"],
      [2, "Actas y mapas del ramal C3"],
    ] as const) {
      const respuesta = await entorno.app.inject({
        method: "PATCH",
        url: `/ambiente/pedidos-de-informacion/${PEDIDO}`,
        headers: { authorization: `Bearer ${await entorno.token(QUIEN)}` },
        payload: { version, asunto },
      });
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      expect(respuesta.json().respuesta).toMatchObject({ texto: TEXTO, textoHuella: TEXTO_HUELLA, huella: CONJUNTO });
    }
    const recursoDelPedido = `ambiente.pedido-informacion/${PEDIDO}`;
    type Lado = { respuesta: { huellasGuardadas: object } };
    const { rows } = await sql<{ antes: Lado; despues: Lado }>`
      select antes, despues from auditoria.registro
       where recurso = ${recursoDelPedido} and accion = 'modificar'`.execute(entorno.dbDuena);
    expect(rows).toHaveLength(2);
    for (const valor of [TEXTO, TEXTO_HUELLA, CONJUNTO]) expect(JSON.stringify(rows)).not.toContain(valor);
    // Una sola fila por envío, aunque se edite varias veces.
    const { rows: filas } = await sql<{ id: string; sal: string; huellas: Record<string, string> }>`
      select id, sal, huellas from ambiente.huellas_de_la_auditoria where recurso = ${recursoDelPedido}`.execute(
      entorno.dbDuena,
    );
    const huellas = { texto: TEXTO_HUELLA, conjunto: CONJUNTO };
    expect(filas).toEqual([{ id: expect.stringMatching(/^hau_/), sal: expect.any(String), huellas }]);
    const guardadas = { id: filas[0]?.id, compromiso: compromisoDeHuellas({ sal: filas[0]?.sal ?? "", huellas }) };
    for (const { antes, despues } of rows) {
      for (const lado of [antes, despues]) expect(lado.respuesta.huellasGuardadas).toEqual(guardadas);
    }
  });
});
