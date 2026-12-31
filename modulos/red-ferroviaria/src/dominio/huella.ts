// Huella del inventario de inicio de la red (REQ-RED-022): el SHA-256 de un JSON canónico, con las claves ordenadas,
// así el mismo contenido da siempre la misma huella aunque PostgreSQL (jsonb) reordene las claves al guardarlo. Es la
// constancia de qué se congeló al labrar el acta de TdP (contrato 6.1.4 a 6.1.6 y 9.6.7). Aparte de
// `inventarioDeInicio.ts` porque usa `node:crypto` y `contratos.ts` no puede arrastrarlo. Misma regla que la huella del
// inventario inicial de bienes (ADR 0017), sin importar de otro módulo.
import { createHash, randomBytes } from "node:crypto";

function esObjetoPlano(valor: object): valor is Record<string, unknown> {
  const prototipo = Object.getPrototypeOf(valor);
  return prototipo === Object.prototype || prototipo === null;
}

function escribir(valor: unknown, ruta: string): string {
  if (valor === null || typeof valor === "string" || typeof valor === "boolean") return JSON.stringify(valor);
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw new Error(`${ruta}: tiene que ser un número finito`);
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) return `[${valor.map((item, i) => escribir(item, `${ruta}[${i}]`)).join(",")}]`;
  if (typeof valor === "object" && esObjetoPlano(valor)) {
    const claves = Object.keys(valor)
      .filter((c) => valor[c] !== undefined)
      .sort();
    return `{${claves.map((c) => `${JSON.stringify(c)}:${escribir(valor[c], `${ruta}.${c}`)}`).join(",")}}`;
  }
  const tipo = valor instanceof Date ? "una fecha (va como texto AAAA-MM-DD)" : typeof valor;
  throw new Error(`${ruta}: no se puede congelar como JSON, es ${tipo}`);
}

/** JSON con las claves ordenadas: el mismo contenido da siempre el mismo texto, y por lo tanto la misma huella. */
export const jsonCanonico = (valor: unknown): string => escribir(valor, "contenido");

/** SHA-256 (hexadecimal) del JSON canónico del contenido. */
export const huellaDeContenido = (contenido: unknown): string =>
  createHash("sha256").update(jsonCanonico(contenido)).digest("hex");

/**
 * El valor al azar que entra en el contenido (`sal`; T1-611; Ley 25.326, arts. 4 y 9): 32 bytes, siempre en hexadecimal en
 * minúsculas. La huella es pública y el contenido lleva textos que pueden nombrar a una persona: sin este valor, quien la
 * tiene los prueba hasta que coincide. No sale en una respuesta, un evento, la auditoría, el log ni un error.
 */
export const nuevaSal = (): string => randomBytes(32).toString("hex");
