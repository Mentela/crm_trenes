// Evidencias del suceso y verificación del expediente (T1-29; REQ-SUC-010; técnico 8.3.4; SO-001 IV.2 y IV.3.1.2 c;
// reglamento operativo arts. 400 y 404). El archivo se sube a `@crm/archivos` (bloqueo de objetos en modo compliance:
// nadie lo sobrescribe ni lo borra) antes de abrir la transacción, y `evidencias_del_suceso` guarda su clave, su versión,
// su huella SHA-256, quién la produjo, cuándo se capturó y cuándo se cargó; la base no deja cambiar ni borrar la fila
// (0003). La verificación recalcula la huella de cada evidencia leyendo el almacén y la de cada versión de los
// documentos, y queda en la auditoría.
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso del que cuelga (por su id, o el de la
// evidencia) y llama `exigir` antes de leer o escribir; el listado filtra el alcance en la consulta. Lo que no se ve
// responde 404, y el 404 de una evidencia no nombra su suceso.
//
// Acotado (T1-129): la carga valida el archivo contra `tamanoMaximoDeArchivo` del módulo, tiene un límite de frecuencia
// y de cantidad por usuario y por suceso (429), y registra la intención (`cargas_de_evidencia`, 0022) antes de subir;
// la verificación tiene un tope de archivos y de bytes (422, con el tamaño guardado, antes de leer nada), lee de a un
// archivo y se serializa por suceso con un candado que es una fila con vencimiento (`verificaciones_del_expediente`,
// 0022; 409 si ya hay una en curso) que se renueva mientras lee y que tiene que seguir siendo suyo para auditar, sin
// retener una conexión del pool mientras lee el almacén, y con un tope de verificaciones simultáneas por proceso y por
// usuario (429). La auditoría del resultado queda siempre: si los no íntegros no entran, se resume.
import { type Almacen, huellaSha256, type TipoArchivo, validarArchivo } from "@crm/archivos";
import { auditar, LIMITES_DE_AUDITORIA } from "@crm/auditoria";
import { enTransaccion, type Insertable, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { EstadoDeConciliacionDeCarga, TablasDeSucesos } from "../db/esquema.ts";
import {
  type EstadoDeIntegridad,
  estadoDeIntegridad,
  type OrigenDeCaptura,
  validarEvidencia,
} from "../dominio/evidencias.ts";
import type { TipoDeDocumento } from "../dominio/expediente.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import { actorDe, ahoraDe, condicionDe, conservarDe, type Db, iso, limiteDeListado, type Trx } from "./comun.ts";
import { recursoDeLaCarga } from "./conciliacionDeCargasDeEvidencia.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";
import { sinLoQueContesta } from "./errorDelAlmacen.ts";
import { huellaDe } from "./expediente.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

export type NuevaEvidencia = {
  /** El archivo tal como llega: tipo declarado (el almacén lo coteja con el contenido) y bytes. */
  archivo: { tipo: string; contenido: Uint8Array };
  /** ISO 8601: cuándo se capturó (la foto, la descarga del registrador). */
  capturadaEn: string;
  /** `dispositivo` si la hora la registró el equipo; `declarada` (por omisión) si la dice quien la carga. */
  origenDeCaptura?: OrigenDeCaptura | null;
  /** Quién la produjo, como identificador (`dispositivo:camara-12`); por omisión, quien la carga. */
  autor?: string | null;
  nombreDeArchivo?: string | null;
  descripcion?: string | null;
};

export type Evidencia = {
  id: string;
  sucesoId: string;
  clave: string;
  /** Versión del objeto en el almacén: con la clave, identifica el contenido exacto. */
  version: string;
  /** SHA-256 del archivo, en hexadecimal. */
  huella: string;
  tipo: string;
  tamano: number;
  nombreDeArchivo: string | null;
  descripcion: string | null;
  autor: string;
  capturadaEn: string;
  origenDeCaptura: string;
  cargadaPor: string;
  cargadaEn: string;
};

export type EvidenciaListada = Evidencia & { numero: string; linea: string; ramal: string };

export type FiltroDeEvidencias = { linea?: string; ramal?: string; despuesDe?: string; limite?: number };

export type PaginaDeEvidenciasDelSuceso = { despuesDe?: string; limite?: number };

/**
 * Límites de carga y de verificación de evidencias (T1-129). El pliego no fija números: son de operación, para que la
 * carga no llene el almacén COMPLIANCE (que no se vacía) y la verificación no agote memoria ni conexiones. Se
 * configuran con `limitesDeEvidencias` del módulo.
 */
export type LimitesDeEvidencias = {
  /** Cargas de un usuario en un suceso dentro de la ventana. */
  cargasPorVentana: number;
  /** La ventana del límite de frecuencia, en milisegundos. */
  ventanaDeCargasMs: number;
  /** Cargas de un usuario en un suceso, en total. */
  cargasPorSuceso: number;
  /** Archivos que lee una verificación del expediente (evidencias y versiones de documentos con archivo). */
  archivosPorVerificacion: number;
  /**
   * Bytes que lee una verificación: las evidencias con el tamaño guardado de cada una y cada versión de documento con
   * archivo con `tamanoMaximoDeArchivo` (no guarda su tamaño; ver `exigirTopeDeVerificacion`).
   */
  bytesPorVerificacion: number;
  /**
   * Verificaciones en curso a la vez en este proceso (de cualquier suceso y empresa). Cada una lee el almacén fuera de
   * toda transacción, así que no ocupa una conexión mientras lee, pero sí memoria, red y E/S del almacén.
   */
  verificacionesSimultaneas: number;
  /** Verificaciones en curso a la vez de un mismo usuario, dentro de `verificacionesSimultaneas`: nadie acapara los cupos. */
  verificacionesPorUsuario: number;
  /**
   * Cuánto dura el candado de una verificación si nunca se suelta (el proceso se cayó a mitad): pasado ese tiempo otra
   * verificación del mismo suceso lo retoma. La verificación lo renueva mientras lee (cuando pasó un tercio desde la
   * última renovación, antes de leer cada archivo), así que basta con que sea bastante más que lo que tarda leer un
   * archivo; si aun así lo pierde, no audita su resultado (409 `verificacion-vencida`).
   */
  vencimientoDeVerificacionMs: number;
};

export const LIMITES_DE_EVIDENCIAS: LimitesDeEvidencias = {
  cargasPorVentana: 30,
  ventanaDeCargasMs: 10 * 60 * 1000,
  cargasPorSuceso: 1000,
  archivosPorVerificacion: 2000,
  bytesPorVerificacion: 10 * 1024 * 1024 * 1024,
  verificacionesSimultaneas: 4,
  verificacionesPorUsuario: 2,
  vencimientoDeVerificacionMs: 30 * 60 * 1000,
};

/**
 * Tamaño máximo de un archivo de evidencia sin la opción `tamanoMaximoDeArchivo`: 50 MiB, el valor por omisión de
 * `ARCHIVOS_TAMANO_MAXIMO_MB` (`plataforma/archivos/src/configuracion.ts`), que es el que aplica el almacén.
 */
export const TAMANO_MAXIMO_PREDETERMINADO = 50 * 1024 * 1024;

export const tamanoMaximoDeArchivoDe = (deps: DependenciasDeSucesos) =>
  deps.tamanoMaximoDeArchivo ?? TAMANO_MAXIMO_PREDETERMINADO;

const limitesDe = (deps: DependenciasDeSucesos): LimitesDeEvidencias => ({
  ...LIMITES_DE_EVIDENCIAS,
  ...deps.limitesDeEvidencias,
});

/** Una intención de carga sin evidencia con su id: el archivo puede estar en el almacén sin registro que lo nombre. */
export type CargaHuerfana = {
  id: string;
  sucesoId: string;
  clave: string;
  tipo: string;
  tamano: number;
  huella: string;
  cargadaPor: string;
  iniciadaEn: string;
};

export type VerificacionDelExpediente = {
  sucesoId: string;
  verificadaEn: string;
  /** Todas las huellas coinciden y todos los archivos están. */
  integro: boolean;
  evidencias: { id: string; huella: string; estado: EstadoDeIntegridad }[];
  /** Cada versión de cada documento. Sin la huella: la de un documento reservado se recupera probando candidatos. */
  documentos: { documentoId: string; tipo: TipoDeDocumento; version: number; estado: EstadoDeIntegridad }[];
};

const EVIDENCIA = "Evidencia";
const recursoDeLaEvidencia = (id: string) => `sucesos.evidencia/${id}`;
const EXTENSIONES: Record<TipoArchivo, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const TIPOS_DE_EVIDENCIA = Object.keys(EXTENSIONES) as TipoArchivo[];

/** El almacén de evidencias, sin lo que contesta en sus errores (T1-558); 503 si la API no lo tiene configurado. */
export function almacenDeEvidencias(deps: DependenciasDeSucesos): Almacen {
  if (!deps.almacen) {
    throw new ErrorDeDominio({
      codigo: "almacen-no-configurado",
      titulo: "El almacén de evidencias no está disponible",
      estado: 503,
      detalle: "La API no tiene configurado el almacén de archivos con bloqueo de objetos",
    });
  }
  return sinLoQueContesta(deps.almacen);
}

const textoONulo = (valor: string | null | undefined) => (typeof valor === "string" && valor.trim()) || null;

const consultaDeEvidencias = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.evidencias_del_suceso as e")
    .select([
      "e.id",
      "e.suceso_id",
      "e.clave",
      "e.version_archivo",
      "e.huella",
      "e.tipo",
      "e.tamano",
      "e.nombre_de_archivo",
      "e.descripcion",
      "e.autor",
      "e.capturada_en",
      "e.origen_de_captura",
      "e.cargada_por",
      "e.cargada_en",
    ]);

type FilaDeEvidencia = Awaited<ReturnType<ReturnType<typeof consultaDeEvidencias>["executeTakeFirstOrThrow"]>>;

const evidenciaDe = (f: FilaDeEvidencia): Evidencia => ({
  id: f.id,
  sucesoId: f.suceso_id,
  clave: f.clave,
  version: f.version_archivo,
  huella: f.huella,
  tipo: f.tipo,
  tamano: Number(f.tamano),
  nombreDeArchivo: f.nombre_de_archivo,
  descripcion: f.descripcion,
  autor: f.autor,
  capturadaEn: iso(f.capturada_en),
  origenDeCaptura: f.origen_de_captura,
  cargadaPor: f.cargada_por,
  cargadaEn: iso(f.cargada_en),
});

const demasiadasCargas = (codigo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo: "Demasiadas cargas de evidencia", estado: 429, detalle });

/**
 * Registra la intención de carga, con el límite de frecuencia y de cantidad del usuario en el suceso (T1-129). El
 * candado de transacción por usuario y suceso serializa dos cargas simultáneas: ninguna cuenta sin ver a la otra.
 */
async function registrarIntencionDeCarga(
  trx: Trx,
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  carga: Insertable<TablasDeSucesos["sucesos.cargas_de_evidencia"]> & { iniciada_en: Date },
) {
  const limites = limitesDe(deps);
  const actor = actorDe(usuario);
  await sql`select pg_advisory_xact_lock(hashtextextended(${`sucesos.cargas-de-evidencia:${carga.suceso_id}:${actor}`}, 0))`.execute(
    trx,
  );
  const desde = new Date(carga.iniciada_en.getTime() - limites.ventanaDeCargasMs);
  const { rows } = await sql<{ total: number; recientes: number }>`
    select count(*)::int as total, (count(*) filter (where iniciada_en > ${desde}))::int as recientes
    from sucesos.cargas_de_evidencia where suceso_id = ${carga.suceso_id} and cargada_por = ${actor}`.execute(trx);
  const { total = 0, recientes = 0 } = rows[0] ?? {};
  if (total >= limites.cargasPorSuceso) {
    throw demasiadasCargas(
      "tope-de-cargas-del-suceso",
      `Ya cargaste ${total} evidencias en este suceso; el tope es ${limites.cargasPorSuceso}`,
    );
  }
  if (recientes >= limites.cargasPorVentana) {
    throw demasiadasCargas(
      "demasiadas-cargas-de-evidencia",
      `Cargaste ${recientes} evidencias en este suceso en los últimos ${Math.round(limites.ventanaDeCargasMs / 60000)} minutos; esperá un rato`,
    );
  }
  await trx.insertInto("sucesos.cargas_de_evidencia").values(carga).execute();
}

/**
 * Bloquea la carga (T1-334) y devuelve su marca, si la tiene: la conciliación (`conciliarCargasDeEvidencia`) la toma
 * con `for update skip locked`, así que no la marca mientras se registra su evidencia. Si ya la marcó (la subida tardó
 * más que la antigüedad mínima de la conciliación), la evidencia no se registra.
 */
async function marcaDeLaCarga(trx: Trx, cargaId: string) {
  const { rows } = await sql<{ estado: EstadoDeConciliacionDeCarga | null; motivo: string | null }>`
    select m.estado, m.motivo
      from sucesos.cargas_de_evidencia c
      left join sucesos.conciliaciones_de_cargas_de_evidencia m on m.carga_id = c.id
     where c.id = ${cargaId}
       for update of c`.execute(trx);
  const fila = rows[0];
  return fila?.estado ? { estado: fila.estado, motivo: fila.motivo } : null;
}

/**
 * La conciliación marcó la carga `fallida` mientras el PUT seguía en curso (vio la clave vacía), y el archivo llegó: la
 * marca pasa a `huerfana` con motivo `subida-tardia` y la versión y la huella guardadas, auditada en la misma
 * transacción (migración 0025). Así el archivo que quedó en el almacén COMPLIANCE no queda con una marca que lo niega.
 */
async function corregirMarcaFallida(
  trx: Trx,
  usuario: Usuario,
  carga: { id: string; sucesoId: string; clave: string; huella: string },
  guardado: { version: string; huella: string },
) {
  const corregida = await trx
    .updateTable("sucesos.conciliaciones_de_cargas_de_evidencia")
    .set({
      estado: "huerfana",
      motivo: "subida-tardia",
      version_encontrada: guardado.version,
      huella_encontrada: guardado.huella,
    })
    .where("carga_id", "=", carga.id)
    .where("estado", "=", "fallida")
    .returning("carga_id")
    .executeTakeFirst();
  if (!corregida) return;
  const encontrado = { version: guardado.version, huella: guardado.huella };
  await auditar<TablasDeSucesos>(trx, {
    actor: actorDe(usuario),
    accion: "marcar-carga-huerfana",
    recurso: recursoDeLaCarga(carga.id),
    antes: { estado: "fallida", motivo: "archivo-ausente" },
    despues: { carga, estado: "huerfana", motivo: "subida-tardia", encontrado },
  });
}

const cargaConciliada = () =>
  new ErrorDeDominio({
    codigo: "carga-conciliada",
    titulo: "La carga de la evidencia ya se concilió",
    estado: 409,
    detalle: "La subida tardó más de lo esperado y la carga ya quedó conciliada; volvé a cargar la evidencia",
  });

/**
 * Carga una evidencia del suceso (técnico 8.3.4): la sube al almacén con una clave nueva y la registra con su huella,
 * su autor y sus horas. Se autoriza antes de subir (nada de archivos de quien no ve el suceso) y otra vez dentro de cada
 * transacción. Antes de subir, valida el archivo (tipo, firma y `tamanoMaximoDeArchivo`) y confirma la intención de
 * carga con su clave, que cuenta para el límite del usuario en el suceso (T1-129). Si la base falla después de subir,
 * la intención queda sin evidencia y el archivo se encuentra como huérfano (`cargasHuerfanas`); nunca se pisa.
 */
export async function registrarEvidencia(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevaEvidencia,
  /** La medida del suceso que prueba (técnico 8.3.5; `registrarEvidenciaDeMedida`, T1-30). */
  opciones: { medidaId?: string } = {},
): Promise<Evidencia> {
  const almacen = almacenDeEvidencias(deps);
  await sucesoAutorizado(deps.db, usuario, "escribir", sucesoId);
  const ahora = ahoraDe(deps);
  const autor = textoONulo(entrada.autor) ?? actorDe(usuario);
  const capturadaEn = new Date(entrada.capturadaEn);
  validarEvidencia({ autor, capturadaEn }, { ahora });
  const { tipo, contenido } = entrada.archivo;
  validarArchivo(
    { tipo, contenido },
    { tamanoMaximo: tamanoMaximoDeArchivoDe(deps), tiposPermitidos: TIPOS_DE_EVIDENCIA },
  );
  const id = nuevoId("evi");
  const clave = `sucesos/${sucesoId}/evidencias/${id}.${EXTENSIONES[tipo as TipoArchivo]}`;
  const huella = huellaSha256(contenido);
  await enTransaccion(deps.db, async (trx) => {
    await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    await registrarIntencionDeCarga(trx, deps, usuario, {
      id,
      suceso_id: sucesoId,
      medida_id: opciones.medidaId ?? null,
      clave,
      tipo,
      tamano: contenido.length,
      huella,
      cargada_por: actorDe(usuario),
      iniciada_en: ahora,
      conservar_hasta: conservarDe(deps),
    });
  });
  const guardado = await almacen.subir({ clave, tipo, contenido });
  const registrada = await enTransaccion(deps.db, async (trx): Promise<Evidencia | null> => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    const marca = await marcaDeLaCarga(trx, id);
    if (marca) {
      // La marca no se contradice con una evidencia: se responde 409 después de confirmar la corrección, si hubo.
      if (marca.estado === "fallida") {
        await corregirMarcaFallida(trx, usuario, { id, sucesoId, clave, huella }, guardado);
      }
      return null;
    }
    await trx
      .insertInto("sucesos.evidencias_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        medida_id: opciones.medidaId ?? null,
        clave: guardado.clave,
        version_archivo: guardado.version,
        huella: guardado.huella,
        tipo: guardado.tipo,
        tamano: guardado.tamano,
        nombre_de_archivo: textoONulo(entrada.nombreDeArchivo),
        descripcion: textoONulo(entrada.descripcion),
        autor,
        capturada_en: capturadaEn,
        origen_de_captura: entrada.origenDeCaptura ?? "declarada",
        cargada_por: actorDe(usuario),
        cargada_en: ahora,
        conservar_hasta: conservarDe(deps),
      })
      .execute();
    const evidencia = evidenciaDe(await consultaDeEvidencias(trx).where("e.id", "=", id).executeTakeFirstOrThrow());
    const { nombreDeArchivo, descripcion, ...sinTextos } = evidencia;
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDeLaEvidencia(id),
      // El nombre y la descripción son texto libre y pueden traer datos personales (Ley 25.326): solo su largo. El autor lo
      // escribe quien carga y su formato no impide un nombre: va reservado (T1-471); `cargadaPor` lo pone el servidor.
      despues: {
        ...auditado("evidencia", sinTextos),
        largoDeNombreDeArchivo: nombreDeArchivo?.length ?? 0,
        largoDeDescripcion: descripcion?.length ?? 0,
      },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.evidenciaRegistrada,
      datos: {
        ...recursoDe(suceso),
        evidenciaId: id,
        huella: evidencia.huella,
        tipo: evidencia.tipo,
        capturadaEn: evidencia.capturadaEn,
        cargadaEn: evidencia.cargadaEn,
      },
    });
    return evidencia;
  });
  if (!registrada) throw cargaConciliada();
  return registrada;
}

/** Una evidencia por su id: carga su suceso y exige el alcance; 404 con el id de la evidencia si no la ve. */
export async function leerEvidencia(deps: DependenciasDeSucesos, usuario: Usuario, evidenciaId: string) {
  const fila = await consultaDeEvidencias(deps.db).where("e.id", "=", evidenciaId).executeTakeFirst();
  if (!fila) throw noEncontrado(EVIDENCIA, evidenciaId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: EVIDENCIA, id: evidenciaId });
  return evidenciaDe(fila);
}

const evidenciasDe = (db: Db | Trx, sucesoId: string) =>
  consultaDeEvidencias(db).where("e.suceso_id", "=", sucesoId).orderBy("e.capturada_en").orderBy("e.id").execute();

const cursorInvalido = (despuesDe: string) =>
  new ErrorDeDominio({
    codigo: "cursor-invalido",
    titulo: "El cursor de la página no es una evidencia de este suceso",
    estado: 400,
    detalle: `despuesDe (${despuesDe.slice(0, 60)}) tiene que ser el id de una evidencia de este suceso`,
  });

/**
 * Las evidencias del suceso, por hora de captura, de a una página (T1-129): `limite` (50 por omisión, hasta 200) y
 * `despuesDe`, el id de la última de la página anterior (400 `cursor-invalido` si no es una evidencia de este suceso).
 * `siguiente` viene solo si hay otra página.
 */
export async function evidenciasDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  pagina: PaginaDeEvidenciasDelSuceso = {},
): Promise<{ sucesoId: string; evidencias: Evidencia[]; siguiente?: string }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const limite = limiteDeListado(pagina.limite);
  let consulta = consultaDeEvidencias(deps.db)
    .where("e.suceso_id", "=", sucesoId)
    .orderBy("e.capturada_en")
    .orderBy("e.id")
    .limit(limite + 1);
  if (pagina.despuesDe) {
    // El cursor es (hora de captura, id) de la última evidencia de la página anterior, del mismo suceso. Uno que no
    // existe o es de otro suceso es un error de quien pide (400), no una página vacía. La hora va como texto, con la
    // precisión que guarda la base: un Date de JS la redondea al milisegundo y, si alguna tuviera microsegundos (la
    // columna los admite), el cursor podría repetir o saltear evidencias.
    const { rows } = await sql<{ capturada_en: string }>`
      select c.capturada_en::text as capturada_en from sucesos.evidencias_del_suceso c
      where c.id = ${pagina.despuesDe} and c.suceso_id = ${sucesoId}`.execute(deps.db);
    const cursor = rows[0];
    if (!cursor) throw cursorInvalido(pagina.despuesDe);
    consulta = consulta.where(
      sql<boolean>`(e.capturada_en, e.id) > (${cursor.capturada_en}::timestamptz, ${pagina.despuesDe}::text)`,
    );
  }
  const filas = await consulta.execute();
  const evidencias = filas.slice(0, limite).map(evidenciaDe);
  const ultima = evidencias.at(-1);
  return { sucesoId, evidencias, ...(filas.length > limite && ultima ? { siguiente: ultima.id } : {}) };
}

/** Las evidencias que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarEvidencias(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeEvidencias = {},
): Promise<{ evidencias: EvidenciaListada[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeEvidencias(deps.db)
    .innerJoin("sucesos.sucesos as s", "s.id", "e.suceso_id")
    .select(["s.numero", "s.linea", "s.ramal"])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("e.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("e.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    evidencias: pagina.map((f) => ({ ...evidenciaDe(f), numero: f.numero, linea: f.linea, ramal: f.ramal })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Las intenciones de carga sin evidencia con su id, iniciadas antes de `iniciadasAntesDe` (una más reciente puede
 * estar subiendo): el archivo pudo llegar al almacén sin registro que lo nombre (T1-129). Para quien concilia (por
 * ejemplo, una tarea del worker): no es una consulta de usuario, no aplica alcance. Por hora de inicio.
 */
export async function cargasHuerfanas(
  deps: DependenciasDeSucesos,
  filtro: { iniciadasAntesDe: Date; limite?: number },
): Promise<CargaHuerfana[]> {
  const filas = await deps.db
    .selectFrom("sucesos.cargas_de_evidencia as c")
    .select(["c.id", "c.suceso_id", "c.clave", "c.tipo", "c.tamano", "c.huella", "c.cargada_por", "c.iniciada_en"])
    .where("c.iniciada_en", "<", filtro.iniciadasAntesDe)
    .where((eb) =>
      eb.not(
        eb.exists(eb.selectFrom("sucesos.evidencias_del_suceso as e").select("e.id").whereRef("e.id", "=", "c.id")),
      ),
    )
    .orderBy("c.iniciada_en")
    .orderBy("c.id")
    .limit(limiteDeListado(filtro.limite))
    .execute();
  return filas.map((f) => ({
    id: f.id,
    sucesoId: f.suceso_id,
    clave: f.clave,
    tipo: f.tipo,
    tamano: Number(f.tamano),
    huella: f.huella,
    cargadaPor: f.cargada_por,
    iniciadaEn: iso(f.iniciada_en),
  }));
}

/**
 * La huella del archivo tal como está hoy en el almacén: null si ya no está; un valor que nunca coincide si el almacén
 * detecta que el contenido no es el que subió.
 */
async function huellaEnElAlmacen(almacen: Almacen, referencia: { clave: string; version: string }) {
  try {
    return huellaSha256((await almacen.leer(referencia)).contenido);
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) return null;
    if (error instanceof ErrorDeDominio && error.codigo === "huella-no-coincide") return "alterado";
    throw error;
  }
}

const verificacionEnCurso = () =>
  new ErrorDeDominio({
    codigo: "verificacion-en-curso",
    titulo: "Ya hay una verificación de este expediente en curso",
    estado: 409,
    detalle: "Esperá a que termine y volvé a pedirla",
  });

const verificacionVencida = () =>
  new ErrorDeDominio({
    codigo: "verificacion-vencida",
    titulo: "La verificación perdió su turno antes de terminar",
    estado: 409,
    detalle: "Tardó más que el vencimiento de su candado y otra verificación pudo empezar: volvé a pedirla",
  });

const demasiadasVerificaciones = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "demasiadas-verificaciones",
    titulo: "Hay demasiadas verificaciones de expedientes en curso",
    estado: 429,
    detalle,
  });

/**
 * Verificaciones en curso en este proceso (T1-129): el tope es `verificacionesSimultaneas` en total y
 * `verificacionesPorUsuario` por actor.
 */
let verificacionesEnCurso = 0;
const verificacionesEnCursoPorActor = new Map<string, number>();

/** Ocupa un cupo del proceso y uno del usuario, o 429 sin ocupar nada; devuelve cómo liberarlos. */
function ocuparCupoDeVerificacion(limites: LimitesDeEvidencias, actor: string): () => void {
  if (verificacionesEnCurso >= limites.verificacionesSimultaneas) {
    throw demasiadasVerificaciones(
      `Este servidor verifica hasta ${limites.verificacionesSimultaneas} expedientes a la vez: volvé a pedirla en unos minutos`,
    );
  }
  const delActor = verificacionesEnCursoPorActor.get(actor) ?? 0;
  if (delActor >= limites.verificacionesPorUsuario) {
    throw demasiadasVerificaciones(
      `Ya tenés ${delActor} verificaciones en curso; el tope por usuario es ${limites.verificacionesPorUsuario}: esperá a que terminen`,
    );
  }
  verificacionesEnCurso++;
  verificacionesEnCursoPorActor.set(actor, delActor + 1);
  return () => {
    verificacionesEnCurso--;
    const quedan = (verificacionesEnCursoPorActor.get(actor) ?? 1) - 1;
    if (quedan > 0) verificacionesEnCursoPorActor.set(actor, quedan);
    else verificacionesEnCursoPorActor.delete(actor);
  };
}

const CANDADO_DE_VERIFICACION = "sucesos.verificaciones_del_expediente";

/**
 * Toma el candado de la verificación del suceso: inserta la fila, o la retoma si la anterior ya venció (una
 * verificación que no la soltó). Si hay otra en curso, 409 sin esperar. Corre en la transacción corta que también lee
 * lo que hay que verificar: si esa transacción falla (por ejemplo, por el tope), el candado no queda tomado.
 */
async function tomarCandado(
  trx: Trx,
  deps: DependenciasDeSucesos,
  sucesoId: string,
  idDeVerificacion: string,
  vencimientoMs: number,
) {
  const { rows } = await sql<{ verificacion: string }>`
    insert into ${sql.table(CANDADO_DE_VERIFICACION)} (suceso_id, verificacion, tomada_en, vence_en, conservar_hasta)
    values (${sucesoId}, ${idDeVerificacion}, now(), now() + ${vencimientoMs} * interval '1 millisecond', ${conservarDe(deps)})
    on conflict (suceso_id) do update
      set verificacion = excluded.verificacion, tomada_en = excluded.tomada_en, vence_en = excluded.vence_en
      where verificaciones_del_expediente.vence_en <= now()
    returning verificacion`.execute(trx);
  if (rows[0]?.verificacion !== idDeVerificacion) throw verificacionEnCurso();
}

/**
 * Renueva el vencimiento del candado, solo si sigue siendo de esta verificación y no venció; si no, 409
 * `verificacion-vencida` (otra pudo retomarlo).
 */
async function renovarCandado(db: Db | Trx, sucesoId: string, idDeVerificacion: string, vencimientoMs: number) {
  const { rows } = await sql<{ verificacion: string }>`
    update ${sql.table(CANDADO_DE_VERIFICACION)}
    set vence_en = now() + ${vencimientoMs} * interval '1 millisecond'
    where suceso_id = ${sucesoId} and verificacion = ${idDeVerificacion} and vence_en > now()
    returning verificacion`.execute(db);
  if (rows.length === 0) throw verificacionVencida();
}

/** Suelta el candado, solo si sigue siendo de esta verificación (si venció y otra lo retomó, no lo toca). */
async function soltarCandado(db: Db | Trx, sucesoId: string, idDeVerificacion: string) {
  await sql`
    update ${sql.table(CANDADO_DE_VERIFICACION)} set vence_en = now()
    where suceso_id = ${sucesoId} and verificacion = ${idDeVerificacion}`.execute(db);
}

const excedeTope = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "verificacion-excede-tope",
    titulo: "El expediente supera lo que lee una verificación",
    estado: 422,
    detalle,
  });

/**
 * El tope de la verificación (T1-129), antes de leer nada del almacén: cuántos archivos hay que leer (evidencias y
 * versiones de documentos con archivo) y cuántos bytes suman. Las evidencias cuentan con el `tamano` guardado de cada
 * una. `versiones_de_documento` no guarda el tamaño de su archivo y el almacén no da el de una versión exacta sin
 * leerla (`consultar` es la última de la clave), así que cada versión con archivo cuenta, como cota conservadora, con
 * `tamanoMaximoDeArchivo`. Lo que acota cada lectura es que `registrarEvidencia` no acepta archivos de más de
 * `tamanoMaximoDeArchivo`.
 */
async function exigirTopeDeVerificacion(
  trx: Trx,
  limites: LimitesDeEvidencias,
  tamanoMaximoDeArchivo: number,
  sucesoId: string,
) {
  const { rows } = await sql<{ evidencias: number; bytes: string; documentos: number }>`
    select (select count(*)::int from sucesos.evidencias_del_suceso where suceso_id = ${sucesoId}) as evidencias,
           (select coalesce(sum(tamano), 0)::text from sucesos.evidencias_del_suceso where suceso_id = ${sucesoId})
             as bytes,
           (select count(*)::int from sucesos.versiones_de_documento
             where suceso_id = ${sucesoId} and archivo_clave is not null) as documentos`.execute(trx);
  const { evidencias = 0, bytes = "0", documentos = 0 } = rows[0] ?? {};
  const archivos = evidencias + documentos;
  if (archivos > limites.archivosPorVerificacion) {
    throw excedeTope(`Tiene ${archivos} archivos; una verificación lee hasta ${limites.archivosPorVerificacion}`);
  }
  const total = BigInt(bytes) + BigInt(documentos) * BigInt(tamanoMaximoDeArchivo);
  if (total > BigInt(limites.bytesPorVerificacion)) {
    throw excedeTope(
      `Sus evidencias suman ${bytes} bytes y sus ${documentos} documentos con archivo cuentan hasta ` +
        `${tamanoMaximoDeArchivo} cada uno (${total}); una verificación lee hasta ${limites.bytesPorVerificacion}`,
    );
  }
}

/** Cuántos ids de lo que no está íntegro se enumeran, como mucho, en la auditoría de una verificación. */
const NO_INTEGRAS_EN_AUDITORIA = 1000;

type NoIntegra = { id: string; version?: number; estado: EstadoDeIntegridad };

/**
 * Lo que la auditoría de la verificación guarda (REQ-SUC-010): cantidades, el conteo de no íntegros por estado y los
 * ids de los primeros no íntegros, nunca el contenido de un documento ni su huella. Lo íntegro no se enumera, así el
 * registro no crece con el expediente. Si los no íntegros no entran en `LIMITES_DE_AUDITORIA.bytes` (o pasan
 * `NO_INTEGRAS_EN_AUDITORIA`), se enumeran los primeros que entran y `noIntegrasTruncada` lo dice: la auditoría queda
 * siempre, justo cuando el expediente está comprometido.
 */
function resumenDeVerificacion(
  integro: boolean,
  evidencias: VerificacionDelExpediente["evidencias"],
  documentos: VerificacionDelExpediente["documentos"],
) {
  const noIntegras: NoIntegra[] = [
    ...evidencias.filter((e) => e.estado !== "integra").map(({ id, estado }) => ({ id, estado })),
    ...documentos
      .filter((d) => d.estado !== "integra")
      .map(({ documentoId, version, estado }) => ({ id: documentoId, version, estado })),
  ];
  const noIntegrasPorEstado: Partial<Record<EstadoDeIntegridad, number>> = {};
  for (const { estado } of noIntegras) noIntegrasPorEstado[estado] = (noIntegrasPorEstado[estado] ?? 0) + 1;
  const resumen = (cuantas: number) => ({
    integro,
    evidencias: evidencias.length,
    versiones: documentos.length,
    cantidadDeNoIntegras: noIntegras.length,
    noIntegrasPorEstado,
    noIntegrasTruncada: cuantas < noIntegras.length,
    noIntegras: noIntegras.slice(0, cuantas),
  });
  // Margen para lo que no son los ids (conteos, claves): la auditoría rechaza lo que pasa el límite.
  const presupuesto = LIMITES_DE_AUDITORIA.bytes - 4096;
  let cuantas = Math.min(noIntegras.length, NO_INTEGRAS_EN_AUDITORIA);
  // Red de seguridad, hoy inalcanzable: los ids tienen largo fijo (prefijo + uuid, por el check de la base), así que la
  // entrada más larga (`{"id":"doc_…","version":2147483647,"estado":"alterada"}`, unos 90 bytes) por
  // NO_INTEGRAS_EN_AUDITORIA da unos 90 KB, debajo del presupuesto (~124 KB). Achica la lista a la mitad hasta que entre
  // si mañana crece el largo de los ids, cambia lo que se enumera de cada no íntegro o baja el límite de la auditoría.
  while (cuantas > 0 && Buffer.byteLength(JSON.stringify(resumen(cuantas))) > presupuesto) {
    cuantas = Math.floor(cuantas / 2);
  }
  return resumen(cuantas);
}

/**
 * REQ-SUC-010: verifica el expediente del suceso. Recalcula la huella de cada evidencia con el archivo del almacén y la
 * de cada versión de los documentos con su contenido (y la compara también con la que guardó cada firma), y deja en la
 * auditoría el resultado con ids y estados. La pueden pedir todos los que leen el suceso, también la CNRT.
 *
 * Acotada (T1-129), sin retener una conexión del pool mientras lee el almacén (hasta `archivosPorVerificacion`
 * archivos y `bytesPorVerificacion` bytes):
 *   1. Tope por proceso y por usuario: si ya hay `verificacionesSimultaneas` en curso, o `verificacionesPorUsuario` del
 *      mismo usuario, 429 `demasiadas-verificaciones` sin tocar nada.
 *   2. Transacción corta: toma el candado del suceso (fila de `verificaciones_del_expediente` con vencimiento; 409
 *      `verificacion-en-curso` si hay otra), controla el tope de archivos y de bytes (422) y lee las evidencias, las
 *      versiones y las firmas. Confirma y suelta la conexión.
 *   3. Fuera de toda transacción: lee el almacén de a un archivo; de cada uno queda solo la huella. Antes de leer un
 *      archivo, si pasó un tercio del vencimiento desde la última renovación, renueva el candado (409
 *      `verificacion-vencida` si ya no es suyo).
 *   4. Transacción corta: bloquea la fila del candado y comprueba que siga siendo de esta verificación y sin vencer; si
 *      no, 409 `verificacion-vencida` sin auditar (lo conservador: no queda un resultado de una verificación que ya no
 *      tenía el turno, y quien la pidió la repite). Si sigue siendo suya, audita el resultado (resumido si no entra) y
 *      suelta el candado. Si algo falla antes, el candado se suelta igual, solo si sigue siendo suyo (y si el proceso
 *      se cae, vence solo).
 */
export async function verificarExpediente(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
): Promise<VerificacionDelExpediente> {
  const almacen = almacenDeEvidencias(deps);
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const limites = limitesDe(deps);
  const liberarCupo = ocuparCupoDeVerificacion(limites, actorDe(usuario));
  const idDeVerificacion: string = nuevoId("ver");
  let tomado = false;
  try {
    const { evidenciasALeer, versiones, firmas } = await enTransaccion(deps.db, async (trx) => {
      await tomarCandado(trx, deps, sucesoId, idDeVerificacion, limites.vencimientoDeVerificacionMs);
      await exigirTopeDeVerificacion(trx, limites, tamanoMaximoDeArchivoDe(deps), sucesoId);
      const evidenciasALeer = await evidenciasDe(trx, sucesoId);
      const versiones = await trx
        .selectFrom("sucesos.versiones_de_documento as v")
        .innerJoin("sucesos.documentos_del_suceso as d", "d.id", "v.documento_id")
        .select([
          "v.id",
          "v.documento_id",
          "d.tipo",
          "v.numero",
          "v.contenido",
          "v.huella",
          "v.archivo_clave",
          "v.archivo_version",
        ])
        .where("v.suceso_id", "=", sucesoId)
        .orderBy("d.registrado_en")
        .orderBy("d.id")
        .orderBy("v.numero")
        .execute();
      const firmas = await trx
        .selectFrom("sucesos.firmas_de_documento")
        .select(["version_id", "huella"])
        .where("suceso_id", "=", sucesoId)
        .execute();
      return { evidenciasALeer, versiones, firmas };
    });
    tomado = true;

    // Fuera de toda transacción: ninguna conexión espera al almacén. Cada lectura renueva antes el candado si hace
    // falta, para que una verificación larga no lo pierda.
    let renovadoEn = Date.now();
    const leer = async (referencia: { clave: string; version: string }) => {
      if (Date.now() - renovadoEn >= limites.vencimientoDeVerificacionMs / 3) {
        await renovarCandado(deps.db, sucesoId, idDeVerificacion, limites.vencimientoDeVerificacionMs);
        renovadoEn = Date.now();
      }
      return huellaEnElAlmacen(almacen, referencia);
    };
    const evidencias: VerificacionDelExpediente["evidencias"] = [];
    for (const e of evidenciasALeer) {
      const recalculada = await leer({ clave: e.clave, version: e.version_archivo });
      evidencias.push({ id: e.id, huella: e.huella, estado: estadoDeIntegridad(e.huella, recalculada) });
    }
    const documentos: VerificacionDelExpediente["documentos"] = [];
    for (const v of versiones) {
      // La huella de la versión es la del archivo, si lo tiene, o la del contenido.
      const recalculada =
        v.archivo_clave && v.archivo_version
          ? await leer({ clave: v.archivo_clave, version: v.archivo_version })
          : huellaDe(v.contenido as Record<string, string>);
      const firmasIntegras = firmas.filter((f) => f.version_id === v.id).every((f) => f.huella === v.huella);
      const estado = estadoDeIntegridad(v.huella, recalculada);
      documentos.push({
        documentoId: v.documento_id,
        tipo: v.tipo,
        version: v.numero,
        estado: estado === "integra" && !firmasIntegras ? "alterada" : estado,
      });
    }

    const ahora = ahoraDe(deps);
    const integro = [...evidencias, ...documentos].every((r) => r.estado === "integra");
    await enTransaccion(deps.db, async (trx) => {
      // El candado tiene que seguir siendo de esta verificación: si venció (y otra pudo retomarlo), no se audita.
      const { rows } = await sql<{ verificacion: string }>`
        select verificacion from ${sql.table(CANDADO_DE_VERIFICACION)}
        where suceso_id = ${sucesoId} and verificacion = ${idDeVerificacion} and vence_en > now()
        for update`.execute(trx);
      if (rows.length === 0) throw verificacionVencida();
      await auditar<TablasDeSucesos>(trx, {
        actor: actorDe(usuario),
        accion: "verificar-integridad",
        recurso: `sucesos.suceso/${sucesoId}`,
        despues: resumenDeVerificacion(integro, evidencias, documentos),
      });
      await soltarCandado(trx, sucesoId, idDeVerificacion);
    });
    tomado = false;
    return { sucesoId, verificadaEn: iso(ahora), integro, evidencias, documentos };
  } finally {
    liberarCupo();
    // Falló después de tomar el candado (el almacén, la auditoría): se suelta para no esperar el vencimiento.
    if (tomado) await soltarCandado(deps.db, sucesoId, idDeVerificacion).catch(() => {});
  }
}
