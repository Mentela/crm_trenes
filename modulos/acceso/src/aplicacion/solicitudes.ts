// Casos de uso de las solicitudes de acceso (REQ-ACC-001 y REQ-ACC-005; técnico 5.4.1 y 5.4.2.1). El operador crea y
// lee sus solicitudes: la empresa sale del usuario autenticado, nunca del cuerpo. Aprobar o rechazar es del
// concesionario (separación de funciones). Una solicitud de un operador sin inscripción vigente en el RNOF se recibe,
// pero no se aprueba, y su rechazo cita ese motivo (contrato 7.2.1.1). Aprobar abre el reloj de 60 días corridos para
// firmar el convenio.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { EstadoDeSolicitud, MotivoDeRechazo } from "../dominio/catalogos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { estadoDelPlazo, type PlazoDelConvenio, relojDelConvenio } from "../dominio/convenios.ts";
import { exigirSinErrores, faltaParaAprobar, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe, exigirSeparacionDeFunciones } from "../dominio/separacion.ts";
import {
  ahora,
  alcanceDeLectura,
  comoTexto,
  comoTextoOpcional,
  condicionDeAlcance,
  type Db,
  type DependenciasDeAcceso,
  exigirLineaDeLaRed,
  hoy,
  iso,
  isoOpcional,
  limiteDeListado,
  type Trx,
} from "./comun.ts";
import { consultaDeOperadores, operadorDe } from "./operadores.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import { aprobadaVigente } from "./versiones.ts";

export type NuevaSolicitud = { linea: string; descripcion: string };

export type Rechazo = { motivo: MotivoDeRechazo; fundamento: string };

export type Solicitud = {
  id: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  descripcion: string;
  /** Versión aprobada del procedimiento con la que se tramita (REQ-ACC-002); `null` si no había ninguna aprobada. */
  procedimientoVersion: { id: string; numero: number } | null;
  estado: EstadoDeSolicitud;
  recibidaEn: string;
  resueltaPor: string | null;
  resueltaEn: string | null;
  rechazo: Rechazo | null;
  /** Reloj de 60 días para firmar el convenio (técnico 5.4.2.1), desde la aprobación; `null` si no se aprobó. */
  plazoDelConvenio: PlazoDelConvenio | null;
  convenioId: string | null;
  conservarHasta: string;
  version: number;
  registradoPor: string;
};

const TIPO = "Solicitud de acceso";
const recurso = (id: string) => `acceso.solicitud/${id}`;

function consultaDeSolicitudes(db: Db | Trx) {
  return db
    .selectFrom("acceso.solicitudes as s")
    .leftJoin("acceso.convenios as c", "c.solicitud_id", "s.id")
    .leftJoin("acceso.versiones as p", "p.id", "s.procedimiento_version_id")
    .select([
      "s.id",
      "s.empresa_id",
      "s.operador_empresa_id",
      "s.linea",
      "s.descripcion",
      "s.procedimiento_version_id",
      "p.numero as procedimiento_numero",
      "s.estado",
      "s.recibida_en",
      "s.resuelta_por",
      "s.resuelta_en",
      "s.motivo_rechazo",
      "s.fundamento_rechazo",
      comoTexto("s", "conservar_hasta"),
      "s.version",
      "s.registrado_por",
      "c.id as convenio_id",
      comoTextoOpcional("c", "firmado_el"),
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeSolicitudes>["executeTakeFirstOrThrow"]>>;

const solicitudDe = (deps: DependenciasDeAcceso, fila: Fila): Solicitud => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  operadorEmpresaId: fila.operador_empresa_id,
  linea: fila.linea,
  descripcion: fila.descripcion,
  procedimientoVersion:
    fila.procedimiento_version_id === null || fila.procedimiento_numero === null
      ? null
      : { id: fila.procedimiento_version_id, numero: fila.procedimiento_numero },
  estado: fila.estado as EstadoDeSolicitud,
  recibidaEn: iso(fila.recibida_en),
  resueltaPor: fila.resuelta_por,
  resueltaEn: isoOpcional(fila.resuelta_en),
  rechazo:
    fila.estado === "rechazada"
      ? { motivo: fila.motivo_rechazo as MotivoDeRechazo, fundamento: fila.fundamento_rechazo ?? "" }
      : null,
  plazoDelConvenio:
    fila.estado === "aprobada" && fila.resuelta_en
      ? estadoDelPlazo(relojDelConvenio(new Date(fila.resuelta_en), fila.firmado_el), ahora(deps))
      : null,
  convenioId: fila.convenio_id,
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
  registradoPor: fila.registrado_por,
});

export const alcanceDeSolicitud = (fila: { id: string; operador_empresa_id: string; linea: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.operador_empresa_id,
  linea: fila.linea,
});

const publicadaBase = (s: Solicitud) => ({
  solicitudId: s.id,
  empresaId: s.empresaId,
  operadorEmpresaId: s.operadorEmpresaId,
  linea: s.linea,
});

/**
 * Una solicitud de acceso del operador (técnico 5.4.1). La empresa es la del usuario autenticado; la línea tiene que
 * estar en su alcance (si no, 404) y en la red. La crea un operador, o la concesionaria si se inscribió como operador.
 */
export async function registrarSolicitud(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: NuevaSolicitud,
): Promise<Solicitud> {
  if (!usuario.roles.some((rol) => rol === "operador" || rol === "concesionario")) {
    throw prohibido("Las solicitudes de acceso las presentan los operadores");
  }
  const operadorEmpresaId = usuario.empresa;
  exigir(usuario, "escribir", { tipo: TIPO, empresa: operadorEmpresaId, linea: entrada.linea });
  const descripcion = entrada.descripcion.trim();
  if (descripcion === "" || descripcion.length > LARGO_MAXIMO_DE_TEXTO) {
    exigirSinErrores(
      [{ campo: "descripcion", mensaje: "Qué servicio pide el operador" }],
      "La solicitud",
      "solicitud-invalida",
    );
  }
  await exigirLineaDeLaRed(deps.db, entrada.linea);

  const id = nuevoId("sol");
  const actor = actorDe(usuario);
  return enTransaccion(deps.db, async (trx) => {
    // Contrato 7.2.3.2: la solicitud se tramita con el procedimiento aprobado vigente al recibirla.
    const procedimiento = await aprobadaVigente(deps, trx, "procedimiento");
    await trx
      .insertInto("acceso.solicitudes")
      .values({
        id,
        procedimiento_version_id: procedimiento?.id ?? null,
        empresa_id: usuario.empresa,
        operador_empresa_id: operadorEmpresaId,
        linea: entrada.linea,
        descripcion,
        recibida_en: ahora(deps),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actor,
      })
      .execute();
    const solicitud = solicitudDe(
      deps,
      await consultaDeSolicitudes(trx).where("s.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditarSinTextos(trx, { de: "solicitud", actor, accion: "crear", recurso: recurso(id), despues: solicitud });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.solicitudRecibida,
      datos: {
        ...publicadaBase(solicitud),
        recibidaEn: solicitud.recibidaEn,
        procedimientoVersionId: solicitud.procedimientoVersion?.id ?? null,
        conservarHasta: solicitud.conservarHasta,
      },
    });
    return solicitud;
  });
}

/** Carga la solicitud bloqueada, aplica el alcance y la separación de funciones y exige que siga «recibida». */
async function paraResolver(deps: DependenciasDeAcceso, trx: Trx, usuario: Usuario, id: string) {
  const fila = await consultaDeSolicitudes(trx).where("s.id", "=", id).forUpdate("s").executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", alcanceDeSolicitud(fila));
  exigirSeparacionDeFunciones({
    usuario,
    operadorEmpresaId: fila.operador_empresa_id,
    empresaConcesionaria: deps.concesion.empresa,
    cargadoPor: fila.registrado_por,
  });
  if (fila.estado !== "recibida") throw conflicto(`La solicitud ya está ${fila.estado}`);
  const operador = await consultaDeOperadores(trx)
    .where("o.operador_empresa_id", "=", fila.operador_empresa_id)
    .where("o.linea", "=", fila.linea)
    .executeTakeFirst();
  const falta = faltaParaAprobar(operador ? operadorDe(operador) : null, hoy(deps));
  return { fila, falta };
}

/**
 * Aprueba una solicitud (técnico 5.4.2.1): exige que el operador tenga inscripción vigente en el RNOF a hoy (si no,
 * 422 y la solicitud sigue recibida) y abre el reloj de 60 días corridos para firmar el convenio.
 */
export async function aprobarSolicitud(deps: DependenciasDeAcceso, usuario: Usuario, id: string): Promise<Solicitud> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, falta } = await paraResolver(deps, trx, usuario, id);
    if (falta) {
      throw new ErrorDeDominio({
        codigo: "operador-sin-inscripcion-vigente",
        titulo: "La solicitud no se puede aprobar",
        estado: 422,
        detalle: falta,
      });
    }
    const anterior = solicitudDe(deps, fila);
    const aprobadaEn = ahora(deps);
    const reloj = relojDelConvenio(aprobadaEn, null);
    await trx
      .updateTable("acceso.solicitudes")
      .set({
        estado: "aprobada",
        resuelta_por: actorDe(usuario),
        resuelta_en: aprobadaEn,
        convenio_vence_en: reloj.vencimiento,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const solicitud = solicitudDe(
      deps,
      await consultaDeSolicitudes(trx).where("s.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditarSinTextos(trx, {
      de: "solicitud",
      actor: actorDe(usuario),
      accion: "aprobar",
      recurso: recurso(id),
      antes: anterior,
      despues: solicitud,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.solicitudAprobada,
      datos: {
        ...publicadaBase(solicitud),
        aprobadaEn: aprobadaEn.toISOString(),
        convenioVenceEl: fechaCivilAR(reloj.vencimiento),
      },
    });
    return solicitud;
  });
}

/**
 * Rechaza una solicitud con su motivo. Si el operador no tiene inscripción vigente en el RNOF, el motivo es ese
 * (contrato 7.2.1.1) y el fundamento, si no viene, es la falta misma; si la tiene, el rechazo exige fundamento.
 */
export async function rechazarSolicitud(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  entrada: { fundamento?: string | undefined },
): Promise<Solicitud> {
  return enTransaccion(deps.db, async (trx) => {
    const { fila, falta } = await paraResolver(deps, trx, usuario, id);
    const dado = entrada.fundamento?.trim() ?? "";
    const motivo: MotivoDeRechazo = falta ? "sin-inscripcion-vigente" : "fundado";
    const fundamento = falta ? (dado === "" ? falta : `${falta}. ${dado}`) : dado;
    if (fundamento === "" || dado.length > LARGO_MAXIMO_DE_TEXTO) {
      exigirSinErrores(
        [{ campo: "fundamento", mensaje: "El rechazo cita su fundamento" }],
        "El rechazo",
        "rechazo-invalido",
      );
    }
    const anterior = solicitudDe(deps, fila);
    const rechazadaEn = ahora(deps);
    await trx
      .updateTable("acceso.solicitudes")
      .set({
        estado: "rechazada",
        resuelta_por: actorDe(usuario),
        resuelta_en: rechazadaEn,
        motivo_rechazo: motivo,
        fundamento_rechazo: fundamento,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const solicitud = solicitudDe(
      deps,
      await consultaDeSolicitudes(trx).where("s.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditarSinTextos(trx, {
      de: "solicitud",
      actor: actorDe(usuario),
      accion: "rechazar",
      recurso: recurso(id),
      antes: anterior,
      despues: solicitud,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.solicitudRechazada,
      datos: { ...publicadaBase(solicitud), rechazadaEn: rechazadaEn.toISOString(), motivo, fundamento },
    });
    return solicitud;
  });
}

/** Una solicitud por id, si el usuario la puede ver; si no existe o es de otro operador, 404. */
export async function leerSolicitud(deps: DependenciasDeAcceso, usuario: Usuario, id: string): Promise<Solicitud> {
  const fila = await consultaDeSolicitudes(deps.db).where("s.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDeSolicitud(fila));
  return solicitudDe(deps, fila);
}

export type FiltroDeSolicitudes = {
  linea?: string;
  estado?: EstadoDeSolicitud;
  despuesDe?: string;
  limite?: number;
};

/** Solicitudes que el usuario puede ver, filtradas por su alcance en la consulta, por id y de a páginas. */
export async function listarSolicitudes(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  filtro: FiltroDeSolicitudes = {},
): Promise<{ solicitudes: Solicitud[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeSolicitudes(deps.db)
    .where(condicionDeAlcance(alcance, "s"))
    .orderBy("s.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.estado) consulta = consulta.where("s.estado", "=", filtro.estado);
  if (filtro.despuesDe) consulta = consulta.where("s.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    solicitudes: pagina.map((fila) => solicitudDe(deps, fila)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
