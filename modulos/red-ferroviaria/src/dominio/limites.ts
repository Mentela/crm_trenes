// Límites de la concesión (REQ-RED-007). Reglas puras, sin base ni reloj: la fecha de vigencia llega explícita.
//
// PBCP Urquiza anexo 1, p. 22, 28, 33, 34 y 45; PBCP Belgrano anexo 1, mapa («Límite de concesión»); circular 5, C62:
// en cada ramal hay que fijar dónde termina la concesión, incluidos los empalmes con otras redes y los pasos de
// frontera. Un límite es un punto ramal + km con su tipo y su fuente, y ningún tramo concesionado lo cruza: un tramo
// puede terminar en el límite, pero no seguir del otro lado.
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import { esFechaCivil, type FechaCivil } from "./vigencia.ts";

/**
 * Tipos de límite (REQ-RED-007): donde termina la concesión sin seguir otra red (Garupá km 582,400 en Urquiza), el
 * empalme con otra red (Concordia–Salto Grande) y la frontera con otro país (Socompa, Paso de los Libres).
 */
export const TIPOS_DE_LIMITE = ["fin-de-concesion", "empalme", "frontera"] as const;
export type TipoDeLimite = (typeof TIPOS_DE_LIMITE)[number];

/** Lo que pide el alta de un límite. `fuente` es el documento que lo fija (por ejemplo «PBCP Urquiza anexo 1, p. 22»). */
export type DatosDeLimite = {
  ramal: string;
  km: number | string;
  tipo: TipoDeLimite;
  fuente: string;
  /** Qué hay en el límite: «Garupá», «Puente internacional Paso de los Libres–Uruguayana». */
  descripcion?: string | null;
  vigenteDesde: FechaCivil;
  vigenteHasta?: FechaCivil | null;
};

/** Límite validado: km a la milésima, textos sin espacios de más y la baja explícita. */
export type Limite = {
  ramal: string;
  km: number;
  tipo: TipoDeLimite;
  fuente: string;
  descripcion: string | null;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Lo que ocupa un límite en la red y en el tiempo. */
export type ExtensionDeLimite = Pick<Limite, "ramal" | "km" | "vigenteDesde" | "vigenteHasta">;

type ErrorDeCampo = { campo: string; mensaje: string };

export const limiteInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "limite-invalido",
    titulo: "El límite no se puede cargar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** Un tramo concesionado seguiría del otro lado de un límite de la concesión (REQ-RED-007). */
export const tramoCruzaLimite = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "tramo-cruza-limite",
    titulo: "Un tramo concesionado no puede cruzar un límite de la concesión",
    estado: 409,
    detalle,
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/** Valida el alta de un límite. Lanza `limite-invalido` (422) con todos los problemas juntos. */
export function validarLimite(entrada: DatosDeLimite): Limite {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  if (typeof e.ramal !== "string" || !RE_CODIGO.test(e.ramal)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  let km: number | undefined;
  try {
    km = normalizarKm(e.km as number | string, "km");
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push({ campo: "km", mensaje: error.message });
  }
  if (!TIPOS_DE_LIMITE.includes(e.tipo as TipoDeLimite)) {
    errores.push({ campo: "tipo", mensaje: `El tipo de límite es uno de: ${TIPOS_DE_LIMITE.join(", ")}` });
  }
  // REQ-RED-007: cada límite con su fuente.
  const fuente = texto(e.fuente);
  if (fuente === "") errores.push({ campo: "fuente", mensaje: "Indicá la fuente que fija el límite" });
  const descripcion = texto(e.descripcion);
  const desdeValido = esFechaCivil(e.vigenteDesde);
  if (!desdeValido) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige el límite va como AAAA-MM-DD" });
  }
  const hasta = e.vigenteHasta ?? null;
  if (hasta !== null && !esFechaCivil(hasta)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja del límite va como AAAA-MM-DD" });
  } else if (hasta !== null && desdeValido && hasta <= (e.vigenteDesde as string)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja del límite tiene que ser posterior a su inicio" });
  }
  if (errores.length > 0) throw limiteInvalido(errores);
  return {
    ramal: e.ramal as string,
    km: km as number,
    tipo: e.tipo as TipoDeLimite,
    fuente,
    descripcion: descripcion === "" ? null : descripcion,
    vigenteDesde: e.vigenteDesde as FechaCivil,
    vigenteHasta: hasta as FechaCivil | null,
  };
}

export const rigenALaVez = (
  a: { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null },
  b: { vigenteDesde: FechaCivil; vigenteHasta: FechaCivil | null },
) =>
  (b.vigenteHasta === null || a.vigenteDesde < b.vigenteHasta) &&
  (a.vigenteHasta === null || b.vigenteDesde < a.vigenteHasta);

/**
 * Un tramo cruza un límite si son del mismo ramal, rigen a la vez algún día y el km del límite queda estrictamente
 * dentro del tramo (REQ-RED-007). Terminar justo en el límite no es cruzarlo. Vale igual para progresivas
 * descendentes. Se compara a la milésima.
 */
export function cruzaElLimite(tramo: ExtensionDeTramo, limite: ExtensionDeLimite): boolean {
  if (tramo.ramal !== limite.ramal || !rigenALaVez(tramo, limite)) return false;
  const [desde, hasta] = extremosEnMetros(tramo);
  const km = enMetros(limite.km);
  return desde < km && km < hasta;
}

/** Un límite de la concesión para ubicar un punto (una OdA, una estación): su ramal y su km. */
export type LimiteParaElPunto = { ramal: string; km: number };

/**
 * El límite que un punto deja atrás (REQ-RED-007): el más cercano de su ramal con el km estrictamente menor que el del
 * punto. Lo que queda del lado de las progresivas mayores está fuera de la concesión (como en la carga del listado de
 * ramales: Garupá km 582,400 en la troncal UC de Urquiza, con Posadas km 598,199 más allá); un punto justo en el límite
 * todavía es de la concesión (el puente internacional de la frontera). `undefined` si el punto está dentro.
 */
export function limiteSuperado<L extends LimiteParaElPunto>(
  limites: readonly L[],
  punto: { ramal: string; km: number },
): L | undefined {
  const km = enMetros(punto.km);
  return limites.filter((l) => l.ramal === punto.ramal && enMetros(l.km) < km).sort((a, b) => b.km - a.km)[0];
}

/** El primer límite de `limites` que cruza `tramo`, si hay. */
export function buscarLimiteCruzado<L extends ExtensionDeLimite>(
  limites: readonly L[],
  tramo: ExtensionDeTramo,
): L | undefined {
  return limites.find((l) => cruzaElLimite(tramo, l));
}
