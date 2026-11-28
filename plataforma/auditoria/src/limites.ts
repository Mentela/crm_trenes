// Límites de `antes` y `despues` de un registro de auditoría (técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). La cabeza
// de la cadena es un lock global: mientras una transacción la tiene, ninguna otra escritura auditada avanza. Lo
// que se audita se acota antes de tomarla, para que un registro anómalo no la retenga (la huella en la base,
// `auditoria.json_canonico()`, tarda unos 40 s con un millón de números y desborda la pila con unos 600 niveles).
// La base repite el control antes de bloquear la cabeza (migración 0004), con el doble de bytes como red y medido
// sobre el texto de jsonb: auditar() estima también ese texto, para que lo que pasa acá nunca lo rechace la base
// (que lo haría con un check_violation crudo y con la cabeza ya tomada).
import { ErrorDeDominio } from "@crm/nucleo";
import { normalizar } from "./huella.ts";

/**
 * Por campo (`antes` y `despues` por separado), sobre el JSON que se guarda y se hashea (`JSON.stringify`, en
 * UTF-8). Holgados: los registros reales de los módulos son objetos planos de pocos niveles y pocos KB. Con
 * 128 KiB la huella en la base tarda menos de medio segundo aun con un campo hecho solo de números.
 */
export const LIMITES_DE_AUDITORIA = { profundidad: 32, bytes: 131_072 } as const;

/**
 * Tope de la base (`auditoria.acotar()`, migración 0004): bytes de `octet_length(valor::text)` del `jsonb` por campo.
 * El texto de `jsonb` suma espacios y escribe los números sin exponente (`1e300` ocupa 301 bytes), así que un
 * valor dentro de `LIMITES_DE_AUDITORIA.bytes` puede pasarlo.
 */
export const BYTES_DE_JSONB_EN_LA_BASE = 262_144;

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
 * Bytes que ocupa un número en el texto de `jsonb`: PostgreSQL lo guarda como `numeric` y lo escribe sin exponente,
 * con tantos decimales como tenía la entrada (`1e-7` → `0.0000001`, `1.5e21` → `1500000000000000000000`).
 */
function bytesDeNumeroEnJsonb(numero: number): number {
  const texto = JSON.stringify(numero); // el que llega a la base; NaN e Infinity pasan a null
  const partes = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(texto);
  if (partes === null) return texto.length;
  const [, signo = "", entera = "", fraccion = "", exponente = "0"] = partes;
  const corrimiento = Number(exponente);
  const enteros = Math.max(1, entera.length + corrimiento);
  const decimales = Math.max(0, fraccion.length - corrimiento);
  return signo.length + enteros + (decimales > 0 ? 1 + decimales : 0);
}

/**
 * Estima, sin recursión, los bytes de `octet_length(valor::jsonb::text)` para un valor JSON puro (el de
 * `JSON.parse`): `[a, b]`, `{"k": v, "k2": w}`, textos escapados como `JSON.stringify` en UTF-8 y números sin
 * exponente. Nunca es menor que lo que mide la base. Deja de contar al pasar `hasta`.
 */
export function bytesDeJsonb(valor: unknown, hasta = Number.POSITIVE_INFINITY): number {
  let total = 0;
  const pendientes: unknown[] = [valor];
  while (pendientes.length > 0 && total <= hasta) {
    const actual = pendientes.pop();
    if (typeof actual === "number") total += bytesDeNumeroEnJsonb(actual);
    else if (typeof actual === "string") total += Buffer.byteLength(JSON.stringify(actual), "utf8");
    else if (Array.isArray(actual)) {
      // `[` y `]`, y `, ` entre elementos.
      total += 2 + 2 * Math.max(0, actual.length - 1);
      for (const elemento of actual) pendientes.push(elemento);
    } else if (actual !== null && typeof actual === "object") {
      const entradas = Object.entries(actual);
      // `{` y `}`, `, ` entre entradas y `": "` entre clave y valor.
      total += 2 + 2 * Math.max(0, entradas.length - 1);
      for (const [clave, elemento] of entradas) {
        total += Buffer.byteLength(JSON.stringify(clave), "utf8") + 2;
        pendientes.push(elemento);
      }
    } else total += String(actual ?? null).length; // null, true, false
  }
  return total;
}

/**
 * ¿Algún texto o clave tiene U+0000 o un surrogate sin pareja? PostgreSQL no los admite en `jsonb` (22P05 y 22P02):
 * llegarían al INSERT con la cabeza ya tomada. Sin recursión.
 */
function tieneTextoQueLaBaseNoAdmite(valor: unknown): boolean {
  const invalido = (texto: string) => texto.includes("\u0000") || !texto.isWellFormed();
  const pendientes: unknown[] = [valor];
  while (pendientes.length > 0) {
    const actual = pendientes.pop();
    if (typeof actual === "string") {
      if (invalido(actual)) return true;
    } else if (Array.isArray(actual)) {
      for (const elemento of actual) pendientes.push(elemento);
    } else if (actual !== null && typeof actual === "object") {
      for (const [clave, elemento] of Object.entries(actual)) {
        if (invalido(clave)) return true;
        pendientes.push(elemento);
      }
    }
  }
  return false;
}

/**
 * Lleva `valor` a JSON puro como `normalizar()` y lo rechaza con un error del núcleo (RFC 9457) si pasa los
 * límites, incluido el tope de la base sobre el texto de `jsonb` (estimado con `bytesDeJsonb()`). No toca la base:
 * se llama antes de tomar la cabeza.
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
  const puro = JSON.parse(json) as unknown;
  if (bytesDeJsonb(puro, BYTES_DE_JSONB_EN_LA_BASE) > BYTES_DE_JSONB_EN_LA_BASE) {
    throw fueraDeLimite(campo, `tiene más de ${BYTES_DE_JSONB_EN_LA_BASE} bytes en el texto de jsonb`);
  }
  if (tieneTextoQueLaBaseNoAdmite(puro)) {
    throw fueraDeLimite(campo, "tiene un texto con U+0000 o un surrogate sin pareja, que jsonb no admite");
  }
  return puro;
}
