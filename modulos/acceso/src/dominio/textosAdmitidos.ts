// Los textos que PostgreSQL no admite (REQ-ACC-001). El carácter nulo da un error en `text` y en `jsonb`; un surrogate
// UTF-16 sin pareja da un error en `jsonb` y en `text` se guarda cambiado por U+FFFD, sin avisar. Los dos se rechazan
// con el campo antes de llegar a la base; mismo criterio que la auditoría (`@crm/auditoria`, que no exporta el suyo).
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./operadores.ts";

/** Lo que se mira del esquema JSON de una entrada: dónde hay textos. */
type Esquema = { type?: unknown; properties?: Record<string, unknown>; items?: unknown };

/** Por qué la base no admite el texto, o `null` si lo admite. */
function motivoDe(texto: string): string | null {
  if (texto.includes("\u0000")) return "el carácter nulo (U+0000)";
  if (!texto.isWellFormed()) return "un surrogate UTF-16 sin pareja";
  return null;
}

/**
 * Los campos de la entrada con un texto que la base no admite. Recorre lo que el esquema declara, no lo recibido: lo
 * demás no llega al caso de uso (Fastify descarta las claves sin declarar), el nombre del campo nunca es un texto del
 * usuario y la profundidad es la del esquema. Entiende `properties` e `items`, lo que usan los esquemas del módulo.
 */
export function camposNoAdmitidos(valor: unknown, esquema: unknown, campo = ""): ErrorDeCampo[] {
  if (typeof valor === "string") {
    // El cuerpo entero como texto no es un campo: responde la validación de la forma o, si la ruta no lleva cuerpo, se ignora.
    if (campo === "") return [];
    const motivo = motivoDe(valor);
    return motivo === null ? [] : [{ campo, mensaje: `No puede contener ${motivo}` }];
  }
  if (typeof valor !== "object" || valor === null) return [];
  const { properties, items } = (esquema ?? {}) as Esquema;
  if (Array.isArray(valor)) {
    if (items) return valor.flatMap((elemento, i) => camposNoAdmitidos(elemento, items, `${campo}[${i}]`));
    // Fastify toma `["x"]` como `"x"` donde el esquema no pide una lista (`coerceTypes: "array"`), un solo nivel.
    return valor.length === 1 && !Array.isArray(valor[0]) ? camposNoAdmitidos(valor[0], esquema, campo) : [];
  }
  return Object.entries(properties ?? {}).flatMap(([clave, dentro]) =>
    Object.hasOwn(valor, clave)
      ? camposNoAdmitidos((valor as Record<string, unknown>)[clave], dentro, campo ? `${campo}.${clave}` : clave)
      : [],
  );
}

export const textoNoAdmitido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "texto-no-admitido",
    titulo: "Un texto tiene un carácter que no se puede guardar",
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores,
  });
