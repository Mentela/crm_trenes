// Los nombres que una estación tuvo antes de una corrección (T1-379; REQ-RED-004). El nombre es de `plataforma/red` y no
// guarda versiones: estas lecturas solo sirven para reconocer la estación cuando el pliego, o una carga repetida, la
// nombra como antes. Las escribe `corregirNombreDeLaRed` en `red_ferroviaria.correcciones_de_nombres`.
import { sql } from "@crm/db";
import type { Conexion } from "../contratos.ts";
import { nombreComparable } from "../dominio/anexo2.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";

/**
 * Los nombres anteriores de cada estación corregida de esos ramales, por el id de la estación. También los de las que se
 * dieron de baja por mal cargadas: el anexo 2 las reconoce para no pedir que se carguen otra vez (T1-514).
 */
export async function nombresAnterioresDeEstaciones(
  conexion: Conexion,
  ramales: readonly string[],
): Promise<Map<string, string[]>> {
  const anteriores = new Map<string, string[]>();
  if (ramales.length === 0) return anteriores;
  const { rows } = await sql<{ id: string; anterior: string }>`
    select c.elemento_id as id, c.anterior
      from red_ferroviaria.correcciones_de_nombres c
      join red.estaciones e on e.id::text = c.elemento_id
     where c.de = 'estacion' and e.ramal in (${sql.join([...ramales])})
     order by c.id`.execute(conexion);
  for (const { id, anterior } of rows) anteriores.set(id, [...(anteriores.get(id) ?? []), anterior]);
  return anteriores;
}

/**
 * La estación del ramal que se llamaba así antes de una corrección y que está, estuvo o se cargó mal en ese km. El km
 * distingue la misma estación cargada otra vez de otra que de verdad lleva el nombre que se corrigió. Primero una que vale;
 * si no, una que se dio de baja por mal cargada (`dadaDeBaja`; T1-514). `km` es el último que vale.
 *
 * Es la única lectura del módulo que mira también los km mal cargados (`red.versiones_de_km_de_estaciones`; T1-651): la
 * planilla original los sigue trayendo. Las demás leen la vista, que no los tiene.
 */
export async function estacionConNombreAnterior(
  conexion: Conexion,
  punto: { ramal: string; nombre: string; km: number },
): Promise<{ id: string; nombre: string; km: number; dadaDeBaja: boolean } | undefined> {
  const { rows } = await sql<{ id: string; nombre: string; anterior: string; km: number; vale: boolean }>`
    select e.id::text as id, e.nombre, c.anterior,
           (select u.km::float8 from red.km_de_estaciones u where u.estacion = e.id
             order by u.vigente_desde desc limit 1) as km,
           ${noDadoDeBaja("estacion", sql`e.id`)} as vale
      from red_ferroviaria.correcciones_de_nombres c
      join red.estaciones e on e.id::text = c.elemento_id
     where c.de = 'estacion' and e.ramal = ${punto.ramal}
       and exists (select 1 from red.versiones_de_km_de_estaciones k
                    where k.estacion = e.id and k.km = ${punto.km.toFixed(3)}::numeric)
     order by c.id`.execute(conexion);
  const buscado = nombreComparable(punto.nombre);
  const seLlamaban = rows.filter((f) => nombreComparable(f.anterior) === buscado);
  const estacion = seLlamaban.find((f) => f.vale) ?? seLlamaban[0];
  return estacion && { id: estacion.id, nombre: estacion.nombre, km: estacion.km, dadaDeBaja: !estacion.vale };
}
