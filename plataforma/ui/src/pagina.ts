// Descriptor de página (ADR 0010): lo que un módulo exporta desde `modulos/<m>/src/web/index.ts` para que apps/web
// monte sus pantallas sin que el módulo conozca el router. La web registra cada página bajo la ruta del módulo
// (`/modulos/<slug>`), suma su tramo a las migas, le da el ancho que pide, aplica la guarda de su permiso y carga el
// componente recién cuando se visita.

import type { ComponentType } from "react";
import { puedeEscribir, type UsuarioWeb } from "./sesion/usuario.ts";

/** De lectura (formularios, informes, expedientes, hasta ~1200 px) o completo (tablas, mapas, tableros). */
export type Ancho = "lectura" | "completo";

/** «escribir»: la página crea o cambia datos y la CNRT no la ve (técnico 10.2). «leer»: cualquiera con sesión. */
export type PermisoDePagina = "leer" | "escribir";

export type ParametrosDeRuta = Record<string, string>;

/** La página recibe los parámetros de su ruta (`/$id` → `params.id`); no importa el router. */
export type PropsDePagina = { params: ParametrosDeRuta };

export type DescriptorDePagina = {
  /** Ruta dentro del módulo: `/` es la portada del módulo; `/nuevo`, `/$id`, `/expedientes/$id/plazos`. */
  ruta: string;
  /** El tramo que la página suma a las migas; una función si depende de los parámetros. */
  miga: string | ((params: ParametrosDeRuta) => string | undefined);
  ancho: Ancho;
  permiso: PermisoDePagina;
  /** Carga diferida: `() => import("./Listado.tsx")`, con el componente como export por defecto. */
  componente: () => Promise<{ default: ComponentType<PropsDePagina> }>;
};

const SEGMENTO = String.raw`(?:[a-z0-9]+(?:-[a-z0-9]+)*|\$[a-zA-Z][a-zA-Z0-9]*)`;
const RUTA_DE_PAGINA = new RegExp(`^/(?:${SEGMENTO}(?:/${SEGMENTO})*)?$`);

/**
 * Valida las páginas de un módulo al declararlas, para que un error de declaración se vea al cargar la entrada `web`
 * del módulo y no como una ruta que nunca coincide.
 */
export function definirPaginas(paginas: readonly DescriptorDePagina[]): readonly DescriptorDePagina[] {
  const vistas = new Set<string>();
  for (const pagina of paginas) {
    if (!RUTA_DE_PAGINA.test(pagina.ruta)) {
      throw new Error(
        `ruta "${pagina.ruta}": las rutas de página empiezan con /, son relativas al módulo y usan minúsculas, guiones o $parámetros`,
      );
    }
    if (vistas.has(pagina.ruta)) throw new Error(`la ruta "${pagina.ruta}" está declarada dos veces`);
    vistas.add(pagina.ruta);
    if (typeof pagina.miga === "string" && pagina.miga.trim() === "") {
      throw new Error(`la página "${pagina.ruta}" no tiene tramo de migas`);
    }
  }
  return paginas;
}

/** El tramo de las migas para los parámetros de la ruta actual. */
export function migaDePagina(pagina: DescriptorDePagina, params: ParametrosDeRuta): string | undefined {
  return typeof pagina.miga === "function" ? pagina.miga(params) : pagina.miga;
}

/** El usuario puede ver la página: con sesión y, si es de escritura, con un rol que escribe. */
export function puedeVerPagina(usuario: UsuarioWeb | null, pagina: DescriptorDePagina): boolean {
  if (!usuario) return false;
  return pagina.permiso === "escribir" ? puedeEscribir(usuario) : true;
}
