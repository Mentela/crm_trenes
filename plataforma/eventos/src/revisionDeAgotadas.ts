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

/** Lo que puede tardar una pasada entera, y no cada consulta: el apagado del worker espera la que está corriendo. */
const TOPE_DE_UNA_PASADA_MS = 10_000;
/** Lo que puede tardar en aplazar o devolver la limpieza de pg-boss. */
const TOPE_DE_LA_LIMPIEZA_MS = 3000;

/** Los estados de una entrega que tiene que tener un trabajo en la cola. */
const CON_TRABAJO = sql`('pendiente', 'reencolada', 'reanudada')`;

/**
 * Los estados de un trabajo vivo. Van escritos uno por uno: con `state < 'completed'` PostgreSQL no usa el índice parcial de
 * pg-boss sobre (name, state) y lee también los terminados, que son casi todos (T1-679).
 */
const VIVO = sql`state in ('created', 'retry', 'active')`;

/**
 * De la CTE `candidatas` (`suscriptor`, `id`, `dato`), las que no tienen un trabajo en `estados`. El `id` es lo que el trabajo
 * lleva en `campo`, y el `suscriptor`, nulo en las externas.
 *
 * Junta las dos listas y agrupa, en vez de cruzarlas: no hay índice por lo que lleva un trabajo, y un `not in` o un
 * `not exists` vuelven a leer los vivos por cada candidata cuando no entran en `work_mem` o las estadísticas dicen que son
 * pocos. Así los lee una vez, sean cuantos sean, y ninguna si no hay candidatas (T1-679).
 */
const sinTrabajo = (cola: string, campo: "eventoId" | "entregaId", estados: typeof VIVO) => sql`
  select suscriptor, id, min(dato) as dato
    from (select suscriptor, id, dato, false as con_trabajo from candidatas
          union all
          select data ->> 'suscriptor', data ->> ${sql.lit(campo)}, null, true from pgboss.job
           where name = ${cola} and ${estados} and exists (select from candidatas)) as juntas
   group by suscriptor, id
  having not bool_or(con_trabajo)`;

const SIN_CODIGO = "SIN_CODIGO";

/** Lo que sabe `eventos.entregas` de una entrega que no llegó: el código HTTP o que no hubo respuesta. */
const codigoDeEntrega = (codigo: number | null) => (codigo === null ? "SIN_RESPUESTA" : `HTTP ${codigo}`);

/**
 * Las internas: su trabajo falló del todo, el suscriptor no recibió el evento y no queda otro trabajo que se lo lleve. Los
 * intentos se suman a los de antes de un reenvío. No están las ya registradas, salvo que se hayan reenviado.
 */
async function internasAgotadas(trx: Trx, limite: number): Promise<Agotada[]> {
  const { rows } = await sql<Omit<Agotada, "codigo"> & { output: SalidaDeTrabajo }>`
    with candidatas as materialized (
      select distinct on (j.data ->> 'suscriptor', o.id)
             j.data ->> 'suscriptor' as suscriptor, o.id, j.id::text as dato
        from pgboss.job j
        join eventos.outbox o on o.id = j.data ->> 'eventoId'
        left join eventos.entregas_agotadas a on a.evento_id = o.id and a.suscriptor = j.data ->> 'suscriptor'
       where j.name = ${COLA_INTERNA} and j.state = 'failed' and j.data ->> 'suscriptor' is not null
         and (a.id is null or a.reenviada_en is not null)
         and not exists (select from eventos.recepciones r
                          where r.evento_id = o.id and r.suscriptor = j.data ->> 'suscriptor')
       order by j.data ->> 'suscriptor', o.id, j.completed_on desc),
    agotadas as materialized (
      ${sinTrabajo(COLA_INTERNA, "eventoId", VIVO)} order by suscriptor, id limit ${limite})
    select t.suscriptor, o.id as evento_id, null as entrega_id, o.tipo,
           coalesce(a.intentos, 0) + j.retry_count + 1 as intentos, j.completed_on as cuando, j.output
      from agotadas t
      join pgboss.job j on j.name = ${COLA_INTERNA} and j.id = t.dato::uuid
      join eventos.outbox o on o.id = t.id
      left join eventos.entregas_agotadas a on a.evento_id = o.id and a.suscriptor = t.suscriptor
     order by t.suscriptor, o.id`.execute(trx);
  return rows.map(({ output, ...fila }) => ({ ...fila, codigo: codigoDeLaSalida(output) ?? SIN_CODIGO }));
}

/**
 * Las externas que el despachador dio por `fallida`. Mientras su trabajo siga vivo no: si el proceso se corta entre que
 * guarda `fallida` y que pg-boss lo da por terminado, ese trabajo vuelve a la cola, y el de un reenvío pedido en el medio
 * saldría a la vez que él (T1-679).
 */
async function externasFallidas(trx: Trx, limite: number): Promise<Agotada[]> {
  const { rows } = await sql<Omit<Agotada, "codigo"> & { ultimo_codigo: number | null }>`
    with candidatas as materialized (
      select null::text as suscriptor, e.id, null::text as dato
        from eventos.entregas e
        left join eventos.entregas_agotadas a on a.entrega_id = e.id
       where e.estado = 'fallida' and (a.id is null or a.reenviada_en is not null)),
    agotadas as materialized (${sinTrabajo(COLA_WEBHOOKS, "entregaId", VIVO)})
    select e.suscripcion_id as suscriptor, e.evento_id, e.id as entrega_id, o.tipo, e.intentos,
           e.actualizada_en as cuando, e.ultimo_codigo
      from agotadas t
      join eventos.entregas e on e.id = t.id
      join eventos.outbox o on o.id = e.evento_id
     order by e.actualizada_en, e.id
     limit ${limite}`.execute(trx);
  return rows.map(({ ultimo_codigo, ...fila }) => ({ ...fila, codigo: codigoDeEntrega(ultimo_codigo) }));
}

/** Las externas cuyo trabajo se agotó sin que la entrega cambiara de estado, por ejemplo si la base no la dejó guardar. */
async function externasSinTrabajo(trx: Trx, limite: number): Promise<Agotada[]> {
  const { rows } = await sql<Omit<Agotada, "codigo"> & { ultimo_codigo: number | null; output: SalidaDeTrabajo }>`
    with candidatas as materialized (
      select distinct on (e.id) null::text as suscriptor, e.id, j.id::text as dato
        from pgboss.job j
        join eventos.entregas e on e.id = j.data ->> 'entregaId'
        left join eventos.entregas_agotadas a on a.entrega_id = e.id
       where j.name = ${COLA_WEBHOOKS} and j.state = 'failed' and e.estado in ${CON_TRABAJO}
         and (a.id is null or a.reenviada_en is not null)
       order by e.id, j.completed_on desc),
    agotadas as materialized (
      ${sinTrabajo(COLA_WEBHOOKS, "entregaId", VIVO)} order by id limit ${limite})
    select e.suscripcion_id as suscriptor, e.evento_id, e.id as entrega_id, o.tipo,
           greatest(e.intentos, j.retry_count + 1) as intentos, j.completed_on as cuando, e.ultimo_codigo, j.output
      from agotadas t
      join pgboss.job j on j.name = ${COLA_WEBHOOKS} and j.id = t.dato::uuid
      join eventos.entregas e on e.id = t.id
      join eventos.outbox o on o.id = e.evento_id
     order by e.id`.execute(trx);
  return rows.map(({ ultimo_codigo, output, ...fila }) => ({
    ...fila,
    codigo: codigoDeLaSalida(output) ?? codigoDeEntrega(ultimo_codigo),
  }));
}

/**
 * Una reenviada cuyo trabajo ya no está, ni siquiera fallido, vuelve a quedar agotada: si no, no se podría pedir de nuevo.
 * Pasa si alguien reinstala el esquema de pg-boss (SPEC.md) o si el trabajo esperó más de lo que pg-boss lo conserva.
 */
const PERDIDA = sql`reenviada_en = null, ultima_vez_en = now(), codigo = 'TRABAJO_PERDIDO'`;
/** Uno fallido no se perdió: lo registran las consultas de arriba, con su código. */
const QUEDA = sql`state in ('created', 'retry', 'active', 'failed')`;

async function devolverInternasPerdidas(trx: Trx): Promise<void> {
  await sql`
    with candidatas as materialized (
      select a.suscriptor, a.evento_id as id, null::text as dato
        from eventos.entregas_agotadas a
       where a.reenviada_en is not null and a.entrega_id is null
         and not exists (select from eventos.recepciones r where r.evento_id = a.evento_id and r.suscriptor = a.suscriptor)),
    perdidas as materialized (${sinTrabajo(COLA_INTERNA, "eventoId", QUEDA)})
    update eventos.entregas_agotadas a set ${PERDIDA}
      from perdidas p
     where a.evento_id = p.id and a.suscriptor = p.suscriptor`.execute(trx);
}

async function devolverExternasPerdidas(trx: Trx): Promise<void> {
  await sql`
    with candidatas as materialized (
      select null::text as suscriptor, a.entrega_id as id, null::text as dato
        from eventos.entregas_agotadas a
        join eventos.entregas e on e.id = a.entrega_id
       where a.reenviada_en is not null and e.estado in ${CON_TRABAJO}),
    perdidas as materialized (${sinTrabajo(COLA_WEBHOOKS, "entregaId", QUEDA)})
    update eventos.entregas_agotadas a set ${PERDIDA}
      from perdidas p
     where a.entrega_id = p.id`.execute(trx);
}

type Pedida = Pick<TablasDeEventos["eventos.entregas_agotadas"], "suscriptor" | "evento_id" | "entrega_id"> & {
  id: string;
};

/**
 * Las que se pidió reenviar. Con un trabajo vivo el pedido espera a que termine: dos podrían enviar a la vez, y el que está
 * enviando no se puede cancelar. En la base puede haber una registrada antes de T1-679, y a un trabajo fallido se lo puede
 * reintentar a mano. Una interna no espera: `eventos.recepciones` no la deja procesar dos veces.
 */
async function pedidasSinTrabajo(trx: Trx, limite: number): Promise<Pedida[]> {
  const { rows } = await sql<Pedida>`
    with candidatas as materialized (
      select null::text as suscriptor, coalesce(entrega_id, id) as id, id as dato
        from eventos.entregas_agotadas where reenvio_pedido_en is not null),
    listas as materialized (${sinTrabajo(COLA_WEBHOOKS, "entregaId", VIVO)})
    select a.id, a.suscriptor, a.evento_id, a.entrega_id
      from listas t
      join eventos.entregas_agotadas a on a.id = t.dato
      join eventos.outbox o on o.id = a.evento_id
     order by o.seq, a.id
     limit ${limite}
       for update of a skip locked`.execute(trx);
  return rows;
}

const CIERRE = { reenvio_pedido_en: null, reenviada_en: null, cerrada_en: sql<Date>`now()` };

/** Las que ya se recibieron dejan de estar pendientes. */
async function cerrarLasRecibidas(trx: Trx): Promise<void> {
  await trx
    .updateTable("eventos.entregas_agotadas as a")
    .set({ ...CIERRE, cierre: "recibida" })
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
}

/** Y también las que no pueden salir nunca. */
async function cerrarLasNoRealizadas(trx: Trx): Promise<void> {
  await trx
    .updateTable("eventos.entregas_agotadas as a")
    .set({ ...CIERRE, cierre: "no_realizada" })
    .where("a.cerrada_en", "is", null)
    .where("a.entrega_id", "in", (eb) =>
      eb.selectFrom("eventos.entregas").select("id").where("estado", "=", "no_realizada"),
    )
    .execute();
}

export function crearRevisionDeAgotadas({ db, lote, asegurarColas, encolar }: Opciones) {
  /**
   * Corre `tarea` en una transacción que no pasa de `limite`, en el reloj de `performance.now()`. `statement_timeout` es por
   * consulta, así que antes de cada una hay que llamar a `acotar`, que lo baja a lo que queda; cuenta también lo que se esperó
   * por una conexión.
   */
  function conTope<T>(limite: number, tarea: (trx: Trx, acotar: () => Promise<unknown>) => Promise<T>): Promise<T> {
    return enTransaccion(db, async (trx) => {
      const acotar = () => {
        const queda = String(Math.max(1, Math.ceil(limite - performance.now())));
        return sql`select set_config('statement_timeout', ${queda}, true)`.execute(trx);
      };
      await acotar();
      return tarea(trx, acotar);
    });
  }

  /**
   * Un worker por vez: lo que se lee después de tomar el candado ya cuenta lo que confirmó el otro, y ninguno decide con una
   * foto vieja. Si está tomado devuelve `undefined`, que no es lo mismo que 0: no se miró nada. Lo puede tener la otra
   * tarea (registrar y reenviar lo comparten), así que quien llama tiene que volver a probar.
   */
  const deAUno = (tarea: (trx: Trx, acotar: () => Promise<unknown>) => Promise<number>, limite: number) =>
    conTope(limite, async (trx, acotar) => {
      const { rows } = await sql<{ tomado: boolean }>`
        select pg_try_advisory_xact_lock(hashtextextended('eventos.entregas_agotadas', 0)) as tomado`.execute(trx);
      return rows[0]?.tomado ? tarea(trx, acotar) : undefined;
    });

  /** Registra un lote y dice cuántas; `undefined` si el candado estaba tomado. `topeMs`: lo que puede tardar en total. */
  async function registrarAgotadas(topeMs = TOPE_DE_UNA_PASADA_MS): Promise<number | undefined> {
    return deAUno(async (trx, acotar) => {
      for (const devolver of [devolverInternasPerdidas, devolverExternasPerdidas]) {
        await acotar();
        await devolver(trx);
      }
      const agotadas: Agotada[] = [];
      for (const buscar of [internasAgotadas, externasFallidas, externasSinTrabajo]) {
        if (agotadas.length >= lote) break;
        await acotar();
        agotadas.push(...(await buscar(trx, lote - agotadas.length)));
      }
      if (!agotadas.length) return 0;
      await acotar();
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
    }, performance.now() + topeMs);
  }

  /** Las colas cuya limpieza aplazó este proceso, con lo que anotó en cada una. */
  const aplazadas = new Map<string, string>();

  /**
   * Hasta que la revisión termine, pg-boss no borra los trabajos viejos de las dos colas: se anota su limpieza como recién
   * hecha, en la columna con que pg-boss la reparte entre workers, y le vuelve a tocar un día después. Vencer, reintentar y
   * entregar no cambian. Toma las filas en el mismo orden que pg-boss y saltea las que él tiene tomadas.
   */
  async function aplazarLaLimpieza(): Promise<void> {
    const { rows } = await conTope(performance.now() + TOPE_DE_LA_LIMPIEZA_MS, (trx) =>
      sql<{ name: string; anotado: string }>`
        update pgboss.queue set maintain_on = now()
         where name in (select name from pgboss.queue
                         where name in (${COLA_INTERNA}, ${COLA_WEBHOOKS})
                           and (maintain_on is null or maintain_on < now() - interval '1 minute')
                         order by name
                           for no key update skip locked)
        returning name, maintain_on::text as anotado`.execute(trx),
    );
    for (const { name, anotado } of rows) aplazadas.set(name, anotado);
  }

  /**
   * Con la revisión completa, la limpieza que aplazó este proceso vuelve a tocar enseguida: si no, un worker que se reinicia
   * todos los días no dejaría borrar nunca. La que anotó otro, o pg-boss, no se toca.
   */
  async function devolverLaLimpieza(): Promise<void> {
    if (!aplazadas.size) return;
    const [colas, anotados] = [[...aplazadas.keys()], [...aplazadas.values()]];
    await conTope(performance.now() + TOPE_DE_LA_LIMPIEZA_MS, (trx) =>
      sql`
        update pgboss.queue set maintain_on = null
         where name in (select q.name from pgboss.queue q
                          join unnest(${colas}::text[], ${anotados}::timestamptz[]) as a (name, anotado)
                            on a.name = q.name and a.anotado = q.maintain_on
                         order by q.name
                           for no key update of q skip locked)`.execute(trx),
    );
    aplazadas.clear();
  }

  async function atenderReenvios(): Promise<number> {
    // Uno solo para las dos transacciones. `asegurarColas` es de pg-boss y no se puede cortar, pero en el worker ya está hecha:
    // la espera `iniciar`.
    const limite = performance.now() + TOPE_DE_UNA_PASADA_MS;
    const alguna = await conTope(limite, (trx) =>
      trx
        .selectFrom("eventos.entregas_agotadas")
        .select("id")
        .where("cerrada_en", "is", null)
        .limit(1)
        .executeTakeFirst(),
    );
    // Lo normal es que no haya ninguna.
    if (!alguna) return 0;
    await asegurarColas();
    // El cierre va primero: si el evento ya se recibió, el pedido no encola nada. El estado y el trabajo se confirman juntos.
    const atendidas = await deAUno(async (trx, acotar) => {
      for (const cerrar of [cerrarLasRecibidas, cerrarLasNoRealizadas]) {
        await acotar();
        await cerrar(trx);
      }
      await acotar();
      const pedidas = await pedidasSinTrabajo(trx, lote);
      if (!pedidas.length) return 0;

      const internos = pedidas
        .filter((p) => p.entrega_id === null)
        .map((p) => ({ suscriptor: p.suscriptor, eventoId: p.evento_id }));
      const entregas = pedidas.flatMap((p) => p.entrega_id ?? []);
      await acotar();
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
      await acotar();
      await encolar(trx, internos, []);
      await acotar();
      await encolar(trx, [], externos);
      await acotar();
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
    }, limite);
    return atendidas ?? 0;
  }

  return { registrarAgotadas, aplazarLaLimpieza, devolverLaLimpieza, atenderReenvios };
}
