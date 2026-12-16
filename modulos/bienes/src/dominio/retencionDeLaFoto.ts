// La retención que exige la conciliación de fotos para dar por guardado un objeto del almacén (T1-285; REQ-BIE-005;
// contrato 6.3.5; ADR 0002; técnico 17.2.2: evidencias inalterables). Un objeto escrito directo en S3 sobre la clave de
// la intención, con el contenido correcto pero sin retención COMPLIANCE suficiente, se podría borrar después: no es
// evidencia y no se asienta.

/**
 * Cuánto puede quedar `bloqueadoHasta` por debajo de la mínima exigida: 10 min. La mínima es
 * `retencionMinimaDesde(modificadoEn)` del almacén (`AlmacenS3.retencionMinimaDesde` de `@crm/archivos`), contada desde
 * el `LastModified` que fija S3 con su reloj, no desde la hora de registro de la intención (otro reloj).
 *
 * Hace falta aun con relojes perfectos: `subir` calcula `bloqueadoHasta` con su `ahora` **antes** del `PutObject`
 * (redondeado hacia arriba al segundo) y S3 fija `LastModified` al terminar de recibirlo (truncado al segundo), así que
 * una subida legítima que termina en un segundo posterior queda por debajo de la mínima por lo que tardó: hasta 3
 * intentos de 5 s de conexión y 30 s de pedido del cliente S3 de `@crm/archivos`, más las esperas entre intentos (menos
 * de 3 min), más el desfase entre el reloj de la máquina que corrió `subir` y el de S3 (NTP: segundos). 10 min lo cubre
 * con margen y es despreciable frente a la retención (`RETENCION_PREDETERMINADA_DIAS`, 60 años y 15 días): un objeto
 * escrito directo con una retención hasta 10 min más corta que la de `subir` sigue bloqueado 60 años.
 */
export const TOLERANCIA_DE_LA_RETENCION_MS = 10 * 60 * 1000;

/** La retención que el almacén encontró en la versión (`modoBloqueo` y `bloqueadoHasta` de `consultar`). */
export type RetencionEncontrada = {
  modoBloqueo: "COMPLIANCE" | "GOVERNANCE" | null;
  bloqueadoHasta: Date | null;
};

/**
 * Si la versión es evidencia inalterable: en COMPLIANCE (GOVERNANCE se puede saltear y borrar) y retenida hasta
 * `minimaExigida` menos `TOLERANCIA_DE_LA_RETENCION_MS`, inclusive. `minimaExigida` es
 * `retencionMinimaDesde(modificadoEn)` del almacén que concilia, sin recalcularla con la configuración por su cuenta.
 */
export function retencionSuficiente(encontrada: RetencionEncontrada, minimaExigida: Date): boolean {
  if (encontrada.modoBloqueo !== "COMPLIANCE" || encontrada.bloqueadoHasta === null) return false;
  return encontrada.bloqueadoHasta.getTime() >= minimaExigida.getTime() - TOLERANCIA_DE_LA_RETENCION_MS;
}
