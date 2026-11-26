// Errores de dominio y su forma pública (RFC 9457, application/problem+json).
// Patrón canónico: el dominio lanza ErrorDeDominio con un código estable; la capa HTTP lo
// convierte con aProblema(). Nada que no sea ErrorDeDominio sale con su mensaje al cliente.

export type Problema = {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  codigo: string;
  traceId?: string;
  errores?: { campo: string; mensaje: string }[];
};

const BASE_TIPOS = "https://crm-ferroviario.ar/problemas/";

export class ErrorDeDominio extends Error {
  readonly codigo: string;
  readonly estado: number;
  readonly titulo: string;
  readonly errores: { campo: string; mensaje: string }[] | undefined;

  constructor(opciones: {
    codigo: string;
    titulo: string;
    estado?: number;
    detalle?: string;
    errores?: { campo: string; mensaje: string }[];
  }) {
    super(opciones.detalle ?? opciones.titulo);
    this.name = "ErrorDeDominio";
    this.codigo = opciones.codigo;
    this.titulo = opciones.titulo;
    this.estado = opciones.estado ?? 422;
    this.errores = opciones.errores;
  }
}

/**
 * Un recurso que existe pero pertenece a otra empresa, línea o ramal se responde con `noEncontrado`,
 * nunca con `prohibido`: así no se confirma que el id existe en otro cliente (contrato 7.2.10.2).
 * `prohibido` es para acciones no permitidas sobre recursos que el usuario sí puede ver.
 */
export const noEncontrado = (recurso: string, id: string) =>
  new ErrorDeDominio({ codigo: "no-encontrado", titulo: `${recurso} no encontrado`, estado: 404, detalle: id });

export const prohibido = (detalle = "No tenés permiso para esta acción") =>
  new ErrorDeDominio({ codigo: "prohibido", titulo: "Acción no permitida", estado: 403, detalle });

export const conflicto = (detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo: "El recurso cambió o ya existe", estado: 409, detalle });

/** Convierte cualquier error en un problema público. Los errores inesperados no filtran su mensaje. */
export function aProblema(error: unknown, contexto: { instance?: string; traceId?: string } = {}): Problema {
  if (error instanceof ErrorDeDominio) {
    return {
      type: `${BASE_TIPOS}${error.codigo}`,
      title: error.titulo,
      status: error.estado,
      detail: error.message,
      codigo: error.codigo,
      ...(error.errores ? { errores: error.errores } : {}),
      ...contexto,
    };
  }
  return {
    type: `${BASE_TIPOS}error-interno`,
    title: "Error interno",
    status: 500,
    detail: "Ocurrió un error inesperado. Ya quedó registrado.",
    codigo: "error-interno",
    ...contexto,
  };
}
