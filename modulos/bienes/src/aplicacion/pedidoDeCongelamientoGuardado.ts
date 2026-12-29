// El pedido de congelar el inventario inicial tal como está guardado, y cómo termina (T1-476; REQ-BIE-006). Lo usan los
// casos de uso del pedido (`pedidosDeCongelamiento.ts`). Quien llama ya autorizó y tiene el candado del informe de la línea.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type DatosPedidoDeCongelamiento, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { finDeLaLineaDeBase } from "../dominio/lineaDeBase.ts";
import type { EstadoDePedidoDeCongelamiento } from "../dominio/pedidoDeCongelamiento.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { type Db, instante, type Trx } from "./comun.ts";

/** Un pedido de congelar el inventario inicial de una línea, tal como lo devuelven las rutas. */
export type PedidoDeCongelar = {
  id: string;
  empresaId: string;
  linea: string;
  estado: EstadoDePedidoDeCongelamiento;
  informeConjuntoId: string;
  fechaDelActa: string;
  referenciaDelActa: string;
  /** AAAA-MM-DD, exclusive: hasta ahí regiría la línea de base del contrato 9.6.7. */
  finDeLaLineaDeBase: string;
  /** La huella de lo que se congela, calculada al pedir. */
  huella: string;
  pedidoPor: string;
  pedidoEn: string;
  /** Quién y cuándo lo confirmó, lo rechazó o lo retiró. */
  respondidoPor: string | null;
  respondidoEn: string | null;
  /** Por qué se rechazó o se retiró. */
  motivo: string | null;
  /** El inventario que congeló o, si quedó sin efecto (antes de T1-478), el que se congeló sin él. */
  inventarioId: string | null;
};

export const recursoDelPedidoGuardado = (id: string) => `bienes.pedido-de-congelamiento/${id}`;

/**
 * Lo que la aplicación escribe. `sin_efecto` ya no: lo dejaba el congelamiento en un solo paso, que se sacó (T1-478). Los
 * pedidos, los registros y los eventos guardados así se siguen leyendo.
 */
type EstadoQueSeEscribe = Exclude<EstadoDePedidoDeCongelamiento, "sin_efecto">;

/** Acciones de la auditoría, una por cada cambio. */
export const ACCIONES_DEL_PEDIDO = {
  abierto: "pedir-congelamiento",
  confirmado: "confirmar-congelamiento",
  rechazado: "rechazar-congelamiento",
  retirado: "retirar-pedido-de-congelamiento",
} as const satisfies Record<EstadoQueSeEscribe, string>;

const EVENTOS = {
  abierto: EVENTOS_DE_BIENES.congelamientoPedido,
  confirmado: EVENTOS_DE_BIENES.congelamientoConfirmado,
  rechazado: EVENTOS_DE_BIENES.congelamientoRechazado,
  retirado: EVENTOS_DE_BIENES.congelamientoRetirado,
} as const satisfies Record<EstadoQueSeEscribe, { tipo: string; version: number }>;

export const consultaDePedidos = (db: Db | Trx) =>
  db
    .selectFrom("bienes.pedidos_de_congelamiento as p")
    .select(["p.id", "p.empresa_id", "p.linea", "p.estado", "p.informe_conjunto_id", "p.referencia_del_acta"])
    .select(["p.huella", "p.pedido_por", "p.pedido_en", "p.respondido_por", "p.respondido_en", "p.motivo"])
    .select(["p.inventario_id", sql<string>`p.fecha_del_acta::text`.as("fecha_del_acta")]);

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDePedidos>["executeTakeFirstOrThrow"]>>;

export const pedidoDe = (f: Fila): PedidoDeCongelar => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  estado: f.estado,
  informeConjuntoId: f.informe_conjunto_id,
  fechaDelActa: f.fecha_del_acta,
  referenciaDelActa: f.referencia_del_acta,
  finDeLaLineaDeBase: finDeLaLineaDeBase(f.fecha_del_acta),
  huella: f.huella,
  pedidoPor: f.pedido_por,
  pedidoEn: instante(f.pedido_en),
  respondidoPor: f.respondido_por,
  respondidoEn: f.respondido_en === null ? null : instante(f.respondido_en),
  motivo: f.motivo,
  inventarioId: f.inventario_id,
});

export async function pedidoPorId(db: Db | Trx, id: string): Promise<PedidoDeCongelar | null> {
  const fila = await consultaDePedidos(db).where("p.id", "=", id).executeTakeFirst();
  return fila ? pedidoDe(fila) : null;
}

/**
 * El valor al azar guardado con el pedido (T1-564), `null` en uno de antes. Se lee aparte y no está en `PedidoDeCongelar`,
 * que va entero a las respuestas y a la auditoría.
 */
export async function salDelPedido(db: Db | Trx, id: string): Promise<string | null> {
  const fila = await db
    .selectFrom("bienes.pedidos_de_congelamiento")
    .select("sal")
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return fila.sal;
}

/** El pedido abierto de la empresa y la línea; a lo sumo uno (`un_pedido_de_congelamiento_abierto`). */
export async function pedidoAbierto(trx: Trx, empresa: string, linea: string): Promise<PedidoDeCongelar | null> {
  const fila = await consultaDePedidos(trx)
    .where("p.empresa_id", "=", empresa)
    .where("p.linea", "=", linea)
    .where("p.estado", "=", "abierto")
    .executeTakeFirst();
  return fila ? pedidoDe(fila) : null;
}

/**
 * Deja un cambio del pedido en la auditoría y en el outbox, en la transacción de quien llama. El motivo es texto libre y
 * queda solo en su columna reservada (Ley 25.326): la auditoría dice que hay uno, y el evento no lo lleva.
 */
export async function asentarPedido(
  trx: Trx,
  pedido: PedidoDeCongelar,
  { autor, en }: { autor: string; en: string },
): Promise<void> {
  const { estado, motivo, ...resto } = pedido;
  if (estado === "sin_efecto") throw new Error(`El pedido ${pedido.id} no se deja sin efecto desde T1-478`);
  await auditar<TablasDeBienes>(trx, {
    actor: autor,
    accion: ACCIONES_DEL_PEDIDO[estado],
    recurso: recursoDelPedidoGuardado(pedido.id),
    ...(estado === "abierto" ? {} : { antes: { estado: "abierto" } }),
    despues: { ...resto, estado, motivo: motivo === null ? null : MARCA_DE_RESERVADO },
  });
  const datos: DatosPedidoDeCongelamiento = {
    pedidoId: pedido.id,
    empresaId: pedido.empresaId,
    linea: pedido.linea,
    estado,
    fechaDelActa: pedido.fechaDelActa,
    referenciaDelActa: pedido.referenciaDelActa,
    huella: pedido.huella,
    pedidoPor: pedido.pedidoPor,
    inventarioId: pedido.inventarioId,
    en,
    autor,
  };
  await publicar(trx, { ...EVENTOS[estado], datos });
}

/** Cómo termina un pedido abierto. */
export type FinDelPedido =
  | { estado: "confirmado"; inventarioId: string }
  | { estado: "rechazado" | "retirado"; motivo: string };

/** Termina un pedido abierto, lo audita y lo publica. La base no lo deja terminar dos veces. */
export async function terminarPedido(
  trx: Trx,
  id: string,
  fin: FinDelPedido,
  { autor, ahora }: { autor: string; ahora: Date },
): Promise<PedidoDeCongelar> {
  await trx
    .updateTable("bienes.pedidos_de_congelamiento")
    .set({
      estado: fin.estado,
      respondido_por: autor,
      respondido_en: ahora,
      ...("motivo" in fin ? { motivo: fin.motivo } : { inventario_id: fin.inventarioId }),
    })
    .where("id", "=", id)
    .execute();
  const pedido = (await pedidoPorId(trx, id)) as PedidoDeCongelar;
  await asentarPedido(trx, pedido, { autor, en: instante(ahora) });
  return pedido;
}
