// Firma de las entregas externas (REQ-PLA-004; como la demo de sucesos): HMAC-SHA256 de `timestamp.cuerpo`
// con el secreto de la suscripción, en el header `x-crm-firma` como `sha256=<hex>`. El timestamp va firmado
// para que una entrega vieja no se pueda repetir fuera de la tolerancia.
import { createHmac, timingSafeEqual } from "node:crypto";

export function firmar(secreto: string, timestamp: string, cuerpo: string): string {
  return `sha256=${createHmac("sha256", secreto).update(`${timestamp}.${cuerpo}`).digest("hex")}`;
}

export type FirmaRecibida = {
  secreto: string;
  /** Header `x-crm-timestamp`: segundos desde 1970. */
  timestamp: string;
  /** Cuerpo crudo, tal como llegó (antes de parsear el JSON). */
  cuerpo: string;
  /** Header `x-crm-firma`. */
  firma: string;
  ahora?: Date;
  /** Diferencia máxima aceptada entre el timestamp y `ahora`. Por defecto, 5 minutos. */
  toleranciaSegundos?: number;
};

/**
 * Lo que hace un receptor: verifica firma y frescura en tiempo constante.
 *
 * La firma no impide repeticiones: la misma entrega se acepta durante toda la tolerancia (5 minutos por
 * defecto), y un reintento del despachador manda el mismo evento con otro timestamp. Por eso el receptor
 * descarta duplicados: guarda los `x-crm-entrega` (una entrega a esa suscripción) o los `x-crm-evento-id` (el
 * evento, idéntico en todos los reintentos) que ya procesó, y responde 2xx sin volver a procesarlos. Los
 * guarda por lo menos mientras pueden llegar reintentos (horas, con el backoff del despachador), no solo los
 * 5 minutos de la tolerancia.
 */
export function verificarFirma({
  secreto,
  timestamp,
  cuerpo,
  firma,
  ahora = new Date(),
  toleranciaSegundos = 300,
}: FirmaRecibida): boolean {
  if (!/^\d+$/.test(timestamp)) return false;
  if (Math.abs(ahora.getTime() / 1000 - Number(timestamp)) > toleranciaSegundos) return false;
  const esperada = Buffer.from(firmar(secreto, timestamp, cuerpo));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}
