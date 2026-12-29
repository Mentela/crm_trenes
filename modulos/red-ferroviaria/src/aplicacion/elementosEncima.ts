// Qué tiene encima un tramo que se corre (T1-434; REQ-RED-003 y REQ-RED-006) o que sale de la concesión (T1-497). Solo lee,
// dentro de la transacción de quien lo mueve. Mira todos los días en que regirían las progresivas nuevas, también los que ya
// pasaron: una corrección puede regir desde antes de hoy y un elemento puede haber estado en otro km en el medio.
//
// Se controlan los responsables, las estaciones, los pasos a nivel, las obras de arte y las capas de la vía. Al correr un
// tramo, las capas van con él (T1-507, `corrimientoDeCapas.ts`) y frenan solo si alguna no se puede mover. Las zonas, la
// jurisdicción, los desvíos, los otros activos y el eje, en ningún caso; los límites de un patio (T1-420), solo al correr:
// ver «Cambio de progresivas» en SPEC.md.
import { sql } from "@crm/db";
import type { Conexion, SegmentoDeCapaDeLaRed } from "../contratos.ts";
import { capasQueNoSeCorren, type VersionDelRamal } from "../dominio/corrimientoDeCapas.ts";
import {
  cambioDeVia,
  type ElementoEncima,
  estaEnAlguno,
  kmQueQuedanSinTramo,
  patioFueraDeLaRed,
  puntoFueraDeLaRed,
  responsableQueCambiaDeVia,
  segmentoSinTramo,
  tramoConElementosEncima,
  tramoQueSaleConElementos,
} from "../dominio/elementosEncima.ts";
import { type ElementoEnLaVia, TIPOS_FUERA_DE_TRAMO, type TipoFueraDeTramo } from "../dominio/fueraDeTramo.ts";
import { limiteSuperado } from "../dominio/limites.ts";
import type { ExtensionDeTramo } from "../dominio/tramos.ts";
import { type FechaCivil, rigeEn } from "../dominio/vigencia.ts";
import { segmentosDeCapaALaFecha } from "./capas.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { leerInventario } from "./inventarioDeInicio.ts";
import { limitesALaFecha } from "./limites.ts";
import { obrasDeArteALaFecha } from "./obrasDeArte.ts";
import { pasosANivelALaFecha } from "./pasosANivel.ts";
import { leerPuntos } from "./puntos.ts";
import { responsablesALaFecha } from "./responsables.ts";
import { tramosDelRamal } from "./tramos.ts";

type Corrimiento = {
  /** La versión que se cierra. */
  vigente: ExtensionDeTramo;
  /** La que la reemplaza, desde su `vigenteDesde`. */
  nueva: ExtensionDeTramo;
  /** Los demás tramos del ramal, con y sin baja. */
  otros: readonly ExtensionDeTramo[];
  linea: string;
  /** Las versiones que valen de los segmentos del ramal, bloqueadas (`bloquearSegmentosDelRamal`). */
  segmentos: readonly SegmentoDeCapaDeLaRed[];
};

/**
 * El primer día y los que siguen en que cambia algo de lo que se mira: empieza una asignación, un segmento de una capa o
 * una estación, un paso o una obra (o su km corregido), termina una versión de un tramo del ramal, que deja de tapar el km
 * que comparte o pasa a otros, o termina un límite, que deja de poner afuera lo que está más allá.
 * Entre dos de esos días no aparece nada nuevo, así que alcanza con mirarlos.
 */
export async function diasQueCambian(
  trx: Conexion,
  { ramal, vigenteDesde }: Pick<ExtensionDeTramo, "ramal" | "vigenteDesde">,
): Promise<FechaCivil[]> {
  const { rows } = await sql<{ dia: FechaCivil }>`
    select dia::text as dia from (
      select vigente_hasta as dia from red_ferroviaria.tramos where ramal = ${ramal}
      union
      select vigente_desde from red_ferroviaria.responsables where ramal = ${ramal} and anulada_cambio_id is null
      union
      select vigente_hasta from red_ferroviaria.limites where ramal = ${ramal} and baja_cambio_id is null
      union
      select vigente_desde from red_ferroviaria.segmentos_de_capa where ramal = ${ramal} and reemplazada_por is null
      union
      select k.vigente_desde from red.km_de_estaciones k where k.ramal = ${ramal} and ${noDadoDeBaja("estacion", sql`k.estacion`)}
      union
      select c.vigente_desde from red_ferroviaria.correcciones_de_puntos c
        join red.estaciones e on e.id = c.estacion_id
       where e.ramal = ${ramal} and ${noDadoDeBaja("estacion", sql`e.id`)}
      union
      select min(a.vigente_desde) from red_ferroviaria.atributos_de_pasos_a_nivel a
        join red_ferroviaria.pasos_a_nivel p on p.id = a.paso_a_nivel_id
       where p.ramal = ${ramal} and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)} group by p.id
      union
      select c.vigente_desde from red_ferroviaria.correcciones_de_pasos_a_nivel c
        join red_ferroviaria.pasos_a_nivel p on p.id = c.paso_a_nivel_id
       where p.ramal = ${ramal} and c.campo = 'km' and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}
      union
      select o.vigente_desde from red_ferroviaria.obras_de_arte o where o.ramal = ${ramal} and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
      union
      select c.vigente_desde from red_ferroviaria.correcciones_de_obras_de_arte c
        join red_ferroviaria.obras_de_arte o on o.id = c.obra_de_arte_id
       where o.ramal = ${ramal} and c.campo = 'km' and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
    ) dias
     where dia > ${vigenteDesde}::date
     order by dia`.execute(trx);
  return [vigenteDesde, ...rows.map((f) => f.dia)];
}

/** Los patios con un límite que estaba en el tramo y queda fuera de todos (reglamento operativo art. 14; T1-420). */
const patiosConLimitesAfuera = (
  estaciones: Awaited<ReturnType<typeof leerPuntos>>,
  vigente: ExtensionDeTramo,
  quedan: readonly ExtensionDeTramo[],
  fecha: FechaCivil,
): ElementoEncima[] =>
  estaciones.flatMap((f) => {
    if (f.patio_km_inicio === null || f.patio_km_fin === null) return [];
    const limites = { kmDesde: Number(f.patio_km_inicio), kmHasta: Number(f.patio_km_fin) };
    const sale = [limites.kmDesde, limites.kmHasta].some(
      (km) => estaEnAlguno([vigente], km) && !estaEnAlguno(quedan, km),
    );
    return sale ? [{ campo: `estaciones/${f.estacion_id}`, mensaje: patioFueraDeLaRed(limites, fecha) }] : [];
  });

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
    ...patiosConLimitesAfuera(estaciones, vigente, quedan, fecha),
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
 * tramo queda fuera de todos, o un segmento de una capa de la vía no se puede correr. Cada elemento sale una vez, con el
 * primer día en que le pasa.
 */
export async function rechazarSiDejaAlgoColgado(trx: Conexion, corrimiento: Corrimiento): Promise<void> {
  const encima = new Map<string, ElementoEncima>();
  const dias = await diasQueCambian(trx, corrimiento.nueva);
  for (const fecha of dias) {
    for (const elemento of await encimaEseDia(trx, corrimiento, fecha)) {
      if (!encima.has(elemento.campo)) encima.set(elemento.campo, elemento);
    }
  }
  // T1-468: con el acta confirmada un segmento no se parte, porque lo congelado se compara por el id de cada uno.
  const conActa = (await leerInventario(trx, corrimiento.linea)) !== undefined;
  const versiones = corrimiento.segmentos as unknown as VersionDelRamal[];
  const capas = capasQueNoSeCorren({ ...corrimiento, dias, conActa }, versiones);
  if (encima.size + capas.length > 0) throw tramoConElementosEncima([...encima.values(), ...capas]);
}

/**
 * Rechaza (`tramo-con-elementos-encima`, 409) sacar un tramo de la concesión, o cambiarlo por otro, si algún día en que
 * regía deja algo sin tramo: parte de una asignación de responsable o de un segmento de una capa de la vía, una estación, un
 * paso a nivel o una obra de arte. Se llama con el cambio ya escrito en la transacción: lo que queda es lo que se lee.
 *
 * Una estación o una obra más allá de un límite que rige ese día no queda colgada: está fuera de la concesión, que es lo que
 * dice su alcance (REQ-RED-007). Un paso a nivel, una asignación o un segmento no llevan esa marca y el acta los congela
 * igual (contrato 9.6.7): frenan.
 */
export async function rechazarSiQuedaAlgoSinTramo(trx: Conexion, salen: readonly ExtensionDeTramo[]): Promise<void> {
  const encima = new Map<string, ElementoEncima>();
  for (const ramal of new Set(salen.map((t) => t.ramal))) {
    const delRamal = salen.filter((t) => t.ramal === ramal);
    const vigenteDesde = delRamal.map((t) => t.vigenteDesde).sort()[0] as FechaCivil;
    const todosLosQueQuedan = await tramosDelRamal(trx, ramal);
    // También el día en que empezó cada uno: lo que tiene encima podía regir desde antes.
    const dias = new Set([
      ...(await diasQueCambian(trx, { ramal, vigenteDesde })),
      ...delRamal.map((t) => t.vigenteDesde),
    ]);
    for (const fecha of [...dias].sort()) {
      const deEseDia = delRamal.filter((t) => rigeEn(t, fecha));
      if (deEseDia.length === 0) continue;
      const quedan = todosLosQueQuedan.filter((t) => rigeEn(t, fecha));
      for (const elemento of await sinTramoEseDia(trx, { ramal, fecha, salen: deEseDia, quedan })) {
        if (!encima.has(elemento.campo)) encima.set(elemento.campo, elemento);
      }
    }
  }
  if (encima.size > 0) throw tramoQueSaleConElementos([...encima.values()]);
}

/** Algo que va por ramal y km, con cómo se nombra en un mensaje. */
type EnLaVia = ElementoEnLaVia & { que: string };

/**
 * Lo que va por ramal y km y rige en `fecha`, de una línea o de un ramal: responsables, estaciones (también las que no
 * tienen atributos en este módulo), pasos a nivel, obras de arte y capas de la vía, por tipo, ramal y km.
 */
export async function enLaVia(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; linea?: string; ramal?: string; tipos?: readonly TipoFueraDeTramo[] },
): Promise<EnLaVia[]> {
  const { fecha, linea, ramal, tipos = TIPOS_FUERA_DE_TRAMO } = consulta;
  const donde = { fecha, linea, ramal };
  const punto = (tipo: TipoFueraDeTramo, que: string, p: { id: string; ramal: string; km: number }): EnLaVia => ({
    ...{ tipo, que, id: p.id, ramal: p.ramal, kmDesde: p.km, kmHasta: p.km },
  });
  const segmento = (tipo: TipoFueraDeTramo, que: string, id: string, s: Omit<ElementoEnLaVia, "tipo" | "id">) => ({
    ...{ tipo, que, id, ramal: s.ramal, kmDesde: s.kmDesde, kmHasta: s.kmHasta },
  });
  const leer: Record<TipoFueraDeTramo, () => Promise<EnLaVia[]>> = {
    responsable: async () =>
      (await responsablesALaFecha(conexion, donde))
        .filter((r) => linea === undefined || r.linea === linea)
        .map((r) => segmento("responsable", `la asignación de ${r.funcion}`, r.responsableId, r)),
    estacion: async () => {
      const deLaLinea =
        linea === undefined ? sql`true` : sql`k.ramal in (select id from red.ramales where linea = ${linea})`;
      const delRamal = ramal === undefined ? sql`true` : sql`k.ramal = ${ramal}`;
      const filas = await leerPuntos(conexion, fecha, sql<boolean>`${deLaLinea} and ${delRamal}`, false);
      return filas.map((f) =>
        punto("estacion", "la estación", { id: f.estacion_id, ramal: f.ramal, km: Number(f.km) }),
      );
    },
    "paso-a-nivel": async () =>
      (await pasosANivelALaFecha(conexion, donde)).map((p) =>
        punto("paso-a-nivel", "el paso a nivel", { ...p, id: p.pasoANivelId }),
      ),
    "obra-de-arte": async () =>
      (await obrasDeArteALaFecha(conexion, donde)).map((o) =>
        punto("obra-de-arte", "la obra de arte", { ...o, id: o.obraDeArteId }),
      ),
    "segmento-de-capa": async () =>
      (await segmentosDeCapaALaFecha(conexion, donde)).map((s) =>
        segmento("segmento-de-capa", `el segmento de ${s.capa}`, s.segmentoId, s),
      ),
  };
  const lista: EnLaVia[] = [];
  for (const tipo of TIPOS_FUERA_DE_TRAMO) if (tipos.includes(tipo)) lista.push(...(await leer[tipo]()));
  return lista;
}

/** Con qué nombre sale cada tipo en el `campo` de la lista que frena. */
const CARPETA: Record<TipoFueraDeTramo, string> = {
  responsable: "responsables",
  estacion: "estaciones",
  "paso-a-nivel": "pasos-a-nivel",
  "obra-de-arte": "obras-de-arte",
  "segmento-de-capa": "segmentos-de-capa",
};

async function sinTramoEseDia(
  trx: Conexion,
  c: { ramal: string; fecha: FechaCivil; salen: readonly ExtensionDeTramo[]; quedan: readonly ExtensionDeTramo[] },
): Promise<ElementoEncima[]> {
  const { ramal, fecha, salen, quedan } = c;
  const limites = await limitesALaFecha(trx, { fecha, ramal });
  return (await enLaVia(trx, { fecha, ramal })).flatMap((x): ElementoEncima[] => {
    const campo = `${CARPETA[x.tipo]}/${x.id}`;
    if (x.tipo === "responsable" || x.tipo === "segmento-de-capa") {
      const sinTramo = kmQueQuedanSinTramo(x, salen, quedan);
      return sinTramo === null ? [] : [{ campo, mensaje: segmentoSinTramo(x.que, x, sinTramo, fecha) }];
    }
    const km = x.kmDesde;
    if (!estaEnAlguno(salen, km) || estaEnAlguno(quedan, km)) return [];
    if (x.tipo !== "paso-a-nivel" && limiteSuperado(limites, { ramal, km })) return [];
    return [{ campo, mensaje: puntoFueraDeLaRed(x.que, km, fecha) }];
  });
}
