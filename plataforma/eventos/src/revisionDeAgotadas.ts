// La parte del worker de las entregas agotadas (T1-656; REQ-PLA-004; ADR 0003): las registra antes de que pg-boss borre el
// trabajo fallido, a los siete días, las vuelve a encolar cuando una persona lo pide y las cierra cuando se reciben.
//
// Mira desde afuera lo que quedó en pg-boss, `eventos.entregas` y `eventos.recepciones`: el camino de una entrega que anda
// bien no cambia, y se ve también la que venció sin que su handler llegara a fallar. De un trabajo se copian solo ids,
// cuántos intentos, cuándo y un código (Ley 25.326, art. 9).
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { nuevoId } from "@crm/nucleo";
import { COLA_INTERNA, COLA_WEBHOOKS, type TrabajoDeWebhook, type TrabajoInterno } from "./colas.ts";
import { codigoDeLaSalida, type SalidaDeTrabajo } from "./fallas.ts";
import type { TablasDeEventos } from "./tablas.ts";

type Trx = Transaction<TablasDeEventos>;

type Agotada = {
  suscriptor: string;
  evento_id: string;
  entrega_id: string | null;
  tipo: string;
  intentos: number;
  cuando: Date;
  codigo: string;
};

type Opciones = {
  db: Kysely<TablasDeEventos>;
  /** Cuántas por pasada. */
  lote: number;
  asegurarColas(): Promise<void>;
  /** Encola dentro de `trx`, con la política de reintentos del despachador. */
  encolar(trx: Trx, internos: TrabajoInterno[], externos: TrabajoDeWebhook[]): Promise<void>;
};

/** Los estados de una entrega que tiene que tener un trabajo en la cola. */
const CON_TRABAJO = sql`('pendiente', 'reencolada', 'reanudada')`;

const SIN_CODIGO = "SIN_CODIGO";

/** Lo que sabe `eventos.entregas` de una entrega que no llegó: el código HTTP o que no hubo respuesta. */
const codigoDeEntrega = (codigo: number | null) => (codigo === null ? "SIN_RESPUESTA" : `HTTP ${codigo}`);

/**
 * Las internas: su trabajo falló del todo, el suscriptor no recibió el evento y no queda otro trabajo que se lo lleve. Los
 * intentos se suman a los de antes de un reenvío. No están las ya registradas, salvo que se hayan reenviado.
 */
async function internasAgotadas(trx: Trx, limite: number): Promise<Agotada[]> {
  const { rows } = await sql<Omit<Agotada, "codigo"> & { output: SalidaDeTrabajo }>`
    select distinct on (j.data ->> 'suscriptor', o.id)
           j.data ->> 'suscriptor' as suscriptor, o.id as evento_id, null as entrega_id, o.tipo,
           coalesce(a.intentos, 0) + j.retry_count + 1 as intentos, j.completed_on as cuando, j.output
      from pgboss.job j
      join eventos.outbox o on o.id = j.data ->> 'eventoId'
      left join eventos.entregas_agotadas a on a.evento_id = o.id and a.suscriptor = j.data ->> 'suscriptor'
     where j.name = ${COLA_INTERNA} and j.state = 'failed' and j.data ->> 'suscriptor' is not null
       and (a.id is null or a.reenviada_en is not null)
       and not exists (select from eventos.recepciones r
                        where r.evento_id = o.id and r.suscriptor = j.data ->> 'suscriptor')
       and not exists (select from pgboss.job v
                        where v.name = ${COLA_INTERNA} and v.state < 'completed' and v.data = j.data)
     order by j.data ->> 'suscriptor', o.id, j.completed_on desc
     limit ${limite}`.execute(trx);
  return rows.map(({ output, ...fila }) => ({ ...fila, codigo: codigoDeLaSalida(output) ?? SIN_CODIGO }));
}

/** Las externas que el despachador dio por `fallida`. */
async function externasFallidas(trx: Trx, limite: number): Promise<Agotada[]> {
  const { rows } = await sql<Omit<Agotada, "codigo"> & { ultimo_codigo: number | null }>`
    select e.suscripcion_id as suscriptor, e.evento_id, e.id as entrega_id, o.tipo, e.intentos,
           e.actualizada_en as cuando, e.ultimo_codigo
      from eventos.entregas e
      join eventos.outbox o on o.id = e.evento_id
      left join eventos.entregas_agotadas a on a.entrega_id = e.id
     where e.estado = 'fallida' and (a.id is null or a.reenviada_en is not null)
     order by e.actualizada_en, e.id
     limit ${limite}`.execute(trx);
  return rows.map(({ ultimo_codigo, ...fila }) => ({ ...fila, codigo: codigoDeEntrega(ultimo_codigo) }));
}

/** Las externas cuyo trabajo se agotó sin que la entrega cambiara de estado, por ejemplo si la base no la dejó guardar. */
async function externasSinTrabajo(trx: Trx, limite: number): Promise<Agotada[]> {
  const { rows } = await sql<Omit<Agotada, "codigo"> & { ultimo_codigo: number | null; output: SalidaDeTrabajo }>`
    select distinct on (e.id)
           e.suscripcion_id as suscriptor, e.evento_id, e.id as entrega_id, o.tipo,
           greatest(e.intentos, j.retry_count + 1) as intentos, j.completed_on as cuando, e.ultimo_codigo, j.output
      from pgboss.job j
      join eventos.entregas e on e.id = j.data ->> 'entregaId'
      join eventos.outbox o on o.id = e.evento_id
      left join eventos.entregas_agotadas a on a.entrega_id = e.id
     where j.name = ${COLA_WEBHOOKS} and j.state = 'failed' and e.estado in ${CON_TRABAJO}
       and (a.id is null or a.reenviada_en is not null)
       and not exists (select from pgboss.job v
                        where v.name = ${COLA_WEBHOOKS} and v.state < 'completed' and v.data ->> 'entregaId' = e.id)
     order by e.id, j.completed_on desc
     limit ${limite}`.execute(trx);
  return rows.map(({ ultimo_codigo, output, ...fila }) => ({
    ...fila,
    codigo: codigoDeLaSalida(output) ?? codigoDeEntrega(ultimo_codigo),
  }));
}

/**
 * Una reenviada cuyo trabajo ya no está, ni siquiera fallido, vuelve a quedar agotada: si no, no se podría pedir de nuevo.
 * Pasa si alguien reinstala el esquema de pg-boss (SPEC.md) o si el trabajo esperó más de lo que pg-boss lo conserva.
 */
async function devolverLasPerdidas(trx: Trx): Promise<void> {
  await sql`
    update eventos.entregas_agotadas a
       set reenviada_en = null, ultima_vez_en = now(), codigo = 'TRABAJO_PERDIDO'
     where a.reenviada_en is not null
       and case when a.entrega_id is null
             then not exists (select from eventos.recepciones r
                               where r.evento_id = a.evento_id and r.suscriptor = a.suscriptor)
              and not exists (select from pgboss.job j
                               where j.name = ${COLA_INTERNA} and j.state in ('created', 'retry', 'active', 'failed')
                                 and j.data ->> 'eventoId' = a.evento_id and j.data ->> 'suscriptor' = a.suscriptor)
             else exists (select from eventos.entregas e where e.id = a.entrega_id and e.estado in ${CON_TRABAJO})
              and not exists (select from pgboss.job j
                               where j.name = ${COLA_WEBHOOKS} and j.state in ('created', 'retry', 'active', 'failed')
                                 and j.data ->> 'entregaId' = a.entrega_id)
           end`.execute(trx);
}

/** Las que ya se recibieron dejan de estar pendientes, y también las que no pueden salir nunca. */
async function cerrarLasRecibidas(trx: Trx): Promise<void> {
  const cierre = { reenvio_pedido_en: null, reenviada_en: null, cerrada_en: sql<Date>`now()` };
  await trx
    .updateTable("eventos.entregas_agotadas as a")
    .set({ ...cierre, cierre: "recibida" })
    .where("a.cerrada_en", "is", null)
    .where((eb) =>
      eb.or([
        eb.exists(
          eb
            .selectFrom("eventos.recepciones as r")
            .select("r.evento_id")
            .whereRef("r.evento_id", "=", "a.evento_id")
            .whereRef("r.suscriptor", "=", "a.suscriptor"),
        ),
        eb.exists(
          eb
            .selectFrom("eventos.entregas as e")
            .select("e.id")
            .whereRef("e.id", "=", "a.entrega_id")
            .where("e.estado", "=", "entregada"),
        ),
      ]),
    )
    .execute();
  await trx
    .updateTable("eventos.entregas_agotadas as a")
    .set({ ...cierre, cierre: "no_realizada" })
    .where("a.cerrada_en", "is", null)
    .where("a.entrega_id", "in", (eb) =>
      eb.selectFrom("eventos.entregas").select("id").where("estado", "=", "no_realizada"),
    )
    .execute();
}

export function crearRevisionDeAgotadas({ db, lote, asegurarColas, encolar }: Opciones) {
  /**
   * Un worker por vez: lo que se lee después de tomar el candado ya cuenta lo que confirmó el otro, y ninguno decide con una
   * foto vieja. Si está tomado devuelve `undefined`, que no es lo mismo que 0: no se miró nada. Lo puede tener la otra
   * tarea (registrar y reenviar lo comparten), así que quien llama tiene que volver a probar.
   */
  const deAUno = (tarea: (trx: Trx) => Promise<number>, topeMs?: number) =>
    enTransaccion(db, async (trx) => {
      if (topeMs) await sql`select set_config('statement_timeout', ${String(topeMs)}, true)`.execute(trx);
      const { rows } = await sql<{ tomado: boolean }>`
        select pg_try_advisory_xact_lock(hashtextextended('eventos.entregas_agotadas', 0)) as tomado`.execute(trx);
      return rows[0]?.tomado ? tarea(trx) : undefined;
    });

  /** Registra un lote y dice cuántas; `undefined` si el candado estaba tomado. `topeMs`: lo que puede tardar cada consulta. */
  async function registrarAgotadas(topeMs?: number): Promise<number | undefined> {
    return deAUno(async (trx) => {
      await devolverLasPerdidas(trx);
      const agotadas: Agotada[] = [];
      for (const buscar of [internasAgotadas, externasFallidas, externasSinTrabajo]) {
        if (agotadas.length < lote) agotadas.push(...(await buscar(trx, lote - agotadas.length)));
      }
      if (!agotadas.length) return 0;
      await trx
        .insertInto("eventos.entregas_agotadas")
        .values(
          agotadas.map(({ cuando, ...agotada }) => ({
            id: nuevoId("agt"),
            ...agotada,
            primera_vez_en: cuando,
            ultima_vez_en: cuando,
          })),
        )
        // Se reenvió y volvió a fallar: espera otro pedido. `primera_vez_en` no cambia.
        .onConflict((oc) =>
          oc.columns(["evento_id", "suscriptor"]).doUpdateSet((eb) => ({
            intentos: eb.ref("excluded.intentos"),
            codigo: eb.ref("excluded.codigo"),
            ultima_vez_en: eb.ref("excluded.ultima_vez_en"),
            reenviada_en: null,
          })),
        )
        .execute();
      return agotadas.length;
    }, topeMs);
  }

  /**
   * Mientras la revisión no pudo terminar, pg-boss no borra los trabajos viejos de las dos colas: se anota su limpieza como
   * recién hecha, en la columna con que pg-boss la reparte entre workers, y le vuelve a tocar un día después. Vencer,
   * reintentar y entregar no cambian. Toma las filas en el mismo orden que pg-boss y saltea las que él tiene tomadas.
   */
  async function aplazarLaLimpieza(): Promise<void> {
    await sql`
      update pgboss.queue set maintain_on = now()
       where name in (select name from pgboss.queue
                       where name in (${COLA_INTERNA}, ${COLA_WEBHOOKS})
                         and (maintain_on is null or maintain_on < now() - interval '1 minute')
                       order by name
                         for no key update skip locked)`.execute(db);
  }

  async function atenderReenvios(): Promise<number> {
    const alguna = await db
      .selectFrom("eventos.entregas_agotadas")
      .select("id")
      .where("cerrada_en", "is", null)
      .limit(1)
      .executeTakeFirst();
    // Lo normal es que no haya ninguna.
    if (!alguna) return 0;
    await asegurarColas();
    // El cierre va primero: si el evento ya se recibió, el pedido no encola nada. El estado y el trabajo se confirman juntos.
    const atendidas = await deAUno(async (trx) => {
      await cerrarLasRecibidas(trx);
      const pedidas = await trx
        .selectFrom("eventos.entregas_agotadas as a")
        .innerJoin("eventos.outbox as o", "o.id", "a.evento_id")
        .select(["a.id", "a.suscriptor", "a.evento_id", "a.entrega_id"])
        .where("a.reenvio_pedido_en", "is not", null)
        .orderBy("o.seq")
        .orderBy("a.id")
        .limit(lote)
        .forUpdate("a")
        .skipLocked()
        .execute();
      if (!pedidas.length) return 0;

      const internos = pedidas
        .filter((p) => p.entrega_id === null)
        .map((p) => ({ suscriptor: p.suscriptor, eventoId: p.evento_id }));
      const entregas = pedidas.flatMap((p) => p.entrega_id ?? []);
      // `reencolada` es la que más exige: pasa por todos los controles de `entregar` y además sale solo si la marca de la base
      // dice `produccion`. Una `fallida` no recuerda si antes estuvo retenida, así que se le pide a todas. La que está
      // `retenida` o `pausada` ya espera por su cuenta: no se le crea otro trabajo.
      const reencoladas = entregas.length
        ? await trx
            .updateTable("eventos.entregas")
            .set({ estado: "reencolada", actualizada_en: sql<Date>`now()` })
            .where("id", "in", entregas)
            .where("estado", "in", ["fallida", "pendiente", "reencolada", "reanudada"])
            .returning(["id", "intentos"])
            .execute()
        : [];
      const intentos = new Map(reencoladas.map((e) => [e.id, e.intentos]));
      const externos = entregas.flatMap((entregaId) => {
        const intentosPrevios = intentos.get(entregaId);
        return intentosPrevios === undefined ? [] : [{ entregaId, intentosPrevios }];
      });
      await encolar(trx, internos, externos);
      await trx
        .updateTable("eventos.entregas_agotadas")
        .set({ reenvio_pedido_en: null, reenviada_en: sql<Date>`now()` })
        .where(
          "id",
          "in",
          pedidas.map((p) => p.id),
        )
        .execute();
      return pedidas.length;
    });
    return atendidas ?? 0;
  }

  return { registrarAgotadas, aplazarLaLimpieza, atenderReenvios };
}
