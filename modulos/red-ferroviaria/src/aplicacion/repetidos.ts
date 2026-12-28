// Lo que se corrige o se completa no deja un elemento igual a otro ningún día (REQ-RED-004; T1-482 y T1-492). Si el del
// Acta de TdP cayera en uno en que hay dos iguales, se congelarían los dos y ya no se deshace (contrato 5.4.2 y 9.6.7).
import { sql } from "@crm/db";
import { conflicto } from "@crm/nucleo";
import type { Conexion } from "../contratos.ts";
import { claveDePaso } from "../dominio/pasosANivel.ts";
import { type FechaCivil, rigeEn } from "../dominio/vigencia.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { pasosANivelALaFecha } from "./pasosANivel.ts";

/** Los días en que vale lo que se escribió. */
type Vigencia = { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null };

/**
 * El primer día de `vigencias` en que el elemento tiene la misma clave que otro, y con cuál. `dias` va en orden y trae
 * todos los días en que cambia la clave de algún elemento del ramal, también el propio: entre dos de ellos no cambia
 * nada, así que alcanza con mirarlos. Se llama después de escribir, en la misma transacción.
 */
export async function primerRepetido<T>(
  vigencias: readonly Vigencia[],
  dias: readonly FechaCivil[],
  {
    leer,
    esElPropio,
    clave,
  }: {
    leer: (fecha: FechaCivil) => Promise<T[]>;
    esElPropio: (elemento: T) => boolean;
    clave: (elemento: T) => string;
  },
): Promise<{ desde: FechaCivil; otro: T } | null> {
  for (const desde of dias.filter((dia) => vigencias.some((v) => rigeEn(v, dia)))) {
    const elementos = await leer(desde);
    const propio = elementos.find(esElPropio);
    if (!propio) continue;
    const otro = elementos.find((x) => x !== propio && clave(x) === clave(propio));
    if (otro) return { desde, otro };
  }
  return null;
}

/** El inicio de cada PaN del ramal y el de cada corrección de su km o de su denominación. */
async function diasQueIdentificanPasos(trx: Conexion, ramal: string): Promise<FechaCivil[]> {
  const { rows } = await sql<{ dia: FechaCivil }>`
    select min(a.vigente_desde)::text as dia from red_ferroviaria.atributos_de_pasos_a_nivel a
      join red_ferroviaria.pasos_a_nivel p on p.id = a.paso_a_nivel_id
     where p.ramal = ${ramal} and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}
     group by p.id
    union
    select c.vigente_desde::text from red_ferroviaria.correcciones_de_pasos_a_nivel c
      join red_ferroviaria.pasos_a_nivel p on p.id = c.paso_a_nivel_id
     where p.ramal = ${ramal} and c.campo in ('km', 'denominacion') and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}
     order by dia`.execute(trx);
  return rows.map((f) => f.dia);
}

/**
 * Ramal, km y denominación identifican a un PaN: lo que se acaba de escribir, que vale en `vigencias`, no lo deja igual a
 * otro ninguno de esos días (409, con cuál y desde qué día). Va con el candado de importación de la línea tomado.
 */
export async function rechazarPasoRepetido(
  trx: Conexion,
  { pasoANivelId, ramal }: { pasoANivelId: string; ramal: string },
  vigencias: readonly Vigencia[],
): Promise<void> {
  const repetido = await primerRepetido(vigencias, await diasQueIdentificanPasos(trx, ramal), {
    leer: (fecha) => pasosANivelALaFecha(trx, { fecha, ramal }),
    esElPropio: (p) => p.pasoANivelId === pasoANivelId,
    clave: claveDePaso,
  });
  if (!repetido) return;
  const { desde, otro } = repetido;
  throw conflicto(`Desde el ${desde} el paso a nivel ${otro.pasoANivelId} ya está en ese km con ese nombre`);
}
