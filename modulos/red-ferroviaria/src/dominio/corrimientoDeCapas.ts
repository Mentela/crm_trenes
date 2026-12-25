// Correr un tramo lleva sus capas de vía (T1-507; REQ-RED-003 y REQ-RED-008 a REQ-RED-011). Reglas puras, sin base.
//
// Técnico 24.1.3: cambiar las progresivas mueve los números, no la vía. La clase recibida es la base del 9.6.7 y el Acta de
// TdP la congela por km (contrato 5.4.2): cada segmento va al km nuevo de su misma vía, con la cuenta de `traducirKm`, que
// es la que se usa con los responsables. El que cubre más que el tramo se parte donde el tramo termina.
import type { Capa } from "./capas.ts";
import { esCapaDelInventario, type VersionDeSegmento, type VersionNueva } from "./correccionDeCapas.ts";
import { type ElementoEncima, enComun, estaEnAlguno, mismosKm, type Progresivas, rango } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import { formatearKm } from "./listadoDeRamales.ts";
import { traducirKm } from "./progresivas.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import { type FechaCivil, rigeEn } from "./vigencia.ts";

/** Una versión que vale de un segmento del ramal. */
export type VersionDelRamal = VersionDeSegmento & { segmentoId: string; capa: Capa };

export type CorrimientoDeTramo = {
  /** La versión del tramo que se cierra. */
  vigente: ExtensionDeTramo;
  /** La que la reemplaza, desde su `vigenteDesde` y sin baja. */
  nueva: ExtensionDeTramo;
};

const rigeDespues = (v: VersionDeSegmento, dia: FechaCivil) => v.vigenteHasta === null || dia < v.vigenteHasta;

const alKmNuevo = ({ vigente, nueva }: CorrimientoDeTramo, p: Progresivas): Progresivas => ({
  kmDesde: traducirKm(vigente, nueva, p.kmDesde),
  kmHasta: traducirKm(vigente, nueva, p.kmHasta),
});

/** Cubre vía del tramo que cambia de km. Al invertirlo, el que lo cubre entero queda en los mismos km. */
function seCorre(c: CorrimientoDeTramo, v: VersionDeSegmento): boolean {
  if (!rigeDespues(v, c.nueva.vigenteDesde)) return false;
  const delTramo = enComun(c.vigente, v);
  return delTramo !== null && !mismosKm(delTramo, alKmNuevo(c, delTramo));
}

/** Los bordes del tramo que caen adentro de la versión, en metros y de menor a mayor. */
function bordesAdentro(tramo: Progresivas, v: VersionDeSegmento): number[] {
  const [desde, hasta] = extremosEnMetros(v);
  return extremosEnMetros(tramo).filter((borde) => desde < borde && borde < hasta);
}

/** Lo que cubre la versión fuera del tramo: hasta dos pedazos. */
function fueraDelTramo(tramo: Progresivas, v: VersionDeSegmento): Progresivas[] {
  const [desde, hasta] = extremosEnMetros(v);
  const [inicio, fin] = extremosEnMetros(tramo);
  return [
    [desde, Math.min(hasta, inicio)],
    [Math.max(desde, fin), hasta],
  ].flatMap(([a, b]) =>
    (a as number) < (b as number) ? [{ kmDesde: (a as number) / 1000, kmHasta: (b as number) / 1000 }] : [],
  );
}

/** Por qué una versión no se puede correr, o no puede quedar donde está, con el primer día en que pasa; `null` si se puede. */
function problemaDe(
  c: CorrimientoDeTramo & { otros: readonly ExtensionDeTramo[]; dias: readonly FechaCivil[]; conActa: boolean },
  v: VersionDelRamal,
): string | null {
  const { vigente, nueva } = c;
  const que = `el segmento de ${v.capa} (${rango(v)}, vía ${v.via})`;
  const desde = [v.vigenteDesde, nueva.vigenteDesde].sort().at(-1) as FechaCivil;
  // Lo que no es de este tramo no se mueve. Si queda en los km nuevos, estos dirían lo de otra vía: en la misma capa se
  // encimaría con lo que trae el tramo (REQ-RED-008), y en otra pasaría a valer para él sin que nadie lo haya cargado.
  const ajeno = fueraDelTramo(vigente, v).flatMap((p) => enComun(nueva, p) ?? [])[0];
  if (ajeno) return `${que} ocupa del ${rango(ajeno)}, que desde el ${desde} pasa a ser de este tramo`;
  // REQ-RED-003: una punta que se apoyaba solo en este tramo quedaría en un km sin ninguno.
  const [inicio, fin] = extremosEnMetros(vigente);
  const puntas = fueraDelTramo(vigente, v).flatMap((p) => extremosEnMetros(p).filter((m) => m === inicio || m === fin));
  for (const dia of c.dias.filter((d) => rigeEn(v, d))) {
    const quedan = [nueva, ...c.otros.filter((t) => rigeEn(t, dia))];
    // El que solo toca la punta y ya no tenía ningún tramo debajo no empeora: quedó así al sacar el de al lado.
    if (enComun(vigente, v) === null && !quedan.some((t) => enComun(t, v) !== null)) continue;
    const suelta = puntas.find((m) => !estaEnAlguno(quedan, m / 1000));
    if (suelta !== undefined) {
      return `${que} tiene una parte que no es de este tramo y empieza en el km ${formatearKm(suelta / 1000)}, que desde el ${dia} no es de ninguno`;
    }
  }
  if (!seCorre(c, v)) return null;
  if (c.conActa && esCapaDelInventario(v.capa) && bordesAdentro(vigente, v).length > 0) {
    return `${que} cubre más que este tramo, y con el Acta de TdP confirmada no se parte: lo congelado se compara segmento por segmento`;
  }
  const corrido = alKmNuevo(c, enComun(vigente, v) as Progresivas);
  return enMetros(corrido.kmDesde) === enMetros(corrido.kmHasta) ? `${que} quedaría sin largo` : null;
}

/**
 * Los segmentos que no dejan correr el tramo, cada uno una vez, por el primer día en que le pasa algo. `versiones` son las
 * que valen en el ramal; `dias`, los días desde el cambio en que algo empieza o termina en él, y `otros`, los demás tramos.
 */
export function capasQueNoSeCorren(
  c: CorrimientoDeTramo & { otros: readonly ExtensionDeTramo[]; dias: readonly FechaCivil[]; conActa: boolean },
  versiones: readonly VersionDelRamal[],
): ElementoEncima[] {
  const problemas = new Map<string, ElementoEncima>();
  const enOrden = versiones
    .filter((v) => rigeDespues(v, c.nueva.vigenteDesde))
    .sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : a.vigenteDesde > b.vigenteDesde ? 1 : 0));
  for (const v of enOrden) {
    const campo = `segmentos-de-capa/${v.segmentoId}`;
    const mensaje = problemas.has(campo) ? null : problemaDe(c, v);
    if (mensaje !== null) problemas.set(campo, { campo, mensaje });
  }
  return [...problemas.values()];
}

/** En qué km hay que partir cada segmento, de menor a mayor, para que cada parte quede entera adentro o afuera del tramo. */
export function cortesDeLosSegmentos(
  c: CorrimientoDeTramo,
  versiones: readonly VersionDelRamal[],
): Map<string, number[]> {
  const cortes = new Map<string, number[]>();
  for (const v of versiones.filter((x) => seCorre(c, x))) {
    const suyos = new Set([...(cortes.get(v.segmentoId) ?? []), ...bordesAdentro(c.vigente, v).map((m) => m / 1000)]);
    if (suyos.size > 0)
      cortes.set(
        v.segmentoId,
        [...suyos].sort((a, b) => a - b),
      );
  }
  return cortes;
}

/** Cómo queda una versión que se corre. */
export type VersionCorrida = {
  segmentoId: string;
  /** Si rige desde antes y no tiene fin, alcanza con ponerle la baja; si no, su lugar lo ocupan otras. */
  cierre: "baja" | "reemplazo";
  /** La corrida y, si la reemplazada regía desde antes del cambio, la que conserva esos días con los km viejos. */
  nuevas: VersionNueva[];
  antes: Progresivas;
  despues: Progresivas;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Las versiones que van a los km nuevos, ya partidas: cada una cabe entera en el tramo. */
export function correrVersiones(c: CorrimientoDeTramo, versiones: readonly VersionDelRamal[]): VersionCorrida[] {
  const dia = c.nueva.vigenteDesde;
  return versiones
    .filter((v) => seCorre(c, v))
    .map((v) => {
      const despues = alKmNuevo(c, v);
      const desdeAntes = v.vigenteDesde < dia;
      const vigenteDesde = desdeAntes ? dia : v.vigenteDesde;
      const cierre = desdeAntes && v.vigenteHasta === null ? "baja" : "reemplazo";
      const corrida = {
        ...v,
        ...despues,
        vigenteDesde,
        corregida: true,
        campos: ["kmDesde", "kmHasta"],
        cambiaKm: true,
      };
      const deAntes = { ...v, vigenteHasta: dia, corregida: false, campos: [], cambiaKm: false };
      return {
        segmentoId: v.segmentoId,
        cierre,
        nuevas: cierre === "reemplazo" && desdeAntes ? [deAntes, corrida] : [corrida],
        antes: { kmDesde: v.kmDesde, kmHasta: v.kmHasta },
        despues,
        vigenteDesde,
        vigenteHasta: v.vigenteHasta,
      };
    });
}
