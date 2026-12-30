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
/**
 * Los de Fastify, sin su `FST_ERR_` (T1-604). Es la lista de `fastify.errorCodes` y no una forma: `FST_ERR_` seguido de
 * un nombre de persona tiene la misma forma que uno verdadero. Un test la compara con la versión instalada.
 */
const CODIGOS_DE_FASTIFY = new Set(
  `
  AJV_CUSTOM_OPTIONS_OPT_NOT_ARR AJV_CUSTOM_OPTIONS_OPT_NOT_OBJ ASYNC_CONSTRAINT BAD_STATUS_CODE BAD_TRAILER_NAME
  BAD_TRAILER_VALUE BAD_URL CTP_ALREADY_PRESENT CTP_BODY_TOO_LARGE CTP_EMPTY_JSON_BODY CTP_EMPTY_TYPE
  CTP_INSTANCE_ALREADY_STARTED CTP_INVALID_CONTENT_LENGTH CTP_INVALID_HANDLER CTP_INVALID_JSON_BODY
  CTP_INVALID_MEDIA_TYPE CTP_INVALID_PARSE_TYPE CTP_INVALID_TYPE DEC_AFTER_START DEC_ALREADY_PRESENT
  DEC_DEPENDENCY_INVALID_TYPE DEC_MISSING_DEPENDENCY DEC_REFERENCE_TYPE DEC_UNDECLARED DUPLICATED_ROUTE
  ERROR_HANDLER_ALREADY_SET ERROR_HANDLER_NOT_FN FAILED_ERROR_SERIALIZATION
  FORCE_CLOSE_CONNECTIONS_IDLE_NOT_AVAILABLE HANDLER_TIMEOUT HOOK_INVALID_ASYNC_HANDLER HOOK_INVALID_HANDLER
  HOOK_INVALID_TYPE HOOK_NOT_SUPPORTED HOOK_TIMEOUT INIT_OPTS_INVALID INSTANCE_ALREADY_LISTENING INVALID_URL
  LISTEN_OPTIONS_INVALID LOG_INVALID_DESTINATION LOG_INVALID_LOGGER LOG_INVALID_LOGGER_CONFIG
  LOG_INVALID_LOGGER_INSTANCE LOG_INVALID_LOG_CONTROLLER LOG_LOGGER_AND_LOGGER_INSTANCE_PROVIDED MAX_PARAM_LENGTH
  MISSING_CONTENTTYPE_SERIALIZATION_FN MISSING_MIDDLEWARE MISSING_SERIALIZATION_FN NOT_FOUND OPTIONS_NOT_OBJ
  PARENT_PLUGIN_BOOTED PLUGIN_CALLBACK_NOT_FN PLUGIN_DEPENDENCY_NOT_REGISTERED PLUGIN_INVALID_ASYNC_HANDLER
  PLUGIN_NOT_PRESENT_IN_INSTANCE PLUGIN_NOT_VALID PLUGIN_TIMEOUT PLUGIN_VERSION_MISMATCH QSP_NOT_FN
  REOPENED_CLOSE_SERVER REOPENED_SERVER REP_ALREADY_SENT REP_INVALID_PAYLOAD_TYPE REP_READABLE_STREAM_LOCKED
  REP_RESPONSE_BODY_CONSUMED REP_SENT_VALUE REQ_INVALID_VALIDATION_INVOCATION ROOT_PLG_BOOTED
  ROUTE_BODY_LIMIT_OPTION_NOT_INT ROUTE_BODY_VALIDATION_SCHEMA_NOT_SUPPORTED ROUTE_DUPLICATED_HANDLER
  ROUTE_HANDLER_NOT_FN ROUTE_HANDLER_TIMEOUT_OPTION_NOT_INT ROUTE_LOG_LEVEL_INVALID ROUTE_METHOD_INVALID
  ROUTE_METHOD_NOT_SUPPORTED ROUTE_MISSING_CONTENT ROUTE_MISSING_CONTENT_TYPE ROUTE_MISSING_HANDLER
  ROUTE_OPTIONS_NOT_OBJ ROUTE_REWRITE_NOT_STR SCHEMA_CONTROLLER_BUCKET_OPT_NOT_FN SCHEMA_ERROR_FORMATTER_NOT_FN
  SCH_ALREADY_PRESENT SCH_CONTENT_MISSING_SCHEMA SCH_DUPLICATE SCH_MISSING_ID SCH_RESPONSE_SCHEMA_NOT_NESTED_2XX
  SCH_SERIALIZATION_BUILD SCH_VALIDATION_BUILD SEND_INSIDE_ONERR SEND_UNDEFINED_ERR VALIDATION
`
    .trim()
    .split(/\s+/)
    .map((resto) => `FST_ERR_${resto}`),
);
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
    if (CODIGOS_DEL_SISTEMA.has(code) || CODIGO_DE_NODE.test(code) || CODIGOS_DE_FASTIFY.has(code)) return code;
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

/** Lo que queda de un dato; `cambio` dice si es otra cosa que lo que había. */
type Leido = { valor: unknown; cambio: boolean };

/**
 * Lee una sola vez `objeto[clave]`, con `cambiar` en el lugar de un error, también de los que estén en una lista. Lo que
 * falla al leerse queda `ilegible`, sin impedir que se escriba lo demás (T1-604).
 */
function leer(objeto: object, clave: PropertyKey, cambiar: (error: unknown) => unknown, enLista = false): Leido {
  try {
    const valor: unknown = Reflect.get(objeto, clave);
    // `err` es siempre lo que alguien lanzó, aunque no sea un Error.
    const lanzado = clave === "err" && valor !== undefined && valor !== null;
    if (lanzado || esError(valor)) return { valor: cambiar(valor), cambio: true };
    if (enLista || !Array.isArray(valor)) return { valor, cambio: false };
    const unos = Array.from({ length: valor.length }, (_, i) => leer(valor, i, cambiar, true));
    return unos.some(({ cambio }) => cambio)
      ? { valor: unos.map((uno) => uno.valor), cambio: true }
      : { valor, cambio: false };
  } catch {
    return { valor: ILEGIBLE, cambio: true };
  }
}

/** Cada clave de un objeto con lo que queda de su valor, o `undefined` si no se puede saber qué claves tiene. */
const leerClaves = (objeto: object, cambiar: (error: unknown) => unknown) =>
  intentar(() => Object.keys(objeto))?.map((clave) => ({ clave, ...leer(objeto, clave, cambiar) }));
const comoObjeto = (claves: { clave: string; valor: unknown }[]): Record<string, unknown> =>
  Object.fromEntries(claves.map(({ clave, valor }) => [clave, valor]));

/** Un dato del texto (`"no se pudo: %s", error`), con el código de cada error; mira también sus claves y sus listas. */
function datoSinErrores(dato: unknown): unknown {
  const codigo = (error: unknown) => intentar(() => codigoDelError(error)) ?? ILEGIBLE;
  const { valor, cambio } = leer({ dato }, "dato", codigo);
  if (cambio || typeof dato !== "object" || dato === null || Array.isArray(dato)) return valor;
  const claves = leerClaves(dato, codigo);
  if (!claves) return ILEGIBLE;
  return claves.some((clave) => clave.cambio) ? comoObjeto(claves) : dato;
}

/**
 * Los argumentos de `log.error(...)` y los demás niveles, con el resumen de cada error en lugar del error: para el gancho
 * `logMethod` de pino, que heredan los loggers hijos.
 */
export function sinErroresEnteros(argumentos: readonly unknown[]): unknown[] {
  const [primero, ...resto] = argumentos;
  const textos = resto.map(datoSinErrores);
  const entero = () => conTexto({ falla: resumenDelError(primero) }, textos, [mensajeDe(primero)]);
  // Si no se puede saber si es un error, se escribe como si lo fuera.
  if (intentar(() => esError(primero)) ?? true) return entero();
  if (typeof primero !== "object" || primero === null) return [primero, ...textos];

  const mensajes: unknown[] = [];
  const claves = leerClaves(primero, (error) => {
    mensajes.push(mensajeDe(error));
    return resumenDelError(error);
  });
  if (!claves) return entero();
  const cambios = claves.filter(({ cambio }) => cambio);
  if (!cambios.length) return [primero, ...textos];
  const err = cambios.find(({ clave }) => clave === "err");
  if (err) {
    err.clave = "falla";
    if (err.valor === ILEGIBLE) err.valor = { clase: ILEGIBLE, pila: [] };
  }
  const objeto = comoObjeto([...claves.filter((uno) => uno !== err && uno.clave !== "err"), ...cambios]);
  return err || mensajes.length ? conTexto(objeto, textos, mensajes) : [objeto, ...textos];
}

/** Si la línea no trae texto, o el que trae es el mensaje del error, va uno fijo. */
function conTexto(objeto: Record<string, unknown>, [texto, ...datos]: unknown[], mensajes: unknown[]): unknown[] {
  const repetido = (valor: unknown) => valor !== undefined && mensajes.includes(valor);
  const { msg, ...sinMsg } = objeto;
  const base = repetido(msg) ? sinMsg : objeto;
  if (texto !== undefined && !repetido(texto)) return [base, texto, ...datos];
  return "msg" in base ? [base] : [base, SIN_TEXTO];
}
