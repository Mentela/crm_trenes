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

/** El plazo de la lectura al cerrar (30 s) vence a los 500 ms. Los demás no cambian. */
export function acortarElPlazoAlCerrar() {
  const real = AbortSignal.timeout.bind(AbortSignal);
  return vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => real(ms > 20_000 && ms <= 30_000 ? 500 : ms));
}
