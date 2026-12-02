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
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, type Transaction } from "@crm/db";
import { noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeExportacion } from "../db/esquema.ts";
import {
  type EntradaDeArchivoListo,
  motivoParaNoExportar,
  PedidoNoExportable,
  validarArchivoListo,
  validarMotivoDeFalla,
} from "../dominio/avance.ts";
import { type EstadoDelPedido, validarTransicion } from "../dominio/pedido.ts";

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
    .select([
      "id",
      "empresa_id",
      "alcance",
      "incluye_reservados",
      "estado",
      "pedido_por",
      "resuelto_por",
      "intentos",
      "en_curso_en",
    ])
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
 * último intento no retrocede aunque el reloj del llamador esté atrasado (el trigger lo exige).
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
    const enCursoEn = fila.en_curso_en && fila.en_curso_en > ahora ? fila.en_curso_en : ahora;
    await trx
      .updateTable("exportacion.pedidos")
      .set({ estado: "en-curso", intentos, en_curso_en: enCursoEn })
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
        listo_en: ahora,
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
      .set({ estado: "fallido", motivo_de_falla: motivoDeFalla, fallido_en: ahora })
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
      .set({ estado: "vencido", vencido_en: ahora })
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
