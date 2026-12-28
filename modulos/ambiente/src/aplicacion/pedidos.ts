// Casos de uso de los pedidos de información adicional de la AC (REQ-AMB-017; contrato 19.6.8 y 24.1.5; anexo IV 5.5):
// el registro de cada pedido con fecha, requirente y plazo, que abre un reloj, y el armado de la respuesta con documentos
// del repositorio del módulo (o subidos para el pedido), cada uno con su huella, que quedan vinculados al pedido, y el
// envío de la respuesta con hora y constancia (`responderPedido`, T1-79), que cumple el reloj y cierra la respuesta:
// después no se vinculan ni reemplazan documentos, ni cambian la recepción ni el plazo.
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige su alcance sobre la línea y
// el ramal; la lectura y las escrituras cargan el pedido y llaman `exigir`, también sobre la ubicación nueva si se mueve
// y sobre el registro de donde sale un documento; el listado filtra el alcance en SQL.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import type { Calendario } from "@crm/plazos";
import {
  type DatosDocumentoDePedido,
  type DatosPedidoDeInformacion,
  type DatosRespuestaAPedido,
  EVENTOS_DE_AMBIENTE,
} from "../contratos.ts";
import {
  type EstadoDelRelojDeEnvio,
  estadoDelRelojConEnvio,
  exigirRespondible,
  exigirVencimientoIntacto,
  huellaDeRespuesta,
  huellaDeTexto,
} from "../dominio/comunicaciones.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { exigirSinFaltas } from "../dominio/documentos.ts";
import {
  type ClaseDeDocumentoDePedido,
  claseDelOrigen,
  type DatosDePedido,
  erroresDeDocumentoDePedido,
  erroresDePedido,
  estadoDelPedido,
  type OrigenDeDocumento,
  type PlazoDelPedido,
  recibidoSinVencerDesde,
  type UnidadDePlazo,
  vencimientoDelPedido,
} from "../dominio/pedidos.ts";
import {
  actorDe,
  alcanceDeLectura,
  calendarioDe,
  camposCambiados,
  columnasDeDocumento,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  documentoDe,
  limiteDeListado,
  subirDocumento,
  type Trx,
  verificarLineaYRamal,
  versionCambiada,
} from "./comun.ts";
import { type PedidoDeEnvio, type RespuestaALaAc, respuestasDe, salioATiempo, validarEnvio } from "./comunicaciones.ts";
import { guardarHuellasDelEnvio } from "./huellasDeLaAuditoria.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Pedido de información de la AC";
const recurso = (id: string) => `ambiente.pedido-informacion/${id}`;
const iso = (instante: Date | string) => new Date(instante).toISOString();

/** El recurso para `exigir`: una línea o un ramal ausentes no se pasan (con la dimensión restringida, queda fuera). */
const ubicacionDe = (
  tipo: string,
  empresa: string,
  datos: { linea: string | null; ramal: string | null },
  id = "",
) => ({
  tipo,
  id,
  empresa,
  ...(datos.linea === null ? {} : { linea: datos.linea }),
  ...(datos.ramal === null ? {} : { ramal: datos.ramal }),
});

const ahoraDe = (deps: DependenciasDeLineaDeBase) => (deps.reloj ?? relojDelSistema).ahora();

const DESPUES_DEL_ENVIO = "Después del envío, la respuesta no suma ni reemplaza documentos (contrato 19.6.8)";

const yaRespondido = (detalle: string) =>
  new ErrorDeDominio({ codigo: "pedido-ya-respondido", titulo: "El pedido ya se respondió", estado: 409, detalle });

export type NuevoPedido = Omit<DatosDePedido, "referencia" | "linea" | "ramal"> & {
  referencia?: string | null | undefined;
  linea?: string | null | undefined;
  ramal?: string | null | undefined;
};

export type CambiosDePedido = Partial<DatosDePedido> & { version: number };

export type DocumentoDePedido = {
  id: string;
  clase: ClaseDeDocumentoDePedido;
  descripcion: string;
  origen: OrigenDeDocumento;
  origenId: string | null;
  documento: Documento;
  vinculadoPor: string;
  vinculadoEn: string;
};

export type Pedido = DatosDePedido & {
  id: string;
  empresaId: string;
  /**
   * El reloj del plazo: vence al final del último día; lo cumple el envío de la respuesta, a tiempo («cumplido») o fuera
   * de plazo («cumplido tarde»).
   */
  reloj: { venceEn: string; estado: EstadoDelRelojDeEnvio };
  documentos: DocumentoDePedido[];
  /** La respuesta enviada a la AC con hora y constancia, si ya salió. */
  respuesta: RespuestaALaAc | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

/** Un documento que se agrega a la respuesta: subido para el pedido o tomado de un registro del módulo. */
export type NuevoDocumentoDePedido = {
  origen: OrigenDeDocumento;
  descripcion: string;
  /** Solo un documento subido: su clase y su archivo. */
  clase?: ClaseDeDocumentoDePedido | undefined;
  documento?: DocumentoNuevo | undefined;
  /** Solo un documento del módulo: el registro de donde sale. */
  origenId?: string | undefined;
};

function consultaDePedidos(db: Db | Trx) {
  return db
    .selectFrom("ambiente.pedidos_informacion as p")
    .select([
      "p.id",
      "p.empresa_id",
      "p.linea",
      "p.ramal",
      "p.recibido_en",
      "p.requirente",
      "p.referencia",
      "p.asunto",
      "p.plazo_cantidad",
      "p.plazo_unidad",
      "p.vence_en",
      sql<string>`p.conservar_hasta::text`.as("conservar_hasta"),
      "p.version",
      "p.registrado_por",
      "p.registrado_en",
      "p.actualizado_en",
    ]);
}

type FilaDePedido = Awaited<ReturnType<ReturnType<typeof consultaDePedidos>["executeTakeFirstOrThrow"]>>;

const datosDelPedido = (fila: FilaDePedido): DatosDePedido => ({
  recibidoEn: iso(fila.recibido_en),
  requirente: fila.requirente,
  referencia: fila.referencia,
  asunto: fila.asunto,
  plazo: { cantidad: fila.plazo_cantidad, unidad: fila.plazo_unidad as UnidadDePlazo },
  linea: fila.linea,
  ramal: fila.ramal,
});

async function documentosDe(db: Db | Trx, pedidoIds: readonly string[]): Promise<Map<string, DocumentoDePedido[]>> {
  const porPedido = new Map<string, DocumentoDePedido[]>(pedidoIds.map((id) => [id, []]));
  if (pedidoIds.length === 0) return porPedido;
  const filas = await db
    .selectFrom("ambiente.documentos_pedido_informacion")
    .selectAll()
    .where("pedido_id", "in", pedidoIds)
    .orderBy("vinculado_en")
    .orderBy("id")
    .execute();
  for (const f of filas) {
    porPedido.get(f.pedido_id)?.push({
      id: f.id,
      clase: f.clase as ClaseDeDocumentoDePedido,
      descripcion: f.descripcion,
      origen: f.origen as OrigenDeDocumento,
      origenId: f.origen_id,
      documento: documentoDe(f),
      vinculadoPor: f.vinculado_por,
      vinculadoEn: iso(f.vinculado_en),
    });
  }
  return porPedido;
}

/**
 * El reloj del pedido a una hora. Contrato 19.6.8: la respuesta enviada lo cumple, a tiempo o tarde, contra el
 * vencimiento guardado al enviarla (la base lo congela). Sin ella corre desde la recepción y el vencimiento se recalcula
 * con el calendario de hábiles vigente, para que el estado, `venceEn` y el filtro de vencidos digan lo mismo aunque se
 * haya cargado un feriado o un asueto después del alta.
 */
const relojDe = (
  fila: FilaDePedido,
  respuesta: RespuestaALaAc | null,
  ahora: Date,
  calendario: Calendario,
): Pedido["reloj"] => {
  if (respuesta) return { venceEn: iso(fila.vence_en), estado: respuesta.cumplimiento };
  const { recibidoEn, plazo } = datosDelPedido(fila);
  return {
    venceEn: iso(vencimientoDelPedido(new Date(recibidoEn), plazo, calendario)),
    estado: estadoDelRelojConEnvio(null, estadoDelPedido(new Date(recibidoEn), plazo, ahora, calendario)),
  };
};

const pedidoDe = (
  fila: FilaDePedido,
  documentos: DocumentoDePedido[],
  respuesta: RespuestaALaAc | null,
  reloj: Pedido["reloj"],
): Pedido => {
  const datos = datosDelPedido(fila);
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    ...datos,
    reloj,
    documentos,
    respuesta,
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
};

async function cargar(db: Db | Trx, id: string, ahora: Date, calendario: Calendario): Promise<Pedido | undefined> {
  const fila = await consultaDePedidos(db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) return undefined;
  const respuesta = (await respuestasDe(db, [id])).get(id) ?? null;
  return pedidoDe(
    fila,
    (await documentosDe(db, [id])).get(id) ?? [],
    respuesta,
    relojDe(fila, respuesta, ahora, calendario),
  );
}

const pedidoPublicado = (p: Pedido): DatosPedidoDeInformacion => ({
  pedidoId: p.id,
  empresaId: p.empresaId,
  linea: p.linea,
  ramal: p.ramal,
  recibidoEn: p.recibidoEn,
  referencia: p.referencia,
  plazo: p.plazo,
  venceEn: p.reloj.venceEn,
  conservarHasta: p.conservarHasta,
});

const limpiar = (datos: DatosDePedido): DatosDePedido => ({
  ...datos,
  requirente: datos.requirente.trim(),
  referencia: datos.referencia?.trim() || null,
  asunto: datos.asunto.trim(),
});

const exigirPedidoValido = (datos: DatosDePedido, ahora: Date) =>
  exigirSinFaltas(
    erroresDePedido(datos, ahora),
    "pedido-de-informacion-invalido",
    "El pedido de información no es válido",
  );

/** Los campos de un pedido, planos, para saber cuáles cambiaron. */
const planos = ({ plazo, ...resto }: DatosDePedido) => ({
  ...resto,
  recibidoEn: new Date(resto.recibidoEn).getTime(),
  plazo: `${plazo.cantidad} ${plazo.unidad}`,
});

/**
 * Registra un pedido de información de la AC (REQ-AMB-017) y abre su reloj: el vencimiento queda calculado desde la
 * recepción con el plazo que fijó la AC. La empresa es la del usuario autenticado; la línea y el ramal, si los hay,
 * tienen que estar en su alcance.
 */
export async function registrarPedido(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoPedido,
): Promise<Pedido> {
  const ahora = ahoraDe(deps);
  const datos = limpiar({
    recibidoEn: entrada.recibidoEn,
    requirente: entrada.requirente,
    referencia: entrada.referencia ?? null,
    asunto: entrada.asunto,
    plazo: entrada.plazo,
    linea: entrada.linea ?? null,
    ramal: entrada.ramal ?? null,
  });
  exigirPedidoValido(datos, ahora);
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicacionDe(TIPO, empresa, datos));
  await verificarLineaYRamal(deps.db, datos);

  const id = nuevoId("pin");
  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.pedidos_informacion")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        recibido_en: datos.recibidoEn,
        requirente: datos.requirente,
        referencia: datos.referencia,
        asunto: datos.asunto,
        plazo_cantidad: datos.plazo.cantidad,
        plazo_unidad: datos.plazo.unidad,
        vence_en: vencimientoDelPedido(new Date(datos.recibidoEn), datos.plazo, calendarioDe(deps)),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const pedido = (await cargar(trx, id, ahora, calendarioDe(deps))) as Pedido;
    await auditarSinTextos(trx, {
      de: "pedido",
      registro: pedido,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: pedido,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.pedidoDeInformacionRegistrado, datos: pedidoPublicado(pedido) });
    return pedido;
  });
}

/** Un pedido con su reloj y los documentos de la respuesta, si el usuario lo puede ver; si no, 404. */
export async function leerPedido(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Pedido> {
  const pedido = await cargar(deps.db, id, ahoraDe(deps), calendarioDe(deps));
  if (!pedido) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", ubicacionDe(TIPO, pedido.empresaId, pedido, id));
  return pedido;
}

export type FiltroDePedidos = {
  linea?: string;
  ramal?: string;
  /** Solo los que tienen el plazo vencido (`true`) o en curso (`false`) a la hora actual. */
  vencido?: boolean;
  despuesDe?: string;
  limite?: number;
};

/**
 * Pedidos que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. Los plazos del
 * filtro de vencidos, la página, las respuestas y los documentos se leen en una transacción de solo lectura REPEATABLE
 * READ: una sola foto de la base, así un pedido dado de alta entre una consulta y otra no sale como «no vencido» con un
 * plazo que no estaba en los límites, y el reloj devuelto es el de la misma foto que el filtro (T1-179).
 */
export function listarPedidos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDePedidos = {},
): Promise<{ pedidos: Pedido[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const ahora = ahoraDe(deps);
  const calendario = calendarioDe(deps);
  const limite = limiteDeListado(filtro.limite);
  return deps.db
    .transaction()
    .setIsolationLevel("repeatable read")
    .setAccessMode("read only")
    .execute((trx) => listarEnFoto(trx, alcance, filtro, ahora, calendario, limite));
}

async function listarEnFoto(
  trx: Trx,
  alcance: ReturnType<typeof alcanceDeLectura>,
  filtro: FiltroDePedidos,
  ahora: Date,
  calendario: Calendario,
  limite: number,
): Promise<{ pedidos: Pedido[]; siguiente: string | null }> {
  // Una línea o un ramal nulos no pasan la condición de una dimensión restringida, como en `exigir`.
  let consulta = consultaDePedidos(trx).where(condicionDeAlcance(alcance, "p"));
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("p.ramal", "=", filtro.ramal);

  if (filtro.vencido !== undefined) {
    // Uno respondido nunca está vencido. Sin respuesta, vence según el calendario inyectado (`relojDe`), no según el
    // `vence_en` guardado: para cada plazo distinto de los pedidos del alcance se calcula desde qué recepción todavía no
    // venció, y la consulta compara `recibido_en` contra ese límite.
    const sinRespuesta = consulta.where(({ not, exists, selectFrom }) =>
      not(exists(selectFrom("ambiente.respuestas_pedido_informacion as r").whereRef("r.pedido_id", "=", "p.id"))),
    );
    const plazos = await sinRespuesta.clearSelect().select(["p.plazo_cantidad", "p.plazo_unidad"]).distinct().execute();
    const limites = plazos.map((f) => ({
      cantidad: f.plazo_cantidad,
      unidad: f.plazo_unidad,
      desde: recibidoSinVencerDesde(
        { cantidad: f.plazo_cantidad, unidad: f.plazo_unidad as UnidadDePlazo },
        ahora,
        calendario,
      ).toISOString(),
    }));
    const vencidoEnSql = sql<boolean>`not exists (
        select 1 from ambiente.respuestas_pedido_informacion r where r.pedido_id = p.id
      ) and exists (
        select 1
        from unnest(
          ${limites.map((l) => l.cantidad)}::integer[],
          ${limites.map((l) => l.unidad)}::text[],
          ${limites.map((l) => l.desde)}::timestamptz[]
        ) as l (cantidad, unidad, desde)
        where l.cantidad = p.plazo_cantidad and l.unidad = p.plazo_unidad and p.recibido_en < l.desde
      )`;
    consulta = consulta.where(filtro.vencido ? vencidoEnSql : sql<boolean>`not (${vencidoEnSql})`);
  }

  const filas = await (filtro.despuesDe ? consulta.where("p.id", ">", filtro.despuesDe) : consulta)
    .orderBy("p.id")
    .limit(limite + 1)
    .execute();
  const pagina = filas.slice(0, limite);
  const ids = pagina.map((f) => f.id);
  // Una tras otra: la transacción tiene una sola conexión.
  const respuestas = await respuestasDe(trx, ids);
  const documentos = await documentosDe(trx, ids);
  return {
    pedidos: pagina.map((fila) => {
      const respuesta = respuestas.get(fila.id) ?? null;
      return pedidoDe(fila, documentos.get(fila.id) ?? [], respuesta, relojDe(fila, respuesta, ahora, calendario));
    }),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Bloquea el pedido para escribir y lo carga: 404 si no existe o está fuera del alcance del usuario. */
async function bloquear(trx: Trx, usuario: Usuario, id: string, ahora: Date, calendario: Calendario): Promise<Pedido> {
  const existe = await trx
    .selectFrom("ambiente.pedidos_informacion")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  const pedido = existe ? await cargar(trx, id, ahora, calendario) : undefined;
  if (!pedido) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", ubicacionDe(TIPO, pedido.empresaId, pedido, id));
  return pedido;
}

/**
 * Corrige un pedido (recepción, requirente, referencia, asunto, plazo o ubicación). Si cambian la recepción o el plazo,
 * el vencimiento se recalcula. La empresa no cambia nunca; si cambian la línea o el ramal, el usuario también tiene que
 * poder escribir en la ubicación nueva. Con una versión vieja, 409.
 */
export async function editarPedido(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDePedido,
): Promise<Pedido> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const anterior = await bloquear(trx, usuario, id, ahora, calendarioDe(deps));
    if (cambios.version !== anterior.version) throw versionCambiada();

    const antes: DatosDePedido = {
      recibidoEn: anterior.recibidoEn,
      requirente: anterior.requirente,
      referencia: anterior.referencia,
      asunto: anterior.asunto,
      plazo: anterior.plazo,
      linea: anterior.linea,
      ramal: anterior.ramal,
    };
    const pedidos = Object.fromEntries(
      Object.entries(cambios).filter(([campo, valor]) => campo !== "version" && valor !== undefined),
    );
    const despues = limpiar({ ...antes, ...pedidos } as DatosDePedido);
    exigirPedidoValido(despues, ahora);
    const cambiados = camposCambiados(planos(antes), planos(despues));
    if (cambiados.length === 0) return anterior;
    // Contrato 19.6.8: la respuesta se juzgó contra la recepción y el plazo de ese momento; después no cambian.
    if (anterior.respuesta && (cambiados.includes("recibidoEn") || cambiados.includes("plazo"))) {
      throw yaRespondido("Ni la recepción ni el plazo de un pedido respondido cambian");
    }

    const venceEn = vencimientoDelPedido(new Date(despues.recibidoEn), despues.plazo, calendarioDe(deps));
    // Contrato 19.6.8: respondido, el vencimiento con el que se juzgó la respuesta no cambia (p. ej. por un feriado).
    exigirVencimientoIntacto({
      enviado: anterior.respuesta !== null,
      vigente: new Date(anterior.reloj.venceEn),
      recalculado: venceEn,
    });

    // La ubicación nueva también tiene que estar en el alcance (contrato 7.2.10.2).
    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(usuario, "escribir", ubicacionDe(TIPO, anterior.empresaId, despues, id));
      await verificarLineaYRamal(trx, despues);
    }

    await trx
      .updateTable("ambiente.pedidos_informacion")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        recibido_en: despues.recibidoEn,
        requirente: despues.requirente,
        referencia: despues.referencia,
        asunto: despues.asunto,
        plazo_cantidad: despues.plazo.cantidad,
        plazo_unidad: despues.plazo.unidad,
        vence_en: venceEn,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const pedido = (await cargar(trx, id, ahora, calendarioDe(deps))) as Pedido;
    await auditarSinTextos(trx, {
      de: "pedido",
      registro: pedido,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: anterior,
      despues: pedido,
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.pedidoDeInformacionActualizado,
      datos: { ...pedidoPublicado(pedido), cambios: cambiados, version: pedido.version },
    });
    return pedido;
  });
}

type Fuente = {
  empresaId: string;
  linea: string | null;
  ramal: string | null;
  clase: ClaseDeDocumentoDePedido;
  documento: Documento;
};

const TIPOS_DE_FUENTE: Record<Exclude<OrigenDeDocumento, "subido">, string> = {
  foto_linea_base: "Foto de la línea de base",
  registro_social: "Registro de gestión social",
  licencia: "Licencia ambiental",
};

/** El documento de un registro del módulo, con la empresa y la ubicación del registro para autorizar. */
async function fuenteDe(
  trx: Trx,
  origen: Exclude<OrigenDeDocumento, "subido">,
  origenId: string,
): Promise<Fuente | undefined> {
  if (origen === "foto_linea_base") {
    const fila = await trx
      .selectFrom("ambiente.fotos_linea_base as f")
      .leftJoin("ambiente.puntos_linea_base as pu", "pu.id", "f.punto_id")
      .leftJoin("ambiente.pasivos_linea_base as pa", "pa.id", "f.pasivo_id")
      .select([
        "f.empresa_id",
        "f.clave",
        "f.version_archivo",
        "f.huella",
        "f.tipo",
        "f.tamano",
        sql<string>`coalesce(pu.linea, pa.linea)`.as("linea"),
        sql<string>`coalesce(pu.ramal, pa.ramal)`.as("ramal"),
      ])
      .where("f.id", "=", origenId)
      .executeTakeFirst();
    if (!fila) return undefined;
    return {
      empresaId: fila.empresa_id,
      linea: fila.linea,
      ramal: fila.ramal,
      clase: claseDelOrigen(origen, null),
      documento: {
        clave: fila.clave,
        version: fila.version_archivo,
        huella: fila.huella,
        tipo: fila.tipo,
        tamano: Number(fila.tamano),
      },
    };
  }
  if (origen === "registro_social") {
    const fila = await trx
      .selectFrom("ambiente.registros_sociales")
      .select([
        "empresa_id",
        "linea",
        "ramal",
        "documento_clase",
        "documento_clave",
        "documento_version",
        "documento_huella",
        "documento_tipo",
        "documento_tamano",
      ])
      .where("id", "=", origenId)
      .executeTakeFirst();
    if (!fila) return undefined;
    return {
      empresaId: fila.empresa_id,
      linea: fila.linea,
      ramal: fila.ramal,
      clase: claseDelOrigen(origen, fila.documento_clase),
      documento: documentoDe(fila),
    };
  }
  const fila = await trx
    .selectFrom("ambiente.licencias")
    .select([
      "empresa_id",
      "linea",
      "ramal",
      "documento_clave",
      "documento_version",
      "documento_huella",
      "documento_tipo",
      "documento_tamano",
    ])
    .where("id", "=", origenId)
    .executeTakeFirst();
  if (!fila) return undefined;
  return {
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    clase: claseDelOrigen(origen, null),
    documento: documentoDe(fila),
  };
}

/**
 * Agrega un documento a la respuesta del pedido, con su huella (REQ-AMB-017): uno subido para el pedido (un mapa, por
 * ejemplo), que va al almacén antes de abrir la transacción, o uno del repositorio del módulo, que el usuario tiene que
 * poder ver y que tiene que ser de la empresa del pedido. Vinculado, no cambia ni se borra (la base lo rechaza); el
 * mismo archivo no se vincula dos veces al mismo pedido (409).
 */
export async function agregarDocumentoAlPedido(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  entrada: NuevoDocumentoDePedido,
): Promise<Pedido> {
  const ahora = ahoraDe(deps);
  exigirSinFaltas(
    erroresDeDocumentoDePedido({
      origen: entrada.origen,
      clase: entrada.clase,
      origenId: entrada.origenId,
      conArchivo: entrada.documento !== undefined,
      descripcion: entrada.descripcion,
    }),
    "documento-de-pedido-invalido",
    "El documento no es válido para la respuesta",
  );
  // Antes de subir nada: el pedido tiene que existir, estar en el alcance del usuario y no estar respondido.
  const actual = await leerPedido(deps, usuario, id);
  exigir(usuario, "escribir", ubicacionDe(TIPO, actual.empresaId, actual, id));
  if (actual.respuesta) throw yaRespondido(DESPUES_DEL_ENVIO);
  const documentoId = nuevoId("dpi");
  const subido =
    entrada.origen === "subido" && entrada.documento
      ? await subirDocumento(deps.almacen, `pedidos/${id}/${documentoId}`, entrada.documento)
      : null;

  return enTransaccion(deps.db, async (trx) => {
    const anterior = await bloquear(trx, usuario, id, ahora, calendarioDe(deps));
    if (anterior.respuesta) throw yaRespondido(DESPUES_DEL_ENVIO);
    let clase: ClaseDeDocumentoDePedido;
    let documento: Documento;
    let origenId: string | null = null;
    if (entrada.origen === "subido") {
      clase = entrada.clase as ClaseDeDocumentoDePedido;
      documento = subido as Documento;
    } else {
      const fuenteId = entrada.origenId as string;
      const fuente = await fuenteDe(trx, entrada.origen, fuenteId);
      const tipo = TIPOS_DE_FUENTE[entrada.origen];
      if (!fuente) throw noEncontrado(tipo, fuenteId);
      exigir(usuario, "leer", ubicacionDe(tipo, fuente.empresaId, fuente, fuenteId));
      if (fuente.empresaId !== anterior.empresaId) {
        throw new ErrorDeDominio({
          codigo: "documento-de-otra-empresa",
          titulo: "El documento es de otra empresa",
          estado: 422,
          detalle: "La respuesta a un pedido lleva documentos de la empresa a la que se le pidió",
          errores: [{ campo: "origenId", mensaje: "Un registro de la empresa del pedido" }],
        });
      }
      clase = fuente.clase;
      documento = fuente.documento;
      origenId = fuenteId;
    }
    if (
      anterior.documentos.some(
        (d) => d.documento.clave === documento.clave && d.documento.version === documento.version,
      )
    ) {
      throw new ErrorDeDominio({
        codigo: "documento-ya-vinculado",
        titulo: "El documento ya está en la respuesta",
        estado: 409,
        detalle: "Ese archivo ya está vinculado al pedido",
      });
    }

    await trx
      .insertInto("ambiente.documentos_pedido_informacion")
      .values({
        id: documentoId,
        empresa_id: anterior.empresaId,
        pedido_id: id,
        clase,
        descripcion: entrada.descripcion.trim(),
        origen: entrada.origen,
        origen_id: origenId,
        ...columnasDeDocumento(documento),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        vinculado_por: actorDe(usuario),
      })
      .execute();
    const pedido = (await cargar(trx, id, ahora, calendarioDe(deps))) as Pedido;
    const agregado = pedido.documentos.find((d) => d.id === documentoId) as DocumentoDePedido;
    await auditarSinTextos(trx, {
      de: "documentoDePedido",
      registro: pedido,
      actor: actorDe(usuario),
      accion: "agregar-documento",
      recurso: recurso(id),
      despues: agregado,
    });
    const datos: DatosDocumentoDePedido = {
      pedidoId: id,
      documentoId,
      empresaId: pedido.empresaId,
      linea: pedido.linea,
      ramal: pedido.ramal,
      clase,
      origen: entrada.origen,
      origenId,
      huella: documento.huella,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.documentoAgregadoAlPedido, datos });
    return pedido;
  });
}

/**
 * Envía a la AC la respuesta al pedido con hora y constancia (REQ-AMB-017; contrato 19.6.8 y 24.1.5): el texto y los
 * documentos vinculados, cada uno con su huella, y la constancia del conjunto con la nota o el expediente de la entrega.
 * Cumple el reloj (a tiempo o tarde) y cierra la respuesta: después no se vinculan ni reemplazan documentos, ni cambian
 * la recepción ni el plazo. Una vez por pedido, con al menos un documento. Con una versión vieja, 409.
 */
export async function responderPedido(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeEnvio,
): Promise<Pedido> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const anterior = await bloquear(trx, usuario, id, ahora, calendarioDe(deps));
    if (pedido.version !== anterior.version) throw versionCambiada();
    exigirRespondible({ respondido: anterior.respuesta !== null, cantidadDeDocumentos: anterior.documentos.length });
    const envio = validarEnvio(pedido, { ahora, desde: new Date(anterior.recibidoEn) });

    const respuestaId = nuevoId("rpi");
    // El vencimiento que se mostraba, recalculado con el calendario vigente: con él se juzga la respuesta y queda
    // guardado en el pedido, donde la base lo congela desde el envío (contrato 19.6.8).
    const venceEn = new Date(anterior.reloj.venceEn);
    await trx
      .updateTable("ambiente.pedidos_informacion")
      .set({ vence_en: venceEn })
      .where("id", "=", id)
      .where("vence_en", "<>", venceEn)
      .execute();
    const textoHuella = huellaDeTexto(envio.texto);
    const documentos = anterior.documentos.map((d) => ({
      documentoId: d.id,
      clase: d.clase,
      huella: d.documento.huella,
    }));
    await trx
      .insertInto("ambiente.respuestas_pedido_informacion")
      .values({
        id: respuestaId,
        empresa_id: anterior.empresaId,
        linea: anterior.linea,
        ramal: anterior.ramal,
        pedido_id: id,
        texto: envio.texto,
        texto_huella: textoHuella,
        documentos: JSON.stringify(documentos),
        huella: huellaDeRespuesta({ pedidoId: id, textoHuella, documentos }),
        enviada_en: envio.enviadaEn,
        medio: envio.medio,
        referencia: envio.referencia,
        vence_en: venceEn,
        a_tiempo: salioATiempo(envio.enviadaEn, venceEn),
        registrada_por: actorDe(usuario),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      })
      .execute();
    const respondido = (await cargar(trx, id, ahora, calendarioDe(deps))) as Pedido;
    const respuesta = respondido.respuesta as RespuestaALaAc;
    await auditarSinTextos(trx, {
      de: "respuestaAPedido",
      registro: respondido,
      actor: actorDe(usuario),
      accion: "responder",
      recurso: recurso(id),
      despues: respuesta,
    });
    // El evento lleva el mismo compromiso que la auditoría, nunca las huellas: con ellas se podría probar el texto.
    const guardadas = await guardarHuellasDelEnvio(
      trx,
      { actor: actorDe(usuario), recurso: recurso(id), registro: respondido },
      respuesta,
    );
    const datos: DatosRespuestaAPedido = {
      pedidoId: id,
      respuestaId,
      empresaId: respondido.empresaId,
      linea: respondido.linea,
      ramal: respondido.ramal,
      enviadaEn: respuesta.enviadaEn,
      medio: respuesta.medio,
      referencia: respuesta.referencia,
      ...guardadas,
      cumplimiento: respuesta.cumplimiento,
      documentos: respuesta.documentos.map((d) => ({ documentoId: d.documentoId, huella: d.huella })),
      venceEn: respuesta.venceEn,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.respuestaAPedidoEnviada, datos });
    return respondido;
  });
}

export type { PlazoDelPedido };
