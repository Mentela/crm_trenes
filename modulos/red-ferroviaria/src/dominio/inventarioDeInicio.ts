// Inventario de inicio de la red y discrepancias para el informe inicial (REQ-RED-022 y REQ-RED-023). Reglas puras,
// sin base ni reloj: «hoy» llega explícito.
//
// Contrato 6.1.4 a 6.1.6: el informe inicial y los anexos 1, 2 y 3 del PBCP forman el inventario inicial, y las
// discrepancias se asientan expresamente. Contrato 9.6.7 y circular 5, C125 (a) y (b): en los 2 primeros años desde la
// TdP solo se sanciona lo que modifique las condiciones relevadas en los inventarios de inicio, así que la red a la TdP,
// congelada con su huella, es la línea de base contra la que se mide qué empeoró. Contrato 6.1.3 y 6.3.5: el
// concesionario observa el estado de los bienes una sola vez, durante el informe inicial; después, fuera de término.
import { ErrorDeDominio } from "@crm/nucleo";
import { CLASES_DE_VIA, type ClaseDeVia } from "./capas.ts";
import { ordenDeClase } from "./claseDeVia.ts";
import { normalizarKm } from "./km.ts";
import { faltasDeLaPersona } from "./textosEnLaAuditoria.ts";
import {
  type ErrorDeCampo,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  type RespaldoDeDatos,
} from "./vigencia.ts";

/** Los elementos de la red que entran en el inventario de inicio. */
export const TIPOS_DE_ELEMENTO = ["tramo", "segmento-de-capa", "paso-a-nivel", "obra-de-arte"] as const;
export type TipoDeElemento = (typeof TIPOS_DE_ELEMENTO)[number];

/** Las capas de atributos de la vía que se congelan (clase, velocidad, carga por eje y superestructura). */
export const CAPAS_DEL_INVENTARIO = ["clase", "velocidad", "carga-por-eje", "superestructura"] as const;

/**
 * Un elemento de la red en el inventario de inicio o a una fecha: su clave (`<tipo>/<id>`, el id que comparten todas
 * sus versiones), su ubicación por ramal y km (un PaN o una OdA tienen `kmDesde` igual a `kmHasta`) y sus atributos
 * tal como rigen ese día (JSON puro).
 */
export type ElementoDeLaRed = {
  clave: string;
  tipo: TipoDeElemento;
  id: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  atributos: Record<string, unknown>;
  /** En un segmento de capa, el acto o el fundamento que respalda cada dato. No es un atributo: no se compara. */
  respaldos?: readonly RespaldoDeDatos[];
};

export const claveDeElemento = (tipo: TipoDeElemento, id: string) => `${tipo}/${id}`;

/**
 * Orden de cada atributo comparable (mayor es mejor); `null` si el valor no se puede comparar («sin dato»). Lo que no
 * tiene un orden (la superestructura, la zona urbana, los datos fijos del anexo) no se compara: un cambio no es por sí
 * solo un empeoramiento.
 */
const SITUACION: Record<string, number> = {
  // Contrato 7.4 y técnico 5.3.1 inc. 3: operativa, a la demanda, no operativa y clausurada definitivamente. «En
  // traspaso» sigue en servicio (SPEC, situación). Interpretación: validar con el asesor.
  "en-operacion": 3,
  "en-traspaso": 3,
  "a-la-demanda": 2,
  "sin-operacion": 1,
  "sin-circulacion": 1,
  "clausurado-transitorio": 1,
  "clausurado-definitivo": 0,
};
// Protección de un PaN de menor a mayor (técnico 27.10). Interpretación: validar con el asesor.
const PROTECCION: Record<string, number> = {
  "senalizacion-pasiva": 0,
  fonoluminosa: 1,
  "barrera-manual": 2,
  "barrera-automatica": 3,
};
// Técnico 27.9.1: bueno, regular y malo.
const CALIFICACION: Record<string, number> = { malo: 0, regular: 1, bueno: 2 };

const deTabla = (tabla: Record<string, number>) => (v: unknown) =>
  typeof v === "string" && Object.hasOwn(tabla, v) ? (tabla[v] as number) : null;
const numeroEn = (campo: string) => (v: unknown) => {
  const n = typeof v === "object" && v !== null ? (v as Record<string, unknown>)[campo] : undefined;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const booleano = (v: unknown) => (typeof v === "boolean" ? (v ? 1 : 0) : null);
const claseActual = (v: unknown) => {
  const actual = typeof v === "object" && v !== null ? (v as Record<string, unknown>).actual : undefined;
  return (CLASES_DE_VIA as readonly unknown[]).includes(actual) ? ordenDeClase(actual as ClaseDeVia) : null;
};

const RANGOS: Record<TipoDeElemento, Record<string, (v: unknown) => number | null>> = {
  tramo: { situacion: deTabla(SITUACION) },
  // Técnico 26.2.6 y circular 5, C125 (b): la clase recibida es la referencia; empeora la clase actual.
  "segmento-de-capa": { clase: claseActual, velocidad: numeroEn("kmPorHora"), "carga-por-eje": numeroEn("toneladas") },
  // Técnico 27.10.4: las señales P.1 y P.3 colocadas.
  "paso-a-nivel": { proteccion: deTabla(PROTECCION), senalP1: booleano, senalP3: booleano },
  "obra-de-arte": { calificacion: deTabla(CALIFICACION) },
};

/** Los atributos que se comparan de cada tipo de elemento, en el orden en que salen. */
export const ATRIBUTOS_COMPARABLES: Record<TipoDeElemento, readonly string[]> = {
  tramo: Object.keys(RANGOS.tramo),
  "segmento-de-capa": Object.keys(RANGOS["segmento-de-capa"]),
  "paso-a-nivel": Object.keys(RANGOS["paso-a-nivel"]),
  "obra-de-arte": Object.keys(RANGOS["obra-de-arte"]),
};

/**
 * Si `v` es un valor del dominio de ese atributo que se puede ordenar (`RANGOS`): «regular» y no «Regular» en una
 * calificación de OdA, `{ actual: "II", … }` y no `"II"` en la clase, `{ kmPorHora: 60 }` y no `60` en la velocidad.
 */
export function valorComparable(tipo: TipoDeElemento, atributo: string, v: unknown): boolean {
  const rango = RANGOS[tipo]?.[atributo];
  return rango !== undefined && rango(v) !== null;
}

/** Qué valores admite cada atributo comparable, para el mensaje de error. */
const DOMINIOS: Record<TipoDeElemento, Record<string, string>> = {
  tramo: { situacion: `uno de ${Object.keys(SITUACION).join(", ")}` },
  "segmento-de-capa": {
    clase: `{ recibida, actual, exigida } con la clase actual en ${CLASES_DE_VIA.join(", ")}`,
    velocidad: "{ kmPorHora } con un número",
    "carga-por-eje": "{ toneladas } con un número",
  },
  "paso-a-nivel": {
    proteccion: `uno de ${Object.keys(PROTECCION).join(", ")}`,
    senalP1: "true o false",
    senalP3: "true o false",
  },
  "obra-de-arte": { calificacion: `uno de ${Object.keys(CALIFICACION).join(", ")}` },
};

const esObjetoPlano = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const clavesDe = (v: Record<string, unknown>) => Object.keys(v).sort().join("\u0000");

/**
 * Si el valor relevado de una corrección se puede comparar como el del pliego al que corrige (REQ-RED-022 y
 * REQ-RED-023): la corrección es candidata a la línea de base del escudo de los 2 primeros años (circular 5, C125 (b)),
 * y un valor que no se puede ordenar apagaría sin aviso el control de ese atributo. En un atributo comparable el nuevo
 * siempre tiene que ser del dominio del atributo, también cuando el original no tiene dato (una OdA sin inspección: un
 * valor fuera de dominio dejaría el atributo sin control para siempre); si el original se podía ordenar, además tiene
 * que tener su forma (un objeto con las mismas claves, o un valor del mismo tipo). Lo que no tiene orden no se controla.
 */
export function erroresDelValorCorregido(
  tipo: TipoDeElemento,
  atributo: string,
  original: unknown,
  nuevo: unknown,
): ErrorDeCampo[] {
  if (RANGOS[tipo]?.[atributo] === undefined) return [];
  const originalComparable = valorComparable(tipo, atributo, original);
  const mismaForma = !originalComparable
    ? true
    : esObjetoPlano(original)
      ? esObjetoPlano(nuevo) && clavesDe(nuevo) === clavesDe(original)
      : typeof nuevo === typeof original;
  if (mismaForma && valorComparable(tipo, atributo, nuevo)) return [];
  return [
    {
      campo: "valorNuevo",
      mensaje: `No se puede comparar con el valor del pliego: «${atributo}» va como ${DOMINIOS[tipo][atributo]}${
        originalComparable && esObjetoPlano(original) ? `, con las claves ${Object.keys(original).join(", ")}` : ""
      }`,
    },
  ];
}

/** Si `actual` es peor que `inicial` en ese atributo; sin orden o sin dato en alguno de los dos, no. */
export function esPeor(tipo: TipoDeElemento, atributo: string, inicial: unknown, actual: unknown): boolean {
  const rango = RANGOS[tipo]?.[atributo];
  if (rango === undefined) return false;
  const antes = rango(inicial);
  const ahora = rango(actual);
  return antes !== null && ahora !== null && ahora < antes;
}

export type Empeoramiento = { clave: string; atributo: string; inicial: unknown; actual: unknown };

/**
 * Compara el inventario de inicio con la red a una fecha, elemento por elemento (por su clave): qué atributos
 * empeoraron y qué elementos del inventario ya no rigen (desafectados o dados de baja, que no son un empeoramiento).
 */
export function empeoramientos(
  inicial: readonly ElementoDeLaRed[],
  actual: readonly ElementoDeLaRed[],
): { empeorados: Empeoramiento[]; sinVigencia: string[] } {
  const porClave = new Map(actual.map((e) => [e.clave, e]));
  const empeorados: Empeoramiento[] = [];
  const sinVigencia: string[] = [];
  for (const elemento of inicial) {
    const hoy = porClave.get(elemento.clave);
    if (!hoy) {
      sinVigencia.push(elemento.clave);
      continue;
    }
    for (const atributo of ATRIBUTOS_COMPARABLES[elemento.tipo]) {
      if (!Object.hasOwn(elemento.atributos, atributo)) continue;
      const antes = elemento.atributos[atributo];
      const ahora = hoy.atributos[atributo];
      if (esPeor(elemento.tipo, atributo, antes, ahora)) {
        empeorados.push({ clave: elemento.clave, atributo, inicial: antes, actual: ahora });
      }
    }
  }
  return { empeorados, sinVigencia };
}

/**
 * Estado de una corrección del informe inicial (ADR 0017, A + D, aplicado por decisión de la revisión de la PR #215):
 * la que carga el concesionario queda `propuesta` hasta que se registra la conformidad de BCyL o de la CNRT (acta o
 * nota de conformidad con su huella y la comunicación fehaciente, contrato 34.3); recién `conforme` puede mover la
 * línea de base. Contrato 6.1.4 a 6.1.6: el informe inicial lo relevan las partes, no lo fija una sola.
 */
export const ESTADOS_DE_LA_CORRECCION = ["propuesta", "conforme"] as const;
export type EstadoDeLaCorreccion = (typeof ESTADOS_DE_LA_CORRECCION)[number];

/**
 * Una corrección asentada en el informe inicial: el valor relevado de un atributo de un elemento, si se conoce, el
 * valor que regía el día del relevamiento (el que corrige), y si ya tiene la conformidad de BCyL o de la CNRT
 * (`conforme`; ver `ESTADOS_DE_LA_CORRECCION`).
 */
export type CorreccionDelInforme = {
  discrepanciaId: string;
  clave: string;
  atributo: string;
  valorNuevo: unknown;
  relevadoEl: FechaCivil;
  valorOriginal?: unknown;
  conforme: boolean;
};

/** Una corrección que cambió la línea de base: el valor del acta de TdP y el relevado que lo reemplaza. */
export type CorreccionAplicada = {
  clave: string;
  atributo: string;
  discrepanciaId: string;
  valorDelActa: unknown;
  valorRelevado: unknown;
  relevadoEl: FechaCivil;
};

/**
 * Por qué una corrección no entró en la línea de base: relevada después del plazo del informe inicial
 * (`fuera-de-plazo`), hecha sobre un valor que no es el vigente en la línea de base (`otro-valor-del-acta`: el del acta
 * de TdP o, si ya hay correcciones aplicadas de ese atributo, el de la última; la red cambió entre la TdP y el
 * relevamiento, o la corrección no encadena con las anteriores), con un valor fuera del dominio del atributo
 * (`valor-no-comparable`) o todavía sin la conformidad de BCyL o de la CNRT (`sin-conformidad`; ADR 0017, A + D).
 */
export const MOTIVOS_DE_CORRECCION_NO_APLICADA = [
  "fuera-de-plazo",
  "otro-valor-del-acta",
  "valor-no-comparable",
  "sin-conformidad",
] as const;
export type MotivoDeCorreccionNoAplicada = (typeof MOTIVOS_DE_CORRECCION_NO_APLICADA)[number];
export type CorreccionNoAplicada = CorreccionAplicada & { motivo: MotivoDeCorreccionNoAplicada };

/** Igualdad de dos valores JSON, sin importar el orden de las claves (como el JSON canónico de la huella). */
function mismoJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => mismoJson(x, b[i]));
  }
  if (!esObjetoPlano(a) || !esObjetoPlano(b)) return false;
  const definidas = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined);
  const ka = definidas(a);
  return ka.length === definidas(b).length && ka.every((k) => Object.hasOwn(b, k) && mismoJson(a[k], b[k]));
}

/**
 * Los días que dura el informe inicial desde la TdP: REQ-RED-023, «Transición (120 días)»; contrato 6.1.1 y 6.3.5.
 * Pasado ese plazo una discrepancia nueva está fuera de término aunque no se haya registrado el cierre, y una
 * corrección relevada después no entra en la línea de base. Interpretación: validar con el asesor.
 */
export const DIAS_DEL_INFORME_INICIAL = 120;

/** El último día del informe inicial de una línea: la TdP más `DIAS_DEL_INFORME_INICIAL` días corridos. */
export function finDelInformeInicial(fechaDeTdP: FechaCivil): FechaCivil {
  const [a, m, d] = fechaDeTdP.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + DIAS_DEL_INFORME_INICIAL)).toISOString().slice(0, 10);
}

/**
 * La línea de base de la comparación: el inventario de inicio congelado en el acta de TdP con las correcciones del
 * informe inicial encima. Contrato 6.1.4 a 6.1.6: el informe inicial y los anexos forman el inventario inicial, y sus
 * discrepancias se asientan expresamente; circular 5, C125 (b): se sanciona lo que modifique las condiciones
 * relevadas. Las correcciones se recorren en orden (fecha de relevamiento y orden de carga) y encadenan: cada una se
 * mide contra el valor vigente (el del acta con las ya aplicadas encima), no solo contra el del acta. Entra la que está
 * relevada hasta `relevadasHasta`, cuyo `valorOriginal` (si lo trae) es el vigente, con un valor del dominio del
 * atributo y con la conformidad de BCyL o de la CNRT (ADR 0017, A + D: sin ella queda `propuesta` y no mueve la línea
 * de base); las demás salen en `noAplicadas` con el primer motivo que no cumplen, en ese orden (ver
 * `MotivoDeCorreccionNoAplicada`). Por elemento y atributo, `aplicadas` trae la que rige (la última aplicada) con el
 * valor del acta que reemplaza. Una corrección de un elemento que no está en el inventario o de un atributo que no
 * tiene no cambia nada. No modifica `inicial`. Interpretación: validar con el asesor.
 */
export function lineaDeBase(
  inicial: readonly ElementoDeLaRed[],
  correcciones: readonly CorreccionDelInforme[],
  opciones: { relevadasHasta?: FechaCivil } = {},
): { elementos: ElementoDeLaRed[]; aplicadas: CorreccionAplicada[]; noAplicadas: CorreccionNoAplicada[] } {
  const porClave = new Map(inicial.map((e) => [e.clave, e]));
  const llaveDe = (clave: string, atributo: string) => `${clave}\u0000${atributo}`;
  const vigentes = new Map<string, unknown>();
  const rige = new Map<string, CorreccionDelInforme>();
  const noAplicadas: CorreccionNoAplicada[] = [];
  const enOrden = [...correcciones].sort((a, b) =>
    a.relevadoEl !== b.relevadoEl
      ? a.relevadoEl < b.relevadoEl
        ? -1
        : 1
      : BigInt(a.discrepanciaId) < BigInt(b.discrepanciaId)
        ? -1
        : BigInt(a.discrepanciaId) > BigInt(b.discrepanciaId)
          ? 1
          : 0,
  );
  for (const c of enOrden) {
    const elemento = porClave.get(c.clave);
    if (!elemento || !Object.hasOwn(elemento.atributos, c.atributo)) continue;
    const llave = llaveDe(c.clave, c.atributo);
    const valorDelActa = elemento.atributos[c.atributo];
    const vigente = vigentes.has(llave) ? vigentes.get(llave) : valorDelActa;
    const motivo: MotivoDeCorreccionNoAplicada | null =
      opciones.relevadasHasta !== undefined && c.relevadoEl > opciones.relevadasHasta
        ? "fuera-de-plazo"
        : c.valorOriginal !== undefined && !mismoJson(c.valorOriginal, vigente ?? null)
          ? "otro-valor-del-acta"
          : erroresDelValorCorregido(elemento.tipo, c.atributo, vigente, c.valorNuevo).length > 0
            ? "valor-no-comparable"
            : // ADR 0017 (A + D): sin la conformidad de BCyL o de la CNRT la corrección es solo una propuesta.
              !c.conforme
              ? "sin-conformidad"
              : null;
    if (motivo !== null) {
      noAplicadas.push({
        clave: c.clave,
        atributo: c.atributo,
        discrepanciaId: c.discrepanciaId,
        valorDelActa,
        valorRelevado: c.valorNuevo,
        relevadoEl: c.relevadoEl,
        motivo,
      });
      continue;
    }
    vigentes.set(llave, c.valorNuevo);
    rige.set(llave, c);
  }
  const aplicadas: CorreccionAplicada[] = [];
  const elementos = inicial.map((elemento) => {
    let atributos = elemento.atributos;
    for (const atributo of Object.keys(elemento.atributos)) {
      const c = rige.get(llaveDe(elemento.clave, atributo));
      if (!c) continue;
      if (atributos === elemento.atributos) atributos = { ...elemento.atributos };
      atributos[atributo] = c.valorNuevo;
      aplicadas.push({
        clave: elemento.clave,
        atributo,
        discrepanciaId: c.discrepanciaId,
        valorDelActa: elemento.atributos[atributo],
        valorRelevado: c.valorNuevo,
        relevadoEl: c.relevadoEl,
      });
    }
    return atributos === elemento.atributos ? elemento : { ...elemento, atributos };
  });
  return { elementos, aplicadas, noAplicadas };
}

/**
 * El valor de un atributo en la línea de base el día `relevadoEl`, si una corrección conforme del informe inicial
 * relevada hasta ese día ya lo cambió (`{ valor }`); `null` si rige el del acta de TdP. Es el valor original de una
 * corrección nueva del mismo atributo: medida contra el del acta, una segunda corrección de un atributo ya corregido
 * nunca entraría en la línea de base (`otro-valor-del-acta`; revisión de la PR #215). Contrato 6.1.4 a 6.1.6.
 */
export function valorCorregidoVigente(
  inicial: readonly ElementoDeLaRed[],
  correcciones: readonly CorreccionDelInforme[],
  clave: string,
  atributo: string,
  relevadoEl: FechaCivil,
): { valor: unknown } | null {
  const { aplicadas } = lineaDeBase(inicial, correcciones, { relevadasHasta: relevadoEl });
  const aplicada = aplicadas.find((a) => a.clave === clave && a.atributo === atributo);
  return aplicada ? { valor: aplicada.valorRelevado } : null;
}

/**
 * Qué conformidades quedarían sin efecto si se diera la conformidad a las correcciones `cubiertas` (T1-210; contrato
 * 6.1.4 a 6.1.6; ADR 0017, A + D). El valor original de una corrección se fija al cargarla con las correcciones ya
 * conformes en ese momento (`valorCorregidoVigente`), así que el orden en que se dan las conformidades importa: si A y
 * B corrigen el mismo atributo y se cargaron las dos como propuestas, B parte del valor del acta; dar la conformidad a
 * las dos (juntas o primero A) aplica A y deja B en `otro-valor-del-acta` para siempre, con una conformidad que no se
 * reemplaza. Devuelve, con su motivo según `lineaDeBase`:
 * - `cubiertas`: las correcciones cubiertas que con la conformidad igual no entrarían en la línea de base;
 * - `desplazadas`: las correcciones ya conformes que hoy entran y con esta conformidad dejarían de entrar.
 * Una conformidad así se rechaza: no se registra una conformidad que no corrige la línea de base ni una que anula otra.
 */
export function conformidadesSinEfecto(
  inicial: readonly ElementoDeLaRed[],
  correcciones: readonly CorreccionDelInforme[],
  cubiertas: readonly string[],
  opciones: { relevadasHasta?: FechaCivil } = {},
): { cubiertas: CorreccionNoAplicada[]; desplazadas: CorreccionNoAplicada[] } {
  const nuevas = new Set(cubiertas);
  const conConformidad = correcciones.map((c) => (nuevas.has(c.discrepanciaId) ? { ...c, conforme: true } : c));
  const conformes = new Set(conConformidad.filter((c) => c.conforme).map((c) => c.discrepanciaId));
  const yaSinEfecto = new Set(lineaDeBase(inicial, correcciones, opciones).noAplicadas.map((c) => c.discrepanciaId));
  const sinEfecto = lineaDeBase(inicial, conConformidad, opciones).noAplicadas.filter((c) =>
    conformes.has(c.discrepanciaId),
  );
  return {
    cubiertas: sinEfecto.filter((c) => nuevas.has(c.discrepanciaId)),
    desplazadas: sinEfecto.filter((c) => !nuevas.has(c.discrepanciaId) && !yaSinEfecto.has(c.discrepanciaId)),
  };
}

/**
 * Desde cuándo rige el empeoramiento: el primer día de la última racha de valores peores que llega hasta `fecha`. La
 * historia son los valores con el día desde el que rigen, en cualquier orden. `null` si en `fecha` no es peor.
 */
export function inicioDelEmpeoramiento(
  historia: readonly { desde: FechaCivil; valor: unknown }[],
  peor: (valor: unknown) => boolean,
  fecha: FechaCivil,
): FechaCivil | null {
  const hastaLaFecha = historia.filter((h) => h.desde <= fecha).sort((a, b) => (a.desde < b.desde ? -1 : 1));
  let inicio: FechaCivil | null = null;
  for (let i = hastaLaFecha.length - 1; i >= 0; i--) {
    const h = hastaLaFecha[i] as { desde: FechaCivil; valor: unknown };
    if (!peor(h.valor)) break;
    inicio = h.desde;
  }
  return inicio;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validaciones y errores.
// ---------------------------------------------------------------------------------------------------------------------

const RE_LINEA = /^[a-z0-9][a-z0-9-]*$/;
const RE_ID = /^\d{1,18}$/;
const RE_HUELLA = /^[0-9a-f]{64}$/;
// ISO 8601 con la zona explícita: sin zona, la hora de la foto sería ambigua.
const RE_INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const LARGO_MAXIMO = 300;
const LARGO_DEL_TEXTO = 5000;
export const MAXIMO_DE_FOTOS = 50;

const comoObjeto = (valor: unknown) =>
  (typeof valor === "object" && valor !== null ? valor : {}) as Record<string, unknown>;
const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/** Hasta cuántos niveles de anidamiento se revisa una entrada; más hondo se rechaza (revisión de la PR #215). */
export const PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA = 32;

/**
 * Hasta cuántos niveles de anidamiento admite el `valorNuevo` de una corrección (un escalar tiene 0; `{ a: 1 }` y `[1]`,
 * 1). Contrato 6.1.5: lo que se corrige es un dato del pliego, un escalar o un objeto chico; en un atributo no
 * comparable podría llegar cualquier JSON anidado hasta `PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA`, y eso no es un dato del
 * inventario (revisión de la PR #215; T1-211). El resto de la entrada sigue con el tope general.
 */
export const PROFUNDIDAD_MAXIMA_DEL_VALOR_NUEVO = 4;

/** Si `valor` se anida a más de `tope` niveles; no baja más allá de `tope + 1`. */
function anidadoAMasDe(valor: unknown, tope: number): boolean {
  if (typeof valor !== "object" || valor === null) return false;
  if (tope === 0) return true;
  return Object.values(valor).some((v) => anidadoAMasDe(v, tope - 1));
}

/** Por qué PostgreSQL no admitiría un texto en `text` ni en `jsonb`, o `null` si lo admite. */
function textoQueLaBaseNoAdmite(t: string): string | null {
  if (t.includes("\u0000")) return "el carácter nulo (U+0000)";
  if (!t.isWellFormed()) return "un surrogate UTF-16 sin pareja";
  return null;
}

export const loAdmiteLaBase = (t: string): boolean => textoQueLaBaseNoAdmite(t) === null;

/**
 * Los textos de la entrada que la base no admite, en un valor o en una clave, a cualquier profundidad: el carácter
 * nulo (U+0000) y un surrogate UTF-16 sin pareja (22P05 y 22P02 en `jsonb`; mismo criterio que la auditoría, que no
 * exporta el suyo). Sin este control la base los rechazaría con un 500 en lugar de un 422 con el campo. Una entrada
 * anidada a más de `PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA` niveles se rechaza en lugar de quedar sin revisar (revisión de
 * la PR #215).
 */
export function camposQueLaBaseNoAdmite(
  valor: unknown,
  camino: string,
  errores: ErrorDeCampo[],
  profundidad = 0,
): void {
  const campo = camino === "" ? "entrada" : camino;
  if (typeof valor === "string") {
    const motivo = textoQueLaBaseNoAdmite(valor);
    if (motivo !== null) errores.push({ campo, mensaje: `No puede contener ${motivo}` });
    return;
  }
  if (typeof valor !== "object" || valor === null) return;
  if (profundidad > PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA) {
    errores.push({ campo, mensaje: `Anidado a más de ${PROFUNDIDAD_MAXIMA_DE_LA_ENTRADA} niveles` });
    return;
  }
  const entradas = Array.isArray(valor) ? valor.map((v, i) => [String(i), v] as const) : Object.entries(valor);
  for (const [k, v] of entradas) {
    const motivo = textoQueLaBaseNoAdmite(k);
    if (motivo !== null) {
      errores.push({ campo, mensaje: `Una clave no puede contener ${motivo}` });
      continue;
    }
    camposQueLaBaseNoAdmite(v, camino === "" ? k : `${camino}/${k}`, errores, profundidad + 1);
  }
}

const error = (codigo: string, titulo: string, errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo,
    titulo,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores,
  });

export const inventarioDeInicioInvalido = (errores: ErrorDeCampo[]) =>
  error("inventario-de-inicio-invalido", "El inventario de inicio no se puede registrar", errores);

export const discrepanciaInvalida = (errores: ErrorDeCampo[]) =>
  error("discrepancia-invalida", "La discrepancia no se puede registrar", errores);

export const informeInicialInvalido = (errores: ErrorDeCampo[]) =>
  error("informe-inicial-invalido", "El cierre del informe inicial no se puede registrar", errores);

export const inventarioDeInicioRegistrado = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "inventario-de-inicio-registrado",
    titulo: "La línea ya tiene su inventario de inicio",
    estado: 409,
    detalle,
  });

/**
 * Contrato 6.1.1 y 6.3.5: el informe inicial es el relevamiento que sigue a la TdP; sin el acta que congela la red no
 * hay inventario que corregir ni oportunidad abierta (revisión de la PR #215).
 */
export const sinInventarioDeInicio = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "sin-inventario-de-inicio",
    titulo: "La línea no tiene su inventario de inicio",
    estado: 422,
    detalle,
  });

export const inventarioDeInicioVacio = (detalle: string) =>
  new ErrorDeDominio({ codigo: "inventario-de-inicio-vacio", titulo: "No hay red que congelar", estado: 422, detalle });

export const informeInicialYaCerrado = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "informe-inicial-cerrado",
    titulo: "El informe inicial de la línea ya está cerrado",
    estado: 409,
    detalle,
  });

/** Contrato 6.1.3 y 6.3.5: cerrado el informe inicial, el concesionario ya no observa el estado de los bienes. */
export const fueraDeTermino = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "fuera-de-termino",
    titulo: "Fuera de término: el informe inicial ya está cerrado",
    estado: 422,
    detalle,
  });

function lineaValida(valor: unknown, errores: ErrorDeCampo[]): string {
  const linea = texto(valor);
  if (!RE_LINEA.test(linea)) errores.push({ campo: "linea", mensaje: "El código de la línea (belgrano, urquiza…)" });
  return linea;
}

function fechaNoFutura(valor: unknown, campo: string, hoy: FechaCivil, errores: ErrorDeCampo[]): FechaCivil {
  if (!esFechaCivil(valor)) {
    errores.push({ campo, mensaje: "La fecha va como AAAA-MM-DD" });
  } else if (valor > hoy) {
    errores.push({ campo, mensaje: `No puede ser posterior a hoy (${hoy})` });
  }
  return valor as FechaCivil;
}

function textoCorto(valor: unknown, campo: string, mensaje: string, errores: ErrorDeCampo[]): string {
  const t = texto(valor);
  if (t === "" || t.length > LARGO_MAXIMO)
    errores.push({ campo, mensaje: `${mensaje} (hasta ${LARGO_MAXIMO} caracteres)` });
  return t;
}

export type DatosDelActaDeTdP = { linea: string; fechaDeTdP: FechaCivil; acta: string };

/** El acta de TdP que congela la red de una línea: la fecha de la TdP (ya labrada, no futura) y su referencia. */
export function validarActaDeTdP(entrada: unknown, hoy: FechaCivil): DatosDelActaDeTdP {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  camposQueLaBaseNoAdmite(e, "", errores);
  const linea = lineaValida(e.linea, errores);
  const fechaDeTdP = fechaNoFutura(e.fechaDeTdP, "fechaDeTdP", hoy, errores);
  const acta = textoCorto(e.acta, "acta", "La referencia del Acta de Toma de Posesión", errores);
  if (errores.length > 0) throw inventarioDeInicioInvalido(errores);
  return { linea, fechaDeTdP, acta };
}

export type DatosDelCierreDelInformeInicial = { linea: string; cerradoEl: FechaCivil; acta: string };

/** El cierre del informe inicial de una línea (contrato 6.1.1 y 6.1.4): el día y el acta o la nota que lo cierra. */
export function validarCierreDelInformeInicial(entrada: unknown, hoy: FechaCivil): DatosDelCierreDelInformeInicial {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  camposQueLaBaseNoAdmite(e, "", errores);
  const linea = lineaValida(e.linea, errores);
  const cerradoEl = fechaNoFutura(e.cerradoEl, "cerradoEl", hoy, errores);
  const acta = textoCorto(e.acta, "acta", "El acta o la nota que cierra el informe inicial", errores);
  if (errores.length > 0) throw informeInicialInvalido(errores);
  return { linea, cerradoEl, acta };
}

export const TIPOS_DE_DISCREPANCIA = ["correccion", "observacion-de-estado"] as const;
export type TipoDeDiscrepancia = (typeof TIPOS_DE_DISCREPANCIA)[number];

/** Una foto del relevamiento: la huella SHA-256 del archivo, su nombre, cuándo se tomó y dónde (ramal y km). */
export type FotoDelRelevamiento = { huella: string; nombre: string; tomadaEn: string; ramal: string; km: number };

/** De dónde sale la discrepancia: el acta del relevamiento conjunto (contrato 6.1.1) y sus fotos. */
export type FuenteDelRelevamiento = { acta: string; fotos: FotoDelRelevamiento[] };

export type DatosDeLaDiscrepancia = {
  linea: string;
  elemento: { tipo: TipoDeElemento; id: string };
  tipo: TipoDeDiscrepancia;
  /** El atributo corregido (o el observado, si la observación es de uno). */
  atributo: string | null;
  /** El valor relevado que corrige al del pliego (solo en una corrección). */
  valorNuevo: unknown;
  /** El estado observado (solo en una observación de estado). */
  observacion: string | null;
  relevadoEl: FechaCivil;
  fuente: FuenteDelRelevamiento;
};

function fotosValidas(valor: unknown, hoy: FechaCivil, errores: ErrorDeCampo[]): FotoDelRelevamiento[] {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor)) {
    errores.push({ campo: "fuente/fotos", mensaje: "Una lista de fotos" });
    return [];
  }
  if (valor.length > MAXIMO_DE_FOTOS)
    errores.push({ campo: "fuente/fotos", mensaje: `Hasta ${MAXIMO_DE_FOTOS} fotos` });
  const vistas = new Set<string>();
  return valor.slice(0, MAXIMO_DE_FOTOS).map((f, i) => {
    const foto = comoObjeto(f);
    const campo = (c: string) => `fuente/fotos/${i}/${c}`;
    const huella = texto(foto.huella).toLowerCase();
    if (!RE_HUELLA.test(huella)) {
      errores.push({ campo: campo("huella"), mensaje: "Huella SHA-256 del archivo (64 caracteres hexadecimales)" });
    } else if (vistas.has(huella)) {
      errores.push({ campo: campo("huella"), mensaje: "La misma foto ya está en la discrepancia" });
    }
    vistas.add(huella);
    const nombre = textoCorto(foto.nombre, campo("nombre"), "Nombre del archivo", errores);
    const tomadaEn = texto(foto.tomadaEn);
    const instante = RE_INSTANTE.test(tomadaEn) ? new Date(tomadaEn) : null;
    if (instante === null || Number.isNaN(instante.getTime())) {
      errores.push({ campo: campo("tomadaEn"), mensaje: "Fecha y hora de la foto en ISO 8601 con zona horaria" });
    } else if (fechaCivilEnArgentina(instante) > hoy) {
      errores.push({ campo: campo("tomadaEn"), mensaje: `La foto no puede ser posterior a hoy (${hoy})` });
    }
    const ramal = texto(foto.ramal);
    if (ramal === "") errores.push({ campo: campo("ramal"), mensaje: "El ramal donde se tomó la foto" });
    let km = Number.NaN;
    try {
      km = normalizarKm(foto.km as string | number, campo("km"));
    } catch {
      errores.push({ campo: campo("km"), mensaje: "El km donde se tomó la foto" });
    }
    return { huella, nombre, tomadaEn, ramal, km };
  });
}

/**
 * Una discrepancia del relevamiento con lo que informó el pliego (contrato 6.1.1, 6.1.3 y 6.1.5): una corrección de un
 * atributo de un elemento de la red (con el valor relevado) o una observación de su estado, con el día del relevamiento
 * (no futuro) y la fuente: el acta del relevamiento y, si las hay, las fotos con su fecha y su ubicación.
 */
export function validarDiscrepancia(entrada: unknown, hoy: FechaCivil): DatosDeLaDiscrepancia {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  camposQueLaBaseNoAdmite(e, "", errores);
  const linea = lineaValida(e.linea, errores);
  const el = comoObjeto(e.elemento);
  const tipoDeElemento = texto(el.tipo) as TipoDeElemento;
  if (!TIPOS_DE_ELEMENTO.includes(tipoDeElemento)) {
    errores.push({ campo: "elemento/tipo", mensaje: `Uno de: ${TIPOS_DE_ELEMENTO.join(", ")}` });
  }
  const id = texto(el.id);
  if (!RE_ID.test(id)) errores.push({ campo: "elemento/id", mensaje: "El id del elemento de la red" });
  const tipo = texto(e.tipo) as TipoDeDiscrepancia;
  if (!TIPOS_DE_DISCREPANCIA.includes(tipo)) {
    errores.push({ campo: "tipo", mensaje: `Uno de: ${TIPOS_DE_DISCREPANCIA.join(", ")}` });
  }
  let atributo: string | null = texto(e.atributo) || null;
  let valorNuevo: unknown = null;
  let observacion: string | null = null;
  if (tipo === "correccion") {
    if (atributo === null || atributo.length > LARGO_MAXIMO) {
      errores.push({ campo: "atributo", mensaje: "El atributo que se corrige" });
      atributo = null;
    }
    valorNuevo = e.valorNuevo ?? null;
    const json = valorNuevo === null ? null : JSON.stringify(valorNuevo);
    if (json === null || json === undefined || json.length > LARGO_DEL_TEXTO) {
      errores.push({ campo: "valorNuevo", mensaje: "El valor relevado que corrige al del pliego" });
    } else if (
      // Un error por campo: si la revisión general ya marcó algo dentro del valor (un texto que la base no admite o el
      // tope general), ese error, más preciso, es el que se informa.
      !errores.some((e) => e.campo === "valorNuevo" || e.campo.startsWith("valorNuevo/")) &&
      anidadoAMasDe(valorNuevo, PROFUNDIDAD_MAXIMA_DEL_VALOR_NUEVO)
    ) {
      errores.push({
        campo: "valorNuevo",
        mensaje: `Un dato del pliego es un escalar o un objeto chico: hasta ${PROFUNDIDAD_MAXIMA_DEL_VALOR_NUEVO} niveles de anidamiento (contrato 6.1.5)`,
      });
    }
  } else if (tipo === "observacion-de-estado") {
    observacion = texto(e.observacion) || null;
    if (observacion === null || observacion.length > LARGO_DEL_TEXTO) {
      errores.push({ campo: "observacion", mensaje: `El estado observado (hasta ${LARGO_DEL_TEXTO} caracteres)` });
    }
  }
  const relevadoEl = fechaNoFutura(e.relevadoEl, "relevadoEl", hoy, errores);
  const f = comoObjeto(e.fuente);
  const acta = textoCorto(f.acta, "fuente/acta", "El acta del relevamiento", errores);
  const fotos = fotosValidas(f.fotos, hoy, errores);
  if (errores.length > 0) throw discrepanciaInvalida(errores);
  return {
    linea,
    elemento: { tipo: tipoDeElemento, id },
    tipo,
    atributo,
    valorNuevo,
    observacion,
    relevadoEl,
    fuente: { acta, fotos },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Conformidad de BCyL o de la CNRT a las correcciones del informe inicial (T1-210; ADR 0017, A + D)

/**
 * Quién da la conformidad a una corrección: la otra parte del relevamiento conjunto (contrato 6.1.1: el informe inicial
 * es del concesionario, la CNRT y BCyL). Lo que se registra es la constancia de quién la dio según el acta.
 */
export const PARTES_DE_LA_CONFORMIDAD = ["bcyl", "cnrt"] as const;
export type ParteDeLaConformidad = (typeof PARTES_DE_LA_CONFORMIDAD)[number];

/** Contrato 34.3: los medios fehacientes de comunicación entre las partes. */
export const MEDIOS_FEHACIENTES = ["carta-documento", "nota-con-cargo", "correo-electronico"] as const;
export type MedioFehaciente = (typeof MEDIOS_FEHACIENTES)[number];

/**
 * A quién se comunica la huella (ADR 0017, D; contrato 34.3): a la CNRT y a las partes. La CNRT y BCyL, que relevan
 * con el concesionario (contrato 6.1.1), son obligatorios; el Concedente, opcional.
 */
export const DESTINATARIOS_DE_LA_HUELLA = ["cnrt", "bcyl", "concedente"] as const;
export type DestinatarioDeLaHuella = (typeof DESTINATARIOS_DE_LA_HUELLA)[number];
export const DESTINATARIOS_OBLIGATORIOS: readonly DestinatarioDeLaHuella[] = ["cnrt", "bcyl"];

/** Cuántas correcciones cubre, como mucho, una conformidad. */
export const MAXIMO_DE_CORRECCIONES_POR_CONFORMIDAD = 500;

/** La constancia de quién dio la conformidad según el acta: lo que figura en el PDF, tal como lo carga una persona. */
export type ConstanciaDeConformidad = {
  parte: ParteDeLaConformidad;
  /** El nombre del representante que figura en el acta, solo: queda en la auditoría como prueba de quién la dio. */
  representante: string;
  /** Cargo o poder con que figura. */
  cargo: string;
  /** El día de la conformidad que figura en el acta. */
  fecha: FechaCivil;
};

/** La comunicación fehaciente de la huella (contrato 34.3). */
export type ComunicacionDeLaHuella = {
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  fechaDeEnvio: FechaCivil;
};

export type DatosDeLaConformidad = {
  linea: string;
  /** Los ids de las correcciones que cubre, sin repetir, de menor a mayor. */
  discrepancias: string[];
  /** La huella del contenido de esas correcciones que figura impresa en el acta. */
  huellaDelContenido: string;
  /** `documento`: el del representante, si el acta lo dice. No va a la auditoría ni al evento (T1-500; Ley 25.326). */
  constancia: ConstanciaDeConformidad & { documento: string | null };
  comunicacion: ComunicacionDeLaHuella;
};

export const conformidadInvalida = (errores: ErrorDeCampo[]) =>
  error("conformidad-invalida", "La conformidad no se puede registrar", errores);

/** Una corrección tiene a lo sumo una conformidad: la de BCyL o la de la CNRT, una vez. */
export const correccionYaConforme = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "correccion-ya-conforme",
    titulo: "La corrección ya tiene su conformidad",
    estado: 409,
    detalle,
  });

const ordenNumerico = (a: string, b: string) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);

/**
 * Valida lo que figura en el acta o nota de conformidad (sin los PDF, que valida la aplicación): la línea, las
 * correcciones que cubre (ids, al menos una, sin repetir), la huella impresa, la constancia de quién dio la conformidad
 * según el acta (parte BCyL o CNRT, representante y, aparte, su documento, cargo y fecha no futura) y la comunicación fehaciente de la huella
 * (contrato 34.3: medio, destinatarios con la CNRT y BCyL, y fecha de envío no futura ni anterior a la conformidad).
 */
export function validarConformidad(entrada: unknown, hoy: FechaCivil): DatosDeLaConformidad {
  const e = comoObjeto(entrada);
  const errores: ErrorDeCampo[] = [];
  camposQueLaBaseNoAdmite(e, "", errores);
  const linea = lineaValida(e.linea, errores);
  const ids: string[] = [];
  if (!Array.isArray(e.discrepancias) || e.discrepancias.length === 0) {
    errores.push({ campo: "discrepancias", mensaje: "Las correcciones que cubre la conformidad (al menos una)" });
  } else if (e.discrepancias.length > MAXIMO_DE_CORRECCIONES_POR_CONFORMIDAD) {
    errores.push({ campo: "discrepancias", mensaje: `Hasta ${MAXIMO_DE_CORRECCIONES_POR_CONFORMIDAD} correcciones` });
  } else {
    e.discrepancias.forEach((d: unknown, i: number) => {
      const id = typeof d === "number" && Number.isSafeInteger(d) ? String(d) : texto(d);
      if (!RE_ID.test(id)) {
        errores.push({ campo: `discrepancias/${i}`, mensaje: "El id de una corrección del informe inicial" });
      } else if (ids.includes(String(BigInt(id)))) {
        errores.push({ campo: `discrepancias/${i}`, mensaje: "Sin repetir" });
      } else {
        ids.push(String(BigInt(id)));
      }
    });
  }
  const huellaDelContenido = texto(e.huellaDelContenido).toLowerCase();
  if (!RE_HUELLA.test(huellaDelContenido)) {
    errores.push({
      campo: "huellaDelContenido",
      mensaje: "La huella SHA-256 de las correcciones impresa en el acta (64 caracteres hexadecimales)",
    });
  }
  const c = comoObjeto(e.constancia);
  const parte = texto(c.parte) as ParteDeLaConformidad;
  if (!PARTES_DE_LA_CONFORMIDAD.includes(parte)) {
    errores.push({
      campo: "constancia/parte",
      mensaje: `Quién da la conformidad según el acta: ${PARTES_DE_LA_CONFORMIDAD.join(" o ")} (contrato 6.1.1)`,
    });
  }
  const representante = textoCorto(
    c.representante,
    "constancia/representante",
    "Nombre del representante que figura en el acta, sin su documento",
    errores,
  );
  const cargo = textoCorto(c.cargo, "constancia/cargo", "Cargo o poder que figura en el acta", errores);
  // Ley 25.326, art. 4: el nombre y el cargo quedan en la auditoría, así que van solos.
  errores.push(
    ...faltasDeLaPersona(
      { nombre: representante, cargo },
      { nombre: "constancia/representante", cargo: "constancia/cargo" },
    ),
  );
  const documento =
    c.documento === undefined || c.documento === null
      ? null
      : textoCorto(c.documento, "constancia/documento", "El documento del representante; sin él, no se manda", errores);
  const fecha = fechaNoFutura(c.fecha, "constancia/fecha", hoy, errores);
  const m = comoObjeto(e.comunicacion);
  const medio = texto(m.medio) as MedioFehaciente;
  if (!MEDIOS_FEHACIENTES.includes(medio)) {
    errores.push({ campo: "comunicacion/medio", mensaje: `Uno de: ${MEDIOS_FEHACIENTES.join(", ")} (contrato 34.3)` });
  }
  const destinatarios: DestinatarioDeLaHuella[] = [];
  if (!Array.isArray(m.destinatarios)) {
    errores.push({ campo: "comunicacion/destinatarios", mensaje: "A quién se comunicó la huella" });
  } else {
    m.destinatarios.forEach((d: unknown, i: number) => {
      const valor = texto(d) as DestinatarioDeLaHuella;
      if (!DESTINATARIOS_DE_LA_HUELLA.includes(valor)) {
        errores.push({
          campo: `comunicacion/destinatarios/${i}`,
          mensaje: `Uno de: ${DESTINATARIOS_DE_LA_HUELLA.join(", ")}`,
        });
      } else if (destinatarios.includes(valor)) {
        errores.push({ campo: `comunicacion/destinatarios/${i}`, mensaje: "Sin repetir" });
      } else {
        destinatarios.push(valor);
      }
    });
    for (const obligatorio of DESTINATARIOS_OBLIGATORIOS) {
      if (!destinatarios.includes(obligatorio)) {
        errores.push({
          campo: "comunicacion/destinatarios",
          mensaje: `Falta ${obligatorio}: la huella se comunica a la CNRT y a las partes (ADR 0017, D; contrato 34.3)`,
        });
      }
    }
  }
  const fechaDeEnvio = fechaNoFutura(m.fechaDeEnvio, "comunicacion/fechaDeEnvio", hoy, errores);
  if (esFechaCivil(fecha) && esFechaCivil(fechaDeEnvio) && fechaDeEnvio < fecha) {
    errores.push({
      campo: "comunicacion/fechaDeEnvio",
      mensaje: `La huella de la conformidad se comunica después de darla (${fecha}), no antes`,
    });
  }
  if (errores.length > 0) throw conformidadInvalida(errores);
  return {
    linea,
    discrepancias: ids.sort(ordenNumerico),
    huellaDelContenido,
    constancia: { parte, representante, cargo, fecha, documento },
    comunicacion: { medio, destinatarios, fechaDeEnvio },
  };
}

/** Una corrección tal como entra en la huella que se imprime en el acta de conformidad. */
export type CorreccionDeLaConformidad = {
  discrepanciaId: string;
  clave: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  atributo: string;
  valorOriginal: unknown;
  valorNuevo: unknown;
  relevadoEl: FechaCivil;
  acta: string;
};

/** El contenido cuya huella se imprime en el acta de conformidad: la línea y las correcciones, por id. */
export type ContenidoDeLaConformidad = { linea: string; correcciones: CorreccionDeLaConformidad[] };

/** El contenido de la conformidad en orden canónico (por id de corrección): el mismo conjunto da la misma huella. */
export function contenidoDeLaConformidad(
  linea: string,
  correcciones: readonly CorreccionDeLaConformidad[],
): ContenidoDeLaConformidad {
  return {
    linea,
    correcciones: [...correcciones].sort((a, b) => ordenNumerico(a.discrepanciaId, b.discrepanciaId)),
  };
}
