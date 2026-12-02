// Casos de uso de las versiones congeladas de la línea de base y del acto de la AC (REQ-AMB-003; contrato 19.4.1 a
// 19.4.3; circular 5, consulta 68). Una versión es la línea de base de la empresa del usuario en una línea, con la
// huella de su contenido; un cambio posterior se congela como versión nueva y la anterior queda como estaba. La versión
// pasa a «aprobada» u «observada» solo al registrar el acto de la AC. Autorización por recurso (contrato 7.2.10.2):
// una versión abarca todos los ramales de la línea, así que `exigir` va sin ramal y un usuario restringido a algunos
// ramales no la congela ni la ve.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import {
  type DatosActoDeLaAc,
  type DatosLineaDeBaseCongelada,
  type DatosLineaDeBasePresentada,
  EVENTOS_DE_AMBIENTE,
  type ResultadoDeActo,
} from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import type { ErrorDeCampo } from "../dominio/captura.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { fechaArgentina } from "../dominio/lineaDeBase.ts";
import { exigirPresentable, exigirPresentadaParaResolver } from "../dominio/presentaciones.ts";
import {
  type ContenidoDeLineaDeBase,
  type EstadoDeVersion,
  erroresDeActo,
  exigirActoPosible,
  type FotoCongelada,
  huellaDeContenido,
} from "../dominio/versiones.ts";
import {
  actorDe,
  alcanceDeLectura,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import {
  insertarPresentacion,
  nuevoIdDePresentacion,
  type PedidoDePresentacion,
  type PresentacionALaAc,
  presentacionesDe,
  presentacionPublicada,
  subirAcuse,
  validarPresentacion,
} from "./presentaciones.ts";

const TIPO = "Versión de la línea de base";
const recurso = (id: string) => `ambiente.version-linea-base/${id}`;
const CODIGO = /^[a-z0-9][a-z0-9-]*$/;

export type ActoDeLaAc = {
  id: string;
  resultado: ResultadoDeActo;
  /** `AAAA-MM-DD`. */
  fecha: string;
  referencia: string;
  observaciones: string | null;
  registradoPor: string;
  registradoEn: string;
};

export type ResumenDeVersion = {
  id: string;
  empresaId: string;
  linea: string;
  numero: number;
  huella: string;
  estado: EstadoDeVersion;
  cantidadDePuntos: number;
  cantidadDePasivos: number;
  cantidadDeFotos: number;
  congeladaPor: string;
  congeladaEn: string;
  presentadaEn: string | null;
  conservarHasta: string;
  version: number;
};

export type VersionDeLineaDeBase = ResumenDeVersion & {
  acto: ActoDeLaAc | null;
  /** La presentación a la AC con fecha y constancia, si ya se presentó (T1-78). */
  presentacion: PresentacionALaAc | null;
  contenido: ContenidoDeLineaDeBase;
};

export type NuevoActo = {
  resultado: string;
  fecha: string;
  referencia: string;
  observaciones?: string | null;
  /** Versión del registro que se vio: con una vieja, 409. */
  version: number;
};

function consultaDeVersiones(db: Db | Trx) {
  return db
    .selectFrom("ambiente.versiones_linea_base as v")
    .select([
      "v.id",
      "v.empresa_id",
      "v.linea",
      "v.numero",
      "v.huella",
      "v.estado",
      "v.cantidad_de_puntos",
      "v.cantidad_de_pasivos",
      "v.cantidad_de_fotos",
      "v.congelada_por",
      "v.congelada_en",
      "v.presentada_en",
      sql<string>`v.conservar_hasta::text`.as("conservar_hasta"),
      "v.version",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeVersiones>["executeTakeFirstOrThrow"]>>;

const resumenDe = (fila: Fila): ResumenDeVersion => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  linea: fila.linea,
  numero: fila.numero,
  huella: fila.huella,
  estado: fila.estado as EstadoDeVersion,
  cantidadDePuntos: fila.cantidad_de_puntos,
  cantidadDePasivos: fila.cantidad_de_pasivos,
  cantidadDeFotos: fila.cantidad_de_fotos,
  congeladaPor: fila.congelada_por,
  congeladaEn: new Date(fila.congelada_en).toISOString(),
  presentadaEn: fila.presentada_en ? new Date(fila.presentada_en).toISOString() : null,
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

const alcanceDe = (fila: { id: string; empresa_id: string; linea: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
});

async function actoDe(db: Db | Trx, versionId: string): Promise<ActoDeLaAc | null> {
  const acto = await db
    .selectFrom("ambiente.actos_ac_linea_base")
    .select([
      "id",
      "resultado",
      sql<string>`fecha::text`.as("fecha"),
      "referencia",
      "observaciones",
      "registrado_por",
      "registrado_en",
    ])
    .where("version_id", "=", versionId)
    .executeTakeFirst();
  if (!acto) return null;
  return {
    id: acto.id,
    resultado: acto.resultado as ResultadoDeActo,
    fecha: acto.fecha,
    referencia: acto.referencia,
    observaciones: acto.observaciones,
    registradoPor: acto.registrado_por,
    registradoEn: new Date(acto.registrado_en).toISOString(),
  };
}

async function armar(db: Db | Trx, fila: Fila, tomaDePosesion: Date): Promise<VersionDeLineaDeBase> {
  const { contenido } = await db
    .selectFrom("ambiente.versiones_linea_base")
    .select("contenido")
    .where("id", "=", fila.id)
    .executeTakeFirstOrThrow();
  const presentaciones = await presentacionesDe(db, "linea_de_base", [fila.id], tomaDePosesion);
  return {
    ...resumenDe(fila),
    acto: await actoDe(db, fila.id),
    presentacion: presentaciones.get(fila.id) ?? null,
    contenido: contenido as ContenidoDeLineaDeBase,
  };
}

const publicada = (v: ResumenDeVersion): DatosLineaDeBaseCongelada => ({
  versionId: v.id,
  empresaId: v.empresaId,
  linea: v.linea,
  numero: v.numero,
  huella: v.huella,
  cantidadDePuntos: v.cantidadDePuntos,
  cantidadDePasivos: v.cantidadDePasivos,
  cantidadDeFotos: v.cantidadDeFotos,
  congeladaEn: v.congeladaEn,
  conservarHasta: v.conservarHasta,
});

/**
 * Lee la línea de base vigente de una empresa en una línea, con sus fotos, tal como se congela. Los puntos y los
 * pasivos se bloquean (FOR SHARE) hasta el fin de la transacción: nadie los edita a mitad del congelamiento. Las fotos
 * entran en la misma transacción que su registro y no cambian, así que no hace falta bloquearlas.
 */
async function contenidoVigente(trx: Trx, empresa: string, linea: string): Promise<ContenidoDeLineaDeBase> {
  const puntos = await trx
    .selectFrom("ambiente.puntos_linea_base")
    .select(["id", "ramal", "km", "descripcion", sql<string>`relevado_el::text`.as("relevado_el"), "version"])
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .orderBy("id")
    .forShare()
    .execute();
  const pasivos = await trx
    .selectFrom("ambiente.pasivos_linea_base")
    .select([
      "id",
      "ramal",
      "km_inicio",
      "km_fin",
      "tipo",
      "descripcion",
      "extension_estimada_m",
      sql<string>`relevado_el::text`.as("relevado_el"),
      "version",
    ])
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .orderBy("id")
    .forShare()
    .execute();
  const ids = [...puntos.map((p) => p.id), ...pasivos.map((p) => p.id)];
  const fotos =
    ids.length === 0
      ? []
      : await trx
          .selectFrom("ambiente.fotos_linea_base")
          .selectAll()
          .where("empresa_id", "=", empresa)
          .where((eb) => eb.or([eb("punto_id", "in", ids), eb("pasivo_id", "in", ids)]))
          .orderBy("subida_en")
          .orderBy("id")
          .execute();
  const porRegistro = new Map<string, FotoCongelada[]>();
  for (const f of fotos) {
    const de = (f.punto_id ?? f.pasivo_id) as string;
    const lista = porRegistro.get(de) ?? [];
    lista.push({
      id: f.id,
      huella: f.huella,
      clave: f.clave,
      version: f.version_archivo,
      tomadaEn: new Date(f.tomada_en).toISOString(),
      posicion: { lat: f.lat, lon: f.lon },
    });
    porRegistro.set(de, lista);
  }
  return {
    empresaId: empresa,
    linea,
    puntos: puntos.map((p) => ({
      id: p.id,
      ramal: p.ramal,
      km: Number(p.km),
      descripcion: p.descripcion,
      relevadoEl: p.relevado_el,
      version: p.version,
      fotos: porRegistro.get(p.id) ?? [],
    })),
    pasivos: pasivos.map((p) => ({
      id: p.id,
      ramal: p.ramal,
      kmInicio: Number(p.km_inicio),
      kmFin: Number(p.km_fin),
      tipo: p.tipo,
      descripcion: p.descripcion,
      extensionEstimadaM: Number(p.extension_estimada_m),
      relevadoEl: p.relevado_el,
      version: p.version,
      fotos: porRegistro.get(p.id) ?? [],
    })),
  };
}

const lineaDeBaseVacia = (linea: string) =>
  new ErrorDeDominio({
    codigo: "linea-de-base-vacia",
    titulo: "No hay nada que congelar",
    estado: 422,
    detalle: `La línea de base de la línea ${linea} no tiene puntos ni pasivos registrados`,
    errores: [{ campo: "linea", mensaje: "Línea con al menos un punto o un pasivo relevado" }],
  });

function exigirSinFaltas(errores: readonly ErrorDeCampo[], codigo: string, titulo: string) {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo,
    titulo,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}

/**
 * Congela la línea de base de la empresa del usuario en una línea (REQ-AMB-003). Si el contenido es el mismo que el de
 * la última versión, devuelve esa (`nueva: false`); si cambió, crea la siguiente y la anterior queda como estaba.
 */
export async function congelarLineaDeBase(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: { linea: string },
): Promise<{ version: VersionDeLineaDeBase; nueva: boolean }> {
  const { linea } = entrada;
  exigirSinFaltas(
    CODIGO.test(linea) ? [] : [{ campo: "linea", mensaje: "Código de línea de la red" }],
    "linea-de-base-invalida",
    "La línea no es válida",
  );
  const empresa = usuario.empresa;
  // El alta toma la empresa del usuario, nunca del cuerpo; la línea tiene que estar en su alcance (contrato 7.2.10.2).
  exigir(usuario, "escribir", { tipo: TIPO, empresa, linea });

  return enTransaccion(deps.db, async (trx) => {
    // Un congelamiento a la vez por empresa y línea: el número de versión es correlativo.
    await sql`select pg_advisory_xact_lock(hashtext(${`ambiente.linea-de-base:${empresa}:${linea}`}))`.execute(trx);
    const contenido = await contenidoVigente(trx, empresa, linea);
    if (contenido.puntos.length === 0 && contenido.pasivos.length === 0) throw lineaDeBaseVacia(linea);
    const huella = huellaDeContenido(contenido);

    const ultima = await consultaDeVersiones(trx)
      .where("v.empresa_id", "=", empresa)
      .where("v.linea", "=", linea)
      .orderBy("v.numero", "desc")
      .executeTakeFirst();
    if (ultima?.huella === huella) {
      return { version: await armar(trx, ultima, deps.concesion.tomaDePosesion), nueva: false };
    }

    const id = nuevoId("vlb");
    const registros = [...contenido.puntos, ...contenido.pasivos];
    await trx
      .insertInto("ambiente.versiones_linea_base")
      .values({
        id,
        empresa_id: empresa,
        linea,
        numero: (ultima?.numero ?? 0) + 1,
        huella,
        contenido: JSON.stringify(contenido),
        cantidad_de_puntos: contenido.puntos.length,
        cantidad_de_pasivos: contenido.pasivos.length,
        cantidad_de_fotos: registros.reduce((n, r) => n + r.fotos.length, 0),
        congelada_por: actorDe(usuario),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      })
      .execute();
    const version = await armar(
      trx,
      await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow(),
      deps.concesion.tomaDePosesion,
    );
    const { contenido: _, acto: __, presentacion: ___, ...resumen } = version;
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "congelar",
      recurso: recurso(id),
      despues: resumen,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.lineaDeBaseCongelada, datos: publicada(resumen) });
    return { version, nueva: true };
  });
}

/** Una versión con su contenido y el acto de la AC, si el usuario la puede ver; si no existe o es ajena, 404. */
export async function leerVersion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<VersionDeLineaDeBase> {
  const fila = await consultaDeVersiones(deps.db).where("v.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila, deps.concesion.tomaDePosesion);
}

export type FiltroDeVersiones = { linea?: string; despuesDe?: string; limite?: number };

/** Versiones que el usuario puede ver (sin el contenido), filtradas por su alcance en la consulta y por id. */
export async function listarVersiones(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeVersiones = {},
): Promise<{ versiones: ResumenDeVersion[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeVersiones(deps.db)
    .where(condicionDeAlcance(alcance, "v", { sinRamal: true }))
    .orderBy("v.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("v.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("v.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    versiones: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Registra el acto de la AC sobre una versión (contrato 19.4.1): la versión pasa a «aprobada» u «observada» con la
 * fecha del acto. Solo una vez por versión y sobre una versión que se le presentó por el CRM (decisión de dominio del
 * 2026-11-28, T1-95); una observada se corrige congelando y presentando una versión nueva.
 */
export async function registrarActoDeLaAc(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  entrada: NuevoActo,
): Promise<VersionDeLineaDeBase> {
  const reloj = deps.reloj ?? relojDelSistema;
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeVersiones(trx).where("v.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (entrada.version !== fila.version) throw versionCambiada();
    exigirActoPosible(fila.estado as EstadoDeVersion);
    const acto = {
      resultado: entrada.resultado,
      fecha: entrada.fecha,
      referencia: entrada.referencia.trim(),
    };
    exigirSinFaltas(
      erroresDeActo(acto, {
        congeladaEl: fechaArgentina(new Date(fila.congelada_en)),
        presentadaEl: fila.presentada_en ? fechaArgentina(new Date(fila.presentada_en)) : null,
        hoy: fechaArgentina(reloj.ahora()),
      }),
      "acto-invalido",
      "El acto de la AC no es válido",
    );
    // Decisión de dominio (2026-11-28): la AC no resuelve una versión que no se le presentó por el CRM.
    exigirPresentadaParaResolver({ presentada: fila.presentada_en !== null });
    const observaciones = entrada.observaciones?.trim() || null;

    const anterior = await armar(trx, fila, deps.concesion.tomaDePosesion);
    const actoId = nuevoId("aac");
    await trx
      .insertInto("ambiente.actos_ac_linea_base")
      .values({
        id: actoId,
        empresa_id: fila.empresa_id,
        linea: fila.linea,
        version_id: id,
        resultado: acto.resultado,
        fecha: acto.fecha,
        referencia: acto.referencia,
        observaciones,
        registrado_por: actorDe(usuario),
        conservar_hasta: fila.conservar_hasta,
      })
      .execute();
    await trx
      .updateTable("ambiente.versiones_linea_base")
      .set({ estado: acto.resultado, version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", id)
      .execute();
    const version = await armar(
      trx,
      await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow(),
      deps.concesion.tomaDePosesion,
    );
    const sinContenido = ({ contenido: _, ...resto }: VersionDeLineaDeBase) => resto;
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "registrar-acto-ac",
      recurso: recurso(id),
      antes: sinContenido(anterior),
      despues: sinContenido(version),
    });
    const datos: DatosActoDeLaAc = {
      actoId,
      versionId: id,
      empresaId: version.empresaId,
      linea: version.linea,
      numero: version.numero,
      huella: version.huella,
      resultado: acto.resultado as ResultadoDeActo,
      fecha: acto.fecha,
      referencia: acto.referencia,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.actoDeLaAcRegistrado, datos });
    return version;
  });
}

/** Si hay una versión posterior de la misma empresa y línea: la que se presenta es la última. */
async function reemplazada(db: Db | Trx, fila: Fila): Promise<boolean> {
  const posterior = await db
    .selectFrom("ambiente.versiones_linea_base")
    .select("id")
    .where("empresa_id", "=", fila.empresa_id)
    .where("linea", "=", fila.linea)
    .where("numero", ">", fila.numero)
    .executeTakeFirst();
  return posterior !== undefined;
}

/**
 * Presenta a la AC una versión congelada de la línea de base, con fecha, medio y constancia (REQ-AMB-003; contrato
 * 19.4.1 a 19.4.3): la versión pasa a «presentada» y la presentación fija la huella del paquete con puntos, pasivos y
 * fotos. Una vez por versión, la última y antes de que la AC se expida; con ella se cumple el reloj de la TdP.
 */
export async function presentarVersion(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDePresentacion,
): Promise<VersionDeLineaDeBase> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const controlar = async (db: Db | Trx, fila: Fila | undefined): Promise<Fila> => {
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();
    exigirPresentable({
      presentada: fila.presentada_en !== null,
      estado: fila.estado as EstadoDeVersion,
      reemplazada: await reemplazada(db, fila),
    });
    return fila;
  };
  const actual = await controlar(deps.db, await consultaDeVersiones(deps.db).where("v.id", "=", id).executeTakeFirst());
  const datos = validarPresentacion(pedido, { ahora, desde: new Date(actual.congelada_en).toISOString() });
  const presentacionId = nuevoIdDePresentacion();
  // El acuse va al almacén antes de abrir la transacción, para no retenerla durante la subida.
  const documento = await subirAcuse(deps, presentacionId, pedido.documento);

  return enTransaccion(deps.db, async (trx) => {
    // Como el congelamiento: nadie congela otra versión de la línea mientras se presenta esta.
    await sql`select pg_advisory_xact_lock(hashtext(${`ambiente.linea-de-base:${actual.empresa_id}:${actual.linea}`}))`.execute(
      trx,
    );
    const fila = await controlar(
      trx,
      await consultaDeVersiones(trx).where("v.id", "=", id).forUpdate().executeTakeFirst(),
    );
    const anterior = await armar(trx, fila, deps.concesion.tomaDePosesion);
    await insertarPresentacion(trx, {
      id: presentacionId,
      objeto: "linea_de_base",
      versionId: id,
      empresaId: fila.empresa_id,
      linea: fila.linea,
      numero: fila.numero,
      huella: fila.huella,
      presentacion: datos,
      documento,
      registradaPor: actorDe(usuario),
      conservarHasta: fila.conservar_hasta,
    });
    await trx
      .updateTable("ambiente.versiones_linea_base")
      .set({
        estado: "presentada",
        presentada_en: new Date(datos.presentadaEn),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const version = await armar(
      trx,
      await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow(),
      deps.concesion.tomaDePosesion,
    );
    const sinContenido = ({ contenido: _, ...resto }: VersionDeLineaDeBase) => resto;
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "presentar",
      recurso: recurso(id),
      antes: sinContenido(anterior),
      despues: sinContenido(version),
    });
    const datosDelEvento: DatosLineaDeBasePresentada = {
      ...presentacionPublicada(version.presentacion as PresentacionALaAc),
      versionId: id,
      empresaId: version.empresaId,
      linea: version.linea,
      numero: version.numero,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.lineaDeBasePresentada, datos: datosDelEvento });
    return version;
  });
}
