// Un servidor que contesta 404 a todo, con el SDK real de por medio (T1-372): lo que ve la API con el endpoint
// equivocado o con un proxy adelante del almacén. No es el 404 de un PDF que falta.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type AlmacenS3, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";

type Cuerpo = [nombre: string, cuerpo: string, tipo: string | undefined];

/** Con qué contesta: el cuerpo decide cómo nombra el SDK el error. Ninguno dice `NoSuchBucket`. */
export const CUERPOS_DEL_404: Cuerpo[] = [
  ["vacío", "", undefined],
  ["con una página HTML", "<html><body>404 Not Found</body></html>", "text/html"],
  ["con un JSON", '{"error":"not found"}', "application/json"],
  ["NoSuchKey", "<Error><Code>NoSuchKey</Code><Message>No existe</Message></Error>", "application/xml"],
];

/** Corre `trabajo` con un almacén cuyo servidor contesta 404 a todas las operaciones. */
export async function conTodoEn404(
  [, cuerpo, tipo]: Cuerpo,
  trabajo: (almacen: AlmacenS3) => Promise<void>,
): Promise<void> {
  const servidor = createServer((pedido, respuesta) => {
    pedido.resume();
    respuesta.writeHead(404, tipo ? { "content-type": tipo } : {}).end(cuerpo);
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  try {
    const { port } = servidor.address() as AddressInfo;
    await trabajo(
      crearAlmacen(
        configuracionDesdeEntorno({
          ARCHIVOS_S3_ENDPOINT: `http://127.0.0.1:${port}`,
          ARCHIVOS_S3_ACCESS_KEY_ID: "prueba",
          ARCHIVOS_S3_SECRET_ACCESS_KEY: "prueba",
          ARCHIVOS_S3_BUCKET: "crm-pruebas-bienes",
          ARCHIVOS_RETENCION_DIAS: "1",
        }),
      ),
    );
  } finally {
    servidor.closeAllConnections();
    await new Promise((cerrado) => servidor.close(cerrado));
  }
}
