// Descarga del archivo de la exportación completa (T1-149; REQ-PLA-011; técnico 9.2.6; ADR 0016): una URL firmada de
// vida corta para quien pidió un pedido `listo`, con el rol `administracion` vigente.
//
// Orden de los controles (seguridad): 1) el rol `administracion` vigente (si no, 403); 2) la empresa del pedido (otra:
// 404, como si no existiera, contrato 7.2.10.2); 3) quien lo pidió (otro usuario de la misma empresa, incluido quien lo
// aprobó: 404, para no revelar que existe). Ninguno de esos rechazos escribe nada. Recién después: 4) el vencimiento
// (si venció, `marcarVencido` y 409 `pedido-vencido`, sin llamar al almacén) y el estado `listo` (si no, 409); 5) si el
// archivo sigue en el almacén (si falta antes de vencer, el pedido pasa a `fallido` con `archivo-no-disponible` y 410);
// 6) la URL firmada y la auditoría de la descarga, con el usuario, el pedido y quién lo aprobó.
//
// El almacén es un puerto del módulo (`AlmacenDeExportaciones`), solo de la descarga: lo implementa en `apps/api` el
// almacén de T1-125 con lo que agrega T1-164, y lo conecta T1-61. Ninguna llamada al almacén va dentro de una
// transacción.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeExportacion } from "../db/esquema.ts";
import {
  archivoNoDisponible,
  MOTIVO_ARCHIVO_NO_DISPONIBLE,
  pedidoNoListo,
  pedidoVencido,
  vencio,
} from "../dominio/avance.ts";
import type { EstadoDelPedido } from "../dominio/pedido.ts";
import { marcarVencido, recursoDeAuditoria } from "./avance.ts";
import { fallidoEnOrden } from "./fechas.ts";
import { type DependenciasDeExportacion, exigirAdministracion } from "./pedidos.ts";

/**
 * El almacén de exportaciones, visto desde la descarga. `existe` dice si la versión del archivo sigue ahí (lanza solo
 * por un error que no sea «no existe»: permiso, red); `urlFirmada` firma una URL de descarga que vale `segundos`.
 */
export type AlmacenDeExportaciones = {
  existe(clave: string, version: string): Promise<boolean>;
  urlFirmada(clave: string, version: string, segundos: number): Promise<string>;
};

/** Lo que la descarga recibe de `apps/api`: la base, el almacén y, en los tests, el reloj y la vida de la URL. */
export type DependenciasDeDescarga = DependenciasDeExportacion & {
  almacen: AlmacenDeExportaciones;
  reloj?: Reloj;
  /** Cuánto vale la URL firmada, en segundos (5 minutos por omisión). */
  segundosDeLaUrl?: number;
};

/** Vida corta de la URL firmada (ADR 0016): 5 minutos. */
export const SEGUNDOS_DE_LA_URL = 300;

export type Descarga = { url: string; venceEn: string };

const TIPO = "Pedido de exportación";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

type Db = DependenciasDeExportacion["db"];

const consultaDelArchivo = (db: Db) =>
  db
    .selectFrom("exportacion.pedidos")
    .select([
      "id",
      "empresa_id",
      "estado",
      "pedido_por",
      "resuelto_por",
      "clave",
      "version",
      "vence_el",
      "motivo_de_falla",
    ]);

type FilaDelArchivo = Awaited<ReturnType<ReturnType<typeof consultaDelArchivo>["executeTakeFirstOrThrow"]>>;

async function releer(db: Db, id: string): Promise<FilaDelArchivo> {
  return consultaDelArchivo(db).where("id", "=", id).executeTakeFirstOrThrow();
}

/** Por qué un pedido que no está `listo` (o ya no lo está) no se descarga. */
function sinArchivo(fila: { id: string; estado: EstadoDelPedido; motivo_de_falla: string | null }): ErrorDeDominio {
  if (fila.estado === "vencido") return pedidoVencido(fila.id);
  if (fila.estado === "fallido" && fila.motivo_de_falla === MOTIVO_ARCHIVO_NO_DISPONIBLE) {
    return archivoNoDisponible(fila.id);
  }
  return pedidoNoListo(fila.id, fila.estado);
}

/** El almacén falló por algo que no es «no existe»: 502, sin el detalle (va en `cause` para el log). */
function errorDelAlmacen(error: unknown): ErrorDeDominio {
  const problema = new ErrorDeDominio({
    codigo: "almacen-no-disponible",
    titulo: "El almacén de exportaciones no respondió",
    estado: 502,
    detalle: "No se pudo comprobar el archivo de la exportación: probá de nuevo en unos minutos",
  });
  return Object.assign(problema, { cause: error });
}

/**
 * Descargar (`GET /exportacion/pedidos/:id/descarga`): la URL firmada del archivo, solo para quien lo pidió. Ver el
 * orden de los controles arriba.
 */
export async function descargarExportacion(
  deps: DependenciasDeDescarga,
  usuario: Usuario,
  id: string,
): Promise<Descarga> {
  // 1) El rol `administracion` vigente (técnico 9.2.6; T1-86).
  exigirAdministracion(usuario, "leer");
  // 2) y 3) La empresa y quien lo pidió: cualquier otro recibe 404, sin escribir nada.
  if (!UUID.test(id)) throw noEncontrado(TIPO, id);
  const fila = await consultaDelArchivo(deps.db).where("id", "=", id).executeTakeFirst();
  if (!fila || fila.empresa_id !== usuario.empresa || fila.pedido_por !== usuario.id) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", { tipo: TIPO, id: fila.id, empresa: fila.empresa_id });

  // 4) El vencimiento, antes que el almacén; después, el estado.
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const reloj: Reloj = { ahora: () => ahora };
  if (fila.estado === "listo" && fila.vence_el !== null && vencio(fila.vence_el, ahora)) {
    await marcarVencido(deps.db, fila.id, { reloj, actor: actorDe(usuario) });
    throw sinArchivo(await releer(deps.db, fila.id));
  }
  if (fila.estado !== "listo" || fila.clave === null || fila.version === null) throw sinArchivo(fila);
  const { clave, version } = fila;

  // 5) El archivo sigue en el almacén. Si `existe` lanza, 502 y el pedido no cambia.
  let existe: boolean;
  try {
    existe = await deps.almacen.existe(clave, version);
  } catch (error) {
    throw errorDelAlmacen(error);
  }
  if (!existe) throw await fallarPorArchivo(deps, usuario, fila.id, ahora);

  // 6) La URL firmada y la auditoría de la descarga, si el pedido sigue `listo` y sin vencer.
  const segundos = deps.segundosDeLaUrl ?? SEGUNDOS_DE_LA_URL;
  const url = await deps.almacen.urlFirmada(clave, version, segundos);
  const venceEn = new Date(ahora.getTime() + segundos * 1000).toISOString();
  return enTransaccion(deps.db, async (trx) => {
    const vigente = await trx
      .selectFrom("exportacion.pedidos")
      .select(["id", "empresa_id", "resuelto_por"])
      .where("id", "=", fila.id)
      .where("estado", "=", "listo")
      .where("vence_el", ">", ahora)
      .forShare()
      .executeTakeFirst();
    if (!vigente) throw sinArchivo(await releer(trx, fila.id));
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(usuario),
      accion: "descargar",
      recurso: recursoDeAuditoria(vigente.id),
      despues: {
        pedidoId: vigente.id,
        empresaId: vigente.empresa_id,
        descargadoPor: usuario.id,
        aprobadoPor: vigente.resuelto_por,
        clave,
        version,
        urlVenceEn: venceEn,
      },
    });
    return { url, venceEn };
  });
}

/**
 * El archivo falta antes de vencer: `listo` → `fallido` con `archivo-no-disponible`, por un `update` condicional que
 * audita solo si cambió la fila. Si no cambió (otra descarga lo falló, o la tarea lo venció), se relee y se responde
 * según cómo quedó: 410 o 409, nunca 500 ni una segunda auditoría. Devuelve el error a lanzar.
 */
async function fallarPorArchivo(
  deps: DependenciasDeDescarga,
  usuario: Usuario,
  id: string,
  ahora: Date,
): Promise<ErrorDeDominio> {
  return enTransaccion(deps.db, async (trx) => {
    const fallido = await trx
      .updateTable("exportacion.pedidos")
      // 0005 (T1-184), `orden_fallido_tras_lo_anterior`: no antes de listo_en aunque el reloj de la API vaya atrás del
      // del worker que lo entregó (T1-270).
      .set({ estado: "fallido", motivo_de_falla: MOTIVO_ARCHIVO_NO_DISPONIBLE, fallido_en: fallidoEnOrden(ahora) })
      .where("id", "=", id)
      .where("estado", "=", "listo")
      .where("vence_el", ">", ahora)
      .returning(["id", "empresa_id"])
      .executeTakeFirst();
    if (!fallido) return sinArchivo(await releer(trx, id));
    await auditar<TablasDeExportacion>(trx, {
      actor: actorDe(usuario),
      accion: "fallar",
      recurso: recursoDeAuditoria(fallido.id),
      antes: { estado: "listo" },
      despues: {
        pedidoId: fallido.id,
        empresaId: fallido.empresa_id,
        estado: "fallido",
        motivoDeFalla: MOTIVO_ARCHIVO_NO_DISPONIBLE,
      },
    });
    return archivoNoDisponible(fallido.id);
  });
}
