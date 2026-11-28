// Separación de funciones en el acceso abierto (contrato 7.2.1.1 y 7.2.3.4; neutralidad frente a los operadores
// vinculados). El alta de un operador, el cambio de su marca de vinculación, aprobar o rechazar una solicitud y
// registrar un convenio son actos del concesionario frente a un operador: los hace un usuario con rol `concesionario`
// de otra empresa que la del operador. Si el operador es la propia concesionaria (inscripta en el RNOF, circular 4,
// modificación 1), la empresa es la misma por definición: el control pasa a ser de dos personas, y resuelve un usuario
// concesionario distinto de quien cargó la solicitud o el alta. Regla de conflicto de interés: la valida una persona
// en la PR de T1-59.
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";

export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

const prohibido = (codigo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo: "Acción no permitida", estado: 403, detalle });

/**
 * Lanza 403 si el usuario no puede resolver frente a ese operador. `cargadoPor` es el actor que cargó la solicitud o
 * el alta (`usuario:<id>`), o `null` cuando el acto es el alta misma. Devuelve si el operador es la concesionaria.
 */
export function exigirSeparacionDeFunciones(entrada: {
  usuario: Usuario;
  operadorEmpresaId: string;
  empresaConcesionaria: string;
  cargadoPor: string | null;
}): { esLaConcesionaria: boolean } {
  const { usuario, operadorEmpresaId, empresaConcesionaria, cargadoPor } = entrada;
  if (!usuario.roles.includes("concesionario")) {
    throw prohibido("prohibido", "Solo el concesionario resuelve sobre los operadores y sus solicitudes");
  }
  const esLaConcesionaria = operadorEmpresaId === empresaConcesionaria;
  if (usuario.empresa === operadorEmpresaId && !esLaConcesionaria) {
    throw prohibido("conflicto-de-interes", "Un usuario de la empresa del operador no resuelve sobre lo suyo");
  }
  if (esLaConcesionaria && cargadoPor !== null && cargadoPor === actorDe(usuario)) {
    throw prohibido(
      "misma-persona",
      "La concesionaria es el operador: resuelve otro usuario del concesionario, no quien lo cargó",
    );
  }
  return { esLaConcesionaria };
}
