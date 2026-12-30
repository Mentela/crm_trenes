// Lo que se puede guardar de un error fuera del log (T1-512 y T1-537; REQ-PLA-003 y REQ-PLA-011). El mensaje, el
// detalle y hasta el `name` de un error pueden citar un valor de la base o nombrar a una persona (Ley 25.326, art. 4),
// y de la auditoría no se puede sacar (contrato 24.3.3). Acá salen solo la clase, que está escrita en el código, y un
// código de un vocabulario cerrado; nunca un texto del error, aunque parezca un código.
// Para el log, `resumenDelError` agrega dónde falló (T1-580) y `sinErroresEnteros` lo pone en lugar de cada error (T1-592).
// Es una entrada aparte, `@crm/nucleo/errores-en-registros`: los módulos de Node que importa no corren en la web.
import { NOTFOUND } from "node:dns";
import { getSystemErrorMap, types } from "node:util";
import { ErrorDeDominio } from "./errores.ts";
import { pasosDeLaPila } from "./pasosDeLaPila.ts";

/** `ECONNREFUSED`, `ENOSPC` y los demás del sistema, más el de un nombre que no resuelve. */
const CODIGOS_DEL_SISTEMA = new Set([...[...getSystemErrorMap().values()].map(([nombre]) => nombre), NOTFOUND]);
const CODIGO_DE_NODE = /^ERR_[A-Z0-9_]{1,60}$/;
const SQLSTATE = /^[0-9A-Z]{5}$/;
const NOMBRE_DE_CLASE = /^[A-Za-z_$][\w$]{0,79}$/;

/** La clase del objeto, de su prototipo: ni `name` ni un `constructor` propio, que se pueden escribir con cualquier texto. */
function claseDe(error: object): string {
  const nombre: unknown = Object.getPrototypeOf(error)?.constructor?.name;
  return typeof nombre === "string" && NOMBRE_DE_CLASE.test(nombre) ? nombre : "object";
}

function codigoConocido(error: object, clase: string): string | undefined {
  if (error instanceof ErrorDeDominio) return error.codigo;
  const { code, $metadata } = error as { code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  if (typeof code === "string") {
    // El error de `pg`: su código es siempre el SQLSTATE.
    if (clase === "DatabaseError" && SQLSTATE.test(code)) return code;
    if (CODIGOS_DEL_SISTEMA.has(code) || CODIGO_DE_NODE.test(code)) return code;
  }
  // El cliente S3 da casi todos sus errores con la misma clase: el estado HTTP dice cuál fue.
  const estado = $metadata?.httpStatusCode;
  return Number.isInteger(estado) ? `HTTP ${estado}` : undefined;
}

/** La clase del error y, si lo tiene, su código: `DatabaseError 23505`, `Error ECONNREFUSED`. Sin nada del mensaje. */
export function codigoDelError(error: unknown): string {
  if (error === null) return "null";
  if (typeof error !== "object") return typeof error;
  const clase = claseDe(error);
  const codigo = codigoConocido(error, clase);
  return codigo ? `${clase} ${codigo}` : clase;
}

/** Lo que queda de un error en el log. Solo textos, números, listas y objetos comunes: pino lo escribe como está. */
export type ResumenDelError = {
  clase: string;
  codigo?: string;
  restriccion?: string;
  tabla?: string;
  /** Un lugar por paso, `apps/api/src/app.ts:10:3`; el primero es donde falló. */
  pila: string[];
  causa?: ResumenDelError;
  /** Los de un `AggregateError`. */
  errores?: ResumenDelError[];
  /** Cuántas de sus causas y errores no están: por el tope, porque ya salieron o porque no se pudieron leer. */
  sinMostrar?: number;
};

const ILEGIBLE = "ilegible";
/** Contando el que se lanzó. */
const MAXIMO_DE_ERRORES = 10;
const MAXIMA_PROFUNDIDAD = 5;

const CODIGO = /^(?:HTTP [1-5]\d\d|[0-9A-Z_]{1,64})$/;
/** Los de `ErrorDeDominio`: `no-encontrado`. */
const CODIGO_DE_DOMINIO = /^(?=.{1,80}$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** Como los que escriben las migraciones. PostgreSQL admite cualquier texto si va entre comillas, y corta en 63. */
const IDENTIFICADOR = /^[a-z_][a-z0-9_]{0,62}$/;

/** Leer una propiedad puede ejecutar código, y ese código fallar. */
function intentar<T>(leer: () => T): T | undefined {
  try {
    return leer();
  } catch {
    return undefined;
  }
}
const propiedad = (objeto: object, clave: PropertyKey): unknown => intentar(() => Reflect.get(objeto, clave));
const comoTexto = (valor: unknown) => (typeof valor === "string" ? valor : "");
const conForma = (valor: unknown, forma: RegExp) =>
  typeof valor === "string" && forma.test(valor) ? valor : undefined;

/** La clase y el código de `codigoDelError`, por separado. Ahí el código de un error de dominio sale sin mirar. */
function claseYCodigo(error: unknown): { clase: string; codigo?: string | undefined } {
  const texto = intentar(() => codigoDelError(error));
  if (texto === undefined) return { clase: intentar(() => claseDe(error as object)) ?? ILEGIBLE };
  const [clase = ILEGIBLE] = texto.split(" ", 1);
  const forma = intentar(() => error instanceof ErrorDeDominio) ? CODIGO_DE_DOMINIO : CODIGO;
  return { clase, codigo: conForma(texto.slice(clase.length + 1), forma) };
}

/** Las causas y los errores que cuelgan de uno, sin leer más que los que entran. */
function queCuelganDe(error: object): { causa: unknown; errores: unknown[]; cuantos: number } {
  const causa = propiedad(error, "cause");
  const lista = propiedad(error, "errors");
  const largo = intentar(() => (Array.isArray(lista) ? lista.length : 0)) ?? 0;
  const errores = Array.from({ length: Math.min(largo, MAXIMO_DE_ERRORES) }, (_, i) => propiedad(lista as object, i));
  return { causa, errores, cuantos: largo + (causa === undefined ? 0 : 1) };
}

function resumir(error: unknown, vistos: Set<unknown>, hechos: { cuantos: number }, nivel: number): ResumenDelError {
  hechos.cuantos++;
  const { clase, codigo } = claseYCodigo(error);
  const resumen: ResumenDelError = { clase, ...(codigo ? { codigo } : {}), pila: [] };
  if (typeof error !== "object" || error === null) return resumen;
  vistos.add(error);

  if (clase === "DatabaseError") {
    const restriccion = conForma(propiedad(error, "constraint"), IDENTIFICADOR);
    const tabla = conForma(propiedad(error, "table"), IDENTIFICADOR);
    Object.assign(resumen, restriccion && { restriccion }, tabla && { tabla });
  }
  const [pila, nombre, mensaje] = ["stack", "name", "message"].map((clave) => comoTexto(propiedad(error, clave)));
  resumen.pila = pasosDeLaPila(pila ?? "", nombre ?? "", mensaje ?? "");

  const { causa, errores, cuantos } = queCuelganDe(error);
  const seguir = (otro: unknown): ResumenDelError | undefined =>
    otro === undefined || vistos.has(otro) || nivel >= MAXIMA_PROFUNDIDAD || hechos.cuantos >= MAXIMO_DE_ERRORES
      ? undefined
      : resumir(otro, vistos, hechos, nivel + 1);
  const deLaCausa = seguir(causa);
  if (deLaCausa) resumen.causa = deLaCausa;
  const deLaLista = errores.map(seguir).filter((otro) => otro !== undefined);
  if (deLaLista.length) resumen.errores = deLaLista;
  const sinMostrar = cuantos - deLaLista.length - (deLaCausa ? 1 : 0);
  if (sinMostrar) resumen.sinMostrar = sinMostrar;
  return resumen;
}

/**
 * Lo que puede ir al log de cualquier cosa lanzada (T1-580; REQ-PLA-003; Ley 25.326, arts. 4 y 9): la clase, el código, el
 * nombre de la restricción y el de la tabla, y el lugar de cada paso de la pila; de las causas, lo mismo. Es una lista de
 * lo que queda, no de lo que se saca: ni el mensaje, ni el `detail`, ni ninguna otra propiedad. Nunca lanza otro error.
 */
export function resumenDelError(error: unknown): ResumenDelError {
  return intentar(() => resumir(error, new Set(), { cuantos: 0 }, 1)) ?? { clase: ILEGIBLE, pila: [] };
}

// La red del log de un proceso, la misma para la API y el worker (T1-581 y T1-592; REQ-PLA-003; Ley 25.326, arts. 4 y 9).
// Lo que se escribe a propósito usa `resumenDelError`; esto alcanza a lo que escriben los demás con el mismo log: las
// librerías que lo reciben (Fastify, por ejemplo) y los módulos. pino escribiría el error entero, y si la línea no trae
// texto usa el mensaje del error; de uno en una clave que no es `err` escribe sus propiedades, entre ellas el `detail`.
//
// Mira los argumentos, sus claves y las listas que estén en ellas. No busca más adentro, ni en un texto que
// alguien armó con el mensaje, ni en los datos fijos de un logger hijo, que no pasan por el gancho.
const SIN_TEXTO = "error sin descripción";

const esError = (valor: unknown): valor is Error => types.isNativeError(valor) || valor instanceof Error;

/** El mensaje de un error, para no repetirlo como texto de la línea; leerlo puede fallar. */
function mensajeDe(error: unknown): unknown {
  try {
    // Un texto lanzado es su propio mensaje.
    return typeof error === "string" ? error : (error as { message?: unknown } | null | undefined)?.message;
  } catch {
    return undefined;
  }
}

/** Un dato del texto (`"no se pudo: %s", error`), con el código de cada error; mira también sus claves y sus listas. */
function datoSinErrores(dato: unknown): unknown {
  const codigo = (error: unknown) => intentar(() => codigoDelError(error)) ?? ILEGIBLE;
  const suelto = (valor: unknown) => {
    if (esError(valor)) return codigo(valor);
    return Array.isArray(valor) && valor.some(esError) ? valor.map((uno) => (esError(uno) ? codigo(uno) : uno)) : valor;
  };
  const queda = suelto(dato);
  if (queda !== dato || typeof dato !== "object" || dato === null || Array.isArray(dato)) return queda;
  const claves = Object.entries(dato).map(([clave, valor]) => [
    clave,
    clave === "err" && valor !== undefined && valor !== null ? codigo(valor) : suelto(valor),
  ]);
  return claves.some(([clave, valor]) => valor !== Reflect.get(dato, clave as string))
    ? Object.fromEntries(claves)
    : dato;
}

/**
 * Los argumentos de `log.error(...)` y los demás niveles, con el resumen de cada error en lugar del error: para el gancho
 * `logMethod` de pino, que heredan los loggers hijos.
 */
export function sinErroresEnteros(argumentos: readonly unknown[]): unknown[] {
  const [primero, ...resto] = argumentos;
  const textos = resto.map(datoSinErrores);
  if (esError(primero)) return conTexto({ falla: resumenDelError(primero) }, textos, [mensajeDe(primero)]);
  if (typeof primero !== "object" || primero === null) return [primero, ...textos];

  const mensajes: unknown[] = [];
  const resumir = (error: unknown) => {
    mensajes.push(mensajeDe(error));
    return resumenDelError(error);
  };
  const cambios: Record<string, unknown> = {};
  for (const [clave, valor] of Object.entries(primero)) {
    // `err` es siempre lo que alguien lanzó, aunque no sea un Error.
    if (clave === "err") {
      if (valor !== undefined && valor !== null) cambios.falla = resumir(valor);
    } else if (esError(valor)) cambios[clave] = resumir(valor);
    else if (Array.isArray(valor) && valor.some(esError)) {
      cambios[clave] = valor.map((uno) => (esError(uno) ? resumir(uno) : uno));
    }
  }
  if (!mensajes.length) return [primero, ...textos];
  const { err: _, ...objeto } = primero as Record<string, unknown>;
  return conTexto({ ...objeto, ...cambios }, textos, mensajes);
}

/** Si la línea no trae texto, o el que trae es el mensaje del error, va uno fijo. */
function conTexto(objeto: Record<string, unknown>, [texto, ...datos]: unknown[], mensajes: unknown[]): unknown[] {
  const repetido = (valor: unknown) => valor !== undefined && mensajes.includes(valor);
  const { msg, ...sinMsg } = objeto;
  const base = repetido(msg) ? sinMsg : objeto;
  if (texto !== undefined && !repetido(texto)) return [base, texto, ...datos];
  return "msg" in base ? [base] : [base, SIN_TEXTO];
}
