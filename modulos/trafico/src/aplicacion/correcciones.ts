// La corrección de la hora de un paso ya informado (REQ-TRA-001; T2-101; contrato 5.5.2). La pide una persona de la
// concesionaria con motivo y respaldo y la confirma otra: recién ahí vale. No toca el paso, ni su auditoría, ni su marca de
// desfase: la vista `pasos_de_circulacion` da la hora que vale a todo lo que decide de quién es un hecho.
//
// Pedirla, confirmarla y descartarla toman el candado de la línea, el mismo de las transiciones y de la hora de la toma: si
// hay un pedido de cambio de esa hora, su confirmación vuelve a contar con las horas corregidas y da 409 si cambió algo.
//
// Autorización por recurso (contrato 7.2.10.2): primero el tren (404 si es ajeno) y después la separación de funciones (403).
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Accion, Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosCorreccionDeHora, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import type { EstadoDeCirculacion } from "../dominio/circulaciones.ts";
import {
  type CambioPorLaCorreccion,
  cambioPorLaCorreccion,
  correccionPendiente,
  exigirLosMismosLados,
  exigirQueCorrija,
  ladosDe,
  motivoDelDescarteDeLaCorreccion,
  type NuevaCorreccion,
  PATRON_DE_ID_DE_PASO,
  validarCorreccion,
} from "../dominio/correcciones.ts";
import {
  type EstadoDePedidoDeToma,
  enHoraOficial,
  exigirOtraPersona,
  exigirPedidoPendiente,
} from "../dominio/tomaDePosesion.ts";
import { exigirSobreElTren, visiblesPara } from "./circulaciones.ts";
import {
  actorDe,
  ahoraDe,
  candadoDeLaLinea,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
  soloVeLasSuyas,
  type Trx,
} from "./comun.ts";
import { puertoDe } from "./tomaDePosesion.ts";

export type { NuevaCorreccion } from "../dominio/correcciones.ts";

type CorreccionGuardada = {
  id: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  ramal: string;
  circulacionId: string;
  tren: string;
  transicionId: string;
  /** El orden del paso y el estado al que pasó. */
  orden: number;
  hacia: EstadoDeCirculacion;
  /** Vale la confirmada de mayor versión. */
  version: number;
  /** La original, como la informaron: no cambia. */
  horaDelHecho: string;
  /** La que valía al pedirla: la original o la de la corrección anterior. */
  horaAnterior: string;
  horaCorregida: string;
  cambioDeLado: CambioPorLaCorreccion;
  motivo: string;
  respaldo: string;
  estado: EstadoDePedidoDeToma;
  pedidoPor: string;
  pedidoEn: string;
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoDelDescarte: string | null;
};
/** En las respuestas, los textos libres son `null` si no se le muestran a quien pregunta. */
export type CorreccionDeHora = Omit<CorreccionGuardada, "motivo" | "respaldo"> & {
  motivo: string | null;
  respaldo: string | null;
};

const TIPO = "Corrección de la hora de un paso";
const TIPO_DEL_PASO = "Paso de una circulación";
const DETALLE = "La hora de un paso la corrige solo la concesionaria: la pide una persona y la confirma otra";
const recursoDe = (id: string) => `trafico.pedido-de-correccion-de-hora/${id}`;

const consultaDeCorrecciones = (db: Db | Trx) =>
  db
    .selectFrom("trafico.pedidos_de_correccion_de_hora as p")
    .innerJoin("trafico.pasos_de_circulacion as t", "t.id", "p.transicion_id")
    .innerJoin("trafico.circulaciones as c", "c.id", "p.circulacion_id")
    .leftJoin("trafico.tomas_de_posesion as r", "r.linea", "p.linea")
    .selectAll("p")
    .select([
      "t.orden as orden_del_paso",
      "t.hacia",
      "t.hora_del_hecho",
      "t.hora_vigente",
      "c.tren",
      "r.toma_de_posesion",
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeCorrecciones>["executeTakeFirstOrThrow"]>>;

const correccionDe = (f: Fila): CorreccionGuardada => ({
  id: f.id,
  empresaId: f.empresa_id,
  operadorEmpresaId: f.operador_empresa_id,
  linea: f.linea,
  ramal: f.ramal,
  circulacionId: f.circulacion_id,
  tren: f.tren,
  transicionId: f.transicion_id,
  orden: f.orden_del_paso,
  hacia: f.hacia,
  version: f.version,
  horaDelHecho: enHoraOficial(f.hora_del_hecho),
  horaAnterior: enHoraOficial(f.hora_anterior),
  horaCorregida: enHoraOficial(f.hora_corregida),
  cambioDeLado: cambioPorLaCorreccion(f.orden_del_paso, f),
  motivo: f.motivo,
  respaldo: f.respaldo,
  estado: f.estado,
  pedidoPor: f.pedido_por,
  pedidoEn: enHoraOficial(f.pedido_en),
  respondidoPor: f.respondido_por,
  respondidoEn: f.respondido_en && enHoraOficial(f.respondido_en),
  motivoDelDescarte: f.motivo_del_descarte,
});

/**
 * Contrato 7.2.10.2: un operador ve las dos horas de sus propios trenes, pero no los textos libres, que pueden hablar de
 * trenes ajenos. Van nulos siempre, que ahí es «no se muestra»: así tampoco se nota cuál tiene motivo de descarte.
 */
const SIN_LOS_TEXTOS = { motivo: null, respaldo: null, motivoDelDescarte: null };
const respuestaDe = (usuario: Usuario, correccion: CorreccionGuardada): CorreccionDeHora => ({
  ...correccion,
  ...(soloVeLasSuyas(usuario) ? SIN_LOS_TEXTOS : {}),
});

/** Sin los textos libres ni las personas: se leen por la ruta. Lo demás habla de un solo tren. */
const publicado = (c: CorreccionGuardada): DatosCorreccionDeHora => ({
  pedidoId: c.id,
  empresaId: c.empresaId,
  operadorEmpresaId: c.operadorEmpresaId,
  linea: c.linea,
  ramal: c.ramal,
  circulacionId: c.circulacionId,
  tren: c.tren,
  transicionId: c.transicionId,
  orden: c.orden,
  hacia: c.hacia,
  version: c.version,
  horaDelHecho: c.horaDelHecho,
  horaAnterior: c.horaAnterior,
  horaCorregida: c.horaCorregida,
  cambioDeLado: c.cambioDeLado,
});

const consultaDelPaso = (db: Db | Trx, id: string) =>
  db
    .selectFrom("trafico.pasos_de_circulacion as t")
    .leftJoin("trafico.tomas_de_posesion as r", "r.linea", "t.linea")
    .selectAll("t")
    .select("r.toma_de_posesion")
    .where("t.id", "=", id);

/** El paso, si el tren es del alcance del usuario (404) y es de la concesionaria (403, también al operador que lo corre). */
async function pasoAutorizado(db: Db | Trx, usuario: Usuario, id: string) {
  const paso = await consultaDelPaso(db, id).executeTakeFirst();
  if (!paso) throw noEncontrado(TIPO_DEL_PASO, id);
  exigirSobreElTren(usuario, "escribir", TIPO_DEL_PASO, paso);
  exigirConcesionario(usuario, paso.empresa_id, DETALLE);
  return paso;
}

/**
 * Quién puede pedir una corrección, antes de mirar el resto del cuerpo. La ruta lo llama antes de validar el esquema: por
 * eso el id puede ser cualquier cosa, y uno mal escrito no llega a la base.
 */
export async function exigirPermisoDeCorregir(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  transicionId: unknown,
): Promise<void> {
  if (typeof transicionId === "string" && new RegExp(PATRON_DE_ID_DE_PASO).test(transicionId)) {
    await pasoAutorizado(deps.db, usuario, transicionId);
  } else {
    exigirConcesionario(usuario, puertoDe(deps).concesion.empresa, DETALLE);
  }
}

const releer = async (trx: Trx, id: string) =>
  correccionDe(await consultaDeCorrecciones(trx).where("p.id", "=", id).executeTakeFirstOrThrow());

/**
 * Pide la corrección de la hora de un paso y la deja pendiente de otra persona: todavía no cambia nada. La respuesta dice si
 * el hecho y el tren cambian de lado, y de cuál a cuál. 409 si el paso ya tiene otra pendiente; 422 sin motivo o respaldo,
 * con una hora que no pasó o que es la misma.
 */
export async function pedirCorreccion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  entrada: NuevaCorreccion,
): Promise<CorreccionDeHora> {
  const pedidoEn = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const { linea } = await pasoAutorizado(trx, usuario, entrada.transicionId);
    const { horaCorregida, motivo, respaldo } = validarCorreccion(entrada, pedidoEn);
    await candadoDeLaLinea(trx, linea);
    // Con el candado tomado: la hora que vale y la toma de posesión de ahora.
    const paso = await consultaDelPaso(trx, entrada.transicionId).executeTakeFirstOrThrow();
    exigirQueCorrija(
      { linea: paso.linea, orden: paso.orden, horaVigente: paso.hora_vigente },
      { linea: entrada.linea, horaCorregida },
    );
    const anteriores = await trx
      .selectFrom("trafico.pedidos_de_correccion_de_hora")
      .select("estado")
      .where("transicion_id", "=", paso.id)
      .where("estado", "<>", "descartado")
      .execute();
    if (anteriores.some((a) => a.estado === "pendiente")) throw correccionPendiente();
    const id = nuevoId("pch");
    await trx
      .insertInto("trafico.pedidos_de_correccion_de_hora")
      .values((eb) => ({
        id,
        transicion_id: paso.id,
        circulacion_id: paso.circulacion_id,
        empresa_id: paso.empresa_id,
        operador_empresa_id: paso.operador_empresa_id,
        linea: paso.linea,
        ramal: paso.ramal,
        version: anteriores.length + 1,
        // De la base a la base: por `Date` perdería los microsegundos.
        hora_anterior: eb
          .selectFrom("trafico.pasos_de_circulacion")
          .select("hora_vigente")
          .where("id", "=", paso.id)
          .$asScalar(),
        hora_corregida: horaCorregida,
        ...ladosDe(paso.hora_vigente, horaCorregida, paso.toma_de_posesion),
        motivo,
        respaldo,
        pedido_por: actorDe(usuario),
        pedido_en: pedidoEn,
      }))
      .execute();
    const correccion = await releer(trx, id);
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDe(id),
      despues: correccion,
    });
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.correccionDeHoraPedida, datos: publicado(correccion) });
    return respuestaDe(usuario, correccion);
  });
}

async function correccionAutorizada(db: Db | Trx, usuario: Usuario, accion: Accion, id: string): Promise<Fila> {
  const fila = await consultaDeCorrecciones(db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigirSobreElTren(usuario, accion, TIPO, fila);
  return fila;
}

/** Autoriza antes de tomar el candado y con él tomado vuelve a leer: si otra persona la respondió mientras tanto, 409. */
async function responder(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  como: { estado: "confirmado" } | { estado: "descartado"; motivo: () => string },
): Promise<CorreccionDeHora> {
  return enTransaccion(deps.db, async (trx) => {
    const vista = await correccionAutorizada(trx, usuario, "escribir", id);
    exigirConcesionario(usuario, vista.empresa_id, DETALLE);
    const confirma = como.estado === "confirmado";
    if (confirma) {
      exigirOtraPersona(
        vista.pedido_por,
        actorDe(usuario),
        "La corrección la confirma otro usuario de la concesionaria",
      );
    }
    const motivoDelDescarte = confirma ? null : como.motivo();
    await candadoDeLaLinea(trx, vista.linea);
    const antes = await correccionAutorizada(trx, usuario, "escribir", id);
    exigirPedidoPendiente(antes.estado);
    if (confirma) {
      exigirLosMismosLados(antes, ladosDe(antes.hora_vigente, antes.hora_corregida, antes.toma_de_posesion));
    }
    await trx
      .updateTable("trafico.pedidos_de_correccion_de_hora")
      .set({
        estado: como.estado,
        respondido_por: actorDe(usuario),
        respondido_en: ahoraDe(deps),
        motivo_del_descarte: motivoDelDescarte,
      })
      .where("id", "=", id)
      .execute();
    const correccion = await releer(trx, id);
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: confirma ? "confirmar" : "descartar",
      recurso: recursoDe(id),
      antes: correccionDe(antes),
      despues: correccion,
    });
    const evento = confirma
      ? EVENTOS_DE_TRAFICO.correccionDeHoraConfirmada
      : EVENTOS_DE_TRAFICO.correccionDeHoraDescartada;
    await publicar(trx, { ...evento, datos: publicado(correccion) });
    return respuestaDe(usuario, correccion);
  });
}

/**
 * Confirma la corrección otra persona que la que la pidió (403 si es la misma) y desde ahí vale la hora corregida: de quién
 * es el hecho, y el tren si es su primer paso, se vuelve a calcular al leer. 409 si ya no cambia de lado como decía el pedido.
 */
export const confirmarCorreccion = (deps: DependenciasDeTrafico, usuario: Usuario, id: string) =>
  responder(deps, usuario, id, { estado: "confirmado" });

/** Descarta una corrección pendiente, con motivo (422 si falta): también quien la pidió. */
export const descartarCorreccion = (
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
) =>
  responder(deps, usuario, id, {
    estado: "descartado",
    motivo: () => motivoDelDescarteDeLaCorreccion(entrada.motivo),
  });

/** Una corrección, por id; si no existe o es de un tren de otro alcance, 404. */
export async function leerCorreccion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
): Promise<CorreccionDeHora> {
  return respuestaDe(usuario, correccionDe(await correccionAutorizada(deps.db, usuario, "leer", id)));
}

export type FiltroDeCorrecciones = {
  linea?: string;
  estado?: EstadoDePedidoDeToma;
  circulacionId?: string;
  despuesDe?: string;
  limite?: number;
};

/** Las correcciones de los trenes que el usuario puede ver, las últimas primero. */
export async function listarCorrecciones(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: FiltroDeCorrecciones = {},
): Promise<{ correcciones: CorreccionDeHora[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const visibles = visiblesPara(usuario);
  let consulta = consultaDeCorrecciones(deps.db)
    .where(visibles("p"))
    .orderBy("p.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.estado) consulta = consulta.where("p.estado", "=", filtro.estado);
  if (filtro.circulacionId) consulta = consulta.where("p.circulacion_id", "=", filtro.circulacionId);
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    // Con el mismo alcance: el id de una ajena contesta igual que uno que no existe.
    consulta = consulta.where("p.orden", "<", (eb) =>
      eb
        .selectFrom("trafico.pedidos_de_correccion_de_hora as d")
        .select("d.orden")
        .where("d.id", "=", despuesDe)
        .where(visibles("d")),
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    correcciones: pagina.map((f) => respuestaDe(usuario, correccionDe(f))),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
