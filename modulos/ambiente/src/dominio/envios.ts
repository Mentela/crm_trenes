// Reconocer un pedido con archivos que se manda otra vez (T1-665; REQ-PLA-003; Ley 25.326, art. 9). De la `Idempotency-Key`
// se guarda solo la huella. El contenido se sella con la clave misma (HMAC): dice si la misma clave trae lo mismo u otra
// cosa, y sin la clave, que es un UUID al azar y queda solo en el teléfono, no sirve para probar qué decía la descripción.
import { createHash, createHmac } from "node:crypto";
import { jsonCanonico } from "./versiones.ts";

export type ContenidoDeUnEnvio = {
  operacion: string;
  /** Lo que se guarda, ya limpio, y lo que mandó el dispositivo con cada archivo. */
  datos: unknown;
  /** En su orden. */
  archivos: readonly { tipo: string; huella: string }[];
};

/** Lo que se guarda de una clave: la clave no sale del pedido. */
export type MarcaDeUnEnvio = { huellaDeLaClave: string; selloDelContenido: string };

export function marcaDelEnvio(claveDeIdempotencia: string, contenido: ContenidoDeUnEnvio): MarcaDeUnEnvio {
  // Un UUID es el mismo en mayúsculas o en minúsculas.
  const clave = claveDeIdempotencia.toLowerCase();
  const { operacion, datos } = contenido;
  const archivos = contenido.archivos.map(({ tipo, huella }) => ({ tipo, huella }));
  return {
    huellaDeLaClave: createHash("sha256").update(clave).digest("hex"),
    selloDelContenido: createHmac("sha256", clave).update(jsonCanonico({ operacion, datos, archivos })).digest("hex"),
  };
}
