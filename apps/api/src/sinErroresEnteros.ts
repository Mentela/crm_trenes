// La red del log de la API (T1-581; REQ-PLA-003; Ley 25.326, arts. 4 y 9). Lo que apps/api escribe a propósito ya usa
// `resumenDelError`; esto alcanza a lo que escriben los demás con el mismo log: Fastify por su cuenta («request errored»,
// una respuesta que se corta, un gancho que falla) y los módulos. pino escribiría el error entero, y si la línea no trae
// texto usa el mensaje del error; de uno en una clave que no es `err` escribe sus propiedades, entre ellas el `detail`.
//
// Mira los argumentos, las claves del objeto y las listas que estén en ellas. No busca más adentro, ni en un texto que
// alguien armó con el mensaje.
import { types } from "node:util";
import { codigoDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";

const SIN_TEXTO = "error sin descripción";

const esError = (valor: unknown): valor is Error => types.isNativeError(valor) || valor instanceof Error;

/** El mensaje de un error, para no repetirlo como texto de la línea; leerlo puede fallar. */
function mensajeDe(error: unknown): unknown {
  try {
    return (error as { message?: unknown } | null | undefined)?.message;
  } catch {
    return undefined;
  }
}

/** Los argumentos de `log.error(...)` y los demás niveles, con el resumen de cada error en lugar del error. */
export function sinErroresEnteros(argumentos: readonly unknown[]): unknown[] {
  const [primero, ...resto] = argumentos;
  // Un error entre los datos del texto (`"no se pudo: %s", error`): su código.
  const textos = resto.map((valor) => (esError(valor) ? codigoDelError(valor) : valor));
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
