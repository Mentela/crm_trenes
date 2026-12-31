// Entregas que agotaron sus intentos, para quien opera (T1-656; REQ-PLA-004; ADR 0003): listarlas y pedir que una se
// reenvíe. Anda como crm_app, que no llega a pg-boss: el pedido queda en la fila y lo encola el worker
// (revisionDeAgotadas.ts). Nada de acá lleva los datos del evento ni el mensaje del error (Ley 25.326, art. 9).
import { type Kysely, type Selectable, sql, type Transaction } from "@crm/db";
import { noEncontrado } from "@crm/nucleo";
import type { TablasDeEventos } from "./tablas.ts";

type Db<Esquema> = Kysely<Esquema> | Transaction<Esquema>;
const comoEventos = <Esquema>(db: Db<Esquema>) => db as unknown as Kysely<TablasDeEventos>;

/**
 * - `agotada`: nadie pidió reenviarla.
 * - `pedida`: se pidió, y el worker todavía no la encoló.
 * - `reenviada`: volvió a la cola. Si agota otra vez los intentos, vuelve a `agotada`.
 * - `recibida`: el destinatario ya tiene el evento. Final.
 * - `no_realizada`: una externa que no puede salir (la base es de pruebas o el evento no es externo). Final.
 */
export type SituacionDeAgotada = "agotada" | "pedida" | "reenviada" | "recibida" | "no_realizada";

export type EntregaAgotada = {
  id: string;
  clase: "interna" | "externa";
  /** El suscriptor interno (`<modulo>.<proposito>`) o el id de la suscripción externa. */
  suscriptor: string;
  eventoId: string;
  tipo: string;
  /** El id de `eventos.entregas`, que el receptor recibe en `x-crm-entrega`. Solo en una externa. */
  entregaId: string | null;
  /** Todos los que hubo, sumando los de cada reenvío. */
  intentos: number;
  /** La clase y el código del último error, por ejemplo `DatabaseError 55P03` o `HTTP 500`. */
  codigo: string;
  primeraVez: Date;
  ultimaVez: Date;
  situacion: SituacionDeAgotada;
  /** `true` mientras el destinatario no haya recibido el evento y pueda recibirlo. */
  pendiente: boolean;
};

const COLUMNAS = [
  "id",
  "suscriptor",
  "evento_id",
  "entrega_id",
  "tipo",
  "intentos",
  "codigo",
  "primera_vez_en",
  "ultima_vez_en",
  "reenvio_pedido_en",
  "reenviada_en",
  "cerrada_en",
  "cierre",
] as const;

type Fila = Selectable<TablasDeEventos["eventos.entregas_agotadas"]>;

const situacionDe = (f: Fila): SituacionDeAgotada =>
  f.cierre ?? (f.reenviada_en ? "reenviada" : f.reenvio_pedido_en ? "pedida" : "agotada");

const deLaFila = (f: Fila): EntregaAgotada => ({
  id: f.id,
  clase: f.entrega_id === null ? "interna" : "externa",
  suscriptor: f.suscriptor,
  eventoId: f.evento_id,
  tipo: f.tipo,
  entregaId: f.entrega_id,
  intentos: f.intentos,
  codigo: f.codigo,
  primeraVez: f.primera_vez_en,
  ultimaVez: f.ultima_vez_en,
  situacion: situacionDe(f),
  pendiente: f.cerrada_en === null,
});

export type FiltroDeAgotadas = {
  /** También las `recibida` y `no_realizada`. Por defecto, solo las pendientes. */
  conLasCerradas?: boolean;
  suscriptor?: string;
  /** De 1 a 500. Por defecto, 100. */
  limite?: number;
  /** El `id` de la última de la página anterior. Si no existe, la página sale vacía. */
  despuesDe?: string;
};

const LIMITE_MAXIMO = 500;

/** Una página de entregas agotadas, desde la que espera hace más tiempo. */
export async function listarAgotadas<Esquema>(
  db: Db<Esquema>,
  { conLasCerradas = false, suscriptor, limite = 100, despuesDe }: FiltroDeAgotadas = {},
): Promise<EntregaAgotada[]> {
  if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_MAXIMO) {
    throw new RangeError(`El límite va de 1 a ${LIMITE_MAXIMO}`);
  }
  let consulta = comoEventos(db)
    .selectFrom("eventos.entregas_agotadas")
    .select(COLUMNAS)
    .orderBy("primera_vez_en")
    .orderBy("id")
    .limit(limite);
  if (!conLasCerradas) consulta = consulta.where("cerrada_en", "is", null);
  if (suscriptor !== undefined) consulta = consulta.where("suscriptor", "=", suscriptor);
  if (despuesDe !== undefined) {
    // Se compara en la base: un `Date` pierde los microsegundos y podría repetir o saltear una fila.
    consulta = consulta.where(
      sql<boolean>`(primera_vez_en, id) > (select primera_vez_en, id from eventos.entregas_agotadas where id = ${despuesDe})`,
    );
  }
  return (await consulta.execute()).map(deLaFila);
}

export type PendientesDeUnSuscriptor = {
  suscriptor: string;
  clase: EntregaAgotada["clase"];
  cantidad: number;
  /** Desde cuándo espera la más vieja. */
  desde: Date;
  /** Sin repetir y en orden alfabético. */
  tipos: string[];
  codigos: string[];
};

/** Las pendientes, una fila por suscriptor y en orden alfabético: para avisar una sola vez por cada uno (T1-657). */
export async function pendientesPorSuscriptor<Esquema>(db: Db<Esquema>): Promise<PendientesDeUnSuscriptor[]> {
  const { rows } = await sql<PendientesDeUnSuscriptor>`
    select suscriptor,
           case when min(entrega_id) is null then 'interna' else 'externa' end as clase,
           count(*)::int as cantidad,
           min(primera_vez_en) as desde,
           array_agg(distinct tipo order by tipo) as tipos,
           array_agg(distinct codigo order by codigo) as codigos
      from eventos.entregas_agotadas
     where cerrada_en is null
     group by suscriptor
     order by suscriptor`.execute(comoEventos(db));
  return rows;
}

export type PedidoDeReenvio = {
  /** `pedida`: la pidió esta llamada. En los demás casos no cambió nada y no se auditó. */
  resultado: "pedida" | "ya-pedida" | "ya-reenviada" | "ya-recibida" | "no-realizada";
  entrega: EntregaAgotada;
};

const SIN_CAMBIO: Record<Exclude<SituacionDeAgotada, "agotada">, PedidoDeReenvio["resultado"]> = {
  pedida: "ya-pedida",
  reenviada: "ya-reenviada",
  recibida: "ya-recibida",
  no_realizada: "no-realizada",
};

/**
 * Pide que una entrega agotada se vuelva a encolar, dentro de la transacción de quien llama. Es idempotente: de dos
 * pedidos, también a la vez, uno la pide y el otro contesta `ya-pedida`. El worker la encola cuando la transacción
 * confirma.
 *
 * `auditar` deja quién lo pidió y corre en esa misma transacción, solo si el pedido cambió algo; si falla, no se pide
 * nada. Es obligatorio para que nadie pueda reenviar sin que quede registrado (técnico 9.1.4). Quien llama controla
 * antes el permiso.
 */
export async function pedirReenvio<Esquema>(
  trx: Transaction<Esquema> | Kysely<Esquema>,
  id: string,
  auditar: (entrega: EntregaAgotada) => Promise<unknown>,
): Promise<PedidoDeReenvio> {
  if (!trx.isTransaction) {
    throw new Error("pedirReenvio() va dentro de la transacción del caso de uso (usá enTransaccion de @crm/db)");
  }
  const db = comoEventos(trx);
  // Un pedido simultáneo espera acá y, cuando el primero confirma, ya no encuentra la fila.
  const pedida = await db
    .updateTable("eventos.entregas_agotadas")
    .set({ reenvio_pedido_en: sql<Date>`now()` })
    .where("id", "=", id)
    .where("reenvio_pedido_en", "is", null)
    .where("reenviada_en", "is", null)
    .where("cerrada_en", "is", null)
    .returning(COLUMNAS)
    .executeTakeFirst();
  if (pedida) {
    const entrega = deLaFila(pedida);
    await auditar(entrega);
    return { resultado: "pedida", entrega };
  }
  const fila = await db
    .selectFrom("eventos.entregas_agotadas")
    .select(COLUMNAS)
    .where("id", "=", id)
    .executeTakeFirst();
  if (!fila) throw noEncontrado("Entrega agotada", id);
  const entrega = deLaFila(fila);
  // Volvió a agotarse entre las dos sentencias: el pedido anterior ya se atendió, y para otro hay que volver a pedirlo.
  if (entrega.situacion === "agotada") return { resultado: "ya-reenviada", entrega };
  return { resultado: SIN_CAMBIO[entrega.situacion], entrega };
}
