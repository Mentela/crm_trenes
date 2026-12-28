/** El esquema y el servidor (con usuario, clave y puerto) de una dirección absoluta (RFC 9112, 3.2.2). */
const ESQUEMA_Y_SERVIDOR = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i;

/**
 * Solo el camino de la dirección de un pedido, sin decodificarlo. La consulta puede llevar el nombre de una persona
 * (Ley 25.326, art. 4), y la auditoría no se puede corregir (contrato 24.3.3). Corta donde corta el enrutador de
 * Fastify: en el primer «?» o «#». No lanza: una dirección ilegible no frena el rechazo ni la auditoría.
 */
export function soloElCamino(direccion: string): string {
  const desdeElCamino = direccion.replace(ESQUEMA_Y_SERVIDOR, "");
  const fin = desdeElCamino.search(/[?#]/);
  return (fin === -1 ? desdeElCamino : desdeElCamino.slice(0, fin)) || "/";
}
