// Casos de uso de las versiones del SGAS (REQ-AMB-004; contrato 19.1.1, 19.1.2 y 19.6.1). Cada versión tiene fecha
// desde la que rige, responsable, normas de referencia (Ley 25.675, normas de desempeño de la IFC…) y documento de
// respaldo con huella; una versión nueva no borra ni corrige las anteriores, y se sabe cuál regía en cada fecha. La
// presentación a la AC con constancia es T1-78. Autorización por recurso (contrato 7.2.10.2): el SGAS es de toda la
// empresa, así que `exigir` va sin línea ni ramal y un usuario acotado a algunas líneas o ramales no lo ve.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import { type DatosSgasPresentado, type DatosVersionDelSgas, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type DatosDeVersionDelSgas,
  erroresDeVersionDelSgas,
  exigirSinFaltas,
  fechaValida,
  versionVigenteEn,
} from "../dominio/documentos.ts";
import { exigirPresentable } from "../dominio/presentaciones.ts";
import {
  actorDe,
  alcanceDeLectura,
  columnasDeDocumento,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  documentoDe,
  fechaComoTexto,
  hoyEnArgentina,
  limiteDeListado,
  subirDocumento,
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
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Versión del SGAS";
const recurso = (id: string) => `ambiente.version-sgas/${id}`;
const CODIGO_INVALIDO = "sgas-invalido";
const TITULO_INVALIDO = "La versión del SGAS no es válida";

export type NuevaVersionDelSgas = DatosDeVersionDelSgas & { documento: DocumentoNuevo };

export type VersionDelSgas = {
  id: string;
  empresaId: string;
  numero: number;
  vigenteDesde: string;
  responsable: string;
  normasDeReferencia: string[];
  documento: Documento;
  /** La registra la presentación a la AC con constancia (T1-78). */
  presentadaEn: string | null;
  /** La presentación a la AC con fecha y constancia, si ya se presentó. */
  presentacion: PresentacionALaAc | null;
  registradaPor: string;
  registradaEn: string;
  conservarHasta: string;
  version: number;
};

function consultaDeVersiones(db: Db | Trx) {
  return db
    .selectFrom("ambiente.versiones_sgas as s")
    .select([
      "s.id",
      "s.empresa_id",
      "s.numero",
      fechaComoTexto("s", "vigente_desde"),
      "s.responsable",
      "s.normas_de_referencia",
      "s.documento_clave",
      "s.documento_version",
      "s.documento_huella",
      "s.documento_tipo",
      "s.documento_tamano",
      "s.presentada_en",
      "s.registrada_por",
      "s.registrada_en",
      fechaComoTexto("s", "conservar_hasta"),
      "s.version",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeVersiones>["executeTakeFirstOrThrow"]>>;

const versionDe = (fila: Fila, presentacion: PresentacionALaAc | null): VersionDelSgas => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  numero: fila.numero,
  vigenteDesde: fila.vigente_desde,
  responsable: fila.responsable,
  normasDeReferencia: fila.normas_de_referencia,
  documento: documentoDe(fila),
  presentadaEn: fila.presentada_en ? new Date(fila.presentada_en).toISOString() : null,
  presentacion,
  registradaPor: fila.registrada_por,
  registradaEn: new Date(fila.registrada_en).toISOString(),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

/** La versión con su presentación a la AC, si la tiene. */
async function conPresentacion(deps: DependenciasDeLineaDeBase, db: Db | Trx, fila: Fila): Promise<VersionDelSgas> {
  const presentaciones = await presentacionesDe(db, "sgas", [fila.id], deps.concesion.tomaDePosesion);
  return versionDe(fila, presentaciones.get(fila.id) ?? null);
}

const alcanceDe = (fila: { id: string; empresa_id: string }) => ({ tipo: TIPO, id: fila.id, empresa: fila.empresa_id });

const publicada = (v: VersionDelSgas): DatosVersionDelSgas => ({
  versionId: v.id,
  empresaId: v.empresaId,
  numero: v.numero,
  vigenteDesde: v.vigenteDesde,
  normasDeReferencia: v.normasDeReferencia,
  huella: v.documento.huella,
  conservarHasta: v.conservarHasta,
});

/** La última versión de la empresa (la de mayor número): la próxima no puede regir antes que ella. */
const ultimaVersion = (db: Db | Trx, empresa: string) =>
  db
    .selectFrom("ambiente.versiones_sgas")
    .select(["numero", sql<string>`vigente_desde::text`.as("vigente_desde")])
    .where("empresa_id", "=", empresa)
    .orderBy("numero", "desc")
    .executeTakeFirst();

/**
 * Registra una versión nueva del SGAS de la empresa del usuario (REQ-AMB-004). La empresa es la del usuario, nunca la
 * del cuerpo; el número es correlativo en la empresa y la versión no puede regir antes que la anterior.
 */
export async function registrarVersionDelSgas(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevaVersionDelSgas,
): Promise<VersionDelSgas> {
  const datos: DatosDeVersionDelSgas = {
    vigenteDesde: entrada.vigenteDesde,
    responsable: entrada.responsable.trim(),
    normasDeReferencia: entrada.normasDeReferencia.map((n) => n.trim()),
  };
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { tipo: TIPO, empresa });
  const validar = (ultima: { vigente_desde: string } | undefined) =>
    exigirSinFaltas(
      erroresDeVersionDelSgas(datos, { ultimaVigenteDesde: ultima?.vigente_desde ?? null }),
      CODIGO_INVALIDO,
      TITULO_INVALIDO,
    );
  // Antes de subir el documento, para no dejar archivos sin registro por una falta que ya se ve.
  validar(await ultimaVersion(deps.db, empresa));

  const id = nuevoId("sga");
  const documento = await subirDocumento(deps.almacen, `sgas/${id}`, entrada.documento);

  return enTransaccion(deps.db, async (trx) => {
    // Una versión a la vez por empresa: el número es correlativo.
    await sql`select pg_advisory_xact_lock(hashtext(${`ambiente.sgas:${empresa}`}))`.execute(trx);
    const ultima = await ultimaVersion(trx, empresa);
    validar(ultima);
    await trx
      .insertInto("ambiente.versiones_sgas")
      .values({
        id,
        empresa_id: empresa,
        numero: (ultima?.numero ?? 0) + 1,
        vigente_desde: datos.vigenteDesde,
        responsable: datos.responsable,
        normas_de_referencia: [...datos.normasDeReferencia],
        ...columnasDeDocumento(documento),
        registrada_por: actorDe(usuario),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      })
      .execute();
    const version = versionDe(await consultaDeVersiones(trx).where("s.id", "=", id).executeTakeFirstOrThrow(), null);
    await auditarSinTextos(trx, {
      de: "versionDelSgas",
      registro: version,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: version,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.versionDelSgasRegistrada, datos: publicada(version) });
    return version;
  });
}

/** Una versión del SGAS, si el usuario la puede ver; si no existe o es ajena, 404. */
export async function leerVersionDelSgas(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<VersionDelSgas> {
  const fila = await consultaDeVersiones(deps.db).where("s.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return conPresentacion(deps, deps.db, fila);
}

export type FiltroDeVersionesDelSgas = { despuesDe?: string; limite?: number };

/** Versiones del SGAS que el usuario puede ver, filtradas por su alcance en la consulta, por empresa y número. */
export async function listarVersionesDelSgas(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeVersionesDelSgas = {},
): Promise<{ versiones: VersionDelSgas[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeVersiones(deps.db)
    .where(condicionDeAlcance(alcance, "s", { sinLinea: true }))
    .orderBy("s.empresa_id")
    .orderBy("s.numero")
    .limit(limite + 1);
  if (filtro.despuesDe) {
    const desde = filtro.despuesDe;
    consulta = consulta.where(
      sql<boolean>`(s.empresa_id, s.numero) > (select empresa_id, numero from ambiente.versiones_sgas where id = ${desde})`,
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const presentaciones = await presentacionesDe(
    deps.db,
    "sgas",
    pagina.map((f) => f.id),
    deps.concesion.tomaDePosesion,
  );
  return {
    versiones: pagina.map((f) => versionDe(f, presentaciones.get(f.id) ?? null)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * La versión del SGAS que regía en una fecha (hoy, si no se indica) para una empresa (la del usuario, si no se
 * indica). Antes de la primera versión, o con una empresa fuera del alcance, 404.
 */
export async function versionDelSgasVigente(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  consulta: { fecha?: string; empresa?: string } = {},
): Promise<VersionDelSgas> {
  const empresa = consulta.empresa ?? usuario.empresa;
  const fecha = consulta.fecha ?? hoyEnArgentina(deps.reloj);
  exigirSinFaltas(
    fechaValida(fecha) ? [] : [{ campo: "fecha", mensaje: "Fecha como AAAA-MM-DD" }],
    CODIGO_INVALIDO,
    "La fecha no es válida",
  );
  exigir(usuario, "leer", { tipo: TIPO, id: `${empresa}@${fecha}`, empresa });
  const candidatas = await deps.db
    .selectFrom("ambiente.versiones_sgas")
    .select(["id", "numero", sql<string>`vigente_desde::text`.as("vigenteDesde")])
    .where("empresa_id", "=", empresa)
    .where("vigente_desde", "<=", fecha)
    .execute();
  const vigente = versionVigenteEn(candidatas, fecha);
  if (!vigente) throw noEncontrado(TIPO, `${empresa}@${fecha}`);
  return leerVersionDelSgas(deps, usuario, vigente.id);
}

/**
 * Presenta a la AC una versión del SGAS con fecha, medio y constancia (REQ-AMB-004; contrato 19.1.2 y 19.6.1): la
 * presentación fija la huella de su documento. Una vez por versión y la última (una posterior la reemplaza); con ella
 * se cumple el reloj de la TdP.
 */
export async function presentarVersionDelSgas(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDePresentacion,
): Promise<VersionDelSgas> {
  const ahora = (deps.reloj ?? relojDelSistema).ahora();
  const controlar = async (db: Db | Trx, fila: Fila | undefined): Promise<Fila> => {
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();
    const ultima = await ultimaVersion(db, fila.empresa_id);
    exigirPresentable({
      presentada: fila.presentada_en !== null,
      reemplazada: (ultima?.numero ?? fila.numero) > fila.numero,
    });
    return fila;
  };
  const actual = await controlar(deps.db, await consultaDeVersiones(deps.db).where("s.id", "=", id).executeTakeFirst());
  // El SGAS se registra con su documento cuando ya existe: puede haberse presentado antes de cargarlo acá.
  const datos = validarPresentacion(pedido, { ahora, desde: null });
  const presentacionId = nuevoIdDePresentacion();
  const documento = await subirAcuse(deps, presentacionId, pedido.documento);

  return enTransaccion(deps.db, async (trx) => {
    // Como el registro: nadie agrega otra versión de la empresa mientras se presenta esta (la empresa no cambia).
    await sql`select pg_advisory_xact_lock(hashtext(${`ambiente.sgas:${actual.empresa_id}`}))`.execute(trx);
    const bloqueada = await controlar(
      trx,
      await consultaDeVersiones(trx).where("s.id", "=", id).forUpdate().executeTakeFirst(),
    );
    const anterior = await conPresentacion(deps, trx, bloqueada);
    await insertarPresentacion(trx, {
      id: presentacionId,
      objeto: "sgas",
      versionId: id,
      empresaId: bloqueada.empresa_id,
      linea: null,
      numero: bloqueada.numero,
      huella: bloqueada.documento_huella,
      presentacion: datos,
      documento,
      registradaPor: actorDe(usuario),
      conservarHasta: bloqueada.conservar_hasta,
    });
    await trx
      .updateTable("ambiente.versiones_sgas")
      .set({
        presentada_en: new Date(datos.presentadaEn),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const version = await conPresentacion(
      deps,
      trx,
      await consultaDeVersiones(trx).where("s.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditarSinTextos(trx, {
      de: "versionDelSgas",
      registro: version,
      actor: actorDe(usuario),
      accion: "presentar",
      recurso: recurso(id),
      antes: anterior,
      despues: version,
    });
    const datosDelEvento: DatosSgasPresentado = {
      ...presentacionPublicada(version.presentacion as PresentacionALaAc),
      versionId: id,
      empresaId: version.empresaId,
      numero: version.numero,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.sgasPresentado, datos: datosDelEvento });
    return version;
  });
}
