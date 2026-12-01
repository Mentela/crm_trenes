// Historial de auditoría del expediente que se entrega a la JST u otra autoridad (técnico 8.4.2; contrato 7.6.4.2;
// REQ-SUC-017). Sale cada registro de la cadena con su huella, para que quien recibe pueda contrastarlo con la cadena
// publicada. De lo reservado (Ley 25.326) la auditoría guarda solo ids; igual, por si un registro viejo trajera algo
// más, de un recurso reservado o de un dato marcado `reservado: true` solo salen los ids, las horas y los campos que
// no identifican a nadie: nunca un valor, ni una huella (una huella de un dato corto se revierte probando valores).
// Un registro recortado sale marcado `depurado: true`: su huella ya no se recalcula desde lo exportado.

export type RegistroDelHistorial = {
  secuencia: number;
  registradoEn: string;
  actor: string;
  accion: string;
  recurso: string;
  antes: unknown;
  despues: unknown;
  huellaAnterior: string;
  huella: string;
  depurado?: true;
};

/** Recursos cuyo registro es todo reservado: personas del suceso, pedidos de informe /06 y descargos /07. */
const RECURSOS_RESERVADOS = /^sucesos\.(persona|pedido-de-informe|descargo)\//;

/** Lo que sale de un dato reservado: ids, horas, quién actuó y los campos que no identifican a nadie. */
const CAMPO_PERMITIDO =
  /^(id|[a-z][A-Za-z]*Id|rol|tipo|reservado|estado|version|vence|motivo|autoridad|[a-z][A-Za-z]*(En|Por))$/;

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

/** El valor sin lo que no sale de un dato reservado; `null` si no hay que tocarlo. */
function depurar(valor: unknown, recursoReservado: boolean): Record<string, unknown> | null {
  if (!esObjeto(valor)) return null;
  if (!recursoReservado && valor.reservado !== true) return null;
  const permitido = Object.fromEntries(
    Object.entries(valor).filter(([campo, v]) => CAMPO_PERMITIDO.test(campo) && !esObjeto(v) && !Array.isArray(v)),
  );
  return Object.keys(permitido).length === Object.keys(valor).length ? null : permitido;
}

/** El historial tal como se exporta: lo reservado, recortado a sus ids; lo demás, sin cambios. */
export function historialExportable(registros: readonly RegistroDelHistorial[]): RegistroDelHistorial[] {
  return registros.map((registro) => {
    const reservado = RECURSOS_RESERVADOS.test(registro.recurso);
    const antes = depurar(registro.antes, reservado);
    const despues = depurar(registro.despues, reservado);
    if (!antes && !despues) return registro;
    return {
      ...registro,
      ...(antes ? { antes } : {}),
      ...(despues ? { despues } : {}),
      depurado: true,
    };
  });
}
