// JSON canónico de los datos de un informe (REQ-PLA-009). Los datos se guardan tal cual se usaron para generar el
// PDF; para que regenerarlo dé el mismo resultado, el texto tiene que ser único para los mismos datos (claves
// ordenadas) y solo puede tener valores que vuelven idénticos al leerlo (nada de fechas, undefined, NaN ni funciones).
import { datosInvalidos } from "./validacion.ts";

function esObjetoPlano(valor: object): valor is Record<string, unknown> {
  const prototipo = Object.getPrototypeOf(valor);
  return prototipo === Object.prototype || prototipo === null;
}

function escribir(valor: unknown, ruta: string): string {
  if (valor === null || typeof valor === "string" || typeof valor === "boolean") return JSON.stringify(valor);
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw datosInvalidos(ruta, "Tiene que ser un número finito");
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) return `[${valor.map((item, i) => escribir(item, `${ruta}[${i}]`)).join(",")}]`;
  if (typeof valor === "object" && esObjetoPlano(valor)) {
    const claves = Object.keys(valor).sort();
    return `{${claves.map((clave) => `${JSON.stringify(clave)}:${escribir(valor[clave], `${ruta}.${clave}`)}`).join(",")}}`;
  }
  const tipo = valor instanceof Date ? "una fecha (pasala como texto ISO 8601)" : typeof valor;
  throw datosInvalidos(ruta, `No se puede guardar como JSON: es ${tipo}`);
}

/** Texto JSON con las claves ordenadas. Lanza `datos-invalidos` si algo no sobrevive a guardarse y leerse. */
export function jsonCanonico(valor: unknown): string {
  return escribir(valor, "datos");
}
