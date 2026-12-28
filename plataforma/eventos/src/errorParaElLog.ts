// Un error de red, sin lo que cita del pedido (T1-541; REQ-PLA-003; Ley 25.326, art. 4). Si la respuesta no es HTTP
// válido, Node cuelga del error los bytes que llegaron, y un receptor puede devolver lo que recibió: el cuerpo del
// evento, la firma, el token de la consulta y el usuario y la clave de la URL. El log los escribiría como lista de
// números. Quedan el mensaje, `code`, `reason` y las demás propiedades.
import { isNativeError } from "node:util/types";

const NO_SE_LEE = "no se pudo leer";
/** Un error que cuelga más que esto no se recorre: al log va un texto fijo en su lugar. */
const MAX_OBJETOS = 10_000;

const esBinario = (valor: unknown) => ArrayBuffer.isView(valor) || valor instanceof ArrayBuffer;
const esObjeto = (valor: unknown): valor is object => typeof valor === "object" && valor !== null;

/** Lo que Node y su `fetch` cuelgan de un error con lo enviado o lo recibido. Con nombres comunes, solo por su código o su nombre. */
function sobra(clave: PropertyKey, valor: unknown, codigo: unknown, nombre: unknown): boolean {
  if (clave === "rawPacket" || esBinario(valor)) return true;
  // `fetch` deja en `data` la respuesta como texto. En Node 24 ese error viene sin código: se reconoce por el nombre.
  if (nombre === "HTTPParserError" && clave === "data") return true;
  if (typeof codigo !== "string") return false;
  if (codigo.startsWith("HPE_")) return clave === "data";
  // Una URL inválida va entera, con su usuario y su clave.
  if (codigo === "ERR_INVALID_URL") return clave === "input" || clave === "base";
  return codigo === "ERR_TLS_CERT_ALTNAME_INVALID" && clave === "cert";
}

/** Errores, listas y objetos comunes. Un socket o un pedido no se recorren. */
function seRecorre(clave: PropertyKey, valor: unknown): valor is object {
  if (!esObjeto(valor)) return false;
  if (clave === "cause" || Array.isArray(valor) || valor instanceof Error) return true;
  const prototipo = Object.getPrototypeOf(valor);
  return prototipo === Object.prototype || prototipo === null;
}

type Propiedad = { clave: PropertyKey; valor: unknown; enumerable: boolean };

/** Las propiedades que quedan de un objeto. `cambia`: sacó alguna o alguna lanzó un error al leerla. */
function propiedadesDe(objeto: object): { propiedades: Propiedad[]; cambia: boolean } {
  const leidas: Propiedad[] = [];
  let cambia = false;
  for (const clave of Reflect.ownKeys(objeto)) {
    if (clave === "length" && Array.isArray(objeto)) continue;
    let valor: unknown;
    try {
      valor = Reflect.get(objeto, clave);
    } catch {
      valor = NO_SE_LEE;
      cambia = true;
    }
    leidas.push({ clave, valor, enumerable: Object.prototype.propertyIsEnumerable.call(objeto, clave) });
  }
  const propia = (clave: string) => leidas.find((p) => p.clave === clave)?.valor;
  const [codigo, nombre] = [propia("code"), propia("name")];
  const propiedades = leidas.filter((p) => !sobra(p.clave, p.valor, codigo, nombre));
  return { propiedades, cambia: cambia || propiedades.length < leidas.length };
}

function copiaVacia(original: object): object {
  if (Array.isArray(original)) return [];
  const prototipo = Object.getPrototypeOf(original);
  // Un Error de verdad, para que la consola lo muestre como tal.
  return isNativeError(original) ? Object.setPrototypeOf(new Error(), prototipo) : Object.create(prototipo);
}

/**
 * El mismo error si no tiene nada que sacar. Si tiene, él o algo que cuelga de él (una causa, un `AggregateError`), una
 * copia: el original no se toca, porque puede estar usándolo otro. Puede lanzar un error si no se puede recorrer.
 */
export function sinBytes(error: unknown): unknown {
  if (esBinario(error)) return "bytes que no se copian al log";
  if (!esObjeto(error)) return error;

  const vistos = new Map<object, Propiedad[]>();
  const aCopiar = new Set<unknown>();
  const pendientes: object[] = [error];
  for (let objeto = pendientes.pop(); objeto; objeto = pendientes.pop()) {
    if (vistos.has(objeto)) continue;
    if (vistos.size >= MAX_OBJETOS) throw new Error("El error tiene demasiados objetos");
    const { propiedades, cambia } = propiedadesDe(objeto);
    vistos.set(objeto, propiedades);
    if (cambia) aCopiar.add(objeto);
    for (const { clave, valor } of propiedades) if (seRecorre(clave, valor)) pendientes.push(valor);
  }

  // También se copia lo que lleva a algo que cambia. Desde lo más hondo: casi siempre alcanza con una vuelta.
  const deAdentroHaciaAfuera = [...vistos].reverse();
  for (let antes = -1; antes < aCopiar.size; ) {
    antes = aCopiar.size;
    for (const [objeto, propiedades] of deAdentroHaciaAfuera) {
      if (propiedades.some((p) => aCopiar.has(p.valor))) aCopiar.add(objeto);
    }
  }
  if (!aCopiar.has(error)) return error;

  const copias = new Map<unknown, object>();
  for (const objeto of vistos.keys()) if (aCopiar.has(objeto)) copias.set(objeto, copiaVacia(objeto));
  for (const [objeto, propiedades] of vistos) {
    const copia = copias.get(objeto);
    if (!copia) continue;
    for (const { clave, valor, enumerable } of propiedades) {
      const value = copias.get(valor) ?? valor;
      Object.defineProperty(copia, clave, { value, enumerable, configurable: true, writable: true });
    }
  }
  return copias.get(error);
}
