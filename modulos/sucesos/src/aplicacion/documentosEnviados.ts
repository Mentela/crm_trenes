// Quién ve un documento para la CNRT emitido y todavía sin enviar (T1-495; REQ-SUC-014 y REQ-SUC-018). Contrato 7.6.5.1: lo que
// se presenta es lo que se envió. Un corte emitido se puede descartar sin mandarlo, y hasta que haya un envío registrado es
// del concesionario. Es la única condición: la usan las lecturas, la exportación del módulo y la revisión de ubicaciones.
import { sql } from "@crm/db";
import { rolesDelConcesionarioValidos, tieneRol, type Usuario } from "@crm/identidad";

/**
 * Si ve también lo emitido sin enviar: el `concesionario`, sin un rol que lo vede (`ROLES_INCOMPATIBLES_CON_CONCESIONARIO`, los
 * externos). Se pregunta por el interno y no por cada externo: un rol nuevo no los ve hasta que alguien lo decida.
 */
export const veLoEmitidoSinEnviar = (usuario: Usuario): boolean =>
  tieneRol(usuario, "concesionario") && rolesDelConcesionarioValidos(usuario);

/**
 * Si el documento con ese id tiene algún envío registrado, o el usuario lo ve igual. Uno anulado cuenta: el documento ya se
 * mandó, o eso se declaró. Va en la misma consulta que lee el documento: los envíos no se borran, así que el que se leyó por
 * tener un envío lo sigue teniendo cuando después se leen sus envíos.
 */
export const enviadoOVisible = (veSinEnviar: boolean, documentoId: ReturnType<typeof sql.ref>) =>
  veSinEnviar
    ? sql<boolean>`true`
    : sql<boolean>`exists (select 1 from sucesos.envios_a_la_cnrt as registrado where registrado.documento_id = ${documentoId})`;
