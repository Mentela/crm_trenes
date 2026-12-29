// Un almacén que dice el largo de un archivo, manda un pedazo y no sigue (T1-565). Con un servidor HTTP local, porque MinIO
// no deja demorar la lectura.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { vi } from "vitest";

/** `url(largo)`: la de un archivo que declara ese largo y nunca se termina de bajar. */
export async function servirSinTerminar() {
  const servidor = createServer((pedido, respuesta) => {
    respuesta.writeHead(200, { "content-length": String(pedido.url).slice(1) });
    respuesta.write("%PDF");
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  return {
    url: (largo: number) => `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/${largo}`,
    cerrar: async () => {
      servidor.closeAllConnections();
      await new Promise((listo) => servidor.close(listo));
    },
  };
}

/**
 * Aborta apenas llega la respuesta de `url`, con sus cabeceras y antes del cuerpo: el corte cae siempre con la lectura
 * empezada, sin esperar un tiempo. Devuelve si se leyó y cómo dejar `fetch` como estaba.
 */
export function cortarAlEmpezarALeer(url: string) {
  const real = globalThis.fetch;
  const apagado = new AbortController();
  const espia = vi.spyOn(globalThis, "fetch").mockImplementation(async (...pedido) => {
    const respuesta = await real(...pedido);
    if (String(pedido[0]) === url) apagado.abort();
    return respuesta;
  });
  return { senal: apagado.signal, restaurar: () => espia.mockRestore() };
}

/** El plazo de la lectura al cerrar (30 s) vence a los 500 ms. Los demás no cambian. */
export function acortarElPlazoAlCerrar() {
  const real = AbortSignal.timeout.bind(AbortSignal);
  return vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => real(ms > 20_000 && ms <= 30_000 ? 500 : ms));
}
