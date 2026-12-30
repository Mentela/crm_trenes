// La investigación de cada suceso (T1-384; REQ-SUC-009 y REQ-SUC-012), deducida de lo guardado. La regla es una sola,
// `investigacionDelSuceso` de `dominio/situacionDeInvestigacion.ts`: la base solo contesta qué pasó (los hechos, un bit
// cada uno) en la misma consulta que trae el suceso, sin una por suceso. El filtro usa la misma regla: se queda con las
// combinaciones de hechos que dan el valor pedido, así el listado y el filtro no pueden decir cosas distintas.
//
// Autorización (contrato 7.2.10.2): los hechos se leen solo sobre un suceso `s` que la consulta ya filtró por el
// alcance del usuario o que el caso de uso ya autorizó.
import { sql } from "@crm/db";
import { DOCUMENTOS_DEL_EXPEDIENTE } from "../dominio/expediente.ts";
import {
  HECHOS_DE_LA_INVESTIGACION,
  type HechosDeLaInvestigacion,
  type Investigacion,
  investigacionDelSuceso,
} from "../dominio/situacionDeInvestigacion.ts";
import type { Db, Trx } from "./comun.ts";

/** Técnico 8.3.6: el informe conjunto lo firman el concesionario y el operador. */
const FIRMAS_DEL_CONJUNTO = DOCUMENTOS_DEL_EXPEDIENTE.informe_conjunto_final.firmas;

/** Técnico 8.3.6: identifica causas, responsables y medidas. Los mismos campos que pide `faltantesDelExpediente`. */
const CONJUNTO_COMPLETO = sql.join(
  DOCUMENTOS_DEL_EXPEDIENTE.informe_conjunto_final.campos.map(
    ({ clave }) => sql`(v.contenido ->> ${sql.lit(clave)}) ~ '\\S'`,
  ),
  sql` and `,
);

/**
 * Cuándo quedó firmada por las dos partes la versión vigente de cada informe conjunto final de `s`. Una versión
 * corregida se firma de nuevo: las firmas de la anterior no la cierran. Firmarla no exige que esté completa: si le
 * faltan causas, responsables o medidas, tampoco cierra (las dos cosas, como en `faltantesDelExpediente`).
 */
const conjuntosFirmados = sql`
  select max(f.firmado_en) as firmado_en
    from sucesos.documentos_del_suceso d
    join sucesos.versiones_de_documento v on v.documento_id = d.id
     and v.numero = (select max(u.numero) from sucesos.versiones_de_documento u where u.documento_id = d.id)
    join sucesos.firmas_de_documento f on f.version_id = v.id
   where d.suceso_id = s.id and d.tipo = 'informe_conjunto_final' and f.firmante in (${sql.join(FIRMAS_DEL_CONJUNTO)})
     and ${CONJUNTO_COMPLETO}
   group by v.id
  having count(distinct f.firmante) = ${FIRMAS_DEL_CONJUNTO.length}`;

const HECHOS: Record<keyof HechosDeLaInvestigacion, ReturnType<typeof sql<boolean>>> = {
  informeAbierto: sql<boolean>`exists (select 1 from sucesos.informes_de_investigacion i where i.suceso_id = s.id)`,
  informeFirmado: sql<boolean>`exists (
    select 1 from sucesos.informes_de_investigacion i where i.suceso_id = s.id and i.firmado_en is not null)`,
  conOperador: sql<boolean>`exists (
    select 1 from sucesos.expedientes_del_suceso e where e.suceso_id = s.id and e.con_operador)`,
  // Con `conOperador` decide `huboOperador`, la misma regla que mira el cierre (T1-405; técnico 8.3.6).
  conConvenio: sql<boolean>`exists (select 1 from sucesos.vinculos_con_convenio c where c.suceso_id = s.id)`,
  conExpediente: sql<boolean>`exists (select 1 from sucesos.expedientes_del_suceso e where e.suceso_id = s.id)`,
  conjuntoFirmado: sql<boolean>`exists (${conjuntosFirmados})`,
  // La presentación a la Autoridad de Control es la comunicación `informe_conjunto` enviada a la CNRT
  // (0002-suceso.sql y 0016), no la del expediente a Seguridad Operacional. La enviada antes de la última firma es de
  // otra versión, o de una sin firmar. La registra T1-74: hasta entonces ninguna ruta la guarda.
  conjuntoPresentado: sql<boolean>`exists (
    select 1 from (${conjuntosFirmados}) j
      join sucesos.comunicaciones_del_suceso p on p.enviada_en >= j.firmado_en
     where p.suceso_id = s.id and p.tipo = 'informe_conjunto' and p.destino = 'cnrt')`,
};

/** Los hechos del suceso `s` de la consulta en un entero: el bit n es el hecho n de `HECHOS_DE_LA_INVESTIGACION`. */
const enBits = sql<number>`(${sql.join(
  HECHOS_DE_LA_INVESTIGACION.map((hecho, n) => sql`(case when ${HECHOS[hecho]} then ${sql.lit(2 ** n)} else 0 end)`),
  sql` + `,
)})`;

/** La columna que suman las consultas de sucesos (con el alias `s`) para saber su investigación. */
export const hechosDeInvestigacion = enBits.as("hechos_de_investigacion");

/** La investigación del suceso, de la columna `hechos_de_investigacion`. */
export const investigacionDe = (bits: number): Investigacion =>
  investigacionDelSuceso(
    Object.fromEntries(
      HECHOS_DE_LA_INVESTIGACION.map((hecho, n) => [hecho, (bits & (2 ** n)) !== 0]),
    ) as HechosDeLaInvestigacion,
  );

const COMBINACIONES = Array.from({ length: 2 ** HECHOS_DE_LA_INVESTIGACION.length }, (_, bits) => bits);

/** Condición SQL: el suceso `s` tiene esa investigación. */
export const conLaInvestigacion = (pedida: Investigacion) =>
  sql<boolean>`${enBits} in (${sql.join(
    COMBINACIONES.filter((bits) => investigacionDe(bits) === pedida).map((bits) => sql.lit(bits)),
  )})`;

/** Le suma su investigación a un suceso ya autorizado, para la respuesta de una escritura. */
export async function conInvestigacion<S extends { id: string }>(
  db: Db | Trx,
  suceso: S,
): Promise<S & { investigacion: Investigacion }> {
  const fila = await db
    .selectFrom("sucesos.sucesos as s")
    .select(hechosDeInvestigacion)
    .where("s.id", "=", suceso.id)
    .executeTakeFirstOrThrow();
  return { ...suceso, investigacion: investigacionDe(fila.hechos_de_investigacion) };
}
