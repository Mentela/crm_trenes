// Lectura de los anclajes publicados fuera de la base (ADR 0021, puntos 1, 3 y 6; técnico 9.1.4 y 9.2.5;
// REQ-PLA-003). Una sola función, `leerAnclajes()`, decide qué es manipulación del almacén de anclas: la usan la API
// (verificación para terceros, T1-257) y el worker antes de `anclarCabeza()` (T1-290). Lee por un puerto que el
// almacén de anclas de `@crm/archivos` (T1-287) cumple por forma: este paquete no importa `@crm/archivos`.
//
// Qué no hace: no mira la antigüedad ni si la lista está vacía. Eso lo decide `anclajesAlDia()` después del
// recorrido de la cadena (ADR 0021, punto 3: una cadena rota nunca se esconde detrás de un 503 de anclajes que el
// operador de la base pueda provocar).
import { type Anclaje, HUELLA } from "./cadena.ts";

/** El prefijo de los anclajes en el almacén de anclas (ADR 0021, punto 1). */
export const PREFIJO_DE_ANCLAJES = "auditoria/anclas/";

/**
 * La única forma canónica de la clave (ADR 0021, punto 1): decimal, sin ceros a la izquierda ni signo. Una clave del
 * prefijo con otra forma (`007.json`, `7.JSON`, `7.json.bak`, `+7.json`, una subcarpeta) es manipulación: no se
 * ignora ni se normaliza.
 */
const CLAVE_CANONICA = /^auditoria\/anclas\/(0|[1-9][0-9]*)\.json$/;

/**
 * Período fijo de anclaje, compartido por el worker (cada cuánto ancla, T1-290) y la API (cuándo los anclajes están
 * viejos). ADR 0020, punto 4: periodicidad fija que no depende del contenido.
 */
export const PERIODO_DE_ANCLAJE_MS = 24 * 60 * 60 * 1000;

/**
 * Períodos tras los que el anclaje de mayor secuencia deja de estar al día para la verificación para terceros
 * (ADR 0021, punto 3): con uno solo, un atraso normal del worker daría 503.
 */
export const PERIODOS_HASTA_VENCER = 2;

/**
 * Caché negativa del proveedor: una falla de lectura se recuerda unos segundos para que una ráfaga de pedidos no
 * golpee S3 mientras el almacén falla (ADR 0021, punto 6).
 */
export const CACHE_NEGATIVA_DE_ANCLAJES_MS = 5_000;

/**
 * Caché positiva del proveedor: amortiza la lectura del almacén entre pedidos, sin estado que no se pueda perder
 * (R5, ADR 0008). No mayor que el período de anclaje (ADR 0021, punto 6): la frescura la mira `anclajesAlDia()` en
 * cada llamada, sobre la lectura que guarda.
 */
export const CACHE_POSITIVA_DE_ANCLAJES_MS = 60_000;

/**
 * Plazo propio del proveedor para una lectura completa (T1-308): una defensa más allá de la `signal` que pone la
 * composición (ADR 0021, punto 5). Si `leer` no se resuelve en este plazo (un cliente que no respeta la signal), la
 * lectura cuenta como falla del almacén y no queda en curso para siempre. Holgado frente a años de anclajes diarios
 * leídos de a `LECTURAS_SIMULTANEAS`.
 */
export const PLAZO_DE_LECTURA_DE_ANCLAJES_MS = 30_000;

/** Lecturas de versiones en curso a la vez: años de anclajes diarios no van todos juntos contra S3. */
const LECTURAS_SIMULTANEAS = 8;

/** Una versión o una marca de borrado bajo el prefijo, como la lista el almacén (ListObjectVersions). */
export type VersionDeAnclajePublicado = {
  clave: string;
  version: string;
  marcaDeBorrado: boolean;
  /** El `LastModified` que da el servidor S3, nunca una fecha del contenido. */
  modificado: Date;
};

export type OpcionesDeLecturaDeAnclajes = {
  /** El plazo de cada pedido al almacén (ADR 0021, punto 5): lo pone la composición. */
  signal?: AbortSignal;
};

/**
 * El puerto de lectura del almacén de anclas. `listar` trae todas las versiones y marcas de borrado del prefijo, sin
 * filtrar; `leer` trae una versión exacta por su `VersionId` (GetObjectVersion), nunca la última de la clave.
 *
 * Si el listado pasa su tope de páginas sin terminar, `listar` lanza un error con la propiedad
 * `codigo = CODIGO_DE_ANCLAS_EXCEDIDAS` (`"anclas-excedidas"`, T1-325): un prefijo inundado de versiones o un servidor
 * que inventa marcadores, que `leerAnclajes` clasifica como manipulación (T1-326). Este paquete no depende de
 * `@crm/archivos`: el código se reconoce por esa marca, nunca por la clase del error.
 */
export type FuenteDeAnclajes = {
  listar(opciones?: OpcionesDeLecturaDeAnclajes): Promise<readonly VersionDeAnclajePublicado[]>;
  leer(
    referencia: { clave: string; version: string },
    opciones?: OpcionesDeLecturaDeAnclajes,
  ): Promise<{ contenido: Uint8Array }>;
};

/**
 * Lo que se leyó del almacén: los anclajes, uno por secuencia y ordenados, y el `LastModified` del anclaje de
 * **mayor secuencia** (no el más reciente de todos los objetos; `null` con la lista vacía).
 */
export type LecturaDeAnclajes = { anclajes: readonly Anclaje[]; ultimaModificacion: Date | null };

export type CausaDeAnclajesNoDisponibles = "almacen" | "esquema" | "manipulacion";

/**
 * Los anclajes no se pueden usar: el almacén no respondió (`almacen`), un objeto no cumple el esquema estricto
 * (`esquema`) o hay una manipulación del almacén (`manipulacion`, ADR 0021, punto 1). Nunca da «íntegra»: la API
 * responde 503 sin verificar y el worker no ancla (puntos 3 y 4). El mensaje lleva la causa para el log; no sale al
 * cliente.
 */
export class AnclajesNoDisponibles extends Error {
  readonly causa: CausaDeAnclajesNoDisponibles;
  constructor(causa: CausaDeAnclajesNoDisponibles, mensaje: string, opciones?: { cause?: unknown }) {
    super(`anclajes no disponibles (${causa}): ${mensaje}`, opciones);
    this.name = "AnclajesNoDisponibles";
    this.causa = causa;
  }
}

/**
 * La marca del error de `listar` al pasar el tope de páginas del listado (T1-325, el `CODIGO_DE_ANCLAS_EXCEDIDAS` de
 * `@crm/archivos`). Se repite acá para no sumar esa dependencia (T1-326); si cambia allá, cambia acá.
 */
const CODIGO_DE_ANCLAS_EXCEDIDAS = "anclas-excedidas";

/** Un error marcado con `CODIGO_DE_ANCLAS_EXCEDIDAS`, reconocido por la propiedad `codigo` y no por su clase. */
function esTopeDePaginasDeAnclas(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { codigo?: unknown }).codigo === CODIGO_DE_ANCLAS_EXCEDIDAS
  );
}

const manipulacion = (mensaje: string) => new AnclajesNoDisponibles("manipulacion", mensaje);
const fueraDeEsquema = (clave: string, mensaje: string) => new AnclajesNoDisponibles("esquema", `${clave}: ${mensaje}`);

/** La secuencia de una clave canónica, o `null` si la clave no es canónica. */
function secuenciaDeClave(clave: string): number | null {
  const coincide = CLAVE_CANONICA.exec(clave);
  if (!coincide?.[1]) return null;
  const secuencia = Number(coincide[1]);
  return Number.isSafeInteger(secuencia) ? secuencia : null;
}

/**
 * Esquema estricto (ADR 0021, punto 3): JSON con exactamente `{ secuencia, huella }`, la secuencia de la clave, y
 * **byte a byte** la forma canónica que escribe `publicar` de `@crm/archivos`: `JSON.stringify({ secuencia, huella })`
 * del valor ya validado (T1-308). `JSON.parse` sola no alcanza: da el mismo valor para `-0`, `7.0` o `7e0` que para
 * `0` o `7`, y con una clave repetida se queda con la última. Cualquier otra escritura (esas, espacios, otro orden de
 * las claves, escapes, un BOM) es un objeto que el almacén nunca escribe: fuera de esquema.
 */
function validarContenido(clave: string, secuenciaDeLaClave: number, contenido: Uint8Array): Anclaje {
  let valor: unknown;
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(contenido);
    valor = JSON.parse(texto);
  } catch {
    throw fueraDeEsquema(clave, "no es JSON válido en UTF-8");
  }
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw fueraDeEsquema(clave, "no es un objeto");
  }
  const propiedades = Object.keys(valor).sort();
  if (propiedades.length !== 2 || propiedades[0] !== "huella" || propiedades[1] !== "secuencia") {
    throw fueraDeEsquema(clave, `propiedades ${JSON.stringify(propiedades)}, no exactamente secuencia y huella`);
  }
  const { secuencia, huella } = valor as { secuencia: unknown; huella: unknown };
  if (typeof secuencia !== "number" || !Number.isSafeInteger(secuencia) || secuencia < 0) {
    throw fueraDeEsquema(clave, "la secuencia no es un entero seguro ≥ 0");
  }
  if (typeof huella !== "string" || !HUELLA.test(huella)) {
    throw fueraDeEsquema(clave, "la huella no es SHA-256 en 64 caracteres hex en minúsculas");
  }
  if (texto !== JSON.stringify({ secuencia, huella })) {
    throw fueraDeEsquema(clave, 'no es exactamente la forma canónica {"secuencia":…,"huella":…}');
  }
  // ADR 0021, punto 1: una clave cuya secuencia no coincide con la del contenido es manipulación.
  if (secuencia !== secuenciaDeLaClave) {
    throw manipulacion(`${clave} trae la secuencia ${secuencia}`);
  }
  return { secuencia, huella };
}

/**
 * Lee los anclajes publicados por versiones (ADR 0021, punto 1) y detecta la manipulación del almacén. Lanza
 * `AnclajesNoDisponibles` si:
 *
 * - el almacén falla o vence el plazo (`almacen`), salvo el tope de páginas del listado;
 * - un objeto no es JSON con exactamente `{ secuencia, huella }` y la huella SHA-256 en hex minúsculas (`esquema`);
 * - hay una marca de borrado, una clave no canónica, más de una clave para la misma secuencia, una **segunda
 *   versión** de una clave (con la huella que sea: si repite la de la primera, `contraAnclajes` la aceptaría y su
 *   `LastModified` taparía la antigüedad), una clave cuya secuencia no es la del contenido, o un `listar` que pasa
 *   su tope de páginas (el error con `codigo = CODIGO_DE_ANCLAS_EXCEDIDAS`, T1-325 y T1-326: un prefijo inundado de
 *   versiones o un servidor que inventa marcadores) (`manipulacion`).
 *
 * Devuelve los anclajes y el `LastModified` del anclaje de mayor secuencia. No mira la antigüedad ni si la lista está
 * vacía (eso va después del recorrido, `anclajesAlDia()`). No toca la base.
 */
export async function leerAnclajes(
  fuente: FuenteDeAnclajes,
  opciones: OpcionesDeLecturaDeAnclajes = {},
): Promise<LecturaDeAnclajes> {
  const pedido = opciones.signal ? { signal: opciones.signal } : undefined;
  let versiones: readonly VersionDeAnclajePublicado[];
  try {
    versiones = await fuente.listar(pedido);
  } catch (error) {
    // ADR 0021, punto 1 (T1-326): el tope de páginas no es una caída del almacén sino manipulación del bucket; la
    // causa queda en el log de quien opera y distingue la inundación del prefijo de una falla del almacén.
    if (esTopeDePaginasDeAnclas(error)) {
      throw new AnclajesNoDisponibles("manipulacion", "el listado del almacén de anclas pasó su tope de páginas", {
        cause: error,
      });
    }
    throw new AnclajesNoDisponibles("almacen", "no se pudo listar el almacén de anclas", { cause: error });
  }

  // Primero todo el listado: una manipulación se detecta sin leer ningún contenido.
  const porClave = new Map<string, VersionDeAnclajePublicado>();
  const clavePorSecuencia = new Map<number, string>();
  for (const version of versiones) {
    if (version.marcaDeBorrado) throw manipulacion(`marca de borrado en ${version.clave}`);
    const secuencia = secuenciaDeClave(version.clave);
    if (secuencia === null) throw manipulacion(`clave no canónica: ${JSON.stringify(version.clave)}`);
    if (porClave.has(version.clave)) throw manipulacion(`${version.clave} tiene más de una versión`);
    const otra = clavePorSecuencia.get(secuencia);
    if (otra !== undefined)
      throw manipulacion(`la secuencia ${secuencia} tiene dos claves: ${otra} y ${version.clave}`);
    if (!(version.modificado instanceof Date) || Number.isNaN(version.modificado.getTime())) {
      throw new AnclajesNoDisponibles("almacen", `${version.clave} sin LastModified`);
    }
    porClave.set(version.clave, version);
    clavePorSecuencia.set(secuencia, version.clave);
  }

  const ordenadas = [...porClave.values()]
    .map((version) => ({ version, secuencia: secuenciaDeClave(version.clave) as number }))
    .sort((a, b) => a.secuencia - b.secuencia);
  const anclajes: Anclaje[] = [];
  for (let i = 0; i < ordenadas.length; i += LECTURAS_SIMULTANEAS) {
    const tanda = ordenadas.slice(i, i + LECTURAS_SIMULTANEAS);
    const leidos = await Promise.all(
      tanda.map(async ({ version, secuencia }) => {
        let contenido: Uint8Array;
        try {
          ({ contenido } = await fuente.leer({ clave: version.clave, version: version.version }, pedido));
        } catch (error) {
          throw new AnclajesNoDisponibles("almacen", `no se pudo leer ${version.clave}`, { cause: error });
        }
        return validarContenido(version.clave, secuencia, contenido);
      }),
    );
    anclajes.push(...leidos);
  }
  const ultima = ordenadas.at(-1);
  return { anclajes, ultimaModificacion: ultima ? ultima.version.modificado : null };
}

/** Por qué una lectura confiable no alcanza para afirmar «íntegra» (ADR 0021, puntos 3 y 5). */
export type MotivoSinContraste = "sin-anclajes" | "anclajes-vencidos";

/**
 * Función pura (ADR 0021, punto 3): `null` si la lectura alcanza para afirmar «íntegra» en `ahora`; si no, el motivo.
 * La lista vacía no alcanza (sin anclajes, una reescritura completa por el dueño de la base también verifica), ni un
 * anclaje de mayor secuencia con `LastModified` de más de `PERIODOS_HASTA_VENCER` períodos. La aplica
 * `verificarParaTerceros` después del recorrido y en cada llamada, también sobre una lectura en caché; el worker no.
 */
export function anclajesAlDia(lectura: LecturaDeAnclajes, ahora: Date): MotivoSinContraste | null {
  if (lectura.anclajes.length === 0) return "sin-anclajes";
  const modificado = lectura.ultimaModificacion?.getTime();
  if (modificado === undefined || Number.isNaN(modificado)) return "anclajes-vencidos";
  // ADR 0020, punto 4: periodicidad fija que no depende del contenido.
  if (ahora.getTime() - modificado > PERIODOS_HASTA_VENCER * PERIODO_DE_ANCLAJE_MS) return "anclajes-vencidos";
  return null;
}

export type OpcionesDelProveedorDeAnclajes = {
  /** Cuánto se recuerda una falla de lectura (por omisión `CACHE_NEGATIVA_DE_ANCLAJES_MS`). */
  cacheNegativaMs?: number;
  /** Cuánto se reusa una lectura buena (por omisión `CACHE_POSITIVA_DE_ANCLAJES_MS`; no más que el período). */
  cachePositivaMs?: number;
  /**
   * Cuánto se espera a `leer` antes de darla por fallada (por omisión `PLAZO_DE_LECTURA_DE_ANCLAJES_MS`; mayor que 0
   * y no más que el período). Se mide con temporizadores reales, no con `reloj`.
   */
  plazoMs?: number;
  /** El reloj de la caché, en milisegundos (por omisión `Date.now`). */
  reloj?: () => number;
};

function plazoDeCache(nombre: string, valor: number, maximo: number, minimo = 0) {
  if (!Number.isFinite(valor) || valor < minimo || valor > maximo) {
    throw new Error(`${nombre} es un número de milisegundos entre ${minimo} y ${maximo}: ${String(valor)}`);
  }
  return valor;
}

/**
 * Arma el proveedor perezoso de anclajes de `verificarParaTerceros` (ADR 0021, punto 6) sobre `leer` (en la
 * composición, `(signal) => leerAnclajes(almacen, { signal })`). Guarda la lectura buena hasta `cachePositivaMs` y la
 * descarta ante cualquier error; una falla se recuerda `cacheNegativaMs` y en ese plazo el proveedor relanza la misma
 * falla sin volver a leer. Guarda la lectura con su `LastModified`, nunca la conclusión «al día»: la frescura la evalúa
 * `verificarParaTerceros` en cada llamada. No lee la base. Lecturas pedidas a la vez comparten la que está en curso, con
 * una sola señal, que nunca dura más que `plazoMs`: vencido, el proveedor aborta esa señal (con la misma falla como
 * motivo) para que el cliente S3 corte la lectura, y todos los pedidos fallan con anclajes no disponibles (almacén); la
 * falla entra a la caché negativa y lo que `leer` entregue después se ignora.
 */
export function proveedorDeAnclajes(
  leer: (signal: AbortSignal) => Promise<LecturaDeAnclajes>,
  opciones: OpcionesDelProveedorDeAnclajes = {},
): () => Promise<LecturaDeAnclajes> {
  const negativa = plazoDeCache(
    "cacheNegativaMs",
    opciones.cacheNegativaMs ?? CACHE_NEGATIVA_DE_ANCLAJES_MS,
    PERIODO_DE_ANCLAJE_MS,
  );
  const positiva = plazoDeCache(
    "cachePositivaMs",
    opciones.cachePositivaMs ?? CACHE_POSITIVA_DE_ANCLAJES_MS,
    PERIODO_DE_ANCLAJE_MS,
  );
  const plazo = plazoDeCache("plazoMs", opciones.plazoMs ?? PLAZO_DE_LECTURA_DE_ANCLAJES_MS, PERIODO_DE_ANCLAJE_MS, 1);
  const reloj = opciones.reloj ?? Date.now;
  let guardada: { lectura: LecturaDeAnclajes; hasta: number } | null = null;
  let falla: { error: unknown; hasta: number } | null = null;
  let enCurso: Promise<LecturaDeAnclajes> | null = null;

  return () => {
    const ahora = reloj();
    if (falla && ahora < falla.hasta) return Promise.reject(falla.error);
    if (guardada && ahora < guardada.hasta) return Promise.resolve(guardada.lectura);
    if (enCurso) return enCurso;
    // T1-308: `leer` corre en un `then`, nunca en esta misma pila. Un `leer` que lanza síncrono se trata como uno que
    // rechaza, y el `finally` corre siempre después de guardar `enCurso`: si corriera antes (con una función `async`
    // invocada en el acto), `enCurso` quedaría con la promesa rechazada para siempre y, vencida la caché negativa, la
    // ruta para terceros seguiría en 503 sin volver a leer hasta reiniciar el proceso.
    // T1-308: `leer` compite con un plazo propio. Si `leer` nunca se resolviera (sin signal, o un cliente que no la
    // respeta), `enCurso` quedaría colgada para siempre y ningún pedido llegaría al 503. Lo que `leer` entregue
    // después del plazo se ignora.
    // T1-343: una señal por lectura (la comparten los pedidos simultáneos). Al vencer el plazo se aborta, para que la
    // lectura de S3 no siga corriendo hasta que el cliente la corte (ADR 0021, punto 5).
    const controlador = new AbortController();
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const vencida = new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(() => {
        const error = new AnclajesNoDisponibles("almacen", `la lectura no respondió en ${plazo} ms`);
        rechazar(error);
        controlador.abort(error);
      }, plazo);
    });
    const esta = Promise.race([Promise.resolve().then(() => leer(controlador.signal)), vencida])
      .then(
        (lectura) => {
          guardada = { lectura, hasta: reloj() + positiva };
          falla = null;
          return lectura;
        },
        (error: unknown) => {
          guardada = null;
          falla = { error, hasta: reloj() + negativa };
          throw error;
        },
      )
      .finally(() => {
        clearTimeout(temporizador);
        if (enCurso === esta) enCurso = null;
      });
    enCurso = esta;
    return esta;
  };
}
