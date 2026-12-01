// Exportaciones del módulo en formato abierto con las huellas verificables de @crm/db (T1-56): cada tabla del esquema
// `sucesos` sale en un CSV o JSON y `manifiesto.json` lista la huella SHA-256 de cada archivo, que
// `verificarExportacion` recalcula.
//
// - Del módulo completo (REQ-SUC-016; técnico 8.4.1.1; contrato 7.6.5.2 y 24.3.3): sucesos, expedientes, evidencias
//   y registros emitidos con su fecha de conservación, de lo que está en el alcance de quien la pide, sin datos
//   personales reservados (opción por omisión de T1-56).
// - Del expediente de un suceso para la JST u otra autoridad (REQ-SUC-017; técnico 8.4.2; contrato 7.6.4.2): sus
//   documentos, evidencias con huella, comunicaciones y lo demás que cuelga de él, más el historial de auditoría del
//   suceso y de cada cosa suya. Los datos reservados (Ley 25.326) salen solo con el rol `datos_reservados` (T1-86) y
//   siempre con la autoridad y el motivo del pedido, que quedan en la auditoría.
//
// Alcance (contrato 7.2.10.2): cada tabla se filtra en SQL con `condicionDeAlcance` de @crm/db armada con
// `filtroDeAlcance` del usuario, sobre sus columnas o, en las tablas hijas, sobre el suceso al que llegan por su
// `suceso_id`. Una tabla nueva sin filtro hace fallar la exportación: quien la agrega, agrega su filtro acá. Cada
// exportación queda auditada después de escribir los archivos.
//
// Contenido de los documentos (REQ-SUC-016 y REQ-SUC-017): `versiones_de_documento.contenido` está marcada
// `reservado` en su migración para toda la columna (la exportación de @crm/db no distingue filas), así que sin el rol de
// datos reservados la tabla sale sin él. Por eso cada exportación escribe además `contenidos_de_documentos.json`, en
// la misma foto, con el contenido de las versiones que el filtro de `versiones_de_documento` deja pasar (las de los
// documentos no reservados; con el rol, todas), y su huella va en la respuesta y en la auditoría.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import {
  type CondicionDeAlcance,
  condicionDeAlcance,
  enTransaccion,
  exportarEsquema,
  type FiltroDeTabla,
  type FormatoDeExportacion,
  type Manifiesto,
  sql,
} from "@crm/db";
import { type Alcance, filtroDeAlcance, rolPermite, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { historialExportable, type RegistroDelHistorial } from "../dominio/exportacion.ts";
import { actorDe, type Trx } from "./comun.ts";
import { sucesoAutorizado } from "./delSuceso.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

export const RECURSO_DE_EXPORTACION = "sucesos.exportacion";

/** Archivo del historial de auditoría en la exportación del expediente. */
export const ARCHIVO_DEL_HISTORIAL = "historial_de_auditoria.json";

/** Archivo con el contenido de las versiones de los documentos que salen en la exportación. */
export const ARCHIVO_DE_CONTENIDOS = "contenidos_de_documentos.json";

/**
 * Tablas que cuelgan de un suceso (todas guardan su `suceso_id`) y el recurso con el que se auditan sus filas
 * (`sucesos.<recurso>/<id>`), o `null` si sus cambios se auditan en otro recurso del mismo suceso.
 */
const HIJAS_DEL_SUCESO: Record<string, string | null> = {
  alertas_de_medida: "alerta-de-medida",
  alertas_de_reloj_del_suceso: "alerta-de-reloj",
  arrollamientos_del_suceso: "arrollamiento",
  avisos_del_suceso: "aviso",
  bienes_afectados_del_dano: null,
  cierres_de_cruce_del_suceso: "cierre-de-cruce",
  comunicaciones_del_suceso: "comunicacion",
  costos_del_dano: null,
  danos_de_terceros: "dano-de-terceros",
  demandas_del_suceso: "demanda",
  descargos_de_pedido: "descargo",
  descargos_reservados: null,
  documentos_del_suceso: "documento",
  evidencias_del_suceso: "evidencia",
  expedientes_del_suceso: "expediente",
  informes_de_investigacion: "informe-de-investigacion",
  medidas_del_suceso: "medida",
  normalizaciones_del_suceso: "normalizacion",
  ordenes_de_paso_del_suceso: "orden-de-paso",
  pedidos_de_informe: "pedido-de-informe",
  pedidos_de_informe_reservados: null,
  personas_del_suceso: "persona",
  relojes_del_suceso: null,
  validaciones_de_difusion: "validacion-de-difusion",
  vinculos_con_convenio: "vinculo-con-convenio",
  // Las versiones y las firmas de un documento reservado tienen su propio filtro (abajo).
  versiones_de_documento: null,
  firmas_de_documento: "firma",
};

/** Registros de una línea con ramal (contactos, recursos de auxilio y simulacros del PRE). */
const CON_RAMAL = ["contactos_de_emergencia", "recursos_de_auxilio", "simulacros_del_pre"] as const;

/** Registros de toda una línea (sin ramal): un usuario restringido a algunos ramales no los ve, como en la lectura. */
const DE_LINEA = [
  "alertas_de_remision",
  "avisos_del_pre",
  "cambios_significativos_del_pre",
  "capacitaciones_del_pre",
  "coordinaciones_del_pre",
  "envios_a_la_cnrt",
  "personal_del_pre",
  "versiones_del_pre",
] as const;

const NADA: CondicionDeAlcance = condicionDeAlcance(null, {});

/**
 * El filtro de cada tabla del esquema para el alcance del usuario. Con `sucesoId`, solo lo de ese suceso (lo de la
 * línea queda fuera). Sin `incluirReservados`, las versiones y las firmas de los documentos reservados (informe /03
 * y denuncia) no salen: su huella es la de un contenido con datos personales.
 */
export function filtrosDeSucesos(
  alcance: Alcance,
  opciones: { sucesoId?: string; incluirReservados?: boolean } = {},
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
  const camino = [{ tabla: "sucesos", columna: "suceso_id" }] as const;
  return {
    sucesos: { condicion: raiz },
    ...Object.fromEntries(Object.keys(HIJAS_DEL_SUCESO).map((t) => [t, { condicion: raiz, camino }])),
    versiones_de_documento: { condicion: versiones },
    firmas_de_documento: { condicion: firmas },
    ...Object.fromEntries(CON_RAMAL.map((t) => [t, { condicion: conRamal }])),
    ...Object.fromEntries(DE_LINEA.map((t) => [t, { condicion: deLinea }])),
  };
}

function alcanceDeLectura(usuario: Usuario): Alcance {
  const alcance = filtroDeAlcance(usuario, "leer");
  if (!alcance) throw prohibido();
  return alcance;
}

const resumen = (manifiesto: Manifiesto) => ({
  incluyeReservados: manifiesto.incluyeReservados,
  excluidos: manifiesto.excluidos,
  tablas: manifiesto.tablas.map(({ tabla, filas, huella }) => ({ tabla, filas, huella })),
});

/** El contenido de las versiones de documento exportadas: el archivo, cuántas versiones lleva y su huella SHA-256. */
export type ContenidosExportados = { archivo: string; versiones: number; huella: string };

/**
 * Escribe `contenidos_de_documentos.json` con el contenido de las versiones que deja pasar `filtro` (el de
 * `versiones_de_documento` de `filtrosDeSucesos`: alcance, suceso y documentos reservados), en orden estable.
 */
async function escribirContenidos(
  trx: Trx,
  destino: string,
  filtro: FiltroDeTabla | undefined,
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
    contenido: v.contenido,
  }));
  const contenido = `${JSON.stringify(versiones, null, 2)}\n`;
  await writeFile(path.join(destino, ARCHIVO_DE_CONTENIDOS), contenido, "utf8");
  return {
    archivo: ARCHIVO_DE_CONTENIDOS,
    versiones: versiones.length,
    huella: createHash("sha256").update(contenido, "utf8").digest("hex"),
  };
}

/** Una sola foto de la base para todo lo que se exporta. */
const enFoto = <T>(deps: DependenciasDeSucesos, trabajo: (trx: Trx) => Promise<T>) =>
  deps.db.transaction().setIsolationLevel("repeatable read").setAccessMode("read only").execute(trabajo);

export type ExportacionDelModulo = { manifiesto: Manifiesto; contenidos: ContenidosExportados };

/**
 * Exporta todo el módulo que el usuario puede ver a la carpeta `destino`: un archivo por tabla y `manifiesto.json`
 * con sus huellas, más `contenidos_de_documentos.json` con el de los documentos no reservados. Sin datos personales
 * reservados. Queda auditada con el alcance, el formato y cada huella.
 */
export async function exportarSucesos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  opciones: { destino: string; formato?: FormatoDeExportacion },
): Promise<ExportacionDelModulo> {
  const alcance = alcanceDeLectura(usuario);
  const formato = opciones.formato ?? "csv";
  const filtros = filtrosDeSucesos(alcance);
  const { manifiesto, contenidos } = await enFoto(deps, async (trx) => {
    const manifiesto = await exportarEsquema(trx, { esquema: "sucesos", destino: opciones.destino, formato, filtros });
    const contenidos = await escribirContenidos(trx, opciones.destino, filtros.versiones_de_documento);
    return { manifiesto, contenidos };
  });
  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "exportar",
      recurso: RECURSO_DE_EXPORTACION,
      despues: { alcance, formato, ...resumen(manifiesto), contenidos },
    }),
  );
  return { manifiesto, contenidos };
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

export type HistorialExportado = { archivo: string; registros: number; huella: string };

export type ExportacionDelExpediente = {
  manifiesto: Manifiesto;
  historial: HistorialExportado;
  contenidos: ContenidosExportados;
};

function validarPedido(pedido: PedidoDeAutoridad) {
  const errores = (["autoridad", "motivo"] as const)
    .filter((campo) => pedido[campo].trim() === "")
    .map((campo) => ({ campo, mensaje: "Es obligatorio: queda registrado en la auditoría de la exportación" }));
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
  if (!tieneRol(usuario, "datos_reservados") || !rolPermite(usuario, "leer")) {
    throw prohibido("Exportar los datos personales reservados exige el rol de datos reservados (Ley 25.326)");
  }
}

/** Los recursos de auditoría del suceso y de cada cosa suya, armados en SQL desde sus tablas. */
function recursosDelSuceso(sucesoId: string) {
  const deHijas = Object.entries(HIJAS_DEL_SUCESO)
    .filter((entrada): entrada is [string, string] => entrada[1] !== null)
    .map(
      ([tabla, recurso]) =>
        sql`select ${`sucesos.${recurso}/`} || h.id::text as recurso
            from ${sql.table(`sucesos.${tabla}`)} as h where h.suceso_id = ${sucesoId}`,
    );
  return sql.join([sql`select ${`sucesos.suceso/${sucesoId}`}::text as recurso`, ...deHijas], sql` union all `);
}

/** El historial de auditoría del suceso, en el orden de la cadena. */
async function historialDelSuceso(trx: Trx, sucesoId: string): Promise<RegistroDelHistorial[]> {
  const { rows } = await sql<{
    secuencia: string;
    registrado_en: Date;
    actor: string;
    accion: string;
    recurso: string;
    antes: unknown;
    despues: unknown;
    huella_anterior: string;
    huella: string;
  }>`
    select r.secuencia, r.registrado_en, r.actor, r.accion, r.recurso, r.antes, r.despues, r.huella_anterior, r.huella
    from auditoria.registro as r
    where r.recurso in (${recursosDelSuceso(sucesoId)})
    order by r.secuencia`.execute(trx);
  return rows.map((r) => ({
    secuencia: Number(r.secuencia),
    registradoEn: new Date(r.registrado_en).toISOString(),
    actor: r.actor,
    accion: r.accion,
    recurso: r.recurso,
    antes: r.antes,
    despues: r.despues,
    huellaAnterior: r.huella_anterior,
    huella: r.huella,
  }));
}

/**
 * Exporta el expediente del suceso para una autoridad a la carpeta `destino`: las tablas del esquema filtradas al
 * suceso (`manifiesto.json` con sus huellas) y `historial_de_auditoria.json` con su propia huella. Carga el suceso y
 * exige el alcance del usuario antes de armarla (404 si no lo ve); los datos reservados, solo con su rol (403). Todo
 * se lee en una sola foto de la base. Queda auditada sobre el suceso con la autoridad, el motivo y las huellas.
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

  const { manifiesto, historial, contenidos } = await enFoto(deps, async (trx) => {
    await sucesoAutorizado(trx, usuario, "leer", sucesoId);
    const registros = historialExportable(await historialDelSuceso(trx, sucesoId));
    const filtros = filtrosDeSucesos(alcance, { sucesoId, incluirReservados });
    const manifiesto = await exportarEsquema(trx, {
      esquema: "sucesos",
      destino: pedido.destino,
      formato,
      incluirReservados,
      filtros,
    });
    const contenidos = await escribirContenidos(trx, pedido.destino, filtros.versiones_de_documento);
    const contenido = `${JSON.stringify(registros, null, 2)}\n`;
    await writeFile(path.join(pedido.destino, ARCHIVO_DEL_HISTORIAL), contenido, "utf8");
    const historial: HistorialExportado = {
      archivo: ARCHIVO_DEL_HISTORIAL,
      registros: registros.length,
      huella: createHash("sha256").update(contenido, "utf8").digest("hex"),
    };
    return { manifiesto, historial, contenidos };
  });

  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "exportar",
      recurso: `sucesos.suceso/${sucesoId}`,
      // La autoridad, el motivo y las huellas de lo entregado; nunca los valores (Ley 25.326).
      despues: {
        autoridad: pedido.autoridad.trim(),
        motivo: pedido.motivo.trim(),
        formato,
        ...resumen(manifiesto),
        historial,
        contenidos,
      },
    }),
  );
  return { manifiesto, historial, contenidos };
}
