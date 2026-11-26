import { ErrorDeDominio } from "@crm/nucleo";

/** Formato de una progresiva en los mensajes: "km 1.234,567". */
export const formatoKm = (km: number) =>
  `km ${km.toLocaleString("es-AR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;

/** Dato de ubicación que no se puede usar tal como vino (km, coordenada o tramo). */
export const ubicacionInvalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });

/** El km pedido cae antes del inicio o después del final del eje del ramal. */
export const kmFueraDelRamal = (ramal: string, km: number, desde: number, hasta: number) =>
  new ErrorDeDominio({
    codigo: "km-fuera-del-ramal",
    titulo: "Km fuera del ramal",
    detalle: `El ramal ${ramal} va del ${formatoKm(desde)} al ${formatoKm(hasta)}; el ${formatoKm(km)} queda afuera`,
    errores: [{ campo: "km", mensaje: `Fuera del eje del ramal ${ramal}` }],
  });

/** Sin dos puntos fijos no hay cómo pasar de km a posición sobre el eje (técnico 25.2.14.2). */
export const ramalSinCalibrar = (ramal: string) =>
  new ErrorDeDominio({
    codigo: "ramal-sin-calibrar",
    titulo: "Ramal sin calibrar",
    detalle: `El ramal ${ramal} necesita al menos dos puntos fijos con su progresiva para ubicar un km`,
  });

/** Dos puntos fijos donde el km no avanza en el mismo sentido que el eje: hay un dato de campo mal cargado. */
export const calibracionNoMonotona = (ramal: string, km: number) =>
  new ErrorDeDominio({
    codigo: "calibracion-no-monotona",
    titulo: "Calibración inconsistente",
    detalle: `En el ramal ${ramal}, cerca del ${formatoKm(km)}, el km no avanza en el sentido del eje: revisá los puntos fijos`,
  });
