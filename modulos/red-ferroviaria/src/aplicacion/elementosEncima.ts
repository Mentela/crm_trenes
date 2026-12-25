// Qué tiene encima un tramo que se corre (T1-434; REQ-RED-003 y REQ-RED-006). Solo lee, dentro de la transacción de
// `cambiarProgresivas`. Mira todos los días en que regirían las progresivas nuevas, también los que ya pasaron: una
// corrección puede regir desde antes de hoy y un elemento puede haber estado en otro km en el medio.
//
// Se controlan los responsables, las estaciones, los pasos a nivel y las obras de arte. Las capas de la vía, las zonas, la
// jurisdicción, los desvíos, los otros activos, el eje y los límites de un patio, no: ver «Cambio de progresivas» en SPEC.md.
import { sql } from "@crm/db";
import type { Conexion } from "../contratos.ts";
import {
  cambioDeVia,
  type ElementoEncima,
  estaEnAlguno,
  puntoFueraDeLaRed,
  responsableQueCambiaDeVia,
  tramoConElementosEncima,
} from "../dominio/elementosEncima.ts";
import type { ExtensionDeTramo } from "../dominio/tramos.ts";
import { type FechaCivil, rigeEn } from "../dominio/vigencia.ts";
import { obrasDeArteALaFecha } from "./obrasDeArte.ts";
import { pasosANivelALaFecha } from "./pasosANivel.ts";
import { leerPuntos } from "./puntos.ts";
import { responsablesALaFecha } from "./responsables.ts";

type Corrimiento = {
  /** La versión que se cierra. */
  vigente: ExtensionDeTramo;
  /** La que la reemplaza, desde su `vigenteDesde`. */
  nueva: ExtensionDeTramo;
  /** Los demás tramos del ramal, con y sin baja. */
  otros: readonly ExtensionDeTramo[];
};

/**
 * El primer día de la versión nueva y los que siguen en que cambia algo de lo que se mira: empieza una asignación o una
 * estación, un paso o una obra (o su km corregido), o termina otro tramo del ramal, que deja de tapar el km que comparte.
 * Entre dos de esos días no aparece nada nuevo, así que alcanza con mirarlos.
 */
async function diasQueCambian(trx: Conexion, { nueva: { ramal, vigenteDesde } }: Corrimiento): Promise<FechaCivil[]> {
  const { rows } = await sql<{ dia: FechaCivil }>`
    select dia::text as dia from (
      select vigente_hasta as dia from red_ferroviaria.tramos where ramal = ${ramal}
      union
      select vigente_desde from red_ferroviaria.responsables where ramal = ${ramal}
      union
      select vigente_desde from red.km_de_estaciones where ramal = ${ramal}
      union
      select min(a.vigente_desde) from red_ferroviaria.atributos_de_pasos_a_nivel a
        join red_ferroviaria.pasos_a_nivel p on p.id = a.paso_a_nivel_id
       where p.ramal = ${ramal} group by p.id
      union
      select c.vigente_desde from red_ferroviaria.correcciones_de_pasos_a_nivel c
        join red_ferroviaria.pasos_a_nivel p on p.id = c.paso_a_nivel_id
       where p.ramal = ${ramal} and c.campo = 'km'
      union
      select vigente_desde from red_ferroviaria.obras_de_arte where ramal = ${ramal}
      union
      select c.vigente_desde from red_ferroviaria.correcciones_de_obras_de_arte c
        join red_ferroviaria.obras_de_arte o on o.id = c.obra_de_arte_id
       where o.ramal = ${ramal} and c.campo = 'km'
    ) dias
     where dia > ${vigenteDesde}::date
     order by dia`.execute(trx);
  return [vigenteDesde, ...rows.map((f) => f.dia)];
}

/** Lo que ese día quedaría en los km viejos, en orden: responsables, estaciones, pasos a nivel y obras de arte. */
async function encimaEseDia(trx: Conexion, c: Corrimiento, fecha: FechaCivil): Promise<ElementoEncima[]> {
  const { vigente, nueva } = c;
  const { ramal, kmDesde, kmHasta } = vigente;
  const quedan = [nueva, ...c.otros.filter((t) => rigeEn(t, fecha))];
  const fuera = (carpeta: string, que: string, puntos: { id: string; km: number }[]): ElementoEncima[] =>
    puntos
      .filter((p) => estaEnAlguno([vigente], p.km) && !estaEnAlguno(quedan, p.km))
      .map((p) => ({ campo: `${carpeta}/${p.id}`, mensaje: puntoFueraDeLaRed(que, p.km, fecha) }));

  const responsables = await responsablesALaFecha(trx, { fecha, ramal });
  // También las que no tienen atributos en este módulo.
  const estaciones = await leerPuntos(trx, fecha, sql<boolean>`k.ramal = ${ramal}`, false);
  const pasos = await pasosANivelALaFecha(trx, { fecha, ramal, kmDesde, kmHasta });
  const obras = await obrasDeArteALaFecha(trx, { fecha, ramal, kmDesde, kmHasta });
  return [
    ...responsables.flatMap((r) => {
      const cambio = cambioDeVia(vigente, nueva, r);
      const campo = `responsables/${r.responsableId}`;
      return cambio === null ? [] : [{ campo, mensaje: responsableQueCambiaDeVia(r, cambio, fecha) }];
    }),
    ...fuera(
      "estaciones",
      "la estación",
      estaciones.map((f) => ({ id: f.estacion_id, km: Number(f.km) })),
    ),
    ...fuera(
      "pasos-a-nivel",
      "el paso a nivel",
      pasos.map((p) => ({ id: p.pasoANivelId, km: p.km })),
    ),
    ...fuera(
      "obras-de-arte",
      "la obra de arte",
      obras.map((o) => ({ id: o.obraDeArteId, km: o.km })),
    ),
  ];
}

/**
 * Rechaza (`tramo-con-elementos-encima`, 409) correr un tramo si, algún día en que regirían las progresivas nuevas, una
 * asignación de responsable pasa a cubrir otra vía, o una estación, un paso a nivel o una obra de arte que estaba en el
 * tramo queda fuera de todos. Cada elemento sale una vez, con el primer día en que le pasa.
 */
export async function rechazarSiDejaAlgoColgado(trx: Conexion, corrimiento: Corrimiento): Promise<void> {
  const encima = new Map<string, ElementoEncima>();
  for (const fecha of await diasQueCambian(trx, corrimiento)) {
    for (const elemento of await encimaEseDia(trx, corrimiento, fecha)) {
      if (!encima.has(elemento.campo)) encima.set(elemento.campo, elemento);
    }
  }
  if (encima.size > 0) throw tramoConElementosEncima([...encima.values()]);
}
