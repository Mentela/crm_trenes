// El inventario inicial lo pide congelar una persona y lo confirma otra (T1-476; REQ-BIE-006; PBCG 2.1.1.1; contrato
// 5.4.2 y 9.6.7; plan/decisiones.md, 2026-12-25). El pedido lleva la fecha y la referencia del Acta de TdP y la huella de
// lo que se va a congelar; no congela nada. Otro usuario del concesionario lo confirma, y ahí se congela, o lo rechaza
// con motivo; quien pidió lo puede retirar.
//
// Todos los cambios toman primero el candado del informe de la empresa y la línea, y
// recién ahí leen el pedido: dos a la vez se ordenan y la segunda ve cómo quedó. Al pedir y al confirmar sigue el orden de
// T1-432: ese candado, después el de la red (`loQueSeCongela`), y recién ahí auditar y escribir.
//
// Autorización por recurso (contrato 7.2.10.2): solo el concesionario, los pedidos de su empresa y con alcance sobre la
// línea entera; si no, 404 que nombra el pedido.
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { type Accion, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { fechaArgentina } from "../dominio/bienes.ts";
import { nuevaSal } from "../dominio/huella.ts";
import { validarActa } from "../dominio/lineaDeBase.ts";
import {
  type EstadoDePedidoDeCongelamiento,
  exigirConcesionarioDelPedido,
  exigirMismoContenido,
  exigirPedidoAbierto,
  exigirQueRespondaOtraPersona,
  exigirQueRetireQuienPidio,
  exigirSalDelPedido,
  motivoDelPedido,
  pedidoYaAbierto,
} from "../dominio/pedidoDeCongelamiento.ts";
import { recursoDelInventario } from "./actaDelInventario.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { candadoDeLasConstataciones } from "./candadoDeLasConstataciones.ts";
import { type Db, instante, limiteDeListado, sinCitarLaFila, type Trx } from "./comun.ts";
import { type ConstatacionesMarcadas, marcarAnterioresALaTdp } from "./constatacionesAnterioresALaTdp.ts";
import {
  type ContenidoDelInventarioInicial,
  contenidoDelInventario,
  guardarInventarioInicial,
  loQueSeCongela,
  type PedidoDeCongelamiento,
} from "./inventarioInicial.ts";
import { candadoDelInforme } from "./observaciones.ts";
import {
  asentarPedido,
  consultaDePedidos,
  type PedidoDeCongelar,
  pedidoAbierto,
  pedidoDe,
  pedidoPorId,
  salDelPedido,
  terminarPedido,
} from "./pedidoDeCongelamientoGuardado.ts";

export type { PedidoDeCongelar } from "./pedidoDeCongelamientoGuardado.ts";

const TIPO = "PedidoDeCongelamiento";

/** El pedido y, mientras esté abierto, lo que se congelaría al confirmarlo ahora. */
export type PedidoDeCongelarConSuContenido = PedidoDeCongelar & {
  seCongela: {
    contenido: ContenidoDelInventarioInicial;
    huella: string;
    /** Ya no es lo que se pidió, o el pedido es de antes del valor al azar (T1-564): confirmar responde 409. */
    cambio: boolean;
  } | null;
};

/** El pedido confirmado y las constataciones que quedaron anteriores a la TdP del inventario congelado (T1-369). */
export type PedidoConfirmado = PedidoDeCongelar & { constatacionesAnterioresALaTdp: ConstatacionesMarcadas };

export type FiltroDePedidosDeCongelamiento = {
  linea?: string;
  estado?: EstadoDePedidoDeCongelamiento;
  /** Solo los que el usuario puede responder: abiertos y pedidos por otra persona. */
  porResponder?: boolean;
  despuesDe?: string;
  limite?: number;
};

/** El pedido de la empresa del usuario, con alcance sobre su línea entera; si no, el mismo 404 que si no existiera. */
async function pedidoAutorizado(db: Db | Trx, usuario: Usuario, accion: Accion, id: string): Promise<PedidoDeCongelar> {
  const pedido = await pedidoPorId(db, id);
  if (!pedido || pedido.empresaId !== usuario.empresa) throw noEncontrado(TIPO, id);
  try {
    exigir(usuario, accion, recursoDelInventario(pedido));
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEncontrado(TIPO, id);
    throw error;
  }
  return pedido;
}

/**
 * Responde un pedido abierto. Autoriza antes de tomar el candado, y con él tomado vuelve a leer el pedido: si otra
 * persona lo respondió mientras tanto, 409. `exigirPersona` es la separación de funciones.
 */
async function responder<R extends PedidoDeCongelar>(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  exigirPersona: (pedidoPor: string, actor: string) => void,
  trabajo: (trx: Trx, pedido: PedidoDeCongelar) => Promise<R>,
): Promise<R> {
  exigirConcesionarioDelPedido(usuario);
  const { empresaId, linea, pedidoPor } = await pedidoAutorizado(deps.db, usuario, "escribir", id);
  exigirPersona(pedidoPor, actorDe(usuario));
  return sinCitarLaFila(
    enTransaccion(deps.db, async (trx) => {
      await candadoDelInforme(trx, empresaId, linea);
      const pedido = await pedidoAutorizado(trx, usuario, "escribir", id);
      exigirPedidoAbierto(pedido.estado);
      return trabajo(trx, pedido);
    }),
  );
}

/**
 * Pide congelar el inventario inicial de la línea con la fecha y la referencia del Acta de TdP (422 `acta-invalida`). No
 * congela nada: guarda la huella de lo que se congelaría. Exige lo mismo que congelar: el informe conjunto cerrado
 * (422), que no esté congelado y la misma acta que la red, si ya la confirmó (409). Uno solo abierto por línea (409).
 * Cada pedido lleva su valor al azar, que entra en la huella y se guarda reservado (T1-564; Ley 25.326, arts. 4 y 9).
 */
export async function pedirCongelamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: PedidoDeCongelamiento,
): Promise<PedidoDeCongelar> {
  exigirConcesionarioDelPedido(usuario);
  const ahora = ahoraDe(deps);
  const empresa = usuario.empresa;
  const { linea } = entrada;
  exigir(usuario, "escribir", recursoDelInventario({ empresaId: empresa, linea }));
  const acta = validarActa(entrada, fechaArgentina(ahora));
  const sal = nuevaSal();
  const pedir = enTransaccion(deps.db, async (trx) => {
    const { contenido, huella } = await loQueSeCongela(trx, deps, empresa, linea, acta, sal);
    if (await pedidoAbierto(trx, empresa, linea)) throw pedidoYaAbierto(linea);
    const id = nuevoId("pci");
    const pedidoPor = actorDe(usuario);
    await trx
      .insertInto("bienes.pedidos_de_congelamiento")
      .values({
        id,
        empresa_id: empresa,
        linea,
        informe_conjunto_id: contenido.informeConjuntoId,
        fecha_del_acta: acta.fechaDelActa,
        referencia_del_acta: acta.referenciaDelActa,
        huella,
        sal,
        pedido_por: pedidoPor,
        pedido_en: ahora,
      })
      .execute();
    const pedido = (await pedidoPorId(trx, id)) as PedidoDeCongelar;
    await asentarPedido(trx, pedido, { autor: pedidoPor, en: instante(ahora) });
    return pedido;
  });
  return sinCitarLaFila(pedir);
}

/**
 * Confirma el pedido otra persona del concesionario y congela el inventario inicial, sin vuelta atrás. Con el candado
 * tomado vuelve a comparar con el acta de la red y a calcular la huella: si alguna no es la del pedido, 409 y no congela
 * nada. El valor al azar es el guardado al pedir; sin él, 409 (T1-564). El inventario y el pedido se escriben en la misma
 * transacción, con su auditoría y sus eventos.
 *
 * Contrato 9.6.7 y 5.4.2 (T1-369): en la misma transacción marca las constataciones de la AC ya adjuntas que quedan
 * anteriores a la TdP que pasa a regir. El candado de las constataciones de la empresa va después del del informe y antes
 * del de la red y de auditar: adjuntar un acta también lo toma antes de auditar.
 */
export async function confirmarCongelamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<PedidoConfirmado> {
  return responder(deps, usuario, id, exigirQueRespondaOtraPersona, async (trx, pedido) => {
    const { empresaId, linea, fechaDelActa, referenciaDelActa } = pedido;
    await candadoDeLasConstataciones(trx, empresaId, "exclusivo");
    const sal = exigirSalDelPedido(await salDelPedido(trx, id));
    const aCongelar = await loQueSeCongela(trx, deps, empresaId, linea, { fechaDelActa, referenciaDelActa }, sal);
    exigirMismoContenido(pedido.huella, aCongelar.huella);
    const quien = { autor: actorDe(usuario), ahora: ahoraDe(deps) };
    const inventarioId = await guardarInventarioInicial(trx, aCongelar, quien, pedido);
    const bienes = aCongelar.contenido.bienes.map((b) => b.bienId);
    const marcadas = await marcarAnterioresALaTdp(trx, usuario, { id: inventarioId, empresaId, linea, bienes }, quien);
    const confirmado = await terminarPedido(trx, id, { estado: "confirmado", inventarioId }, quien);
    return { ...confirmado, constatacionesAnterioresALaTdp: marcadas };
  });
}

/** Rechaza el pedido otra persona del concesionario, con su motivo (422 si falta). La línea se puede volver a pedir. */
export async function rechazarCongelamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
): Promise<PedidoDeCongelar> {
  return responder(deps, usuario, id, exigirQueRespondaOtraPersona, (trx) =>
    terminarPedido(
      trx,
      id,
      { estado: "rechazado", motivo: motivoDelPedido(entrada.motivo) },
      { autor: actorDe(usuario), ahora: ahoraDe(deps) },
    ),
  );
}

/** Retira el pedido quien lo pidió, con su motivo (422 si falta). La línea se puede volver a pedir. */
export async function retirarPedidoDeCongelamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
): Promise<PedidoDeCongelar> {
  return responder(deps, usuario, id, exigirQueRetireQuienPidio, (trx) =>
    terminarPedido(
      trx,
      id,
      { estado: "retirado", motivo: motivoDelPedido(entrada.motivo) },
      { autor: actorDe(usuario), ahora: ahoraDe(deps) },
    ),
  );
}

/** Un pedido y, si está abierto, lo que se congelaría ahora, para mirarlo antes de confirmar. */
export async function leerPedidoDeCongelamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<PedidoDeCongelarConSuContenido> {
  exigirConcesionarioDelPedido(usuario);
  const pedido = await pedidoAutorizado(deps.db, usuario, "leer", id);
  if (pedido.estado !== "abierto") return { ...pedido, seCongela: null };
  const sal = await salDelPedido(deps.db, id);
  const { contenido, huella } = await contenidoDelInventario(deps.db, pedido.empresaId, pedido.linea, pedido, sal);
  return { ...pedido, seCongela: { contenido, huella, cambio: sal === null || huella !== pedido.huella } };
}

/** Los pedidos que el usuario puede ver (empresa y alcance filtrados en SQL), paginados por id. */
export async function listarPedidosDeCongelamiento(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDePedidosDeCongelamiento = {},
): Promise<{ pedidos: PedidoDeCongelar[]; siguiente: string | null }> {
  exigirConcesionarioDelPedido(usuario);
  const limite = limiteDeListado(filtro.limite);
  const alcance = condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea" });
  let consulta = consultaDePedidos(deps.db)
    .where("p.empresa_id", "=", usuario.empresa)
    .where(alcance.enAlias("p"))
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.estado) consulta = consulta.where("p.estado", "=", filtro.estado);
  if (filtro.porResponder) {
    consulta = consulta
      .where("p.estado", "=", "abierto")
      .where(sql<boolean>`not bienes.es_la_misma_persona(p.pedido_por, ${actorDe(usuario)})`);
  }
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    pedidos: pagina.map(pedidoDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
