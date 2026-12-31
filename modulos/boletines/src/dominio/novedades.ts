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
 *
 * Nombra la empresa porque sucesos numera por empresa: dos pueden tener el mismo número. Sucesos no le pone tope a ese
 * código, así que uno que no entra en la columna se corta: el suceso no se queda sin boletín, y la empresa entera está en su
 * campo.
 */
export function textoDelIncidente(suceso: { sucesoNumero: string; empresaId: string }): string {
  const con = (empresa: string) =>
    `Incidente vinculado al suceso ${suceso.sucesoNumero} de la empresa ${empresa}. ` +
    "Los datos del suceso los ve quien tenga acceso a él.";
  // Por letras, como las cuenta la base, para no partir una.
  const letras = Array.from(suceso.empresaId);
  const lugar = LARGO_MAXIMO_DEL_TEXTO - con("").length;
  return con(letras.length <= lugar ? suceso.empresaId : `${letras.slice(0, lugar - 1).join("")}…`);
}
