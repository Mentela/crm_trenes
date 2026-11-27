// La red operativa a una fecha: los tramos concesionados que rigen ese día y no están en una situación no operativa
// (REQ-RED-005). La usan el listado de superestructura sin dato (REQ-RED-011) y las zonas de vía (REQ-RED-021).
import type { Conexion, VersionDeTramo } from "../contratos.ts";
import { SITUACIONES_NO_OPERATIVAS } from "../dominio/situacion.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { situacionesALaFecha } from "./situacion.ts";

/**
 * Los tramos que rigen en `fecha` (de una línea o de toda la red) y están operativos ese día: en operación, a la
 * demanda o en traspaso. Un tramo sin situación registrada (alta por acto de afectación, sin cambio todavía) cuenta
 * como operativo: así sus km no quedan afuera de los controles («Interpretación: validar con el asesor»).
 */
export async function tramosOperativosALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string },
): Promise<VersionDeTramo[]> {
  const tramos = (await tramosALaFecha(conexion, { fecha: consulta.fecha })).filter(
    (t) => consulta.linea === undefined || t.linea === consulta.linea,
  );
  if (tramos.length === 0) return [];
  const situaciones = await situacionesALaFecha(conexion, {
    fecha: consulta.fecha,
    tramoIds: tramos.map((t) => t.tramoId),
  });
  const noOperativos = new Set(
    situaciones.filter((s) => SITUACIONES_NO_OPERATIVAS.includes(s.situacion)).map((s) => s.tramoId),
  );
  return tramos.filter((t) => !noOperativos.has(t.tramoId));
}
