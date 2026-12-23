// Límite de frecuencia de las cargas de fotos de las observaciones, por usuario (T1-273; REQ-BIE-005; contrato 6.1.3 y
// 6.1.5; ADR 0002). Lógica pura: cuántas fotos admite la ventana y, si no admite el pedido, en cuántos segundos se libera
// lo necesario. El conteo, el candado y la auditoría del rechazo son de `../aplicacion/limiteDeCargasDeFotos.ts`.
import { ErrorDeDominio } from "@crm/nucleo";

/** Un tope de fotos por usuario dentro de una ventana deslizante. */
export type LimiteDeCargasDeFotos = {
  /** Cuántas fotos puede registrar un usuario dentro de la ventana. */
  fotos: number;
  /** La ventana, en milisegundos: cuenta lo registrado en los últimos `ventanaMs`. */
  ventanaMs: number;
};

/**
 * Tope de fotos por usuario y por ventana si el módulo no recibe `limiteDeCargasDeFotos` (T1-273). El almacén de las
 * fotos es COMPLIANCE y lo que se sube no se borra (ADR 0002, `../aplicacion/fotos.ts`): sin este tope, un usuario con
 * permiso de escribir observaciones podría llenarlo subiendo fotos sin pausa, pedido tras pedido, aunque cada uno
 * respete `MAXIMO_DE_FOTOS_POR_PEDIDO`. Cien fotos por hora son diez pedidos completos: alcanzan para el relevamiento
 * del informe inicial (contrato 6.1.3 y 6.1.5) y acotan el abuso.
 */
export const LIMITE_DE_CARGAS_DE_FOTOS: LimiteDeCargasDeFotos = { fotos: 100, ventanaMs: 60 * 60 * 1000 };

/** Lo que resuelve el límite para un pedido. */
export type AdmisionDeFotos =
  | { admitida: true; contadas: number }
  | { admitida: false; contadas: number; reintentarEnSegundos: number };

/**
 * Admite el pedido de `pedidas` fotos si, con las `registradas` del usuario dentro de la ventana (los instantes de
 * registro, cualquiera sea su estado), no pasa el tope. Si no lo admite, `reintentarEnSegundos` es cuánto falta para que
 * salgan de la ventana las registradas que sobran (al menos 1 s); si el pedido solo ya pasa el tope, la ventana entera.
 * Una foto registrada en `t` cuenta mientras `t > ahora - ventanaMs`.
 */
export function admitirCargaDeFotos(
  registradas: readonly Date[],
  pedidas: number,
  ahora: Date,
  limite: LimiteDeCargasDeFotos,
): AdmisionDeFotos {
  const desde = ahora.getTime() - limite.ventanaMs;
  const enLaVentana = registradas
    .map((r) => r.getTime())
    .filter((t) => t > desde)
    .sort((a, b) => a - b);
  const contadas = enLaVentana.length;
  if (pedidas <= 0 || contadas + pedidas <= limite.fotos) return { admitida: true, contadas };
  const sobran = contadas + pedidas - limite.fotos;
  const liberada = sobran <= contadas ? enLaVentana[sobran - 1] : undefined;
  const esperaMs = liberada === undefined ? limite.ventanaMs : liberada + limite.ventanaMs - ahora.getTime();
  return { admitida: false, contadas, reintentarEnSegundos: Math.max(1, Math.ceil(esperaMs / 1000)) };
}

/**
 * 429 `demasiadas-cargas-de-fotos` (T1-273): el pedido pasa el tope de fotos del usuario en la ventana. Lleva los
 * segundos del header `Retry-After`, que pone la ruta.
 */
export class DemasiadasCargasDeFotos extends ErrorDeDominio {
  readonly reintentarEnSegundos: number;

  constructor(pedidas: number, contadas: number, limite: LimiteDeCargasDeFotos, reintentarEnSegundos: number) {
    super({
      codigo: "demasiadas-cargas-de-fotos",
      titulo: "Demasiadas cargas de fotos",
      estado: 429,
      detalle:
        `Ya cargaste ${contadas} fotos en los últimos ${Math.round(limite.ventanaMs / 60000)} minutos y este pedido ` +
        `trae ${pedidas}; hasta ${limite.fotos} por usuario en ese lapso. Reintentá en ${reintentarEnSegundos} s ` +
        "(header Retry-After).",
    });
    this.reintentarEnSegundos = reintentarEnSegundos;
  }
}
