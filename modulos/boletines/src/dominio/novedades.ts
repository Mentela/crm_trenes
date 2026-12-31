// Reglas de los boletines de novedades (REQ-BOL-001; técnico 9.3.1 inc. 2; SO-001 IV.3.2.1).
import { ErrorDeDominio } from "@crm/nucleo";
import type { TipoQueEmiteUnaPersona } from "./catalogos.ts";

export const LARGO_MAXIMO_DEL_TEXTO = 4000;

export type NuevaNovedad = {
  tipo: TipoQueEmiteUnaPersona;
  linea: string;
  ramal: string;
  km: number;
  texto: string;
};

/** La ubicación es por ramal y km, con tres decimales. */
export const kmAlMetro = (km: number) => Math.round(km * 1000) / 1000;

/** El texto sin espacios de más y el km al metro; 422 si no dice nada. */
export function validarNovedad(entrada: NuevaNovedad): NuevaNovedad {
  const texto = entrada.texto.trim();
  if (texto === "") {
    throw new ErrorDeDominio({
      codigo: "boletin-invalido",
      titulo: "El boletín no es válido",
      estado: 422,
      errores: [{ campo: "texto", mensaje: "Escribí la novedad" }],
    });
  }
  return { ...entrada, texto, km: kmAlMetro(entrada.km) };
}

/**
 * El texto de un boletín de incidente. SO-001 IV.3.2.1: el centro de control da la información primaria de cada accidente o
 * incidente; Ley 25.326, art. 4 inc. 1: acá va solo cómo encontrarla. No cuenta nada del suceso.
 */
export const textoDelIncidente = (sucesoNumero: string) =>
  `Incidente vinculado al suceso ${sucesoNumero}. Sus datos se consultan en el suceso.`;
