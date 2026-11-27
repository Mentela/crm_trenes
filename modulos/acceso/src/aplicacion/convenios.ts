// Casos de uso de los convenios de circulación (REQ-ACC-005; contrato 5.2.2 inc. 4, 5.2.4 y 7.2.5.1; técnico 2.1.1.8,
// 5.4.2.1 y 5.4.2.3). El convenio de una solicitud aprobada se registra firmado por las dos partes, con las cuatro
// cláusulas obligatorias y la versión del modelo; su firma cumple el reloj de 60 días y, si fue en la transición,
// rige desde la TdP. Lo registra el concesionario (separación de funciones) y no se modifica.
import { auditar } from "@crm/auditoria";
import { enTransaccion } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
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
import { exigirSinErrores } from "../dominio/operadores.ts";
import { actorDe, exigirSeparacionDeFunciones } from "../dominio/separacion.ts";
import {
  ahora,
  alcanceDeLectura,
  comoTexto,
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

export type NuevoConvenio = DatosDeConvenio & { solicitudId: string };

export type Convenio = DatosDeConvenio & {
  id: string;
  solicitudId: string;
  operadorId: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  /** Firma de la segunda parte. */
  firmadoEl: string;
  /** La TdP si se firmó en la transición (contrato 5.2.4); si no, la firma. */
  vigenteDesde: string;
  /** El reloj de 60 días de la solicitud, cumplido por esta firma. */
  plazo: PlazoDelConvenio;
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
};

const TIPO = "Convenio de circulación";
const recurso = (id: string) => `acceso.convenio/${id}`;

function consultaDeConvenios(db: Db | Trx) {
  return db
    .selectFrom("acceso.convenios as c")
    .innerJoin("acceso.solicitudes as s", "s.id", "c.solicitud_id")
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
      comoTexto("c", "conservar_hasta"),
      "c.registrado_por",
      "c.registrado_en",
      "s.resuelta_en as aprobada_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeConvenios>["executeTakeFirstOrThrow"]>>;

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
  modeloVersion: fila.modelo_version,
  plazo: estadoDelPlazo(relojDelConvenio(new Date(fila.aprobada_en as Date), fila.firmado_el), ahora(deps)),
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
    modeloVersion: entrada.modeloVersion?.trim() ?? "",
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
      exigirSinErrores(erroresDeConvenio(datos, { aprobadaEn, hoy: hoy(deps) }), "El convenio", "convenio-invalido");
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
          modelo_version: datos.modeloVersion,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
        })
        .execute();
      const convenio = convenioDe(
        deps,
        await consultaDeConvenios(trx).where("c.id", "=", id).executeTakeFirstOrThrow(),
      );
      await auditar<TablasDeAcceso>(trx, { actor, accion: "crear", recurso: recurso(id), despues: convenio });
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

export type FiltroDeConvenios = { linea?: string; despuesDe?: string; limite?: number };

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
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    convenios: pagina.map((fila) => convenioDe(deps, fila)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
