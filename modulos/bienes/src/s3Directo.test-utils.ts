// Escrituras directas en el S3 de prueba, salteando `subir` del almacén (T1-206): lo que puede hacer alguien con
// credenciales del bucket (Notas de T1-205, «Límites conocidos»). Un objeto con otro contenido, con un metadato
// `sha256` falso o ausente, con otro tipo o con otra retención (T1-285), y una marca de borrado (`DeleteObject` sin `VersionId`). El módulo no depende del SDK de
// S3 (solo de `@crm/archivos`), así que los pedidos se firman acá con SigV4, contra el MinIO real (ADR 0006).
import { createHash, createHmac } from "node:crypto";

export type S3Directo = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  region?: string;
};

const sha256 = (datos: Uint8Array | string) => createHash("sha256").update(datos).digest("hex");
const hmac = (clave: Uint8Array | string, datos: string) => createHmac("sha256", clave).update(datos).digest();
const codificar = (segmento: string) =>
  encodeURIComponent(segmento).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

async function pedir(
  s3: S3Directo,
  metodo: "PUT" | "DELETE",
  clave: string,
  cuerpo: Uint8Array = new Uint8Array(),
  cabeceras: Record<string, string> = {},
): Promise<Response> {
  const url = new URL(s3.endpoint);
  const ruta = `/${s3.bucket}/${clave.split("/").map(codificar).join("/")}`;
  const region = s3.region ?? "us-east-1";
  const ahora = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const dia = ahora.slice(0, 8);
  const todas: Record<string, string> = {
    ...Object.fromEntries(Object.entries(cabeceras).map(([k, v]) => [k.toLowerCase(), v])),
    host: url.host,
    "x-amz-content-sha256": sha256(cuerpo),
    "x-amz-date": ahora,
  };
  const nombres = Object.keys(todas).sort();
  const canonica = [
    metodo,
    ruta,
    "",
    ...nombres.map((n) => `${n}:${String(todas[n]).trim()}`),
    "",
    nombres.join(";"),
    todas["x-amz-content-sha256"],
  ].join("\n");
  const alcance = `${dia}/${region}/s3/aws4_request`;
  const aFirmar = ["AWS4-HMAC-SHA256", ahora, alcance, sha256(canonica)].join("\n");
  const firma = createHmac(
    "sha256",
    hmac(hmac(hmac(hmac(`AWS4${s3.secretAccessKey}`, dia), region), "s3"), "aws4_request"),
  )
    .update(aFirmar)
    .digest("hex");
  const { host: _, ...sinHost } = todas;
  return fetch(`${url.origin}${ruta}`, {
    method: metodo,
    headers: {
      ...sinHost,
      authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${alcance}, SignedHeaders=${nombres.join(";")}, Signature=${firma}`,
    },
    ...(metodo === "PUT" ? { body: Buffer.from(cuerpo) } : {}),
  });
}

/**
 * Escribe `contenido` en `clave` sin pasar por `subir`: con el metadato `sha256` que se le pase (o sin él) y, con
 * `bloqueo`, con esa retención (T1-285; sin él, la versión queda sin retención: el bucket no tiene una por omisión).
 * Devuelve la versión que dio S3.
 */
export async function escribirDirecto(
  s3: S3Directo,
  clave: string,
  contenido: Uint8Array,
  opciones: { tipo?: string; sha256?: string; bloqueo?: { modo: "COMPLIANCE" | "GOVERNANCE"; hasta: Date } } = {},
): Promise<string> {
  const { bloqueo } = opciones;
  const respuesta = await pedir(s3, "PUT", clave, contenido, {
    "content-type": opciones.tipo ?? "image/jpeg",
    "content-md5": createHash("md5").update(contenido).digest("base64"),
    ...(opciones.sha256 === undefined ? {} : { "x-amz-meta-sha256": opciones.sha256 }),
    ...(bloqueo
      ? {
          "x-amz-object-lock-mode": bloqueo.modo,
          // S3 guarda la fecha al segundo.
          "x-amz-object-lock-retain-until-date": bloqueo.hasta.toISOString().replace(/\.\d{3}Z$/, "Z"),
        }
      : {}),
  });
  if (!respuesta.ok) throw new Error(`PUT directo de ${clave}: ${respuesta.status} ${await respuesta.text()}`);
  return respuesta.headers.get("x-amz-version-id") ?? "";
}

/** `DeleteObject` sin `VersionId`: deja una marca de borrado sobre la clave (la versión bloqueada sigue). */
export async function marcarBorrado(s3: S3Directo, clave: string): Promise<void> {
  const respuesta = await pedir(s3, "DELETE", clave);
  if (!respuesta.ok) throw new Error(`DELETE directo de ${clave}: ${respuesta.status} ${await respuesta.text()}`);
}
