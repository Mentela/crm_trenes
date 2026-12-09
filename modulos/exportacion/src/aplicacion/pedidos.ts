// Casos de uso del pedido de exportación completa (REQ-PLA-011; técnico 9.2.6: entregar datos, configuraciones y bases
// al finalizar la concesión; ADR 0016). El archivo lleva todos los datos reservados de la concesión, así que:
//
// - Solo una persona con el rol `administracion` (T1-86) pide, lee, aprueba o rechaza, y lo comprueba este archivo
//   además de la ruta: la ruta exige el rol por nombre, pero el caso de uso no confía en que lo llamen solo desde ahí.
//   El usuario y la empresa salen siempre del usuario autenticado, nunca de la entrada.
// - Aprueba o rechaza otra persona de la misma empresa (cuatro ojos, plan/decisiones.md, 2026-11-30): la regla del
//   dominio (`validarCuatroOjos`, que compara como el trigger) y, además, el trigger `pedido_sin_retroceso` de la base.
// - Cada escritura va en una transacción que audita (quién, cuándo, empresa, pedido) y, al aprobar, publica
//   `exportacion.pedido-aprobado` `{ pedidoId }` en el outbox (ADR 0003): el trabajo corre si y solo si la aprobación
//   hace commit. El módulo no encola nada: lo encola el suscriptor de `apps/worker` (T1-126).
// - Un pedido de otra empresa se responde como no encontrado (contrato 7.2.10.2).
import { randomUUID } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import {
  type Accion,
  exigir,
  type Recurso,
  ROLES_VEDADOS_A_RESERVADOS,
  rolPermite,
  tieneRol,
  type Usuario,
} from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, prohibido } from "@crm/nucleo";
import type { TablasDeExportacion } from "../db/esquema.ts";
import { EVENTOS_DE_EXPORTACION, validarDatosDePedidoAprobado } from "../dominio/eventos.ts";
import {
  type EntradaDePedido,
  type EstadoDelPedido,
  esEstadoDelPedido,
  validarCuatroOjos,
  validarMotivoDeRechazo,
  validarNuevoPedido,
  validarSubDelUsuario,
  validarTransicion,
} from "../dominio/pedido.ts";

/** Lo que los casos de uso del pedido reciben de las apps: la base (con `crm_app`). */
export type DependenciasDeExportacion = { db: Kysely<TablasDeExportacion> };

type Db = Kysely<TablasDeExportacion>;
type Trx = Transaction<TablasDeExportacion>;

/**
 * El pedido tal como lo devuelven las rutas: lo que se pidió, su estado y quién lo resolvió. La clave y la versión del
 * archivo no van nunca; el manifiesto va solo a quien lo pidió, cuando está `listo`, en la consulta del pedido (T1-149).
 */
export type Pedido = {
  id: string;
  alcance: "completa";
  incluyeReservados: boolean;
  motivo: string;
  estado: EstadoDelPedido;
  pedidoPor: string;
  pedidoEn: string;
  resueltoPor: string | null;
  resueltoEn: string | null;
  motivoDeResolucion: string | null;
  motivoDeFalla: string | null;
  venceEl: string | null;
  /** El manifiesto único de huellas del archivo: solo para quien lo pidió, con el pedido `listo` (T1-149). */
  manifiesto?: Record<string, unknown>;
};

export type FiltroDePedidos = { estado?: EstadoDelPedido; despuesDe?: string; limite?: number };

export type PaginaDePedidos = { pedidos: Pedido[]; siguiente: string | null };

const TIPO = "Pedido de exportación";
const recursoDeAuditoria = (id: string) => `exportacion.pedido/${id}`;
const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const instante = (valor: Date | null): string | null => (valor === null ? null : valor.toISOString());

/**
 * Técnico 9.2.6 y T1-86: el rol `administracion` por nombre, junto con uno que permita la acción, y nunca en un
 * subcontratista, un operador o la CNRT (el verificador ya rechaza esos tokens; acá se vuelve a cerrar).
 */
export function exigirAdministracion(usuario: Usuario, accion: Accion): void {
  const vedado = ROLES_VEDADOS_A_RESERVADOS.some((rol) => tieneRol(usuario, rol));
  if (!tieneRol(usuario, "administracion") || !rolPermite(usuario, accion) || vedado) {
    throw prohibido("La exportación completa exige el rol administracion de la concesión (técnico 9.2.6)");
  }
}

const recursoDelPedido = (fila: { id: string; empresa_id: string }): Recurso => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
});

/**
 * Contrato 7.2.10.2: el pedido es de la empresa del usuario; si no, 404 (no se confirma que existe en otra). `exigir`
 * aplica además el alcance y la acción del usuario sobre el pedido.
 */
function exigirSobreElPedido(usuario: Usuario, accion: Accion, fila: { id: string; empresa_id: string }): void {
  if (fila.empresa_id !== usuario.empresa) throw noEncontrado(TIPO, fila.id);
  exigir(usuario, accion, recursoDelPedido(fila));
}

function consultaDePedidos(db: Db | Trx) {
  return db
    .selectFrom("exportacion.pedidos")
    .select([
      "id",
      "empresa_id",
      "alcance",
      "incluye_reservados",
      "motivo",
      "estado",
      "pedido_por",
      "pedido_en",
      "resuelto_por",
      "resuelto_en",
      "motivo_de_resolucion",
      "motivo_de_falla",
      "vence_el",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDePedidos>["executeTakeFirstOrThrow"]>>;

const pedidoDe = (fila: Fila): Pedido => ({
  id: fila.id,
  alcance: fila.alcance,
  incluyeReservados: fila.incluye_reservados,
  motivo: fila.motivo,
  estado: fila.estado,
  pedidoPor: fila.pedido_por,
  pedidoEn: fila.pedido_en.toISOString(),
  resueltoPor: fila.resuelto_por,
  resueltoEn: instante(fila.resuelto_en),
  motivoDeResolucion: fila.motivo_de_resolucion,
  motivoDeFalla: fila.motivo_de_falla,
  venceEl: instante(fila.vence_el),
});

/** El pedido por id, o 404 (un id que no es uuid tampoco existe). Con `bloquear`, lo bloquea hasta el commit. */
async function cargar(db: Db | Trx, id: string, bloquear = false): Promise<Fila> {
  if (!UUID.test(id)) throw noEncontrado(TIPO, id);
  let consulta = consultaDePedidos(db).where("id", "=", id);
  if (bloquear) consulta = consulta.forUpdate();
  const fila = await consulta.executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  return fila;
}

/** Pedir (`POST /exportacion/pedidos`): queda en `pedido`, auditado, sin publicar ni encolar nada (ADR 0016). */
export async function pedirExportacion(
  deps: DependenciasDeExportacion,
  usuario: Usuario,
  entrada: EntradaDePedido,
): Promise<Pedido> {
  exigirAdministracion(usuario, "escribir");
  // Migración 0003 (pedido_por_formato_de_sub): un sub fuera de formato da 403 acá, no 500 en el `check`.
  validarSubDelUsuario(usuario.id);
  const nuevo = validarNuevoPedido(entrada);
  const id = randomUUID();
  exigir(usuario, "escribir", { tipo: TIPO, id, empresa: usuario.empresa });
  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("exportacion.pedidos")
      .values({
        id,
        empresa_id: usuario.empresa,
        pedido_por: usuario.id,
        alcance: nuevo.alcance,
        incluye_reservados: nuevo.incluyeReservados,
        motivo: nuevo.motivo,
      })
      .execute();
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(usuario),
      accion: "pedir",
      recurso: recursoDeAuditoria(id),
      despues: {
        pedidoId: id,
        empresaId: usuario.empresa,
        alcance: nuevo.alcance,
        incluyeReservados: nuevo.incluyeReservados,
        motivo: nuevo.motivo,
      },
    });
    return pedidoDe(await cargar(trx, id));
  });
}

type Resolucion = { estado: "aprobado" } | { estado: "rechazado"; motivo: string };

/**
 * Aprobar o rechazar: cuatro ojos sobre el pedido bloqueado (`for update`), así dos resoluciones en paralelo se
 * ordenan y la segunda ve el pedido ya resuelto (409): nunca dos aprobaciones ni dos filas en el outbox.
 */
async function resolver(
  deps: DependenciasDeExportacion,
  usuario: Usuario,
  id: string,
  resolucion: Resolucion,
): Promise<Pedido> {
  exigirAdministracion(usuario, "escribir");
  return enTransaccion(deps.db, async (trx) => {
    const fila = await cargar(trx, id, true);
    exigirSobreElPedido(usuario, "escribir", fila);
    // Plan/decisiones.md (cuatro ojos): otra persona de la misma empresa, comparando como el trigger.
    validarCuatroOjos(
      { id: fila.id, pedidoPor: fila.pedido_por, empresaId: fila.empresa_id },
      { usuarioId: usuario.id, empresaId: usuario.empresa },
    );
    // Migración 0003 (resuelto_por_formato_de_sub): 403 antes de escribir. Va después de cuatro ojos para que una
    // variante del id de quien pidió ("U-Ana", " u-ana") siga respondiendo `cuatro-ojos`, el motivo más preciso.
    validarSubDelUsuario(usuario.id);
    validarTransicion(fila.estado, resolucion.estado);
    const motivo = resolucion.estado === "rechazado" ? resolucion.motivo : null;
    await trx
      .updateTable("exportacion.pedidos")
      .set((eb) => ({
        estado: resolucion.estado,
        resuelto_por: usuario.id,
        resuelto_por_empresa: usuario.empresa,
        resuelto_en: eb.fn<Date>("now"),
        motivo_de_resolucion: motivo,
      }))
      .where("id", "=", fila.id)
      .where("estado", "=", "pedido")
      .execute();
    if (resolucion.estado === "aprobado") {
      // ADR 0016: el evento lleva solo { pedidoId }; lo demás se lee del pedido guardado.
      const { tipo, version } = EVENTOS_DE_EXPORTACION.pedidoAprobado;
      await publicar(trx, { tipo, version, datos: validarDatosDePedidoAprobado({ pedidoId: fila.id }) });
    }
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(usuario),
      accion: resolucion.estado === "aprobado" ? "aprobar" : "rechazar",
      recurso: recursoDeAuditoria(fila.id),
      antes: { estado: fila.estado },
      despues: {
        pedidoId: fila.id,
        empresaId: fila.empresa_id,
        estado: resolucion.estado,
        resueltoPor: usuario.id,
        ...(motivo === null ? {} : { motivo }),
      },
    });
    return pedidoDe(await cargar(trx, fila.id));
  });
}

/** Aprobar (`POST /exportacion/pedidos/:id/aprobar`): publica `exportacion.pedido-aprobado` en la misma transacción. */
export const aprobarPedido = (deps: DependenciasDeExportacion, usuario: Usuario, id: string) =>
  resolver(deps, usuario, id, { estado: "aprobado" });

/** Rechazar (`POST /exportacion/pedidos/:id/rechazar`): con motivo obligatorio; no publica nada. */
export async function rechazarPedido(
  deps: DependenciasDeExportacion,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: unknown },
): Promise<Pedido> {
  exigirAdministracion(usuario, "escribir");
  const motivo = validarMotivoDeRechazo(entrada.motivo);
  return resolver(deps, usuario, id, { estado: "rechazado", motivo });
}

/**
 * Leer (`GET /exportacion/pedidos/:id`): otra persona con el rol, antes de aprobar, y quien lo pidió, para seguir su
 * estado y quién lo resolvió.
 */
export async function leerPedido(deps: DependenciasDeExportacion, usuario: Usuario, id: string): Promise<Pedido> {
  exigirAdministracion(usuario, "leer");
  const fila = await cargar(deps.db, id);
  exigirSobreElPedido(usuario, "leer", fila);
  const pedido = pedidoDe(fila);
  // T1-149: el manifiesto lo ve solo quien pidió, y solo cuando el pedido está `listo` (no quien lo aprobó).
  if (fila.estado !== "listo" || fila.pedido_por !== usuario.id) return pedido;
  const { manifiesto } = await deps.db
    .selectFrom("exportacion.pedidos")
    .select("manifiesto")
    .where("id", "=", fila.id)
    .executeTakeFirstOrThrow();
  return manifiesto === null ? pedido : { ...pedido, manifiesto };
}

export const LIMITE_DE_LISTADO = { porOmision: 50, maximo: 200 } as const;

/** Listar (`GET /exportacion/pedidos?estado=pedido`): los de la empresa del usuario, por id, de a páginas. */
export async function listarPedidos(
  deps: DependenciasDeExportacion,
  usuario: Usuario,
  filtro: FiltroDePedidos,
): Promise<PaginaDePedidos> {
  exigirAdministracion(usuario, "leer");
  const faltas: { campo: string; mensaje: string }[] = [];
  if (filtro.estado !== undefined && !esEstadoDelPedido(filtro.estado)) {
    faltas.push({ campo: "estado", mensaje: "Uno de los estados del pedido" });
  }
  if (filtro.despuesDe !== undefined && !UUID.test(filtro.despuesDe)) {
    faltas.push({ campo: "despuesDe", mensaje: "El `siguiente` de la página anterior" });
  }
  if (faltas.length > 0) {
    throw new ErrorDeDominio({
      codigo: "consulta-invalida",
      titulo: "Consulta inválida",
      estado: 422,
      errores: faltas,
    });
  }
  exigir(usuario, "leer", { tipo: TIPO, empresa: usuario.empresa });
  const limite = Math.min(
    Math.max(Math.trunc(filtro.limite ?? LIMITE_DE_LISTADO.porOmision), 1),
    LIMITE_DE_LISTADO.maximo,
  );
  let consulta = consultaDePedidos(deps.db)
    .where("empresa_id", "=", usuario.empresa)
    .orderBy("id")
    .limit(limite + 1);
  if (filtro.estado) consulta = consulta.where("estado", "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    pedidos: pagina.map(pedidoDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
