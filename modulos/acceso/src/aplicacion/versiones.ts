// Casos de uso de las versiones del procedimiento de solicitud de acceso y del convenio de circulación modelo
// (REQ-ACC-002 y REQ-ACC-003; contrato 5.2.1 inc. 5, 7.2.3.1 y 7.2.3.2; técnico 2.1.1.8 y 5.4.2.3). Los dos documentos
// son únicos de la concesión. Crear, presentar, aprobar y registrar la respuesta de la AR que observa o rechaza una
// versión es del concesionario (separación de funciones: un operador no escribe las reglas con las que se lo trata);
// cualquier usuario autenticado lee la versión vigente (la aprobada o, del modelo, la utilizable por silencio de la
// AR), y las demás solo el concesionario.
// Son textos con efecto legal: el sistema registra su trámite, el contenido lo aprueba una persona.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Alcance, exigir, filtroDeAlcance, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { exigirSinErrores } from "../dominio/operadores.ts";
import { actorDe } from "../dominio/separacion.ts";
import {
  type Aprobacion,
  type AtrasoDesdeLaTdP,
  atrasoDesdeLaTdP,
  type DatosDeNuevaVersion,
  DOCUMENTOS,
  type Documento,
  type EstadoDeVersion,
  erroresDeAprobacion,
  erroresDeCorreccion,
  erroresDeNuevaVersion,
  erroresDePresentacion,
  erroresDeRespuesta,
  NOMBRES_DE_DOCUMENTO,
  type Presentacion,
  type Respuesta,
  type ResultadoDeRespuesta,
  type SilencioDeLaAR,
  silencioDeLaAR,
  vencimientoDelSilencio,
} from "../dominio/versiones.ts";
import {
  ahora,
  alcanceDeLectura,
  comoTexto,
  comoTextoOpcional,
  type Db,
  type DependenciasDeAcceso,
  esDuplicado,
  hoy,
  iso,
  isoOpcional,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

export type VersionDeDocumento = {
  id: string;
  empresaId: string;
  documento: Documento;
  numero: number;
  titulo: string;
  referencia: string;
  cambios: string | null;
  estado: EstadoDeVersion;
  presentacion: { presentadaEl: string; constancia: string; presentadaPor: string } | null;
  aprobacion: { aprobadaEl: string; acto: string; aprobadaPor: string } | null;
  /** Respuesta de la AR que observa o rechaza la versión presentada (técnico 5.4.2.3). */
  respuesta: {
    resultado: ResultadoDeRespuesta;
    respondidaEl: string;
    constancia: string;
    respondidaPor: string;
  } | null;
  /**
   * `reemplazadaEl`: presentación (o aprobación) de la versión que la reemplaza ante la AR, con la que se calcula el
   * silencio; `reemplazadaEn`: cuándo se cargó. `correccion`: motivo, si se la reemplazó por una fecha mal cargada.
   */
  reemplazo: { reemplazadaEl: string; reemplazadaEn: string; reemplazadaPor: string; correccion: string | null } | null;
  /** Reloj de los 15 DH de la AR: solo del modelo presentado (técnico 5.4.2.3). */
  silencio: SilencioDeLaAR | null;
  /** Rige hoy: la aprobada o, del modelo, la presentada que quedó utilizable por silencio. */
  vigente: boolean;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
};

const TIPOS: Record<Documento, string> = {
  procedimiento: "Versión del procedimiento de solicitud de acceso",
  convenio_modelo: "Versión del convenio modelo",
};
const recurso = (documento: Documento, id: string) =>
  `acceso.${documento === "procedimiento" ? "procedimiento" : "convenio-modelo"}/${id}`;

export function consultaDeVersiones(db: Db | Trx) {
  return db
    .selectFrom("acceso.versiones as v")
    .select([
      "v.id",
      "v.empresa_id",
      "v.documento",
      "v.numero",
      "v.titulo",
      "v.referencia",
      "v.cambios",
      "v.estado",
      comoTextoOpcional("v", "presentada_el"),
      "v.constancia_de_presentacion",
      "v.presentada_por",
      comoTextoOpcional("v", "silencio_vence_el"),
      comoTextoOpcional("v", "aprobada_el"),
      "v.acto_de_aprobacion",
      "v.aprobada_por",
      comoTextoOpcional("v", "respondida_el"),
      "v.resultado_de_respuesta",
      "v.constancia_de_respuesta",
      "v.respondida_por",
      "v.reemplazada_en",
      "v.reemplazada_por",
      comoTextoOpcional("v", "reemplazada_el"),
      "v.correccion",
      comoTexto("v", "conservar_hasta"),
      "v.version",
      "v.registrado_por",
      "v.registrado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeVersiones>["executeTakeFirstOrThrow"]>>;

/** La versión rige hoy: aprobada o, del modelo, presentada con los 15 DH de la AR vencidos (técnico 5.4.2.3). */
const esVigente = (fila: Pick<Fila, "estado" | "silencio_vence_el">, dia: string) =>
  fila.estado === "aprobada" ||
  (fila.estado === "presentada" && fila.silencio_vence_el !== null && fila.silencio_vence_el < dia);

/** La misma regla en SQL, para filtrar un listado en la consulta. */
const condicionDeVigente = (alias: string, dia: string) =>
  sql<boolean>`(${sql.ref(`${alias}.estado`)} = 'aprobada' or (${sql.ref(`${alias}.estado`)} = 'presentada'
    and ${sql.ref(`${alias}.silencio_vence_el`)} < ${dia}::date))`;

const versionDe = (deps: DependenciasDeAcceso, fila: Fila): VersionDeDocumento => {
  const dia = hoy(deps);
  const reemplazadaEn = isoOpcional(fila.reemplazada_en);
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    documento: fila.documento as Documento,
    numero: fila.numero,
    titulo: fila.titulo,
    referencia: fila.referencia,
    cambios: fila.cambios,
    estado: fila.estado as EstadoDeVersion,
    presentacion:
      fila.presentada_el === null
        ? null
        : {
            presentadaEl: fila.presentada_el,
            constancia: fila.constancia_de_presentacion ?? "",
            presentadaPor: fila.presentada_por ?? "",
          },
    aprobacion:
      fila.aprobada_el === null
        ? null
        : { aprobadaEl: fila.aprobada_el, acto: fila.acto_de_aprobacion ?? "", aprobadaPor: fila.aprobada_por ?? "" },
    respuesta:
      fila.respondida_el === null
        ? null
        : {
            resultado: fila.resultado_de_respuesta as ResultadoDeRespuesta,
            respondidaEl: fila.respondida_el,
            constancia: fila.constancia_de_respuesta ?? "",
            respondidaPor: fila.respondida_por ?? "",
          },
    reemplazo:
      reemplazadaEn === null
        ? null
        : {
            reemplazadaEl: fila.reemplazada_el ?? fechaCivilAR(new Date(reemplazadaEn)),
            reemplazadaEn,
            reemplazadaPor: fila.reemplazada_por ?? "",
            correccion: fila.correccion,
          },
    silencio:
      fila.presentada_el === null || fila.silencio_vence_el === null
        ? null
        : silencioDeLaAR(
            {
              presentadaEl: fila.presentada_el,
              silencioVenceEl: fila.silencio_vence_el,
              aprobadaEl: fila.aprobada_el,
              reemplazadaEl: fila.reemplazada_el,
              respuesta:
                fila.respondida_el === null
                  ? null
                  : {
                      resultado: fila.resultado_de_respuesta as ResultadoDeRespuesta,
                      respondidaEl: fila.respondida_el,
                    },
            },
            dia,
          ),
    vigente: esVigente(fila, dia),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
  };
};

const recursoDe = (fila: { id: string; documento: string; empresa_id: string }) => ({
  tipo: TIPOS[fila.documento as Documento],
  id: fila.id,
  empresa: fila.empresa_id,
});

const esConcesionario = (usuario: Usuario) => usuario.roles.includes("concesionario");

/** Separación de funciones: las versiones las crea, presenta y aprueba el concesionario; un operador recibe 403. */
function exigirRolConcesionario(usuario: Usuario) {
  if (!esConcesionario(usuario)) {
    throw prohibido("El procedimiento de acceso y el convenio modelo los registra el concesionario");
  }
}

/** Un usuario concesionario de otra empresa (por ejemplo, la de un operador) no escribe los de la concesión. */
function exigirEmpresaConcesionaria(deps: DependenciasDeAcceso, usuario: Usuario) {
  if (usuario.empresa !== deps.concesion.empresa) {
    throw prohibido("El procedimiento de acceso y el convenio modelo son de la concesionaria");
  }
}

/** Serializa la numeración y las transiciones de un documento (una presentada y una aprobada a lo sumo). */
const bloquearDocumento = (trx: Trx, empresa: string, documento: Documento) =>
  sql`select pg_advisory_xact_lock(hashtext(${`acceso.versiones:${empresa}:${documento}`}))`.execute(trx);

const datosPublicados = (v: VersionDeDocumento) => ({
  versionId: v.id,
  empresaId: v.empresaId,
  documento: v.documento,
  numero: v.numero,
});

/** Una versión nueva en borrador (REQ-ACC-002 y REQ-ACC-003): un cambio no rige hasta su aprobación. */
export async function crearVersion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  documento: Documento,
  entrada: DatosDeNuevaVersion,
): Promise<VersionDeDocumento> {
  exigirRolConcesionario(usuario);
  // El alta toma la empresa del usuario autenticado, nunca del cuerpo.
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { tipo: TIPOS[documento], empresa });
  exigirEmpresaConcesionaria(deps, usuario);
  const datos = {
    titulo: entrada.titulo?.trim() ?? "",
    referencia: entrada.referencia?.trim() ?? "",
    cambios: entrada.cambios?.trim() || null,
  };
  exigirSinErrores(erroresDeNuevaVersion(datos), "La versión", "version-invalida");
  const actor = actorDe(usuario);
  try {
    return await enTransaccion(deps.db, async (trx) => {
      await bloquearDocumento(trx, empresa, documento);
      const { numero } = await trx
        .selectFrom("acceso.versiones")
        .select(sql<number>`coalesce(max(numero), 0) + 1`.as("numero"))
        .where("empresa_id", "=", empresa)
        .where("documento", "=", documento)
        .executeTakeFirstOrThrow();
      const id = nuevoId("ver");
      await trx
        .insertInto("acceso.versiones")
        .values({
          id,
          empresa_id: empresa,
          documento,
          numero,
          titulo: datos.titulo,
          referencia: datos.referencia,
          cambios: datos.cambios,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
        })
        .execute();
      const version = versionDe(deps, await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow());
      await auditarSinTextos(trx, {
        de: "version",
        actor,
        accion: "crear",
        recurso: recurso(documento, id),
        despues: version,
      });
      await publicar(trx, {
        ...EVENTOS_DE_ACCESO.versionCreada,
        datos: { ...datosPublicados(version), conservarHasta: version.conservarHasta },
      });
      return version;
    });
  } catch (error) {
    if (esDuplicado(error)) throw conflicto("Otra versión del documento se registró al mismo tiempo: reintentá");
    throw error;
  }
}

/** Carga la versión para cambiarle el estado: rol, alcance (404 de otra empresa) y empresa de la concesionaria. */
async function paraCambiar(deps: DependenciasDeAcceso, trx: Trx, usuario: Usuario, documento: Documento, id: string) {
  const fila = await consultaDeVersiones(trx)
    .where("v.id", "=", id)
    .where("v.documento", "=", documento)
    .forUpdate()
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPOS[documento], id);
  exigir(usuario, "escribir", recursoDe(fila));
  exigirEmpresaConcesionaria(deps, usuario);
  return fila;
}

/**
 * Marca como reemplazadas por `id` las versiones del documento en ese estado, y audita cada una. `desde` es la fecha
 * del acto ante la AR que las reemplaza (la presentación o la aprobación de la nueva), no la de la carga; con
 * `correccion`, cada una queda reemplazada desde su propia presentación, que fue mal cargada.
 */
async function reemplazar(
  deps: DependenciasDeAcceso,
  trx: Trx,
  usuario: Usuario,
  fila: Fila,
  estado: "presentada" | "aprobada",
  desde: string,
  correccion: string | null = null,
): Promise<string[]> {
  const anteriores = await consultaDeVersiones(trx)
    .where("v.empresa_id", "=", fila.empresa_id)
    .where("v.documento", "=", fila.documento)
    .where("v.estado", "=", estado)
    .where("v.id", "<>", fila.id)
    .forUpdate()
    .execute();
  for (const anterior of anteriores) {
    await trx
      .updateTable("acceso.versiones")
      .set({
        estado: "reemplazada",
        reemplazada_en: ahora(deps),
        reemplazada_por: fila.id,
        reemplazada_el: correccion === null ? desde : anterior.presentada_el,
        correccion,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", anterior.id)
      .execute();
    const despues = await consultaDeVersiones(trx).where("v.id", "=", anterior.id).executeTakeFirstOrThrow();
    await auditarSinTextos(trx, {
      de: "version",
      actor: actorDe(usuario),
      accion: "reemplazar",
      recurso: recurso(fila.documento as Documento, anterior.id),
      antes: versionDe(deps, anterior),
      despues: versionDe(deps, despues),
    });
  }
  return anteriores.map((a) => a.id);
}

/**
 * La versión del modelo ya tiene convenios firmados con ella. Solo pudieron firmarse mientras regía (utilizable por
 * silencio, si sigue presentada), así que una corrección no la puede dejar sin efecto desde su presentación.
 */
async function tieneConvenios(trx: Trx, versionId: string) {
  const convenio = await trx
    .selectFrom("acceso.convenios")
    .select("id")
    .where("modelo_version_id", "=", versionId)
    .limit(1)
    .executeTakeFirst();
  return convenio !== undefined;
}

/**
 * Registra la presentación de un borrador ante la AR con su fecha y constancia (contrato 7.2.3.2). Del modelo, abre
 * el reloj de 15 DH (técnico 5.4.2.3). Una presentación nueva reemplaza a la presentada que seguía pendiente desde su
 * fecha de presentación; si corrige la fecha mal cargada de aquella, la deja sin efecto desde su propia presentación.
 * La corrección solo cambia la fecha (mismo título, referencia y cambios) y no procede si la pendiente ya tiene
 * convenios firmados: 409, porque borraría hacia atrás un silencio con el que se firmó (técnico 5.4.2.3).
 */
export async function presentarVersion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  documento: Documento,
  id: string,
  entrada: Presentacion,
): Promise<VersionDeDocumento> {
  exigirRolConcesionario(usuario);
  const datos = {
    presentadaEl: entrada.presentadaEl ?? "",
    constancia: entrada.constancia?.trim() ?? "",
    correccion: entrada.correccion == null ? null : entrada.correccion.trim(),
  };
  return enTransaccion(deps.db, async (trx) => {
    await bloquearDocumento(trx, deps.concesion.empresa, documento);
    const fila = await paraCambiar(deps, trx, usuario, documento, id);
    if (fila.estado !== "borrador") throw conflicto(`La versión ya está ${fila.estado}: solo se presenta un borrador`);
    // FOR UPDATE: un convenio que se registra a la vez con la pendiente la lee FOR SHARE, así que uno espera al otro y
    // la lectura de sus convenios de abajo ve lo confirmado.
    const pendiente = await consultaDeVersiones(trx)
      .where("v.empresa_id", "=", fila.empresa_id)
      .where("v.documento", "=", documento)
      .where("v.estado", "=", "presentada")
      .forUpdate()
      .executeTakeFirst();
    if (datos.correccion !== null && !pendiente) {
      throw conflicto("No hay una presentación pendiente del documento cuya fecha corregir");
    }
    const errores = erroresDePresentacion(datos, hoy(deps), pendiente?.presentada_el ?? null);
    if (datos.correccion !== null && pendiente && !errores.some((e) => e.campo === "correccion")) {
      errores.push(...erroresDeCorreccion(fila, pendiente));
    }
    exigirSinErrores(errores, "La presentación", "presentacion-invalida");
    if (datos.correccion !== null && pendiente && (await tieneConvenios(trx, pendiente.id))) {
      throw conflicto(
        "La presentación pendiente ya tiene convenios firmados con ella como utilizable por silencio: corregir su fecha " +
          "la dejaría sin efecto hacia atrás (técnico 5.4.2.3). Presentá la versión nueva sin corrección.",
      );
    }
    const reemplazadas = await reemplazar(deps, trx, usuario, fila, "presentada", datos.presentadaEl, datos.correccion);
    const silencioVenceEl = documento === "convenio_modelo" ? vencimientoDelSilencio(datos.presentadaEl) : null;
    await trx
      .updateTable("acceso.versiones")
      .set({
        estado: "presentada",
        presentada_el: datos.presentadaEl,
        constancia_de_presentacion: datos.constancia,
        presentada_por: actorDe(usuario),
        silencio_vence_el: silencioVenceEl,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const version = versionDe(deps, await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow());
    await auditarSinTextos(trx, {
      de: "version",
      actor: actorDe(usuario),
      accion: "presentar",
      recurso: recurso(documento, id),
      antes: versionDe(deps, fila),
      despues: version,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.versionPresentada,
      datos: {
        ...datosPublicados(version),
        presentadaEl: datos.presentadaEl,
        silencioVenceEl,
        reemplazaA: reemplazadas,
        correccion: datos.correccion,
      },
    });
    return version;
  });
}

/**
 * Registra el acto de aprobación de la AR sobre una versión presentada. Pasa a ser la única aprobada vigente: la
 * aprobada anterior queda reemplazada (contrato 7.2.3.2: rige desde su aprobación).
 */
export async function aprobarVersion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  documento: Documento,
  id: string,
  entrada: Aprobacion,
): Promise<VersionDeDocumento> {
  exigirRolConcesionario(usuario);
  const datos = { aprobadaEl: entrada.aprobadaEl ?? "", acto: entrada.acto?.trim() ?? "" };
  return enTransaccion(deps.db, async (trx) => {
    await bloquearDocumento(trx, deps.concesion.empresa, documento);
    const fila = await paraCambiar(deps, trx, usuario, documento, id);
    if (fila.estado !== "presentada" || fila.presentada_el === null) {
      throw conflicto(`La versión está ${fila.estado}: solo se aprueba una versión presentada`);
    }
    const vigente = await consultaDeVersiones(trx)
      .where("v.empresa_id", "=", fila.empresa_id)
      .where("v.documento", "=", documento)
      .where("v.estado", "=", "aprobada")
      .executeTakeFirst();
    exigirSinErrores(
      erroresDeAprobacion(datos, {
        presentadaEl: fila.presentada_el,
        hoy: hoy(deps),
        aprobadaAnteriorEl: vigente?.aprobada_el ?? null,
      }),
      "La aprobación",
      "aprobacion-invalida",
    );
    const [reemplazaA = null] = await reemplazar(deps, trx, usuario, fila, "aprobada", datos.aprobadaEl);
    await trx
      .updateTable("acceso.versiones")
      .set({
        estado: "aprobada",
        aprobada_el: datos.aprobadaEl,
        acto_de_aprobacion: datos.acto,
        aprobada_por: actorDe(usuario),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const version = versionDe(deps, await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow());
    await auditarSinTextos(trx, {
      de: "version",
      actor: actorDe(usuario),
      accion: "aprobar",
      recurso: recurso(documento, id),
      antes: versionDe(deps, fila),
      despues: version,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.versionAprobada,
      datos: { ...datosPublicados(version), aprobadaEl: datos.aprobadaEl, reemplazaA },
    });
    return version;
  });
}

/**
 * Registra la respuesta de la AR que observa o rechaza una versión presentada, con su fecha y su constancia (técnico
 * 5.4.2.3; contrato 7.2.3.2). Del modelo, si llega dentro de los 15 DH corta el silencio: la versión no queda
 * utilizable ni rige. Si llega después, no borra que fue utilizable por silencio (los convenios firmados mientras tanto
 * usaron un modelo que regía), pero la versión deja de regir desde la respuesta («Interpretación: validar con el
 * asesor»: el pliego no dice qué efecto tiene una respuesta tardía). Una observada o rechazada no se aprueba: el cambio
 * es una versión nueva.
 */
export async function responderVersion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  documento: Documento,
  id: string,
  entrada: Respuesta,
): Promise<VersionDeDocumento> {
  exigirRolConcesionario(usuario);
  const datos: Respuesta = {
    resultado: entrada.resultado,
    respondidaEl: entrada.respondidaEl ?? "",
    constancia: entrada.constancia?.trim() ?? "",
  };
  return enTransaccion(deps.db, async (trx) => {
    await bloquearDocumento(trx, deps.concesion.empresa, documento);
    const fila = await paraCambiar(deps, trx, usuario, documento, id);
    if (fila.estado !== "presentada" || fila.presentada_el === null) {
      throw conflicto(`La versión está ${fila.estado}: la AR responde sobre una versión presentada`);
    }
    exigirSinErrores(
      erroresDeRespuesta(datos, { presentadaEl: fila.presentada_el, hoy: hoy(deps) }),
      "La respuesta de la AR",
      "respuesta-invalida",
    );
    await trx
      .updateTable("acceso.versiones")
      .set({
        estado: datos.resultado,
        respondida_el: datos.respondidaEl,
        resultado_de_respuesta: datos.resultado,
        constancia_de_respuesta: datos.constancia,
        respondida_por: actorDe(usuario),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const version = versionDe(deps, await consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow());
    await auditarSinTextos(trx, {
      de: "version",
      actor: actorDe(usuario),
      accion: "responder",
      recurso: recurso(documento, id),
      antes: versionDe(deps, fila),
      despues: version,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.versionRespondida,
      datos: {
        ...datosPublicados(version),
        resultado: datos.resultado,
        respondidaEl: datos.respondidaEl,
        enPlazo: fila.silencio_vence_el === null ? null : datos.respondidaEl <= fila.silencio_vence_el,
      },
    });
    return version;
  });
}

/**
 * Una versión por id. La vigente la lee cualquier usuario autenticado; un borrador, una presentada o una reemplazada,
 * solo el concesionario con la empresa en su alcance. Para cualquier otro, 404: no se confirma que exista.
 */
export async function leerVersion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  documento: Documento,
  id: string,
): Promise<VersionDeDocumento> {
  const fila = await consultaDeVersiones(deps.db)
    .where("v.id", "=", id)
    .where("v.documento", "=", documento)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPOS[documento], id);
  if (!esVigente(fila, hoy(deps))) {
    if (!esConcesionario(usuario)) throw noEncontrado(TIPOS[documento], id);
    exigir(usuario, "leer", recursoDe(fila));
  }
  return versionDe(deps, fila);
}

/**
 * Alcance del concesionario sobre las versiones, en SQL: son de toda la concesión (sin línea ni ramal), así que un
 * usuario restringido a algunas líneas o ramales no las ve, como en `exigir`.
 */
export function condicionDeAlcanceDeVersiones(alcance: Alcance, alias: string) {
  if (alcance.lineas !== SIN_RESTRICCION || alcance.ramales !== SIN_RESTRICCION) return sql<boolean>`false`;
  if (alcance.empresas === SIN_RESTRICCION) return sql<boolean>`true`;
  return sql<boolean>`${sql.ref(`${alias}.empresa_id`)} = any(${[...alcance.empresas]}::text[])`;
}

export type FiltroDeVersiones = { estado?: EstadoDeVersion; despuesDe?: string; limite?: number };

/** Versiones del documento que el usuario puede ver, filtradas en la consulta, de a páginas por id. */
export async function listarVersiones(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  documento: Documento,
  filtro: FiltroDeVersiones = {},
): Promise<{ versiones: VersionDeDocumento[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const vigente = condicionDeVigente("v", hoy(deps));
  const visible = esConcesionario(usuario)
    ? sql<boolean>`(${vigente} or ${condicionDeAlcanceDeVersiones(alcance, "v")})`
    : vigente;
  let consulta = consultaDeVersiones(deps.db)
    .where("v.documento", "=", documento)
    .where(visible)
    .orderBy("v.id")
    .limit(limite + 1);
  if (filtro.estado) consulta = consulta.where("v.estado", "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("v.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    versiones: pagina.map((fila) => versionDe(deps, fila)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** La versión aprobada vigente del documento, bloqueada para que no la reemplacen en la misma transacción. */
export async function aprobadaVigente(deps: DependenciasDeAcceso, trx: Trx, documento: Documento) {
  return (
    (await trx
      .selectFrom("acceso.versiones")
      .select(["id", "numero"])
      .where("empresa_id", "=", deps.concesion.empresa)
      .where("documento", "=", documento)
      .where("estado", "=", "aprobada")
      .forShare()
      .executeTakeFirst()) ?? null
  );
}

export type PendienteDeTransicion = {
  documento: Documento;
  nombre: string;
  fuente: string;
  /** Última versión registrada, si hay alguna (todavía sin presentar). */
  ultimaVersion: { id: string; numero: number; estado: EstadoDeVersion } | null;
  /** Desde la TdP sin presentación: exposición de 1.000 UP por día (anexo IV 5.5); antes, `null`. */
  atraso: AtrasoDesdeLaTdP | null;
};

const FUENTES: Record<Documento, string> = {
  procedimiento: "Contrato 5.2.1 inc. 5 y 7.2.3.2; anexo IV 5.5",
  convenio_modelo: "Técnico 2.1.1.8 y 5.4.2.3; contrato 5.2.1 inc. 5; anexo IV 5.5",
};

/**
 * Lista de pendientes de la transición del acceso abierto (REQ-ACC-002 y REQ-ACC-003): cada documento sigue en la
 * lista hasta registrar su presentación ante la AR; desde la TdP sin presentación, con su exposición en UP.
 */
export async function pendientesDeLaTransicion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
): Promise<{ pendientes: PendienteDeTransicion[] }> {
  exigirRolConcesionario(usuario);
  const empresa = deps.concesion.empresa;
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  if (!dentroDeLaConcesion(alcance, empresa)) return { pendientes: [] };
  const filas = await deps.db
    .selectFrom("acceso.versiones")
    .select(["id", "documento", "numero", "estado", "presentada_el"])
    .where("empresa_id", "=", empresa)
    .orderBy("numero", "desc")
    .execute();
  const dia = hoy(deps);
  const pendientes = DOCUMENTOS.flatMap((documento): PendienteDeTransicion[] => {
    const delDocumento = filas.filter((f) => f.documento === documento);
    if (delDocumento.some((f) => f.presentada_el !== null)) return [];
    const ultima = delDocumento[0];
    return [
      {
        documento,
        nombre: NOMBRES_DE_DOCUMENTO[documento],
        fuente: FUENTES[documento],
        ultimaVersion: ultima
          ? { id: ultima.id, numero: ultima.numero, estado: ultima.estado as EstadoDeVersion }
          : null,
        atraso: atrasoDesdeLaTdP(deps.concesion.tomaDePosesion, dia),
      },
    ];
  });
  return { pendientes };
}

const dentroDeLaConcesion = (alcance: Alcance, empresa: string) =>
  alcance.lineas === SIN_RESTRICCION &&
  alcance.ramales === SIN_RESTRICCION &&
  (alcance.empresas === SIN_RESTRICCION || alcance.empresas.includes(empresa));
