// El cierre manual de un PDF del acta del inventario inicial, o de una comunicación de su huella, que quedó `pendiente`
// (T1-534; REQ-BIE-006; contrato 5.4.2; ADR 0002 y 0017). Si el PDF asentado con el que se comprueba el almacén también se
// perdió, la conciliación no marca la intención (T1-400) y su trabajo falla en cada corrida. Un usuario del concesionario
// pide cerrarla, con motivo escrito, y otro lo confirma o lo rechaza; quien pidió lo puede retirar.
//
// Es el cierre de las fotos (`cierreDeFotos.ts`) con dos diferencias. Un pedido es de un solo PDF. Y se cierra también el
// que está en el almacén pero no se puede asentar (huérfano, con otro contenido o tapado por una marca de borrado): queda
// en el estado que dice lo que se encontró, con el mismo criterio que la conciliación (`decidir`), y el archivo no se
// toca. Uno que un acta o una comunicación nombra con esa versión no se cierra: 422.
//
// Autorización (contrato 7.2.10.2): solo el rol concesionario (403), sobre los PDF de su empresa y con alcance sobre la
// línea entera, como el inventario; si no, 404.
//
// El almacén se mira al pedir y de nuevo al confirmar, antes de la transacción y sin candados tomados. Lo que se vio vale
// adentro porque, con la fila de la intención bloqueada, se exige que siga `pendiente`: el acta o la comunicación que
// nombra un PDF pasa su intención a `asentada` en su misma transacción.
//
// Orden de los candados: el pedido y después la intención.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Accion, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosCierreDePdf, type DatosPdfAsentadoPerdido, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes, TipoDePdfDelActa } from "../db/esquema.ts";
import {
  type ControlSalteadoDeUnaFoto,
  controlesQueElPedidoNoDice,
  type EstadoDePedidoDeCierre,
  exigirMismosControles,
  type HallazgoDeFotoPerdida,
} from "../dominio/cierreDeFotos.ts";
import {
  COMO_QUEDA_EL_PDF,
  CONTROLES_DE_LOS_PDF,
  type EstadoDePdfCerrado,
  exigirCierreAbierto,
  exigirConcesionarioDelPdf,
  exigirLoMismoQueAlPedir,
  exigirQueOtraPersonaCierre,
  exigirQueRetireElMismo,
  type HallazgoDePdf,
  type LoEncontrado,
  motivoDelCierreDePdf,
} from "../dominio/cierreDePdf.ts";
import { recursoDelInventario } from "./actaDelInventario.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import {
  conEsperaDelCandado,
  conHistorial,
  errorDeAlmacenSinComprobar,
  PLAZO_DE_LA_LECTURA_AL_CERRAR_MS,
} from "./cierreManual.ts";
import {
  AlmacenSinComprobar,
  alLogDeError,
  type ControlesDelCierre,
  type ControlSalteado,
  comprobarParaElCierre,
} from "./comprobacionDelAlmacen.ts";
import { type Db, instante, limiteDeListado, type Trx } from "./comun.ts";
import type { LogDeLaConciliacion } from "./conciliacionDeFotos.ts";
import {
  ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS,
  alertar,
  buscarEnElAlmacen,
  type Decision,
  decidir,
  documentoQueLaNombra,
  type EstadoDeLaConciliacionDePdf,
} from "./conciliacionDePdfsDelActa.ts";
import { codigoDelErrorDelAlmacen, detalleDelError, ErrorDelAlmacen } from "./errorDelAlmacen.ts";
import { almacenDeLasActas } from "./evidencias.ts";
import { tamanoMaximoDe } from "./fotos.ts";
import { recursoDeIntencionDePdf } from "./intencionesDePdfDelActa.ts";
import { PDFS_DEL_ACTA, TEXTOS_DE_LOS_PDF } from "./pdfsDeControl.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** Acciones de la auditoría: ninguna es de las que escribe la conciliación. */
export const ACCIONES_DEL_CIERRE_DE_PDF = {
  abierto: "pedir-cierre-de-pdf",
  confirmado: "confirmar-cierre-de-pdf",
  rechazado: "rechazar-cierre-de-pdf",
  retirado: "retirar-cierre-de-pdf",
  /** En el recurso de la intención que la confirmación cerró. */
  cerrar: "cerrar-pdf-pendiente",
  /** En el recurso de la intención de un PDF asentado que se perdió. */
  registrarPerdido: "registrar-pdf-asentado-perdido",
} as const;

const EVENTOS = {
  abierto: EVENTOS_DE_BIENES.cierreDePdfPedido,
  confirmado: EVENTOS_DE_BIENES.cierreDePdfConfirmado,
  rechazado: EVENTOS_DE_BIENES.cierreDePdfRechazado,
  retirado: EVENTOS_DE_BIENES.cierreDePdfRetirado,
} as const satisfies Record<EstadoDePedidoDeCierre, { tipo: string; version: number }>;

/**
 * Desde cuándo una pendiente cuenta como «la conciliación ya no la resuelve sola»: la antigüedad mínima más una hora, el
 * período de la tarea.
 */
export const ESPERA_DE_LA_CONCILIACION_DE_PDFS_MS = ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS + 60 * 60 * 1000;

const TIPO = "PedidoDeCierreDePdf";
const TIPO_DEL_PDF = "PdfDelActa";
const recurso = (id: string) => `bienes.cierre-de-pdf/${id}`;

/** El PDF que se quiso cargar: la intención con su estado actual. */
export type PdfDelCierre = {
  intencionId: string;
  inventarioId: string;
  tipo: TipoDePdfDelActa;
  /** El acta o la comunicación que lo iba a nombrar. */
  documentoId: string;
  /** SHA-256 del PDF que se quiso cargar. */
  huella: string;
  tamano: number;
  registradaEn: string;
  estado: EstadoDeLaConciliacionDePdf;
};

/** Un pedido de cierre tal como lo devuelven las rutas. */
export type PedidoDeCierreDePdf = {
  id: string;
  empresaId: string;
  linea: string;
  estado: EstadoDePedidoDeCierre;
  motivo: string;
  pdf: PdfDelCierre;
  /** Lo que se encontró en el almacén al pedir, y en qué estado queda el PDF si se confirma. */
  hallazgo: HallazgoDePdf;
  quedaria: EstadoDePdfCerrado;
  /** La versión que se miró y el SHA-256 recalculado de su contenido (`null` si no se leyó entero); `null` si no está. */
  encontrado: { version: string; huella: string | null } | null;
  /**
   * Los PDF asentados que se saltearon al comprobar el almacén, porque también se perdieron, del que se subió antes al que
   * se subió después. Los ids van en `null` si es de otra empresa o está fuera del alcance de quien lee (7.2.10.2).
   */
  controlesSalteados: {
    intencionId: string | null;
    inventarioId: string | null;
    documentoId: string | null;
    hallazgo: HallazgoDeFotoPerdida;
    /** Cuándo se subió. Va siempre: quien confirma la compara con los cambios de configuración del almacén. */
    subidaEn: string;
  }[];
  pedidoPor: string;
  pedidoEn: string;
  /** Quién y cuándo lo confirmó, lo rechazó o lo retiró, y por qué si no se confirmó. */
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoDeLaRespuesta: string | null;
};

export type EntradaDeCierreDePdf = { intencionId: string; motivo?: string | null };

export type FiltroDeCierresDePdf = {
  estado?: EstadoDePedidoDeCierre;
  linea?: string;
  /** Solo los que el usuario puede responder: abiertos y pedidos por otra persona. */
  porResponder?: boolean;
  despuesDe?: string;
  limite?: number;
};

export type FiltroDePdfs = { linea?: string; despuesDe?: string; limite?: number };

/** Un PDF `pendiente` que la conciliación ya no resuelve sola. */
export type PdfSinConciliar = Omit<PdfDelCierre, "estado"> & {
  linea: string;
  /** El pedido de cierre abierto, si hay uno. */
  pedidoDeCierreId: string | null;
};

/** Un PDF `asentada` que ya no está en el almacén o no tiene la retención. */
export type PdfAsentadoPerdido = Omit<PdfDelCierre, "estado"> & {
  linea: string;
  /** El último hallazgo nuevo, y desde cuándo se conoce. */
  hallazgo: HallazgoDeFotoPerdida;
  perdidoDesde: string;
};

// ---------------------------------------------------------------------------------------------------------------------
// La intención: autorización y si se puede cerrar

type Intencion = {
  id: string;
  inventarioId: string;
  empresaId: string;
  linea: string;
  tipo: TipoDePdfDelActa;
  documentoId: string;
  clave: string;
  huella: string;
  tamano: number;
  estado: EstadoDeLaConciliacionDePdf;
  registradaEn: Date;
};

const COLUMNAS = [
  "i.id",
  "i.inventario_id",
  "i.empresa_id",
  "i.linea",
  "i.tipo",
  "i.documento_id",
  "i.archivo_clave",
  "i.huella",
  "i.tamano",
  "i.estado",
  "i.registrada_en",
] as const;

async function intencionPorId(db: Db | Trx, id: string): Promise<Intencion | null> {
  const i = await db
    .selectFrom("bienes.intenciones_de_pdf_del_acta as i")
    .select(COLUMNAS)
    .where("i.id", "=", id)
    .executeTakeFirst();
  if (!i) return null;
  return {
    id: i.id,
    inventarioId: i.inventario_id,
    empresaId: i.empresa_id,
    linea: i.linea,
    tipo: i.tipo,
    documentoId: i.documento_id,
    clave: i.archivo_clave,
    huella: i.huella,
    tamano: Number(i.tamano),
    estado: i.estado,
    registradaEn: new Date(i.registrada_en),
  };
}

/** De la empresa del usuario y con la acción sobre su línea entera; si no, el 404 que da `noEsta`. */
function exigirSobre(
  usuario: Usuario,
  accion: Accion,
  de: { empresaId: string; linea: string },
  noEsta: () => ErrorDeDominio,
): void {
  if (de.empresaId !== usuario.empresa) throw noEsta();
  try {
    exigir(usuario, accion, recursoDelInventario(de));
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEsta();
    throw error;
  }
}

async function intencionParaPedir(db: Db | Trx, usuario: Usuario, id: string): Promise<Intencion> {
  const noEsta = () => noEncontrado(TIPO_DEL_PDF, id);
  const intencion = await intencionPorId(db, id);
  if (!intencion) throw noEsta();
  exigirSobre(usuario, "escribir", intencion, noEsta);
  return intencion;
}

/** Que se pueda cerrar: sigue `pendiente`, sin una carga que pueda estar en curso y sin otro pedido abierto. */
async function exigirCerrable(
  db: Db | Trx,
  deps: DependenciasDeBienes,
  intencion: Intencion,
  pedidoId: string | null,
): Promise<void> {
  const conflicto = (codigo: string, titulo: string, detalle: string) =>
    new ErrorDeDominio({ codigo, titulo, estado: 409, detalle });
  if (intencion.estado !== "pendiente") {
    throw conflicto(
      "pdf-no-pendiente",
      "El PDF ya no está pendiente",
      `Ya está ${intencion.estado}: no hay qué cerrar`,
    );
  }
  if (intencion.registradaEn.getTime() >= ahoraDe(deps).getTime() - ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS) {
    const detalle = `Hay que esperar ${ANTIGUEDAD_MINIMA_DE_UNA_INTENCION_MS / 60_000} min desde que se registró`;
    throw conflicto("pdf-con-carga-en-curso", "El PDF puede tener la carga en curso", detalle);
  }
  const otro = await db
    .selectFrom("bienes.pedidos_de_cierre_de_pdf")
    .select("id")
    .where("intencion_id", "=", intencion.id)
    .where("estado", "=", "abierto")
    .where("id", "<>", pedidoId ?? "")
    .executeTakeFirst();
  if (otro) {
    const detalle = "Primero hay que confirmar, rechazar o retirar ese pedido";
    throw conflicto("pdf-con-pedido-abierto", "El PDF ya tiene un pedido de cierre abierto", detalle);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// El almacén

const almacenSinComprobar = (detalle: string, causa?: unknown) =>
  errorDeAlmacenSinComprobar("los PDF del acta", `${detalle}: no se cerró nada`, causa);

/** El mismo texto sin ningún asentado y con uno de control que falló: puede ser de otra empresa. El detalle, al log. */
const SIN_CONTROL = "El almacén no se pudo comprobar con los PDF que ya están asentados";

type Cerrable = LoEncontrado & Pick<Decision, "detalle" | "alerta">;

/** Lo que se vio en el almacén: qué hay del PDF, con cuáles se comprobó y cuáles se saltearon. */
type Consulta = { encontrado: Cerrable } & ControlesDelCierre;

/**
 * Mira el PDF y comprueba el almacén (REQ-BIE-006; ADR 0002). 422 `pdf-bien-guardado` si está y un documento lo nombra:
 * no es un PDF perdido. 503 si el almacén no respondió o no se pudo comprobar. No escribe nada.
 *
 * Un PDF que está en su clave con el contenido que se registró ya prueba que el almacén es el suyo: por él no hacen falta
 * dos asentados sanos, uno de cada lado, y alcanza con el más reciente. Si falta, o lo que hay es otra cosa, sí.
 */
async function consultar(
  deps: DependenciasDeBienes,
  intencion: Intencion,
  log?: LogDeLaConciliacion,
): Promise<Consulta> {
  const almacen = almacenDeLasActas(deps);
  if (!conHistorial(almacen)) throw almacenSinComprobar("El almacén no permite consultar la retención o las versiones");
  const hallado = await buscarEnElAlmacen(
    almacen,
    intencion,
    undefined,
    PLAZO_DE_LA_LECTURA_AL_CERRAR_MS,
    tamanoMaximoDe(deps),
  );
  if (hallado.tipo === "error") {
    const { error, motivo } = hallado;
    const { id: intencionId, clave } = intencion;
    const objeto = { intencionId, clave, motivo, codigo: codigoDelErrorDelAlmacen(error) };
    alLogDeError(log, { ...objeto, error: detalleDelError(error) }, "No se pudo mirar el PDF del cierre manual");
    throw almacenSinComprobar("El almacén no respondió por el PDF", new ErrorDelAlmacen(error, clave));
  }
  let encontrado: Cerrable;
  if (hallado.tipo === "ausente") {
    const detalle = { motivo: "archivo-ausente" };
    encontrado = { hallazgo: "archivo-ausente", version: null, huella: null, detalle, alerta: null };
  } else {
    const { hallazgo, version, huella, detalle, alerta } = await decidir(hallado, intencion, () =>
      documentoQueLaNombra(deps.db, intencion),
    );
    if (hallazgo === "asentado") {
      throw new ErrorDeDominio({
        codigo: "pdf-bien-guardado",
        titulo: "El PDF está bien guardado",
        estado: 422,
        detalle: "Está en el almacén y un acta o una comunicación lo nombra: no se cierra a mano y sigue pendiente",
      });
    }
    const tamano = "tamano" in hallado ? (hallado.tamano ?? null) : null;
    encontrado = { hallazgo, version, huella, tamano, detalle, alerta };
  }
  const esElRegistrado = encontrado.huella === intencion.huella;
  let comprobado: ControlesDelCierre | null;
  try {
    comprobado = await comprobarParaElCierre(
      { db: deps.db, almacen, origen: PDFS_DEL_ACTA, textos: TEXTOS_DE_LOS_PDF, ...(log ? { log } : {}) },
      [intencion.id],
      () => esElRegistrado,
    );
  } catch (error) {
    if (!(error instanceof AlmacenSinComprobar)) throw error;
    throw almacenSinComprobar(SIN_CONTROL, error);
  }
  if (comprobado === null) {
    log?.warn({ intencionId: intencion.id }, "No hay ningún PDF asentado: no se cierra a mano ninguno");
    throw almacenSinComprobar(SIN_CONTROL);
  }
  return { encontrado, ...comprobado };
}

/** Lo que va en la auditoría además del pedido. Los controles pueden ser de otra empresa: ninguna ruta los muestra. */
const loQueSeVio = (intencion: Intencion, { encontrado, controles, salteados }: Consulta) => ({
  clave: intencion.clave,
  respuestaDelAlmacen: encontrado.detalle,
  pdfsDeControl: controles,
  controlesSalteados: salteados,
});

// ---------------------------------------------------------------------------------------------------------------------
// El pedido

const alcanceSobreLaLinea = (usuario: Usuario) =>
  condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea" });

/** Los salteados de esos pedidos. El que el usuario no puede leer sale sin sus ids, pero con cuándo se subió. */
async function controlesSalteados(db: Db | Trx, usuario: Usuario, pedidos: readonly string[]) {
  const filas = await db
    .selectFrom("bienes.controles_salteados_del_cierre_de_pdf as c")
    .innerJoin("bienes.intenciones_de_pdf_del_acta as i", "i.id", "c.control_id")
    .select(["c.pedido_id", "c.hallazgo", "i.id", "i.inventario_id", "i.documento_id", "i.registrada_en"])
    .select((eb) =>
      eb.and([eb("i.empresa_id", "=", usuario.empresa), alcanceSobreLaLinea(usuario).enAlias("i")]).as("visible"),
    )
    .where("c.pedido_id", "in", [...pedidos])
    .orderBy("i.registrada_en")
    .orderBy("i.id")
    .execute();
  return (pedidoId: string): PedidoDeCierreDePdf["controlesSalteados"] =>
    filas
      .filter((f) => f.pedido_id === pedidoId)
      .map((f) => ({
        intencionId: f.visible ? f.id : null,
        inventarioId: f.visible ? f.inventario_id : null,
        documentoId: f.visible ? f.documento_id : null,
        hallazgo: f.hallazgo,
        subidaEn: instante(f.registrada_en),
      }));
}

/** Los pedidos por id, en ese orden, con los salteados como los ve el usuario. */
async function pedidosPorId(db: Db | Trx, usuario: Usuario, ids: readonly string[]): Promise<PedidoDeCierreDePdf[]> {
  if (ids.length === 0) return [];
  const filas = await db
    .selectFrom("bienes.pedidos_de_cierre_de_pdf as p")
    .innerJoin("bienes.intenciones_de_pdf_del_acta as i", "i.id", "p.intencion_id")
    .selectAll("p")
    .select(["i.inventario_id", "i.tipo", "i.documento_id", "i.huella", "i.tamano", "i.registrada_en"])
    .select("i.estado as estado_del_pdf")
    .where("p.id", "in", [...ids])
    .execute();
  const salteadosDe = await controlesSalteados(db, usuario, ids);
  return ids.flatMap((id) => {
    const p = filas.find((fila) => fila.id === id);
    if (!p) return [];
    return [
      {
        id: p.id,
        empresaId: p.empresa_id,
        linea: p.linea,
        estado: p.estado,
        motivo: p.motivo,
        pdf: {
          intencionId: p.intencion_id,
          inventarioId: p.inventario_id,
          tipo: p.tipo,
          documentoId: p.documento_id,
          huella: p.huella,
          tamano: Number(p.tamano),
          registradaEn: instante(p.registrada_en),
          estado: p.estado_del_pdf,
        },
        hallazgo: p.hallazgo,
        quedaria: p.quedaria,
        encontrado:
          p.version_encontrada === null ? null : { version: p.version_encontrada, huella: p.huella_encontrada },
        controlesSalteados: salteadosDe(id),
        pedidoPor: p.pedido_por,
        pedidoEn: instante(p.pedido_en),
        respondidoPor: p.respondido_por,
        respondidoEn: p.respondido_en === null ? null : instante(p.respondido_en),
        motivoDeLaRespuesta: p.motivo_de_la_respuesta,
      },
    ];
  });
}

/** El tamaño del archivo que se encontró al pedir, si se supo. Las rutas no lo muestran (T1-565). */
async function tamanoAlPedir(db: Db, id: string): Promise<number | null> {
  const fila = await db
    .selectFrom("bienes.pedidos_de_cierre_de_pdf")
    .select("tamano_encontrado as tamano")
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return fila.tamano === null ? null : Number(fila.tamano);
}

/** El pedido de la empresa del usuario, con alcance sobre su línea entera; si no, 404 que nombra el pedido. */
async function pedidoAutorizado(db: Db | Trx, usuario: Usuario, accion: Accion, id: string) {
  const noEsta = () => noEncontrado(TIPO, id);
  const [pedido] = await pedidosPorId(db, usuario, [id]);
  if (!pedido) throw noEsta();
  exigirSobre(usuario, accion, pedido, noEsta);
  return pedido;
}

/** El pedido abierto, para la persona que `exigirPersona` deja: otra para responder, la misma para retirar. */
async function pedidoParaTerminar(
  db: Db | Trx,
  usuario: Usuario,
  id: string,
  exigirPersona: (pedidoPor: string, actor: string) => void,
) {
  const pedido = await pedidoAutorizado(db, usuario, "escribir", id);
  exigirPersona(pedido.pedidoPor, actorDe(usuario));
  exigirCierreAbierto(pedido.estado);
  return pedido;
}

/** Si vence la espera, 409 `pdf-ocupado`. */
const conEspera = (trx: Trx, deps: DependenciasDeBienes, tomar: () => Promise<unknown>) =>
  conEsperaDelCandado(
    trx,
    deps,
    tomar,
    () =>
      new ErrorDeDominio({
        codigo: "pdf-ocupado",
        titulo: "Otra operación está usando el PDF o el pedido",
        estado: 409,
        detalle: "La conciliación, una carga u otro pedido lo tiene tomado: volvé a intentarlo",
      }),
  );

const tomarPedido = (trx: Trx, id: string) =>
  trx.selectFrom("bienes.pedidos_de_cierre_de_pdf").select("id").where("id", "=", id).forUpdate().execute();
const tomarIntencion = (trx: Trx, id: string) =>
  trx.selectFrom("bienes.intenciones_de_pdf_del_acta").select("id").where("id", "=", id).forUpdate().execute();

/** Audita cómo quedó el pedido, sin los motivos (T1-499), y lo publica. */
async function asentar(
  trx: Trx,
  pedido: PedidoDeCierreDePdf,
  { actor, en }: { actor: string; en: Date },
  opciones: { antes?: PedidoDeCierreDePdf; visto?: object } = {},
): Promise<void> {
  // En la auditoría van los salteados de `visto`, con sus ids, o ninguno: los del pedido son los que ve el usuario.
  const auditable = ({ controlesSalteados: _, ...resto }: PedidoDeCierreDePdf) => resto;
  await auditarSinTextos(trx, {
    de: "cierreDePdf",
    actor,
    accion: ACCIONES_DEL_CIERRE_DE_PDF[pedido.estado],
    recurso: recurso(pedido.id),
    empresaId: pedido.empresaId,
    ...(opciones.antes ? { antes: auditable(opciones.antes) } : {}),
    despues: { ...auditable(pedido), ...opciones.visto },
  });
  await publicar(trx, {
    ...EVENTOS[pedido.estado],
    datos: {
      cierreId: pedido.id,
      empresaId: pedido.empresaId,
      linea: pedido.linea,
      estado: pedido.estado,
      intencionId: pedido.pdf.intencionId,
      inventarioId: pedido.pdf.inventarioId,
      tipo: pedido.pdf.tipo,
      hallazgo: pedido.hallazgo,
      quedaria: pedido.quedaria,
      pedidoPor: pedido.pedidoPor,
      en: instante(en),
      autor: actor,
    } satisfies DatosCierreDePdf,
  });
}

async function releer(trx: Trx, usuario: Usuario, id: string): Promise<PedidoDeCierreDePdf> {
  const [pedido] = await pedidosPorId(trx, usuario, [id]);
  if (!pedido) throw noEncontrado(TIPO, id);
  return pedido;
}

// ---------------------------------------------------------------------------------------------------------------------
// Los asentados que se perdieron

/** Los salteados como los compara `controlesQueElPedidoNoDice`, con el PDF pedido en el lugar de la foto. */
const porElPdf = (intencionId: string, salteados: readonly { id: string; hallazgo: HallazgoDeFotoPerdida }[]) =>
  salteados.map(({ id, hallazgo }): ControlSalteadoDeUnaFoto => ({ fotoId: intencionId, controlId: id, hallazgo }));

/**
 * Registra cada asentado que se perdió, para que alguien lo investigue: no cambia su estado. Una vez por PDF y hallazgo.
 * Primero se insertan todos, en orden de id, y recién después se audita y se publica: auditar toma la cabeza de la
 * auditoría hasta el fin de la transacción, y con un insert después dos pedidos a la vez se traban entre sí.
 *
 * Lo que se audita y se publica es de la empresa del asentado: no nombra el pedido ni el PDF por los que se supo, que
 * pueden ser de otra (contrato 7.2.10.2).
 */
async function registrarLosPerdidos(trx: Trx, actor: string, ahora: Date, salteados: readonly ControlSalteado[]) {
  if (salteados.length === 0) return;
  const perdidos: { pdf: Intencion; visto: Pick<ControlSalteado, "hallazgo" | "clave" | "version"> }[] = [];
  for (const { id, fotos: _pedidas, ...visto } of salteados.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
    const pdf = await intencionPorId(trx, id);
    if (!pdf) throw noEncontrado(TIPO_DEL_PDF, id);
    perdidos.push({ pdf, visto });
  }
  const nuevos = await trx
    .insertInto("bienes.pdfs_asentados_perdidos")
    .values(
      perdidos.map(({ pdf, visto }) => ({
        intencion_id: pdf.id,
        empresa_id: pdf.empresaId,
        hallazgo: visto.hallazgo,
        registrada_por: actor,
        registrada_en: ahora,
      })),
    )
    .onConflict((oc) => oc.columns(["intencion_id", "hallazgo"]).doNothing())
    .returning("intencion_id")
    .execute();
  const registrados = new Set(nuevos.map((n) => n.intencion_id));
  for (const { pdf, visto } of perdidos.filter((p) => registrados.has(p.pdf.id))) {
    const { id, inventarioId, tipo, documentoId, empresaId, linea, huella } = pdf;
    await auditar<TablasDeBienes>(trx, {
      actor,
      accion: ACCIONES_DEL_CIERRE_DE_PDF.registrarPerdido,
      recurso: recursoDeIntencionDePdf(id),
      despues: { intencionId: id, inventarioId, tipo, documentoId, huella, ...visto },
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.pdfAsentadoPerdido,
      datos: {
        intencionId: id,
        inventarioId,
        tipo,
        documentoId,
        empresaId,
        linea,
        hallazgo: visto.hallazgo,
        en: instante(ahora),
      } satisfies DatosPdfAsentadoPerdido,
    });
  }
}

/**
 * Los que se saltean al confirmar y el pedido no decía quedan registrados en su propia transacción, porque la confirmación
 * va a dar 409. Va después de autorizar a quien confirma. Devuelve lo que decía el pedido.
 */
async function registrarLosQueNoDice(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedido: PedidoDeCierreDePdf,
  salteados: readonly ControlSalteado[],
): Promise<ControlSalteadoDeUnaFoto[]> {
  if (salteados.length === 0) return [];
  const { intencionId } = pedido.pdf;
  const filas = await deps.db
    .selectFrom("bienes.controles_salteados_del_cierre_de_pdf")
    .select(["control_id as id", "hallazgo"])
    .where("pedido_id", "=", pedido.id)
    .execute();
  const delPedido = porElPdf(intencionId, filas);
  const otros = new Set(
    controlesQueElPedidoNoDice(delPedido, porElPdf(intencionId, salteados)).map((c) => c.controlId),
  );
  if (otros.size > 0) {
    const nuevos = salteados.filter((s) => otros.has(s.id));
    await enTransaccion(deps.db, (trx) => registrarLosPerdidos(trx, actorDe(usuario), ahoraDe(deps), nuevos));
  }
  return delPedido;
}

// ---------------------------------------------------------------------------------------------------------------------
// Escritura

/**
 * Pide cerrar un PDF pendiente, con motivo escrito (REQ-BIE-006; contrato 5.4.2). No cambia el PDF: queda abierto hasta
 * que otra persona lo responda, y mientras tanto la conciliación lo puede resolver.
 */
export async function pedirCierreDePdf(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: EntradaDeCierreDePdf,
  log?: LogDeLaConciliacion,
): Promise<PedidoDeCierreDePdf> {
  exigirConcesionarioDelPdf(usuario);
  const intencion = await intencionParaPedir(deps.db, usuario, entrada.intencionId);
  const motivo = motivoDelCierreDePdf(entrada.motivo);
  await exigirCerrable(deps.db, deps, intencion, null);
  const consulta = await consultar(deps, intencion, log);
  const { encontrado, salteados } = consulta;
  return enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, () => tomarIntencion(trx, intencion.id));
    await exigirCerrable(trx, deps, await intencionParaPedir(trx, usuario, intencion.id), null);
    const id = nuevoId("cpd");
    const quien = { actor: actorDe(usuario), en: ahoraDe(deps) };
    await trx
      .insertInto("bienes.pedidos_de_cierre_de_pdf")
      .values({
        id,
        intencion_id: intencion.id,
        empresa_id: intencion.empresaId,
        linea: intencion.linea,
        motivo,
        hallazgo: encontrado.hallazgo,
        quedaria: COMO_QUEDA_EL_PDF[encontrado.hallazgo],
        version_encontrada: encontrado.version,
        huella_encontrada: encontrado.huella,
        tamano_encontrado: encontrado.tamano ?? null,
        pedido_por: quien.actor,
        pedido_en: quien.en,
      })
      .execute();
    if (salteados.length > 0) {
      await registrarLosPerdidos(trx, quien.actor, quien.en, salteados);
      await trx
        .insertInto("bienes.controles_salteados_del_cierre_de_pdf")
        .values(salteados.map((s) => ({ pedido_id: id, control_id: s.id, hallazgo: s.hallazgo })))
        .execute();
    }
    const pedido = await releer(trx, usuario, id);
    await asentar(trx, pedido, quien, { visto: loQueSeVio(intencion, consulta) });
    return pedido;
  });
}

/**
 * Confirma el pedido otra persona del concesionario: mira de nuevo el almacén y el PDF, y lo deja en el estado que decía
 * el pedido. No borra ni mueve ningún archivo. Si se encuentra otra cosa que al pedir (409 `pdf-con-otro-hallazgo`), o
 * hay que saltear un asentado que el pedido no decía (409 `controles-distintos`; queda registrado como perdido igual), no
 * cierra nada: hay que rechazarlo y pedirlo de nuevo. Si lo pidió el mismo usuario, 403.
 */
export async function confirmarCierreDePdf(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  log?: LogDeLaConciliacion,
): Promise<PedidoDeCierreDePdf> {
  exigirConcesionarioDelPdf(usuario);
  const paraResponder = (db: Db | Trx) => pedidoParaTerminar(db, usuario, id, exigirQueOtraPersonaCierre);
  const alPedir = await paraResponder(deps.db);
  const intencion = await intencionParaPedir(deps.db, usuario, alPedir.pdf.intencionId);
  try {
    await exigirCerrable(deps.db, deps, intencion, id);
  } catch (error) {
    // Entre las dos lecturas otra persona lo pudo confirmar: se informa eso y no que el PDF ya no está pendiente (T1-463).
    if (error instanceof ErrorDeDominio) await paraResponder(deps.db);
    throw error;
  }
  const consulta = await consultar(deps, intencion, log);
  const { encontrado, salteados } = consulta;
  const delPedido = await registrarLosQueNoDice(deps, usuario, alPedir, salteados);
  // Lo que dice el pedido no cambia (la base no lo deja): alcanza con mirarlo antes de la transacción.
  const { hallazgo, encontrado: visto } = alPedir;
  const tamano = await tamanoAlPedir(deps.db, id);
  exigirLoMismoQueAlPedir(
    { hallazgo, version: visto?.version ?? null, huella: visto?.huella ?? null, tamano },
    encontrado,
  );
  exigirMismosControles(delPedido, porElPdf(intencion.id, salteados), CONTROLES_DE_LOS_PDF);
  const cerrado = await enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, async () => {
      await tomarPedido(trx, id);
      await tomarIntencion(trx, intencion.id);
    });
    const antes = await paraResponder(trx);
    await exigirCerrable(trx, deps, await intencionParaPedir(trx, usuario, intencion.id), id);
    const quien = { actor: actorDe(usuario), en: ahoraDe(deps) };
    // El PDF antes que el pedido: la base no lo deja confirmado si el PDF no quedó como decía. Con SQL porque el tipo de
    // la columna no nombra los estados de la 0014, como en la conciliación.
    await sql`update bienes.intenciones_de_pdf_del_acta set estado = ${antes.quedaria}
               where id = ${intencion.id} and estado = 'pendiente'`.execute(trx);
    await trx
      .updateTable("bienes.pedidos_de_cierre_de_pdf")
      .set({ estado: "confirmado", respondido_por: quien.actor, respondido_en: quien.en })
      .where("id", "=", id)
      .execute();
    const pedido = await releer(trx, usuario, id);
    await asentar(trx, pedido, quien, { antes, visto: loQueSeVio(intencion, consulta) });
    // El cambio de estado queda también en la historia de la intención, como el que marca la conciliación.
    await auditar<TablasDeBienes>(trx, {
      actor: quien.actor,
      accion: ACCIONES_DEL_CIERRE_DE_PDF.cerrar,
      recurso: recursoDeIntencionDePdf(intencion.id),
      despues: {
        intencion: { id: intencion.id, tipo: intencion.tipo, clave: intencion.clave, huella: intencion.huella },
        estadoAnterior: "pendiente",
        estado: pedido.quedaria,
        cierreId: id,
        pedidoPor: pedido.pedidoPor,
        confirmadoPor: quien.actor,
        ...encontrado.detalle,
      },
    });
    return pedido;
  });
  const { alerta } = encontrado;
  // Después de confirmar la transacción: la conciliación ya no vuelve a mirar este PDF ni a alertar.
  if (alerta) alertar(log, { intencionId: intencion.id, clave: intencion.clave, ...alerta.objeto }, alerta.mensaje);
  return cerrado;
}

/** Termina un pedido abierto sin cerrar el PDF ni mirar el almacén: también suelta uno que ya no se puede confirmar. */
async function terminarSinCerrar(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
  estado: "rechazado" | "retirado",
): Promise<PedidoDeCierreDePdf> {
  exigirConcesionarioDelPdf(usuario);
  const exigirPersona = estado === "retirado" ? exigirQueRetireElMismo : exigirQueOtraPersonaCierre;
  await pedidoParaTerminar(deps.db, usuario, id, exigirPersona);
  const motivo = motivoDelCierreDePdf(entrada.motivo);
  return enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, () => tomarPedido(trx, id));
    const antes = await pedidoParaTerminar(trx, usuario, id, exigirPersona);
    const quien = { actor: actorDe(usuario), en: ahoraDe(deps) };
    await trx
      .updateTable("bienes.pedidos_de_cierre_de_pdf")
      .set({ estado, respondido_por: quien.actor, respondido_en: quien.en, motivo_de_la_respuesta: motivo })
      .where("id", "=", id)
      .execute();
    const pedido = await releer(trx, usuario, id);
    await asentar(trx, pedido, quien, { antes });
    return pedido;
  });
}

/** Rechaza el pedido otra persona del concesionario, con su motivo (REQ-BIE-006). El PDF sigue pendiente. */
export const rechazarCierreDePdf = (
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
) => terminarSinCerrar(deps, usuario, id, entrada, "rechazado");

/** Retira el pedido quien lo pidió, con su motivo (REQ-BIE-006). El PDF sigue pendiente. */
export const retirarCierreDePdf = (
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
) => terminarSinCerrar(deps, usuario, id, entrada, "retirado");

// ---------------------------------------------------------------------------------------------------------------------
// Lectura

/** Un pedido de cierre, con el motivo que lee quien lo responde; 404 si es de otra empresa o de otro alcance. */
export async function leerCierreDePdf(deps: DependenciasDeBienes, usuario: Usuario, id: string) {
  exigirConcesionarioDelPdf(usuario);
  return pedidoAutorizado(deps.db, usuario, "leer", id);
}

/** Los pedidos de cierre que el usuario puede ver, filtrados en SQL y paginados por id. */
export async function listarCierresDePdf(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeCierresDePdf = {},
): Promise<{ cierres: PedidoDeCierreDePdf[]; siguiente: string | null }> {
  exigirConcesionarioDelPdf(usuario);
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.pedidos_de_cierre_de_pdf as p")
    .select("p.id")
    .where("p.empresa_id", "=", usuario.empresa)
    .where(alcanceSobreLaLinea(usuario).enAlias("p"))
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.estado) consulta = consulta.where("p.estado", "=", filtro.estado);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.porResponder) {
    consulta = consulta
      .where("p.estado", "=", "abierto")
      .where(sql<boolean>`not bienes.es_la_misma_persona(p.pedido_por, ${actorDe(usuario)})`);
  }
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const ids = (await consulta.execute()).map((f) => f.id);
  const pagina = ids.slice(0, limite);
  return {
    cierres: await pedidosPorId(deps.db, usuario, pagina),
    siguiente: ids.length > limite ? (pagina.at(-1) ?? null) : null,
  };
}

/** Los PDF de la empresa que el usuario puede ver, por id: la base de los dos listados que siguen. */
const pdfsVisibles = (deps: DependenciasDeBienes, usuario: Usuario, { linea, despuesDe, limite }: FiltroDePdfs) => {
  let consulta = deps.db
    .selectFrom("bienes.intenciones_de_pdf_del_acta as i")
    .select(COLUMNAS)
    .where("i.empresa_id", "=", usuario.empresa)
    .where(alcanceSobreLaLinea(usuario).enAlias("i"))
    .orderBy("i.id")
    .limit(limiteDeListado(limite) + 1);
  if (linea) consulta = consulta.where("i.linea", "=", linea);
  if (despuesDe) consulta = consulta.where("i.id", ">", despuesDe);
  return consulta;
};

type FilaDePdf = Awaited<ReturnType<ReturnType<typeof pdfsVisibles>["executeTakeFirstOrThrow"]>>;
const datosDe = (f: FilaDePdf) => ({
  intencionId: f.id,
  inventarioId: f.inventario_id,
  linea: f.linea,
  tipo: f.tipo,
  documentoId: f.documento_id,
  huella: f.huella,
  tamano: Number(f.tamano),
  registradaEn: instante(f.registrada_en),
});

function paginaDe<Fila extends { id: string }>(filas: Fila[], limite: number | undefined) {
  const pagina = filas.slice(0, limiteDeListado(limite));
  return { pagina, siguiente: filas.length > pagina.length ? (pagina.at(-1)?.id ?? null) : null };
}

/**
 * Los PDF `pendiente` de la empresa que la conciliación ya no resuelve sola: registrados hace más de
 * `ESPERA_DE_LA_CONCILIACION_DE_PDFS_MS`. No consulta el almacén: puede haber sanos, los de una línea frenada.
 */
export async function listarPdfsSinConciliar(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDePdfs = {},
): Promise<{ pdfs: PdfSinConciliar[]; siguiente: string | null }> {
  exigirConcesionarioDelPdf(usuario);
  const filas = await pdfsVisibles(deps, usuario, filtro)
    .leftJoin("bienes.pedidos_de_cierre_de_pdf as p", (j) =>
      j.onRef("p.intencion_id", "=", "i.id").on("p.estado", "=", "abierto"),
    )
    .select("p.id as pedido_id")
    .where("i.estado", "=", "pendiente")
    .where("i.registrada_en", "<", new Date(ahoraDe(deps).getTime() - ESPERA_DE_LA_CONCILIACION_DE_PDFS_MS))
    .execute();
  const { pagina, siguiente } = paginaDe(filas, filtro.limite);
  return { pdfs: pagina.map((f) => ({ ...datosDe(f), pedidoDeCierreId: f.pedido_id })), siguiente };
}

/**
 * Los PDF `asentada` de la empresa que ya no están en el almacén o no tienen la retención, para investigarlos (T1-534;
 * REQ-BIE-006). Son los que se encontraron al pedir o confirmar un cierre: no es una revisión de todos los asentados. De
 * cada uno, el último hallazgo nuevo.
 */
export async function listarPdfsAsentadosPerdidos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDePdfs = {},
): Promise<{ pdfs: PdfAsentadoPerdido[]; siguiente: string | null }> {
  exigirConcesionarioDelPdf(usuario);
  const filas = await pdfsVisibles(deps, usuario, filtro)
    .innerJoin("bienes.pdfs_asentados_perdidos as p", "p.intencion_id", "i.id")
    .distinctOn("i.id")
    .select(["p.hallazgo", "p.registrada_en as perdido_desde"])
    .orderBy("p.registrada_en", "desc")
    // Si los dos son del mismo instante, el que dice que no está.
    .orderBy("p.hallazgo")
    .execute();
  const { pagina, siguiente } = paginaDe(filas, filtro.limite);
  return {
    pdfs: pagina.map((f) => ({ ...datosDe(f), hallazgo: f.hallazgo, perdidoDesde: instante(f.perdido_desde) })),
    siguiente,
  };
}
