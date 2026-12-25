// Lo que bienes le deja leer a otro módulo (ADR 0009 §2). La interfaz está en `contratos.ts`, que nunca reexporta este
// archivo: las apps toman la lectura de `@crm/bienes/consultas` en su punto de composición y se la pasan al consumidor.
// Solo lee, con la conexión o la transacción de quien llama, y no filtra por el usuario: autorizar es del consumidor.
import { sql } from "@crm/db";
import type { LeerActaDelInventarioInicial } from "./contratos.ts";

/**
 * Con qué Acta de TdP se congeló el inventario inicial de la línea de la empresa (contrato 5.4.2; PBCG 2.1.1.1): la
 * fecha y la referencia guardadas, que la base no deja cambiar. `null` solo si no se congeló: si la lectura falla, falla
 * también para quien llama. Es uno por empresa y línea (`un_inventario_inicial_por_linea`).
 */
export const leerActaDelInventarioInicial: LeerActaDelInventarioInicial = async (conexion, { empresa, linea }) => {
  const { rows } = await sql<{ fechaDelActa: string; referenciaDelActa: string }>`
    select fecha_del_acta::text as "fechaDelActa", referencia_del_acta as "referenciaDelActa"
      from bienes.inventarios_iniciales
     where empresa_id = ${empresa} and linea = ${linea}`.execute(conexion);
  return rows[0] ?? null;
};
