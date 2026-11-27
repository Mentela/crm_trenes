// Jurisdicción de cada km de la red (REQ-RED-020). Reglas puras, sin base ni reloj: la fecha llega explícita.
//
// PBCP de cada línea, anexo 1 (mapa con «Límite jurisdicción») y anexo 2 (provincia de cada inmueble); SO-PE-001
// V.1.2 y V.2.3 (los avisos van a las áreas de la jurisdicción): hay que saber en qué provincia, y cuando el dato
// exista en qué departamento o municipio, cae cada km de la red. La jurisdicción se carga por segmentos ramal + km
// desde + km hasta; cada km de la red concesionada cae en exactamente una provincia: dos segmentos del mismo ramal que
// comparten km mientras rigen a la vez se rechazan, y los km concesionados sin segmento se listan como huecos.
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import { esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Provincias argentinas y la Ciudad Autónoma de Buenos Aires, con su código ISO 3166-2:AR. */
export const PROVINCIAS = {
  "AR-C": "Ciudad Autónoma de Buenos Aires",
  "AR-B": "Buenos Aires",
  "AR-K": "Catamarca",
  "AR-H": "Chaco",
  "AR-U": "Chubut",
  "AR-X": "Córdoba",
  "AR-W": "Corrientes",
  "AR-E": "Entre Ríos",
  "AR-P": "Formosa",
  "AR-Y": "Jujuy",
  "AR-L": "La Pampa",
  "AR-F": "La Rioja",
  "AR-M": "Mendoza",
  "AR-N": "Misiones",
  "AR-Q": "Neuquén",
  "AR-R": "Río Negro",
  "AR-A": "Salta",
  "AR-J": "San Juan",
  "AR-D": "San Luis",
  "AR-Z": "Santa Cruz",
  "AR-S": "Santa Fe",
  "AR-G": "Santiago del Estero",
  "AR-V": "Tierra del Fuego, Antártida e Islas del Atlántico Sur",
  "AR-T": "Tucumán",
} as const;

export type CodigoDeProvincia = keyof typeof PROVINCIAS;

export const esProvincia = (valor: unknown): valor is CodigoDeProvincia =>
  typeof valor === "string" && Object.hasOwn(PROVINCIAS, valor);

/** Lo que pide el alta de un segmento de jurisdicción. Los km son las progresivas globales del ramal. */
export type DatosDeJurisdiccion = {
  ramal: string;
  kmDesde: number | string;
  kmHasta: number | string;
  provincia: CodigoDeProvincia;
  departamento?: string | null;
  municipio?: string | null;
  /** El documento del que sale: «PBCP Belgrano anexo 1, mapa». */
  fuente: string;
  vigenteDesde: FechaCivil;
  vigenteHasta?: FechaCivil | null;
};

/** Segmento validado: km a la milésima, textos sin espacios de más y la baja explícita. */
export type SegmentoDeJurisdiccion = {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  provincia: CodigoDeProvincia;
  departamento: string | null;
  municipio: string | null;
  fuente: string;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/** Lo que ocupa un segmento en la red y en el tiempo. */
export type ExtensionDeJurisdiccion = Pick<
  SegmentoDeJurisdiccion,
  "ramal" | "kmDesde" | "kmHasta" | "vigenteDesde" | "vigenteHasta"
>;

/** Km de un tramo concesionado vigente que no tienen provincia cargada (REQ-RED-020). */
export type HuecoDeJurisdiccion = {
  tramoId: string;
  ramal: string;
  /** De menor a mayor, sea el ramal ascendente o descendente. */
  kmDesde: number;
  kmHasta: number;
};

type ErrorDeCampo = { campo: string; mensaje: string };

export const jurisdiccionInvalida = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "jurisdiccion-invalida",
    titulo: "La jurisdicción no se puede cargar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** Dos provincias para el mismo km: cada km de la red cae en exactamente una (REQ-RED-020). */
export const jurisdiccionSuperpuesta = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "jurisdiccion-superpuesta",
    titulo: "La jurisdicción se superpone con otra vigente del mismo ramal",
    estado: 409,
    detalle,
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

function km(valor: unknown, campo: string, errores: ErrorDeCampo[]): number | undefined {
  try {
    return normalizarKm(valor as number | string, campo);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push({ campo, mensaje: error.message });
    return undefined;
  }
}

/** Valida el alta de un segmento de jurisdicción. Lanza `jurisdiccion-invalida` (422) con todos los problemas juntos. */
export function validarJurisdiccion(entrada: DatosDeJurisdiccion): SegmentoDeJurisdiccion {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  if (typeof e.ramal !== "string" || !RE_CODIGO.test(e.ramal)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  const kmDesde = km(e.kmDesde, "kmDesde", errores);
  const kmHasta = km(e.kmHasta, "kmHasta", errores);
  if (kmDesde !== undefined && kmHasta !== undefined && kmDesde === kmHasta) {
    errores.push({
      campo: "kmHasta",
      mensaje: "El segmento tiene que tener largo: km desde y km hasta no pueden coincidir",
    });
  }
  if (!esProvincia(e.provincia)) {
    errores.push({ campo: "provincia", mensaje: "La provincia va con su código ISO 3166-2:AR (por ejemplo AR-B)" });
  }
  const fuente = texto(e.fuente);
  if (fuente === "") errores.push({ campo: "fuente", mensaje: "Indicá la fuente de la jurisdicción" });
  const departamento = texto(e.departamento);
  const municipio = texto(e.municipio);
  const desdeValido = esFechaCivil(e.vigenteDesde);
  if (!desdeValido) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige la jurisdicción va como AAAA-MM-DD" });
  }
  const hasta = e.vigenteHasta ?? null;
  if (hasta !== null && !esFechaCivil(hasta)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja de la jurisdicción va como AAAA-MM-DD" });
  } else if (hasta !== null && desdeValido && hasta <= (e.vigenteDesde as string)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja de la jurisdicción tiene que ser posterior a su inicio" });
  }
  if (errores.length > 0) throw jurisdiccionInvalida(errores);
  return {
    ramal: e.ramal as string,
    kmDesde: kmDesde as number,
    kmHasta: kmHasta as number,
    provincia: e.provincia as CodigoDeProvincia,
    departamento: departamento === "" ? null : departamento,
    municipio: municipio === "" ? null : municipio,
    fuente,
    vigenteDesde: e.vigenteDesde as FechaCivil,
    vigenteHasta: hasta as FechaCivil | null,
  };
}

/** Dos segmentos del mismo ramal se superponen si comparten km (más que un extremo) y rigen a la vez algún día. */
export function seSuperponenJurisdicciones(a: ExtensionDeJurisdiccion, b: ExtensionDeJurisdiccion): boolean {
  if (a.ramal !== b.ramal) return false;
  const [desdeA, hastaA] = extremosEnMetros(a);
  const [desdeB, hastaB] = extremosEnMetros(b);
  const rigenALaVez =
    (b.vigenteHasta === null || a.vigenteDesde < b.vigenteHasta) &&
    (a.vigenteHasta === null || b.vigenteDesde < a.vigenteHasta);
  return Math.max(desdeA, desdeB) < Math.min(hastaA, hastaB) && rigenALaVez;
}

/** El primer segmento de `existentes` que se superpone con `nuevo`, si hay. */
export function buscarJurisdiccionSuperpuesta<J extends ExtensionDeJurisdiccion>(
  existentes: readonly J[],
  nuevo: ExtensionDeJurisdiccion,
): J | undefined {
  return existentes.find((j) => seSuperponenJurisdicciones(j, nuevo));
}

/**
 * El segmento de jurisdicción que rige en `fecha` para el km del ramal (REQ-RED-020). Cada segmento abarca sus km de
 * menor a mayor con el menor incluido y el mayor excluido, así el km que comparten dos segmentos contiguos cae en
 * exactamente uno (el que empieza ahí); el mayor de un segmento sin otro a continuación también es suyo.
 */
export function jurisdiccionEn<J extends ExtensionDeJurisdiccion>(
  segmentos: readonly J[],
  ubicacion: { ramal: string; km: number; fecha: FechaCivil },
): J | undefined {
  const metros = enMetros(ubicacion.km);
  const vigentes = segmentos.filter((s) => s.ramal === ubicacion.ramal && rigeEn(s, ubicacion.fecha));
  const queEmpieza = vigentes.find((s) => {
    const [desde, hasta] = extremosEnMetros(s);
    return desde <= metros && metros < hasta;
  });
  return queEmpieza ?? vigentes.find((s) => extremosEnMetros(s)[1] === metros);
}

/**
 * Los km de los tramos concesionados que rigen en `fecha` que no tienen un segmento de jurisdicción vigente ese día
 * (REQ-RED-020: cada km de la red concesionada cae en una provincia). Un punto suelto no es hueco: dos segmentos
 * contiguos cubren el km que comparten.
 */
export function huecosDeJurisdiccion(
  tramos: readonly (ExtensionDeTramo & { tramoId: string })[],
  segmentos: readonly ExtensionDeJurisdiccion[],
  fecha: FechaCivil,
): HuecoDeJurisdiccion[] {
  const huecos: HuecoDeJurisdiccion[] = [];
  for (const tramo of tramos) {
    if (!rigeEn(tramo, fecha)) continue;
    const cubiertos = segmentos
      .filter((s) => s.ramal === tramo.ramal && rigeEn(s, fecha))
      .map((s) => extremosEnMetros(s))
      .sort((a, b) => a[0] - b[0]);
    let [cursor, fin] = extremosEnMetros(tramo);
    for (const [desde, hasta] of cubiertos) {
      if (hasta <= cursor) continue;
      if (desde >= fin) break;
      if (desde > cursor)
        huecos.push({ tramoId: tramo.tramoId, ramal: tramo.ramal, kmDesde: cursor / 1000, kmHasta: desde / 1000 });
      cursor = Math.max(cursor, hasta);
      if (cursor >= fin) break;
    }
    if (cursor < fin)
      huecos.push({ tramoId: tramo.tramoId, ramal: tramo.ramal, kmDesde: cursor / 1000, kmHasta: fin / 1000 });
  }
  return huecos;
}
