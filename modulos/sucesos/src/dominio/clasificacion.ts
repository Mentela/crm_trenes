// Clasificación del suceso (REQ-SUC-002): las reglas viven en `reglasDeClasificacion.ts` (sin dependencias de Node,
// para que la pantalla del aviso nuevo las use igual); acá se lanzan como el 422 de la API.
import { ErrorDeDominio } from "@crm/nucleo";
import { type Clasificacion, type EntradaDeClasificacion, revisarClasificacion } from "./reglasDeClasificacion.ts";

export * from "./reglasDeClasificacion.ts";

/**
 * Valida la clasificación y dice a qué registro va. Lanza un ErrorDeDominio 422 con todos los problemas juntos.
 */
export function validarClasificacion(entrada: EntradaDeClasificacion): Clasificacion {
  const { errores, clasificacion } = revisarClasificacion(entrada);
  if (!clasificacion) {
    throw new ErrorDeDominio({
      codigo: "clasificacion-invalida",
      titulo: "La clasificación del suceso no es válida",
      errores,
    });
  }
  return clasificacion;
}
