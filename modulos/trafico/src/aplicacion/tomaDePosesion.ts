// La hora de la toma de posesión de cada línea (REQ-TRA-001; T2-87; contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3). La
// carga una persona de la concesionaria con su respaldo y la confirma otra: recién ahí rige. Cambiarla sigue el mismo
// camino, con motivo; los pedidos confirmados son el historial. Cada pedido guarda cuántos trenes y hechos cambian de lado
// (T2-102): con el candado de la línea tomado se cuentan al pedirlo y otra vez al confirmarlo.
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
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosTomaDePosesionCargada, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import { ORDEN_DEL_PRIMER_HECHO } from "../dominio/circulaciones.ts";
import {
  type CambioDeLado,
  type CuentaConHuella,
  type CuentaDeCambios,
  cambiosDeLado,
  type DiferenciaConLaConfiguracion,
  diferenciaConLaConfiguracion,
  type EstadoDePedidoDeToma,
  enHoraOficial,
  exigirElActaDeLaRed,
  exigirLosMismosNumeros,
  exigirMotivoDelCambio,
  exigirOtraPersona,
  exigirPedidoPendiente,
  exigirQueYaPaso,
  exigirSinPropiasAntes,
  instanteDeLaToma,
  motivoDelDescarte,
  type NuevaHoraDeLaToma,
  pedidoPendiente,
  sinLecturaDelActa,
  validarHoraDeLaToma,
} from "../dominio/tomaDePosesion.ts";
import {
  actorDe,
  ahoraDe,
  alcanceDeLectura,
  candadoDeLaLinea,
  condicionDeLinea,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
  type PuertoDeLaTomaDePosesion,
  soloVeLasSuyas,
  type Trx,
} from "./comun.ts";

export type { NuevaHoraDeLaToma } from "../dominio/tomaDePosesion.ts";

/** Lo guardado que comparten la hora cargada y la que rige. */
type HoraGuardada = {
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
  /** Cuántos trenes y hechos cambian de lado con esta hora; `null` en un pedido anterior a la migración 0007. */
  cambianDeLado: CambioDeLado[] | null;
  /** Quien la pidió aceptó expresamente que hechos ya propios pasen a BCyL. */
  aceptaPropiasAntes: boolean;
};

type PedidoGuardado = HoraGuardada & {
  motivo: string | null;
  estado: EstadoDePedidoDeToma;
  cargadoPor: string;
  cargadoEn: string;
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoDelDescarte: string | null;
};

type TomaGuardada = HoraGuardada & {
  pedidoId: string;
  cargadaPor: string;
  confirmadaPor: string;
  confirmadaEn: string;
};

/**
 * Lo que solo llevan las respuestas: si la configuración de la concesión dice otra hora, se informa y manda la de la
 * línea. No va a la auditoría: se calcula con la configuración del momento, y la cadena, que no se corrige, mostraría un
 * cambio que nadie hizo.
 */
type ConDiferencia = { diferenciaConLaConfiguracion: DiferenciaConLaConfiguracion | null };
/** En las respuestas es `null` si no se le muestra a quien pregunta (`HORA_SIN_LO_DE_TODOS`). */
type AceptacionEnLaRespuesta = { aceptaPropiasAntes: boolean | null };
export type PedidoDeTomaDePosesion = Omit<PedidoGuardado, "aceptaPropiasAntes"> &
  AceptacionEnLaRespuesta &
  ConDiferencia;
export type TomaDePosesion = Omit<TomaGuardada, "aceptaPropiasAntes"> & AceptacionEnLaRespuesta & ConDiferencia;

const TIPO_PEDIDO = "Hora de la toma de posesión cargada";
const TIPO_TOMA = "Toma de posesión";
const recursoDelPedido = (id: string) => `trafico.pedido-de-toma-de-posesion/${id}`;
const recursoDeLaToma = (id: string) => `trafico.toma-de-posesion/${id}`;

const DETALLE = "La hora de la toma de posesión la carga, la confirma y la descarta solo la concesionaria";

/** Sin el puerto falla cerrado: 503, nunca como si la línea no tuviera acta. */
export function puertoDe(deps: DependenciasDeTrafico): PuertoDeLaTomaDePosesion {
  if (!deps.tomaDePosesion) throw sinLecturaDelActa();
  return deps.tomaDePosesion;
}

/**
 * Contrato 5.5.2: la hora de una línea no se corre más tarde que un hecho suyo que ya es propio (409). Se mira al cargar
 * el cambio, para avisar antes, y otra vez al confirmarlo: entre una cosa y la otra siguen circulando trenes. Con el
 * candado de la línea tomado, ninguna transición entra en el medio.
 *
 * Para que una sola hora corrida no frene el cambio, no se cuenta un paso con una hora anterior a las de todos los pasos
 * previos de su tren: no pudo pasar antes que ellos, así que alguna de esas horas está mal. Puede ser la suya o la de los
 * previos: con el primer paso a las 14:05 y los demás a las 10:10, 10:20 y 10:30, el de las 10:10 no frena aunque su hora
 * esté bien, y los otros dos sí. Lo que no frena pasa a BCyL igual, y por eso sale en los números (`contarCambios`). El
 * primer hecho cuenta siempre, porque de él sale de quién es el tren. «Interpretación: validar con el asesor».
 *
 * Todas las horas son las que valen: la corregida entre dos personas, si el paso la tiene (T2-101).
 */
async function exigirQueNoCorraLoPropio(trx: Trx, linea: string, vigente: Date, nueva: Date): Promise<void> {
  const { cuantos } = await trx
    .selectFrom("trafico.pasos_de_circulacion as t")
    .select((eb) => eb.fn.countAll<string>().as("cuantos"))
    .where("t.linea", "=", linea)
    // Programar un tren no es un hecho de la operación.
    .where("t.orden", ">=", ORDEN_DEL_PRIMER_HECHO)
    .where("t.hora_vigente", ">=", vigente)
    .where("t.hora_vigente", "<", nueva)
    .where((eb) =>
      eb.or([
        eb("t.orden", "=", ORDEN_DEL_PRIMER_HECHO),
        eb.exists(
          eb
            .selectFrom("trafico.pasos_de_circulacion as previa")
            .select("previa.id")
            .whereRef("previa.circulacion_id", "=", "t.circulacion_id")
            .where("previa.orden", ">=", ORDEN_DEL_PRIMER_HECHO)
            .whereRef("previa.orden", "<", "t.orden")
            .whereRef("previa.hora_vigente", "<=", "t.hora_vigente"),
        ),
      ]),
    )
    .executeTakeFirstOrThrow();
  exigirSinPropiasAntes(Number(cuantos), nueva);
}

/**
 * Contrato 5.5.2: cuántos trenes y hechos cambian de lado con una hora, también los que el 409 no cuenta. Sin hora
 * vigente, todos los de la línea dejan de estar pendientes; en un cambio, solo los que quedan entre las dos horas.
 *
 * No cuenta lo que pasó y se recibió después del pedido: una hora pedida ya pasó, así que con cualquiera eso es del
 * concesionario. Si contara, en una línea con trenes en marcha la primera hora no se podría confirmar nunca.
 *
 * Cuenta por la hora que vale, la corregida si la hay (T2-101). La huella dice cuáles son, y no sale en ninguna respuesta.
 */
async function contarCambios(
  trx: Trx,
  { linea, vigente, nueva, pedidaEn }: { linea: string; vigente: Date | null; nueva: Date; pedidaEn: Date },
): Promise<CuentaConHuella> {
  let consulta = trx
    .selectFrom("trafico.pasos_de_circulacion as t")
    .select((eb) => {
      const hechos = (a: "propia" | "bcyl") =>
        eb.fn.countAll<number>().filterWhere("t.hora_vigente", a === "propia" ? ">=" : "<", nueva);
      const trenes = (a: "propia" | "bcyl") => hechos(a).filterWhere("t.orden", "=", ORDEN_DEL_PRIMER_HECHO);
      return [
        sql<number>`(${trenes("propia")})::int`.as("trenesAPropia"),
        sql<number>`(${hechos("propia")})::int`.as("hechosAPropia"),
        sql<number>`(${trenes("bcyl")})::int`.as("trenesABcyl"),
        sql<number>`(${hechos("bcyl")})::int`.as("hechosABcyl"),
        sql<string>`encode(sha256(convert_to(coalesce(string_agg(
          t.id || case when t.hora_vigente >= ${nueva} then '+' else '-' end, ',' order by t.id), ''), 'UTF8')), 'hex')`.as(
          "huella",
        ),
      ];
    })
    .where("t.linea", "=", linea)
    // Programar un tren no es un hecho de la operación.
    .where("t.orden", ">=", ORDEN_DEL_PRIMER_HECHO)
    .where((eb) => eb.or([eb("t.hora_vigente", "<=", pedidaEn), eb("t.hora_de_recepcion", "<=", pedidaEn)]));
  if (vigente) {
    const [desde, hasta] = vigente < nueva ? [vigente, nueva] : [nueva, vigente];
    consulta = consulta.where("t.hora_vigente", ">=", desde).where("t.hora_vigente", "<", hasta);
  }
  return consulta.executeTakeFirstOrThrow();
}

const consultaDePedidos = (db: Db | Trx) =>
  db
    .selectFrom("trafico.pedidos_de_toma_de_posesion as p")
    .selectAll("p")
    .select(sql<string>`p.fecha_del_acta::text`.as("fecha"));
const consultaDeTomas = (db: Db | Trx) =>
  db
    .selectFrom("trafico.tomas_de_posesion as t")
    // Los números y la aceptación son los del pedido que la fijó.
    .innerJoin("trafico.pedidos_de_toma_de_posesion as p", "p.id", "t.pedido_id")
    .selectAll("t")
    .select(["p.trenes_a_propia", "p.hechos_a_propia", "p.trenes_a_bcyl", "p.hechos_a_bcyl", "p.acepta_propias_antes"])
    .select(sql<string>`t.fecha_del_acta::text`.as("fecha"));

type FilaDePedido = Awaited<ReturnType<ReturnType<typeof consultaDePedidos>["executeTakeFirstOrThrow"]>>;
type FilaDeToma = Awaited<ReturnType<ReturnType<typeof consultaDeTomas>["executeTakeFirstOrThrow"]>>;

/** Los números de un pedido, o `null` si es anterior a la migración 0007: van los cuatro o ninguno (lo exige la base). */
function cuentaDe(f: FilaDePedido | FilaDeToma): CuentaDeCambios | null {
  const { trenes_a_propia, hechos_a_propia, trenes_a_bcyl, hechos_a_bcyl } = f;
  if (trenes_a_propia === null || hechos_a_propia === null || trenes_a_bcyl === null || hechos_a_bcyl === null) {
    return null;
  }
  return {
    trenesAPropia: trenes_a_propia,
    hechosAPropia: hechos_a_propia,
    trenesABcyl: trenes_a_bcyl,
    hechosABcyl: hechos_a_bcyl,
  };
}

const horaDe = (f: FilaDePedido | FilaDeToma): HoraGuardada => {
  const cuenta = cuentaDe(f);
  return {
    id: f.id,
    empresaId: f.empresa_id,
    linea: f.linea,
    version: f.version,
    fechaDelActa: f.fecha,
    referenciaDelActa: f.referencia_del_acta,
    tomaDePosesion: enHoraOficial(f.toma_de_posesion),
    respaldo: f.respaldo,
    cambianDeLado: cuenta && cambiosDeLado(cuenta, f.version),
    aceptaPropiasAntes: f.acepta_propias_antes,
  };
};

const pedidoDe = (f: FilaDePedido): PedidoGuardado => ({
  ...horaDe(f),
  motivo: f.motivo,
  estado: f.estado,
  cargadoPor: f.cargado_por,
  cargadoEn: f.cargado_en.toISOString(),
  respondidoPor: f.respondido_por,
  respondidoEn: f.respondido_en?.toISOString() ?? null,
  motivoDelDescarte: f.motivo_del_descarte,
});

const tomaDe = (f: FilaDeToma): TomaGuardada => ({
  ...horaDe(f),
  pedidoId: f.pedido_id,
  cargadaPor: f.cargada_por,
  confirmadaPor: f.confirmada_por,
  confirmadaEn: f.confirmada_en.toISOString(),
});

/**
 * Contrato 7.2.10.2: los números son de todos los trenes de la línea, la aceptación dice que hay hechos propios de otros y
 * los motivos son texto libre, que puede repetir los números del 409. Quien solo ve los trenes de su empresa recibe la
 * hora, la versión y el respaldo sin nada de eso. Va nulo, que ahí es «no se muestra»: un cero, un `false` o esconder solo
 * los motivos que existen serían un dato.
 */
const HORA_SIN_LO_DE_TODOS = { cambianDeLado: null, aceptaPropiasAntes: null };
const PEDIDO_SIN_LO_DE_TODOS = { ...HORA_SIN_LO_DE_TODOS, motivo: null, motivoDelDescarte: null };

const diferenciaDe = (puerto: PuertoDeLaTomaDePosesion, guardada: HoraGuardada): ConDiferencia => ({
  diferenciaConLaConfiguracion: diferenciaConLaConfiguracion(
    new Date(guardada.tomaDePosesion),
    puerto.concesion.tomaDePosesion,
  ),
});

/** Lo guardado, como sale en todas las respuestas de un pedido y de la toma que rige. */
const respuestaDelPedido = (
  puerto: PuertoDeLaTomaDePosesion,
  usuario: Usuario,
  pedido: PedidoGuardado,
): PedidoDeTomaDePosesion => ({
  ...pedido,
  ...(soloVeLasSuyas(usuario) ? PEDIDO_SIN_LO_DE_TODOS : {}),
  ...diferenciaDe(puerto, pedido),
});
const respuestaDeLaToma = (puerto: PuertoDeLaTomaDePosesion, usuario: Usuario, toma: TomaGuardada): TomaDePosesion => ({
  ...toma,
  ...(soloVeLasSuyas(usuario) ? HORA_SIN_LO_DE_TODOS : {}),
  ...diferenciaDe(puerto, toma),
});

const publicado = (p: PedidoGuardado): DatosTomaDePosesionCargada => ({
  pedidoId: p.id,
  empresaId: p.empresaId,
  linea: p.linea,
  version: p.version,
  fechaDelActa: p.fechaDelActa,
  referenciaDelActa: p.referenciaDelActa,
  tomaDePosesion: p.tomaDePosesion,
  respaldo: p.respaldo,
  motivo: p.motivo,
  cambianDeLado: p.cambianDeLado,
  aceptaPropiasAntes: p.aceptaPropiasAntes,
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
 * La respuesta dice cuántos trenes y hechos cambian de lado. 409 sin acta confirmada en la red, con otra fecha que la del
 * acta, con otra hora pendiente o si deja antes un hecho propio y no se aceptó; 422 si la hora todavía no pasó, o sin
 * motivo si la línea ya tiene una o se aceptó.
 */
export async function cargarTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  entrada: NuevaHoraDeLaToma,
): Promise<PedidoDeTomaDePosesion> {
  const puerto = puertoDe(deps);
  exigirPermisoDeCarga(deps, usuario, entrada.linea);
  const datos = validarHoraDeLaToma(entrada);
  const cargadoEn = ahoraDe(deps);
  const tomaDePosesion = instanteDeLaToma(datos);
  exigirQueYaPaso(tomaDePosesion, cargadoEn);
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
    if (vigente) {
      exigirMotivoDelCambio(datos.motivo);
      if (!datos.aceptaPropiasAntes) {
        await exigirQueNoCorraLoPropio(trx, datos.linea, vigente.toma_de_posesion, tomaDePosesion);
      }
    }
    const cuenta = await contarCambios(trx, {
      linea: datos.linea,
      vigente: vigente?.toma_de_posesion ?? null,
      nueva: tomaDePosesion,
      pedidaEn: cargadoEn,
    });
    await trx
      .insertInto("trafico.pedidos_de_toma_de_posesion")
      .values({
        id,
        empresa_id: usuario.empresa,
        linea: datos.linea,
        version: (vigente?.version ?? 0) + 1,
        fecha_del_acta: acta.fechaDelActa,
        referencia_del_acta: acta.referenciaDelActa,
        toma_de_posesion: tomaDePosesion,
        respaldo: datos.respaldo,
        motivo: datos.motivo,
        cargado_por: actorDe(usuario),
        cargado_en: cargadoEn,
        trenes_a_propia: cuenta.trenesAPropia,
        hechos_a_propia: cuenta.hechosAPropia,
        trenes_a_bcyl: cuenta.trenesABcyl,
        hechos_a_bcyl: cuenta.hechosABcyl,
        huella_de_los_cambios: cuenta.huella,
        acepta_propias_antes: datos.aceptaPropiasAntes,
      })
      .execute();
    const pedido = pedidoDe(await consultaDePedidos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelPedido(id),
      despues: pedido,
    });
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.tomaDePosesionCargada, datos: publicado(pedido) });
    return respuestaDelPedido(puerto, usuario, pedido);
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
  trabajo: (trx: Trx, puerto: PuertoDeLaTomaDePosesion, pedido: PedidoGuardado, fila: FilaDePedido) => Promise<T>,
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
    const fila = await consultaDePedidos(trx).where("p.id", "=", id).executeTakeFirstOrThrow();
    const pedido = pedidoDe(fila);
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: como.estado === "confirmado" ? "confirmar" : "descartar",
      recurso: recursoDelPedido(id),
      antes: pedidoDe(antes),
      despues: pedido,
    });
    return trabajo(trx, puerto, pedido, fila);
  });
}

/**
 * Confirma la hora otra persona que la que la cargó (403 si es la misma) y desde ahí rige: crea la fila de la línea o
 * cambia la que hay, en la misma transacción, con su auditoría y su evento. 409 si deja antes un hecho propio que nadie
 * aceptó, o si ya no cambian de lado los mismos trenes y hechos que decía el pedido.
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
    async (trx, puerto, pedido, fila) => {
      const vigente = await tomaDeLaLinea(trx, pedido.linea);
      const tomaDePosesion = fila.toma_de_posesion;
      if (vigente && !pedido.aceptaPropiasAntes) {
        await exigirQueNoCorraLoPropio(trx, pedido.linea, vigente.toma_de_posesion, tomaDePosesion);
      }
      const ahora = await contarCambios(trx, {
        linea: pedido.linea,
        vigente: vigente?.toma_de_posesion ?? null,
        nueva: tomaDePosesion,
        pedidaEn: fila.cargado_en,
      });
      const pedidos = cuentaDe(fila);
      exigirLosMismosNumeros(pedidos && { ...pedidos, huella: fila.huella_de_los_cambios }, ahora);
      const valores = {
        version: pedido.version,
        fecha_del_acta: pedido.fechaDelActa,
        referencia_del_acta: pedido.referenciaDelActa,
        toma_de_posesion: tomaDePosesion,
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
      const antes = vigente ? tomaDe(vigente) : null;
      const toma = tomaDe((await tomaDeLaLinea(trx, pedido.linea)) as FilaDeToma);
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
      return respuestaDeLaToma(puerto, usuario, toma);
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
  return responder(deps, usuario, id, comoSeDescarta, async (trx, puerto, pedido) => {
    await publicar(trx, {
      ...EVENTOS_DE_TRAFICO.tomaDePosesionDescartada,
      datos: { ...publicado(pedido), motivoDelDescarte: pedido.motivoDelDescarte as string },
    });
    return respuestaDelPedido(puerto, usuario, pedido);
  });
}

/** Una hora cargada, por id; si no existe o es de otro alcance, 404. */
export async function leerPedidoDeTomaDePosesion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
): Promise<PedidoDeTomaDePosesion> {
  return respuestaDelPedido(puertoDe(deps), usuario, pedidoDe(await pedidoAutorizado(deps.db, usuario, "leer", id)));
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
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  let consulta = consultaDePedidos(deps.db)
    .where(condicionDeLinea(alcance, "p"))
    .orderBy("p.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.estado) consulta = consulta.where("p.estado", "=", filtro.estado);
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    // Con el mismo alcance (contrato 7.2.10.2): el id de un pedido ajeno contesta igual que uno que no existe.
    consulta = consulta.where("p.orden", "<", (eb) =>
      eb
        .selectFrom("trafico.pedidos_de_toma_de_posesion as d")
        .select("d.orden")
        .where("d.id", "=", despuesDe)
        .where(condicionDeLinea(alcance, "d")),
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    pedidos: pagina.map((f) => respuestaDelPedido(puerto, usuario, pedidoDe(f))),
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
  return respuestaDeLaToma(puertoDe(deps), usuario, tomaDe(fila));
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
  return { tomas: (await consulta.execute()).map((f) => respuestaDeLaToma(puerto, usuario, tomaDe(f))) };
}
