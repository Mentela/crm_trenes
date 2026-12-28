// Compromiso con sal de las huellas de lo que se envió a la AC (T1-498; REQ-PLA-003; Ley 25.326, art. 4). La auditoría no
// se puede corregir y sale entera en la exportación final, también sin los datos reservados: con la huella de un texto
// corto se puede probar un nombre y ver si da la misma, y con la del conjunto también, porque lo demás que entra en ella
// está a la vista. Por eso la auditoría y el evento llevan este compromiso, y la sal y las huellas van a una tabla
// reservada: sin la sal no se puede probar nada, y con ella se comprueba que las huellas son las de ese momento.
//
// Es el mismo formato, byte por byte, que `modulos/sucesos/src/dominio/compromisoDeHuellas.ts` (T1-501), que no se puede
// importar (un módulo solo importa los contratos de otro): el vector fijo del test es el mismo en los dos.
//
// Formato fijo, versión 1. El compromiso es el SHA-256, en hexadecimal minúsculo, de este texto en UTF-8, con cada
// renglón terminado en un salto de línea (`\n`), también el último:
//
//   crm-compromiso-de-huellas-v1
//   <sal: 32 bytes en hexadecimal minúsculo, 64 caracteres>
//   <nombre>=<huella: SHA-256 en hexadecimal minúsculo>     (uno por huella, ordenados por los bytes del nombre)
//
// Un nombre lleva solo letras y números ASCII, punto, guion y guion bajo: ninguno se confunde con otro renglón. El
// formato no se cambia: lo auditado se comprueba con él durante toda la concesión y diez años más. Uno nuevo lleva
// otra versión.
import { createHash } from "node:crypto";

export const VERSION_DEL_COMPROMISO = "crm-compromiso-de-huellas-v1";

/** Bytes al azar de cada sal. */
export const BYTES_DE_LA_SAL = 32;

export type HuellasConSal = {
  /** 32 bytes al azar en hexadecimal minúsculo, distintos en cada registro. */
  sal: string;
  /** El SHA-256 de cada cosa, por su nombre. */
  huellas: Readonly<Record<string, string>>;
};

const SHA256 = /^[0-9a-f]{64}$/;
const NOMBRE = /^[A-Za-z0-9._-]+$/;

/** Por qué no se puede armar el compromiso, o null. */
function defecto({ sal, huellas }: HuellasConSal): string | null {
  const pares = Object.entries(huellas);
  if (!SHA256.test(sal)) return "la sal tiene que ser de 32 bytes en hexadecimal minúsculo";
  if (pares.length === 0) return "faltan las huellas";
  const malo = pares.find(([nombre, huella]) => !NOMBRE.test(nombre) || !SHA256.test(huella));
  return malo ? `el nombre o la huella no tiene la forma esperada: ${JSON.stringify(malo[0])}` : null;
}

export function compromisoDeHuellas(guardado: HuellasConSal): string {
  const error = defecto(guardado);
  if (error) throw new Error(`No se puede armar el compromiso: ${error}`);
  // Los nombres son ASCII: comparar las cadenas es comparar los bytes, y no depende del idioma del servidor.
  const renglones = Object.entries(guardado.huellas)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([nombre, huella]) => `${nombre}=${huella}`);
  const texto = [VERSION_DEL_COMPROMISO, guardado.sal, ...renglones].map((r) => `${r}\n`).join("");
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Si la sal y las huellas guardadas son las que comprometió la auditoría. Con algo mal formado, no. */
export const compruebaElCompromiso = (guardado: HuellasConSal, compromiso: string): boolean =>
  defecto(guardado) === null && compromisoDeHuellas(guardado) === compromiso;
