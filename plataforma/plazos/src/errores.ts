import { ErrorDeDominio } from "@crm/nucleo";

/** Dato de un plazo que no se puede computar (cantidad, fecha, umbral o carga de feriados). */
export const plazoInvalido = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "plazo-invalido",
    titulo: "Plazo inválido",
    detalle: mensaje,
    errores: [{ campo, mensaje }],
  });
