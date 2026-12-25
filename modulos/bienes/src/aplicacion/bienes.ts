// Casos de uso del maestro de bienes (REQ-BIE-001 y REQ-BIE-008; contrato 1.1.1.20, 1.1.1.78 y 6.2.1; circular 5,
// consulta 62). Toda escritura va en una transacción que también audita y publica el evento (outbox). Cada cambio
// cierra la versión vigente y agrega la siguiente con su autor y su fecha: el inventario se reconstruye a cualquier
// fecha pasada.
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario autenticado y exige su alcance
// sobre la línea y el ramal; la lectura y la edición cargan el bien y llaman `exigir` antes de tocarlo; la edición
// nunca cambia la empresa y exige también la ubicación nueva; los listados filtran el alcance en SQL.
import type { Almacen } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, type Insertable, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Recurso, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { Conexion, ConsultasDeRed, LeerActaConfirmadaDeLaRed } from "@crm/red-ferroviaria/contratos";
import { type DatosBienRegistrado, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  type ClaseDeBien,
  camposCambiados,
  type DatosDeBien,
  type EntradaDeBien,
  type EstadoDeBien,
  exigirDentroDelAnexoI,
  fechaArgentina,
  fechaValida,
  finDelDiaArgentino,
  type TipoDeBien,
  validarBien,
} from "../dominio/bienes.ts";
import type { LimiteDeCargasDeFotos } from "../dominio/limiteDeCargasDeFotos.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";

type Db = Kysely<TablasDeBienes>;
type Trx = Transaction<TablasDeBienes>;

/** Puertos que el módulo recibe de las apps, armados en su punto de composición (ADR 0009 §2). */
export type DependenciasDeBienes = {
  /** El Kysely de la base única. */
  db: Db;
  /** Lecturas de la red ferroviaria: si un km cae en un tramo del anexo I (REQ-BIE-008). */
  consultasDeRed: ConsultasDeRed;
  /**
   * El Acta de TdP confirmada de la red (T1-432; contrato 5.4.2), para no congelar el inventario inicial con otra. Sin
   * ella, pedir el congelamiento y confirmar el pedido responden 503 `acta-de-la-red-sin-conexion` y no guardan nada
   * (T1-458).
   */
  actaDeLaRed?: LeerActaConfirmadaDeLaRed;
  /** Hora actual (`relojDelSistema` de @crm/nucleo si no se pasa): fija en los tests. */
  reloj?: Reloj;
  /**
   * Almacén con bloqueo de objetos donde quedan las fotos de las observaciones (`crearAlmacen` de @crm/archivos;
   * T1-135). Sin él, cargar una foto responde 503 `almacen-no-configurado`.
   */
  almacen?: Almacen;
  /**
   * Tamaño máximo de una foto, en bytes (la API pasa `configuracion.archivos.tamanoMaximo`, T1-136): valida cada foto y
   * acota el cuerpo de las rutas que las cargan. Sin él, 50 MiB (`TAMANO_MAXIMO_PREDETERMINADO`).
   */
  tamanoMaximoDeArchivo?: number;
  /**
   * Tope de observaciones por bien (T1-204; contrato 6.3.5 y ADR 0002). Sin él, `MAXIMO_DE_OBSERVACIONES_POR_BIEN` del
   * dominio.
   */
  maximoDeObservacionesPorBien?: number;
  /**
   * Límite de frecuencia de las cargas de fotos de las observaciones por usuario (T1-273; ADR 0002): cuántas fotos
   * puede registrar un usuario en una ventana. Sin él, `LIMITE_DE_CARGAS_DE_FOTOS` del dominio.
   */
  limiteDeCargasDeFotos?: LimiteDeCargasDeFotos;
  /**
   * T1-252: los topes de un pedido que sube un PDF dentro de los candados del reclamo (la fila y una conexión del pool
   * quedan tomadas): cuánto espera la respuesta del almacén (`subidaMs`; sin él, `PLAZO_DE_SUBIDA_MS`) y cuánto espera
   * otro pedido la fila o el candado de la huella antes de responder 409 `reclamo-ocupado` (`esperaDelCandadoMs`; sin
   * él, `ESPERA_DEL_CANDADO_MS`). Con `esperaDelCandadoMs` también se espera, después de subir, la cabeza de la
   * auditoría: 503 `auditoria-ocupada` (T1-363).
   */
  plazosDeLasCargas?: { subidaMs?: number; esperaDelCandadoMs?: number };
};

/** Un bien en una de sus versiones: la vigente o la que regía a una fecha. */
export type Bien = DatosDeBien & {
  id: string;
  empresaId: string;
  /** Número de esta versión. En una edición, el que se manda como control de concurrencia. */
  version: number;
  tramoId: string | null;
  /** `usuario:<id>` de quien creó esta versión. */
  autor: string;
  /** ISO 8601: desde cuándo rige esta versión y, si ya la reemplazó otra, hasta cuándo (exclusive). */
  vigenteDesde: string;
  vigenteHasta: string | null;
};

/** Lo que se puede cambiar de un bien, con el número de la versión que se editó. La empresa no está: no cambia. */
export type CambiosDeBien = EntradaDeBien & { version: number };

export type FiltroDeBienes = {
  /** AAAA-MM-DD: el inventario tal como estaba al terminar ese día (hora argentina). Sin fecha, el vigente. */
  fecha?: string;
  linea?: string;
  ramal?: string;
  clase?: ClaseDeBien;
  tipo?: TipoDeBien;
  despuesDe?: string;
  limite?: number;
};

const TIPO = "Bien";
const recurso = (id: string) => `bienes.bien/${id}`;
export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;
export const ahoraDe = (deps: DependenciasDeBienes) => (deps.reloj ?? relojDelSistema).ahora();

function consultaDeVersiones(db: Db | Trx) {
  return db
    .selectFrom("bienes.versiones_bien as v")
    .select([
      "v.bien_id",
      "v.numero",
      "v.empresa_id",
      "v.clase",
      "v.linea",
      "v.tipo",
      "v.descripcion",
      "v.ramal",
      sql<string | null>`v.km::text`.as("km"),
      "v.lat",
      "v.lon",
      "v.acto_afectacion_referencia",
      sql<string | null>`v.acto_afectacion_fecha::text`.as("acto_afectacion_fecha"),
      "v.tramo_id",
      "v.sin_ubicar",
      "v.estado",
      "v.autor",
      "v.vigente_desde",
      "v.vigente_hasta",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeVersiones>["executeTakeFirstOrThrow"]>>;

const instante = (valor: Date | string) => new Date(valor).toISOString();

function bienDe(fila: Fila): Bien {
  return {
    id: fila.bien_id,
    empresaId: fila.empresa_id,
    version: fila.numero,
    clase: fila.clase as ClaseDeBien,
    linea: fila.linea,
    tipo: fila.tipo as TipoDeBien,
    descripcion: fila.descripcion,
    ramal: fila.ramal,
    km: fila.km === null ? null : Number(fila.km),
    coordenadas: fila.lat === null || fila.lon === null ? null : { lat: fila.lat, lon: fila.lon },
    actoDeAfectacion:
      fila.acto_afectacion_referencia === null || fila.acto_afectacion_fecha === null
        ? null
        : { referencia: fila.acto_afectacion_referencia, fecha: fila.acto_afectacion_fecha },
    tramoId: fila.tramo_id,
    autor: fila.autor,
    vigenteDesde: instante(fila.vigente_desde),
    vigenteHasta: fila.vigente_hasta === null ? null : instante(fila.vigente_hasta),
    ...(fila.sin_ubicar ? { sinUbicar: true as const } : {}),
    ...(fila.estado === null ? {} : { estado: fila.estado as EstadoDeBien }),
  };
}

const datosDe = (bien: Bien): DatosDeBien => ({
  clase: bien.clase,
  linea: bien.linea,
  tipo: bien.tipo,
  descripcion: bien.descripcion,
  ramal: bien.ramal,
  km: bien.km,
  coordenadas: bien.coordenadas,
  actoDeAfectacion: bien.actoDeAfectacion,
  ...(bien.sinUbicar ? { sinUbicar: true as const } : {}),
  ...(bien.estado === undefined ? {} : { estado: bien.estado }),
});

const publicado = (bien: Bien): DatosBienRegistrado => ({
  bienId: bien.id,
  empresaId: bien.empresaId,
  version: bien.version,
  ...datosDe(bien),
  tramoId: bien.tramoId,
  autor: bien.autor,
  vigenteDesde: bien.vigenteDesde,
});

/** El recurso que autoriza `exigir`: empresa, línea y, si lo hay, ramal (contrato 7.2.10.2). */
export const recursoDe = (
  id: string,
  empresa: string,
  ubicacion: { linea: string; ramal: string | null },
): Recurso => ({
  tipo: TIPO,
  id,
  empresa,
  linea: ubicacion.linea,
  ...(ubicacion.ramal === null ? {} : { ramal: ubicacion.ramal }),
});

/** Condición del alcance de lectura del usuario sobre las versiones, en SQL (empresa, línea y ramal). */
const alcanceDeLectura = (usuario: Usuario) =>
  condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea", ramal: "ramal" });

/**
 * Las versiones que regían justo antes del corte (exclusive), o las vigentes si no hay corte. Una versión rige en
 * `[vigente_desde, vigente_hasta)`.
 */
const vigentesAl = (corte: Date | null) =>
  corte === null
    ? sql<boolean>`v.vigente_hasta is null`
    : sql<boolean>`(v.vigente_desde < ${corte} and (v.vigente_hasta is null or v.vigente_hasta >= ${corte}))`;

function corteDe(fecha: string | undefined): Date | null {
  if (fecha === undefined) return null;
  if (!fechaValida(fecha)) {
    throw new ErrorDeDominio({
      codigo: "fecha-invalida",
      titulo: "Fecha inválida",
      estado: 422,
      detalle: `${fecha} no es una fecha AAAA-MM-DD`,
      errores: [{ campo: "fecha", mensaje: "Fecha AAAA-MM-DD" }],
    });
  }
  return finDelDiaArgentino(fecha);
}

const versionCambiada = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "El recurso cambió o ya existe",
    estado: 409,
    detalle: "Otra persona cambió el bien mientras lo editabas: volvé a cargarlo",
  });

/** La línea tiene que estar en la red (`plataforma/red`); si no, un 422 `linea-inexistente`. */
export async function exigirLineaDeLaRed(trx: Trx, linea: string): Promise<void> {
  const { rows: lineas } = await sql<{ codigo: string }>`
    select codigo from red.lineas where codigo = ${linea}`.execute(trx);
  if (lineas.length === 0) {
    throw new ErrorDeDominio({
      codigo: "linea-inexistente",
      titulo: "La línea no existe",
      estado: 422,
      detalle: `La línea ${linea} no está en la red`,
      errores: [{ campo: "linea", mensaje: "Línea de la red" }],
    });
  }
}

/**
 * Comprueba la ubicación contra la red a la fecha: que la línea exista, que el ramal sea de la línea y, si hay km, que
 * caiga en un tramo del anexo I o tenga el acto de afectación del Concedente (REQ-BIE-008, según RED por el puerto
 * `ConsultasDeRed`, dentro de la transacción del caso de uso). Devuelve el tramo que lo contiene, si lo hay.
 *
 * Un inmueble ubicado solo por coordenadas no tiene km que consultar: el puerto todavía no ubica coordenadas en la red.
 */
async function ubicarEnLaConcesion(
  trx: Trx,
  consultasDeRed: ConsultasDeRed,
  datos: DatosDeBien,
  fecha: string,
): Promise<string | null> {
  await exigirLineaDeLaRed(trx, datos.linea);
  if (datos.ramal === null || datos.km === null) return null;
  const { rows } = await sql<{ linea: string }>`select linea from red.ramales where id = ${datos.ramal}`.execute(trx);
  if (rows[0]?.linea !== datos.linea) {
    throw new ErrorDeDominio({
      codigo: "ramal-fuera-de-la-linea",
      titulo: "El ramal no es de esa línea",
      estado: 422,
      detalle: `El ramal ${datos.ramal} no está en la línea ${datos.linea} de la red`,
      errores: [{ campo: "ramal", mensaje: "Ramal de la línea indicada" }],
    });
  }
  const ubicacion = await consultasDeRed.tramo(trx as Conexion, { ramal: datos.ramal, km: datos.km, fecha });
  exigirDentroDelAnexoI({ dentro: ubicacion.dentro, ramal: datos.ramal, km: datos.km, fecha }, datos.actoDeAfectacion);
  return ubicacion.dentro ? ubicacion.tramo.tramoId : null;
}

async function insertarVersion(
  trx: Trx,
  bien: { id: string; empresaId: string; numero: number },
  datos: DatosDeBien,
  extra: { tramoId: string | null; autor: string; desde: Date },
) {
  await trx
    .insertInto("bienes.versiones_bien")
    .values({
      bien_id: bien.id,
      numero: bien.numero,
      empresa_id: bien.empresaId,
      clase: datos.clase,
      linea: datos.linea,
      tipo: datos.tipo,
      descripcion: datos.descripcion,
      ramal: datos.ramal,
      km: datos.km,
      lat: datos.coordenadas?.lat ?? null,
      lon: datos.coordenadas?.lon ?? null,
      acto_afectacion_referencia: datos.actoDeAfectacion?.referencia ?? null,
      acto_afectacion_fecha: datos.actoDeAfectacion?.fecha ?? null,
      tramo_id: extra.tramoId,
      sin_ubicar: datos.sinUbicar === true,
      estado: datos.estado ?? null,
      autor: extra.autor,
      vigente_desde: extra.desde,
    })
    .execute();
  return bienDe(
    await consultaDeVersiones(trx)
      .where("v.bien_id", "=", bien.id)
      .where("v.numero", "=", bien.numero)
      .executeTakeFirstOrThrow(),
  );
}

/** Columnas de la identidad del bien que solo escribe la importación de los anexos (REQ-BIE-002). */
export type OrigenEnElAnexo = Pick<
  Insertable<TablasDeBienes["bienes.bienes"]>,
  | "origen_linea"
  | "origen_anexo"
  | "origen_pagina"
  | "origen_fila"
  | "origen_archivo"
  | "origen_texto"
  | "latitud_impresa"
  | "longitud_impresa"
  | "clave_de_duplicado"
  | "duplicado_de"
  | "sin_ubicar_motivo"
>;

/**
 * Da de alta un bien ya validado y ubicado, dentro de la transacción del caso de uso: la identidad (con su origen en
 * los anexos, si viene de una importación), la versión 1, la auditoría y el evento `bienes.bien-registrado`.
 */
export async function darDeAltaEnLaTransaccion(
  trx: Trx,
  alta: {
    id: string;
    empresa: string;
    usuario: Usuario;
    datos: DatosDeBien;
    tramoId: string | null;
    ahora: Date;
    /** De una importación: su id y la fila del anexo. */
    importacionId?: string;
    origen?: OrigenEnElAnexo;
  },
): Promise<Bien> {
  const { id, empresa, usuario, datos, tramoId, ahora } = alta;
  await trx
    .insertInto("bienes.bienes")
    .values({
      id,
      empresa_id: empresa,
      linea: datos.linea,
      ramal: datos.ramal,
      registrado_por: actorDe(usuario),
      registrado_en: ahora,
      actualizado_en: ahora,
      ...alta.origen,
    })
    .execute();
  const bien = await insertarVersion(trx, { id, empresaId: empresa, numero: 1 }, datos, {
    tramoId,
    autor: actorDe(usuario),
    desde: ahora,
  });
  await auditar<TablasDeBienes>(trx, {
    actor: actorDe(usuario),
    accion: "crear",
    recurso: recurso(id),
    // T1-499 (Ley 25.326): el nombre del archivo está en la tabla reservada, por la auditoría de la importación.
    despues: alta.origen
      ? {
          ...bien,
          importacionId: alta.importacionId,
          origen: { ...alta.origen, origen_archivo: MARCA_DE_RESERVADO },
        }
      : bien,
  });
  await publicar(trx, { ...EVENTOS_DE_BIENES.bienRegistrado, datos: publicado(bien) });
  return bien;
}

/** Alta de un bien en el maestro (REQ-BIE-001), dentro del anexo I o con el acto de afectación (REQ-BIE-008). */
export async function registrarBien(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: EntradaDeBien,
): Promise<Bien> {
  const ahora = ahoraDe(deps);
  const hoy = fechaArgentina(ahora);
  // La marca de sin ubicar es solo de la importación de los anexos (REQ-BIE-002): el alta exige la ubicación.
  const datos = validarBien({ ...entrada, sinUbicar: null }, hoy);
  // La empresa es la del usuario, nunca la del cuerpo; la línea y el ramal tienen que estar en su alcance.
  const empresa = usuario.empresa;
  const id = nuevoId("bie");
  exigir(usuario, "escribir", recursoDe(id, empresa, datos));

  return enTransaccion(deps.db, async (trx) => {
    const tramoId = await ubicarEnLaConcesion(trx, deps.consultasDeRed, datos, hoy);
    return darDeAltaEnLaTransaccion(trx, { id, empresa, usuario, datos, tramoId, ahora });
  });
}

/**
 * Edición de un bien: una versión nueva con autor y fecha; la anterior queda como estaba, cerrada (REQ-BIE-001). La
 * empresa no cambia nunca; si cambian la línea o el ramal, el usuario también tiene que poder escribir en la ubicación
 * nueva; si cambia la ubicación o el acto, vuelve a pasar por el anexo I (REQ-BIE-008). Con una versión vieja, 409.
 */
export async function editarBien(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeBien,
): Promise<Bien> {
  const ahora = ahoraDe(deps);
  const hoy = fechaArgentina(ahora);
  return enTransaccion(deps.db, async (trx) => {
    const raiz = await trx.selectFrom("bienes.bienes").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
    if (!raiz) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", recursoDe(id, raiz.empresa_id, raiz));
    if (cambios.version !== raiz.version) throw versionCambiada();

    const anterior = bienDe(
      await consultaDeVersiones(trx)
        .where("v.bien_id", "=", id)
        .where(sql<boolean>`v.vigente_hasta is null`)
        .executeTakeFirstOrThrow(),
    );
    const { version: _, sinUbicar: __, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = validarBien({ ...datosDe(anterior), ...definidos }, hoy);
    const cambiados = camposCambiados(datosDe(anterior), despues);
    if (cambiados.length === 0) return anterior;

    if (despues.linea !== anterior.linea || despues.ramal !== anterior.ramal) {
      exigir(usuario, "escribir", recursoDe(id, raiz.empresa_id, despues));
    }
    const tramoId = ["linea", "ramal", "km", "actoDeAfectacion"].some((campo) => cambiados.includes(campo))
      ? await ubicarEnLaConcesion(trx, deps.consultasDeRed, despues, hoy)
      : anterior.tramoId;

    // El historial no retrocede aunque el reloj del proceso vaya atrás: la versión nueva empieza cuando cierra la otra.
    const desde = new Date(Math.max(ahora.getTime(), new Date(anterior.vigenteDesde).getTime()));
    await trx
      .updateTable("bienes.versiones_bien")
      .set({ vigente_hasta: desde })
      .where("bien_id", "=", id)
      .where("numero", "=", anterior.version)
      .execute();
    const numero = anterior.version + 1;
    const bien = await insertarVersion(trx, { id, empresaId: raiz.empresa_id, numero }, despues, {
      tramoId,
      autor: actorDe(usuario),
      desde,
    });
    await trx
      .updateTable("bienes.bienes")
      .set({ linea: despues.linea, ramal: despues.ramal, version: numero, actualizado_en: desde })
      .where("id", "=", id)
      .execute();
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: anterior,
      despues: bien,
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.bienModificado,
      datos: { ...publicado(bien), cambios: cambiados },
    });
    return bien;
  });
}

/** Carga la raíz del bien y exige poder leerlo; si no existe o es de otro alcance, 404. */
async function raizLegible(deps: DependenciasDeBienes, usuario: Usuario, id: string) {
  const raiz = await deps.db.selectFrom("bienes.bienes").selectAll().where("id", "=", id).executeTakeFirst();
  if (!raiz) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", recursoDe(id, raiz.empresa_id, raiz));
  return raiz;
}

/**
 * Un bien por id: la versión vigente o, con `fecha`, la que regía al terminar ese día (REQ-BIE-001). 404 si no existe,
 * es de otro alcance o todavía no existía a esa fecha.
 */
export async function leerBien(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  consulta: { fecha?: string } = {},
): Promise<Bien> {
  const corte = corteDe(consulta.fecha);
  await raizLegible(deps, usuario, id);
  const fila = await consultaDeVersiones(deps.db)
    .where("v.bien_id", "=", id)
    .where(vigentesAl(corte))
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  const bien = bienDe(fila);
  exigir(usuario, "leer", recursoDe(id, bien.empresaId, bien));
  return bien;
}

/** Todas las versiones de un bien que el usuario puede ver, de la primera a la vigente, con su autor y su fecha. */
export async function versionesDeBien(deps: DependenciasDeBienes, usuario: Usuario, id: string): Promise<Bien[]> {
  await raizLegible(deps, usuario, id);
  const filas = await consultaDeVersiones(deps.db)
    .where("v.bien_id", "=", id)
    .where(alcanceDeLectura(usuario).enAlias("v"))
    .orderBy("v.numero")
    .execute();
  return filas.map(bienDe);
}

/** Límite de un listado: 50 por omisión, hasta 200. */
const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

/**
 * El inventario que el usuario puede ver, vigente o reconstruido tal como estaba al terminar una fecha (REQ-BIE-001),
 * filtrado por su alcance en la consulta, por id y de a páginas. Con `soloUbicadosPorKm`, solo los que tienen ramal y km.
 */
export async function listarBienes(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeBienes = {},
  opciones: { soloUbicadosPorKm?: boolean } = {},
): Promise<{ fecha: string | null; bienes: Bien[]; siguiente: string | null }> {
  const corte = corteDe(filtro.fecha);
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeVersiones(deps.db)
    .where(alcanceDeLectura(usuario).enAlias("v"))
    .where(vigentesAl(corte))
    .orderBy("v.bien_id")
    .limit(limite + 1);
  // La capa geográfica (REQ-BIE-008) pagina solo lo que RED puede ubicar en un tramo: ramal y km.
  if (opciones.soloUbicadosPorKm) consulta = consulta.where("v.ramal", "is not", null).where("v.km", "is not", null);
  if (filtro.linea) consulta = consulta.where("v.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("v.ramal", "=", filtro.ramal);
  if (filtro.clase) consulta = consulta.where("v.clase", "=", filtro.clase);
  if (filtro.tipo) consulta = consulta.where("v.tipo", "=", filtro.tipo);
  if (filtro.despuesDe) consulta = consulta.where("v.bien_id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite).map(bienDe);
  return {
    fecha: filtro.fecha ?? null,
    bienes: pagina,
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
