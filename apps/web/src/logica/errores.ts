// El 403 `rol-reservado-no-habilitado` (contrato en plataforma/ui/SPEC.md, T1-113) visto desde las consultas propias
// de la shell (api.ts). Ese 403 ya lo avisa la franja de asignación de roles (T1-109, AvisoDeRolNoHabilitado): las
// pantallas de apps/web no suman su propio aviso de error para ese pedido (T1-138, un solo mensaje por problema).

import { ErrorDeApi } from "@crm/ui";

/** La API respondió 403 `rol-reservado-no-habilitado`: sigue siendo un `ErrorDeApi` 403 para quien no lo distinga. */
export class ErrorDeRolNoHabilitado extends ErrorDeApi {
  constructor(mensaje: string) {
    super(403, mensaje);
    this.name = "ErrorDeRolNoHabilitado";
  }
}

/** El error es ese 403: el aviso lo da la franja de la shell, no la pantalla que hizo el pedido. */
export function esRolNoHabilitado(error: unknown): error is ErrorDeRolNoHabilitado {
  return error instanceof ErrorDeRolNoHabilitado;
}

/** Un error con el `codigo` del problem+json (RFC 9457): dos respuestas con el mismo estado pueden decir cosas distintas. */
export class ErrorConCodigo extends ErrorDeApi {
  constructor(
    estado: number,
    readonly codigo: string | null,
    mensaje: string,
  ) {
    super(estado, mensaje);
    this.name = "ErrorConCodigo";
  }
}
