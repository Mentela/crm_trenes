// Criterios de asignación de ventanas (REQ-ACC-009). Contrato 7.2.3.3 y técnico 5.4.1.4: si falta capacidad, se asigna
// con criterios objetivos, comprobables y previamente publicados: seguridad operacional, eficiencia, continuidad, mínimo
// conflicto y uso efectivo histórico de la capacidad asignada. Acá están las versiones; la asignación que las usa es T2-14.
import { rolesDelConcesionarioValidos, tieneRol, type Usuario } from "@crm/identidad";
import { type ErrorDeCampo, LARGO_MAXIMO_DE_TEXTO } from "./operadores.ts";

/** Los cinco factores del contrato 7.2.3.3. */
export const FACTORES = [
  "seguridadOperacional",
  "eficiencia",
  "continuidad",
  "minimoConflicto",
  "usoEfectivoHistorico",
] as const;

export type Factor = (typeof FACTORES)[number];

/** Peso entero, sobre 100, y cómo se mide: contrato 7.2.3.3, «factores objetivos y comprobables». */
export type PesoDeFactor = { peso: number; medicion: string };

export type DatosDeCriterios = { factores: Record<Factor, PesoDeFactor>; cambios?: string | null };

/** Borrador hasta que se publica; la vigente es la última publicada, y las publicadas antes quedan reemplazadas. */
export const ESTADOS_DE_CRITERIOS = ["borrador", "vigente", "reemplazada"] as const;

export type EstadoDeCriterios = (typeof ESTADOS_DE_CRITERIOS)[number];

const NOMBRES: Record<Factor, string> = {
  seguridadOperacional: "la seguridad operacional",
  eficiencia: "la eficiencia",
  continuidad: "la continuidad",
  minimoConflicto: "el mínimo conflicto",
  usoEfectivoHistorico: "el uso efectivo histórico de la capacidad asignada",
};

/**
 * Faltas de una versión, todas juntas. Contrato 7.2.3.3: van los cinco factores, cada uno con peso («Interpretación:
 * validar con el asesor»: el pliego no fija los pesos ni si alguno puede ser cero; se pide que los cinco cuenten).
 */
export function erroresDeCriterios(criterios: {
  factores?: Partial<Record<Factor, Partial<PesoDeFactor>>>;
  cambios?: string | null;
}): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  let suma = 0;
  for (const factor of FACTORES) {
    const campo = `factores.${factor}`;
    const dato = criterios.factores?.[factor];
    if (!dato) {
      errores.push({ campo, mensaje: `Falta ${NOMBRES[factor]} (contrato 7.2.3.3)` });
      continue;
    }
    const { peso = Number.NaN, medicion = "" } = dato;
    if (!Number.isInteger(peso) || peso < 1 || peso > 100) {
      errores.push({ campo: `${campo}.peso`, mensaje: `El peso de ${NOMBRES[factor]} es un entero de 1 a 100` });
    }
    if (medicion.trim() === "" || medicion.length > LARGO_MAXIMO_DE_TEXTO) {
      errores.push({ campo: `${campo}.medicion`, mensaje: `Falta cómo se mide ${NOMBRES[factor]}, o es muy largo` });
    }
    suma += peso;
  }
  if (errores.length === 0 && suma !== 100) {
    errores.push({ campo: "factores", mensaje: `Los pesos suman 100, y suman ${suma}` });
  }
  if ((criterios.cambios?.length ?? 0) > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "cambios", mensaje: "El resumen de cambios es muy largo" });
  }
  return errores;
}

/**
 * Por qué una versión no se puede publicar ahora, o `null`. Contrato 7.2.3.3 («previamente publicados»): la hora de
 * publicación decide qué versión se aplica a cada solicitud, así que avanza siempre, y el número también.
 */
export function motivoParaNoPublicar(
  version: { numero: number; registradoEn: Date },
  ultima: { numero: number; publicadaEn: Date } | null,
  ahora: Date,
): string | null {
  if (ultima && ultima.numero > version.numero) {
    return `Ya se publicó la versión ${ultima.numero}, posterior a esta: cargá una versión nueva`;
  }
  if (ahora < version.registradoEn || (ultima && ahora <= ultima.publicadaEn)) {
    return "La hora de esta publicación no es posterior a la de la última: reintentá";
  }
  return null;
}

/** Contrato 7.2.10.2: el rol concesionario, sin el de operador, subcontratista o CNRT en el mismo usuario. */
export const esConcesionario = (usuario: Usuario) =>
  tieneRol(usuario, "concesionario") && rolesDelConcesionarioValidos(usuario);

/**
 * Lee los borradores, y crea y publica versiones. Contrato 7.2.10.2: nadie conoce antes de su publicación con qué
 * criterios se va a asignar, así que no alcanza con el rol: el usuario es de la empresa concesionaria. El alcance lo
 * mira aparte el caso de uso.
 */
export const puedeGestionarCriterios = (usuario: Usuario, empresaConcesionaria: string) =>
  esConcesionario(usuario) && usuario.empresa === empresaConcesionaria;
