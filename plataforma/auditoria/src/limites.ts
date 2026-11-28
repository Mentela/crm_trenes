// Límites de `antes` y `despues` de un registro de auditoría (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). La cabeza
// de la cadena es un lock global: mientras una transacción la tiene, ninguna otra escritura auditada avanza. Lo
// que se audita se acota antes de tomarla, para que un registro anómalo no la retenga (la huella en la base,
// `auditoria.json_canonico()`, tarda unos 40 s con un millón de números y desborda la pila con unos 600 niveles).
// La base repite el control antes de bloquear la cabeza (migración 0004), con el doble de bytes como red.
import { ErrorDeDominio } from "@crm/nucleo";
import { normalizar } from "./huella.ts";

/**
 * Por campo (`antes` y `despues` por separado), sobre el JSON que se guarda y se hashea (`JSON.stringify`, en
 * UTF-8). Holgados: los registros reales de los módulos son objetos planos de pocos niveles y pocos KB. Con
 * 128 KiB la huella en la base tarda menos de medio segundo aun con un campo hecho solo de números.
 */
export const LIMITES_DE_AUDITORIA = { profundidad: 32, bytes: 131_072 } as const;

type Campo = "antes" | "despues";

const fueraDeLimite = (campo: Campo, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "auditoria-fuera-de-limite",
    titulo: "El registro de auditoría excede los límites",
    detalle: `${campo} ${mensaje}`,
    errores: [{ campo, mensaje }],
  });

/** Niveles de anidamiento de un JSON bien formado (un escalar tiene 0, `[]` y `{}` tienen 1), sin recursión. */
function profundidadDe(json: string): number {
  let nivel = 0;
  let maximo = 0;
  let enTexto = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (enTexto) {
      if (c === "\\") i++;
      else if (c === '"') enTexto = false;
    } else if (c === '"') enTexto = true;
    else if (c === "[" || c === "{") maximo = Math.max(maximo, ++nivel);
    else if (c === "]" || c === "}") nivel--;
  }
  return maximo;
}

/**
 * Lleva `valor` a JSON puro como `normalizar()` y lo rechaza con un error del núcleo (RFC 9457) si pasa los
 * límites. No toca la base: se llama antes de tomar la cabeza.
 */
export function acotar(campo: Campo, valor: unknown): unknown {
  if (valor === undefined) return null;
  let json: string | undefined;
  try {
    json = JSON.stringify(valor);
  } catch (error) {
    // Un anidamiento de miles de niveles desborda la pila de JSON.stringify y uno enorme pasa el largo de un
    // string: los dos son límites. Un ciclo (TypeError) es un error del llamador y sale tal cual.
    if (error instanceof RangeError) throw fueraDeLimite(campo, "es demasiado grande o anidado para serializarlo");
    throw error;
  }
  if (json === undefined) return normalizar(valor); // una función o un símbolo: falla como siempre
  const { bytes, profundidad } = LIMITES_DE_AUDITORIA;
  if (Buffer.byteLength(json, "utf8") > bytes) throw fueraDeLimite(campo, `tiene más de ${bytes} bytes`);
  if (profundidadDe(json) > profundidad) {
    throw fueraDeLimite(campo, `tiene más de ${profundidad} niveles de anidamiento`);
  }
  return JSON.parse(json) as unknown;
}
