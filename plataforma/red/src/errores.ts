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

/** El ramal existe pero a esa fecha no tiene eje georreferenciado: solo se puede ubicar por km (ADR 0009 §1). */
export const ramalSinEje = (ramal: string, fecha: string) =>
  new ErrorDeDominio({
    codigo: "ramal-sin-eje",
    titulo: "El ramal no tiene eje georreferenciado",
    estado: 422,
    detalle: `El ramal ${ramal} no tiene eje vigente al ${fecha}: se ubica solo por km`,
  });

/**
 * Una versión nueva tiene que empezar después de la última (y una baja, después del inicio de la versión que cierra):
 * la historia de la red no se reescribe (REQ-RED-033).
 */
export const vigenciaSuperpuesta = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "vigencia-superpuesta",
    titulo: "La vigencia se superpone con otra versión",
    estado: 409,
    detalle,
  });

/** Una corrección que pisa lo guardado dice por qué: el motivo queda en la auditoría con el valor anterior. */
export const motivoObligatorio = () =>
  new ErrorDeDominio({
    codigo: "motivo-obligatorio",
    titulo: "Falta el motivo de la corrección",
    estado: 422,
    detalle: "La corrección necesita el motivo",
    errores: [{ campo: "motivo", mensaje: "Indicá por qué se corrige" }],
  });
