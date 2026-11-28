// Aviso inicial con los once datos mínimos (REQ-SUC-001; SO-PE-001 V.1.1.1). Las reglas viven en `onceDatos.ts` (sin
// dependencias de Node, para que la pantalla del aviso nuevo las use igual); acá se lanzan como los 422 de la API.
import { ErrorDeDominio } from "@crm/nucleo";
import { type DatosDelAviso, erroresDelAlta, erroresDeNoAplica, type NoAplica } from "./onceDatos.ts";

export * from "./onceDatos.ts";

/**
 * El alta rechaza un suceso sin hora del suceso, hora de conocimiento, ramal o km (REQ-SUC-001): sin ellos no hay
 * relojes (SO-PE-001 V.1.1.1; contrato 24.3.1) ni ubicación por ramal y km. Lanza un 422 con los campos que faltan.
 */
export function validarAltaDelAviso(datos: DatosDelAviso): void {
  const errores = erroresDelAlta(datos);
  if (errores.length) {
    throw new ErrorDeDominio({
      codigo: "aviso-incompleto",
      titulo: "Al aviso le faltan datos obligatorios",
      detalle: "Un suceso se registra con la hora del suceso, la hora de conocimiento, el ramal y el km",
      errores,
    });
  }
}

/** Valida las marcas «no aplica»: con fundamento, una por dato y nunca para la fecha y hora ni el lugar. */
export function validarNoAplica(noAplica: readonly NoAplica[]): void {
  const errores = erroresDeNoAplica(noAplica);
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "no-aplica-invalido", titulo: "Marca «no aplica» inválida", errores });
  }
}
