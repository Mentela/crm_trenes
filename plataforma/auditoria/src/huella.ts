// Huella de cada registro de auditoría (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1: registros inalterables y
// trazables por la CNRT). Cada huella es el SHA-256 de la huella anterior seguida del contenido del registro
// en JSON canónico, así alterar, quitar o intercalar un registro rompe todos los enlaces que le siguen.
import { createHash } from "node:crypto";

/** Huella anterior del primer registro de la cadena. */
export const GENESIS = "0".repeat(64);

/** Lo que entra en la huella de un registro, en el orden en que entra. */
export type ContenidoDeRegistro = {
  secuencia: number;
  registradoEn: Date;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  huellaAnterior: string;
};

/**
 * Lleva un valor a JSON puro (lo que devuelve `jsonb` al releerlo): fechas a ISO, `undefined` a `null`
 * y sin claves `undefined`. Se guarda y se hashea esto, así la verificación recalcula lo mismo.
 */
export function normalizar(valor: unknown): unknown {
  if (valor === undefined) return null;
  return JSON.parse(JSON.stringify(valor)) as unknown;
}

/** JSON con las claves de cada objeto ordenadas: `jsonb` no conserva el orden en que se escribieron. */
export function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (valor !== null && typeof valor === "object") {
    const objeto = valor as Record<string, unknown>;
    const claves = Object.keys(objeto).sort();
    return `{${claves.map((c) => `${JSON.stringify(c)}:${canonico(objeto[c])}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

export function huellaDeRegistro(r: ContenidoDeRegistro): string {
  const contenido = canonico([
    r.secuencia,
    r.registradoEn.toISOString(),
    r.actor,
    r.accion,
    r.recurso,
    normalizar(r.antes),
    normalizar(r.despues),
  ]);
  return createHash("sha256").update(`${r.huellaAnterior}${contenido}`, "utf8").digest("hex");
}
