// Lo que llega a la API se lee como UTF-8 y nada más (T1-523; REQ-PLA-003; RFC 8259, 8.1; contrato 24.3.3: los registros
// se conservan como se recibieron). El lector de JSON de Fastify convierte los bytes a texto y reemplaza por U+FFFD los
// que no son UTF-8: desde ahí no se distinguen de un U+FFFD escrito a propósito, y `@crm/nucleo` ya no los puede ver. Por
// eso se miran antes, sobre los bytes.
//
// Solo cambia ese paso. El cuerpo lo sigue juntando Fastify, con su tamaño máximo y su `Content-Length`, a partir del
// flujo que dejan los topes; y el texto lo sigue leyendo su lector de JSON, con sus controles de `__proto__` y
// `constructor`. El rechazo sale en el mismo lugar que el 400 de un JSON mal escrito.
import { isUtf8 } from "node:buffer";
import { ErrorDeDominio } from "@crm/nucleo";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { inicioDeLaConsulta } from "./direccion.ts";

const cuerpoNoUtf8 = () =>
  new ErrorDeDominio({
    codigo: "cuerpo-no-utf-8",
    titulo: "El cuerpo no está en UTF-8",
    estado: 400,
    detalle:
      "El cuerpo tiene bytes que no son UTF-8 válido: puede estar en otra codificación (Latin-1, por ejemplo) o cortado. " +
      "No se leyó y no se guardó nada.",
  });

/** El mismo código que el 415 propio de Fastify, con el motivo. */
const otraCodificacion = () =>
  new ErrorDeDominio({
    codigo: "http-415",
    titulo: "Tipo de contenido no soportado",
    estado: 415,
    detalle: "`Content-Type` declara otra codificación: el cuerpo tiene que venir en UTF-8. No se guardó nada.",
  });

const consultaNoUtf8 = () =>
  new ErrorDeDominio({
    codigo: "consulta-no-utf-8",
    titulo: "La consulta de la dirección no está en UTF-8",
    estado: 400,
    detalle: "Lo que sigue al «?» de la dirección tiene un «%» que no forma UTF-8 válido.",
  });

/** Cada `charset` del `Content-Type`, con comillas o sin ellas. Si se repite, tienen que ser todos UTF-8. */
const CHARSET = /;\s*charset\s*=\s*"?([^";]*)/gi;
const declaraOtraCodificacion = (tipo = "") =>
  [...tipo.matchAll(CHARSET)].some(([, charset = ""]) => !/^utf-?8$/i.test(charset.trim()));

/**
 * Pone el lector de JSON de toda la API. Va antes de registrar los módulos, que lo heredan y no pueden poner otro encima:
 * Fastify no los deja arrancar.
 */
export function instalarLectorDeJson(app: FastifyInstance): void {
  // "error" es lo que hace Fastify por omisión con esas claves.
  const leerJson = app.getDefaultJsonParser("error", "error");
  app.addContentTypeParser<Buffer>("application/json", { parseAs: "buffer" }, (request, cuerpo, listo) => {
    if (declaraOtraCodificacion(request.headers["content-type"])) return listo(otraCodificacion());
    if (!isUtf8(cuerpo)) return listo(cuerpoNoUtf8());
    return leerJson(request, cuerpo.toString("utf8"), listo);
  });
}

/**
 * Una consulta con un `%` que no se puede leer como UTF-8 (`%F3`) no se decodifica: Fastify la deja tal cual, y el texto
 * `%F3` se usaría como si alguien lo hubiera escrito. En el camino, Fastify ya responde 400. La consulta empieza donde la
 * corta el enrutador: en el primer «?» o «#».
 */
export function exigirConsultaEnUtf8({ url }: FastifyRequest): void {
  const inicio = inicioDeLaConsulta(url);
  if (inicio === -1) return;
  try {
    decodeURIComponent(url.slice(inicio + 1));
  } catch {
    throw consultaNoUtf8();
  }
}
