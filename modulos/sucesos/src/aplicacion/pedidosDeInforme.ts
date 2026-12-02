// Pedidos de informe al personal y descargos (T1-25; REQ-SUC-007; SO-PE-001 V.1.11 y V.3.4 a V.3.7, formularios /06 y
// /07): cada pedido notificado a un agente abre su reloj de 48 h en `relojes_del_suceso`, que cumple la recepción del
// descargo firmado. Cada escritura, en una transacción que audita y publica su evento (outbox).
//
// Lo reservado (Ley 25.326): el agente, lo que se le pregunta, lo que responde y sus huellas van a
// `pedidos_de_informe_reservados` y `descargos_reservados`, que este archivo solo escribe: ninguna lectura de acá las toca, a
// ningún rol. Las rutas devuelven solo ids, horas y el estado del reloj de cada agente; la auditoría y los eventos,
// solo ids. Su lectura auditada con el rol de datos reservados está en `datosReservados.ts` (T1-87).
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso del que cuelga (por su id, o el del
// pedido o el descargo) y llama `exigir`; el listado filtra el alcance en la consulta. Lo que no se ve responde 404.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  type AgenteDelPedido,
  huellaDelDescargo,
  huellaDelPedido,
  validarDescargo,
  validarPedidoDeInforme,
} from "../dominio/pedidoDeInforme.ts";
import { type EstadoDelReloj, evaluarRelojDelSuceso, relojDePedidoDeInforme } from "../dominio/relojes.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
} from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";

export type NuevoPedidoDeInforme = {
  agente: AgenteDelPedido;
  /** Lo que se le pregunta al agente (formulario /06). Reservado. */
  contenido: Record<string, string>;
  /** ISO 8601: notificación al agente. */
  notificadoEn: string;
};

export type NuevoDescargo = {
  /** Lo que responde el agente (formulario /07). Reservado. */
  contenido: Record<string, string>;
  /** ISO 8601: firma del agente. */
  firmadoEn: string;
  /** ISO 8601: recepción del descargo firmado, que cumple el reloj. */
  recibidoEn: string;
};

/** Lo que se ve de un pedido: el estado del reloj del agente, sin el agente ni el contenido. */
export type PedidoDeInformeVisible = {
  id: string;
  sucesoId: string;
  notificadoEn: string;
  vence: string;
  descargo: { id: string; recibidoEn: string } | null;
  estado: EstadoDelReloj;
};

export type PedidoDeInformeListado = PedidoDeInformeVisible & { numero: string; linea: string; ramal: string };

export type DescargoVisible = {
  id: string;
  pedidoId: string;
  sucesoId: string;
  firmadoEn: string;
  recibidoEn: string;
  enPlazo: boolean;
};

export type CantidadDePedidos = { sucesoId: string; pedidos: number; descargos: number };

export type FiltroDePedidos = {
  linea?: string;
  ramal?: string;
  /** Solo los que esperan el descargo. */
  pendientes?: boolean;
  despuesDe?: string;
  limite?: number;
};

const PEDIDO = "Pedido de informe";
const DESCARGO = "Descargo";
const recursoDelPedido = (id: string) => `sucesos.pedido-de-informe/${id}`;
const recursoDelDescargo = (id: string) => `sucesos.descargo/${id}`;

// --- Lectura de lo público: ids, horas y el reloj ----------------------------------------------------------------

const consultaDePedidos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.pedidos_de_informe as p")
    .leftJoin("sucesos.descargos_de_pedido as d", "d.pedido_id", "p.id")
    .select(["p.id", "p.suceso_id", "p.notificado_en", "d.id as descargo_id", "d.recibido_en"]);

type FilaDePedido = {
  id: string;
  suceso_id: string;
  notificado_en: Date;
  descargo_id: string | null;
  recibido_en: Date | null;
};

function visibleDe(f: FilaDePedido, ahora: Date): PedidoDeInformeVisible {
  const reloj = relojDePedidoDeInforme({
    id: f.id,
    notificadoEn: new Date(f.notificado_en),
    descargoEn: f.recibido_en ? new Date(f.recibido_en) : null,
  });
  return {
    id: f.id,
    sucesoId: f.suceso_id,
    notificadoEn: iso(f.notificado_en),
    vence: iso(reloj.reloj.vencimiento),
    descargo: f.descargo_id && f.recibido_en ? { id: f.descargo_id, recibidoEn: iso(f.recibido_en) } : null,
    estado: evaluarRelojDelSuceso(reloj, ahora).estado,
  };
}

/** El pedido por su id y su suceso, autorizado; 404 si no existe o es de otro alcance. */
async function pedidoAutorizado(db: Db | Trx, usuario: Usuario, accion: "leer" | "escribir", pedidoId: string) {
  const fila = (await consultaDePedidos(db).where("p.id", "=", pedidoId).executeTakeFirst()) as
    | FilaDePedido
    | undefined;
  if (!fila) throw noEncontrado(PEDIDO, pedidoId);
  const suceso = await sucesoAutorizado(db, usuario, accion, fila.suceso_id, { tipo: PEDIDO, id: pedidoId });
  return { fila, suceso };
}

// --- Casos de uso ------------------------------------------------------------------------------------------------

/**
 * Registra el pedido de informe notificado a un agente (SO-PE-001 V.3.4; formulario /06) y abre su reloj de 48 h. El
 * agente y el contenido van solo a la tabla reservada, con su huella.
 */
export async function registrarPedidoDeInforme(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevoPedidoDeInforme,
): Promise<PedidoDeInformeVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    const { hora_suceso } = await trx
      .selectFrom("sucesos.sucesos")
      .select("hora_suceso")
      .where("id", "=", sucesoId)
      .executeTakeFirstOrThrow();
    const ahora = ahoraDe(deps);
    const notificadoEn = new Date(entrada.notificadoEn);
    validarPedidoDeInforme({ agente: entrada.agente, notificadoEn }, { horaSuceso: new Date(hora_suceso), ahora });
    const id = nuevoId("pin");
    const conservar = conservarDe(deps);
    await trx
      .insertInto("sucesos.pedidos_de_informe")
      .values({
        id,
        suceso_id: sucesoId,
        notificado_en: notificadoEn,
        conservar_hasta: conservar,
        registrado_por: actorDe(usuario),
      })
      .execute();
    const agente = { nombre: entrada.agente.nombre?.trim() || null, legajo: entrada.agente.legajo?.trim() || null };
    await trx
      .insertInto("sucesos.pedidos_de_informe_reservados")
      .values({
        pedido_id: id,
        suceso_id: sucesoId,
        agente_nombre: agente.nombre,
        agente_legajo: agente.legajo,
        contenido: JSON.stringify(entrada.contenido),
        huella: huellaDelPedido(agente, entrada.contenido),
        conservar_hasta: conservar,
      })
      .execute();
    // SO-PE-001 V.1.11 y V.3.4 a V.3.7: el reloj de 48 h del agente (REQ-SUC-007).
    const reloj = relojDePedidoDeInforme({ id, notificadoEn, descargoEn: null });
    await trx
      .insertInto("sucesos.relojes_del_suceso")
      .values({
        id: nuevoId("rel"),
        suceso_id: sucesoId,
        clave: reloj.id,
        tipo: reloj.tipo,
        inicio: reloj.reloj.inicio,
        vence: reloj.reloj.vencimiento,
        conservar_hasta: conservar,
      })
      .execute();
    const visible = visibleDe(
      { id, suceso_id: sucesoId, notificado_en: notificadoEn, descargo_id: null, recibido_en: null },
      ahora,
    );
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelPedido(id),
      // Ley 25.326: solo ids y horas; ni el agente, ni el contenido, ni su huella.
      despues: { id, sucesoId, reservado: true, notificadoEn: visible.notificadoEn, vence: visible.vence },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.pedidoDeInformeNotificado,
      datos: { ...recursoDe(suceso), pedidoId: id, notificadoEn: visible.notificadoEn, vence: visible.vence },
    });
    return visible;
  });
}

/**
 * Registra el descargo firmado del agente (formulario /07): uno por pedido, cumple su reloj a la hora de recepción. El
 * contenido va solo a la tabla reservada, con su huella.
 */
export async function registrarDescargo(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  pedidoId: string,
  entrada: NuevoDescargo,
): Promise<DescargoVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, suceso } = await pedidoAutorizado(trx, usuario, "escribir", pedidoId);
    // El bloqueo del pedido ordena los descargos concurrentes (y `unique (pedido_id)` lo repite).
    await trx.selectFrom("sucesos.pedidos_de_informe").select("id").where("id", "=", pedidoId).forUpdate().execute();
    if (fila.descargo_id) throw yaTieneDescargo();
    const ahora = ahoraDe(deps);
    const firmadoEn = new Date(entrada.firmadoEn);
    const recibidoEn = new Date(entrada.recibidoEn);
    validarDescargo({ firmadoEn, recibidoEn }, { notificadoEn: new Date(fila.notificado_en), ahora });
    const id = nuevoId("des");
    const conservar = conservarDe(deps);
    await sinDuplicado(
      trx
        .insertInto("sucesos.descargos_de_pedido")
        .values({
          id,
          suceso_id: fila.suceso_id,
          pedido_id: pedidoId,
          firmado_en: firmadoEn,
          recibido_en: recibidoEn,
          conservar_hasta: conservar,
          registrado_por: actorDe(usuario),
        })
        .execute(),
      "El pedido ya tiene su descargo",
    );
    await trx
      .insertInto("sucesos.descargos_reservados")
      .values({
        descargo_id: id,
        suceso_id: fila.suceso_id,
        contenido: JSON.stringify(entrada.contenido),
        huella: huellaDelDescargo(entrada.contenido),
        conservar_hasta: conservar,
      })
      .execute();
    // SO-PE-001 V.3.4 a V.3.7: la recepción del descargo firmado cumple el reloj del agente.
    await trx
      .updateTable("sucesos.relojes_del_suceso")
      .set({ cumplido_en: recibidoEn, actualizado_en: sql<Date>`now()` })
      .where("suceso_id", "=", fila.suceso_id)
      .where("clave", "=", `pedido_de_informe:${pedidoId}`)
      .where("cumplido_en", "is", null)
      .where("descartado_en", "is", null)
      .execute();
    const vence = visibleDe(fila, ahora).vence;
    const descargo: DescargoVisible = {
      id,
      pedidoId,
      sucesoId: fila.suceso_id,
      firmadoEn: iso(firmadoEn),
      recibidoEn: iso(recibidoEn),
      enPlazo: recibidoEn.getTime() <= new Date(vence).getTime(),
    };
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelDescargo(id),
      // Ley 25.326: solo ids y horas; ni el contenido ni su huella.
      despues: { ...descargo, reservado: true },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.descargoRecibido,
      datos: {
        ...recursoDe(suceso),
        pedidoId,
        descargoId: id,
        recibidoEn: descargo.recibidoEn,
        vence,
        enPlazo: descargo.enPlazo,
      },
    });
    return descargo;
  });
}

const yaTieneDescargo = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "El pedido ya tiene su descargo",
    estado: 409,
    detalle: "Cada pedido de informe se cumple con un solo descargo firmado",
  });

/** Un pedido por su id: el estado del reloj del agente. */
export async function leerPedidoDeInforme(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  pedidoId: string,
): Promise<PedidoDeInformeVisible> {
  const { fila } = await pedidoAutorizado(deps.db, usuario, "leer", pedidoId);
  return visibleDe(fila, ahoraDe(deps));
}

/** Los pedidos de un suceso, por vencimiento: el estado del reloj de cada agente. */
export async function pedidosDelSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<{ sucesoId: string; pedidos: PedidoDeInformeVisible[] }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const filas = (await consultaDePedidos(deps.db)
    .where("p.suceso_id", "=", sucesoId)
    .orderBy("p.notificado_en")
    .orderBy("p.id")
    .execute()) as FilaDePedido[];
  const ahora = ahoraDe(deps);
  return { sucesoId, pedidos: filas.map((f) => visibleDe(f, ahora)) };
}

/** Cuántos pedidos y descargos tiene el suceso, sin nada más (la usa la pantalla del expediente, T1-37). */
export async function cantidadDePedidos(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<CantidadDePedidos> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await deps.db
    .selectFrom("sucesos.pedidos_de_informe as p")
    .leftJoin("sucesos.descargos_de_pedido as d", "d.pedido_id", "p.id")
    .select([sql<number>`count(p.id)::int`.as("pedidos"), sql<number>`count(d.id)::int`.as("descargos")])
    .where("p.suceso_id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  return { sucesoId, pedidos: fila.pedidos, descargos: fila.descargos };
}

/** Los pedidos que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarPedidosDeInforme(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDePedidos = {},
): Promise<{ pedidos: PedidoDeInformeListado[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDePedidos(deps.db)
    .innerJoin("sucesos.sucesos as s", "s.id", "p.suceso_id")
    .select(["s.numero", "s.linea", "s.ramal"])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.pendientes) consulta = consulta.where("d.id", "is", null);
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ahora = ahoraDe(deps);
  return {
    pedidos: pagina.map((f) => ({
      ...visibleDe(f as FilaDePedido, ahora),
      numero: f.numero,
      linea: f.linea,
      ramal: f.ramal,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Un descargo por su id: cuándo se firmó y se recibió, sin su contenido. */
export async function leerDescargo(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  descargoId: string,
): Promise<DescargoVisible> {
  const fila = await deps.db
    .selectFrom("sucesos.descargos_de_pedido")
    .select(["id", "pedido_id", "suceso_id", "firmado_en", "recibido_en"])
    .where("id", "=", descargoId)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(DESCARGO, descargoId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: DESCARGO, id: descargoId });
  const { fila: pedido } = await pedidoAutorizado(deps.db, usuario, "leer", fila.pedido_id);
  const recibidoEn = new Date(fila.recibido_en);
  return {
    id: fila.id,
    pedidoId: fila.pedido_id,
    sucesoId: fila.suceso_id,
    firmadoEn: iso(fila.firmado_en),
    recibidoEn: iso(recibidoEn),
    enPlazo: recibidoEn.getTime() <= new Date(visibleDe(pedido, ahoraDe(deps)).vence).getTime(),
  };
}
