// La hora de la toma de posesión de cada línea (REQ-TRA-001; T2-87; contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3). La
// carga una persona de la concesionaria con su respaldo y la confirma otra: recién ahí rige. Cambiarla sigue el mismo
// camino, con motivo; los pedidos confirmados son el historial.
//
// El acta confirmada de la red se lee una sola vez, al cargar la hora, dentro de la transacción (READ COMMITTED) y en
// este orden: candado propio de la línea, `actaDeLaRed` (que toma el de la red y espera a una confirmación en curso),
// comparar, y recién ahí escribir y auditar. Auditar antes podría trabarse con la confirmación de la red, que tiene su
// candado cuando pide la cabeza de la auditoría. Confirmar no la vuelve a leer: el acta confirmada no cambia, y lo que
// rige es idéntico al pedido (lo exige la base). Quien necesite la hora lee esta tabla, nunca el acta.
//
// Autorización por recurso (contrato 7.2.10.2): por id, primero `exigir` (404 fuera del alcance) y después la separación
// de funciones (403).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Accion, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import { type DatosTomaDePosesionCargada, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import {
  type DiferenciaConLaConfiguracion,
  diferenciaConLaConfiguracion,
  type EstadoDePedidoDeToma,
  enHoraOficial,
  exigirElActaDeLaRed,
  exigirMotivoDelCambio,
  exigirOtraPersona,
  exigirPedidoPendiente,
  type HoraDeLaToma,
  instanteDeLaToma,
  motivoDelDescarte,
  pedidoPendiente,
  sinLecturaDelActa,
  validarHoraDeLaToma,
} from "../dominio/tomaDePosesion.ts";
import {
  actorDe,
  alcanceDeLectura,
  condicionDeLinea,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
  type PuertoDeLaTomaDePosesion,
  type Trx,
} from "./comun.ts";

export type NuevaHoraDeLaToma = Omit<HoraDeLaToma, "motivo"> & { motivo?: string | null };

/** Lo que comparten la hora cargada y la que rige. */
type Hora = {
  id: string;
  empresaId: string;
  linea: string;
  version: number;
  /** Del acta que confirmó la red. */
  fechaDelActa: string;
  referenciaDelActa: string;
  /** El instante, en la hora oficial argentina: `2027-03-01T10:30:00-03:00`. */
  tomaDePosesion: string;
  respaldo: string;
  /** Si la configuración de la concesión dice otra hora: se informa y manda esta. */
  diferenciaConLaConfiguracion: DiferenciaConLaConfiguracion | null;
};

export type PedidoDeTomaDePosesion = Hora & {
  motivo: string | null;
  estado: EstadoDePedidoDeToma;
  cargadoPor: string;
  cargadoEn: string;
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoDelDescarte: string | null;
};

export type TomaDePosesion = Hora & {
  pedidoId: string;
  cargadaPor: string;
  confirmadaPor: string;
  confirmadaEn: string;
};

const TIPO_PEDIDO = "Hora de la toma de posesión cargada";
const TIPO_TOMA = "Toma de posesión";
const recursoDelPedido = (id: string) => `trafico.pedido-de-toma-de-posesion/${id}`;
const recursoDeLaToma = (id: string) => `trafico.toma-de-posesion/${id}`;

const DETALLE = "La hora de la toma de posesión la carga, la confirma y la descarta solo la concesionaria";

/** Sin el puerto falla cerrado: 503, nunca como si la línea no tuviera acta. */
function puertoDe(deps: DependenciasDeTrafico): PuertoDeLaTomaDePosesion {
  if (!deps.tomaDePosesion) throw sinLecturaDelActa();
  return deps.tomaDePosesion;
}

const ahoraDe = (deps: DependenciasDeTrafico) => (deps.reloj ?? relojDelSistema).ahora();

/** Ordena todo lo que se escribe de la toma de posesión de una línea, hasta el fin de la transacción. */
const candadoDeLaLinea = (trx: Trx, linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`trafico.toma-de-posesion/${linea}`}, 0))`.execute(trx);

const consultaDePedidos = (db: Db | Trx) =>
  db
    .selectFrom("trafico.pedidos_de_toma_de_posesion as p")
    .selectAll("p")
    .select(sql<string>`p.fecha_del_acta::text`.as("fecha"));
const consultaDeTomas = (db: Db | Trx) =>
  db
    .selectFrom("trafico.tomas_de_posesion as t")
    .selectAll("t")
    .select(sql<string>`t.fecha_del_acta::text`.as("fecha"));

type FilaDePedido = Awaited<ReturnType<ReturnType<typeof consultaDePedidos>["executeTakeFirstOrThrow"]>>;
type FilaDeToma = Awaited<ReturnType<ReturnType<typeof consultaDeTomas>["executeTakeFirstOrThrow"]>>;

const horaDe = (puerto: PuertoDeLaTomaDePosesion, f: FilaDePedido | FilaDeToma): Hora => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  version: f.version,
  fechaDelActa: f.fecha,
  referenciaDelActa: f.referencia_del_acta,
  tomaDePosesion: enHoraOficial(f.toma_de_posesion),
  respaldo: f.respaldo,
  diferenciaConLaConfiguracion: diferenciaConLaConfiguracion(f.toma_de_posesion, puerto.concesion.tomaDePosesion),
});

const pedidoDe = (puerto: PuertoDeLaTomaDePosesion, f: FilaDePedido): PedidoDeTomaDePosesion => ({
  ...horaDe(puerto, f),
  motivo: f.motivo,
  estado: f.estado,
  cargadoPor: f.cargado_por,
  cargadoEn: f.cargado_en.toISOString(),
  respondidoPor: f.respondido_por,
  respondidoEn: f.respondido_en?.toISOString() ?? null,
  motivoDelDescarte: f.motivo_del_descarte,
});

const tomaDe = (puerto: PuertoDeLaTomaDePosesion, f: FilaDeToma): TomaDePosesion => ({
  ...horaDe(puerto, f),
  pedidoId: f.pedido_id,
  cargadaPor: f.cargada_por,
  confirmadaPor: f.confirmada_por,
  confirmadaEn: f.confirmada_en.toISOString(),
});

const publicado = (p: PedidoDeTomaDePosesion): DatosTomaDePosesionCargada => ({
  pedidoId: p.id,
  empresaId: p.empresaId,
  linea: p.linea,
  version: p.version,
  fechaDelActa: p.fechaDelActa,
  referenciaDelActa: p.referenciaDelActa,
  tomaDePosesion: p.tomaDePosesion,
  respaldo: p.respaldo,
  motivo: p.motivo,
});

/** Es de la línea entera: el recurso no tiene ramal. */
const exigirSobre = (
  usuario: Usuario,
  accion: Accion,
  tipo: string,
  { id, empresa_id: empresa, linea }: { id: string; empresa_id: string; linea: string },
) => exigir(usuario, accion, { tipo, id, empresa, linea });

async function pedidoAutorizado(db: Db | Trx, usuario: Usuario, accion: Accion, id: string): Promise<FilaDePedido> {
  const fila = await consultaDePedidos(db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO_PEDIDO, id);
  exigirSobre(usuario, accion, TIPO_PEDIDO, fila);
  return fila;
}

/** La que rige en una línea, si ya se fijó. Hay una fila por línea. */
const tomaDeLaLinea = (db: Db | Trx, linea: string) =>
  consultaDeTomas(db).where("t.linea", "=", linea).executeTakeFirst();

/**
 * Quién puede cargar la hora de una línea, antes de mirar el resto del cuerpo: la concesionaria (403 a los demás) y con
 * la línea en su alcance (404). La ruta lo llama antes de validar el esquema, como `exigirPermisoDeAlta`.
 */
export function exigirPermisoDeCarga(deps: DependenciasDeTrafico, usuario: Usuario, linea: unknown): void {
  const { empresa } = puertoDe(deps).concesion;
  exigirConcesionario(usuario, empresa, DETALLE);
  exigir(usuario, "escribir", { tipo: TIPO_TOMA, empresa, ...(typeof linea === "string" ? { linea } : {}) });
}

/**
 * Carga la hora de la toma de posesión de una línea, o el cambio de la que rige, y la deja pendiente de otra persona.
 * 409 sin acta confirmada en la red, con otra fecha que la del acta o con otra hora pendiente; 422 sin motivo si la línea
 * ya tiene una.
 */
export async function cargarTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  entrada: NuevaHoraDeLaToma,
): Promise<PedidoDeTomaDePosesion> {
  const puerto = puertoDe(deps);
  exigirPermisoDeCarga(deps, usuario, entrada.linea);
  const datos = validarHoraDeLaToma(entrada);
  const id = nuevoId("ptp");
  return enTransaccion(deps.db, async (trx) => {
    await candadoDeLaLinea(trx, datos.linea);
    const acta = exigirElActaDeLaRed(datos, await puerto.actaDeLaRed(trx, { linea: datos.linea }));
    const pendiente = await consultaDePedidos(trx)
      .where("p.linea", "=", datos.linea)
      .where("p.estado", "=", "pendiente")
      .executeTakeFirst();
    if (pendiente) throw pedidoPendiente(datos.linea);
    const vigente = await tomaDeLaLinea(trx, datos.linea);
    if (vigente) exigirMotivoDelCambio(datos.motivo);
    await trx
      .insertInto("trafico.pedidos_de_toma_de_posesion")
      .values({
        id,
        empresa_id: usuario.empresa,
        linea: datos.linea,
        version: (vigente?.version ?? 0) + 1,
        fecha_del_acta: acta.fechaDelActa,
        referencia_del_acta: acta.referenciaDelActa,
        toma_de_posesion: instanteDeLaToma(datos),
        respaldo: datos.respaldo,
        motivo: datos.motivo,
        cargado_por: actorDe(usuario),
        cargado_en: ahoraDe(deps),
      })
      .execute();
    const pedido = pedidoDe(puerto, await consultaDePedidos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelPedido(id),
      despues: pedido,
    });
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.tomaDePosesionCargada, datos: publicado(pedido) });
    return pedido;
  });
}

type Respuesta = { estado: "confirmado" } | { estado: "descartado"; motivo: string };

/**
 * Responde una hora pendiente. Autoriza antes de tomar el candado y con él tomado vuelve a leer: si otra persona la
 * respondió mientras tanto, 409.
 */
async function responder<T>(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  respuesta: () => Respuesta,
  trabajo: (trx: Trx, puerto: PuertoDeLaTomaDePosesion, pedido: PedidoDeTomaDePosesion) => Promise<T>,
): Promise<T> {
  const puerto = puertoDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const vista = await pedidoAutorizado(trx, usuario, "escribir", id);
    exigirConcesionario(usuario, puerto.concesion.empresa, DETALLE);
    const como = respuesta();
    if (como.estado === "confirmado") exigirOtraPersona(vista.cargado_por, actorDe(usuario));
    await candadoDeLaLinea(trx, vista.linea);
    const antes = await pedidoAutorizado(trx, usuario, "escribir", id);
    exigirPedidoPendiente(antes.estado);
    await trx
      .updateTable("trafico.pedidos_de_toma_de_posesion")
      .set({
        estado: como.estado,
        respondido_por: actorDe(usuario),
        respondido_en: ahoraDe(deps),
        motivo_del_descarte: como.estado === "descartado" ? como.motivo : null,
      })
      .where("id", "=", id)
      .execute();
    const pedido = pedidoDe(puerto, await consultaDePedidos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: como.estado === "confirmado" ? "confirmar" : "descartar",
      recurso: recursoDelPedido(id),
      antes: pedidoDe(puerto, antes),
      despues: pedido,
    });
    return trabajo(trx, puerto, pedido);
  });
}

/**
 * Confirma la hora otra persona que la que la cargó (403 si es la misma) y desde ahí rige: crea la fila de la línea o
 * cambia la que hay, en la misma transacción, con su auditoría y su evento.
 */
export async function confirmarTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
): Promise<TomaDePosesion> {
  return responder(
    deps,
    usuario,
    id,
    () => ({ estado: "confirmado" }),
    async (trx, puerto, pedido) => {
      const vigente = await tomaDeLaLinea(trx, pedido.linea);
      const valores = {
        version: pedido.version,
        fecha_del_acta: pedido.fechaDelActa,
        referencia_del_acta: pedido.referenciaDelActa,
        toma_de_posesion: new Date(pedido.tomaDePosesion),
        respaldo: pedido.respaldo,
        pedido_id: pedido.id,
        cargada_por: pedido.cargadoPor,
        confirmada_por: pedido.respondidoPor as string,
        confirmada_en: new Date(pedido.respondidoEn as string),
      };
      if (vigente) {
        await trx.updateTable("trafico.tomas_de_posesion").set(valores).where("id", "=", vigente.id).execute();
      } else {
        await trx
          .insertInto("trafico.tomas_de_posesion")
          .values({ id: nuevoId("tdp"), empresa_id: pedido.empresaId, linea: pedido.linea, ...valores })
          .execute();
      }
      const antes = vigente ? tomaDe(puerto, vigente) : null;
      const toma = tomaDe(puerto, (await tomaDeLaLinea(trx, pedido.linea)) as FilaDeToma);
      await auditar<TablasDeTrafico>(trx, {
        actor: actorDe(usuario),
        accion: antes ? "modificar" : "crear",
        recurso: recursoDeLaToma(toma.id),
        ...(antes ? { antes } : {}),
        despues: toma,
      });
      await publicar(trx, {
        ...EVENTOS_DE_TRAFICO.tomaDePosesionFijada,
        datos: { ...publicado(pedido), tomaDePosesionId: toma.id, anterior: antes?.tomaDePosesion ?? null },
      });
      return toma;
    },
  );
}

/** Descarta una hora pendiente, con motivo (422 si falta): también quien la cargó. La línea se puede volver a cargar. */
export async function descartarTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
): Promise<PedidoDeTomaDePosesion> {
  const comoSeDescarta = (): Respuesta => ({ estado: "descartado", motivo: motivoDelDescarte(entrada.motivo) });
  return responder(deps, usuario, id, comoSeDescarta, async (trx, _puerto, pedido) => {
    await publicar(trx, {
      ...EVENTOS_DE_TRAFICO.tomaDePosesionDescartada,
      datos: { ...publicado(pedido), motivoDelDescarte: pedido.motivoDelDescarte as string },
    });
    return pedido;
  });
}

/** Una hora cargada, por id; si no existe o es de otro alcance, 404. */
export async function leerPedidoDeTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
): Promise<PedidoDeTomaDePosesion> {
  return pedidoDe(puertoDe(deps), await pedidoAutorizado(deps.db, usuario, "leer", id));
}

export type FiltroDePedidosDeToma = {
  linea?: string;
  estado?: EstadoDePedidoDeToma;
  despuesDe?: string;
  limite?: number;
};

/** Las horas cargadas que el usuario puede ver, las últimas primero: las confirmadas son el historial de la línea. */
export async function listarPedidosDeTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: FiltroDePedidosDeToma = {},
): Promise<{ pedidos: PedidoDeTomaDePosesion[]; siguiente: string | null }> {
  const puerto = puertoDe(deps);
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDePedidos(deps.db)
    .where(condicionDeLinea(alcanceDeLectura(filtroDeAlcance(usuario, "leer")), "p"))
    .orderBy("p.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.estado) consulta = consulta.where("p.estado", "=", filtro.estado);
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    consulta = consulta.where("p.orden", "<", (eb) =>
      eb.selectFrom("trafico.pedidos_de_toma_de_posesion as d").select("d.orden").where("d.id", "=", despuesDe),
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    pedidos: pagina.map((f) => pedidoDe(puerto, f)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** La toma de posesión que rige, por id; si no existe o es de otro alcance, 404. */
export async function leerTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
): Promise<TomaDePosesion> {
  const fila = await consultaDeTomas(deps.db).where("t.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO_TOMA, id);
  exigirSobre(usuario, "leer", TIPO_TOMA, fila);
  return tomaDe(puertoDe(deps), fila);
}

/** Las que rigen, de las líneas que el usuario puede ver: a lo sumo una por línea, así que no se pagina. */
export async function listarTomasDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: { linea?: string } = {},
): Promise<{ tomas: TomaDePosesion[] }> {
  const puerto = puertoDe(deps);
  let consulta = consultaDeTomas(deps.db)
    .where(condicionDeLinea(alcanceDeLectura(filtroDeAlcance(usuario, "leer")), "t"))
    .orderBy("t.linea");
  if (filtro.linea) consulta = consulta.where("t.linea", "=", filtro.linea);
  return { tomas: (await consulta.execute()).map((f) => tomaDe(puerto, f)) };
}
