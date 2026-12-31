// Conexión del plugin de identidad con la auditoría (técnico 10.2: la CNRT accede en solo lectura y cada consulta
// suya queda auditada; técnico 9.1.4: registro inviolable). También el uso de cada ruta reservada (administración y
// datos reservados, contrato 7.2.10.2 y Ley 25.326), con el motivo y el momento que da el plugin (T1-86). Si auditar
// falla, la consulta no se responde.
import { ACCION_CONSULTA, auditar, auditarConsulta } from "@crm/auditoria";
import type { Kysely } from "@crm/db";
import type { OpcionesIdentidad, PermisoDeRuta } from "@crm/identidad";
import type { RouteOptions } from "fastify";

/**
 * Acción con la que se audita el uso de una ruta reservada que escribe. Una lectura se audita como
 * `ACCION_CONSULTA`; una escritura nunca, para que la cadena no la muestre como un acceso de solo lectura.
 */
export const ACCION_ESCRITURA = "escritura";

type Accion = "leer" | "escribir";
type ConsultaAuditable = Parameters<OpcionesIdentidad["auditarConsulta"]>[0];

/**
 * La acción que declara cada ruta (`config.permiso`), por método y ruta. El plugin de identidad da a la auditoría el
 * método y la ruta, no el permiso: el método no alcanza, porque hay lecturas por POST (el cuerpo lleva el pedido).
 */
export function crearAccionesDeRuta() {
  const acciones = new Map<string, Accion>();
  const clave = (metodo: string, ruta: string) => `${metodo.toUpperCase()} ${ruta}`;
  return {
    /** Para `app.addHook("onRoute", …)`, antes de registrar las rutas de los módulos. */
    registrar(ruta: RouteOptions) {
      const permiso = ruta.config?.permiso as PermisoDeRuta | undefined;
      if (permiso === undefined || permiso === "publico") return;
      // Ruta reservada sin acción: lee (plugin de identidad, `PermisoDeRuta`).
      const accion = permiso.accion ?? "leer";
      for (const metodo of [ruta.method].flat()) acciones.set(clave(metodo, ruta.url), accion);
    },
    accionDe(metodo: string, ruta: string): Accion {
      // El HEAD que Fastify agrega a cada GET es una lectura de la misma ruta.
      const accion = acciones.get(clave(metodo, ruta)) ?? (metodo.toUpperCase() === "HEAD" ? "leer" : undefined);
      // Toda ruta con permiso pasó por `registrar`: si no, es un error de armado y no se audita a ciegas.
      if (accion === undefined) throw new Error(`La ruta ${metodo} ${ruta} no está en las acciones de la auditoría`);
      return accion;
    },
  };
}

export type AccionesDeRuta = ReturnType<typeof crearAccionesDeRuta>;

/** Donde queda el pedido que la auditoría no pudo anotar: el log de la API. */
type LogDeAuditoria = { error(objeto: object, mensaje: string): void };

const SIN_AUDITAR =
  "No se pudo auditar una consulta de la CNRT o el uso de una ruta reservada: el pedido no se atendió";

/**
 * Audita antes de llegar al módulo. Si no se puede (la auditoría ocupada, T1-640, o cualquier otra falla), el error sale
 * igual y el pedido no se atiende, pero nada diría quién lo hizo: queda en el log (T1-687; REQ-PLA-003; técnico 10.2). Van
 * el id de la persona, el motivo y la ruta declarada; ni la dirección, ni nombres, ni el error (Ley 25.326, art. 9): la
 * causa la escribe el manejador común, con el mismo `traceId`.
 */
export function auditarConsultasEn<Esquema>(
  db: Kysely<Esquema>,
  acciones: Pick<AccionesDeRuta, "accionDe">,
  log: LogDeAuditoria,
): OpcionesIdentidad["auditarConsulta"] {
  return async (consulta) => {
    try {
      await registrarEnLaCadena(db, acciones, consulta);
    } catch (error) {
      const { traceId, usuario, motivo, ruta } = consulta;
      log.error({ traceId, usuario: usuario.id, motivo, ruta }, SIN_AUDITAR);
      throw error;
    }
  };
}

async function registrarEnLaCadena<Esquema>(
  db: Kysely<Esquema>,
  acciones: Pick<AccionesDeRuta, "accionDe">,
  { usuario, metodo, ruta, url, recurso, traceId, motivo, momento }: ConsultaAuditable,
): Promise<void> {
  // Sin query string (la corta el plugin): no se guardan en la cadena datos que viajen en la URL.
  if (motivo === "consulta-cnrt") {
    const prefijo = usuario.roles.includes("cnrt") ? "cnrt" : "usuario";
    await auditarConsulta(db, {
      actor: `${prefijo}:${usuario.id}`,
      recurso,
      parametros: { metodo, ruta, url, traceId },
    });
    return;
  }
  // Ruta reservada (T1-86): quién, qué ruta, por qué rol y cuándo. Una escritura se registra como escritura.
  await auditar(db, {
    actor: `usuario:${usuario.id}`,
    accion: acciones.accionDe(metodo, ruta) === "escribir" ? ACCION_ESCRITURA : ACCION_CONSULTA,
    recurso,
    antes: null,
    despues: { metodo, ruta, url, traceId, motivo, momento: momento.toISOString() },
  });
}
