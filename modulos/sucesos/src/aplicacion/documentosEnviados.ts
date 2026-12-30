// Quién ve un documento para la CNRT emitido y que no consta como mandado (T1-495 y T1-553; REQ-SUC-014 y REQ-SUC-018).
// Contrato 7.6.5.1: lo que se presenta es lo que se envió. Un corte emitido se puede descartar sin mandarlo, y su envío se
// puede cargar por error: hasta que conste uno que no se anuló por eso, es del concesionario (Ley 25.326, art. 4). Es la única
// condición: la usan las lecturas, la exportación del módulo y la revisión de ubicaciones.
import { sql } from "@crm/db";
import { rolesDelConcesionarioValidos, tieneRol, type Usuario } from "@crm/identidad";
import type { CausaDeAnulacion } from "../dominio/remisionALaCnrt.ts";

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
