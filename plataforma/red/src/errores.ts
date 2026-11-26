// Errores de la ubicación por ramal y km (patrón de plataforma/nucleo/src/errores.ts). Un ramal inexistente se
// responde con `noEncontrado` de @crm/nucleo.
import { ErrorDeDominio } from "@crm/nucleo";

/** Entrada mal formada: km no finito, coordenada fuera de rango, tramo de largo cero. */
export const ubicacionInvalida = (detalle: string, errores?: { campo: string; mensaje: string }[]) =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle,
    ...(errores ? { errores } : {}),
  });

/** El km existe como número pero cae fuera del eje del ramal (antes de su inicio o después de su final). */
export const kmFueraDelRamal = (ramal: string, km: number) =>
  new ErrorDeDominio({
    codigo: "km-fuera-del-ramal",
    titulo: "El km está fuera del ramal",
    estado: 422,
    detalle: `El km ${km} no cae sobre el eje del ramal ${ramal}`,
  });

/** Técnico 25.2.14.2: sin al menos dos puntos fijos de km conocido no hay cómo pasar de km a coordenadas. */
export const ramalSinCalibrar = (ramal: string) =>
  new ErrorDeDominio({
    codigo: "ramal-sin-calibrar",
    titulo: "El ramal no tiene el eje calibrado",
    estado: 422,
    detalle: `El ramal ${ramal} necesita al menos dos puntos fijos de km conocido`,
  });

/** Puntos fijos que no avanzan siempre en el mismo sentido sobre el eje, o con valores no finitos. */
export const calibracionInvalida = (detalle: string) =>
  new ErrorDeDominio({ codigo: "calibracion-invalida", titulo: "Calibración del eje inválida", estado: 422, detalle });
