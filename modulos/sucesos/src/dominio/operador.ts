// Si en el suceso hubo un tren de un operador ferroviario (T1-405; REQ-SUC-012 y REQ-SUC-028). La única regla: la usan
// lo que exige el expediente para presentarse y para cerrar el suceso (`requisitosDelExpediente`) y la situación de la
// investigación (`investigacionDelSuceso`). Sin dependencias: también llega a la pantalla.

export type DatosDelOperador = {
  /** Lo que dice el expediente: involucra un tren de un operador ferroviario (no de operación propia). */
  conOperador: boolean;
  /** El suceso está vinculado a un convenio de pasajeros (anexo 4 de los PBCP): el tren era de ese operador. */
  conConvenio?: boolean;
};

/** Técnico 8.3.6: hubo operador si lo dice el expediente o si el suceso está vinculado a un convenio de pasajeros. */
export const huboOperador = (s: DatosDelOperador): boolean => s.conOperador || s.conConvenio === true;
