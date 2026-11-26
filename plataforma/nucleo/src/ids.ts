import { randomUUID } from "node:crypto";

/** Id con marca de tipo: evita pasar el id de un suceso donde va el de un operador. */
export type Id<Marca extends string> = string & { readonly __marca: Marca };

/** Genera un id con prefijo legible (`suc_…`, `ope_…`) sobre un UUID v4. */
export function nuevoId<Marca extends string>(prefijo: Marca): Id<Marca> {
  return `${prefijo}_${randomUUID()}` as Id<Marca>;
}

export function esIdDe<Marca extends string>(prefijo: Marca, valor: string): valor is Id<Marca> {
  return new RegExp(`^${prefijo}_[0-9a-f-]{36}$`).test(valor);
}
