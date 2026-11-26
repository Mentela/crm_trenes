// La ruta a la que se vuelve después de ingresar viaja en la URL (?volver=) y en el estado OIDC: es dato del
// usuario, así que se limpia antes de navegar. Solo se aceptan rutas de este mismo sitio (sin redirección abierta).

import { moduloPorSlug } from "../logica/catalogo.ts";

const ORIGEN_DE_PRUEBA = "http://crm.invalid";

/** La ruta interna (ruta, búsqueda y ancla) o «/» si el valor no es una ruta de este sitio. */
export function rutaDeRetorno(valor: unknown): string {
  if (typeof valor !== "string" || !valor.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(valor, ORIGEN_DE_PRUEBA);
  } catch {
    return "/";
  }
  // «//otro», «/\otro» y variantes con tabuladores el parser las resuelve a otro origen.
  if (url.origin !== ORIGEN_DE_PRUEBA) return "/";
  // «/..//otro», «/.//otro» y «/%2e%2e//otro» quedan en el mismo origen, pero el camino normalizado empieza con «//»:
  // devuelto tal cual, el navegador lo leería como una URL relativa al protocolo, hacia otro sitio.
  if (url.pathname.startsWith("//")) return "/";
  if (url.pathname === "/acceso" || url.pathname.startsWith("/acceso/")) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}

export type Destino = { tipo: "panorama" } | { tipo: "modulo"; nombre: string } | { tipo: "ruta"; ruta: string };

/** A qué pantalla se vuelve, dicho para una persona: el panorama, el nombre del módulo o la ruta tal cual. */
export function destinoDeRetorno(valor: unknown): Destino {
  const ruta = rutaDeRetorno(valor);
  const camino = new URL(ruta, ORIGEN_DE_PRUEBA).pathname;
  if (camino === "/") return { tipo: "panorama" };
  const slug = /^\/modulos\/([^/]+)/.exec(camino)?.[1];
  // Los slugs son ASCII: se comparan tal como vienen en la ruta, sin decodificar.
  const modulo = slug ? moduloPorSlug(slug) : undefined;
  return modulo ? { tipo: "modulo", nombre: modulo.nombre } : { tipo: "ruta", ruta: camino };
}
