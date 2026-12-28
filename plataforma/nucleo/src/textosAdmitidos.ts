// Los textos que PostgreSQL no admite (REQ-PLA-003; contrato 24.3.3: los registros se conservan como se recibieron). El
// carácter nulo da un error en `text` y en `jsonb`; un surrogate UTF-16 sin pareja da un error en `jsonb` y en `text`
// se guarda cambiado por U+FFFD, sin avisar. Los dos se rechazan con su campo antes de llegar a la base.
//
// Se recorre lo que declara el esquema JSON de la entrada, no lo recibido: así la profundidad es la del esquema y el
// nombre del campo nunca es un texto del usuario. Lo que el esquema usa y esto no sabe recorrer es un error al revisarlo
// (`revisarEsquemaDeTextos`, una vez por esquema al arrancar) y no un texto que pasa en silencio.
import { ErrorDeDominio } from "./errores.ts";

export type ErrorDeCampo = { campo: string; mensaje: string };

/** Campos que se informan como mucho: el cuerpo todavía no pasó por la validación y puede traer cientos de miles. */
export const MAXIMO_DE_TEXTOS_INFORMADOS = 100;

type Esquema = Record<string, unknown>;
/** Un esquema, el lugar donde está (para el mensaje de error) y los que lo contienen. */
type Parte = { esquema: unknown; ruta: string; encima: readonly unknown[] };
/** Un esquema ya aplanado: los que lo combinan, y si él mismo combina otros. */
type ParteAplanada = Parte & { esquema: Esquema; arriba: readonly Esquema[]; combina: boolean };

/** Lo que hay que mirar de un valor: la suma de lo que declaran todas las alternativas de su esquema. */
type Nodo = {
  propiedades: Map<string, Nodo>;
  /** El valor de las claves sin declarar (`additionalProperties` con esquema): son datos del usuario. */
  libres: Nodo | null;
  elementos: Nodo | null;
  /** Una lista más larga no la acepta ninguna alternativa (`maxItems`); `Infinity` si alguna no la limita. */
  tope: number;
  /** Listas de un elemento que la validación puede sacar alrededor del valor. */
  niveles: number;
};

const COMBINACIONES = ["oneOf", "anyOf", "allOf"] as const;

/** Las palabras del esquema que no abren lugar a otro texto. Una que no esté acá ni se recorra es un error. */
const SIN_TEXTOS = new Set(
  (
    "$comment $id $schema const contentEncoding contentMediaType default deprecated description enum example examples " +
    "exclusiveMaximum exclusiveMinimum format maxItems maxLength maxProperties maximum minItems minLength " +
    "minProperties minimum multipleOf nullable pattern propertyNames readOnly required title type uniqueItems writeOnly"
  ).split(" "),
);
const RECORRIDAS = new Set<string>(["properties", "additionalProperties", "items", ...COMBINACIONES]);

const falla = (ruta: string, problema: string) =>
  new Error(`El control de textos no puede recorrer el esquema. ${ruta}: ${problema}`);

const declara = (esquema: Esquema, ...palabras: string[]) => palabras.some((p) => esquema[p] !== undefined);
const admite = (esquema: Esquema, tipo: string) => [esquema.type].flat().includes(tipo);

/** El `maxItems` del esquema. Uno que no es un entero válido no limita nada. */
function topeDe({ maxItems }: Esquema): number | undefined {
  return Number.isInteger(maxItems) && (maxItems as number) >= 0 ? (maxItems as number) : undefined;
}

/**
 * ¿La alternativa puede aceptar un objeto o una lista (`tipo`) sin limitar lo que mira `limita`? No, si lo limita uno de
 * los que la combinan, porque también se tiene que cumplir. Si ella combina otras, responden esas, que están en la lista.
 */
function deja({ esquema, arriba, combina }: ParteAplanada, tipo: string, limita: (esquema: Esquema) => boolean) {
  const acepta = declara(esquema, "type") ? admite(esquema, tipo) : !declara(esquema, "const", "enum");
  return acepta && !combina && ![esquema, ...arriba].some(limita);
}

/**
 * El esquema y todas sus alternativas, en una sola lista. `arriba` son los esquemas que lo combinan: una alternativa que
 * solo agrega condiciones (`{ required: [...] }`) es válida si uno de ellos ya declara la forma.
 */
function aplanar({ esquema, ruta, encima }: Parte, arriba: readonly Esquema[] = []): ParteAplanada[] {
  if (esquema === false) return [];
  if (encima.includes(esquema)) throw falla(ruta, "se contiene a sí mismo");
  if (Array.isArray(esquema)) throw falla(ruta, "usa un esquema por posición");
  const este = (typeof esquema === "object" && esquema !== null ? esquema : {}) as Esquema;
  for (const palabra of Object.keys(este)) {
    if (!SIN_TEXTOS.has(palabra) && !RECORRIDAS.has(palabra)) throw falla(ruta, `usa \`${palabra}\``);
  }
  const alternativas = COMBINACIONES.flatMap((combinacion) =>
    ((este[combinacion] ?? []) as unknown[]).flatMap((una, i) =>
      aplanar({ esquema: una, ruta: `${ruta}.${combinacion}[${i}]`, encima: [...encima, este] }, [...arriba, este]),
    ),
  );
  const cadena = [este, ...arriba, ...alternativas.map((parte) => parte.esquema)];
  const declarado = (...palabras: string[]) => cadena.some((uno) => declara(uno, ...palabras));
  // Sin `type` la validación admite cualquier forma, aunque se declaren claves o elementos.
  if (!declarado("type", "const", "enum")) throw falla(ruta, "no dice qué admite");
  if (admite(este, "object") && !declarado("properties", "additionalProperties")) {
    throw falla(ruta, "no declara las claves del objeto");
  }
  if (admite(este, "array") && !declarado("items")) throw falla(ruta, "no declara los elementos de la lista");
  return [{ esquema: este, ruta, encima, arriba, combina: alternativas.length > 0 }, ...alternativas];
}

/** `sinLimite`: otra alternativa acepta este valor sin declararlo, así que acá adentro ningún `maxItems` asegura el 400. */
function preparar(partes: readonly Parte[], sinLimite = false): Nodo {
  const todas = partes.flatMap((parte) => aplanar(parte));
  // Con `coerceTypes: "array"`, la alternativa que no es una lista le saca un nivel a lo recibido antes de probar la que
  // sí: a qué profundidad queda un texto depende del orden. Una lista que admite `null` se declara con los dos tipos.
  const conTipo = todas.filter(({ esquema }) => declara(esquema, "type"));
  const otra = conTipo.find(({ esquema }) => !admite(esquema, "array"));
  if (otra && conTipo.some(({ esquema }) => admite(esquema, "array"))) {
    throw falla(otra.ruta, "combina una lista con algo que no lo es");
  }
  const bajar = (tipo: "object" | "array", elegir: (esquema: Esquema) => [string, unknown]) => {
    const elegidas = todas.flatMap(({ esquema, ruta, encima }) => {
      const [lugar, dentro] = elegir(esquema);
      return dentro === undefined || dentro === false
        ? []
        : [{ esquema: dentro, ruta: `${ruta}.${lugar}`, encima: [...encima, esquema] }];
    });
    if (elegidas.length === 0) return null;
    return preparar(elegidas, sinLimite || todas.some((una) => deja(una, tipo, (e) => elegir(e)[1] !== undefined)));
  };

  const propiedades = new Map<string, Nodo>();
  const claves = new Set(todas.flatMap(({ esquema }) => Object.keys(esquema.properties ?? {})));
  for (const clave of claves) {
    // La clave que una alternativa declara puede ser una de las libres de otra.
    const nodo = bajar("object", (esquema) => {
      const propias = (esquema.properties ?? {}) as Esquema;
      return Object.hasOwn(propias, clave)
        ? [`properties.${clave}`, propias[clave]]
        : ["additionalProperties", esquema.additionalProperties];
    });
    if (nodo) propiedades.set(clave, nodo);
  }
  // De todos los topes vale el mayor, también con `allOf`: así nunca se saltea una lista que la validación acepta.
  const topes = todas.flatMap(({ esquema }) => topeDe(esquema) ?? []);
  const sinTope =
    sinLimite || topes.length === 0 || todas.some((una) => deja(una, "array", (e) => topeDe(e) !== undefined));
  return {
    propiedades,
    tope: sinTope ? Number.POSITIVE_INFINITY : Math.max(...topes),
    libres: bajar("object", (esquema) => ["additionalProperties", esquema.additionalProperties]),
    elementos: bajar("array", (esquema) => ["items", esquema.items]),
    // Fastify toma `["x"]` como `"x"` donde el esquema no pide una lista (`coerceTypes: "array"`): un nivel, y con
    // alternativas, uno por cada una con `type` que prueba.
    niveles: Math.max(1, conTipo.length),
  };
}

const preparados = new WeakMap<object, Nodo>();

/** El recorrido de un esquema, o `null` si la ruta no lo declara. Se prepara una sola vez. */
function nodoDe(esquema: unknown): Nodo | null {
  if (esquema === undefined || esquema === null) return null;
  const guardado = preparados.get(esquema as object);
  if (guardado) return guardado;
  const nodo = preparar([{ esquema, ruta: "esquema", encima: [] }]);
  if (typeof esquema === "object") preparados.set(esquema, nodo);
  return nodo;
}

/**
 * Falla si el esquema de una entrada (la dirección, la consulta o el cuerpo) usa algo que `camposNoAdmitidos` no sabe
 * recorrer, o admite un objeto o una lista sin declarar qué tiene. Es un error de quien escribió la ruta: se llama una
 * vez por esquema al arrancar, porque en medio de un pedido sería un 500.
 */
export function revisarEsquemaDeTextos(esquema: unknown): void {
  nodoDe(esquema);
}

/** Por qué la base no admite el texto, o `null` si lo admite. */
function motivoDe(texto: string): string | null {
  if (texto.includes("\u0000")) return "el carácter nulo (U+0000)";
  if (!texto.isWellFormed()) return "un surrogate UTF-16 sin pareja";
  return null;
}

/**
 * Los campos de la entrada con un texto que la base no admite, hasta `MAXIMO_DE_TEXTOS_INFORMADOS`. No mira las claves
 * que el esquema no declara: con `additionalProperties: false` Fastify las descarta; sin eso, llegan al caso de uso. Si
 * una lista tiene más elementos que su `maxItems` tampoco los mira: quien llama tiene que validar después el mismo esquema.
 * Si las claves son datos del usuario, el campo se nombra por su posición (`contenido[clave 2]`), nunca con lo recibido.
 */
export function camposNoAdmitidos(valor: unknown, esquema: unknown): ErrorDeCampo[] {
  const nodo = nodoDe(esquema);
  const errores: ErrorDeCampo[] = [];
  if (nodo) mirar(valor, nodo, "", errores);
  return errores;
}

/** Baja un nivel del esquema en cada llamada: la recursión no depende de la profundidad de lo recibido. */
function mirar(valor: unknown, nodo: Nodo, campo: string, errores: ErrorDeCampo[]): void {
  if (typeof valor === "string") {
    // El cuerpo entero como texto no es un campo: responde la validación de la forma o, si la ruta no lleva cuerpo, se ignora.
    if (campo !== "") anotar(valor, campo, "No", errores);
    return;
  }
  if (typeof valor !== "object" || valor === null) return;
  if (Array.isArray(valor)) {
    // Una lista más larga que su tope no se recorre: la validación, que va después, la rechaza con 400 (T1-524).
    if (nodo.elementos && valor.length <= nodo.tope) {
      for (let i = 0; i < valor.length && !lleno(errores); i++) {
        mirar(valor[i], nodo.elementos, `${campo}[${i}]`, errores);
      }
    }
    let dentro: unknown = valor;
    for (let n = 0; n < nodo.niveles && Array.isArray(dentro) && dentro.length === 1; n++) dentro = dentro[0];
    // Un texto que además es elemento de la lista ya se miró como tal.
    if (!Array.isArray(dentro) && !(nodo.elementos && typeof dentro === "string")) mirar(dentro, nodo, campo, errores);
    return;
  }
  const objeto = valor as Record<string, unknown>;
  for (const [clave, dentro] of nodo.propiedades) {
    if (lleno(errores)) return;
    if (Object.hasOwn(objeto, clave)) mirar(objeto[clave], dentro, campo ? `${campo}.${clave}` : clave, errores);
  }
  if (!nodo.libres) return;
  for (const [i, clave] of Object.keys(objeto).entries()) {
    if (lleno(errores)) return;
    if (nodo.propiedades.has(clave)) continue;
    const lugar = `${campo}[clave ${i + 1}]`;
    anotar(clave, lugar, "La clave no", errores);
    mirar(objeto[clave], nodo.libres, lugar, errores);
  }
}

const lleno = (errores: ErrorDeCampo[]) => errores.length >= MAXIMO_DE_TEXTOS_INFORMADOS;

function anotar(texto: string, campo: string, sujeto: string, errores: ErrorDeCampo[]): void {
  const motivo = motivoDe(texto);
  if (motivo !== null && !lleno(errores)) errores.push({ campo, mensaje: `${sujeto} puede contener ${motivo}` });
}

/** El 422 con cada campo, sin repetir lo recibido. */
export function textoNoAdmitido(todos: readonly ErrorDeCampo[]): ErrorDeDominio {
  const errores = todos.slice(0, MAXIMO_DE_TEXTOS_INFORMADOS);
  const detalle = errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; ");
  return new ErrorDeDominio({
    codigo: "texto-no-admitido",
    titulo: "Un texto tiene un carácter que no se puede guardar",
    estado: 422,
    detalle: lleno(errores) ? `${detalle}; puede haber más` : detalle,
    errores,
  });
}
