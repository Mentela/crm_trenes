// El tipo, los límites de patio y la posición de una estación, a una fecha y en el tiempo (T1-420; REQ-RED-012 y
// REQ-RED-033). Es la única forma de leerlos: `puntos_de_la_red` y `coordenadas_de_puntos` tienen lo que se cargó, y lo
// corregido está aparte (`0031-correcciones-de-estaciones.sql`). El nombre y el km son de `plataforma/red` (ADR 0009 §1).
import { sql } from "@crm/db";
import type { RawBuilder } from "kysely";
import type { Conexion } from "../contratos.ts";
import {
  type AtributosDeEstacion,
  atributosEnTexto,
  exigirKmEntreLosLimites,
  type KmQueRige,
  type Posicion,
  posicionEnTexto,
} from "../dominio/datosDeEstacion.ts";
import { type TramoDeValor, valoresEnElTiempo } from "../dominio/datosDePaso.ts";
import type { TipoDePunto } from "../dominio/puntos.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";

/** Subconsulta: los atributos que rigen en `fecha` de cada estación que los tiene cargados. */
export const atributosALaFecha = (fecha: FechaCivil | RawBuilder<unknown>) => sql`(
  select b.estacion_id, b.linea, b.ramal, b.fuente, coalesce(c.tipo, b.tipo) as tipo,
         case when c.tipo is null then b.patio_km_inicio else c.patio_km_inicio end as patio_km_inicio,
         case when c.tipo is null then b.patio_km_fin else c.patio_km_fin end as patio_km_fin
    from red_ferroviaria.puntos_de_la_red b
    left join lateral (
      select x.tipo, x.patio_km_inicio, x.patio_km_fin from red_ferroviaria.correcciones_de_puntos x
       where x.estacion_id = b.estacion_id and x.vigente_desde <= ${fecha}::date
       order by x.vigente_desde desc, x.id desc limit 1
    ) c on true
)`;

/**
 * Subconsulta para un `left join lateral`: la posición que rige en `fecha` de la estación `estacion`. Sin corregir, la del
 * anexo 2 con su origen; corregida, sin origen; si la corrección la sacó, ninguna fila.
 */
export const posicionALaFecha = (estacion: RawBuilder<unknown>, fecha: FechaCivil | RawBuilder<unknown>) => sql`(
  select * from (
    (select x.latitud, x.longitud, x.latitud_original, x.longitud_original, null::text as linea, null::text as archivo,
            null::int as pagina, null::int as fila, true as corregida
       from red_ferroviaria.correcciones_de_posiciones x
      where x.estacion_id = ${estacion} and x.vigente_desde <= ${fecha}::date
      order by x.vigente_desde desc, x.id desc limit 1)
    union all
    select b.latitud, b.longitud, b.latitud_original, b.longitud_original, b.linea, b.archivo, b.pagina, b.fila, false
      from red_ferroviaria.coordenadas_de_puntos b where b.estacion_id = ${estacion}
    order by corregida desc limit 1
  ) la where la.latitud is not null
)`;

type FilaDeAtributos = { tipo: TipoDePunto; inicio: string | null; fin: string | null };
const enTexto = ({ tipo, inicio, fin }: FilaDeAtributos) => {
  const limitesDePatio = inicio === null || fin === null ? null : { kmInicio: Number(inicio), kmFin: Number(fin) };
  return atributosEnTexto({ tipo, limitesDePatio });
};

/** El primer día en que rige la estación, que es el de su primer km. */
const inicioDeLaEstacion = (estacionId: string) => sql`
  (select greatest(min(k.vigente_desde), '0001-01-01')::text from red.km_de_estaciones k
    where k.estacion = ${estacionId}::bigint)`;

/** El tipo y los límites en todo el tiempo; `null` si la estación no tiene atributos en el módulo. */
export async function atributosEnElTiempo(conexion: Conexion, estacionId: string): Promise<TramoDeValor[] | null> {
  const { rows } = await sql<FilaDeAtributos & { desde: FechaCivil }>`
    select tipo, patio_km_inicio::text as inicio, patio_km_fin::text as fin, ${inicioDeLaEstacion(estacionId)} as desde
      from red_ferroviaria.puntos_de_la_red where estacion_id = ${estacionId}::bigint`.execute(conexion);
  const cargado = rows[0];
  if (!cargado) return null;
  const { rows: registradas } = await sql<FilaDeAtributos & { desde: FechaCivil }>`
    select tipo, patio_km_inicio::text as inicio, patio_km_fin::text as fin, vigente_desde::text as desde
      from red_ferroviaria.correcciones_de_puntos where estacion_id = ${estacionId}::bigint order by id`.execute(
    conexion,
  );
  return valoresEnElTiempo(
    { valor: enTexto(cargado), vigenteDesde: cargado.desde },
    registradas.map((r) => ({ valor: enTexto(r), vigenteDesde: r.desde })),
  );
}

/** La posición en todo el tiempo; `null` en los días en que no tiene. */
export async function posicionEnElTiempo(conexion: Conexion, estacionId: string): Promise<TramoDeValor[]> {
  type Fila = { latitud: number | null; longitud: number | null; desde: FechaCivil };
  const { rows } = await sql<Fila>`
    select c.latitud::float8 as latitud, c.longitud::float8 as longitud, ${inicioDeLaEstacion(estacionId)} as desde
      from (select 1) una left join red_ferroviaria.coordenadas_de_puntos c on c.estacion_id = ${estacionId}::bigint`.execute(
    conexion,
  );
  const { rows: registradas } = await sql<Fila>`
    select latitud::float8 as latitud, longitud::float8 as longitud, vigente_desde::text as desde
      from red_ferroviaria.correcciones_de_posiciones where estacion_id = ${estacionId}::bigint order by id`.execute(
    conexion,
  );
  const valor = ({ latitud, longitud }: Fila) =>
    latitud === null || longitud === null ? null : posicionEnTexto({ latitud, longitud });
  const cargada = rows[0] as Fila;
  return valoresEnElTiempo(
    { valor: valor(cargada), vigenteDesde: cargada.desde },
    registradas.map((r) => ({ valor: valor(r), vigenteDesde: r.desde })),
  );
}

export type KmDeEstacion = { km: number; vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null };

/** Los km de la estación en todo el tiempo, del primero al último. */
export async function kmsDeLaEstacion(conexion: Conexion, estacionId: string): Promise<KmDeEstacion[]> {
  const { rows } = await sql<KmDeEstacion>`
    select km::float8 as km, vigente_desde::text as "vigenteDesde", vigente_hasta::text as "vigenteHasta"
      from red.km_de_estaciones where estacion = ${estacionId}::bigint order by vigente_desde`.execute(conexion);
  return rows;
}

/** Reglamento operativo art. 14 (`exigirKmEntreLosLimites`), con lo que ya se escribió en la transacción. */
export async function exigirPatioConSuKm(
  trx: Conexion,
  estacionId: string,
  desde: FechaCivil,
  pedido: KmQueRige & { km?: number | undefined },
): Promise<void> {
  const atributos = await atributosEnElTiempo(trx, estacionId);
  if (atributos) exigirKmEntreLosLimites(atributos, await kmsDeLaEstacion(trx, estacionId), desde, pedido);
}

type RespaldoDeLaCorreccion = { caso: string; vigenteDesde: FechaCivil; cambioId: string };
const limite = (km: number | undefined) => km?.toFixed(3) ?? null;

export async function insertarCorreccionDeAtributos(
  trx: Conexion,
  estacionId: string,
  { anterior, valor }: { anterior: AtributosDeEstacion; valor: AtributosDeEstacion },
  { caso, vigenteDesde, cambioId }: RespaldoDeLaCorreccion,
): Promise<void> {
  await sql`
    insert into red_ferroviaria.correcciones_de_puntos (estacion_id, caso, tipo_anterior, patio_km_inicio_anterior,
           patio_km_fin_anterior, tipo, patio_km_inicio, patio_km_fin, vigente_desde, cambio_id)
    values (${estacionId}::bigint, ${caso}, ${anterior.tipo}, ${limite(anterior.limitesDePatio?.kmInicio)},
            ${limite(anterior.limitesDePatio?.kmFin)}, ${valor.tipo}, ${limite(valor.limitesDePatio?.kmInicio)},
            ${limite(valor.limitesDePatio?.kmFin)}, ${vigenteDesde}::date, ${cambioId}::bigint)`.execute(trx);
}

export async function insertarCorreccionDePosicion(
  trx: Conexion,
  estacionId: string,
  {
    anterior,
    valor,
  }: { anterior: Posicion | null; valor: (Posicion & { latitudOriginal: string; longitudOriginal: string }) | null },
  { caso, vigenteDesde, cambioId }: RespaldoDeLaCorreccion,
): Promise<void> {
  await sql`
    insert into red_ferroviaria.correcciones_de_posiciones (estacion_id, caso, latitud_anterior, longitud_anterior,
           latitud_original, longitud_original, latitud, longitud, vigente_desde, cambio_id)
    values (${estacionId}::bigint, ${caso}, ${anterior?.latitud ?? null}, ${anterior?.longitud ?? null},
            ${valor?.latitudOriginal ?? null}, ${valor?.longitudOriginal ?? null}, ${valor?.latitud ?? null},
            ${valor?.longitud ?? null}, ${vigenteDesde}::date, ${cambioId}::bigint)`.execute(trx);
}
