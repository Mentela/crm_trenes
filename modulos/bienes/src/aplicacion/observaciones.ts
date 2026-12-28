// Casos de uso de las observaciones y discrepancias del concesionario sobre el estado de los bienes transferidos
// (REQ-BIE-005; contrato 6.1.3, 6.1.5 y 6.3.5). Toda escritura va en una transacción que también audita y publica el
// evento (outbox). Una observación no se edita ni se borra (es la constancia de lo observado): solo se le suman fotos,
// y nada de eso después del cierre del informe inicial de la línea (T1-76, `informesConjuntos.ts`).
//
// Autorización por recurso (contrato 7.2.10.2): una observación se autoriza a través de su bien (empresa, línea y ramal
// actuales), como el relevamiento; el alta toma la empresa del usuario; el listado filtra el alcance en SQL.
//
// Fotos (T1-135, `fotos.ts`): llegan con su contenido y la huella es la que calcula el servidor. Primero la base,
// después el almacén COMPLIANCE: una transacción autoriza y registra la intención de carga (`pendiente`, auditada),
// después se sube a esa clave y otra transacción la completa (`guardada`), audita y publica. Una foto pendiente no sale
// en las lecturas de la observación, pero cuenta para el tope y para no repetir una foto.
//
// Reintento (T1-204; contrato 6.3.5, la oportunidad de observar no se pierde por un corte de la subida): reenviar una
// foto `pendiente` de la misma observación reusa su intención (misma fila y misma clave), adelanta la marca del último
// intento (`intentada_en`, desde donde la conciliación de T1-206 cuenta la antigüedad) y vuelve a subir a esa clave.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosObservacion, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import type { ErrorDeCampo } from "../dominio/bienes.ts";
import {
  type DatoDelAnexo,
  type EntradaDeObservacion,
  exigirDebajoDelTopeDeObservaciones,
  exigirInformeAbierto,
  exigirMismaFotoPendiente,
  type FotoDeObservacion,
  MAXIMO_DE_FOTOS_POR_PEDIDO,
  MAXIMO_DE_OBSERVACIONES_POR_BIEN,
  validarFotos,
  validarObservacion,
} from "../dominio/observacion.ts";
import { exigirBienTransferido } from "../dominio/relevamiento.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import {
  alcanceDeLectura,
  type BienDeReferencia,
  bienAutorizado,
  type Db,
  exigirEmpresaDelUsuario,
  instante,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import {
  type ArchivoDeFoto,
  almacenDeFotos,
  type CargaDeFoto,
  CargaDeFotosIncompleta,
  cargasDe,
  exigirHuellasDelCliente,
  FOTOS_SIN_COMPLETAR,
  type FotoNueva,
  prepararFotos,
  subirFotos,
} from "./fotos.ts";
import { rechazoPorElLimiteDeCargas } from "./limiteDeCargasDeFotos.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** Una foto de la observación, con quién la cargó y cuándo. */
export type FotoGuardada = FotoDeObservacion & { id: string; registradaPor: string; registradaEn: string };

/** Una observación tal como la devuelven las rutas. */
export type Observacion = {
  id: string;
  bienId: string;
  empresaId: string;
  texto: string;
  datoDelAnexo: DatoDelAnexo;
  pideDesafectacion: boolean;
  fotos: FotoGuardada[];
  registradaPor: string;
  registradaEn: string;
};

/** El alta: los datos de la observación y, si las hay, las fotos con su archivo (T1-135). */
export type NuevaObservacion = Omit<EntradaDeObservacion, "fotos"> & { bienId: string; fotos?: FotoNueva[] | null };

export type FotosNuevas = { fotos: FotoNueva[] };

export type FiltroDeObservaciones = {
  bienId?: string;
  linea?: string;
  ramal?: string;
  despuesDe?: string;
  limite?: number;
};

const TIPO = "Observacion";
/** El recurso de una observación en la auditoría. */
export const recursoDeObservacion = (id: string) => `bienes.observacion/${id}`;
const recurso = recursoDeObservacion;

const claveDelCandado = (empresa: string, linea: string) => `bienes.informe-conjunto/${empresa}/${linea}`;

/** Si el informe inicial de la línea ya se cerró, sin tomar el candado: un «sí» no cambia; un «no» puede ser viejo. */
export async function informeCerrado(trx: Trx, empresa: string, linea: string): Promise<boolean> {
  const cerrado = await trx
    .selectFrom("bienes.informes_conjuntos")
    .select("id")
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .executeTakeFirst();
  return cerrado !== undefined;
}

/**
 * Toma el candado del informe inicial de la empresa y la línea y dice si ya se cerró. El cierre toma el mismo candado:
 * una observación y el cierre de su línea no se cruzan (contrato 6.3.5).
 */
export async function candadoDelInforme(trx: Trx, empresa: string, linea: string): Promise<boolean> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${claveDelCandado(empresa, linea)}, 0))`.execute(trx);
  return informeCerrado(trx, empresa, linea);
}

/**
 * Como `candadoDelInforme`, sin esperar (T1-206): `null` si otra transacción tiene el candado (un cierre o una carga de
 * fotos de la línea en curso). La conciliación ya tiene la fila de la foto bloqueada; esperar el candado con ella
 * tomada podría trabarse con un reintento que tiene el candado y espera esa fila.
 */
export async function candadoDelInformeSinEsperar(trx: Trx, empresa: string, linea: string): Promise<boolean | null> {
  const { rows } = await sql<{ tomado: boolean }>`
    select pg_try_advisory_xact_lock(hashtextextended(${claveDelCandado(empresa, linea)}, 0)) as tomado`.execute(trx);
  if (!rows[0]?.tomado) return null;
  return informeCerrado(trx, empresa, linea);
}

/** Las observaciones con sus fotos (en el orden en que se cargaron), en orden de id. */
export async function observacionesPorId(db: Db | Trx, ids: readonly string[]): Promise<Observacion[]> {
  if (ids.length === 0) return [];
  const filas = await db
    .selectFrom("bienes.observaciones")
    .selectAll()
    .where("id", "in", [...ids])
    .orderBy("id")
    .execute();
  const fotos = await db
    .selectFrom("bienes.fotos_de_observacion")
    .select([
      "id",
      "observacion_id",
      "empresa_id",
      "huella",
      "nombre",
      "autor",
      "capturada_en",
      "registrada_por",
      "registrada_en",
    ])
    .where("observacion_id", "in", [...ids])
    // T1-135: una foto pendiente de subir todavía no es una foto de la observación.
    .where("estado", "=", "guardada")
    .orderBy("secuencia")
    .execute();
  return filas.map((f) => ({
    id: f.id,
    bienId: f.bien_id,
    empresaId: f.empresa_id,
    texto: f.texto,
    datoDelAnexo: { campo: f.anexo_campo, valor: f.anexo_valor },
    pideDesafectacion: f.pide_desafectacion,
    fotos: fotos
      .filter((foto) => foto.observacion_id === f.id && foto.empresa_id === f.empresa_id)
      .map((foto) => ({
        id: foto.id,
        huella: foto.huella,
        nombre: foto.nombre,
        autor: foto.autor,
        capturadaEn: instante(foto.capturada_en),
        registradaPor: foto.registrada_por,
        registradaEn: instante(foto.registrada_en),
      })),
    registradaPor: f.registrada_por,
    registradaEn: instante(f.registrada_en),
  }));
}

/** Las observaciones de unos bienes de una empresa (para el informe conjunto), en orden de id. */
export async function observacionesDeBienes(
  db: Db | Trx,
  empresa: string,
  bienIds: readonly string[],
): Promise<Observacion[]> {
  if (bienIds.length === 0) return [];
  const filas = await db
    .selectFrom("bienes.observaciones")
    .select("id")
    .where("empresa_id", "=", empresa)
    .where("bien_id", "in", [...bienIds])
    .execute();
  return observacionesPorId(
    db,
    filas.map((f) => f.id),
  );
}

/** Una foto como sale en los eventos: sin el id ni el registro y (T1-499; Ley 25.326) sin su autor ni su nombre. */
export const sinRegistro = ({ huella, capturadaEn }: FotoGuardada) => ({ huella, capturadaEn });

/** Una observación como sale en los eventos `observacion-*`, con quien la escribe. */
export const publicada = (o: Observacion, autor: string): DatosObservacion => ({
  observacionId: o.id,
  bienId: o.bienId,
  empresaId: o.empresaId,
  texto: o.texto,
  datoDelAnexo: o.datoDelAnexo,
  pideDesafectacion: o.pideDesafectacion,
  fotos: o.fotos.map(sinRegistro),
  autor,
});

/**
 * Las huellas de las fotos de la observación, también las pendientes: cuentan para el tope y para no repetir. Una
 * `fallida` (el archivo no llegó al almacén) no cuenta: la misma foto se vuelve a cargar (contrato 6.3.5). La que se
 * reintenta (T1-204) la cuenta el pedido, no acá.
 */
async function huellasDeLaObservacion(trx: Trx, observacionId: string): Promise<string[]> {
  const filas = await trx
    .selectFrom("bienes.fotos_de_observacion")
    .select("huella")
    .where("observacion_id", "=", observacionId)
    .where("estado", "<>", "fallida")
    .execute();
  return filas.map((f) => f.huella);
}

/**
 * Paso 1 de la carga: registra la intención de cada foto (`pendiente`, con la clave, el tipo, el tamaño y la huella
 * calculada). `fotos` (ya validadas) y `archivos` van en el mismo orden. Devuelve lo que hay que subir.
 */
async function registrarIntenciones(
  trx: Trx,
  usuario: Usuario,
  observacionId: string,
  empresa: string,
  fotos: FotoDeObservacion[],
  archivos: readonly (ArchivoDeFoto | null)[],
  ahora: Date,
): Promise<CargaDeFoto[]> {
  if (fotos.length === 0) return [];
  const cargas = cargasDe(
    empresa,
    observacionId,
    archivos.filter((a): a is ArchivoDeFoto => a !== null),
  );
  await trx
    .insertInto("bienes.fotos_de_observacion")
    .values(
      fotos.map((foto, i) => {
        const carga = cargas[i];
        if (!carga || carga.huella !== foto.huella)
          throw new Error("Las fotos y sus archivos no van en el mismo orden");
        return {
          id: carga.id,
          observacion_id: observacionId,
          empresa_id: empresa,
          huella: carga.huella,
          nombre: foto.nombre,
          autor: foto.autor,
          capturada_en: foto.capturadaEn,
          registrada_por: actorDe(usuario),
          registrada_en: ahora,
          // T1-204: el primer intento es el del registro.
          intentada_en: ahora,
          archivo_clave: carga.clave,
          tipo: carga.tipo,
          tamano: carga.contenido.length,
        };
      }),
    )
    .execute();
  return cargas;
}

/** Una intención de carga `pendiente` de la observación (T1-204). */
type IntencionPendiente = FotoDeObservacion & { id: string; clave: string; tipo: string | null };

/**
 * Las intenciones `pendiente` de la observación con alguna de `huellas`, con la fila bloqueada (`for update`) hasta el
 * fin de la transacción: ni otro reintento ni la conciliación (T1-206) la toman a la vez.
 */
async function pendientesConHuella(
  trx: Trx,
  observacionId: string,
  huellas: readonly string[],
): Promise<IntencionPendiente[]> {
  if (huellas.length === 0) return [];
  const filas = await trx
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "huella", "nombre", "autor", "capturada_en", "archivo_clave", "tipo"])
    .where("observacion_id", "=", observacionId)
    .where("estado", "=", "pendiente")
    .where("huella", "in", [...huellas])
    .forUpdate()
    .execute();
  return filas.map((f) => ({
    id: f.id,
    huella: f.huella,
    nombre: f.nombre,
    autor: f.autor,
    capturadaEn: instante(f.capturada_en),
    // Una pendiente siempre tiene clave (`pendiente_sin_version`, migración 0008).
    clave: String(f.archivo_clave),
    tipo: f.tipo,
  }));
}

/**
 * Las fotos del pedido que reenvían una intención pendiente (T1-204), por su posición, y las faltas del tipo: el que se
 * calcula ahora tiene que ser el de la intención (422 en `fotos/<i>/tipo`).
 */
function reintentosDelPedido(archivos: readonly (ArchivoDeFoto | null)[], pendientes: readonly IntencionPendiente[]) {
  const reintentos = new Map<number, IntencionPendiente>();
  const errores: ErrorDeCampo[] = [];
  archivos.forEach((archivo, i) => {
    const pendiente = archivo ? pendientes.find((p) => p.huella === archivo.huella) : undefined;
    if (!archivo || !pendiente) return;
    reintentos.set(i, pendiente);
    if (pendiente.tipo !== archivo.tipo) {
      errores.push({ campo: `fotos/${i}/tipo`, mensaje: "No es el tipo de la foto pendiente con esta huella" });
    }
  });
  return { reintentos, errores };
}

/** Lo que la auditoría guarda de una intención de carga: nunca el contenido. */
const intencion = (carga: CargaDeFoto) => ({
  id: carga.id,
  clave: carga.clave,
  huella: carga.huella,
  tipo: carga.tipo,
  tamano: carga.contenido.length,
});

/** La línea del informe cerrado en que entró el bien, si entró en alguno (T1-133). */
async function lineaDelInformeCerrado(trx: Trx, bien: BienDeReferencia): Promise<string | null> {
  const fila = await trx
    .selectFrom("bienes.bienes_de_informe_conjunto")
    .select("linea")
    .where("empresa_id", "=", bien.empresaId)
    .where("bien_id", "=", bien.id)
    .executeTakeFirst();
  return fila?.linea ?? null;
}

/**
 * Contrato 6.3.5: un bien que entró a un informe cerrado ya tuvo su única oportunidad, cualquiera sea su línea o su
 * clase de hoy (T1-133); si no entró, tiene que ser transferido y el informe inicial de su línea actual seguir abierto.
 * `cerrado`: si el informe de la línea actual del bien está cerrado, leído con su candado tomado.
 */
export async function exigirObservableConCandado(trx: Trx, bien: BienDeReferencia, cerrado: boolean): Promise<void> {
  const lineaDelInforme = await lineaDelInformeCerrado(trx, bien);
  if (lineaDelInforme !== null) exigirInformeAbierto(true, lineaDelInforme);
  exigirBienTransferido(bien.clase, bien.id);
  exigirInformeAbierto(cerrado, bien.linea);
}

async function exigirObservable(trx: Trx, bien: BienDeReferencia): Promise<void> {
  await exigirObservableConCandado(trx, bien, await candadoDelInforme(trx, bien.empresaId, bien.linea));
}

/**
 * Alta de una observación sobre el estado de un bien transferido (REQ-BIE-005; contrato 6.1.3 y 6.1.5): texto, dato
 * del anexo que contradice, si pide la desafectación y fotos con su archivo, autor y hora de captura. El bien queda «en
 * discrepancia». Cerrado el informe inicial de su línea, 422 `informe-inicial-cerrado` (contrato 6.3.5).
 *
 * La observación nace en la transacción que autoriza y registra la intención de carga de sus fotos (y publica
 * `observacion-registrada`, todavía sin fotos); las fotos se suben después y se completan como en `agregarFotos`.
 */
export async function registrarObservacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: NuevaObservacion,
): Promise<Observacion> {
  const ahora = ahoraDe(deps);
  const { bienId, fotos: pedidas, ...pedido } = entrada;
  const fotosPedidas = pedidas ?? [];
  const almacen = fotosPedidas.length > 0 ? almacenDeFotos(deps) : undefined;
  const preparadas = prepararFotos(deps, fotosPedidas, MAXIMO_DE_FOTOS_POR_PEDIDO);
  const resultado = await enTransaccion(deps.db, async (trx) => {
    const bien = await bienAutorizado(trx, usuario, "escribir", bienId, { bloquear: true });
    const empresa = exigirEmpresaDelUsuario(usuario, bien);
    await exigirObservable(trx, bien);
    // T1-204: se cuenta con el candado de la línea tomado (`exigirObservable`): dos altas del bien no se cruzan.
    exigirDebajoDelTopeDeObservaciones(
      await observacionesDelBien(trx, empresa, bien.id),
      deps.maximoDeObservacionesPorBien ?? MAXIMO_DE_OBSERVACIONES_POR_BIEN,
    );
    // T1-273: ya autorizado, el límite de cargas de fotos del usuario. Pasado el tope no se registra nada: la
    // transacción se confirma solo con la auditoría del rechazo y el 429 se lanza después.
    const rechazo = await rechazoPorElLimiteDeCargas(trx, deps, usuario, fotosPedidas.length, ahora, { bienId });
    if (rechazo) return { rechazo };
    const datos = validarObservacion({ ...pedido, fotos: preparadas.entradas }, ahora, preparadas.errores);
    exigirHuellasDelCliente(preparadas.noCoinciden);
    const id = nuevoId("obs");
    await trx
      .insertInto("bienes.observaciones")
      .values({
        id,
        bien_id: bien.id,
        empresa_id: empresa,
        texto: datos.texto,
        anexo_campo: datos.datoDelAnexo.campo,
        anexo_valor: datos.datoDelAnexo.valor,
        pide_desafectacion: datos.pideDesafectacion,
        registrada_por: actorDe(usuario),
        registrada_en: ahora,
      })
      .execute();
    const cargas = await registrarIntenciones(trx, usuario, id, empresa, datos.fotos, preparadas.archivos, ahora);
    const [observacion] = await observacionesPorId(trx, [id]);
    if (!observacion) throw noEncontrado(TIPO, id);
    await auditarSinTextos(trx, {
      de: "observacion",
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      empresaId: empresa,
      despues: cargas.length > 0 ? { ...observacion, fotosPendientes: cargas.map(intencion) } : observacion,
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.observacionRegistrada,
      datos: publicada(observacion, actorDe(usuario)),
    });
    return { observacion, cargas };
  });
  if ("rechazo" in resultado) throw resultado.rechazo;
  const { observacion, cargas } = resultado;
  if (!almacen || cargas.length === 0) return observacion;
  let subidas: Awaited<ReturnType<typeof subirFotos>>;
  try {
    subidas = await subirFotos(almacen, cargas);
  } catch (error) {
    // La observación ya está registrada: el error la nombra para no repetir el alta.
    if (error instanceof ErrorDeDominio) throw new CargaDeFotosIncompleta(observacion.id, error);
    throw error;
  }
  try {
    return await completarCarga(deps, usuario, observacion.id, cargas, subidas);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    // T1-204, contrato 7.2.10.2: el usuario perdió el alcance sobre el bien mientras subía; no se le nombra la
    // observación, que ya no puede ver.
    if (error.estado === 404) throw noEncontrado("Bien", bienId);
    // La foto ya no estaba pendiente, o el informe se cerró mientras subía (contrato 6.3.5): la observación quedó
    // registrada y sus fotos sin completar; la causa va en el detalle.
    throw new CargaDeFotosIncompleta(observacion.id, error, FOTOS_SIN_COMPLETAR);
  }
}

/** Cuántas observaciones tiene un bien de una empresa (T1-204, para el tope). */
async function observacionesDelBien(trx: Trx, empresa: string, bienId: string): Promise<number> {
  const fila = await trx
    .selectFrom("bienes.observaciones")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("empresa_id", "=", empresa)
    .where("bien_id", "=", bienId)
    .executeTakeFirst();
  return Number(fila?.n ?? 0);
}

/**
 * Una observación por id, cargada a través de su bien; 404 si no existe o el bien es de otro alcance (el 404 nombra la
 * observación, no el bien). Con `bloquear`, el bien no cambia de ubicación hasta el fin de la transacción.
 */
async function observacionAutorizada(
  db: Db | Trx,
  usuario: Usuario,
  id: string,
  accion: "leer" | "escribir",
  bloquear = false,
) {
  const [observacion] = await observacionesPorId(db, [id]);
  if (!observacion) throw noEncontrado(TIPO, id);
  const bien = await bienAutorizado(db, usuario, accion, observacion.bienId, {
    bloquear,
    registro: { tipo: TIPO, id },
  });
  if (bien.empresaId !== observacion.empresaId) throw noEncontrado(TIPO, id);
  return { observacion, bien };
}

/**
 * La observación para sumarle fotos, con el candado de su línea tomado: alguien de la empresa del bien (contrato
 * 7.2.10.2; 404 como fuera del alcance) y el informe inicial todavía abierto (contrato 6.3.5).
 */
async function observacionParaFotos(trx: Trx, usuario: Usuario, id: string): Promise<Observacion> {
  const { observacion: pedida, bien } = await observacionAutorizada(trx, usuario, id, "escribir", true);
  exigirEmpresaDelUsuario(usuario, bien);
  await exigirObservable(trx, bien);
  // Con el candado de la línea tomado: las fotos que sumó otro pedido en paralelo ya están y no se repiten.
  const [anterior = pedida] = await observacionesPorId(trx, [id]);
  return anterior;
}

/**
 * Paso 3 de la carga: con las fotos ya en el almacén, completa cada intención con la versión del archivo (`guardada`),
 * audita y publica `observacion-ampliada` con las fotos nuevas. Vuelve a autorizar: si el usuario ya no puede, o el
 * informe se cerró mientras subía, las fotos quedan `pendiente` (contrato 6.3.5).
 */
async function completarCarga(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  cargas: readonly CargaDeFoto[],
  subidas: readonly { id: string; version: string }[],
): Promise<Observacion> {
  return enTransaccion(deps.db, async (trx) => {
    const anterior = await observacionParaFotos(trx, usuario, id);
    for (const subida of subidas) {
      const completada = await trx
        .updateTable("bienes.fotos_de_observacion")
        .set({ estado: "guardada", archivo_version: subida.version })
        .where("id", "=", subida.id)
        .where("observacion_id", "=", id)
        .where("estado", "=", "pendiente")
        .executeTakeFirst();
      if (completada.numUpdatedRows !== 1n) throw conflicto(`La foto ${subida.id} ya no está pendiente`);
    }
    const [observacion] = await observacionesPorId(trx, [id]);
    if (!observacion) throw noEncontrado(TIPO, id);
    const nuevas = observacion.fotos.filter((f) => cargas.some((c) => c.id === f.id));
    await auditarSinTextos(trx, {
      de: "observacion",
      actor: actorDe(usuario),
      accion: "guardar-fotos",
      recurso: recurso(id),
      empresaId: observacion.empresaId,
      antes: anterior,
      despues: { ...observacion, versiones: subidas },
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.observacionAmpliada,
      datos: { ...publicada(observacion, actorDe(usuario)), fotos: nuevas.map(sinRegistro) },
    });
    return observacion;
  });
}

/**
 * Suma fotos a una observación (REQ-BIE-005) mientras el informe inicial de la línea siga abierto (contrato 6.3.5). La
 * observación no cambia: solo se agregan fotos, sin repetir una foto (por la huella del servidor) y hasta el tope,
 * contando las pendientes. Registra la intención y la audita, sube al almacén y completa la carga.
 *
 * T1-204: una foto cuya huella es la de una intención `pendiente` de esta observación la reusa (misma fila y clave, sin
 * contar dos veces para el tope), con la fila bloqueada: adelanta su último intento, lo audita como
 * `reintentar-carga-de-fotos` y vuelve a subir a esa clave. Tiene que ser la misma foto declarada (409
 * `foto-pendiente-distinta`) y del mismo tipo (422).
 */
export async function agregarFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: FotosNuevas,
): Promise<Observacion> {
  const almacen = almacenDeFotos(deps);
  const ahora = ahoraDe(deps);
  const preparadas = prepararFotos(deps, entrada.fotos, MAXIMO_DE_FOTOS_POR_PEDIDO);
  const resultado = await enTransaccion(deps.db, async (trx) => {
    const anterior = await observacionParaFotos(trx, usuario, id);
    // T1-273: ya autorizado, el límite de cargas de fotos del usuario; cuentan también las que se reintentan (T1-204).
    const rechazo = await rechazoPorElLimiteDeCargas(trx, deps, usuario, entrada.fotos.length, ahora, {
      observacionId: id,
    });
    if (rechazo) return { rechazo };
    const pendientes = await pendientesConHuella(
      trx,
      id,
      preparadas.archivos.flatMap((a) => (a ? [a.huella] : [])),
    );
    const { reintentos, errores: delTipo } = reintentosDelPedido(preparadas.archivos, pendientes);
    const reintentadas = new Set([...reintentos.values()].map((p) => p.huella));
    const yaCargadas = (await huellasDeLaObservacion(trx, id)).filter((h) => !reintentadas.has(h));
    const fotos = validarFotos(preparadas.entradas, ahora, yaCargadas, [...preparadas.errores, ...delTipo]);
    exigirHuellasDelCliente(preparadas.noCoinciden);
    for (const [i, pendiente] of reintentos) {
      const reenviada = fotos[i];
      if (reenviada) exigirMismaFotoPendiente(reenviada, pendiente, `fotos/${i}`);
    }

    const esNueva = (_: unknown, i: number) => !reintentos.has(i);
    const nuevas = await registrarIntenciones(
      trx,
      usuario,
      id,
      anterior.empresaId,
      fotos.filter(esNueva),
      preparadas.archivos.filter(esNueva),
      ahora,
    );
    if (nuevas.length > 0) {
      await auditar<TablasDeBienes>(trx, {
        actor: actorDe(usuario),
        accion: "registrar-carga-de-fotos",
        recurso: recurso(id),
        despues: { fotosPendientes: nuevas.map(intencion) },
      });
    }
    const reusadas = await reintentarIntenciones(trx, usuario, id, preparadas.archivos, reintentos, ahora);
    // En el orden del pedido.
    return {
      cargas: preparadas.archivos.flatMap((archivo) =>
        [...nuevas, ...reusadas].filter((c) => archivo !== null && c.huella === archivo.huella),
      ),
    };
  });
  if ("rechazo" in resultado) throw resultado.rechazo;
  const { cargas } = resultado;
  return completarCarga(deps, usuario, id, cargas, await subirFotos(almacen, cargas));
}

/**
 * T1-204: reusa las intenciones pendientes que el pedido reenvía (ya bloqueadas): adelanta su último intento antes de
 * soltar el candado y subir, así la conciliación (T1-206) no las toma, y audita el reintento.
 *
 * T1-206 (revisión de la PR #286): la marca pasa a `greatest(intentada_en + 1 ms, ahora)`, que avanza siempre, aun si
 * el reloj de este proceso va atrasado respecto del que dejó la marca (la base exige que avance estrictamente, migración
 * 0011). Así el reintento nunca sigue con una marca vieja que la conciliación tomaría como abandonada. Si alguna fila ya
 * no está pendiente (no debería: están bloqueadas), 409 sin auditar ni subir: la auditoría del reintento se escribe solo
 * cuando la marca avanzó.
 */
async function reintentarIntenciones(
  trx: Trx,
  usuario: Usuario,
  id: string,
  archivos: readonly (ArchivoDeFoto | null)[],
  reintentos: ReadonlyMap<number, IntencionPendiente>,
  ahora: Date,
): Promise<CargaDeFoto[]> {
  const cargas = [...reintentos].flatMap(([i, pendiente]) => {
    const archivo = archivos[i];
    return archivo ? [{ ...archivo, id: pendiente.id, clave: pendiente.clave }] : [];
  });
  if (cargas.length === 0) return [];
  const adelantadas = await trx
    .updateTable("bienes.fotos_de_observacion")
    .set({ intentada_en: sql<Date>`greatest(intentada_en + interval '1 millisecond', ${ahora}::timestamptz)` })
    .where(
      "id",
      "in",
      cargas.map((c) => c.id),
    )
    .where("estado", "=", "pendiente")
    .executeTakeFirst();
  if (adelantadas.numUpdatedRows !== BigInt(cargas.length)) {
    throw conflicto("Una foto que se reintenta ya no está pendiente");
  }
  await auditar<TablasDeBienes>(trx, {
    actor: actorDe(usuario),
    accion: "reintentar-carga-de-fotos",
    recurso: recurso(id),
    despues: { fotosReintentadas: cargas.map(intencion) },
  });
  return cargas;
}

/** Una observación; 404 si no existe o su bien es de otro alcance. */
export async function leerObservacion(deps: DependenciasDeBienes, usuario: Usuario, id: string): Promise<Observacion> {
  return (await observacionAutorizada(deps.db, usuario, id, "leer")).observacion;
}

/**
 * Las observaciones que el usuario puede ver, filtradas por el alcance en SQL sobre el bien (su empresa, línea y ramal
 * actuales) y por `bienId`, `linea` y `ramal`; paginadas por id.
 */
export async function listarObservaciones(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeObservaciones = {},
): Promise<{ observaciones: Observacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.observaciones as o")
    .innerJoin("bienes.bienes as b", (j) =>
      j.onRef("b.id", "=", "o.bien_id").onRef("b.empresa_id", "=", "o.empresa_id"),
    )
    .select("o.id")
    .where(alcanceDeLectura(usuario).enAlias("b"))
    .orderBy("o.id")
    .limit(limite + 1);
  if (filtro.bienId) consulta = consulta.where("o.bien_id", "=", filtro.bienId);
  if (filtro.linea) consulta = consulta.where("b.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("b.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("o.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    observaciones: await observacionesPorId(
      deps.db,
      pagina.map((f) => f.id),
    ),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
