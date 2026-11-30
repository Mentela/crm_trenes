// Piezas que comparten los casos de uso de la línea de base: dependencias, ubicación en la red, subida de fotos,
// filtro de alcance en SQL y lectura de las fotos de un registro.
import type { Almacen } from "@crm/archivos";
import { type Kysely, sql, type Transaction } from "@crm/db";
import { type Alcance, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, nuevoId, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { Calendario } from "@crm/plazos";
import { type Conexion, type Coordenadas, kmACoordenada, ramalSinEje } from "@crm/red";
import type { FotoPublicada, OrigenDeCaptura } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import type { Captura, DatosDelDispositivo } from "../dominio/captura.ts";
import { TIPOS_DE_DOCUMENTO } from "../dominio/documentos.ts";
import { type Concesion, fechaArgentina } from "../dominio/lineaDeBase.ts";
import { CALENDARIO_ADMINISTRATIVO_POR_DEFECTO } from "../dominio/pasivosDetectados.ts";

export type Db = Kysely<TablasDeAmbiente>;
export type Trx = Transaction<TablasDeAmbiente>;

export type DependenciasDeLineaDeBase = {
  db: Db;
  /** Almacén con bloqueo de objetos donde quedan las fotos (`crearAlmacen` de @crm/archivos). */
  almacen: Almacen;
  /** TdP y fin de la concesión, de la configuración de la app. */
  concesion: Concesion;
  /** Hora actual (`relojDelSistema` de @crm/nucleo si no se pasa): fija en los tests. */
  reloj?: Reloj;
  /**
   * Tolerancia en km para proponer las coincidencias de un pasivo detectado con la línea de base aprobada (REQ-AMB-006);
   * 0,1 km si no se pasa. Interpretación: validar con el asesor.
   */
  toleranciaDeCoincidenciaKm?: number;
  /**
   * Plazo en días corridos para responder un reclamo de la comunidad (REQ-AMB-012), de 1 a 365; 15 si no se pasa
   * (`PLAZO_DE_RESPUESTA_POR_DEFECTO_DIAS`). Cada reclamo guarda el que regía al recibirlo. Interpretación: validar con
   * el asesor.
   */
  plazoDeRespuestaDeReclamosDias?: number;
  /**
   * Calendario de hábiles administrativos (`calendarioAdministrativo` de @crm/plazos, con los feriados puente y asuetos
   * cargados por año) para los relojes en días hábiles: el aviso del preexistente no conocido (REQ-AMB-007) y los
   * pedidos de la AC (REQ-AMB-017). Si no se pasa, solo los feriados nacionales.
   */
  calendarioAdministrativo?: Calendario;
};

/** El calendario de hábiles administrativos de las dependencias, o el de los feriados nacionales. */
export const calendarioDe = (deps: DependenciasDeLineaDeBase): Calendario =>
  deps.calendarioAdministrativo ?? CALENDARIO_ADMINISTRATIVO_POR_DEFECTO;

/** Una foto tal como llega al caso de uso: su contenido y lo que mandó el dispositivo que la tomó. */
export type FotoNueva = { tipo: string; contenido: Uint8Array; dispositivo?: DatosDelDispositivo | undefined };

export type Foto = {
  id: string;
  clave: string;
  /** Versión del objeto en el almacén: con la clave, identifica el contenido exacto. */
  version: string;
  huella: string;
  tipo: string;
  tamano: number;
  tomadaEn: string;
  posicion: { lat: number; lon: number };
  origenFecha: OrigenDeCaptura;
  origenPosicion: OrigenDeCaptura;
};

export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

/** Lo que se publica de cada foto (sin el contenido). */
export const fotoPublicada = (foto: Foto): FotoPublicada => ({
  fotoId: foto.id,
  huella: foto.huella,
  tomadaEn: foto.tomadaEn,
  origenFecha: foto.origenFecha,
});

/**
 * Comprueba que el ramal es de la línea y que el km cae en su eje a la fecha, y devuelve las coordenadas en WGS84 y
 * en la faja de POSGAR 07 que corresponde (`plataforma/red`, T1-01). Sin eje a la fecha no hay coordenadas POSGAR 07
 * y el registro no entra (REQ-AMB-001).
 */
export async function ubicarEnRed(
  db: Conexion,
  ubicacion: { linea: string; ramal: string; km: number; fecha: string; campo?: string },
): Promise<Coordenadas> {
  const { linea, ramal, km, fecha, campo = "km" } = ubicacion;
  const { rows } = await sql<{ linea: string }>`select linea from red.ramales where id = ${ramal}`.execute(db);
  if (rows[0]?.linea !== linea) {
    throw new ErrorDeDominio({
      codigo: "ramal-fuera-de-la-linea",
      titulo: "El ramal no es de esa línea",
      estado: 422,
      detalle: `El ramal ${ramal} no está en la línea ${linea} de la red`,
      errores: [{ campo: "ramal", mensaje: "Ramal de la línea indicada" }],
    });
  }
  const resultado = await kmACoordenada(db, { ramal, km, fecha }).catch((error: unknown) => {
    // El km fuera del eje se informa en el campo que lo trajo (km, kmInicio o kmFin).
    if (error instanceof ErrorDeDominio && error.codigo === "km-fuera-del-ramal") {
      throw new ErrorDeDominio({
        codigo: error.codigo,
        titulo: error.titulo,
        estado: error.estado,
        detalle: error.message,
        errores: [{ campo, mensaje: "Km dentro del eje del ramal" }],
      });
    }
    throw error;
  });
  if (resultado.sinEje) throw ramalSinEje(ramal, fecha);
  const { wgs84, posgar07 } = resultado;
  return { wgs84, posgar07 };
}

/** Coordenadas para mostrar al leer: si la red ya no permite derivarlas, `null` en lugar de fallar la lectura. */
export async function coordenadasAlLeer(db: Conexion, consulta: { ramal: string; km: number; fecha: string }) {
  try {
    const resultado = await kmACoordenada(db, consulta);
    return resultado.sinEje ? null : { wgs84: resultado.wgs84, posgar07: resultado.posgar07 };
  } catch (error) {
    if (error instanceof ErrorDeDominio) return null;
    throw error;
  }
}

const EXTENSIONES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };

/**
 * Sube las fotos al almacén antes de abrir la transacción (nada de llamadas a terceros adentro). Cada clave es única
 * y el almacén la bloquea en modo compliance: si la transacción falla, las fotos quedan sin registro que las nombre,
 * pero nunca se pisan.
 */
export async function subirFotos(
  almacen: Almacen,
  carpeta: string,
  fotos: readonly FotoNueva[],
  capturas: readonly Captura[],
): Promise<Foto[]> {
  const subidas: Foto[] = [];
  for (const [i, foto] of fotos.entries()) {
    const captura = capturas[i] as Captura;
    const id = nuevoId("fot");
    const guardado = await almacen.subir({
      clave: `ambiente/linea-de-base/${carpeta}/${id}.${EXTENSIONES[foto.tipo] ?? "bin"}`,
      tipo: foto.tipo,
      contenido: foto.contenido,
    });
    subidas.push({
      id,
      clave: guardado.clave,
      version: guardado.version,
      huella: guardado.huella,
      tipo: guardado.tipo,
      tamano: guardado.tamano,
      tomadaEn: captura.tomadaEn.toISOString(),
      posicion: captura.posicion,
      origenFecha: captura.origenFecha,
      origenPosicion: captura.origenPosicion,
    });
  }
  return subidas;
}

export async function insertarFotos(
  trx: Trx,
  fotos: readonly Foto[],
  registro: { empresaId: string; puntoId?: string; pasivoId?: string; conservarHasta: string },
) {
  if (fotos.length === 0) return;
  await trx
    .insertInto("ambiente.fotos_linea_base")
    .values(
      fotos.map((f) => ({
        id: f.id,
        empresa_id: registro.empresaId,
        punto_id: registro.puntoId ?? null,
        pasivo_id: registro.pasivoId ?? null,
        clave: f.clave,
        version_archivo: f.version,
        huella: f.huella,
        tipo: f.tipo,
        tamano: f.tamano,
        tomada_en: f.tomadaEn,
        lat: f.posicion.lat,
        lon: f.posicion.lon,
        origen_fecha: f.origenFecha,
        origen_posicion: f.origenPosicion,
        conservar_hasta: registro.conservarHasta,
      })),
    )
    .execute();
}

/** Fotos de un punto o de un pasivo, en el orden en que se cargaron. */
export async function fotosDe(db: Db | Trx, de: { puntoId: string } | { pasivoId: string }): Promise<Foto[]> {
  const filas = await db
    .selectFrom("ambiente.fotos_linea_base")
    .selectAll()
    .where("puntoId" in de ? "punto_id" : "pasivo_id", "=", "puntoId" in de ? de.puntoId : de.pasivoId)
    .orderBy("subida_en")
    .orderBy("id")
    .execute();
  return filas.map((f) => ({
    id: f.id,
    clave: f.clave,
    version: f.version_archivo,
    huella: f.huella,
    tipo: f.tipo,
    tamano: f.tamano,
    tomadaEn: new Date(f.tomada_en).toISOString(),
    posicion: { lat: f.lat, lon: f.lon },
    origenFecha: f.origen_fecha,
    origenPosicion: f.origen_posicion,
  }));
}

/**
 * Condición SQL del alcance del usuario (empresa, línea y ramal; contrato 7.2.10.2), para filtrar un listado en la
 * consulta y no después. Una dimensión restringida a una lista vacía no deja ver nada.
 */
export function condicionDeAlcance(
  alcance: Alcance,
  alias: string,
  opciones: { sinRamal?: boolean; sinLinea?: boolean } = {},
) {
  const partes = (
    [
      [alcance.empresas, "empresa_id"],
      [alcance.lineas, "linea"],
      [alcance.ramales, "ramal"],
    ] as const
  ).flatMap(([ambito, columna]) => {
    if (ambito === SIN_RESTRICCION) return [];
    // Un registro de toda la línea (sin ramal) no lo ve quien está restringido a algunos ramales, como en `exigir`.
    if (columna === "ramal" && (opciones.sinRamal || opciones.sinLinea)) return [sql<boolean>`false`];
    // Lo mismo con un registro de toda la empresa (sin línea) para quien está restringido a algunas líneas.
    if (columna === "linea" && opciones.sinLinea) return [sql<boolean>`false`];
    return [sql<boolean>`${sql.ref(`${alias}.${columna}`)} = any(${[...ambito]}::text[])`];
  });
  return partes.length ? sql<boolean>`(${sql.join(partes, sql` and `)})` : sql<boolean>`true`;
}

/** Alcance para leer un listado, o 403 si ningún rol lo permite (el permiso de la ruta ya lo frena antes). */
export function alcanceDeLectura(filtro: Alcance | null): Alcance {
  if (!filtro) throw prohibido();
  return filtro;
}

/** Límite de un listado: 50 por omisión, hasta 200. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

export const versionCambiada = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "El recurso cambió o ya existe",
    estado: 409,
    detalle: "Otra persona lo cambió mientras lo editabas: volvé a cargarlo",
  });

/** Columnas `date` leídas como texto `AAAA-MM-DD`, sin pasar por la zona horaria del proceso. */
export const comoTexto = (alias: string, columna: "relevado_el" | "conservar_hasta") =>
  sql<string>`${sql.ref(`${alias}.${columna}`)}::text`.as(columna);

/** Cambios de un registro: los campos cuyo valor nuevo difiere del anterior. */
export const camposCambiados = <T extends Record<string, unknown>>(antes: T, despues: T): string[] =>
  Object.keys(despues).filter((campo) => antes[campo] !== despues[campo]);

/** Un documento de respaldo tal como llega al caso de uso (PDF o imagen). */
export type DocumentoNuevo = { tipo: string; contenido: Uint8Array };

/** El archivo de respaldo guardado: clave y versión en el almacén, huella SHA-256, tipo y tamaño. */
export type Documento = { clave: string; version: string; huella: string; tipo: string; tamano: number };

const EXTENSIONES_DE_DOCUMENTO: Record<string, string> = { "application/pdf": "pdf", ...EXTENSIONES };

/**
 * Sube el documento de respaldo al almacén antes de abrir la transacción, con una clave única que el almacén bloquea
 * en modo compliance. El almacén rechaza un tipo no permitido o un contenido que no coincide con el tipo (415).
 */
export async function subirDocumento(almacen: Almacen, carpeta: string, documento: DocumentoNuevo): Promise<Documento> {
  if (!(TIPOS_DE_DOCUMENTO as readonly string[]).includes(documento.tipo)) {
    throw new ErrorDeDominio({
      codigo: "tipo-no-permitido",
      titulo: "Tipo de documento no permitido",
      estado: 415,
      detalle: `El tipo ${documento.tipo} no está permitido`,
      errores: [{ campo: "documento.tipo", mensaje: `Uno de: ${TIPOS_DE_DOCUMENTO.join(", ")}` }],
    });
  }
  const guardado = await almacen.subir({
    clave: `ambiente/documentos/${carpeta}.${EXTENSIONES_DE_DOCUMENTO[documento.tipo]}`,
    tipo: documento.tipo,
    contenido: documento.contenido,
  });
  return {
    clave: guardado.clave,
    version: guardado.version,
    huella: guardado.huella,
    tipo: guardado.tipo,
    tamano: guardado.tamano,
  };
}

/** Columnas del documento de respaldo para el INSERT. */
export const columnasDeDocumento = (documento: Documento) => ({
  documento_clave: documento.clave,
  documento_version: documento.version,
  documento_huella: documento.huella,
  documento_tipo: documento.tipo,
  documento_tamano: documento.tamano,
});

/** El documento de respaldo de una fila. */
export const documentoDe = (fila: {
  documento_clave: string;
  documento_version: string;
  documento_huella: string;
  documento_tipo: string;
  documento_tamano: string | number;
}): Documento => ({
  clave: fila.documento_clave,
  version: fila.documento_version,
  huella: fila.documento_huella,
  tipo: fila.documento_tipo,
  tamano: Number(fila.documento_tamano),
});

/** Fecha argentina de hoy, para las reglas de vigencia. */
export const hoyEnArgentina = (reloj: Reloj | undefined) => fechaArgentina((reloj ?? relojDelSistema).ahora());

/** Una columna `date` (o `date` nullable) leída como texto `AAAA-MM-DD`. */
export const fechaComoTexto = <C extends string>(alias: string, columna: C) =>
  sql<string>`${sql.ref(`${alias}.${columna}`)}::text`.as(columna);

/**
 * Comprueba que la línea existe en la red y, si hay ramal, que es de esa línea. Sin km: los documentos se ubican por
 * línea y ramal (la obra o instalación, por su descripción).
 */
export async function verificarLineaYRamal(
  db: Conexion,
  ubicacion: { linea: string | null; ramal: string | null; campos?: { linea: string; ramal: string } },
): Promise<void> {
  const { linea, ramal } = ubicacion;
  const campos = ubicacion.campos ?? { linea: "linea", ramal: "ramal" };
  if (linea === null) return;
  if (ramal === null) {
    const { rows } = await sql<{ codigo: string }>`select codigo from red.lineas where codigo = ${linea}`.execute(db);
    if (rows.length > 0) return;
    throw new ErrorDeDominio({
      codigo: "linea-inexistente",
      titulo: "La línea no existe",
      estado: 422,
      detalle: `La línea ${linea} no está en la red`,
      errores: [{ campo: campos.linea, mensaje: "Línea de la red" }],
    });
  }
  const { rows } = await sql<{ linea: string }>`select linea from red.ramales where id = ${ramal}`.execute(db);
  if (rows[0]?.linea === linea) return;
  throw new ErrorDeDominio({
    codigo: "ramal-fuera-de-la-linea",
    titulo: "El ramal no es de esa línea",
    estado: 422,
    detalle: `El ramal ${ramal} no está en la línea ${linea} de la red`,
    errores: [{ campo: campos.ramal, mensaje: "Ramal de la línea indicada" }],
  });
}
