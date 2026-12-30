// Capas de atributos de la vía por segmento (REQ-RED-008). Reglas puras, sin base.
//
// Técnico anexo III (≈427 filas en Belgrano, ≈104 en San Martín, ≈125 en Urquiza, con cortes propios); PBCP de cada
// línea, anexo 1 (activos lineales con otros cortes); técnico 25.3.7.9: los atributos de la vía vienen con particiones
// distintas según el anexo. Por eso cada atributo es una capa de segmentos ramal + km desde + km hasta independiente:
// dos segmentos vigentes de la misma capa no se superponen en un ramal (en doble vía, la ascendente y la descendente
// son segmentos distintos; la vía única ocupa las dos), y un km sin segmento de una capa queda «sin dato», nunca se
// completa con el valor de al lado (contrato 5.2.7: lo que no está no se adivina).
import { ErrorDeDominio } from "@crm/nucleo";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { type ErrorDeCampo, esFechaCivil, type FechaCivil, rigeEn } from "./vigencia.ts";

/** Las capas de atributos de la vía (REQ-RED-008). */
export const CAPAS = ["clase", "velocidad", "carga-por-eje", "superestructura", "intervencion", "regimen"] as const;
export type Capa = (typeof CAPAS)[number];

/** Clases de vía del anexo III, de menor a mayor exigencia (la renovación deja clase IV). */
export const CLASES_DE_VIA = ["I", "II", "III", "IV"] as const;
export type ClaseDeVia = (typeof CLASES_DE_VIA)[number];

/**
 * Intervención a cargo del concesionario en el anexo III: «Mant.», «ML» (mejoramiento liviano), «MP» (mejoramiento
 * pesado), «Renov.» y «Vía Renovada» (obra en curso, Circunvalar Santa Fe).
 */
export const INTERVENCIONES = [
  "mantenimiento",
  "mejoramiento-liviano",
  "mejoramiento-pesado",
  "renovacion",
  "via-renovada",
] as const;
export type Intervencion = (typeof INTERVENCIONES)[number];

/** Régimen de operación del tramo (técnico anexo III, p. 521, 525 y 531). */
export const REGIMENES = [
  "tarifa-regulada",
  "tarifa-no-regulada-por-operacion-especial",
  "tarifa-no-regulada-por-limitacion",
] as const;
export type Regimen = (typeof REGIMENES)[number];

/** En doble vía, la ascendente y la descendente son segmentos distintos; la vía única ocupa las dos. */
export const VIAS = ["unica", "ascendente", "descendente"] as const;
export type Via = (typeof VIAS)[number];

/** La marca de un km donde la capa no tiene segmento vigente. */
export const SIN_DATO = "sin dato" as const;
export type SinDato = typeof SIN_DATO;

/**
 * La clase de vía de un segmento (REQ-RED-009): la recibida (inventario inicial), la actual (la que corresponde a la
 * velocidad del sector, Res. 87/2019) y la exigida (la columna del anexo III que corresponde a la línea). `null` es
 * «sin dato».
 */
export type ValorDeClase = { recibida: ClaseDeVia | null; actual: ClaseDeVia | null; exigida: ClaseDeVia | null };

/**
 * Un campo de los activos lineales que el listado no informa («No Informa», «S/D» o la celda vacía): queda «sin dato»
 * con el texto original (REQ-RED-011; contrato 5.2.7: lo que no está no se adivina).
 */
export type CampoSinDato = { sinDato: true; texto: string };

export const esCampoSinDato = (valor: unknown): valor is CampoSinDato =>
  typeof valor === "object" &&
  valor !== null &&
  (valor as CampoSinDato).sinDato === true &&
  typeof (valor as CampoSinDato).texto === "string" &&
  Object.keys(valor).length === 2;

/** El valor de cada capa. */
export type ValoresDeCapa = {
  clase: ValorDeClase;
  velocidad: { kmPorHora: number };
  "carga-por-eje": { toneladas: number };
  /**
   * Los campos de los activos lineales (durmiente, fijación, perfil, balasto…), como los imprime el anexo, o «sin dato»
   * con el texto original (REQ-RED-011).
   */
  superestructura: Record<string, string | CampoSinDato>;
  intervencion: { intervencion: Intervencion };
  regimen: { regimen: Regimen };
};

/** Lo que pide el alta de un segmento de una capa. Los km son las progresivas globales del ramal. */
export type DatosDeSegmentoDeCapa = {
  [C in Capa]: {
    capa: C;
    ramal: string;
    via?: Via;
    kmDesde: number | string;
    kmHasta: number | string;
    valor: ValoresDeCapa[C];
    vigenteDesde: FechaCivil;
    vigenteHasta?: FechaCivil | null;
  };
}[Capa];

/** Segmento validado: km a la milésima, la vía y la baja explícitas. */
export type SegmentoDeCapa = {
  [C in Capa]: {
    capa: C;
    ramal: string;
    via: Via;
    kmDesde: number;
    kmHasta: number;
    valor: ValoresDeCapa[C];
    vigenteDesde: FechaCivil;
    vigenteHasta: FechaCivil | null;
  };
}[Capa];

/** Lo que miran la superposición y la consulta por km. */
export type ExtensionDeSegmento = Pick<
  SegmentoDeCapa,
  "capa" | "ramal" | "via" | "kmDesde" | "kmHasta" | "vigenteDesde" | "vigenteHasta"
>;

/** El valor de cada capa en un km: los segmentos que rigen (uno por vía) o «sin dato». */
export type AtributosEnElKm<S> = Record<Capa, S[] | SinDato>;

/** Km de la red concesionada sin segmento de una capa. */
export type HuecoDeCapa = { tramoId: string; ramal: string; kmDesde: number; kmHasta: number; longitud: number };

/** Los huecos de una capa en una línea, con el total de km sin dato. */
export type HuecosDeCapaPorLinea = { capa: Capa; linea: string; km: number; huecos: HuecoDeCapa[] };

export const segmentoInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "segmento-invalido",
    titulo: "El segmento no se puede cargar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** REQ-RED-008: dos segmentos vigentes de la misma capa no se superponen en un ramal. */
export const segmentoSuperpuesto = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "segmento-superpuesto",
    titulo: "El segmento se superpone con otro vigente de la misma capa",
    estado: 409,
    detalle,
  });

const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const RE_CAMPO = /^[a-z][a-z-]*$/;

const esUno = <T extends string>(lista: readonly T[], valor: unknown): valor is T =>
  typeof valor === "string" && (lista as readonly string[]).includes(valor);

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

const claseONulo = (valor: unknown) => valor === null || esUno(CLASES_DE_VIA, valor);

/** El error del valor de una capa, o `null` si vale. */
export function errorDelValor(capa: Capa, valor: unknown): string | null {
  if (!esObjeto(valor)) return "El valor de la capa es un objeto";
  switch (capa) {
    case "clase": {
      const { recibida, actual, exigida } = valor;
      if (![recibida, actual, exigida].every(claseONulo)) {
        return "La clase de vía es I, II, III o IV (o null si no hay dato)";
      }
      if (recibida === null && actual === null && exigida === null) {
        return "Un segmento de clase trae al menos una de las clases (recibida, actual o exigida)";
      }
      return null;
    }
    case "velocidad":
      return Number.isInteger(valor.kmPorHora) && (valor.kmPorHora as number) > 0 && (valor.kmPorHora as number) <= 300
        ? null
        : "La velocidad va en km/h enteros, mayor que cero";
    case "carga-por-eje":
      return typeof valor.toneladas === "number" && valor.toneladas > 0 && valor.toneladas <= 50
        ? null
        : "La carga por eje va en toneladas, mayor que cero";
    case "superestructura": {
      const campos = Object.entries(valor);
      if (campos.length === 0) return "La superestructura trae al menos un campo";
      return campos.every(
        ([campo, texto]) =>
          RE_CAMPO.test(campo) && ((typeof texto === "string" && texto.trim() !== "") || esCampoSinDato(texto)),
      )
        ? null
        : "Cada campo de la superestructura tiene nombre en minúsculas y un texto, o queda sin dato con su texto original";
    }
    case "intervencion":
      return esUno(INTERVENCIONES, valor.intervencion)
        ? null
        : `La intervención es una de ${INTERVENCIONES.join(", ")}`;
    case "regimen":
      return esUno(REGIMENES, valor.regimen) ? null : `El régimen es uno de ${REGIMENES.join(", ")}`;
  }
}

/** El valor con solo los campos de su capa (lo que se guarda). */
function valorDeLaCapa(capa: Capa, valor: Record<string, unknown>): Record<string, unknown> {
  switch (capa) {
    case "clase":
      return { recibida: valor.recibida, actual: valor.actual, exigida: valor.exigida };
    case "velocidad":
      return { kmPorHora: valor.kmPorHora };
    case "carga-por-eje":
      return { toneladas: valor.toneladas };
    case "superestructura":
      return Object.fromEntries(
        Object.entries(valor).map(([campo, texto]) => [
          campo,
          esCampoSinDato(texto) ? { sinDato: true, texto: texto.texto } : String(texto).trim(),
        ]),
      );
    case "intervencion":
      return { intervencion: valor.intervencion };
    case "regimen":
      return { regimen: valor.regimen };
  }
}

function km(valor: unknown, campo: string, errores: ErrorDeCampo[]): number | undefined {
  try {
    return normalizarKm(valor as number | string, campo);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio)) throw error;
    errores.push({ campo, mensaje: error.message });
    return undefined;
  }
}

/** Valida el alta de un segmento de una capa. Lanza `segmento-invalido` (422) con todos los problemas juntos. */
export function validarSegmentoDeCapa(entrada: DatosDeSegmentoDeCapa): SegmentoDeCapa {
  const e = (esObjeto(entrada) ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const capaValida = esUno(CAPAS, e.capa);
  if (!capaValida) errores.push({ campo: "capa", mensaje: `La capa es una de ${CAPAS.join(", ")}` });
  if (typeof e.ramal !== "string" || !RE_CODIGO.test(e.ramal)) {
    errores.push({ campo: "ramal", mensaje: "El ramal va en minúsculas, dígitos y guiones" });
  }
  const via = e.via ?? "unica";
  if (!esUno(VIAS, via)) errores.push({ campo: "via", mensaje: "La vía es única, ascendente o descendente" });
  const kmDesde = km(e.kmDesde, "kmDesde", errores);
  const kmHasta = km(e.kmHasta, "kmHasta", errores);
  if (kmDesde !== undefined && kmHasta !== undefined && enMetros(kmDesde) === enMetros(kmHasta)) {
    errores.push({
      campo: "kmHasta",
      mensaje: "El segmento tiene que tener largo: km desde y km hasta no pueden coincidir",
    });
  }
  if (capaValida) {
    const problema = errorDelValor(e.capa as Capa, e.valor);
    if (problema) errores.push({ campo: "valor", mensaje: problema });
  }
  const desdeValido = esFechaCivil(e.vigenteDesde);
  if (!desdeValido) {
    errores.push({ campo: "vigenteDesde", mensaje: "La fecha desde la que rige el segmento va como AAAA-MM-DD" });
  }
  const hasta = e.vigenteHasta ?? null;
  if (hasta !== null && !esFechaCivil(hasta)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja del segmento va como AAAA-MM-DD" });
  } else if (hasta !== null && desdeValido && hasta <= (e.vigenteDesde as string)) {
    errores.push({ campo: "vigenteHasta", mensaje: "La baja del segmento tiene que ser posterior a su inicio" });
  }
  if (errores.length > 0) throw segmentoInvalido(errores);
  return {
    capa: e.capa as Capa,
    ramal: e.ramal as string,
    via: via as Via,
    kmDesde: kmDesde as number,
    kmHasta: kmHasta as number,
    valor: valorDeLaCapa(e.capa as Capa, e.valor as Record<string, unknown>),
    vigenteDesde: e.vigenteDesde as FechaCivil,
    vigenteHasta: hasta as FechaCivil | null,
  } as SegmentoDeCapa;
}

/** Las dos vías que cubre un segmento de vía única. */
export const VIAS_DE_DOBLE_VIA = ["ascendente", "descendente"] as const satisfies readonly Via[];

/** Dos vías se cruzan si son la misma o si una es la única (que ocupa las dos). */
export const seCruzanLasVias = (a: Via, b: Via) => a === "unica" || b === "unica" || a === b;

/**
 * Dos segmentos de la misma capa y el mismo ramal se superponen si sus vías se cruzan, comparten km (más que un
 * extremo) y rigen a la vez algún día.
 */
export function seSuperponenSegmentos(a: ExtensionDeSegmento, b: ExtensionDeSegmento): boolean {
  if (a.capa !== b.capa || a.ramal !== b.ramal || !seCruzanLasVias(a.via, b.via)) return false;
  const [desdeA, hastaA] = extremosEnMetros(a);
  const [desdeB, hastaB] = extremosEnMetros(b);
  const rigenALaVez =
    (b.vigenteHasta === null || a.vigenteDesde < b.vigenteHasta) &&
    (a.vigenteHasta === null || b.vigenteDesde < a.vigenteHasta);
  return Math.max(desdeA, desdeB) < Math.min(hastaA, hastaB) && rigenALaVez;
}

/** El primer segmento de `existentes` que se superpone con `nuevo`, si hay. */
export function buscarSegmentoSuperpuesto<S extends ExtensionDeSegmento>(
  existentes: readonly S[],
  nuevo: ExtensionDeSegmento,
): S | undefined {
  return existentes.find((s) => seSuperponenSegmentos(s, nuevo));
}

/**
 * El valor de cada capa en el km del ramal a la fecha (REQ-RED-008): los segmentos que rigen, uno por vía (con `via`,
 * solo el de esa vía o el de vía única), o «sin dato». Cada segmento abarca sus km de menor a mayor con el menor
 * incluido y el mayor excluido, así el km que comparten dos contiguos cae en uno solo (el que empieza ahí); el mayor
 * de un segmento sin otro a continuación también es suyo.
 */
export function atributosEn<S extends ExtensionDeSegmento>(
  segmentos: readonly S[],
  ubicacion: { ramal: string; km: number; fecha: FechaCivil; via?: Via },
): AtributosEnElKm<S> {
  const metros = enMetros(ubicacion.km);
  const atributos = {} as AtributosEnElKm<S>;
  for (const capa of CAPAS) {
    const vigentes = segmentos.filter(
      (s) =>
        s.capa === capa &&
        s.ramal === ubicacion.ramal &&
        rigeEn(s, ubicacion.fecha) &&
        (ubicacion.via === undefined || seCruzanLasVias(s.via, ubicacion.via)),
    );
    const enElKm: S[] = [];
    for (const via of VIAS) {
      const deLaVia = vigentes.filter((s) => s.via === via);
      const queEmpieza = deLaVia.find((s) => {
        const [desde, hasta] = extremosEnMetros(s);
        return desde <= metros && metros < hasta;
      });
      const elegido = queEmpieza ?? deLaVia.find((s) => extremosEnMetros(s)[1] === metros);
      if (elegido) enElKm.push(elegido);
    }
    atributos[capa] = enElKm.length > 0 ? enElKm : SIN_DATO;
  }
  return atributos;
}

type TramoParaHuecos = {
  tramoId: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
};

/**
 * Los km de los tramos concesionados que rigen en `fecha` sin segmento vigente de cada capa (REQ-RED-008), por capa y
 * por línea, con el total de km. Un km está cubierto si lo cubre un segmento de la capa de cualquier vía. Sale una
 * entrada por capa y por línea con tramos, aunque no tenga huecos (km 0).
 */
export function huecosDeCapas(
  tramos: readonly TramoParaHuecos[],
  segmentos: readonly ExtensionDeSegmento[],
  fecha: FechaCivil,
  capas: readonly Capa[] = CAPAS,
): HuecosDeCapaPorLinea[] {
  const vigentes = tramos.filter((t) => rigeEn(t, fecha));
  const lineas = [...new Set(vigentes.map((t) => t.linea))].sort();
  const resultado: HuecosDeCapaPorLinea[] = [];
  for (const capa of capas) {
    for (const linea of lineas) {
      const huecos: HuecoDeCapa[] = [];
      for (const tramo of vigentes.filter((t) => t.linea === linea)) {
        const cubiertos = segmentos
          .filter((s) => s.capa === capa && s.ramal === tramo.ramal && rigeEn(s, fecha))
          .map((s) => extremosEnMetros(s))
          .sort((a, b) => a[0] - b[0]);
        let [cursor, fin] = extremosEnMetros(tramo);
        const agregar = (desde: number, hasta: number) =>
          huecos.push({
            tramoId: tramo.tramoId,
            ramal: tramo.ramal,
            kmDesde: desde / 1000,
            kmHasta: hasta / 1000,
            longitud: (hasta - desde) / 1000,
          });
        for (const [desde, hasta] of cubiertos) {
          if (hasta <= cursor) continue;
          if (desde >= fin) break;
          if (desde > cursor) agregar(cursor, desde);
          cursor = Math.max(cursor, hasta);
          if (cursor >= fin) break;
        }
        if (cursor < fin) agregar(cursor, fin);
      }
      huecos.sort((a, b) => a.ramal.localeCompare(b.ramal) || a.kmDesde - b.kmDesde);
      const metros = huecos.reduce((suma, h) => suma + enMetros(h.longitud), 0);
      resultado.push({ capa, linea, km: metros / 1000, huecos });
    }
  }
  return resultado;
}

/**
 * La primera progresiva del segmento que no cae en ningún tramo del ramal (T1-444), o `undefined` si las dos caen. El km
 * de un extremo vale. Se miran las dos progresivas, no los km del medio: los listados del pliego dejan huecos entre tramos.
 */
export function kmFueraDelRamal(
  tramos: readonly { kmDesde: number; kmHasta: number }[],
  segmento: { kmDesde: number; kmHasta: number },
): number | undefined {
  const extremos = tramos.map(extremosEnMetros);
  return [segmento.kmDesde, segmento.kmHasta].find(
    (km) => !extremos.some(([desde, hasta]) => desde <= enMetros(km) && enMetros(km) <= hasta),
  );
}

/**
 * Los km de los tramos que no tienen el dato de una capa (T1-444). `segmentos` son los de esa capa que rigen, y
 * `tieneDato` dice si uno lo trae: un segmento de clase sin la recibida no la tiene. En doble vía cada vía cuenta sus
 * km, como en la superestructura: con la ascendente cargada y la descendente no, falta la descendente.
 */
export function kmSinDatoDeCapa<S extends Pick<SegmentoDeCapa, "ramal" | "via" | "kmDesde" | "kmHasta">>(
  tramos: readonly { ramal: string; kmDesde: number; kmHasta: number }[],
  segmentos: readonly S[],
  tieneDato: (segmento: S) => boolean = () => true,
): number {
  let metros = 0;
  for (const tramo of tramos) {
    const [inicio, fin] = extremosEnMetros(tramo);
    const delRamal = segmentos
      .filter((s) => s.ramal === tramo.ramal)
      .map((s) => ({ s, extremos: extremosEnMetros(s) }))
      .filter(({ extremos: [desde, hasta] }) => desde < fin && hasta > inicio);
    const cortes = [...new Set([inicio, fin, ...delRamal.flatMap(({ extremos }) => extremos)])]
      .filter((m) => m >= inicio && m <= fin)
      .sort((a, b) => a - b);
    for (const [i, desde] of cortes.slice(0, -1).entries()) {
      const hasta = cortes[i + 1] as number;
      const aca = delRamal.filter(({ extremos }) => extremos[0] <= desde && hasta <= extremos[1]).map(({ s }) => s);
      const vias: Via[] = aca.some((s) => s.via !== "unica") ? ["ascendente", "descendente"] : ["unica"];
      const sinDato = vias.filter((via) => !aca.some((s) => seCruzanLasVias(s.via, via) && tieneDato(s)));
      metros += sinDato.length * (hasta - desde);
    }
  }
  return metros / 1000;
}
