/**
 * El servidor de una dirección, con su usuario, su clave y su puerto: con esquema (RFC 9112, 3.2.2), siempre; si empieza
 * con «//», solo cuando lleva una «@» (RFC 3986, 3.2.1), porque sin ella no hay clave que sacar y puede ser un camino.
 */
const SERVIDOR = /^(?:[a-z][a-z0-9+.-]*:\/\/|\/\/[^/?#@]*@)[^/?#]*/i;

/**
 * Solo el camino de la dirección de un pedido, sin decodificarlo. La consulta puede llevar el nombre de una persona
 * (Ley 25.326, art. 4), y la auditoría no se puede corregir (contrato 24.3.3). Corta donde corta el enrutador de
 * Fastify: en el primer «?» o «#». No lanza: una dirección ilegible no frena el rechazo ni la auditoría.
 */
export function soloElCamino(direccion: string): string {
  const desdeElCamino = direccion.replace(SERVIDOR, "");
  const fin = desdeElCamino.search(/[?#]/);
  return (fin === -1 ? desdeElCamino : desdeElCamino.slice(0, fin)) || "/";
}
