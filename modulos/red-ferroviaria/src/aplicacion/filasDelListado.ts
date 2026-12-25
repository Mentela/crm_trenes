// Las filas cargadas de los listados de ramales como valen hoy (T1-497; REQ-RED-004): con su última corrección, si tienen, y
// con el tramo que les corresponde. El tramo de una fila es el que lleva su origen (línea, página y fila) y no está dado de
// baja: `tramos_del_listado.tramo_id` dice con cuál se cargó. Las leen la importación, la baja de un límite y lo que corrige.
import { sql } from "@crm/db";
import type { RawBuilder } from "kysely";
import type { Conexion } from "../contratos.ts";
import type { AlcanceDelTramo, DatosDeFila, SituacionEnElListado } from "../dominio/listadoDeRamales.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";

export type FilaDelListado = {
  filaId: string;
  linea: string;
  codigoDeRamal: string;
  origen: { archivo: string; pagina: number; fila: number };
  importacionId: string;
  /** Desde cuándo rige lo que cargó su importación. */
  vigenteDesde: FechaCivil;
  /** El alcance con que se cargó. */
  alcance: AlcanceDelTramo;
  /** Lo que se cargó. */
  original: DatosDeFila;
  /** Lo que vale: la última corrección o, sin ninguna, lo que se cargó. */
  vigente: DatosDeFila;
  tramoId: string | null;
  /** Tuvo un tramo y se dio de baja. */
  tramoDadoDeBaja: boolean;
  /**
   * El tramo con el que se superponía al dar de baja el límite que la dejaba afuera (T1-433), si todavía vale y se superpone
   * con los km de la fila como están hoy.
   */
  superpuestaCon: string | null;
  /** Una baja de un límite ya decidió qué hacer con ella (T1-433). */
  decidida: boolean;
};

type Columnas = {
  ramal: string;
  entre: string | null;
  km_desde: string;
  km_hasta: string;
  longitud_impresa: string;
  vias: number | null;
  km_via_impreso: string | null;
  situacion: SituacionEnElListado;
};

const aDatos = (c: Columnas): DatosDeFila => ({
  ramal: c.ramal,
  entre: c.entre,
  kmDesde: Number(c.km_desde),
  kmHasta: Number(c.km_hasta),
  longitudImpresa: Number(c.longitud_impresa),
  vias: c.vias,
  kmViaImpreso: c.km_via_impreso === null ? null : Number(c.km_via_impreso),
  situacion: c.situacion,
});

const columnas = (de: "f" | "c") => {
  const t = sql.raw(de);
  return sql`jsonb_build_object('ramal', ${t}.ramal, 'entre', ${t}.entre, 'km_desde', ${t}.km_desde::text,
    'km_hasta', ${t}.km_hasta::text, 'longitud_impresa', ${t}.longitud_impresa::text, 'vias', ${t}.vias,
    'km_via_impreso', ${t}.km_via_impreso::text, 'situacion', ${t}.situacion)`;
};

/**
 * Las filas que cumplen `donde` (alias `f`, la fila como se cargó; `c`, su última corrección), en el orden en que se
 * cargaron (el id: las importaciones de una línea se ordenan con su candado).
 */
async function leerFilas(conexion: Conexion, donde: RawBuilder<unknown>): Promise<FilaDelListado[]> {
  const { rows } = await sql<{
    id: string;
    linea: string;
    codigo_de_ramal: string;
    archivo: string;
    pagina: number;
    fila: number;
    importacion_id: string;
    vigente_desde: FechaCivil;
    alcance: AlcanceDelTramo;
    original: Columnas;
    corregida: Columnas | null;
    tramo_id: string | null;
    dado_de_baja: boolean;
    superpuesta_con: string | null;
    decidida: boolean;
  }>`
    select f.id::text as id, f.linea, f.codigo_de_ramal, f.archivo, f.pagina, f.fila,
           f.importacion_id::text as importacion_id, i.vigente_desde::text as vigente_desde, f.alcance,
           ${columnas("f")} as original, case when c.id is not null then ${columnas("c")} end as corregida,
           t.vale::text as tramo_id, coalesce(t.dado_de_baja, false) as dado_de_baja, n.id is not null as decidida,
           (select s.id::text from red_ferroviaria.tramos s
             where s.id = n.superpuesta_con and s.baja_cambio_id is null and s.ramal = v.ramal
               and least(s.km_desde, s.km_hasta) < greatest(v.km_desde, v.km_hasta)
               and least(v.km_desde, v.km_hasta) < greatest(s.km_desde, s.km_hasta)) as superpuesta_con
      from red_ferroviaria.tramos_del_listado f
      join red_ferroviaria.importaciones i on i.id = f.importacion_id
      left join lateral (
        select * from red_ferroviaria.correcciones_de_filas_del_listado x where x.fila_id = f.id order by x.id desc limit 1
      ) c on true
      cross join lateral (
        select coalesce(c.ramal, f.ramal) as ramal, coalesce(c.km_desde, f.km_desde) as km_desde,
               coalesce(c.km_hasta, f.km_hasta) as km_hasta
      ) v
      left join lateral (
        select min(o.tramo_id) filter (where o.baja_cambio_id is null) as vale,
               bool_or(o.baja_cambio_id is not null) as dado_de_baja
          from red_ferroviaria.tramos o
         where o.origen_tipo = 'anexo-i' and o.origen_linea = f.linea and o.origen_pagina = f.pagina and o.origen_fila = f.fila
      ) t on true
      left join red_ferroviaria.incorporaciones_del_listado n on n.fila_id = f.id
     where ${donde}
     order by f.id`.execute(conexion);
  return rows.map((f) => {
    const original = aDatos(f.original);
    return {
      filaId: f.id,
      linea: f.linea,
      codigoDeRamal: f.codigo_de_ramal,
      origen: { archivo: f.archivo, pagina: f.pagina, fila: f.fila },
      importacionId: f.importacion_id,
      vigenteDesde: f.vigente_desde,
      alcance: f.alcance,
      original,
      vigente: f.corregida ? aDatos(f.corregida) : original,
      tramoId: f.tramo_id,
      tramoDadoDeBaja: f.dado_de_baja && f.tramo_id === null,
      superpuestaCon: f.superpuesta_con,
      decidida: f.decidida,
    };
  });
}

export const claveDeFila = (o: { pagina: number; fila: number }) => `${o.pagina}/${o.fila}`;

export const filasDeLaLinea = (conexion: Conexion, linea: string) => leerFilas(conexion, sql`f.linea = ${linea}`);

export const filasDelRamal = (conexion: Conexion, ramal: string) =>
  leerFilas(conexion, sql`coalesce(c.ramal, f.ramal) = ${ramal}`);

export type OrigenDeFila = { linea: string; pagina: number; fila: number };

export async function leerFila(conexion: Conexion, o: OrigenDeFila): Promise<FilaDelListado | undefined> {
  return (await leerFilas(conexion, sql`f.linea = ${o.linea} and f.pagina = ${o.pagina} and f.fila = ${o.fila}`))[0];
}
