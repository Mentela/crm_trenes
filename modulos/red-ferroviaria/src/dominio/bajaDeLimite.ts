// Baja de un límite de la concesión mal cargado (T1-433; REQ-RED-007). Reglas puras, sin base.
//
// Circular 5, C62: lo que queda más allá de un límite no es de la concesión. Un límite mal cargado dejó afuera filas del
// listado de ramales que, sin él, son de la concesión: entran con la misma regla con que las habría cargado la importación.
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros } from "./km.ts";
import { type ExtensionDeLimite, rigenALaVez } from "./limites.ts";
import {
  formatearKm,
  type LimiteParaLaCarga,
  limiteQueCruza,
  limiteQueDejaAtras,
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
      "un límite ahí, mandá `volverACargar`",
  });

export const limiteYaDadoDeBaja = (km: number) =>
  conflicto(`El límite del km ${formatearKm(km)} ya está dado de baja por mal cargado`);

/**
 * Qué filas de las que estaban fuera de la concesión entran con los `limites` que quedan (los que rigen desde la vigencia
 * de cada una). La que sigue más allá de otro límite queda como está. Una que cruza un límite que vale no puede quedar ni
 * adentro ni afuera (`fila-cruza-limite`, 409).
 */
export function filasQueEntran<F extends FilaFueraDeLaConcesion>(
  filas: readonly F[],
  limites: (vigenteDesde: FechaCivil) => readonly LimiteParaLaCarga[],
): F[] {
  const sueltas = filas.filter((f) => !limiteQueDejaAtras(limites(f.vigenteDesde), f));
  const cruzadas = sueltas.flatMap((f) => {
    const limite = limiteQueCruza(limites(f.vigenteDesde), f);
    return limite ? [`${describirFila(f)} cruza el límite del km ${formatearKm(limite.km)}`] : [];
  });
  if (cruzadas.length > 0) {
    throw conLista(
      "fila-cruza-limite",
      "Una fila del listado quedaría cruzando otro límite de la concesión",
      "Antes hay que corregir el otro límite",
      "km",
      cruzadas,
    );
  }
  return sueltas;
}

/**
 * Que un tramo entre a la concesión no se deshace desde la aplicación: se pide a propósito (`tramos-que-entran`, 409), con
 * la lista de los que entran.
 */
export function exigirIncorporacionPedida(filas: readonly FilaFueraDeLaConcesion[], pedida: boolean): void {
  if (filas.length === 0 || pedida) return;
  throw conLista(
    "tramos-que-entran",
    "Sin ese límite entran tramos a la concesión",
    "Si el límite va en otro punto o con otros datos, mandá el correcto en `enSuLugar`; si estos tramos son de la " +
      "concesión, mandá `incorporarTramos`. Entran",
    "incorporarTramos",
    filas.map(describirFila),
  );
}

/** Un tramo ya cargado como de la concesión no puede quedar más allá del límite que va en lugar del dado de baja (409). */
export function exigirTramosDeEsteLado(
  tramos: readonly (ExtensionDeTramo & { id: string })[],
  dadoDeBaja: ExtensionDeLimite,
  enSuLugar: ExtensionDeLimite,
): void {
  const masAlla = (t: ExtensionDeTramo, l: ExtensionDeLimite) =>
    t.ramal === l.ramal && rigenALaVez(t, l) && extremosEnMetros(t)[0] >= enMetros(l.km);
  const afuera = tramos.filter((t) => masAlla(t, enSuLugar) && !masAlla(t, dadoDeBaja));
  if (afuera.length === 0) return;
  throw conLista(
    "tramos-mas-alla-del-limite",
    "Hay tramos de la concesión más allá del límite nuevo",
    `Más allá del km ${formatearKm(enSuLugar.km)} ya hay tramos cargados como de la concesión`,
    "enSuLugar/km",
    afuera.map((t) => `el tramo ${t.id} (km ${formatearKm(t.kmDesde)} a ${formatearKm(t.kmHasta)})`),
  );
}
