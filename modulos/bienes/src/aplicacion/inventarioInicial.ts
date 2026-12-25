// Inventario inicial del Acta de TdP (REQ-BIE-006; contrato 5.4.2 y 1.1.1.158) y línea de base de los dos primeros años
// (REQ-BIE-007; contrato 9.6.7, técnico 26.2.6).
//
// Congelar toma, en una transacción, cada bien del informe conjunto cerrado de la empresa en la línea tal como quedó en
// él (su relevamiento, sus observaciones, «en discrepancia», contrato 6.1.5, y sus ocupaciones, sin la identidad de los
// ocupantes) con la versión del maestro y el estado que regían al cierre del informe (T1-168, contrato 6.1), y lo
// guarda con la huella SHA-256 de su JSON canónico, sin nada que diga que alguien firmó: ADR 0017 (A), la huella se
// imprime en el acta, las partes la firman fuera del sistema y el PDF se carga después (`actaDelInventario.ts`). El
// congelamiento se encadena en la auditoría y el inventario guarda la secuencia y la huella de ese registro (ADR 0017,
// D). Sale del informe conjunto cerrado de la línea (REQ-BIE-003): sin él no hay inventario inicial. No cambia ni se
// borra (la base lo rechaza): los cambios posteriores son versiones nuevas del inventario vivo. Lo pide una persona y lo
// confirma otra (`pedidosDeCongelamiento.ts`, T1-476); en un solo paso, hasta T1-478.
// La verificación recalcula la huella y la compara con la guardada y con los registros encadenados.
//
// Autorización por recurso (contrato 7.2.10.2): el inventario es de una empresa y una línea, sin ramal (quien está
// restringido a algunos ramales no lo congela ni lo lee entero); el alta toma la empresa del usuario; leer o verificar
// por id carga el inventario y llama `exigir`; el listado filtra el alcance en SQL. La línea de base de un bien se
// autoriza por el bien.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import { type DatosInventarioInicialCongelado, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { type EstadoDeBien, fechaArgentina, fechaValida } from "../dominio/bienes.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  compararConElInicio,
  type DatosDelActa,
  dentroDeLaLineaDeBase,
  type EntradaDelActa,
  type EstadoInicial,
  exigirLaDeLaRed,
  finDeLaLineaDeBase,
  sinControlDeLaRed,
  validarActa,
} from "../dominio/lineaDeBase.ts";
import {
  ACCIONES_ENCADENADAS,
  type ActaDelInventario,
  type ArchivosLeidos,
  type Comprobacion,
  type ComunicacionDeLaHuella,
  type FilaContraElCongelamiento,
  leerArchivos,
  pdfsParaAuditar,
  pruebaDelInventario,
  pruebasDelInventario,
  type RegistroEncadenado,
  recursoDeInventario as recurso,
  recursoDelInventario,
  sinLeerNada,
  TIPO_DEL_INVENTARIO as TIPO,
} from "./actaDelInventario.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes, recursoDe } from "./bienes.ts";
import { type Db, instante, limiteDeListado, type Trx } from "./comun.ts";
import { historialesParaAuditar, type LogDeLaVerificacion } from "./historialDeLosPdfDelActa.ts";
import type { BienDelInformeCerrado } from "./informesConjuntos.ts";
import { candadoDelInforme } from "./observaciones.ts";
import { pedidoAbierto, terminarPedido } from "./pedidoDeCongelamientoGuardado.ts";
import { contarVerificacion } from "./topeDeVerificacion.ts";

/** Un bien tal como quedó en el inventario inicial: lo del informe conjunto más su versión del maestro y su estado. */
export type BienDelInventarioInicial = BienDelInformeCerrado & {
  /** La versión del maestro que se congeló. */
  version: number;
  km: number | null;
  /** REQ-BIE-007: el estado inicial, la línea de base de los 2 años; `null` si no se cargó. */
  estado: EstadoDeBien | null;
};

/** Lo que se congela: su huella es la del JSON canónico de este objeto, y es la que se imprime en el acta. */
export type ContenidoDelInventarioInicial = {
  empresaId: string;
  linea: string;
  informeConjuntoId: string;
  fechaDelActa: string;
  referenciaDelActa: string;
  bienes: BienDelInventarioInicial[];
};

export type ResumenDelInventarioInicial = {
  id: string;
  empresaId: string;
  linea: string;
  informeConjuntoId: string;
  fechaDelActa: string;
  referenciaDelActa: string;
  /** AAAA-MM-DD, exclusive: hasta ahí rige la línea de base del contrato 9.6.7. */
  finDeLaLineaDeBase: string;
  /** SHA-256 del JSON canónico del contenido: la que se imprime en el acta antes de firmarla (ADR 0017). */
  huella: string;
  bienes: number;
  enDiscrepancia: number;
  /** Quién lo congeló: con pedido (T1-476), quien lo confirmó. */
  congeladoPor: string;
  congeladoEn: string;
  /** El pedido del que salió y quién lo hizo: otra persona. Nulos si se congeló en un solo paso. */
  pedidoId: string | null;
  pedidoPor: string | null;
};

export type InventarioInicial = ResumenDelInventarioInicial & {
  contenido: ContenidoDelInventarioInicial;
  /** El registro de la auditoría que encadena el congelamiento (ADR 0017, D); nulo solo antes de T1-167. */
  registro: RegistroEncadenado | null;
  /** El acta firmada fuera del sistema, con su PDF y la constancia de quién firmó según el acta; nula hasta cargarla. */
  acta: ActaDelInventario | null;
  /** Las comunicaciones fehacientes de la huella (contrato 34.3). */
  comunicaciones: ComunicacionDeLaHuella[];
};

export type PedidoDeCongelamiento = EntradaDelActa & { linea: string };

export type FiltroDeInventariosIniciales = { linea?: string; despuesDe?: string; limite?: number };

/** Lo que la verificación dice siempre: quién firmó no lo comprueba el sistema. */
export const AUTORIA_DEL_ACTA =
  "Quién firmó el acta lo verifica una persona mirando el PDF: el sistema no lo afirma, solo comprueba que el " +
  "contenido, el PDF y las constancias de envío son los que quedaron registrados.";

/** La acción con que se audita una manipulación vista en una verificación que no terminó (T1-356). */
export const ACCION_DE_VERIFICACION_INCOMPLETA = "verificar-incompleta";

export type VerificacionDelInventarioInicial = {
  inventarioId: string;
  /** La huella guardada al congelar. */
  huella: string;
  /** La huella del contenido tal como está hoy en la base. */
  huellaRecalculada: string;
  /** Todas las comprobaciones coinciden; `false` también si alguna no se pudo verificar (`sinVerificar`). */
  integro: boolean;
  /** Qué se comprobó y contra qué (ADR 0017, D). */
  comprobaciones: Comprobacion[];
  actaCargada: boolean;
  comunicadaA: string[];
  faltaComunicarA: string[];
  autoria: string;
};

const informeAbierto = (linea: string) =>
  new ErrorDeDominio({
    codigo: "informe-conjunto-abierto",
    titulo: "El informe conjunto de la línea no está cerrado",
    estado: 422,
    detalle:
      `El inventario inicial de la línea ${linea} sale del informe conjunto cerrado (contrato 6.1): ` +
      "cerralo antes de congelar el inventario del Acta de TdP",
  });

function consultaDeInventarios(db: Db | Trx) {
  return db
    .selectFrom("bienes.inventarios_iniciales as i")
    .select([
      "i.id",
      "i.empresa_id",
      "i.linea",
      "i.informe_conjunto_id",
      sql<string>`i.fecha_del_acta::text`.as("fecha_del_acta"),
      "i.referencia_del_acta",
      "i.huella",
      "i.bienes",
      "i.en_discrepancia",
      "i.congelado_por",
      "i.congelado_en",
      "i.pedido_id",
      "i.pedido_por",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeInventarios>["executeTakeFirstOrThrow"]>>;

const resumenDe = (f: Fila): ResumenDelInventarioInicial => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  informeConjuntoId: f.informe_conjunto_id,
  fechaDelActa: f.fecha_del_acta,
  referenciaDelActa: f.referencia_del_acta,
  finDeLaLineaDeBase: finDeLaLineaDeBase(f.fecha_del_acta),
  huella: f.huella,
  bienes: f.bienes,
  enDiscrepancia: f.en_discrepancia,
  congeladoPor: f.congelado_por,
  congeladoEn: instante(f.congelado_en),
  pedidoId: f.pedido_id,
  pedidoPor: f.pedido_por,
});

async function leerPorId(db: Db | Trx, id: string): Promise<InventarioInicial | null> {
  const fila = await consultaDeInventarios(db)
    .select(["i.contenido", "i.auditoria_secuencia", "i.auditoria_huella"])
    .where("i.id", "=", id)
    .executeTakeFirst();
  if (!fila) return null;
  return {
    ...resumenDe(fila),
    contenido: fila.contenido as ContenidoDelInventarioInicial,
    registro:
      fila.auditoria_secuencia === null || fila.auditoria_huella === null
        ? null
        : { secuencia: Number(fila.auditoria_secuencia), huella: fila.auditoria_huella },
    ...(await pruebasDelInventario(db, id)),
  };
}

/** Carga el inventario y exige la acción sobre su empresa y línea; si no existe o es de otro alcance, 404. */
async function inventarioAutorizado(db: Db | Trx, usuario: Usuario, id: string): Promise<InventarioInicial> {
  const inventario = await leerPorId(db, id);
  if (!inventario) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", recursoDelInventario(inventario));
  return inventario;
}

/**
 * Cada bien del informe conjunto cerrado con la versión del maestro que regía al cierre: el número, el km y el estado
 * (T1-168; contrato 5.4.2 y 6.1: el inventario que acompaña el acta es el relevado, no el estado vivo al congelar). Rige
 * la versión con `vigente_desde <= cerrado_en < vigente_hasta` (o sin `vigente_hasta`), como el inventario «a una fecha».
 */
async function conSuVersionAlCierre(
  db: Db | Trx,
  empresa: string,
  cerradoEn: Date,
  bienes: BienDelInformeCerrado[],
): Promise<BienDelInventarioInicial[]> {
  if (bienes.length === 0) return [];
  const versiones = await db
    .selectFrom("bienes.versiones_bien")
    .select(["bien_id", "numero", sql<string | null>`km::text`.as("km"), "estado"])
    .where("vigente_desde", "<=", cerradoEn)
    .where((eb) => eb.or([eb("vigente_hasta", "is", null), eb("vigente_hasta", ">", cerradoEn)]))
    .where("empresa_id", "=", empresa)
    .where(
      "bien_id",
      "in",
      bienes.map((b) => b.bienId),
    )
    .execute();
  const porBien = new Map(versiones.map((v) => [v.bien_id, v]));
  return bienes.map((b) => {
    const version = porBien.get(b.bienId);
    if (!version) throw new Error(`El bien ${b.bienId} no tiene versión vigente al cierre del informe conjunto`);
    return {
      ...b,
      version: version.numero,
      km: version.km === null ? null : Number(version.km),
      estado: (version.estado as EstadoDeBien | null) ?? null,
    };
  });
}

/**
 * Exige que el acta sea la que confirmó la red de la línea, si ya confirmó una (contrato 5.4.2): si no, 409. Sin la
 * lectura conectada, 503 (T1-458); si falla, sale su error: nunca se toma como que la red no tiene acta. La lectura
 * toma el candado de la confirmación de la red hasta el fin de la transacción: si hay una en curso, espera y lee su
 * resultado. Por eso se llama con los candados de bienes ya tomados y antes de auditar: auditar primero podría trabarse
 * con la confirmación, que tiene el candado de la red cuando pide la cabeza de la auditoría.
 */
export async function exigirActaDeLaRed(
  trx: Trx,
  deps: Pick<DependenciasDeBienes, "actaDeLaRed">,
  linea: string,
  acta: DatosDelActa,
): Promise<void> {
  if (!deps.actaDeLaRed) throw sinControlDeLaRed();
  exigirLaDeLaRed(linea, acta, await deps.actaDeLaRed(trx, { linea }));
}

/** Lo que se congelaría de una línea, con su huella. */
type ACongelar = { contenido: ContenidoDelInventarioInicial; huella: string };

/**
 * El contenido del inventario inicial de la línea con esa acta, y su huella. T1-168: lo relevado es lo del informe
 * conjunto cerrado (su contenido guardado, que no cambia) con la versión del maestro que regía al cierre. Sin candados:
 * para congelar, `loQueSeCongela`. Sin el informe cerrado o sin bienes, 422.
 */
export async function contenidoDelInventario(
  db: Db | Trx,
  empresa: string,
  linea: string,
  { fechaDelActa, referenciaDelActa }: DatosDelActa,
): Promise<ACongelar> {
  const informe = await db
    .selectFrom("bienes.informes_conjuntos")
    .select(["id", "contenido", "cerrado_en"])
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .executeTakeFirst();
  if (!informe) throw informeAbierto(linea);
  const relevados = (informe.contenido as { bienes: BienDelInformeCerrado[] }).bienes;
  const bienes = await conSuVersionAlCierre(db, empresa, new Date(informe.cerrado_en), relevados);
  if (bienes.length === 0) {
    throw new ErrorDeDominio({
      codigo: "inventario-sin-bienes",
      titulo: "La línea no tiene bienes transferidos",
      estado: 422,
      detalle: `No hay bienes transferidos vigentes de la línea ${linea} para congelar`,
    });
  }
  const contenido: ContenidoDelInventarioInicial = {
    empresaId: empresa,
    linea,
    informeConjuntoId: informe.id,
    fechaDelActa,
    referenciaDelActa,
    bienes,
  };
  return { contenido, huella: huellaDeContenido(contenido) };
}

/**
 * Toma el candado del informe de la empresa y la línea, que ordena los congelamientos, los pedidos y el cierre del
 * informe, y con él exige lo que hace falta para congelar: el informe cerrado (422), que no esté congelada (409) y la
 * misma acta que la red (409, o 503 sin su lectura: `exigirActaDeLaRed`). Devuelve lo que se congela. Se llama antes de
 * auditar.
 */
export async function loQueSeCongela(
  trx: Trx,
  deps: Pick<DependenciasDeBienes, "actaDeLaRed">,
  empresa: string,
  linea: string,
  acta: DatosDelActa,
): Promise<ACongelar> {
  if (!(await candadoDelInforme(trx, empresa, linea))) throw informeAbierto(linea);
  const existente = await trx
    .selectFrom("bienes.inventarios_iniciales")
    .select("id")
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .executeTakeFirst();
  if (existente) {
    throw conflicto(`El inventario inicial de la línea ${linea} ya está congelado: es uno solo (contrato 5.4.2)`);
  }
  await exigirActaDeLaRed(trx, deps, linea, acta);
  return contenidoDelInventario(trx, empresa, linea, acta);
}

/**
 * Guarda el inventario congelado, encadenado en la auditoría, y publica su evento; devuelve su id. `autor` es quien
 * congela; con `pedido` (T1-476), quien confirmó, y el inventario y su registro nombran también a quien lo pidió.
 */
export async function guardarInventarioInicial(
  trx: Trx,
  { contenido, huella }: ACongelar,
  { autor: congeladoPor, ahora }: { autor: string; ahora: Date },
  pedido: { id: string; pedidoPor: string } | null,
): Promise<string> {
  const { bienes, ...delActa } = contenido;
  const enDiscrepancia = bienes.filter((b) => b.enDiscrepancia).map((b) => b.bienId);
  const id = nuevoId("bii");
  const congeladoEn = instante(ahora);
  // ADR 0017 (D): primero la auditoría, así el inventario guarda la secuencia y la huella del registro que lo encadena.
  const registro = await auditar<TablasDeBienes>(trx, {
    actor: congeladoPor,
    accion: ACCIONES_ENCADENADAS.congelar,
    recurso: recurso(id),
    despues: {
      id,
      ...delActa,
      finDeLaLineaDeBase: finDeLaLineaDeBase(delActa.fechaDelActa),
      huella,
      bienes: bienes.length,
      enDiscrepancia: enDiscrepancia.length,
      bienesEnDiscrepancia: enDiscrepancia,
      congeladoPor,
      congeladoEn,
      ...(pedido ? { pedidoId: pedido.id, pedidoPor: pedido.pedidoPor } : {}),
    },
  });
  await trx
    .insertInto("bienes.inventarios_iniciales")
    .values({
      id,
      empresa_id: delActa.empresaId,
      linea: delActa.linea,
      informe_conjunto_id: delActa.informeConjuntoId,
      fecha_del_acta: delActa.fechaDelActa,
      referencia_del_acta: delActa.referenciaDelActa,
      contenido: JSON.stringify(contenido),
      huella,
      bienes: bienes.length,
      en_discrepancia: enDiscrepancia.length,
      congelado_por: congeladoPor,
      congelado_en: congeladoEn,
      auditoria_secuencia: registro.secuencia,
      auditoria_huella: registro.huella,
      pedido_id: pedido?.id ?? null,
      pedido_por: pedido?.pedidoPor ?? null,
    })
    .execute();
  const datos: DatosInventarioInicialCongelado = {
    inventarioId: id,
    ...delActa,
    huella,
    bienes: bienes.length,
    bienesEnDiscrepancia: enDiscrepancia,
    congeladoEn,
    autor: congeladoPor,
  };
  await publicar(trx, { ...EVENTOS_DE_BIENES.inventarioInicialCongelado, datos });
  return id;
}

/**
 * Congela en un solo paso el inventario inicial de la línea de la empresa del usuario con la fecha y la referencia del
 * Acta de TdP (REQ-BIE-006). Sigue hasta T1-478, que lo saca: lo que vale para la primera TdP es el pedido y su
 * confirmación por otra persona (`pedidosDeCongelamiento.ts`). Sin las partes: la respuesta da la huella para imprimirla
 * en el acta antes de firmarla (ADR 0017, A). Exige escribir en la línea entera (404 fuera del alcance), la fecha y la
 * referencia del acta (422 `acta-invalida`) y lo de `loQueSeCongela`. Todo en una transacción: la auditoría encadena la
 * huella, el inventario, el evento y, si la línea tenía un pedido abierto, el pedido sin efecto, que ya no se confirma.
 */
export async function congelarInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedido: PedidoDeCongelamiento,
): Promise<InventarioInicial> {
  const ahora = ahoraDe(deps);
  const empresa = usuario.empresa;
  const { linea } = pedido;
  exigir(usuario, "escribir", recursoDelInventario({ empresaId: empresa, linea }));
  const acta = validarActa(pedido, fechaArgentina(ahora));
  return enTransaccion(deps.db, async (trx) => {
    const aCongelar = await loQueSeCongela(trx, deps, empresa, linea, acta);
    const quien = { autor: actorDe(usuario), ahora };
    const id = await guardarInventarioInicial(trx, aCongelar, quien, null);
    const abierto = await pedidoAbierto(trx, empresa, linea);
    if (abierto) await terminarPedido(trx, abierto.id, { estado: "sin_efecto", inventarioId: id }, quien);
    return (await leerPorId(trx, id)) as InventarioInicial;
  });
}

/** El inventario inicial congelado, con su contenido; 404 si no existe o es de otra empresa o línea. */
export async function leerInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<InventarioInicial> {
  return inventarioAutorizado(deps.db, usuario, id);
}

/**
 * Cómo se nombra, en el detalle de la verificación, cada dato del registro del congelamiento que repite una columna de
 * la fila. `finDeLaLineaDeBase` no es columna: se recalcula desde `fecha_del_acta` con `finDeLaLineaDeBase`.
 */
const COLUMNAS_DEL_CONGELAMIENTO = {
  empresaId: "empresa_id",
  linea: "linea",
  informeConjuntoId: "informe_conjunto_id",
  fechaDelActa: "fecha_del_acta",
  referenciaDelActa: "referencia_del_acta",
  finDeLaLineaDeBase: "finDeLaLineaDeBase (de fecha_del_acta)",
  bienes: "bienes",
  enDiscrepancia: "en_discrepancia",
  congeladoPor: "congelado_por",
  congeladoEn: "congelado_en",
  pedidoId: "pedido_id",
  pedidoPor: "pedido_por",
} as const;

/**
 * Lo que el registro del congelamiento tiene que decir de las columnas de la fila, además de la huella del contenido.
 * Contrato 5.4.2: el inventario que acompaña el Acta de TdP es uno y no cambia. Contrato 9.6.7: la fecha del acta abre
 * la ventana de dos años de la línea de base; reescribir `fecha_del_acta` (saltando el trigger de la fila) la corre sin
 * tocar el contenido ni su huella, así que la columna se compara contra el registro, y el fin de la línea de base se
 * recalcula desde la fecha de la fila con la misma función con que se guardó.
 */
function filaContraElCongelamiento(inventario: ResumenDelInventarioInicial): FilaContraElCongelamiento {
  const esperado: Record<keyof typeof COLUMNAS_DEL_CONGELAMIENTO, unknown> = {
    empresaId: inventario.empresaId,
    linea: inventario.linea,
    informeConjuntoId: inventario.informeConjuntoId,
    fechaDelActa: inventario.fechaDelActa,
    referenciaDelActa: inventario.referenciaDelActa,
    finDeLaLineaDeBase: finDeLaLineaDeBase(inventario.fechaDelActa),
    bienes: inventario.bienes,
    enDiscrepancia: inventario.enDiscrepancia,
    congeladoPor: inventario.congeladoPor,
    congeladoEn: inventario.congeladoEn,
    // Un registro sin pedido, como todos los de antes de T1-476, no los nombra: se compara como nulo.
    pedidoId: inventario.pedidoId,
    pedidoPor: inventario.pedidoPor,
  };
  return { esperado, nombres: COLUMNAS_DEL_CONGELAMIENTO };
}

/**
 * Verifica el inventario inicial (REQ-BIE-006; ADR 0017, D): recalcula la huella del contenido tal como está en la base
 * y la compara con la guardada y, junto con las columnas de la línea de base de la fila, con el registro encadenado del
 * congelamiento (contrato 5.4.2 y 9.6.7); lee el PDF del acta y cada constancia de envío del almacén (que verifica su
 * SHA-256) y compara el contenido, el PDF y las constancias contra los registros de la carga del acta y de cada
 * comunicación, comprobados en la cadena de la auditoría (`comprobarRegistro`); y cruza esos registros (del historial
 * de la auditoría, T1-187) con las filas, en las dos direcciones (T1-216). Reescribir, borrar o desenganchar una fila
 * (aun saltando los triggers) da `integro: false`. Dice qué comprobó y contra qué, sin afirmar quién firmó.
 * Deja el resultado en la auditoría.
 *
 * T1-356 (contrato 5.4.2 y 34.3): de cada PDF mira también el historial de su clave. Otra versión o una marca de borrado
 * además de la registrada, aun con la misma huella, no coincide: alerta en `log` y deja el historial en la auditoría.
 * Si el almacén no da permiso para ver el historial, la comprobación queda `sinVerificar` (nunca íntegra), con alerta y
 * auditoría. Si la verificación falla después de haber visto una manipulación, un PDF con otro contenido (huella que no
 * coincide, otro archivo, clave inválida o de otro almacén) o un historial que no se deja ver, eso se audita igual, en
 * su propia transacción (`verificar-incompleta`), y sale el error original.
 * La respuesta la lee cualquier rol con lectura: el detalle nombra el documento y el motivo, nunca la clave ni la
 * versión del almacén, que van completas en el registro `verificar` (`archivos`, y `historiales` si los hay) y en el log.
 *
 * T1-294, en este orden:
 * 1. Autoriza (contrato 7.2.10.2): carga el inventario y llama `exigir` antes de contar, de auditar y de leer el
 *    almacén o el historial. Uno de otra empresa y uno que no existe dan el mismo 404, sin contar ni dejar registro.
 * 2. Cuenta para el tope por usuario e inventario (`contarVerificacion`): pasado, 429 sin leer nada más.
 * 3. Lee los PDF del almacén, sin ninguna transacción abierta.
 * 4. Lee las filas y los registros en una transacción `repeatable read`, sin `candadoDelActa`: una sola foto de la base,
 *    en la que una carga del acta o una comunicación en curso se ve entera o no se ve (su fila y su registro se
 *    escriben en la misma transacción). Así la verificación, que recorre la cadena con `comprobarRegistro`, no frena
 *    la carga del acta ni la comunicación de la huella mientras lee.
 * 5. Deja el registro `verificar` en una transacción aparte, después de leer: `auditar` toma la cabeza global de la
 *    cadena con `select … for update`, y en `repeatable read` eso falla (40001) si otra escritura auditada la movió
 *    después de la foto, cosa que pasa en cuanto hay otra escritura en curso. La transacción aparte es corta: lo único
 *    que espera es esa cabeza, como cualquier escritura auditada.
 */
export async function verificarInventarioInicial(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  log?: LogDeLaVerificacion,
): Promise<VerificacionDelInventarioInicial> {
  const autorizado = await inventarioAutorizado(deps.db, usuario, id);
  await contarVerificacion(deps, usuario, id);
  const archivos = sinLeerNada();
  try {
    return await verificarYAuditar(deps, usuario, id, autorizado, archivos, log);
  } catch (error) {
    await auditarLoVisto(deps, usuario, id, archivos, log);
    throw error;
  }
}

/** Lo que la verificación audita de los PDF, además de su resultado: solo si vio algo. */
function loVistoEnElAlmacen(archivos: ArchivosLeidos) {
  const lecturas = [...archivos.porVersion.values()];
  const manipulaciones = lecturas.flatMap((a) => (a.manipulacion ? [a.manipulacion] : []));
  const sinVerificar = lecturas.flatMap((a) => (a.sinVerificar ? [a.sinVerificar] : []));
  return {
    ...(manipulaciones.length > 0 ? { historiales: historialesParaAuditar(manipulaciones) } : {}),
    ...(sinVerificar.length > 0 ? { sinVerificar } : {}),
  };
}

/**
 * Una verificación que falló después de ver una manipulación, del historial o del contenido de un PDF, o un historial
 * que el almacén no deja ver, lo deja en la auditoría, sin afirmar un resultado (T1-356; contrato 5.4.2 y 34.3): el log
 * solo no es evidencia. Los `alterados` van solo acá: en una verificación que termina ya los dicen sus `archivos`. Si la
 * auditoría también falla, eso va al log: el error que sale es el de la verificación.
 */
async function auditarLoVisto(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  archivos: ArchivosLeidos,
  log?: LogDeLaVerificacion,
): Promise<void> {
  const visto = loVistoEnElAlmacen(archivos);
  const { alterados } = archivos;
  if (!visto.historiales && !visto.sinVerificar && alterados.length === 0) return;
  try {
    await enTransaccion(deps.db, (trx) =>
      auditar<TablasDeBienes>(trx, {
        actor: actorDe(usuario),
        accion: ACCION_DE_VERIFICACION_INCOMPLETA,
        recurso: recurso(id),
        despues: { inventarioId: id, ...visto, ...(alterados.length > 0 ? { alterados } : {}) },
      }),
    );
  } catch (err) {
    log?.error({ err, inventarioId: id }, "No se pudo auditar lo visto en el almacén por una verificación que falló");
  }
}

/** Los pasos 3 a 5 de `verificarInventarioInicial`; `archivos` se llena a medida que lee los PDF. */
async function verificarYAuditar(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  autorizado: InventarioInicial,
  archivos: ArchivosLeidos,
  log?: LogDeLaVerificacion,
): Promise<VerificacionDelInventarioInicial> {
  // Los PDF se leen antes de abrir la transacción: no la tiene abierta mientras responde el almacén.
  await leerArchivos(deps, id, autorizado, archivos, log);
  const { resultado, pdfs } = await deps.db
    .transaction()
    .setIsolationLevel("repeatable read")
    .execute(async (trx) => {
      const inventario = await inventarioAutorizado(trx, usuario, id);
      // Un acta o una comunicación confirmada entre la lectura de los PDF y la foto: su PDF se lee ahora (pasa poco).
      await leerArchivos(deps, id, inventario, archivos, log);
      const huellaRecalculada = huellaDeContenido(inventario.contenido);
      const prueba = await pruebaDelInventario(
        trx,
        {
          id,
          empresaId: inventario.empresaId,
          registro: inventario.registro,
          huellaRecalculada,
          fila: filaContraElCongelamiento(inventario),
        },
        inventario,
        archivos,
      );
      const guardada = inventario.huella === huellaRecalculada;
      const comprobaciones: Comprobacion[] = [
        {
          comprobado: "contenido",
          contra: "huella-guardada",
          coincide: guardada,
          detalle: guardada
            ? "La huella recalculada del contenido es la guardada en el inventario"
            : "El contenido ya no da la huella guardada en el inventario",
        },
        ...prueba.comprobaciones,
      ];
      const resultado: VerificacionDelInventarioInicial = {
        inventarioId: id,
        huella: inventario.huella,
        huellaRecalculada,
        integro: comprobaciones.every((c) => c.coincide),
        comprobaciones,
        actaCargada: prueba.actaCargada,
        comunicadaA: prueba.comunicadaA,
        faltaComunicarA: prueba.faltaComunicarA,
        autoria: AUTORIA_DEL_ACTA,
      };
      return { resultado, pdfs: pdfsParaAuditar(inventario, archivos) };
    });
  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "verificar",
      recurso: recurso(id),
      // Las claves y las versiones van acá y no en el detalle, que también sale en la respuesta.
      despues: { ...resultado, ...(pdfs.length > 0 ? { archivos: pdfs } : {}), ...loVistoEnElAlmacen(archivos) },
    }),
  );
  return resultado;
}

/** Los inventarios iniciales que el usuario puede ver (alcance filtrado en SQL), sin su contenido; paginados por id. */
export async function listarInventariosIniciales(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeInventariosIniciales = {},
): Promise<{ inventarios: ResumenDelInventarioInicial[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const alcance = condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea" });
  let consulta = consultaDeInventarios(deps.db)
    .where(alcance.enAlias("i"))
    .orderBy("i.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("i.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("i.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    inventarios: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Línea de base de un bien (REQ-BIE-007)

/** Fin del día argentino (UTC−3, sin horario de verano) de una fecha SQL: el corte del inventario «a una fecha». */
const finDelDiaEnSql = (fecha: RawBuilder<unknown>) => sql`((${fecha} + 1)::timestamp at time zone interval '-03:00')`;

/**
 * Subconsulta (jsonb) con la línea de base de un bien: el primer inventario inicial de su empresa que lo tiene, con
 * su id, la fecha del acta y la entrada del bien tal como se congeló; `null` si ninguno lo tiene.
 */
export const lineaDeBaseEnSql = (bienId: RawBuilder<unknown>, empresa: RawBuilder<unknown>) => sql<unknown>`(
  select jsonb_build_object(
    'inventarioId', i.id,
    'fechaDelActa', i.fecha_del_acta::text,
    'entrada', (select e from jsonb_array_elements(i.contenido -> 'bienes') e where e ->> 'bienId' = ${bienId} limit 1))
  from bienes.inventarios_iniciales i
  where i.empresa_id = ${empresa}
    and i.contenido -> 'bienes' @> jsonb_build_array(jsonb_build_object('bienId', ${bienId}))
  order by i.fecha_del_acta, i.id
  limit 1)`;

/**
 * La fecha (AAAA-MM-DD) del Acta de TdP de una línea de una empresa: la del inventario inicial congelado de esa línea,
 * esté o no un bien dado en su contenido (T1-318); `null` si la línea todavía no tiene uno. Usa el índice
 * `inventarios_iniciales_por_linea` y desempata como `lineaDeBaseEnSql` (por `fecha_del_acta` e `id`).
 */
export async function fechaDeLaTdpDeLaLinea(db: Db | Trx, empresa: string, linea: string): Promise<string | null> {
  const fila = await db
    .selectFrom("bienes.inventarios_iniciales")
    .select(sql<string>`fecha_del_acta::text`.as("fecha"))
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .orderBy("fecha_del_acta")
    .orderBy("id")
    .limit(1)
    .executeTakeFirst();
  return fila?.fecha ?? null;
}

/**
 * Subconsulta (jsonb) con el estado de un bien al terminar una fecha (hora argentina): el de la versión del maestro
 * que regía entonces, con su número; `null` si el bien todavía no existía.
 */
export const estadoAlEnSql = (bienId: RawBuilder<unknown>, fecha: RawBuilder<unknown>) => sql<unknown>`(
  select jsonb_build_object('estado', v.estado, 'version', v.numero)
  from bienes.versiones_bien v
  where v.bien_id = ${bienId}
    and v.vigente_desde < ${finDelDiaEnSql(fecha)}
    and (v.vigente_hasta is null or v.vigente_hasta >= ${finDelDiaEnSql(fecha)}))`;

/** La línea de base de un bien tal como la devuelven las subconsultas. */
export type LineaDeBaseLeida = {
  inventarioId: string;
  fechaDelActa: string;
  entrada: BienDelInventarioInicial | null;
} | null;

export type EstadoLeido = { estado: EstadoDeBien | null; version: number } | null;

/** El estado inicial de la entrada congelada de un bien. */
export const estadoInicialDe = (entrada: BienDelInventarioInicial): EstadoInicial => ({
  existencia: entrada.existencia,
  estado: entrada.estado ?? null,
});

export type LineaDeBaseDelBien = {
  bienId: string;
  /** AAAA-MM-DD de la consulta: el estado actual es el de esa fecha. */
  fecha: string;
  inventarioInicial: { id: string; fechaDelActa: string; finDeLaLineaDeBase: string } | null;
  /** Si la fecha cae en los 2 años desde la TdP (contrato 9.6.7). */
  dentroDeLaLineaDeBase: boolean;
  /** Cómo estaba en el inventario inicial congelado; `null` si no está en uno. */
  inicial: (EstadoInicial & { version: number }) | null;
  /** Su estado al terminar la fecha, de la versión del maestro que regía; `null` si todavía no existía. */
  actual: { estado: EstadoDeBien | null; version: number } | null;
  /** Si hay con qué comparar. */
  comparable: boolean;
  /** «Deterioro respecto del inicio»: solo un estado peor que el inicial. */
  deterioro: boolean;
};

/**
 * Dados un bien y una fecha (por omisión, hoy en la Argentina), su estado en el inventario inicial congelado y el de
 * esa fecha, con la marca «deterioro respecto del inicio» solo si está peor (REQ-BIE-007). Se autoriza por el bien
 * (404 si es de otro alcance); devuelve solo la entrada de ese bien, no el inventario entero.
 */
export async function lineaDeBaseDelBien(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  bienId: string,
  consulta: { fecha?: string } = {},
): Promise<LineaDeBaseDelBien> {
  const fecha = consulta.fecha ?? fechaArgentina(ahoraDe(deps));
  if (!fechaValida(fecha)) {
    throw new ErrorDeDominio({
      codigo: "fecha-invalida",
      titulo: "Fecha inválida",
      estado: 422,
      detalle: `${fecha} no es una fecha AAAA-MM-DD`,
      errores: [{ campo: "fecha", mensaje: "Fecha AAAA-MM-DD" }],
    });
  }
  const raiz = await deps.db
    .selectFrom("bienes.bienes")
    .select(["id", "empresa_id", "linea", "ramal"])
    .where("id", "=", bienId)
    .executeTakeFirst();
  if (!raiz) throw noEncontrado("Bien", bienId);
  exigir(usuario, "leer", recursoDe(raiz.id, raiz.empresa_id, raiz));

  const { rows } = await sql<{ linea_de_base: LineaDeBaseLeida; actual: EstadoLeido }>`
    select ${lineaDeBaseEnSql(sql`${bienId}::text`, sql`${raiz.empresa_id}::text`)} as linea_de_base,
           ${estadoAlEnSql(sql`${bienId}::text`, sql`${fecha}::date`)} as actual`.execute(deps.db);
  const { linea_de_base: base, actual } = rows[0] ?? { linea_de_base: null, actual: null };
  const entrada = base?.entrada ?? null;
  const inicial = entrada ? estadoInicialDe(entrada) : null;
  const comparacion = inicial ? compararConElInicio(inicial, actual?.estado ?? null) : null;
  return {
    bienId,
    fecha,
    inventarioInicial: base
      ? {
          id: base.inventarioId,
          fechaDelActa: base.fechaDelActa,
          finDeLaLineaDeBase: finDeLaLineaDeBase(base.fechaDelActa),
        }
      : null,
    dentroDeLaLineaDeBase: base ? dentroDeLaLineaDeBase(base.fechaDelActa, fecha) : false,
    inicial: inicial && entrada ? { ...inicial, version: entrada.version } : null,
    actual: actual ? { estado: actual.estado ?? null, version: actual.version } : null,
    comparable: comparacion?.comparable ?? false,
    deterioro: comparacion?.deterioro ?? false,
  };
}
