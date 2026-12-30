// Lo que la auditoría lleva de los criterios de asignación (T2-07; REQ-ACC-019; contrato 7.2.10.2; Ley 25.326, art. 4).
// La cadena no se corrige y sale entera en toda exportación, así que de un borrador no lleva su contenido: lleva quién lo
// cargó, cuándo y dos compromisos con sal (`compromisoDeHuellas`). Prueban después qué decía sin mostrarlo antes:
//
// - `contenido`: los pesos y el resumen de cambios. Al publicar son públicos, y la auditoría los lleva con su sal: quien
//   tenga la cadena vuelve a calcular el compromiso del alta y comprueba que se publicó lo que se había cargado.
// - `mediciones`: cómo se mide cada factor. Es texto libre que puede nombrar a una persona: ni las mediciones ni su sal
//   van nunca a la auditoría. Se comprueban con las columnas reservadas de `acceso.criterios` (0006).
//
// Son dos sales: con una sola, publicar la de los pesos dejaría probar las mediciones.
import { createHash } from "node:crypto";
import { compromisoDeHuellas } from "./compromisoDeHuellas.ts";
import { type DatosDeCriterios, FACTORES } from "./criterios.ts";
import { MARCA_DE_RESERVADO } from "./textosEnLaAuditoria.ts";

export type SalesDeCriterios = { contenido: string; mediciones: string };

type Version = {
  id: string;
  empresaId: string;
  numero: number;
  factores: DatosDeCriterios["factores"];
  cambios: string | null;
  registradoPor: string | null;
  registradoEn: string;
  conservarHasta: string;
};

const huella = (valor: string | number) => createHash("sha256").update(String(valor), "utf8").digest("hex");

/** Cada valor entra con el SHA-256 de su texto en UTF-8. Los nombres están en SPEC.md y no cambian. */
export function compromisosDeCriterios(
  { factores, cambios }: Pick<Version, "factores" | "cambios">,
  sales: SalesDeCriterios,
) {
  const pesos = Object.fromEntries(FACTORES.map((f) => [`${f}.peso`, huella(factores[f].peso)]));
  const mediciones = Object.fromEntries(FACTORES.map((f) => [`${f}.medicion`, huella(factores[f].medicion)]));
  return {
    contenido: compromisoDeHuellas({
      sal: sales.contenido,
      huellas: { ...pesos, ...(cambios === null ? {} : { cambios: huella(cambios) }) },
    }),
    mediciones: compromisoDeHuellas({ sal: sales.mediciones, huellas: mediciones }),
  };
}

/** Un borrador: qué versión es, quién la cargó, cuándo y los compromisos. */
export const borradorAuditado = (version: Version, sales: SalesDeCriterios) => ({
  id: version.id,
  empresaId: version.empresaId,
  numero: version.numero,
  estado: "borrador",
  registradoPor: version.registradoPor,
  registradoEn: version.registradoEn,
  conservarHasta: version.conservarHasta,
  compromisos: compromisosDeCriterios(version, sales),
});

/** La versión recién publicada: todo menos las mediciones, con la sal que comprueba el compromiso de su contenido. */
export const publicacionAuditada = <V extends Version>(version: V, sales: SalesDeCriterios) => ({
  ...version,
  factores: Object.fromEntries(
    FACTORES.map((f) => [f, { peso: version.factores[f].peso, medicion: MARCA_DE_RESERVADO }]),
  ),
  compromisos: compromisosDeCriterios(version, sales),
  salDelContenido: sales.contenido,
});
