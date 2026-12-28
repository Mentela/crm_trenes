/**
 * Dónde empieza la consulta en la dirección de un pedido, o -1 si no trae. El enrutador de Fastify la corta en el primer
 * «?» o «#» (T1-523): quien mire solo el «?» toma como camino lo que la ruta lee como consulta.
 */
export const inicioDeLaConsulta = (url: string) => url.search(/[?#]/);

/** La dirección sin la consulta, que puede traer tokens o datos personales. */
export function sinConsulta(url: string): string {
  const inicio = inicioDeLaConsulta(url);
  return inicio === -1 ? url : url.slice(0, inicio);
}
