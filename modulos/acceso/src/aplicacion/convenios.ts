// Casos de uso de los convenios de circulación (REQ-ACC-003 y REQ-ACC-005; contrato 5.2.2 inc. 4, 5.2.4 y 7.2.5.1;
// técnico 2.1.1.8, 5.4.2.1 y 5.4.2.3). El convenio de una solicitud aprobada se registra firmado por las dos partes,
// con las cuatro cláusulas obligatorias y una versión existente del convenio modelo; su firma cumple el reloj de 60
// días y, si fue en la transición, rige desde la TdP. Lo registra el concesionario (separación de funciones) y no se
// modifica. La versión del modelo con la que se firma tiene que haber regido a la fecha de la firma (aprobada o
// utilizable por silencio). Si nunca se aprobó y después de la firma se aprueba otra, el convenio queda «a ajustar»
// hasta registrar la adenda que lo lleva al modelo aprobado (técnico 5.4.2.3); cuentan las fechas, no los números.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type DatosDeConvenio,
  erroresDeConvenio,
  estadoDelPlazo,
  fechaDeFirma,
  type PlazoDelConvenio,
  relojDelConvenio,
  vigenteDesde,
} from "../dominio/convenios.ts";
import { type ErrorDeCampo, exigirSinErrores, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe, exigirSeparacionDeFunciones } from "../dominio/separacion.ts";
import { necesitaAjuste, type ResultadoDeRespuesta, vigenteALaFecha } from "../dominio/versiones.ts";
import {
  ahora,
  alcanceDeLectura,
  comoTexto,
  comoTextoOpcional,
  condicionDeAlcance,
  type Db,
  type DependenciasDeAcceso,
  esDuplicado,
  hoy,
  iso,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { consultaDeOperadores } from "./operadores.ts";
import { alcanceDeSolicitud } from "./solicitudes.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

export type NuevoConvenio = DatosDeConvenio & { solicitudId: string };

/** Versión del modelo, por id y número. */
export type ReferenciaDeVersion = { id: string; numero: number };

export type Adenda = {
  id: string;
  /** Versión aprobada del modelo a la que ajusta el convenio. */
  modeloVersionId: string;
  firmadaEl: string;
  referencia: string;
  registradoPor: string;
  registradoEn: string;
};

export type NuevaAdenda = { modeloVersionId: string; firmadaEl: string; referencia: string };

export type Convenio = Omit<DatosDeConvenio, "modeloVersionId"> & {
  id: string;
  solicitudId: string;
  operadorId: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  /** Versión del modelo que usa; `null` solo en convenios registrados antes de versionar el modelo. */
  modeloVersionId: string | null;
  /** Número de la versión del modelo (`v1`, `v2`…), o el texto que se guardaba antes de versionarlo. */
  modeloVersion: string;
  /** Firma de la segunda parte. */
  firmadoEl: string;
  /** La TdP si se firmó en la transición (contrato 5.2.4); si no, la firma. */
  vigenteDesde: string;
  /** El reloj de 60 días de la solicitud, cumplido por esta firma. */
  plazo: PlazoDelConvenio;
  /**
   * Técnico 5.4.2.3: firmado con una versión del modelo que nunca se aprobó y con otra aprobada, la diferencia de
   * versión hasta registrar la adenda; si no, `null`.
   */
  ajuste: { firmadoCon: ReferenciaDeVersion; aprobado: ReferenciaDeVersion } | null;
  adendas: Adenda[];
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
};

const TIPO = "Convenio de circulación";
const recurso = (id: string) => `acceso.convenio/${id}`;

/** Hay una adenda registrada sobre el convenio `c`. */
const conAdenda = sql<boolean>`exists (select 1 from acceso.adendas a where a.convenio_id = c.id)`;

/**
 * Desde qué día la versión `mv` fue utilizable por silencio (la regla de `silencioDeLaAR`), o `null`: sus 15 DH
 * vencieron sin que la AR la aprobara, observara o rechazara ni otra la reemplazara dentro del plazo (técnico 5.4.2.3).
 */
const modeloUtilizableDesde = sql<string | null>`(case when mv.silencio_vence_el is not null
  and (mv.aprobada_el is null or mv.aprobada_el > mv.silencio_vence_el)
  and (mv.respondida_el is null or mv.respondida_el > mv.silencio_vence_el)
  and (mv.reemplazada_el is null or mv.reemplazada_el > mv.silencio_vence_el)
  then mv.silencio_vence_el + 1 end)`;

/**
 * La regla de `necesitaAjuste` en SQL, para filtrar el listado de convenios a ajustar en la consulta: firmado con una
 * versión `mv` que nunca se aprobó, la aprobada vigente `va` es otra y, si `mv` era utilizable al firmar, `va` se
 * aprobó después de la firma.
 */
const aAjustar = sql<boolean>`(mv.id is not null and mv.aprobada_el is null and va.id is not null
  and va.id <> mv.id and not ${conAdenda}
  and (${modeloUtilizableDesde} is null or ${modeloUtilizableDesde} > c.firmado_el
    or va.aprobada_el is null or va.aprobada_el > c.firmado_el))`;

type AdendaGuardada = Adenda;

/** Convenios con su versión del modelo y la aprobada vigente. */
function consultaDeConvenios(db: Db | Trx) {
  return db
    .selectFrom("acceso.convenios as c")
    .innerJoin("acceso.solicitudes as s", "s.id", "c.solicitud_id")
    .leftJoin("acceso.versiones as mv", "mv.id", "c.modelo_version_id")
    .leftJoin("acceso.versiones as va", (join) =>
      join
        .onRef("va.empresa_id", "=", "mv.empresa_id")
        .on("va.documento", "=", "convenio_modelo")
        .on("va.estado", "=", "aprobada"),
    )
    .select([
      "c.id",
      "c.solicitud_id",
      "c.operador_id",
      "c.empresa_id",
      "c.operador_empresa_id",
      "c.linea",
      comoTexto("c", "firmado_por_operador_el"),
      comoTexto("c", "firmado_por_concesionario_el"),
      comoTexto("c", "firmado_el"),
      comoTexto("c", "vigente_desde"),
      "c.clausula_acceso",
      "c.clausula_seguridad_y_mantenimiento",
      "c.clausula_peaje",
      "c.clausula_resolucion_de_conflictos",
      "c.modelo_version",
      "c.modelo_version_id",
      "mv.numero as modelo_numero",
      comoTextoOpcional("mv", "aprobada_el"),
      sql<string | null>`${modeloUtilizableDesde}::text`.as("modelo_utilizable_desde"),
      "va.id as aprobado_id",
      "va.numero as aprobado_numero",
      sql<string | null>`va.aprobada_el::text`.as("aprobado_aprobada_el"),
      comoTexto("c", "conservar_hasta"),
      "c.registrado_por",
      "c.registrado_en",
      "s.resuelta_en as aprobada_en",
      conAdenda.as("con_adenda"),
      sql<AdendaGuardada[]>`coalesce((
        select json_agg(json_build_object('id', a.id, 'modeloVersionId', a.modelo_version_id,
          'firmadaEl', a.firmada_el::text, 'referencia', a.referencia, 'registradoPor', a.registrado_por,
          'registradoEn', a.registrado_en) order by a.registrado_en, a.id)
        from acceso.adendas a where a.convenio_id = c.id), '[]'::json)`.as("adendas"),
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeConvenios>["executeTakeFirstOrThrow"]>>;

function ajusteDe(fila: Fila): Convenio["ajuste"] {
  const firmadoCon =
    fila.modelo_version_id === null || fila.modelo_numero === null
      ? null
      : {
          id: fila.modelo_version_id,
          numero: fila.modelo_numero,
          aprobadaEl: fila.aprobada_el,
          utilizableDesde: fila.modelo_utilizable_desde,
        };
  const aprobado =
    fila.aprobado_id === null || fila.aprobado_numero === null
      ? null
      : { id: fila.aprobado_id, numero: fila.aprobado_numero, aprobadaEl: fila.aprobado_aprobada_el };
  if (
    !firmadoCon ||
    !aprobado ||
    !necesitaAjuste({ firmadoCon, aprobado, firmadoEl: fila.firmado_el, conAdenda: fila.con_adenda })
  ) {
    return null;
  }
  return {
    firmadoCon: { id: firmadoCon.id, numero: firmadoCon.numero },
    aprobado: { id: aprobado.id, numero: aprobado.numero },
  };
}

const convenioDe = (deps: DependenciasDeAcceso, fila: Fila): Convenio => ({
  id: fila.id,
  solicitudId: fila.solicitud_id,
  operadorId: fila.operador_id,
  empresaId: fila.empresa_id,
  operadorEmpresaId: fila.operador_empresa_id,
  linea: fila.linea,
  firmadoPorOperadorEl: fila.firmado_por_operador_el,
  firmadoPorConcesionarioEl: fila.firmado_por_concesionario_el,
  firmadoEl: fila.firmado_el,
  vigenteDesde: fila.vigente_desde,
  clausulas: {
    acceso: fila.clausula_acceso,
    seguridadYMantenimiento: fila.clausula_seguridad_y_mantenimiento,
    peaje: fila.clausula_peaje,
    resolucionDeConflictos: fila.clausula_resolucion_de_conflictos,
  },
  modeloVersionId: fila.modelo_version_id,
  modeloVersion: fila.modelo_version,
  plazo: estadoDelPlazo(relojDelConvenio(new Date(fila.aprobada_en as Date), fila.firmado_el), ahora(deps)),
  ajuste: ajusteDe(fila),
  adendas: fila.adendas.map((a) => ({ ...a, registradoEn: iso(a.registradoEn) })),
  conservarHasta: fila.conservar_hasta,
  registradoPor: fila.registrado_por,
  registradoEn: iso(fila.registrado_en),
});

const alcanceDe = (fila: { id: string; operador_empresa_id: string; linea: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.operador_empresa_id,
  linea: fila.linea,
});

/** Hechos de una versión del modelo leída de la base, para `vigenteALaFecha`. */
const hechosDe = (v: {
  presentada_el: string | null;
  silencio_vence_el: string | null;
  aprobada_el: string | null;
  reemplazada_el: string | null;
  respondida_el: string | null;
  resultado_de_respuesta: string | null;
}) => ({
  presentadaEl: v.presentada_el,
  silencioVenceEl: v.silencio_vence_el,
  aprobadaEl: v.aprobada_el,
  reemplazadaEl: v.reemplazada_el,
  respuesta:
    v.respondida_el === null
      ? null
      : { resultado: v.resultado_de_respuesta as ResultadoDeRespuesta, respondidaEl: v.respondida_el },
});

/** Registra el convenio firmado de una solicitud aprobada (REQ-ACC-005). */
export async function registrarConvenio(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: NuevoConvenio,
): Promise<Convenio> {
  const datos: DatosDeConvenio = {
    firmadoPorOperadorEl: entrada.firmadoPorOperadorEl ?? "",
    firmadoPorConcesionarioEl: entrada.firmadoPorConcesionarioEl ?? "",
    clausulas: {
      acceso: entrada.clausulas?.acceso?.trim() ?? "",
      seguridadYMantenimiento: entrada.clausulas?.seguridadYMantenimiento?.trim() ?? "",
      peaje: entrada.clausulas?.peaje?.trim() ?? "",
      resolucionDeConflictos: entrada.clausulas?.resolucionDeConflictos?.trim() ?? "",
    },
    modeloVersionId: entrada.modeloVersionId?.trim() ?? "",
  };
  try {
    return await enTransaccion(deps.db, async (trx) => {
      const solicitud = await trx
        .selectFrom("acceso.solicitudes as s")
        .select(["s.id", "s.operador_empresa_id", "s.linea", "s.estado", "s.resuelta_en", "s.registrado_por"])
        .where("s.id", "=", entrada.solicitudId)
        .forUpdate()
        .executeTakeFirst();
      if (!solicitud) throw noEncontrado("Solicitud de acceso", entrada.solicitudId);
      exigir(usuario, "escribir", alcanceDeSolicitud(solicitud));
      exigirSeparacionDeFunciones({
        usuario,
        operadorEmpresaId: solicitud.operador_empresa_id,
        empresaConcesionaria: deps.concesion.empresa,
        cargadoPor: solicitud.registrado_por,
      });
      if (solicitud.estado !== "aprobada" || !solicitud.resuelta_en) {
        throw new ErrorDeDominio({
          codigo: "solicitud-no-aprobada",
          titulo: "La solicitud no está aprobada",
          estado: 422,
          detalle: "El convenio de circulación se registra sobre una solicitud aprobada (técnico 5.4.2.1)",
          errores: [{ campo: "solicitudId", mensaje: "Solicitud aprobada" }],
        });
      }
      const existente = await trx
        .selectFrom("acceso.convenios")
        .select("id")
        .where("solicitud_id", "=", solicitud.id)
        .executeTakeFirst();
      if (existente) throw conflicto("La solicitud ya tiene su convenio registrado");
      const aprobadaEn = new Date(solicitud.resuelta_en);
      const errores = erroresDeConvenio(datos, { aprobadaEn, hoy: hoy(deps) });
      // REQ-ACC-003 y REQ-ACC-005: el convenio solo se registra con una versión existente del convenio modelo. Se lee
      // con FOR SHARE para que una aprobación, un reemplazo o una corrección concurrente no la cambie a mitad del
      // registro.
      const modelo = errores.some((e) => e.campo === "modeloVersionId")
        ? null
        : await trx
            .selectFrom("acceso.versiones as v")
            .select([
              "v.id",
              "v.numero",
              comoTextoOpcional("v", "presentada_el"),
              comoTextoOpcional("v", "silencio_vence_el"),
              comoTextoOpcional("v", "aprobada_el"),
              comoTextoOpcional("v", "reemplazada_el"),
              comoTextoOpcional("v", "respondida_el"),
              "v.resultado_de_respuesta",
            ])
            .where("v.id", "=", datos.modeloVersionId)
            .where("v.documento", "=", "convenio_modelo")
            .forShare()
            .executeTakeFirst();
      if (!modelo && !errores.some((e) => e.campo === "modeloVersionId")) {
        errores.push({ campo: "modeloVersionId", mensaje: "Versión existente del convenio modelo (REQ-ACC-003)" });
      }
      // Técnico 5.4.2.3: se firma con el modelo que rige, el aprobado o el utilizable por silencio de la AR. Un
      // borrador, una presentada en curso, una observada o rechazada, o una ya reemplazada a la fecha de la firma, no.
      const firmasValidas = !errores.some((e) => e.campo.startsWith("firmadoPor"));
      if (modelo && firmasValidas && !vigenteALaFecha(hechosDe(modelo), fechaDeFirma(datos))) {
        errores.push({
          campo: "modeloVersionId",
          mensaje: "Versión del convenio modelo vigente a la fecha de la firma: aprobada o utilizable por silencio",
        });
      }
      exigirSinErrores(errores, "El convenio", "convenio-invalido");
      if (!modelo) throw new Error("Inalcanzable: la versión del modelo se validó arriba");
      const operador = await consultaDeOperadores(trx)
        .where("o.operador_empresa_id", "=", solicitud.operador_empresa_id)
        .where("o.linea", "=", solicitud.linea)
        .executeTakeFirstOrThrow();

      const id = nuevoId("cnv");
      const firmadoEl = fechaDeFirma(datos);
      const actor = actorDe(usuario);
      await trx
        .insertInto("acceso.convenios")
        .values({
          id,
          empresa_id: usuario.empresa,
          operador_empresa_id: solicitud.operador_empresa_id,
          linea: solicitud.linea,
          solicitud_id: solicitud.id,
          operador_id: operador.id,
          firmado_por_operador_el: datos.firmadoPorOperadorEl,
          firmado_por_concesionario_el: datos.firmadoPorConcesionarioEl,
          firmado_el: firmadoEl,
          vigente_desde: vigenteDesde(firmadoEl, deps.concesion.tomaDePosesion),
          clausula_acceso: datos.clausulas.acceso,
          clausula_seguridad_y_mantenimiento: datos.clausulas.seguridadYMantenimiento,
          clausula_peaje: datos.clausulas.peaje,
          clausula_resolucion_de_conflictos: datos.clausulas.resolucionDeConflictos,
          modelo_version: `v${modelo.numero}`,
          modelo_version_id: modelo.id,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
        })
        .execute();
      const convenio = convenioDe(
        deps,
        await consultaDeConvenios(trx).where("c.id", "=", id).executeTakeFirstOrThrow(),
      );
      await auditarSinTextos(trx, { de: "convenio", actor, accion: "crear", recurso: recurso(id), despues: convenio });
      await publicar(trx, {
        ...EVENTOS_DE_ACCESO.convenioRegistrado,
        datos: {
          convenioId: id,
          solicitudId: convenio.solicitudId,
          operadorId: convenio.operadorId,
          empresaId: convenio.empresaId,
          operadorEmpresaId: convenio.operadorEmpresaId,
          linea: convenio.linea,
          firmadoEl: convenio.firmadoEl,
          vigenteDesde: convenio.vigenteDesde,
          modeloVersion: convenio.modeloVersion,
          modeloVersionId: modelo.id,
          firmadoATiempo: convenio.plazo.aTiempo === true,
          conservarHasta: convenio.conservarHasta,
        },
      });
      return convenio;
    });
  } catch (error) {
    if (esDuplicado(error)) throw conflicto("La solicitud ya tiene su convenio registrado");
    throw error;
  }
}

/** Un convenio por id, si el usuario lo puede ver; si no existe o es de otro operador, 404. */
export async function leerConvenio(deps: DependenciasDeAcceso, usuario: Usuario, id: string): Promise<Convenio> {
  const fila = await consultaDeConvenios(deps.db).where("c.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return convenioDe(deps, fila);
}

export type FiltroDeConvenios = {
  linea?: string;
  /** `true`: solo los convenios a ajustar al modelo aprobado (técnico 5.4.2.3); `false`: los que no. */
  aAjustar?: boolean;
  despuesDe?: string;
  limite?: number;
};

/** Convenios que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarConvenios(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  filtro: FiltroDeConvenios = {},
): Promise<{ convenios: Convenio[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeConvenios(deps.db)
    .where(condicionDeAlcance(alcance, "c"))
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("c.linea", "=", filtro.linea);
  if (filtro.aAjustar !== undefined) {
    consulta = consulta.where(filtro.aAjustar ? aAjustar : sql<boolean>`not ${aAjustar}`);
  }
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    convenios: pagina.map((fila) => convenioDe(deps, fila)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Faltas de una adenda de ajuste, todas juntas. */
function erroresDeAdenda(
  datos: NuevaAdenda,
  contexto: { aprobado: { id: string; aprobada_el: string } | null; firmadoEl: string; hoy: string },
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const { aprobado } = contexto;
  if (!aprobado || datos.modeloVersionId !== aprobado.id) {
    errores.push({ campo: "modeloVersionId", mensaje: "La versión aprobada vigente del convenio modelo" });
  }
  if (!fechaValida(datos.firmadaEl)) {
    errores.push({ campo: "firmadaEl", mensaje: "Fecha de la firma de la adenda como AAAA-MM-DD" });
  } else if (datos.firmadaEl < contexto.firmadoEl || (aprobado && datos.firmadaEl < aprobado.aprobada_el)) {
    errores.push({ campo: "firmadaEl", mensaje: "La adenda no es anterior al convenio ni a la aprobación del modelo" });
  } else if (datos.firmadaEl > contexto.hoy) {
    errores.push({ campo: "firmadaEl", mensaje: "La adenda no es posterior a hoy" });
  }
  if (datos.referencia.trim() === "" || datos.referencia.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "referencia", mensaje: "Referencia de la adenda firmada" });
  }
  return errores;
}

/**
 * Registra la adenda que ajusta un convenio «a ajustar» al modelo aprobado vigente (técnico 5.4.2.3). La registra el
 * concesionario (separación de funciones); el convenio sale del listado de convenios a ajustar.
 */
export async function registrarAdenda(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  convenioId: string,
  entrada: NuevaAdenda,
): Promise<Convenio> {
  const datos: NuevaAdenda = {
    modeloVersionId: entrada.modeloVersionId?.trim() ?? "",
    firmadaEl: entrada.firmadaEl ?? "",
    referencia: entrada.referencia?.trim() ?? "",
  };
  return enTransaccion(deps.db, async (trx) => {
    // Los convenios no admiten UPDATE (ni su bloqueo FOR UPDATE para crm_app): un lock consultivo ordena dos adendas.
    await sql`select pg_advisory_xact_lock(hashtext(${`acceso.convenio:${convenioId}`}))`.execute(trx);
    const fila = await consultaDeConvenios(trx).where("c.id", "=", convenioId).executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, convenioId);
    exigir(usuario, "escribir", alcanceDe(fila));
    exigirSeparacionDeFunciones({
      usuario,
      operadorEmpresaId: fila.operador_empresa_id,
      empresaConcesionaria: deps.concesion.empresa,
      cargadoPor: fila.registrado_por,
    });
    const antes = convenioDe(deps, fila);
    if (!antes.ajuste) throw conflicto("El convenio no está a ajustar: ya usa el modelo aprobado o tiene su adenda");
    const aprobado = await trx
      .selectFrom("acceso.versiones as v")
      .select(["v.id", comoTexto("v", "aprobada_el")])
      .where("v.id", "=", antes.ajuste.aprobado.id)
      .where("v.estado", "=", "aprobada")
      .forShare()
      .executeTakeFirst();
    exigirSinErrores(
      erroresDeAdenda(datos, { aprobado: aprobado ?? null, firmadoEl: fila.firmado_el, hoy: hoy(deps) }),
      "La adenda",
      "adenda-invalida",
    );
    const id = nuevoId("ade");
    const actor = actorDe(usuario);
    const conservar = conservarHasta(deps.concesion.finDeConcesion);
    await trx
      .insertInto("acceso.adendas")
      .values({
        id,
        empresa_id: usuario.empresa,
        operador_empresa_id: fila.operador_empresa_id,
        linea: fila.linea,
        convenio_id: fila.id,
        modelo_version_id: datos.modeloVersionId,
        firmada_el: datos.firmadaEl,
        referencia: datos.referencia,
        conservar_hasta: conservar,
        registrado_por: actor,
      })
      .execute();
    const despues = convenioDe(
      deps,
      await consultaDeConvenios(trx).where("c.id", "=", convenioId).executeTakeFirstOrThrow(),
    );
    await auditarSinTextos(trx, {
      de: "convenio",
      actor,
      accion: "ajustar",
      recurso: recurso(convenioId),
      antes,
      despues,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.adendaRegistrada,
      datos: {
        adendaId: id,
        convenioId,
        empresaId: usuario.empresa,
        operadorEmpresaId: fila.operador_empresa_id,
        linea: fila.linea,
        modeloVersionId: datos.modeloVersionId,
        firmadaEl: datos.firmadaEl,
        conservarHasta: conservar,
      },
    });
    return despues;
  });
}
