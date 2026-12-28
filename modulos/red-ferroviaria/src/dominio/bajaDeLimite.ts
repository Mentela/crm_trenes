// Baja de un límite de la concesión mal cargado (T1-433; REQ-RED-007). Reglas puras, sin base.
//
// Circular 5, C62: lo que queda más allá de un límite no es de la concesión. Un límite mal cargado dejó afuera filas del
// listado de ramales que, sin él, son de la concesión: entran con la misma regla con que las habría cargado la importación.
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import { kmQueQuedanSinTramo } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import { type ExtensionDeLimite, rigenALaVez } from "./limites.ts";
import {
  formatearKm,
  type LimiteParaLaCarga,
  limiteQueCruza,
  limiteQueDejaAtras,
  superpuestoConLaFila,
  type TramoDelListado,
} from "./listadoDeRamales.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import type { FechaCivil } from "./vigencia.ts";

/** Una fila del listado de ramales que se cargó fuera de la concesión y todavía no tiene tramo. */
export type FilaFueraDeLaConcesion = Pick<TramoDelListado, "ramal" | "kmDesde" | "kmHasta" | "situacion" | "origen"> & {
  filaId: string;
  vigenteDesde: FechaCivil;
};

const describirFila = (f: FilaFueraDeLaConcesion) =>
  `la fila ${f.origen.fila} de la página ${f.origen.pagina} (km ${formatearKm(f.kmDesde)} a ${formatearKm(f.kmHasta)})`;

const conLista = (codigo: string, titulo: string, detalle: string, campo: string, mensajes: string[]) =>
  new ErrorDeDominio({
    codigo,
    titulo,
    estado: 409,
    detalle: `${detalle}: ${mensajes.join("; ")}`,
    errores: mensajes.map((mensaje) => ({ campo, mensaje })),
  });

/** Volver a cargar un límite donde se dio de baja otro tiene que ser a propósito. */
export const limiteDadoDeBaja = (limiteId: string, { ramal, km }: { ramal: string; km: number }) =>
  new ErrorDeDominio({
    codigo: "limite-dado-de-baja",
    titulo: "En ese punto se dio de baja un límite mal cargado",
    estado: 409,
    detalle:
      `El límite ${limiteId} del ramal ${ramal}, km ${formatearKm(km)}, se dio de baja por mal cargado. Si de verdad hay ` +
      "un límite ahí, mandá `volverACargar` (en una baja, dentro de `enSuLugar`)",
  });

export const limiteYaDadoDeBaja = (km: number) =>
  conflicto(`El límite del km ${formatearKm(km)} ya está dado de baja por mal cargado`);

/** Una fila que ya no está más allá de ningún límite y no entra: se superpone con un tramo cargado o con otra que entra. */
export type FilaQueNoEntra<F extends FilaFueraDeLaConcesion> = {
  fila: F;
  con: { tramoId: string } | { filaId: string };
  detalle: string;
};
export type DecisionDeFilas<F extends FilaFueraDeLaConcesion> = { entran: F[]; noEntran: FilaQueNoEntra<F>[] };

/**
 * Qué filas de las que estaban fuera de la concesión entran con los `limites` que quedan (los que rigen desde la vigencia
 * de cada una) y los `tramos` ya cargados del ramal. La que sigue más allá de otro límite queda como está.
 *
 * REQ-RED-002: los tramos de un ramal no se superponen. Como en la importación, vale lo que se cargó primero: las filas se
 * miran en el orden en que vienen (el de carga) y no entra la que se superpone con un tramo o con otra que ya entró; una
 * que no entró no frena a las que siguen. Una que entraría y cruza un límite que vale no puede quedar ni adentro ni
 * afuera (`fila-cruza-limite`, 409).
 */
export function filasQueEntran<F extends FilaFueraDeLaConcesion>(
  filas: readonly F[],
  limites: (vigenteDesde: FechaCivil) => readonly LimiteParaLaCarga[],
  tramos: readonly (ExtensionDeTramo & { tramoId: string })[],
): DecisionDeFilas<F> {
  const entran: F[] = [];
  const noEntran: FilaQueNoEntra<F>[] = [];
  const ocupados: (ExtensionDeTramo & Pick<FilaQueNoEntra<F>, "con" | "detalle">)[] = tramos.map((t) => ({
    ...t,
    con: { tramoId: t.tramoId },
    detalle: `el tramo ${t.tramoId} (km ${formatearKm(t.kmDesde)} a ${formatearKm(t.kmHasta)})`,
  }));
  for (const fila of filas) {
    if (limiteQueDejaAtras(limites(fila.vigenteDesde), fila)) continue;
    const superpuesto = superpuestoConLaFila(ocupados, fila);
    if (superpuesto) {
      noEntran.push({ fila, con: superpuesto.con, detalle: `se superpone con ${superpuesto.detalle}` });
      continue;
    }
    entran.push(fila);
    ocupados.push({ ...fila, vigenteHasta: null, con: { filaId: fila.filaId }, detalle: describirFila(fila) });
  }
  const cruzadas = entran.flatMap((f) => {
    const limite = limiteQueCruza(limites(f.vigenteDesde), f);
    return limite ? [`${describirFila(f)} cruza el límite del km ${formatearKm(limite.km)}`] : [];
  });
  if (cruzadas.length > 0) {
    throw conLista(
      "fila-cruza-limite",
      "Una fila del listado quedaría cruzando otro límite de la concesión",
      "Antes hay que corregir el otro límite o, si lo mal cargado es la fila, la fila",
      "km",
      cruzadas,
    );
  }
  return { entran, noEntran };
}

/**
 * Las filas sin tramo que llegan más allá del límite dado de baja, no quedan más allá de otro y tienen km que ningún tramo
 * cubre. La baja del límite no las incorpora: alguien les sacó el tramo a propósito (T1-497). Pero sus km vuelven a ser de
 * la concesión, y lo que haya en ellos queda sin tramo debajo: hay que decirlo.
 */
export const filasQueSiguenSinTramo = <F extends FilaFueraDeLaConcesion>(
  filas: readonly F[],
  kmDelLimite: number,
  limites: (vigenteDesde: FechaCivil) => readonly LimiteParaLaCarga[],
  tramos: readonly ExtensionDeTramo[],
): F[] => {
  const vigentes = tramos.filter((t) => t.vigenteHasta === null);
  return filas.filter(
    (f) =>
      extremosEnMetros(f)[1] > enMetros(kmDelLimite) &&
      !limiteQueDejaAtras(limites(f.vigenteDesde), f) &&
      kmQueQuedanSinTramo(f, [f], vigentes) !== null,
  );
};

/**
 * Que un tramo entre a la concesión, o que una fila quede sin entrar, no pasa en silencio: se pide a
 * propósito (`tramos-que-entran`, 409), con la lista de los que entran y de los que no, con su porqué.
 */
export function exigirIncorporacionPedida<F extends FilaFueraDeLaConcesion>(
  { entran, noEntran }: DecisionDeFilas<F>,
  pedida: boolean,
): void {
  if ((entran.length === 0 && noEntran.length === 0) || pedida) return;
  throw conLista(
    "tramos-que-entran",
    "Sin ese límite entran tramos a la concesión",
    "Si el límite va en otro punto o con otros datos, mandá el correcto en `enSuLugar`: la lista puede achicarse. Si los " +
      `tramos que quedan son de la concesión, mandá \`incorporarTramos\`. ${entran.length > 0 ? "Entran" : "No entra ninguno"}`,
    "incorporarTramos",
    [
      ...entran.map(describirFila),
      ...noEntran.map(({ fila, detalle }) => `no entra ${describirFila(fila)}: ${detalle}`),
    ],
  );
}

/**
 * Un tramo ya cargado como de la concesión no puede quedar más allá del límite que se carga (409). No cuenta el que ya
 * estaba más allá del dado de baja que reemplaza, si reemplaza uno.
 */
export function exigirTramosDeEsteLado(
  tramos: readonly (ExtensionDeTramo & { id: string })[],
  dadoDeBaja: ExtensionDeLimite | null,
  enSuLugar: ExtensionDeLimite,
  campo = "enSuLugar/km",
): void {
  const masAlla = (t: ExtensionDeTramo, l: ExtensionDeLimite) =>
    t.ramal === l.ramal && rigenALaVez(t, l) && extremosEnMetros(t)[0] >= enMetros(l.km);
  const afuera = tramos.filter((t) => masAlla(t, enSuLugar) && !(dadoDeBaja && masAlla(t, dadoDeBaja)));
  if (afuera.length === 0) return;
  throw conLista(
    "tramos-mas-alla-del-limite",
    "Hay tramos de la concesión más allá del límite nuevo",
    `Más allá del km ${formatearKm(enSuLugar.km)} ya hay tramos cargados como de la concesión`,
    campo,
    afuera.map((t) => `el tramo ${t.id} (km ${formatearKm(t.kmDesde)} a ${formatearKm(t.kmHasta)})`),
  );
}
