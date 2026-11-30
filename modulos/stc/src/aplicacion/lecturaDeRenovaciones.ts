// Lectura de las renovaciones (licencias o contratos cargados después del alta del sistema conectado, REQ-STC-002): la
// usan la lectura del sistema, el arranque y los avisos. Las fechas `date` salen como texto para no pasar por la zona
// horaria del proceso.
import { sql } from "@crm/db";
import type { DatosRenovacion } from "../contratos.ts";
import type { TipoDeInstrumento } from "../dominio/catalogos.ts";
import type { Instrumento } from "../dominio/sistemaConectado.ts";
import type { Db, Trx } from "./comun.ts";

export type Renovacion = Instrumento & {
  id: string;
  sistemaId: string;
  empresaId: string;
  linea: string;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

const comoTexto = (columna: "vigente_desde" | "vence_el" | "conservar_hasta") =>
  sql<string>`${sql.ref(`r.${columna}`)}::text`.as(columna);

export function consultaDeRenovaciones(db: Db | Trx) {
  return db
    .selectFrom("stc.renovaciones as r")
    .select([
      "r.id",
      "r.empresa_id",
      "r.linea",
      "r.sistema_id",
      "r.tipo",
      "r.referencia",
      comoTexto("vigente_desde"),
      comoTexto("vence_el"),
      comoTexto("conservar_hasta"),
      "r.version",
      "r.registrado_por",
      "r.registrado_en",
      "r.actualizado_en",
    ]);
}

export type FilaDeRenovacion = Awaited<
  ReturnType<ReturnType<typeof consultaDeRenovaciones>["executeTakeFirstOrThrow"]>
>;

export const instrumentoDe = (fila: FilaDeRenovacion): Instrumento => ({
  tipo: fila.tipo as TipoDeInstrumento,
  referencia: fila.referencia,
  vigenteDesde: fila.vigente_desde,
  venceEl: fila.vence_el,
});

export const armarRenovacion = (fila: FilaDeRenovacion): Renovacion => ({
  id: fila.id,
  sistemaId: fila.sistema_id,
  empresaId: fila.empresa_id,
  linea: fila.linea,
  ...instrumentoDe(fila),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
  registradoPor: fila.registrado_por,
  registradoEn: new Date(fila.registrado_en).toISOString(),
  actualizadoEn: new Date(fila.actualizado_en).toISOString(),
});

/** Los datos de los eventos de una renovación (`stc.renovacion-registrada` y `stc.renovacion-actualizada`). */
export const renovacionPublicada = (renovacion: Renovacion): DatosRenovacion => ({
  renovacionId: renovacion.id,
  sistemaId: renovacion.sistemaId,
  empresaId: renovacion.empresaId,
  linea: renovacion.linea,
  tipo: renovacion.tipo,
  referencia: renovacion.referencia,
  vigenteDesde: renovacion.vigenteDesde,
  venceEl: renovacion.venceEl,
  conservarHasta: renovacion.conservarHasta,
});

/** Las renovaciones de cada sistema pedido, ordenadas por inicio de vigencia (el historial). */
export async function renovacionesPorSistema(
  db: Db | Trx,
  sistemas: readonly string[],
): Promise<Map<string, Renovacion[]>> {
  const porSistema = new Map<string, Renovacion[]>(sistemas.map((id) => [id, []]));
  if (sistemas.length === 0) return porSistema;
  const filas = await consultaDeRenovaciones(db)
    .where("r.sistema_id", "in", [...sistemas])
    .orderBy("r.vigente_desde")
    .orderBy("r.id")
    .execute();
  for (const fila of filas) porSistema.get(fila.sistema_id)?.push(armarRenovacion(fila));
  return porSistema;
}
