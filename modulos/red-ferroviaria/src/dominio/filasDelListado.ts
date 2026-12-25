// Las filas de los listados de ramales después de cargarlas (T1-497; REQ-RED-004 y REQ-RED-007). Reglas puras, sin base.
//
// Contrato 5.2.7: la información del pliego no se da por exacta y nada se corrige en silencio. Una fila mal cargada se
// corrige con motivo: lo que decía queda, y desde entonces vale la fila corregida, también al importar otra vez el listado.
import { conflicto, ErrorDeDominio } from "@crm/nucleo";
import { enMetros, normalizarKm } from "./km.ts";
import {
  type DatosDeFila,
  diceLoMismo,
  formatearKm,
  type LimiteParaLaCarga,
  limiteQueCruza,
  limiteQueDejaAtras,
} from "./listadoDeRamales.ts";

/** De lo que dice la fila, lo que cambia su tramo. */
export const mismoTramo = (a: DatosDeFila, b: DatosDeFila) =>
  a.ramal === b.ramal && a.kmDesde === b.kmDesde && a.kmHasta === b.kmHasta && a.situacion === b.situacion;

/** Los datos solos, sin lo demás que traiga el objeto. */
export const datosDeFila = (f: DatosDeFila): DatosDeFila => ({
  ramal: f.ramal,
  entre: f.entre,
  kmDesde: f.kmDesde,
  kmHasta: f.kmHasta,
  longitudImpresa: f.longitudImpresa,
  vias: f.vias,
  kmViaImpreso: f.kmViaImpreso,
  situacion: f.situacion,
});

const filaInvalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "fila-invalida",
    titulo: "La fila corregida no se puede cargar",
    estado: 422,
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

/** La fila con lo corregido encima. Rechaza la que queda sin largo (REQ-RED-002, 422) y la que no cambia nada (409). */
export function corregirFila(fila: DatosDeFila, corregida: Partial<DatosDeFila>): DatosDeFila {
  const enKm = (campo: "kmDesde" | "kmHasta" | "longitudImpresa" | "kmViaImpreso") => {
    const valor = corregida[campo] === undefined ? fila[campo] : corregida[campo];
    if (valor === null) return null;
    const km = normalizarKm(valor, `corregida/${campo}`);
    if (km < 0 && (campo === "longitudImpresa" || campo === "kmViaImpreso")) {
      throw filaInvalida(`corregida/${campo}`, "Una longitud no es negativa");
    }
    return km;
  };
  const nueva: DatosDeFila = {
    ...datosDeFila({ ...fila, ...corregida }),
    entre: corregida.entre === undefined ? fila.entre : corregida.entre?.trim() || null,
    kmDesde: enKm("kmDesde") as number,
    kmHasta: enKm("kmHasta") as number,
    longitudImpresa: enKm("longitudImpresa") as number,
    kmViaImpreso: enKm("kmViaImpreso"),
  };
  if (enMetros(nueva.kmDesde) === enMetros(nueva.kmHasta)) {
    throw filaInvalida("corregida/kmHasta", "El km desde y el km hasta coinciden: el tramo no tiene largo");
  }
  if (diceLoMismo(fila, nueva)) throw conflicto("La fila ya dice eso: no hay nada para corregir");
  return nueva;
}

const rango = (f: { kmDesde: number; kmHasta: number }) => `km ${formatearKm(f.kmDesde)} a ${formatearKm(f.kmHasta)}`;

const conflictoDeFila = (codigo: string, titulo: string, detalle: string, mensajes: string[] = []) =>
  new ErrorDeDominio({
    codigo,
    titulo,
    estado: 409,
    detalle,
    ...(mensajes.length > 0 ? { errores: mensajes.map((mensaje) => ({ campo: "fila", mensaje })) } : {}),
  });

/** REQ-RED-007: una fila no cruza un límite que vale. Es el control de la importación (`cruza-limite`). */
export function exigirQueNoCruce(limites: readonly LimiteParaLaCarga[], fila: DatosDeFila): void {
  const cruzado = limiteQueCruza(limites, fila);
  if (!cruzado) return;
  throw conflictoDeFila(
    "fila-cruza-limite",
    "La fila cruza un límite de la concesión",
    `La fila (${rango(fila)}) cruza el límite del km ${formatearKm(cruzado.km)}: tiene que terminar en él`,
  );
}

/** REQ-RED-007: la fila que tiene o va a tener tramo no puede quedar más allá de un límite. */
export function exigirDentroDeLaConcesion(limites: readonly LimiteParaLaCarga[], fila: DatosDeFila): void {
  const limite = limiteQueDejaAtras(limites, fila);
  if (!limite) return;
  throw conflictoDeFila(
    "fila-fuera-de-la-concesion",
    "La fila queda fuera de la concesión",
    `La fila (${rango(fila)}) queda más allá del límite del km ${formatearKm(limite.km)}: no lleva tramo. Si ya tiene uno, ` +
      "antes hay que darlo de baja; si el límite está mal, hay que dar de baja el límite",
  );
}

type Ocupado = { tramoId: string; kmDesde: number; kmHasta: number };

/**
 * REQ-RED-002: la fila entra solo en lugar de los tramos con que se superpone, y quien lo pide los nombra a todos en
 * `enLugarDe`. Uno de más tampoco vale: para sacarlo está la baja del tramo.
 */
export function exigirLosQueSeSuperponen(superpuestos: readonly Ocupado[], enLugarDe: readonly string[]): void {
  const faltan = superpuestos.filter((t) => !enLugarDe.includes(t.tramoId));
  if (faltan.length > 0) {
    throw conflictoDeFila(
      "tramo-superpuesto",
      "La fila se superpone con otro tramo",
      "Los tramos de un ramal no se superponen. Si la fila que vale es esta, nombrá en `enLugarDe` los tramos con que se superpone",
      faltan.map((t) => `el tramo ${t.tramoId} (${rango(t)})`),
    );
  }
  const sobran = enLugarDe.filter((id) => !superpuestos.some((t) => t.tramoId === id));
  if (sobran.length > 0) {
    throw conflicto(`La fila no se superpone con ${sobran.map((id) => `el tramo ${id}`).join(" ni con ")}`);
  }
}

/**
 * Sacar un tramo le quita también las progresivas y las situaciones que se le cambiaron después de cargarlo, con sus actos,
 * y el que entra en su lugar no las hereda: se pide a propósito.
 */
export function exigirDescarteDeCambios(
  tramoId: string,
  cambios: { versiones: number; situaciones: number },
  pedido: boolean,
): void {
  if (pedido || (cambios.versiones <= 1 && cambios.situaciones <= 1)) return;
  throw conflictoDeFila(
    "tramo-con-cambios-posteriores",
    "El tramo tiene cambios posteriores a su carga",
    `Al tramo ${tramoId} se le cambiaron las progresivas o la situación después de cargarlo, y eso deja de valer con él. ` +
      "Si es lo que corresponde, mandá `descartarCambios`; lo que siga valiendo se vuelve a cargar en el tramo nuevo",
  );
}

/** Un tramo que el Concedente afectó o desafectó por un acto no se saca como un error de carga (contrato 6.2.1 y 6.3). */
export const tramoConActoDelConcedente = (tramoId: string) =>
  conflictoDeFila(
    "tramo-con-acto-del-concedente",
    "El tramo tiene un acto del Concedente",
    `El tramo ${tramoId} entró por un acto de afectación, o tiene un pedido de desafectación o ya se desafectó: no se saca ` +
      "como un error de carga",
  );

export const tramoYaDadoDeBaja = (tramoId: string) => conflicto(`El tramo ${tramoId} ya está dado de baja`);
