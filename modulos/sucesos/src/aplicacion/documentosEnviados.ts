// Quién ve un documento para la CNRT emitido y que no consta como mandado (T1-495 y T1-553; REQ-SUC-014 y REQ-SUC-018).
// Contrato 7.6.5.1: lo que se presenta es lo que se envió. Un corte emitido se puede descartar sin mandarlo, y su envío se
// puede cargar por error: hasta que conste uno que no se anuló por eso, es del concesionario (Ley 25.326, art. 4). Es la única
// condición: la usan las lecturas, la exportación del módulo y la revisión de ubicaciones. Quien deja de ver el documento
// porque su envío se anuló ve que hubo un envío y que se anuló, sin nada que lo nombre (T1-633).
import { sql } from "@crm/db";
import { rolesDelConcesionarioValidos, tieneRol, type Usuario } from "@crm/identidad";
import type { DocumentoRemitido } from "../dominio/parteYRegistro.ts";
import type { CausaDeAnulacion } from "../dominio/remisionALaCnrt.ts";
import { condicionDe, type Db, iso, type Trx, veTodasLasEmpresas } from "./comun.ts";

/**
 * Las causas de una anulación que dicen que ese documento nunca se mandó (T1-553; interpretación: validar con el asesor). Con
 * las demás, y con las anulaciones sin causa de antes de T1-474, pudo haberse mandado: se sigue viendo.
 */
const NUNCA_SE_MANDO: readonly CausaDeAnulacion[] = ["cargado_por_error", "documento_equivocado"];

/**
 * Si ve también lo emitido sin enviar: el `concesionario`, sin un rol que lo vede (`ROLES_INCOMPATIBLES_CON_CONCESIONARIO`, los
 * externos). Se pregunta por el interno y no por cada externo: un rol nuevo no los ve hasta que alguien lo decida.
 */
export const veLoEmitidoSinEnviar = (usuario: Usuario): boolean =>
  tieneRol(usuario, "concesionario") && rolesDelConcesionarioValidos(usuario);

/**
 * Si el documento con ese id tiene algún envío que no se anuló por una de esas causas, o el usuario lo ve igual. Va en la
 * misma consulta que lee el documento. Los envíos no se borran, pero uno se puede anular entre esa lectura y la de sus envíos:
 * esa respuesta lleva el documento que se veía al pedirlo, y la siguiente ya no.
 */
export const enviadoOVisible = (veSinEnviar: boolean, documentoId: ReturnType<typeof sql.ref>) =>
  veSinEnviar
    ? sql<boolean>`true`
    : sql<boolean>`exists (
        select 1 from sucesos.envios_a_la_cnrt as registrado
        where registrado.documento_id = ${documentoId} and not exists (
          select 1 from sucesos.anulaciones_de_envio_a_la_cnrt as anulado
          where anulado.envio_id = registrado.id and anulado.causa = any(${NUNCA_SE_MANDO})))`;

/**
 * Que se registró un envío y se anuló, para quien no ve su documento (T1-633; contrato 7.6.5.1 y 24): sin esto, un período pasa
 * de cumplido a vencido sin explicación. Ley 25.326, art. 4: ni el documento, el envío, la huella, el corte, el destinatario,
 * el motivo escrito ni quién lo anuló. No sumar un id, tampoco como cursor.
 */
export type EnvioAnuladoSinDocumento = {
  tipo: DocumentoRemitido;
  linea: string;
  periodo: string;
  registradoEn: string;
  anuladoEn: string;
  causa: CausaDeAnulacion | null;
};

/**
 * Los envíos anulados cuyo documento el usuario no ve, de las líneas en las que vería los demás. Si el documento sigue a la
 * vista (`rebotado`, `otra`, u otro envío que vale), el anulado se lee ahí y acá no figura; al concesionario, ninguno.
 */
export async function enviosAnuladosSinDocumento(
  db: Db | Trx,
  usuario: Usuario,
  periodo?: Pick<EnvioAnuladoSinDocumento, "tipo" | "linea" | "periodo">,
): Promise<EnvioAnuladoSinDocumento[]> {
  const alcance = condicionDe(usuario, "leer", "e");
  if (!veTodasLasEmpresas(usuario.alcance)) return [];
  let consulta = db
    .selectFrom("sucesos.envios_a_la_cnrt as e")
    .innerJoin("sucesos.anulaciones_de_envio_a_la_cnrt as a", "a.envio_id", "e.id")
    .select(["e.tipo", "e.linea", "e.periodo", "e.registrado_en", "a.anulado_en", "a.causa"])
    .where(alcance)
    .where(sql<boolean>`not ${enviadoOVisible(veLoEmitidoSinEnviar(usuario), sql.ref("e.documento_id"))}`)
    .orderBy("e.registrado_en")
    .orderBy("a.anulado_en");
  if (periodo) {
    consulta = consulta
      .where("e.tipo", "=", periodo.tipo)
      .where("e.linea", "=", periodo.linea)
      .where("e.periodo", "=", periodo.periodo);
  }
  return (await consulta.execute()).map((f) => ({
    tipo: f.tipo,
    linea: f.linea,
    periodo: f.periodo,
    registradoEn: iso(f.registrado_en),
    anuladoEn: iso(f.anulado_en),
    causa: f.causa,
  }));
}
