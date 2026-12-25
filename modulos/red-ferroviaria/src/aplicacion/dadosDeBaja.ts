// Lo que se dio de baja por mal cargado (T1-514; REQ-RED-004 y REQ-RED-007): una estación, un paso a nivel, una obra de arte
// o un segmento de capa de `bajas_de_elementos` no cuenta a ninguna fecha. Toda lectura de esos elementos que no pase por
// `leerPuntos`, `pasosConSusDatos`, `obrasConSusDatos` o `leerSegmentos` tiene que llevar `noDadoDeBaja`.
import { sql } from "@crm/db";
import { noEncontrado } from "@crm/nucleo";
import type { RawBuilder } from "kysely";
import type { Conexion, TipoDeElementoDadoDeBaja } from "../contratos.ts";
import { lugarConDadosDeBaja } from "../dominio/bajaDeElementos.ts";
import type { Capa } from "../dominio/capas.ts";
import { enMetros } from "../dominio/km.ts";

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

const TABLAS_CON_KM = {
  "paso-a-nivel": { elementos: "pasos_a_nivel", correcciones: "correcciones_de_pasos_a_nivel", id: "paso_a_nivel_id" },
  "obra-de-arte": { elementos: "obras_de_arte", correcciones: "correcciones_de_obras_de_arte", id: "obra_de_arte_id" },
} as const;

/**
 * El aviso para la fila de un listado que se carga donde se dio de baja un paso o una obra, en cualquiera de los km que
 * tuvo (REQ-RED-004). La fila que ya estaba cargada repite lo que dijo la importación que la cargó, y nada de lo que se
 * haya dado de baja después: repetir el archivo da el mismo informe.
 */
export async function avisosDeLugaresConBajas(
  conexion: Conexion,
  tipo: keyof typeof TABLAS_CON_KM,
  { linea, listado }: { linea: string; listado: "pasos-a-nivel" | "obras-de-arte" },
): Promise<{
  alCargar: (donde: { ramal: string; km: number }) => string | undefined;
  yaCargada: (fila: { importacionId: string; pagina: number; fila: number }) => string | undefined;
}> {
  const { elementos, correcciones, id } = TABLAS_CON_KM[tipo];
  const { rows: lugares } = await sql<{ id: string; ramal: string; km: string }>`
    select b.elemento_id::text as id, b.ramal, k.km::text as km
      from red_ferroviaria.bajas_de_elementos b
      join ${sql.table(`red_ferroviaria.${elementos}`)} x on x.id = b.elemento_id
     cross join lateral (
       select x.km union
       select c.valor::numeric from ${sql.table(`red_ferroviaria.${correcciones}`)} c
        where c.${sql.ref(id)} = x.id and c.campo = 'km'
     ) k (km)
     where b.tipo = ${tipo} and b.linea = ${linea}
     order by b.elemento_id`.execute(conexion);
  const porLugar = new Map<string, string[]>();
  for (const l of lugares) {
    const clave = `${l.ramal}/${enMetros(Number(l.km))}`;
    porLugar.set(clave, [...(porLugar.get(clave) ?? []), l.id]);
  }
  const { rows: dichos } = await sql<{ importacion_id: string; pagina: number; fila: number; detalle: string }>`
    select i.id::text as importacion_id, (e ->> 'pagina')::int as pagina, (e ->> 'fila')::int as fila, e ->> 'detalle' as detalle
      from red_ferroviaria.importaciones i
     cross join lateral jsonb_array_elements(i.informe -> 'entradas') e
     where i.linea = ${linea} and i.listado = ${listado}
       and e ->> 'motivo' = 'dado-de-baja' and e ->> 'estado' = 'observada'`.execute(conexion);
  const deLaFila = new Map(dichos.map((d) => [`${d.importacion_id}/${d.pagina}/${d.fila}`, d.detalle]));
  return {
    alCargar: ({ ramal, km }) => {
      const ids = porLugar.get(`${ramal}/${enMetros(km)}`);
      return ids && lugarConDadosDeBaja(tipo, ids);
    },
    yaCargada: ({ importacionId, pagina, fila }) => deLaFila.get(`${importacionId}/${pagina}/${fila}`),
  };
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
