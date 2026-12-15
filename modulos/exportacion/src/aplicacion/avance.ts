// Avance del pedido de exportación completa por el trabajo de `apps/worker` (T1-149; REQ-PLA-011; técnico 9.2.6;
// ADR 0015 y 0016). El trabajo exporta con `crm_exportacion` y sube el archivo con el almacén de T1-125, pero el pedido
// lo avanza solo por acá, con `crm_app`: nunca escribe la tabla directo.
//
// - Cada caso de uso recibe la base del llamador (una `Kysely` o una transacción abierta) y corre en una transacción
//   que audita: si recibe una transacción, usa esa, y si el llamador revierte, el avance y su auditoría también.
// - Las transiciones son las de `dominio/pedido.ts` (las mismas del trigger `pedido_sin_retroceso`): fallido solo desde
//   aprobado o en curso; el trabajo no falla un pedido ya entregado.
// - `marcarVencido` es idempotente: un `update` condicional por estado y por vencimiento, que audita solo si cambió una
//   fila. Lo llaman la tarea programada `exportacion.vencer-pedidos` (worker.ts) y la descarga (descarga.ts).
// - `fallarPedidoSinTerminar` también (T1-222): pasa a `fallido` un pedido `en-curso` cuyo último intento superó el
//   tiempo máximo, por un `update` condicional sobre el intento que leyó el barrido. El barrido antes pregunta por el
//   puerto `TrabajosDeExportacion` si el trabajo del pedido sigue en la cola (T1-263).
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeExportacion } from "../db/esquema.ts";
import {
  algunTrabajoVivo,
  type EntradaDeArchivoListo,
  type EstadoDelTrabajo,
  MOTIVO_EN_CURSO_SIN_TERMINAR,
  motivoParaNoExportar,
  PedidoNoExportable,
  TIEMPO_MAXIMO_EN_CURSO_MS,
  validarArchivoListo,
  validarMotivoDeFalla,
  validarTiempoMaximoEnCurso,
} from "../dominio/avance.ts";
import { type EstadoDelPedido, validarTransicion } from "../dominio/pedido.ts";
import { enCursoEnOrden, fallidoEnOrden, listoEnOrden, vencidoEnOrden } from "./fechas.ts";

/** La base que pasa el llamador (`apps/worker`, con `crm_app`): una `Kysely` o una transacción ya abierta. */
export type BaseDelPedido = Kysely<TablasDeExportacion> | Transaction<TablasDeExportacion>;

/** El reloj (inyectable en los tests) y quién queda en la auditoría (por omisión, el trabajo de exportación). */
export type OpcionesDelAvance = { reloj?: Reloj; actor?: string };

/** Quién avanza el pedido cuando lo hace el trabajo `exportacion.completa` de `apps/worker` (T1-126). */
export const ACTOR_DEL_TRABAJO = "sistema:exportacion.completa";

/** Lo que el trabajo necesita del pedido para exportar. */
export type PedidoParaExportar = {
  id: string;
  empresaId: string;
  alcance: "completa";
  incluyeReservados: boolean;
  estado: EstadoDelPedido;
  pedidoPor: string;
  resueltoPor: string | null;
  intentos: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIPO = "Pedido de exportación";

export const recursoDeAuditoria = (id: string) => `exportacion.pedido/${id}`;

const actorDe = (opciones: OpcionesDelAvance) => opciones.actor ?? ACTOR_DEL_TRABAJO;
const ahoraDe = (opciones: OpcionesDelAvance) => (opciones.reloj ?? relojDelSistema).ahora();

/** El pedido por id, bloqueado hasta el commit (dos avances del mismo pedido se ordenan), o 404. */
async function bloquear(trx: Transaction<TablasDeExportacion>, id: string) {
  if (!UUID.test(id)) throw noEncontrado(TIPO, id);
  const fila = await trx
    .selectFrom("exportacion.pedidos")
    .select(["id", "empresa_id", "alcance", "incluye_reservados", "estado", "pedido_por", "resuelto_por", "intentos"])
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  return fila;
}

type FilaBloqueada = Awaited<ReturnType<typeof bloquear>>;

const paraExportar = (fila: FilaBloqueada): PedidoParaExportar => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  alcance: fila.alcance,
  incluyeReservados: fila.incluye_reservados,
  estado: fila.estado,
  pedidoPor: fila.pedido_por,
  resueltoPor: fila.resuelto_por,
  intentos: fila.intentos,
});

/**
 * Técnico 9.2.6 y cuatro ojos: el trabajo carga el pedido y lo exporta solo si está `aprobado` (o `en-curso`, si es un
 * reintento) y lo resolvió otra persona. Si no, lanza `PedidoNoExportable` con el motivo, que queda en la auditoría
 * (con una `Kysely`, el registro se confirma antes de lanzar; con una transacción, lo confirma el llamador).
 */
export async function cargarPedidoParaExportar(
  db: BaseDelPedido,
  pedidoId: string,
  opciones: OpcionesDelAvance = {},
): Promise<PedidoParaExportar> {
  const resultado = await enTransaccion(db, async (trx) => {
    const fila = await bloquear(trx, pedidoId);
    const pedido = paraExportar(fila);
    const motivo = motivoParaNoExportar(pedido);
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(opciones),
      accion: motivo === null ? "cargar-para-exportar" : "no-exportar",
      recurso: recursoDeAuditoria(fila.id),
      despues: {
        pedidoId: fila.id,
        empresaId: fila.empresa_id,
        estado: fila.estado,
        ...(motivo === null ? { intentos: fila.intentos } : { motivo }),
      },
    });
    return { pedido, motivo };
  });
  if (resultado.motivo !== null) throw new PedidoNoExportable(pedidoId, resultado.motivo);
  return resultado.pedido;
}

/**
 * El trabajo empieza (o reintenta): `aprobado` → `en-curso`, o `en-curso` → `en-curso`, sumando un intento. La fecha del
 * último intento no retrocede aunque el reloj del llamador esté atrasado (el trigger lo exige) ni queda antes de la
 * resolución (0005, T1-184: `orden_en_curso_tras_resolucion`): la aprobación la escribe con el `now()` de la base y el
 * reloj del worker puede ir atrás (T1-270). Ver `fechas.ts`.
 */
export async function marcarEnCurso(
  db: BaseDelPedido,
  pedidoId: string,
  opciones: OpcionesDelAvance = {},
): Promise<PedidoParaExportar> {
  const ahora = ahoraDe(opciones);
  return enTransaccion(db, async (trx) => {
    const fila = await bloquear(trx, pedidoId);
    validarTransicion(fila.estado, "en-curso");
    const intentos = fila.intentos + 1;
    await trx
      .updateTable("exportacion.pedidos")
      // 0005 (T1-184) y trigger de la 0003: max(ahora, en_curso_en anterior, resuelto_en) (T1-270).
      .set({ estado: "en-curso", intentos, en_curso_en: enCursoEnOrden(ahora) })
      .where("id", "=", fila.id)
      .execute();
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(opciones),
      accion: "iniciar",
      recurso: recursoDeAuditoria(fila.id),
      antes: { estado: fila.estado, intentos: fila.intentos },
      despues: { pedidoId: fila.id, empresaId: fila.empresa_id, estado: "en-curso", intentos },
    });
    return { ...paraExportar(fila), estado: "en-curso", intentos };
  });
}

/**
 * El archivo quedó en el almacén: `en-curso` → `listo` con la clave, la versión, el manifiesto y `venceEl`, la fecha en
 * que vence el archivo, que el trabajo calcula con el vencimiento del almacén de T1-125 (ADR 0016).
 */
export async function marcarListo(
  db: BaseDelPedido,
  pedidoId: string,
  entrada: EntradaDeArchivoListo,
  opciones: OpcionesDelAvance = {},
): Promise<void> {
  const ahora = ahoraDe(opciones);
  const archivo = validarArchivoListo(entrada, ahora);
  await enTransaccion(db, async (trx) => {
    const fila = await bloquear(trx, pedidoId);
    validarTransicion(fila.estado, "listo");
    await trx
      .updateTable("exportacion.pedidos")
      .set({
        estado: "listo",
        clave: archivo.clave,
        version: archivo.version,
        vence_el: archivo.venceEl,
        manifiesto: JSON.stringify(archivo.manifiesto),
        // 0005 (T1-184), `orden_listo_tras_en_curso`: no antes del último intento aunque el reloj vaya atrás (T1-270).
        listo_en: listoEnOrden(ahora),
      })
      .where("id", "=", fila.id)
      .execute();
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(opciones),
      accion: "entregar",
      recurso: recursoDeAuditoria(fila.id),
      antes: { estado: fila.estado },
      despues: {
        pedidoId: fila.id,
        empresaId: fila.empresa_id,
        estado: "listo",
        clave: archivo.clave,
        version: archivo.version,
        venceEl: archivo.venceEl.toISOString(),
      },
    });
  });
}

/**
 * El trabajo falló: `aprobado` o `en-curso` → `fallido`, con su motivo (obligatorio). Un pedido sin aprobar,
 * rechazado, listo o vencido no cambia: 409 `transicion-invalida` (el trabajo lo deja en el log, sin reintentar).
 */
export async function marcarFallido(
  db: BaseDelPedido,
  pedidoId: string,
  motivo: unknown,
  opciones: OpcionesDelAvance = {},
): Promise<void> {
  const ahora = ahoraDe(opciones);
  const motivoDeFalla = validarMotivoDeFalla(motivo);
  await enTransaccion(db, async (trx) => {
    const fila = await bloquear(trx, pedidoId);
    validarTransicion(fila.estado, "fallido");
    await trx
      .updateTable("exportacion.pedidos")
      // 0005 (T1-184), `orden_fallido_tras_lo_anterior`: no antes del estado del que viene (T1-270).
      .set({ estado: "fallido", motivo_de_falla: motivoDeFalla, fallido_en: fallidoEnOrden(ahora) })
      .where("id", "=", fila.id)
      .execute();
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(opciones),
      accion: "fallar",
      recurso: recursoDeAuditoria(fila.id),
      antes: { estado: fila.estado },
      despues: { pedidoId: fila.id, empresaId: fila.empresa_id, estado: "fallido", motivoDeFalla },
    });
  });
}

/**
 * El archivo venció: `listo` → `vencido` si `vence_el <= ahora` (en instante, no por día). Idempotente: el `update` es
 * condicional por estado y vencimiento, y audita solo si cambió la fila. Si otro ya lo venció, o todavía no vence,
 * termina sin error y sin auditar. Devuelve si lo venció.
 */
export async function marcarVencido(
  db: BaseDelPedido,
  pedidoId: string,
  opciones: OpcionesDelAvance = {},
): Promise<boolean> {
  if (!UUID.test(pedidoId)) return false;
  const ahora = ahoraDe(opciones);
  return enTransaccion(db, async (trx) => {
    const vencido = await trx
      .updateTable("exportacion.pedidos")
      // 0005 (T1-184), `orden_vencido_tras_listo`: no antes de listo_en aunque el reloj vaya atrás (T1-270).
      .set({ estado: "vencido", vencido_en: vencidoEnOrden(ahora) })
      .where("id", "=", pedidoId)
      .where("estado", "=", "listo")
      .where("vence_el", "<=", ahora)
      .returning(["id", "empresa_id", "vence_el"])
      .executeTakeFirst();
    if (!vencido) return false;
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(opciones),
      accion: "vencer",
      recurso: recursoDeAuditoria(vencido.id),
      antes: { estado: "listo" },
      despues: {
        pedidoId: vencido.id,
        empresaId: vencido.empresa_id,
        estado: "vencido",
        venceEl: vencido.vence_el?.toISOString() ?? null,
      },
    });
    return true;
  });
}

/** Quién vence los pedidos en el barrido diario. */
export const ACTOR_DEL_VENCIMIENTO = "sistema:exportacion.vencer-pedidos";

const LOTE_DEL_BARRIDO = 100;

/**
 * Barrido de `exportacion.vencer-pedidos`: los pedidos `listo` con `vence_el <= ahora`, cada uno en su transacción
 * auditada (`marcarVencido`), para que un pedido vencido no quede `listo` aunque nadie lo descargue. Devuelve cuántos
 * venció. Correrlo dos veces da lo mismo.
 */
export async function vencerPedidos(
  db: Kysely<TablasDeExportacion>,
  opciones: { reloj?: Reloj; senal?: AbortSignal } = {},
): Promise<number> {
  const ahora = (opciones.reloj ?? relojDelSistema).ahora();
  const reloj: Reloj = { ahora: () => ahora };
  let vencidos = 0;
  let despuesDe: string | null = null;
  for (;;) {
    if (opciones.senal?.aborted) break;
    let consulta = db
      .selectFrom("exportacion.pedidos")
      .select("id")
      .where("estado", "=", "listo")
      .where("vence_el", "<=", ahora)
      .orderBy("id")
      .limit(LOTE_DEL_BARRIDO);
    if (despuesDe !== null) consulta = consulta.where("id", ">", despuesDe);
    const lote = await consulta.execute();
    for (const { id } of lote) {
      if (opciones.senal?.aborted) break;
      if (await marcarVencido(db, id, { reloj, actor: ACTOR_DEL_VENCIMIENTO })) vencidos++;
    }
    if (lote.length < LOTE_DEL_BARRIDO) break;
    despuesDe = lote.at(-1)?.id ?? null;
  }
  return vencidos;
}

/** El intento en curso que leyó el barrido: si un reintento lo retomó, `intentos` y `en_curso_en` ya no son estos. */
export type IntentoLeido = { intentos: number; enCursoEn: Date };

/** Opciones del barrido de pedidos en curso: el tiempo máximo desde el último intento (por omisión, 24 h). */
export type OpcionesDelTiempoMaximo = { tiempoMaximoMs?: number };

const limiteDelIntento = (ahora: Date, opciones: OpcionesDelTiempoMaximo) =>
  new Date(ahora.getTime() - validarTiempoMaximoEnCurso(opciones.tiempoMaximoMs ?? TIEMPO_MAXIMO_EN_CURSO_MS));

/**
 * Técnico 9.2.6 y ADR 0016 (T1-222): si el proceso del worker muere en el último intento, ningún manejador pasa el
 * pedido a `fallido` y queda `en-curso` para siempre. Esto lo pasa a `fallido` con `MOTIVO_EN_CURSO_SIN_TERMINAR` si su
 * último intento (`en_curso_en`) es anterior a `ahora - tiempoMaximo`, en su transacción auditada.
 *
 * El `update` es condicional sobre `estado = 'en-curso'` y el intento leído (`intentos` y `en_curso_en`, que
 * `marcarEnCurso` cambia en cada reintento): si un reintento lo retomó o lo terminó entre la lectura y el update, no se
 * toca y no se audita. `en_curso_en` se compara truncado a milisegundos, la precisión de la `Date` leída. Devuelve si
 * lo pasó a `fallido`. Si el trabajo termina después, `marcarListo` falla (ya está `fallido`) y el worker borra la
 * copia subida (T1-126).
 */
export async function fallarPedidoSinTerminar(
  db: BaseDelPedido,
  pedidoId: string,
  leido: IntentoLeido,
  opciones: OpcionesDelAvance & OpcionesDelTiempoMaximo = {},
): Promise<boolean> {
  const ahora = ahoraDe(opciones);
  const limite = limiteDelIntento(ahora, opciones);
  if (!UUID.test(pedidoId)) return false;
  return enTransaccion(db, async (trx) => {
    const fallido = await trx
      .updateTable("exportacion.pedidos")
      // en_curso_en < limite <= ahora, pero se escribe igual que en `marcarFallido` (0005, T1-184; T1-270).
      .set({ estado: "fallido", motivo_de_falla: MOTIVO_EN_CURSO_SIN_TERMINAR, fallido_en: fallidoEnOrden(ahora) })
      .where("id", "=", pedidoId)
      .where("estado", "=", "en-curso")
      .where("intentos", "=", leido.intentos)
      .where(sql<Date>`date_trunc('milliseconds', en_curso_en)`, "=", leido.enCursoEn)
      .where("en_curso_en", "<", limite)
      .returning(["id", "empresa_id", "intentos", "en_curso_en"])
      .executeTakeFirst();
    if (!fallido) return false;
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(opciones),
      accion: "fallar",
      recurso: recursoDeAuditoria(fallido.id),
      antes: {
        estado: "en-curso",
        intentos: fallido.intentos,
        enCursoEn: fallido.en_curso_en?.toISOString() ?? null,
      },
      despues: {
        pedidoId: fallido.id,
        empresaId: fallido.empresa_id,
        estado: "fallido",
        motivoDeFalla: MOTIVO_EN_CURSO_SIN_TERMINAR,
      },
    });
    return true;
  });
}

/**
 * Puerto (ADR 0009 §2: el módulo lo define y la composición lo implementa; T1-263): los estados de **todos** los
 * trabajos `exportacion.completa` (`TRABAJO_DE_EXPORTACION_COMPLETA`) con `singletonKey` igual al pedido, en una lista
 * (vacía si no hay ninguno). Puede haber más de uno: la política `exclusive` solo impide dos vivos a la vez, y un
 * trabajo terminado convive con uno nuevo del mismo pedido. El módulo no lee el esquema `pgboss`: el adaptador con
 * pg-boss (`findJobs`) es de `apps/worker` (T1-267).
 */
export type TrabajosDeExportacion = {
  estadosDelPedido(pedidoId: string): Promise<readonly EstadoDelTrabajo[]>;
};

/**
 * Puerto **transitorio** que responde siempre «sin trabajo» (la lista vacía): el comportamiento de antes de T1-263. Lo
 * usa `tareas` (worker.ts) para que `apps/worker` siga armando la tarea sin cambios hasta T1-267, que lo reemplaza en la
 * composición por el adaptador de pg-boss. Mientras la composición lo use, el barrido sigue sin protección frente a la
 * espera en cola: puede pasar a `fallido` un pedido al que le quedaba un reintento detrás de otros trabajos.
 */
export const SIN_TRABAJOS_EN_LA_COLA: TrabajosDeExportacion = Object.freeze({
  estadosDelPedido: async () => [],
});

/**
 * La tarea y el barrido no se arman sin el puerto (T1-263): sin él, fallarían pedidos con su trabajo todavía en la
 * cola. `SIN_TRABAJOS_EN_LA_COLA` se pasa explícito.
 */
export function validarTrabajosDeExportacion(trabajos: unknown): TrabajosDeExportacion {
  const puerto = trabajos as Partial<TrabajosDeExportacion> | null | undefined;
  if (typeof puerto?.estadosDelPedido !== "function") {
    throw new ErrorDeDominio({
      codigo: "puerto-de-trabajos-faltante",
      titulo: "Falta el puerto de los trabajos de exportación",
      estado: 500,
      detalle:
        "El barrido de pedidos en curso necesita saber si el trabajo del pedido sigue en la cola: pasá `trabajos` " +
        "(el adaptador de pg-boss, o `SIN_TRABAJOS_EN_LA_COLA` explícito)",
    });
  }
  return puerto as TrabajosDeExportacion;
}

/**
 * Barrido de `exportacion.vencer-pedidos` para los pedidos `en-curso` cuyo último intento es anterior a
 * `ahora - tiempoMaximo` (T1-222): cada uno en su transacción auditada (`fallarPedidoSinTerminar`, actor
 * `ACTOR_DEL_VENCIMIENTO`), en lotes y con la señal de corte, como `vencerPedidos`. Devuelve cuántos pasó a `fallido`.
 * Correrlo dos veces da lo mismo. Un tiempo máximo menor que 13 h o mayor que 30 días se rechaza antes de leer nada.
 *
 * Técnico 9.2.6 (T1-263): antes de fallar un pedido pregunta por el puerto `trabajos` los estados de sus trabajos y no
 * lo falla si **alguno** sigue en la cola o corriendo (`created`, `retry` o `active`; `algunTrabajoVivo` mira la lista
 * entera): la espera en cola no tiene cota y ningún tiempo máximo la cubre. Si todos terminaron, o no hay ninguno, lo
 * falla como antes; el tiempo máximo queda como respaldo para el proceso muerto sin trabajo vivo. Si el puerto falla,
 * el barrido falla sin tocar ese pedido (no se falla a ciegas) y la próxima corrida vuelve a intentar.
 *
 * Con el puerto transitorio `SIN_TRABAJOS_EN_LA_COLA`, el que usa la composición hasta que T1-267 inyecte el adaptador
 * de pg-boss, el barrido sigue sin protección frente a la espera en cola.
 *
 * Carrera: la lectura del puerto no está en la misma transacción que el `update` del pedido (son dos bases: pg-boss y
 * `exportacion`). Si entre las dos un trabajo pasa a `active` y `marcarEnCurso` suma un intento, el `update` condicional
 * de `fallarPedidoSinTerminar` sobre `intentos` y `en_curso_en` no lo falla. Queda sin cubrir un trabajo que pg-boss
 * crea o empieza después de leer «sin trabajo vivo» y que todavía no llamó a `marcarEnCurso` cuando corre el `update`:
 * el pedido pasa a `fallido`, y ese trabajo, al cargarlo, no lo exporta (`motivoParaNoExportar`: solo `aprobado` o
 * `en-curso`) o, si ya subió el archivo, `marcarListo` falla y borra la copia (T1-126). La consecuencia es la de antes
 * de T1-263 para ese pedido: hay que pedir la exportación de nuevo.
 */
export async function fallarPedidosSinTerminar(
  db: Kysely<TablasDeExportacion>,
  opciones: { trabajos: TrabajosDeExportacion; reloj?: Reloj; senal?: AbortSignal } & OpcionesDelTiempoMaximo,
): Promise<number> {
  const tiempoMaximoMs = validarTiempoMaximoEnCurso(opciones?.tiempoMaximoMs ?? TIEMPO_MAXIMO_EN_CURSO_MS);
  const trabajos = validarTrabajosDeExportacion(opciones?.trabajos);
  const ahora = (opciones.reloj ?? relojDelSistema).ahora();
  const limite = new Date(ahora.getTime() - tiempoMaximoMs);
  const reloj: Reloj = { ahora: () => ahora };
  let fallidos = 0;
  let despuesDe: string | null = null;
  for (;;) {
    if (opciones.senal?.aborted) break;
    let consulta = db
      .selectFrom("exportacion.pedidos")
      .select(["id", "intentos", "en_curso_en"])
      .where("estado", "=", "en-curso")
      .where("en_curso_en", "<", limite)
      .orderBy("id")
      .limit(LOTE_DEL_BARRIDO);
    if (despuesDe !== null) consulta = consulta.where("id", ">", despuesDe);
    const lote = await consulta.execute();
    for (const { id, intentos, en_curso_en } of lote) {
      if (opciones.senal?.aborted) break;
      if (en_curso_en === null) continue;
      // Técnico 9.2.6 (T1-263): un pedido con su trabajo todavía en la cola o corriendo tiene un intento por delante.
      if (algunTrabajoVivo(await trabajos.estadosDelPedido(id))) continue;
      const leido = { intentos, enCursoEn: en_curso_en };
      const opcionesDelPedido = { reloj, actor: ACTOR_DEL_VENCIMIENTO, tiempoMaximoMs };
      if (await fallarPedidoSinTerminar(db, id, leido, opcionesDelPedido)) fallidos++;
    }
    if (lote.length < LOTE_DEL_BARRIDO) break;
    despuesDe = lote.at(-1)?.id ?? null;
  }
  return fallidos;
}
