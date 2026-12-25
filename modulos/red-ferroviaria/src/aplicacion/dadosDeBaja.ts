// Lo que se dio de baja por mal cargado (T1-514; REQ-RED-004 y REQ-RED-007): una estación, un paso a nivel, una obra de arte
// o un segmento de capa de `bajas_de_elementos` no cuenta a ninguna fecha. Toda lectura de esos elementos que no pase por
// `leerPuntos`, `pasosConSusDatos`, `obrasConSusDatos` o `leerSegmentos` tiene que llevar `noDadoDeBaja`.
import { sql } from "@crm/db";
import { noEncontrado } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import type { Conexion, TipoDeElementoDadoDeBaja } from "../contratos.ts";
import type { Capa } from "../dominio/capas.ts";

/** Condición de SQL: el elemento con ese id (un `bigint`) vale. */
export const noDadoDeBaja = (tipo: TipoDeElementoDadoDeBaja, id: RawBuilder<unknown>) => sql<boolean>`
  not exists (select 1 from red_ferroviaria.bajas_de_elementos de_baja
               where de_baja.tipo = ${sql.lit(tipo)} and de_baja.elemento_id = ${id})`;

const NOMBRE: Record<TipoDeElementoDadoDeBaja, string> = {
  estacion: "Estación",
  "paso-a-nivel": "Paso a nivel",
  "obra-de-arte": "Obra de arte",
  "segmento-de-capa": "Segmento",
};

/** El candado de un elemento: el mismo que toman las escrituras de un paso y de una obra. */
export const candadoDelElemento = (tipo: Exclude<TipoDeElementoDadoDeBaja, "segmento-de-capa">, id: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.${tipo}/${id}`}, 0))`;

export async function estaDadoDeBaja(conexion: Conexion, tipo: TipoDeElementoDadoDeBaja, id: string): Promise<boolean> {
  const { rows } = await sql`
    select 1 from red_ferroviaria.bajas_de_elementos where tipo = ${tipo} and elemento_id = ${id}::bigint`.execute(
    conexion,
  );
  return rows.length > 0;
}

/**
 * El elemento no se dio de baja por mal cargado; si no, 404, como si nunca hubiera estado. Quien escribe la llama con el
 * candado del elemento, o el del acta de la línea, ya tomado: así ve la baja que se confirmó mientras esperaba.
 */
export async function exigirQueValga(conexion: Conexion, tipo: TipoDeElementoDadoDeBaja, id: string): Promise<void> {
  if (await estaDadoDeBaja(conexion, tipo, id)) throw noEncontrado(NOMBRE[tipo], id);
}

/** De una fila de un listado de capas: sus segmentos dados de baja, y las capas en las que ya no le queda ninguno. */
export type SegmentosDadosDeBaja = {
  segmentos: { segmentoId: string; capa: Capa }[];
  capasSinNinguno: Capa[];
  /** Todos sus segmentos se dieron de baja. */
  todos: boolean;
};

/** Las filas del anexo III o de los activos lineales de una línea con algún segmento dado de baja, por página y fila. */
export async function filasConSegmentosDadosDeBaja(
  conexion: Conexion,
  listado: "anexo_iii" | "activos_lineales",
  linea: string,
): Promise<Map<string, SegmentosDadosDeBaja>> {
  const deLaFila = sql.ref(listado === "anexo_iii" ? "s.fila_del_anexo_iii_id" : "s.fila_de_activos_lineales_id");
  const filas = sql.table(
    listado === "anexo_iii" ? "red_ferroviaria.filas_del_anexo_iii" : "red_ferroviaria.filas_de_activos_lineales",
  );
  const { rows } = await sql<{ pagina: number; fila: number; segmento_id: string; capa: Capa; queda: boolean }>`
    select f.pagina, f.fila, s.segmento_id::text as segmento_id, s.capa,
           ${noDadoDeBaja("segmento-de-capa", sql`s.segmento_id`)} as queda
      from red_ferroviaria.segmentos_de_capa s join ${filas} f on f.id = ${deLaFila}
     where f.linea = ${linea} and f.id in (
       select ${deLaFila} from red_ferroviaria.segmentos_de_capa s
         join red_ferroviaria.bajas_de_elementos b on b.tipo = 'segmento-de-capa' and b.elemento_id = s.segmento_id
        where b.linea = ${linea})
     group by f.pagina, f.fila, s.segmento_id, s.capa
     order by f.pagina, f.fila, s.segmento_id`.execute(conexion);
  const porFila = new Map<string, SegmentosDadosDeBaja>();
  for (const clave of new Set(rows.map((r) => `${r.pagina}/${r.fila}`))) {
    const suyos = rows.filter((r) => `${r.pagina}/${r.fila}` === clave);
    const quedan = new Set(suyos.filter((r) => r.queda).map((r) => r.capa));
    const deBaja = suyos.filter((r) => !r.queda);
    porFila.set(clave, {
      segmentos: deBaja.map((r) => ({ segmentoId: r.segmento_id, capa: r.capa })),
      capasSinNinguno: [...new Set(deBaja.map((r) => r.capa))].filter((c) => !quedan.has(c)),
      todos: quedan.size === 0,
    });
  }
  return porFila;
}
