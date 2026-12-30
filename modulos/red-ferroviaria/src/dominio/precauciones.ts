// Las precauciones de los boletines de vía que informa boletines (T2-01; REQ-RED-010; reglamento operativo art. 120). Reglas
// puras, sin base ni reloj.
//
// ADR 0012: la red fija el contrato de los dos eventos, que consumen también tráfico y STC, y está en su SPEC.md. ADR 0009 §3:
// se leen por su nombre, con este esquema propio y tolerante, que valida lo que usa e ignora los campos de más.
//
// Una precaución es temporal y nunca cambia la velocidad permanente, que decide el RTV (técnico 25.3.7.9): el puerto da las
// dos por separado y quien pregunta toma la que restringe más.
import { ErrorDeDominio } from "@crm/nucleo";
import type { Progresivas } from "./elementosEncima.ts";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { llevarKm, type Numeraciones, porQueNoSeLlevan, puntasEn, seCorrio, tramosEn } from "./numeraciones.ts";
import { type ErrorDeCampo, type FechaCivil, fechaCivilEnArgentina, instanteConZona } from "./vigencia.ts";

export const EVENTO_RESTRICCION_INCLUIDA = "boletines.restriccion.incluida";
export const EVENTO_RESTRICCION_EXCLUIDA = "boletines.restriccion.excluida";
/** La única versión que este lector entiende; una incompatible sube la versión y se registra como error. */
export const VERSION_DE_LAS_RESTRICCIONES = 1;

/** `A`: se circula a una velocidad reducida. `B`: no se circula sin autorización de quien está en la vía. */
export const TIPOS_DE_PRECAUCION = ["A", "B"] as const;
export type TipoDePrecaucion = (typeof TIPOS_DE_PRECAUCION)[number];

export type Precaucion = {
  renglonId: string;
  /** El número del boletín de vía. */
  boletin: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  tipo: TipoDePrecaucion;
  /** En km/h; 0 en el tipo B. */
  velocidad: number;
  /** La sección de bloqueo. */
  seccion: string | null;
  /** Ley 25.326: puede ser el nombre de una persona. No sale por el puerto ni en ningún evento. */
  contacto: string | null;
  /** ISO 8601 en UTC. */
  rigeDesde: string;
};
export type ExclusionDePrecaucion = { renglonId: string; rigeDesde: string };

export type Lectura<T> = { valido: true; leido: T } | { valido: false; errores: ErrorDeCampo[] };

/** Más que esto no es una velocidad de estas líneas, y la base no lo guarda. */
const VELOCIDAD_MAXIMA = 300;

const textoNoVacio = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const INSTANTE = "ISO 8601 con fecha, hora y zona horaria";
const comoObjeto = (datos: unknown) =>
  typeof datos === "object" && datos !== null && !Array.isArray(datos) ? (datos as Record<string, unknown>) : null;
const noEsUnObjeto = { valido: false as const, errores: [{ campo: "datos", mensaje: "Los datos son un objeto" }] };

function kmDe(valor: unknown): number | null {
  if (typeof valor !== "number") return null;
  try {
    return normalizarKm(valor);
  } catch (error) {
    if (error instanceof ErrorDeDominio) return null;
    throw error;
  }
}

/** Los datos de `boletines.restriccion.incluida` versión 1. Nunca lanza: devuelve todos los errores juntos, sin los valores. */
export function leerInclusion(datos: unknown): Lectura<Precaucion> {
  const d = comoObjeto(datos);
  if (d === null) return noEsUnObjeto;
  const errores: ErrorDeCampo[] = [];
  for (const campo of ["renglonId", "boletin", "linea", "ramal"]) {
    if (!textoNoVacio(d[campo])) errores.push({ campo, mensaje: "Texto no vacío" });
  }
  const [kmDesde, kmHasta] = [kmDe(d.kmDesde), kmDe(d.kmHasta)];
  if (kmDesde === null) errores.push({ campo: "kmDesde", mensaje: "Una progresiva del ramal" });
  if (kmHasta === null) errores.push({ campo: "kmHasta", mensaje: "Una progresiva del ramal" });
  const { tipo, velocidad } = d;
  if (tipo !== "A" && tipo !== "B") errores.push({ campo: "tipo", mensaje: "A o B" });
  const enRango = typeof velocidad === "number" && velocidad >= 0 && velocidad <= VELOCIDAD_MAXIMA;
  // Con dos decimales, como se guarda: 0,001 km/h quedaría en 0, que es del tipo B.
  const kmPorHora = enRango ? Math.round(velocidad * 100) / 100 : null;
  if (kmPorHora === null) {
    errores.push({ campo: "velocidad", mensaje: `Un número de km/h entre 0 y ${VELOCIDAD_MAXIMA}` });
  } else if (tipo === "B" ? kmPorHora !== 0 : tipo === "A" && kmPorHora === 0) {
    errores.push({ campo: "velocidad", mensaje: "Mayor que 0 en el tipo A, y 0 en el tipo B" });
  }
  // Tolerante: un opcional que falta vale como null.
  for (const campo of ["seccion", "contacto"]) {
    if (d[campo] != null && typeof d[campo] !== "string") errores.push({ campo, mensaje: "Texto o null" });
  }
  const rigeDesde = instanteConZona(d.rigeDesde);
  if (rigeDesde === null) errores.push({ campo: "rigeDesde", mensaje: INSTANTE });
  if (errores.length > 0) return { valido: false, errores };
  const opcional = (valor: unknown) => (textoNoVacio(valor) ? valor.trim() : null);
  return {
    valido: true,
    leido: {
      renglonId: (d.renglonId as string).trim(),
      boletin: (d.boletin as string).trim(),
      linea: (d.linea as string).trim(),
      ramal: (d.ramal as string).trim(),
      kmDesde: kmDesde as number,
      kmHasta: kmHasta as number,
      tipo: tipo as TipoDePrecaucion,
      velocidad: kmPorHora as number,
      seccion: opcional(d.seccion),
      contacto: opcional(d.contacto),
      rigeDesde: (rigeDesde as Date).toISOString(),
    },
  };
}

/** Los datos de `boletines.restriccion.excluida` versión 1. Nunca lanza. */
export function leerExclusion(datos: unknown): Lectura<ExclusionDePrecaucion> {
  const d = comoObjeto(datos);
  if (d === null) return noEsUnObjeto;
  const rigeDesde = instanteConZona(d.rigeDesde);
  const errores: ErrorDeCampo[] = [
    ...(textoNoVacio(d.renglonId) ? [] : [{ campo: "renglonId", mensaje: "Texto no vacío" }]),
    ...(rigeDesde === null ? [{ campo: "rigeDesde", mensaje: INSTANTE }] : []),
  ];
  if (errores.length > 0) return { valido: false, errores };
  return {
    valido: true,
    leido: { renglonId: (d.renglonId as string).trim(), rigeDesde: (rigeDesde as Date).toISOString() },
  };
}

const soloEse = (fecha: FechaCivil) => ({ vigenteDesde: fecha, vigenteHasta: fecha });

/**
 * Los km de una precaución en la numeración de `fecha` (técnico 24.1.3: correr un tramo mueve los números, no la vía). El
 * boletín los dice con las progresivas del día en que rige. Son varios si ese día esa vía no va seguida. Si no se puede saber
 * dónde quedó, van también los km como los dijo el boletín: ante la duda, se restringe de más y no de menos.
 */
export function kmDeLaPrecaucion(
  n: Numeraciones,
  { kmDesde, kmHasta, rigeDesde }: Pick<Precaucion, "kmDesde" | "kmHasta" | "rigeDesde">,
  fecha: FechaCivil,
): Progresivas[] {
  const suyos = { kmDesde, kmHasta };
  const dia = fechaCivilEnArgentina(new Date(rigeDesde));
  if (!seCorrio(n) || dia === fecha) return [suyos];
  if (kmDesde === kmHasta) return puntoDeLaPrecaucion(n, kmDesde, dia, fecha);
  const llevados = llevarKm(n, suyos, dia, soloEse(fecha));
  const partes = llevados.partes.map((parte) => {
    const { kmDesde: desde, kmHasta: hasta } = parte.dias[0] as Progresivas;
    return { kmDesde: desde, kmHasta: hasta };
  });
  return porQueNoSeLlevan(llevados) === null ? partes : [...partes, suyos];
}

/** Un punto se lleva con el metro de vía que tiene de cada lado: donde se tocan dos tramos pueden quedar en km distintos. */
function puntoDeLaPrecaucion(n: Numeraciones, km: number, dia: FechaCivil, fecha: FechaCivil): Progresivas[] {
  const deAlgunTramo = (metro: Progresivas) =>
    tramosEn(n, dia).some((t) => {
      const [desde, hasta] = extremosEnMetros(t);
      return desde <= enMetros(metro.kmDesde) && enMetros(metro.kmHasta) <= hasta;
    });
  const [antes, despues] = [normalizarKm(km - 0.001), normalizarKm(km + 0.001)];
  const lados = [
    { metro: { kmDesde: km, kmHasta: despues }, punta: "kmDesde" },
    { metro: { kmDesde: antes, kmHasta: km }, punta: "kmHasta" },
  ] as const;
  const suyos = lados.filter(({ metro }) => deAlgunTramo(metro));
  const seSabe = suyos.every(({ metro }) => porQueNoSeLlevan(llevarKm(n, metro, dia, soloEse(fecha))) === null);
  const kms = suyos.map(({ metro, punta }) => puntasEn(n, metro, dia, fecha)[punta]);
  return [...new Set(suyos.length > 0 && seSabe ? kms : [...kms, km])].map((suyo) => ({
    kmDesde: suyo,
    kmHasta: suyo,
  }));
}

/** Si comparten algún km, también uno solo: la precaución que termina donde empieza el tramo cuenta. */
export function seSuperponen(a: Progresivas, b: Progresivas): boolean {
  const [x, y] = [extremosEnMetros(a), extremosEnMetros(b)];
  return Math.max(x[0], y[0]) <= Math.min(x[1], y[1]);
}
