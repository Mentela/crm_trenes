// Exportaciones del módulo en formato abierto con las huellas verificables de @crm/db (T1-56): cada tabla del esquema
// `sucesos` sale en un CSV o JSON, y `manifiesto.json` lista la huella SHA-256 de cada archivo del paquete: las tablas
// (en `tablas`, que `verificarExportacion` recalcula) y, en `archivos`, todos, también `contenidos_de_documentos.json`
// y los archivos de las evidencias.
//
// - Del módulo completo (REQ-SUC-016; técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3): sucesos, expedientes, evidencias
//   y registros emitidos con su fecha de conservación, de lo que está en el alcance de quien la pide, sin datos
//   personales reservados (opción por omisión de T1-56). De cada evidencia va solo la fila con su huella, sin el
//   archivo. Los textos libres que pueden llevar datos personales y sus huellas (`COLUMNAS_RESERVADAS`) salen como «[reservado]» salvo con el rol `datos_reservados` (Ley 25.326;
//   `dominio/exportacion.ts`).
// - Del expediente de un suceso para la JST u otra autoridad (REQ-SUC-017; técnico 8.4.2; contrato 7.6.4.2): sus
//   documentos, evidencias (la fila y el archivo, con su huella), comunicaciones y lo demás que cuelga de él. Los datos
//   reservados (Ley 25.326), y con la misma lista que la general los textos libres y sus huellas (T1-359), salen solo
//   con `incluirReservados`, que exige el rol `datos_reservados` (T1-86), y siempre con la autoridad y el motivo del
//   pedido, que quedan guardados con su id en la auditoría (T1-473); sin eso, los textos salen como «[reservado]». El historial de auditoría no va todavía: el módulo no lee
//   tablas de otro esquema y `@crm/auditoria` no expone la lectura por recursos (T1-187); lo suma T1-188.
//
// Alcance (contrato 7.2.10.2): cada tabla se filtra en SQL con `condicionDeAlcance` de @crm/db armada con
// `filtroDeAlcance` del usuario, sobre sus columnas o, en las tablas hijas, sobre el suceso al que llegan por su
// `suceso_id`. Una tabla nueva sin filtro hace fallar la exportación: quien la agrega, agrega su filtro acá. Cada
// exportación queda auditada después de escribir los archivos, y nunca con los valores: con la huella de cada archivo
// o, si salió con los datos reservados, con un compromiso con sal de esas huellas (`huellasDeLaAuditoria.ts`, T1-501).
//
// Contenido de los documentos (REQ-SUC-016 y REQ-SUC-017): `versiones_de_documento.contenido` está marcada
// `reservado` en su migración para toda la columna (la exportación de @crm/db no distingue filas), así que sin el rol de
// datos reservados la tabla sale sin él. Por eso cada exportación escribe además `contenidos_de_documentos.json`, en
// la misma foto, con el contenido de las versiones que el filtro de `versiones_de_documento` deja pasar (las de los
// documentos no reservados; en el expediente con `incluirReservados`, todas). Lleva las claves y los valores como
// «[reservado]»; completos, solo en el expediente con `incluirReservados` o, en la general, con el rol (T1-455).
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import {
  ARCHIVO_DE_MANIFIESTO,
  type CondicionDeAlcance,
  condicionDeAlcance,
  enTransaccion,
  exportarEsquema,
  type FiltroDeTabla,
  type FormatoDeExportacion,
  type Manifiesto,
  type ReglaDeColumna,
  sql,
} from "@crm/db";
import { type Alcance, filtroDeAlcance, rolPermite, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";
import { NOTA_DE_LOS_CAMBIOS_DEL_SUCESO } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { COLUMNAS_RESERVADAS, reservarContenidoDeDocumento, reservarTextosLibres } from "../dominio/exportacion.ts";
import { veElFundamento } from "../dominio/validacionDeEnvio.ts";
import { actorDe, conservarDe, enFoto, type Trx, veTodasLasEmpresas } from "./comun.ts";
import { sucesoAutorizado } from "./delSuceso.ts";
import { enviadoOVisible, enviosAnuladosSinDocumento, veLoEmitidoSinEnviar } from "./documentosEnviados.ts";
import { almacenDeEvidencias, tamanoMaximoDeArchivoDe } from "./evidencias.ts";
import { guardarHuellas } from "./huellasDeLaAuditoria.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";
import { auditarAcceso } from "./textosDeLaAuditoria.ts";

export const RECURSO_DE_EXPORTACION = "sucesos.exportacion";

/** Archivo con el contenido de las versiones de los documentos que salen en la exportación. */
export const ARCHIVO_DE_CONTENIDOS = "contenidos_de_documentos.json";

/** Archivo de la exportación del módulo con los envíos anulados cuyo documento no ve quien exporta (T1-633). */
export const ARCHIVO_DE_ENVIOS_ANULADOS = "envios_anulados_sin_documento.json";

/** Tablas que cuelgan de un suceso: todas guardan su `suceso_id`. */
const HIJAS_DEL_SUCESO = [
  "alertas_de_medida",
  "alertas_de_reloj_del_suceso",
  "arrollamientos_del_suceso",
  "avisos_del_suceso",
  "bienes_afectados_del_dano",
  // Qué cambió del suceso desde el alta (0039, T1-496): sale también sin los reservados, sin el motivo ni quién. Los valores de
  // lo que se escribe a mano van en columnas que la migración marca `reservado`: salen solo con los reservados.
  "cambios_del_suceso",
  // Las intenciones de carga de evidencias (0022, T1-129): sin texto libre ni datos personales.
  "cargas_de_evidencia",
  // La marca de la conciliación de cada carga sin evidencia (0025, T1-334): ids, estado, versión y huella encontradas.
  "conciliaciones_de_cargas_de_evidencia",
  "cierres_de_cruce_del_suceso",
  "comunicaciones_del_suceso",
  // Las evidencias que prueban cada envío y el historial de cumplimientos del reloj (0028, T1-172): ids y horas.
  "constancias_de_comunicacion",
  // Qué cambió cada corrección de la ubicación (0035, T1-442): sale también sin los reservados, para que un expediente entregado
  // después de corregir diga por qué no coincide con uno anterior. Sin el motivo ni quién.
  "correcciones_de_ubicacion",
  "cumplimientos_de_reloj",
  "costos_del_dano",
  "danos_de_terceros",
  "datos_del_vinculo",
  "demandas_del_suceso",
  "descargos_de_pedido",
  "descargos_reservados",
  "documentos_del_suceso",
  "evidencias_del_suceso",
  "expedientes_del_suceso",
  "informes_de_investigacion",
  "medidas_del_suceso",
  "normalizaciones_del_suceso",
  "ordenes_de_paso_del_suceso",
  "pedidos_de_informe",
  "pedidos_de_informe_reservados",
  "personas_del_suceso",
  "relojes_del_suceso",
  // La decisión sobre cada envío a validar (0030, T1-358): su fundamento y quién la tomó son `reservado` en la migración, y en el
  // expediente con los reservados sale solo para quien lo puede ver (`reservarFundamentos`).
  "validaciones_de_comunicacion",
  "validaciones_de_difusion",
  // El candado de la verificación del expediente (0022, T1-129): solo el suceso, un token y horas.
  "verificaciones_del_expediente",
  "vinculos_con_convenio",
  // Las versiones y las firmas de un documento reservado tienen además su propio filtro (abajo).
  "versiones_de_documento",
  "firmas_de_documento",
] as const;

/** Registros de una línea con ramal (contactos, recursos de auxilio y simulacros del PRE). */
const CON_RAMAL = ["contactos_de_emergencia", "recursos_de_auxilio", "simulacros_del_pre"] as const;

/** Registros de toda una línea (sin ramal): un usuario restringido a algunos ramales no los ve, como en la lectura. */
const DE_LINEA = [
  "alertas_de_remision",
  "avisos_del_pre",
  "cambios_significativos_del_pre",
  "capacitaciones_del_pre",
  "coordinaciones_del_pre",
  "personal_del_pre",
  "versiones_del_pre",
] as const;

/**
 * Lo emitido para la CNRT, su envío, la decisión sobre un envío a validar (0031, T1-72) y su anulación (0032, T1-452): llevan sucesos de todas las
 * empresas de la línea, así que salen solo para quien las ve todas, como en la lectura. El destinatario, la constancia y
 * quién registró el envío, el fundamento de la decisión y quién la tomó, y el motivo de la anulación y quién anuló, son
 * `reservado` en la migración; la causa de la anulación (0034, T1-474) sale. Los cuatro siguen además la regla de su
 * documento: el que no consta como mandado es del concesionario (`documentosEnviados.ts`).
 */
const DE_UN_ENVIO = ["validaciones_de_envio_a_la_cnrt", "anulaciones_de_envio_a_la_cnrt"] as const;

const NADA: CondicionDeAlcance = condicionDeAlcance(null, {});

/** Tablas sin suceso ni línea: ninguna de sus filas sale en la exportación por alcance. */
const TECNICAS = [
  // Las huellas de cada entrega con los reservados y su sal (0036, T1-501): respaldan la auditoría y no son del
  // expediente, que ya lleva las suyas en el manifiesto. Las de otra entrega no salen, ni con los reservados.
  "huellas_de_la_auditoria",
  // Qué se reservó a mano en un documento para la CNRT y quién (0038, T1-494): es del documento, no del expediente. La CNRT ve
  // la marca en `documentos_a_la_cnrt.textos_reservados`. El motivo tampoco sale (`textosDeLaAuditoria`, abajo).
  "reservas_a_mano",
  // El cursor de la conciliación de las cargas (0026, T1-346): una fila con el id de la última carga mirada.
  "cursor_de_la_conciliacion_de_cargas",
] as const;

/**
 * El filtro de cada tabla del esquema para el alcance del usuario. Con `sucesoId`, solo lo de ese suceso (lo de la
 * línea queda fuera). Sin `incluirReservados`, las versiones y las firmas de los documentos reservados (informe /03
 * y denuncia) no salen: su huella es la de un contenido con datos personales. Sin `conLoEmitidoSinEnviar`, no salen los
 * documentos para la CNRT que no constan como mandados, sus envíos ni la fila que dice que se emitieron (T1-495 y T1-553).
 */
export function filtrosDeSucesos(
  alcance: Alcance,
  opciones: { sucesoId?: string; incluirReservados?: boolean; conLoEmitidoSinEnviar?: boolean } = {},
): Record<string, FiltroDeTabla> {
  const delAlcance = condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea", ramal: "ramal" });
  const { sucesoId } = opciones;
  const raiz: CondicionDeAlcance = sucesoId
    ? { enAlias: (alias) => sql<boolean>`(${sql.ref(`${alias}.id`)} = ${sucesoId} and ${delAlcance.enAlias(alias)})` }
    : delAlcance;
  const conRamal = sucesoId ? NADA : delAlcance;
  const deLinea = sucesoId ? NADA : condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea" });
  const documentoVisible = (documento: ReturnType<typeof sql.ref>) =>
    sql<boolean>`exists (
      select 1 from sucesos.documentos_del_suceso as fd join sucesos.sucesos as fs on fs.id = fd.suceso_id
      where fd.id = ${documento} and ${opciones.incluirReservados ? sql`true` : sql`not fd.reservado`}
        and ${raiz.enAlias("fs")})`;
  const versiones: CondicionDeAlcance = { enAlias: (alias) => documentoVisible(sql.ref(`${alias}.documento_id`)) };
  const firmas: CondicionDeAlcance = {
    enAlias: (alias) => sql<boolean>`exists (
      select 1 from sucesos.versiones_de_documento as fv
      where fv.id = ${sql.ref(`${alias}.version_id`)} and ${documentoVisible(sql.ref("fv.documento_id"))})`,
  };
  // El valor anterior de un texto editado, el motivo de una corrección (T1-442) y el fundamento del descarte de un hecho
  // relevante (T1-532; contrato 24.3.1): lo del suceso, con su alcance de hoy; lo del plan, por su empresa y su línea. La
  // autoridad y el motivo de un acceso no son del expediente: dicen quién lo pidió o lo leyó, y no salen por acá (T1-473). El
  // motivo de una reserva a mano tampoco (T1-494): su fila diría quién la hizo y nombraría un documento que quizá no se envió.
  const textosDeLaAuditoria: CondicionDeAlcance = {
    enAlias: (
      alias,
    ) => sql<boolean>`(${sql.ref(`${alias}.tipo`)} in ('valor_anterior', 'motivo_de_correccion', 'fundamento_de_descarte') and (${conRamal.enAlias(alias)} or exists (
      select 1 from sucesos.sucesos as ts where ts.id = ${sql.ref(`${alias}.suceso_id`)} and ${raiz.enAlias("ts")})))`,
  };
  // Contrato 7.6.5.1 (T1-495 y T1-553): lo emitido y sin enviar, o con su envío cargado por error, es del concesionario.
  const enviado = (documento: ReturnType<typeof sql.ref>) =>
    enviadoOVisible(opciones.conLoEmitidoSinEnviar === true, documento);
  const deTodasLasEmpresas = veTodasLasEmpresas(alcance) ? deLinea : NADA;
  const documentosALaCnrt: CondicionDeAlcance = {
    enAlias: (alias) => sql<boolean>`(${deTodasLasEmpresas.enAlias(alias)} and ${enviado(sql.ref(`${alias}.id`))})`,
  };
  const enviosALaCnrt: CondicionDeAlcance = {
    enAlias: (alias) =>
      sql<boolean>`(${deTodasLasEmpresas.enAlias(alias)} and ${enviado(sql.ref(`${alias}.documento_id`))})`,
  };
  /** La decisión sobre un envío y su anulación, con la regla de su documento. */
  const deUnEnvio: CondicionDeAlcance = {
    enAlias: (alias) => sql<boolean>`(${deTodasLasEmpresas.enAlias(alias)} and exists (
      select 1 from sucesos.envios_a_la_cnrt as de
      where de.id = ${sql.ref(`${alias}.envio_id`)} and ${enviado(sql.ref("de.documento_id"))}))`,
  };
  // Qué informes emitidos ya se auditaron y publicaron (0023, T1-144): solo ids, empresa, línea y horas. También los de los
  // documentos para la CNRT, con el mismo id.
  const informesRegistrados: CondicionDeAlcance = {
    enAlias: (alias) => sql<boolean>`(${deLinea.enAlias(alias)} and not exists (
      select 1 from sucesos.documentos_a_la_cnrt as dc
      where dc.id = ${sql.ref(`${alias}.informe_id`)} and not ${enviado(sql.ref("dc.id"))}))`,
  };
  const camino = [{ tabla: "sucesos", columna: "suceso_id" }] as const;
  return {
    sucesos: { condicion: raiz },
    ...Object.fromEntries(HIJAS_DEL_SUCESO.map((t) => [t, { condicion: raiz, camino }])),
    versiones_de_documento: { condicion: versiones },
    firmas_de_documento: { condicion: firmas },
    textos_de_la_auditoria: { condicion: textosDeLaAuditoria },
    ...Object.fromEntries(CON_RAMAL.map((t) => [t, { condicion: conRamal }])),
    ...Object.fromEntries(DE_LINEA.map((t) => [t, { condicion: deLinea }])),
    informes_registrados: { condicion: informesRegistrados },
    envios_a_la_cnrt: { condicion: enviosALaCnrt },
    ...Object.fromEntries(DE_UN_ENVIO.map((t) => [t, { condicion: deUnEnvio }])),
    documentos_a_la_cnrt: { condicion: documentosALaCnrt },
    ...Object.fromEntries(TECNICAS.map((t) => [t, { condicion: NADA }])),
  };
}

function alcanceDeLectura(usuario: Usuario): Alcance {
  const alcance = filtroDeAlcance(usuario, "leer");
  if (!alcance) throw prohibido();
  return alcance;
}

/**
 * Un archivo del paquete con su huella SHA-256: una tabla, los contenidos de los documentos, los envíos anulados o una
 * evidencia.
 */
export type ArchivoDelPaquete = {
  archivo: string;
  huella: string;
  tipo: "tabla" | "contenidos" | "envios_anulados" | "evidencia";
  /** Solo en las evidencias: su id. */
  evidenciaId?: string;
};

/** El manifiesto de @crm/db (con `tablas`, que verifica `verificarExportacion`) más todos los archivos del paquete. */
export type ManifiestoDelPaquete = Manifiesto & {
  archivos: ArchivoDelPaquete[];
  /** Lo que hay que saber para leer el paquete y no surge de sus archivos. */
  notas: string[];
};

/**
 * Lo que la auditoría dice de lo que se entregó. Con los datos reservados, la huella de un archivo permite probar un
 * nombre (Ley 25.326, art. 4): las de todos van a su tabla y acá queda el compromiso con sal (T1-501). Sin ellos, la de
 * cada archivo. `archivos` del manifiesto las tiene todas: también las de las tablas y la de los contenidos.
 */
async function resumen(
  trx: Trx,
  registro: Parameters<typeof guardarHuellas>[1] & { conDatosReservados: boolean },
  { manifiesto, contenidos }: { manifiesto: ManifiestoDelPaquete; contenidos: ContenidosExportados },
) {
  const { incluyeReservados, excluidos } = manifiesto;
  const tablas = manifiesto.tablas.map(({ tabla, filas, huella }) => ({ tabla, filas, huella }));
  const archivos = manifiesto.archivos.map(({ archivo, huella }) => ({ archivo, huella }));
  if (!registro.conDatosReservados) return { incluyeReservados, excluidos, tablas, archivos, contenidos };
  const guardadas = await guardarHuellas(
    trx,
    registro,
    Object.fromEntries(archivos.map(({ archivo, huella }) => [archivo, huella])),
  );
  return {
    incluyeReservados,
    excluidos,
    tablas: tablas.map(({ tabla, filas }) => ({ tabla, filas })),
    archivos: archivos.map(({ archivo }) => ({ archivo })),
    contenidos: { archivo: contenidos.archivo, versiones: contenidos.versiones },
    ...guardadas,
  };
}

const sha256 = (contenido: string | Uint8Array) => createHash("sha256").update(contenido).digest("hex");

/** El contenido de las versiones de documento exportadas: el archivo, cuántas versiones lleva y su huella SHA-256. */
export type ContenidosExportados = { archivo: string; versiones: number; huella: string };

/**
 * Escribe `contenidos_de_documentos.json` con el contenido de las versiones que deja pasar `filtro` (el de
 * `versiones_de_documento` de `filtrosDeSucesos`: alcance, suceso y documentos reservados), en orden estable. Con
 * `reservado`, de cada contenido salen solo las claves (`reservarContenidoDeDocumento`): la huella del archivo es la de lo
 * que sale.
 */
async function escribirContenidos(
  trx: Trx,
  destino: string,
  filtro: FiltroDeTabla | undefined,
  { reservado }: { reservado: boolean },
): Promise<ContenidosExportados> {
  if (!filtro) throw new Error("versiones_de_documento no tiene filtro de exportación");
  const { rows } = await sql<{ id: string; documento_id: string; numero: number; contenido: unknown }>`
    select v.id, v.documento_id, v.numero, v.contenido
    from sucesos.versiones_de_documento as v
    where ${filtro.condicion.enAlias("v")}
    order by v.documento_id, v.numero, v.id`.execute(trx);
  const versiones = rows.map((v) => ({
    versionId: v.id,
    documentoId: v.documento_id,
    numero: Number(v.numero),
    contenido: reservado ? reservarContenidoDeDocumento(v.contenido) : v.contenido,
  }));
  const contenido = `${JSON.stringify(versiones, null, 2)}\n`;
  await writeFile(path.join(destino, ARCHIVO_DE_CONTENIDOS), contenido, "utf8");
  return { archivo: ARCHIVO_DE_CONTENIDOS, versiones: versiones.length, huella: sha256(contenido) };
}

/**
 * Contrato 7.6.5.1 y 24 (T1-633): las filas de un envío anulado no salen si quien exporta no ve su documento. Sale en su lugar
 * que se registró y se anuló, sin ningún id. Va siempre, vacío si no hay ninguno, y en JSON también con las tablas en CSV.
 */
async function escribirEnviosAnulados(trx: Trx, usuario: Usuario, destino: string): Promise<ArchivoDelPaquete> {
  const contenido = `${JSON.stringify(await enviosAnuladosSinDocumento(trx, usuario), null, 2)}\n`;
  await writeFile(path.join(destino, ARCHIVO_DE_ENVIOS_ANULADOS), contenido, "utf8");
  return { archivo: ARCHIVO_DE_ENVIOS_ANULADOS, huella: sha256(contenido), tipo: "envios_anulados" };
}

/**
 * La alerta de un período que se quedó sin envío nombra la última anulación (T1-452). Ley 25.326, art. 4: a quien no ve el
 * documento no le sale ese id, que se uniría por tipo, línea y período con lo de arriba (T1-633). Queda solo el de las
 * anulaciones que deja pasar `filtro`, el de su propia tabla: una regla sola para las dos.
 */
async function reglaDeLasAlertas(trx: Trx, filtro: FiltroDeTabla | undefined): Promise<ReglaDeColumna> {
  if (!filtro) throw new Error("anulaciones_de_envio_a_la_cnrt no tiene filtro de exportación");
  const { rows } = await sql<{ id: string }>`
    select a.id from sucesos.anulaciones_de_envio_a_la_cnrt as a
    where ${filtro.condicion.enAlias("a")}`.execute(trx);
  const visibles = new Set(rows.map((a) => a.id));
  return ({ anulacion_id: id }) => (id && visibles.has(id) ? id : null);
}

/**
 * Ley 25.326 (arts. 2, 4 y 10): en la exportación general sin el rol de datos reservados, y en el expediente sin
 * `incluirReservados`, reescribe el archivo de cada tabla con textos libres o huellas de textos reservados
 * (`COLUMNAS_RESERVADAS`, una sola lista para las dos) con esos valores como «[reservado]» y recalcula su huella: la de
 * la tabla ya redactada es la que verifica la integridad.
 */
async function reservarTextosLibresDelPaquete(manifiesto: Manifiesto, destino: string): Promise<Manifiesto> {
  const tablas = await Promise.all(
    manifiesto.tablas.map(async (tabla) => {
      const columnas = COLUMNAS_RESERVADAS[tabla.tabla];
      if (!columnas) return tabla;
      const archivo = path.join(destino, tabla.archivo);
      const reservado = reservarTextosLibres(await readFile(archivo, "utf8"), manifiesto.formato, columnas);
      await writeFile(archivo, reservado, "utf8");
      return { ...tabla, huella: sha256(reservado) };
    }),
  );
  return { ...manifiesto, tablas };
}

const VALIDACIONES = "validaciones_de_comunicacion";

/**
 * Contrato 24.3.1 (decisión del 2026-12-22): el rol `datos_reservados` no alcanza para leer el fundamento de la
 * validación de un envío. En el expediente con los reservados, el de cada decisión que quien exporta no puede ver
 * (`veElFundamento`, la misma regla que las lecturas) sale como «[reservado]», y la huella de la tabla se recalcula.
 * Devuelve también los ids de esas decisiones, para la auditoría.
 */
async function reservarFundamentos(
  trx: Trx,
  usuario: Usuario,
  suceso: { id: string; empresa_id: string; linea: string; ramal: string },
  manifiesto: Manifiesto,
  destino: string,
): Promise<{ manifiesto: Manifiesto; fundamentosReservados: string[] }> {
  const filas = await trx
    .selectFrom("sucesos.validaciones_de_comunicacion")
    .select(["id", "decidida_por"])
    .where("suceso_id", "=", suceso.id)
    .orderBy("id")
    .execute();
  const recurso = { empresa: suceso.empresa_id, linea: suceso.linea, ramal: suceso.ramal };
  const fundamentosReservados = filas
    .filter((f) => !veElFundamento(actorDe(usuario), usuario, { decididaPor: f.decidida_por }, recurso))
    .map((f) => f.id);
  if (fundamentosReservados.length === 0) return { manifiesto, fundamentosReservados };
  // El cumplimiento que dejó una validación no dice de cuál: con una que no se ve, se reservan todos los del suceso.
  const cumplimientos = await trx
    .selectFrom("sucesos.cumplimientos_de_reloj")
    .select("id")
    .where("suceso_id", "=", suceso.id)
    .where("motivo", "in", ["validacion_aprobada", "validacion_rechazada"])
    .execute();
  const porTabla: Record<string, { columnas: string[]; ids: ReadonlySet<string> }> = {
    [VALIDACIONES]: {
      columnas: ["fundamento", "decidida_por", "cargo_ocupado"],
      ids: new Set(fundamentosReservados),
    },
    cumplimientos_de_reloj: { columnas: ["registrado_por"], ids: new Set(cumplimientos.map((c) => c.id)) },
  };
  const tablas = await Promise.all(
    manifiesto.tablas.map(async (tabla) => {
      const reserva = porTabla[tabla.tabla];
      if (!reserva) return tabla;
      const archivo = path.join(destino, tabla.archivo);
      const original = await readFile(archivo, "utf8");
      const reservado = reservarTextosLibres(original, manifiesto.formato, reserva.columnas, reserva.ids);
      await writeFile(archivo, reservado, "utf8");
      return { ...tabla, huella: sha256(reservado) };
    }),
  );
  return { manifiesto: { ...manifiesto, tablas }, fundamentosReservados };
}

type FilaDeEvidencia = { id: string; clave: string; version_archivo: string; huella: string; tamano: string };

/**
 * Cuántas veces el tamaño máximo de un archivo (`tamanoMaximoDeArchivo`, que la API toma de `ARCHIVOS_TAMANO_MAXIMO_MB`)
 * pueden sumar las evidencias de un expediente para una autoridad. La respuesta lleva cada archivo en base64 y se arma
 * en memoria: con el valor por omisión (50 MiB), hasta 200 MiB de evidencias, unos 270 MiB en base64 más su copia al
 * serializar la respuesta, por cada una de las exportaciones en curso que admite la ruta.
 */
export const MULTIPLO_DEL_TOPE_DEL_EXPEDIENTE = 4;

/** Bytes que pueden sumar, como mucho, las evidencias de un expediente para una autoridad. */
export const topeDeEvidenciasDelExpediente = (deps: DependenciasDeSucesos) =>
  MULTIPLO_DEL_TOPE_DEL_EXPEDIENTE * tamanoMaximoDeArchivoDe(deps);

/**
 * Antes de armar el paquete: 413 si las evidencias suman más que el tope (con el `tamano` guardado de cada una, que
 * `registrarEvidencia` comprobó al cargarla) y 503 si hay evidencias y la API no tiene almacén.
 */
function exigirQueEntrenLasEvidencias(deps: DependenciasDeSucesos, filas: readonly FilaDeEvidencia[]) {
  const total = filas.reduce((suma, fila) => suma + BigInt(fila.tamano), 0n);
  const tope = topeDeEvidenciasDelExpediente(deps);
  if (total > BigInt(tope)) {
    throw new ErrorDeDominio({
      codigo: "expediente-demasiado-grande",
      titulo: "Las evidencias del expediente superan lo que entrega una exportación",
      estado: 413,
      detalle: `Sus ${filas.length} evidencias suman ${total} bytes; una exportación entrega hasta ${tope}`,
    });
  }
  if (filas.length > 0) almacenDeEvidencias(deps);
}

/** Las evidencias que salen en el expediente: las del suceso raíz que deja pasar el filtro, en orden estable. */
async function evidenciasDelPaquete(trx: Trx, filtroDelSuceso: FiltroDeTabla | undefined) {
  if (!filtroDelSuceso) throw new Error("sucesos no tiene filtro de exportación");
  const { rows } = await sql<FilaDeEvidencia>`
    select e.id, e.clave, e.version_archivo, e.huella, e.tamano::text as tamano
    from sucesos.evidencias_del_suceso as e join sucesos.sucesos as s on s.id = e.suceso_id
    where ${filtroDelSuceso.condicion.enAlias("s")}
    order by e.id`.execute(trx);
  return rows;
}

/**
 * Escribe el archivo de cada evidencia (técnico 8.3.4 y 8.4.2: la prueba documental, con su huella) tal como está en
 * el almacén con bloqueo de objetos. El almacén ya rechaza un contenido que no coincide con la huella que guardó al
 * subirlo; acá se compara además con la registrada en `evidencias_del_suceso`, y si no coincide no se exporta nada
 * (409): antes de responder, `alRechazar` registra el intento.
 */
async function escribirEvidencias(
  deps: DependenciasDeSucesos,
  destino: string,
  filas: readonly FilaDeEvidencia[],
  alRechazar: (evidenciaAlterada: string) => Promise<void>,
): Promise<ArchivoDelPaquete[]> {
  if (filas.length === 0) return [];
  const almacen = almacenDeEvidencias(deps);
  const archivos: ArchivoDelPaquete[] = [];
  for (const fila of filas) {
    const { contenido } = await almacen.leer({ clave: fila.clave, version: fila.version_archivo });
    const huella = sha256(contenido);
    if (huella !== fila.huella) {
      await alRechazar(fila.id);
      throw new ErrorDeDominio({
        codigo: "evidencia-alterada",
        titulo: "Una evidencia del expediente no coincide con su huella",
        estado: 409,
        detalle: fila.id,
      });
    }
    // La clave termina en `<id de la evidencia>.<extensión>`: un nombre plano y único dentro del paquete.
    const archivo = path.posix.basename(fila.clave);
    await writeFile(path.join(destino, archivo), contenido);
    archivos.push({ archivo, huella, tipo: "evidencia", evidenciaId: fila.id });
  }
  return archivos;
}

/**
 * Reescribe `manifiesto.json` con todos los archivos del paquete y sus huellas, sin tocar lo que escribió @crm/db
 * (sus `tablas` siguen siendo las que recalcula `verificarExportacion`).
 */
async function escribirManifiesto(
  destino: string,
  manifiesto: Manifiesto,
  contenidos: ContenidosExportados,
  otros: readonly ArchivoDelPaquete[],
): Promise<ManifiestoDelPaquete> {
  const completo: ManifiestoDelPaquete = {
    ...manifiesto,
    archivos: [
      ...manifiesto.tablas.map(({ archivo, huella }) => ({ archivo, huella, tipo: "tabla" as const })),
      { archivo: contenidos.archivo, huella: contenidos.huella, tipo: "contenidos" },
      ...otros,
    ],
    notas: [NOTA_DE_LOS_CAMBIOS_DEL_SUCESO],
  };
  await writeFile(path.join(destino, ARCHIVO_DE_MANIFIESTO), `${JSON.stringify(completo, null, 2)}\n`, "utf8");
  return completo;
}

/** Quien tiene el rol de datos reservados (T1-86) junto a uno que permita leer. */
const conRolDeDatosReservados = (usuario: Usuario) =>
  tieneRol(usuario, "datos_reservados") && rolPermite(usuario, "leer");

export type ExportacionDelModulo = {
  manifiesto: ManifiestoDelPaquete;
  contenidos: ContenidosExportados;
  /** `completos` con el rol de datos reservados; si no, `reservados` («[reservado]»). */
  textosLibres: "completos" | "reservados";
};

/**
 * Exporta todo el módulo que el usuario puede ver a la carpeta `destino`: un archivo por tabla y `manifiesto.json`
 * con las huellas de todos los archivos, más `contenidos_de_documentos.json` con el de los documentos no reservados.
 * Sin datos personales reservados ni archivos de evidencias (solo sus filas con la huella); los textos libres y los
 * valores del contenido de los documentos, solo con el rol de datos reservados. Queda auditada con el alcance, el
 * formato y cada huella o, con ese rol, su compromiso con sal (`resumen`). Lo emitido para la CNRT que no consta como
 * mandado sale solo para el concesionario (T1-495 y T1-553); a los demás, que se anuló su envío (`escribirEnviosAnulados`),
 * y las alertas de remisión no les nombran esa anulación (`reglaDeLasAlertas`).
 */
export async function exportarSucesos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  opciones: { destino: string; formato?: FormatoDeExportacion },
): Promise<ExportacionDelModulo> {
  const alcance = alcanceDeLectura(usuario);
  const formato = opciones.formato ?? "csv";
  const textosLibres = conRolDeDatosReservados(usuario) ? "completos" : "reservados";
  const conLoEmitidoSinEnviar = veLoEmitidoSinEnviar(usuario);
  const filtros = filtrosDeSucesos(alcance, { conLoEmitidoSinEnviar });
  const { manifiesto, contenidos } = await enFoto(deps, async (trx) => {
    // Al concesionario le sale entera: la anulación es suya, aunque su alcance no le deje ver el documento.
    const reglas: Record<`${string}.${string}`, ReglaDeColumna> = conLoEmitidoSinEnviar
      ? {}
      : { "alertas_de_remision.anulacion_id": await reglaDeLasAlertas(trx, filtros.anulaciones_de_envio_a_la_cnrt) };
    const { destino } = opciones;
    let manifiesto = await exportarEsquema(trx, { esquema: "sucesos", destino, formato, filtros, reglas });
    if (textosLibres === "reservados") manifiesto = await reservarTextosLibresDelPaquete(manifiesto, opciones.destino);
    const contenidos = await escribirContenidos(trx, opciones.destino, filtros.versiones_de_documento, {
      reservado: textosLibres === "reservados",
    });
    const anulados = await escribirEnviosAnulados(trx, usuario, opciones.destino);
    return { manifiesto: await escribirManifiesto(opciones.destino, manifiesto, contenidos, [anulados]), contenidos };
  });
  const registro = { actor: actorDe(usuario), recurso: RECURSO_DE_EXPORTACION };
  await enTransaccion(deps.db, async (trx) => {
    const conDatosReservados = textosLibres === "completos";
    const deLoEntregado = await resumen(
      trx,
      { ...registro, conservarHasta: conservarDe(deps), conDatosReservados },
      { manifiesto, contenidos },
    );
    await auditar<TablasDeSucesos>(trx, {
      ...registro,
      accion: "exportar",
      despues: { alcance, formato, textosLibres, ...deLoEntregado },
    });
  });
  return { manifiesto, contenidos, textosLibres };
}

export type PedidoDeAutoridad = {
  /** La JST u otra autoridad competente que pide el expediente. */
  autoridad: string;
  /** El motivo del pedido (nota, oficio o expediente de la autoridad). */
  motivo: string;
  /** Incluir los datos personales reservados: exige el rol `datos_reservados` (Ley 25.326). */
  incluirReservados?: boolean;
  formato?: FormatoDeExportacion;
};

export type ExportacionDelExpediente = {
  manifiesto: ManifiestoDelPaquete;
  contenidos: ContenidosExportados;
  /** Los archivos de las evidencias del suceso, cada uno con su huella. */
  evidencias: ArchivoDelPaquete[];
};

function validarPedido(pedido: PedidoDeAutoridad) {
  const errores = (["autoridad", "motivo"] as const)
    .filter((campo) => pedido[campo].trim() === "")
    .map((campo) => ({ campo, mensaje: "Es obligatorio: queda guardado con el usuario y no se puede cambiar" }));
  if (errores.length > 0) {
    throw new ErrorDeDominio({
      codigo: "validacion",
      titulo: "Falta registrar la autoridad o el motivo del pedido",
      errores,
    });
  }
}

/**
 * Los datos reservados (Ley 25.326) solo salen para quien tiene el rol `datos_reservados` sumado a uno que permita
 * leer; el rol no amplía el alcance sobre el suceso, que sigue aplicando `exigir`.
 */
function exigirRolDeDatosReservados(usuario: Usuario) {
  if (!conRolDeDatosReservados(usuario)) {
    throw prohibido("Exportar los datos personales reservados exige el rol de datos reservados (Ley 25.326)");
  }
}

/** Si es un `concesionario` de la empresa del suceso: el único que exporta su expediente para una autoridad. */
export const esConcesionarioDelSuceso = (usuario: Usuario, empresaDelSuceso: string) =>
  tieneRol(usuario, "concesionario") && usuario.empresa === empresaDelSuceso;

/**
 * Contrato 7.6.4.2 y técnico 8.4.2: el expediente con las evidencias completas lo entrega el concesionario a la
 * autoridad. Lo arma solo un usuario `concesionario` de la empresa del suceso (como la validación de la difusión en
 * `avisos.ts`); un operador, un subcontratista o la CNRT reciben 403 aunque lean el suceso: la CNRT lo pide por su vía
 * (revisión de la PR #199).
 */
function exigirConcesionarioDelSuceso(usuario: Usuario, empresaDelSuceso: string) {
  if (!esConcesionarioDelSuceso(usuario, empresaDelSuceso)) {
    throw prohibido("El expediente para la autoridad lo exporta el concesionario del suceso (contrato 7.6.4.2)");
  }
}

/**
 * Exporta el expediente del suceso para una autoridad a la carpeta `destino`: las tablas del esquema filtradas al
 * suceso, el contenido de sus documentos y el archivo de cada evidencia, con `manifiesto.json` y la huella de cada
 * archivo. Los textos libres, los valores del contenido y las huellas de lo reservado salen como «[reservado]» salvo con
 * `incluirReservados`, que entrega el expediente completo (técnico 8.4.2: «sin omisiones»; T1-359). Carga el suceso y
 * exige el alcance del usuario antes de armarla (404 si no lo ve) y que sea el concesionario de la empresa del suceso (403);
 * los datos reservados, solo con su rol (403), y el fundamento de la validación de un envío, además, solo si quien
 * exporta lo puede ver (`reservarFundamentos`). Antes de armar nada, 413 si las evidencias suman más que
 * `topeDeEvidenciasDelExpediente` y 503 si hay evidencias y no hay almacén (T1-189). Todo se lee en una sola foto de la
 * base. Queda auditada sobre el suceso con las huellas (con los reservados, su compromiso con sal) y los ids de la
 * autoridad y el motivo, que van a su tabla (`textos_de_la_auditoria`); si una evidencia no coincide con su huella, 409
 * y queda auditado el intento (`exportar-rechazada`).
 */
export async function exportarExpedienteParaAutoridad(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  pedido: PedidoDeAutoridad & { destino: string },
): Promise<ExportacionDelExpediente> {
  validarPedido(pedido);
  const incluirReservados = pedido.incluirReservados === true;
  if (incluirReservados) exigirRolDeDatosReservados(usuario);
  const alcance = alcanceDeLectura(usuario);
  const formato = pedido.formato ?? "csv";

  const filtros = filtrosDeSucesos(alcance, { sucesoId, incluirReservados });
  const { exportado, contenidos, filasDeEvidencias, fundamentosReservados } = await enFoto(deps, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "leer", sucesoId);
    exigirConcesionarioDelSuceso(usuario, suceso.empresa_id);
    const filasDeEvidencias = await evidenciasDelPaquete(trx, filtros.sucesos);
    exigirQueEntrenLasEvidencias(deps, filasDeEvidencias);
    const completo = await exportarEsquema(trx, {
      esquema: "sucesos",
      destino: pedido.destino,
      formato,
      incluirReservados,
      filtros,
    });
    // Sin los reservados, el fundamento de una validación ya no está (`manifiesto.excluidos`) y los textos libres se
    // reservan aunque quien exporta tenga el rol: solo `incluirReservados` deja registrado que se pidieron (T1-359).
    const { manifiesto: exportado, fundamentosReservados } = incluirReservados
      ? await reservarFundamentos(trx, usuario, suceso, completo, pedido.destino)
      : { manifiesto: await reservarTextosLibresDelPaquete(completo, pedido.destino), fundamentosReservados: [] };
    const contenidos = await escribirContenidos(trx, pedido.destino, filtros.versiones_de_documento, {
      reservado: !incluirReservados,
    });
    return { exportado, contenidos, filasDeEvidencias, fundamentosReservados };
  });
  // La autoridad se escribe a mano (no hay un catálogo de organismos) y puede nombrar a quien la representa, y el motivo
  // también: van a su tabla y la auditoría lleva el id de cada uno (T1-473; Ley 25.326).
  const acceso = {
    actor: actorDe(usuario),
    recurso: `sucesos.suceso/${sucesoId}`,
    sucesoId,
    textos: { autoridad: pedido.autoridad.trim(), motivo: pedido.motivo.trim() },
  };
  // Los archivos del almacén no cambian (bloqueo de objetos en modo compliance): se leen fuera de la foto.
  // Técnico 8.4.2: una evidencia que no coincide con su huella no se entrega, y el intento queda auditado con la
  // autoridad, el motivo y la evidencia (nunca su contenido), para que se investigue.
  const evidencias = await escribirEvidencias(deps, pedido.destino, filasDeEvidencias, (evidenciaId) =>
    enTransaccion(deps.db, (trx) =>
      auditarAcceso(trx, {
        ...acceso,
        accion: "exportar-rechazada",
        despues: { formato, incluyeReservados: incluirReservados, codigo: "evidencia-alterada", evidenciaId },
      }),
    ),
  );
  const manifiesto = await escribirManifiesto(pedido.destino, exportado, contenidos, evidencias);

  await enTransaccion(deps.db, async (trx) => {
    const { actor, recurso } = acceso;
    // Contrato 7.6.4.2: la constancia de qué se entregó, nunca los valores (Ley 25.326).
    const deLoEntregado = await resumen(
      trx,
      { actor, recurso, conservarHasta: conservarDe(deps), conDatosReservados: incluirReservados },
      { manifiesto, contenidos },
    );
    await auditarAcceso(trx, {
      ...acceso,
      accion: "exportar",
      despues: {
        formato,
        ...deLoEntregado,
        // Las validaciones cuyo fundamento salió como «[reservado]» aunque el paquete lleve los reservados.
        ...(fundamentosReservados.length > 0 ? { fundamentosReservados } : {}),
      },
    });
  });
  return { manifiesto, contenidos, evidencias };
}
