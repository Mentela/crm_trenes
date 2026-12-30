// Lo que se sacó y lo que se corrigió de la carga de una línea (T1-514; REQ-RED-004 y REQ-RED-007): los tramos (T1-497), los
// límites (T1-433), las estaciones, los pasos a nivel, las obras de arte y los segmentos de capa dados de baja por mal
// cargados, los responsables anulados (T1-422) y las filas corregidas del listado de ramales. Es lo que mira quien confirma el Acta de TdP, que congela la red
// (contrato 5.4.2 y 9.6.7). Solo lee. El motivo y el autor son del concesionario: a los demás no les llegan.
import { condicionDeAlcance, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import type { Conexion, TipoDeElementoDadoDeBaja } from "../contratos.ts";
import type { DatosDeFila } from "../dominio/listadoDeRamales.ts";
import { esDelConcesionario } from "./escrituraDelUsuario.ts";
import { aCursor, alcanceDeLaRed, exigirLinea, idDelCursor, limiteDeListado } from "./lecturas.ts";

export type FiltroDeBajasYCorrecciones = { linea: string; limite?: number; cursor?: string };

export type BajaOCorreccion = {
  cambioId: string;
  que: "baja" | "correccion";
  tipo: "tramo" | "limite" | "responsable" | "fila-del-listado" | TipoDeElementoDadoDeBaja;
  /** El id de lo que se sacó o de la fila que se corrigió. */
  id: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  capa: string | null;
  /** La fila del listado de la que salió, si salió de uno. */
  pagina: number | null;
  fila: number | null;
  registradoEn: string;
  /** Lo que decía la fila y lo que dice desde esta corrección; `null` en una baja. */
  antes: DatosDeFila | null;
  ahora: DatosDeFila | null;
  /** Solo si quien lee es del concesionario. */
  motivo?: string;
  autor?: string;
};

export type PaginaDeBajasYCorrecciones = { linea: string; elementos: BajaOCorreccion[]; siguiente: string | null };

type Fila = Omit<BajaOCorreccion, "registradoEn" | "motivo" | "autor"> & {
  registradoEn: Date;
  motivo: string;
  autor: string;
};

const datosDeFila = (alias: string) => {
  const f = sql.raw(alias);
  return sql`jsonb_build_object('ramal', ${f}.ramal, 'entre', ${f}.entre, 'kmDesde', ${f}.km_desde, 'kmHasta', ${f}.km_hasta,
    'longitudImpresa', ${f}.longitud_impresa, 'vias', ${f}.vias, 'kmViaImpreso', ${f}.km_via_impreso,
    'situacion', ${f}.situacion)`;
};
/** Las columnas de una fila del listado que una corrección puede cambiar. */
const CORREGIBLES = sql`ramal, entre, km_desde, km_hasta, longitud_impresa, vias, km_via_impreso, situacion`;

/** Las bajas y las correcciones de una línea, de la última a la primera, dentro del alcance del usuario y paginadas. */
export async function bajasYCorreccionesDelUsuario(
  conexion: Conexion,
  usuario: Usuario,
  empresaConcesionaria: string,
  { linea, limite: pedido, cursor }: FiltroDeBajasYCorrecciones,
): Promise<PaginaDeBajasYCorrecciones> {
  const alcance = alcanceDeLaRed(usuario);
  exigirLinea(usuario, linea);
  const limite = limiteDeListado(pedido);
  // Una fila corregida que pasó a otro ramal nombra a los dos: hace falta ver los dos.
  const enElAlcance = (ramal: string) => condicionDeAlcance(alcance, { linea: "linea", ramal }).enAlias("x");
  const { rows } = await sql<Fila>`
    with todo as (
      select distinct on (t.tramo_id) t.baja_cambio_id as cambio_id, 'baja' as que, 'tramo' as tipo, t.tramo_id as id,
             t.linea, t.ramal, t.ramal as ramal_anterior, t.km_desde, t.km_hasta, null as capa,
             t.origen_pagina as pagina, t.origen_fila as fila, null::jsonb as antes, null::jsonb as ahora
        from red_ferroviaria.tramos t
       where t.linea = ${linea} and t.baja_cambio_id is not null
       order by t.tramo_id, t.vigente_desde desc
    ), de_limites as (
      select l.baja_cambio_id, 'baja', 'limite', l.id, l.linea, l.ramal, l.ramal, l.km, l.km, null, null::int, null::int,
             null::jsonb, null::jsonb
        from red_ferroviaria.limites l
       where l.linea = ${linea} and l.baja_cambio_id is not null
    ), de_responsables as (
      select r.anulada_cambio_id, 'baja', 'responsable', r.id, r.linea, r.ramal, r.ramal, r.km_desde, r.km_hasta, null,
             null::int, null::int, null::jsonb, null::jsonb
        from red_ferroviaria.responsables r
       where r.linea = ${linea} and r.anulada_cambio_id is not null
    ), de_elementos as (
      select b.cambio_id, 'baja', b.tipo, b.elemento_id, b.linea, b.ramal, b.ramal, b.km_desde, b.km_hasta, b.capa,
             b.pagina, b.fila, null::jsonb, null::jsonb
        from red_ferroviaria.bajas_de_elementos b
       where b.linea = ${linea}
    ), de_filas as (
      select c.cambio_id, 'correccion', 'fila-del-listado', f.id, f.linea, c.ramal, a.ramal, c.km_desde, c.km_hasta, null,
             f.pagina, f.fila, ${datosDeFila("a")}, ${datosDeFila("c")}
        from red_ferroviaria.correcciones_de_filas_del_listado c
        join red_ferroviaria.tramos_del_listado f on f.id = c.fila_id
        cross join lateral (
          -- Lo que decía hasta entonces: la corrección anterior o, si es la primera, la fila como se cargó.
          select ${CORREGIBLES} from (
            select x.id as orden, ${CORREGIBLES} from red_ferroviaria.correcciones_de_filas_del_listado x
             where x.fila_id = c.fila_id and x.id < c.id
            union all
            select 0, ${CORREGIBLES} from red_ferroviaria.tramos_del_listado o where o.id = c.fila_id
          ) previas order by orden desc limit 1
        ) a
       where f.linea = ${linea}
    )
    select x.cambio_id::text as "cambioId", x.que, x.tipo, x.id::text as id, x.linea, x.ramal,
           x.km_desde::float8 as "kmDesde", x.km_hasta::float8 as "kmHasta", x.capa, x.pagina, x.fila, x.antes, x.ahora,
           c.registrado_en as "registradoEn", c.fundamento as motivo, c.autor
      from (select * from todo union all select * from de_limites union all select * from de_responsables
            union all select * from de_elementos union all select * from de_filas) x
      join red_ferroviaria.cambios c on c.id = x.cambio_id
     where ${enElAlcance("ramal")} and ${enElAlcance("ramal_anterior")}
       and ${cursor === undefined ? sql`true` : sql`x.cambio_id < ${idDelCursor(cursor)}::bigint`}
     order by x.cambio_id desc
     limit ${limite + 1}`.execute(conexion);
  const pagina = rows.slice(0, limite);
  const ultima = pagina.at(-1);
  const verQuien = esDelConcesionario(usuario, empresaConcesionaria);
  return {
    linea,
    elementos: pagina.map(({ motivo, autor, registradoEn, ...resto }) => ({
      ...resto,
      registradoEn: registradoEn.toISOString(),
      ...(verQuien ? { motivo, autor } : {}),
    })),
    siguiente: rows.length > limite && ultima ? aCursor([ultima.cambioId]) : null,
  };
}
