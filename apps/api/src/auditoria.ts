// Conexión del plugin de identidad con la auditoría (técnico 10.2: la CNRT accede en solo lectura y cada consulta
// suya queda auditada; técnico 9.1.4: registro inviolable). Si auditar falla, la consulta no se responde.
import { auditarConsulta } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import type { OpcionesIdentidad } from "@crm/identidad";

export function auditarConsultasEn<Esquema>(db: Kysely<Esquema>): OpcionesIdentidad["auditarConsulta"] {
  return async ({ usuario, metodo, ruta, url, recurso, traceId }) => {
    const prefijo = usuario.roles.includes("cnrt") ? "cnrt" : "usuario";
    await auditarConsulta(db, {
      actor: `${prefijo}:${usuario.id}`,
      recurso,
      // Sin query string (la corta el plugin): no se guardan en la cadena datos que viajen en la URL.
      parametros: { metodo, ruta, url, traceId },
    });
  };
}
