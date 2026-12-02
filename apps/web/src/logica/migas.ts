// Migas de la cabecera y ancho del contenido (docs/diseno/layout-panel.md, tarea T0-32). Cada ruta declara en su
// `staticData` el tramo que suma a las migas y el ancho que usa; la shell los lee de las coincidencias de la ruta
// actual (useMatches) con estas funciones puras.

/** De lectura (formularios, informes, expedientes, hasta ~1200 px) o completo (tablas, mapas, tableros). */
export type Ancho = "lectura" | "completo";

/** El tramo que una ruta suma a las migas; una función si depende de los parámetros (el nombre del módulo). */
export type TramoDeMiga = string | ((params: Record<string, string>) => string | undefined);

/**
 * Una página del mismo módulo de la que cuelga la ruta: su ruta completa (con `$parametro`, `/modulos/sucesos/$id`) y
 * su tramo. El router la registra como hermana, así que no aparece entre las coincidencias (T1-160).
 */
export type PaginaAntecesora = { ruta: string; miga: TramoDeMiga };

/** Lo que una ruta declara en `staticData`. */
export type DeclaracionDeRuta = {
  miga?: TramoDeMiga;
  /** Las páginas de las que cuelga, de la más cercana al módulo a la más cercana a esta. */
  antecesoras?: readonly PaginaAntecesora[];
  ancho?: Ancho;
};

/** Una coincidencia de la ruta actual, de la raíz a la hoja. */
export type Coincidencia = {
  pathname: string;
  params: Record<string, string>;
  declaracion: DeclaracionDeRuta;
  /** La ruta no encontró su recurso (un `notFound()` en su `beforeLoad`). */
  noEncontrada?: boolean;
};

export type Miga = { texto: string; href?: string };

/** Sin alcance elegido, la concesión entera. La shell pasa el del selector (T0-33, `textoDeMiga`). */
export const ALCANCE_INICIAL = "Todas las líneas";

export const MIGA_NO_ENCONTRADA = "Página no encontrada";

const normalizar = (ruta: string) => (ruta.length > 1 ? ruta.replace(/\/+$/, "") : ruta);

function textoDeTramo(miga: TramoDeMiga | undefined, params: Record<string, string>): string | undefined {
  return typeof miga === "function" ? miga(params) : miga;
}

/** La dirección de una ruta con sus parámetros puestos; sin alguno de ellos, ninguna (no se enlaza a medias). */
function direccionDeRuta(ruta: string, params: Record<string, string>): string | undefined {
  const tramos = ruta.split("/").map((tramo) => {
    if (!tramo.startsWith("$")) return tramo;
    const valor = params[tramo.slice(1)];
    return valor ? encodeURIComponent(valor) : undefined;
  });
  return tramos.includes(undefined) ? undefined : normalizar(tramos.join("/"));
}

/** Los tramos de las páginas de las que cuelga la coincidencia, con enlace; se omite el que no da texto. */
function tramosAntecesores(c: Coincidencia): Miga[] {
  return (c.declaracion.antecesoras ?? []).flatMap((antecesora) => {
    const texto = textoDeTramo(antecesora.miga, c.params);
    const href = direccionDeRuta(antecesora.ruta, c.params);
    return texto && href ? [{ texto, href }] : [];
  });
}

/** «Alcance › Módulo › Pantalla»: el alcance lleva al panorama y el último tramo es la página actual, sin enlace. */
export function migasDeRuta(coincidencias: readonly Coincidencia[], alcance = ALCANCE_INICIAL): Miga[] {
  const actual = normalizar(coincidencias.at(-1)?.pathname ?? "/");
  const inicio: Miga = actual === "/" ? { texto: alcance } : { texto: alcance, href: "/" };

  if (coincidencias.some((c) => c.noEncontrada)) {
    return [{ texto: alcance, href: "/" }, { texto: MIGA_NO_ENCONTRADA }];
  }

  const migas: Miga[] = [inicio];
  for (const c of coincidencias) {
    const texto = textoDeTramo(c.declaracion.miga, c.params);
    if (!texto) continue;
    const href = normalizar(c.pathname);
    // La portada de un módulo montado (ruta `/` de sus páginas, ADR 0010) comparte camino con el módulo: su tramo
    // reemplaza al del módulo en lugar de repetir la misma dirección.
    if (migas.length > 1 && migas.at(-1)?.href === href) migas.pop();
    // Una página que cuelga de otra del módulo (el expediente, del detalle del suceso) pasa por ella (T1-160).
    migas.push(...tramosAntecesores(c), { texto, href });
  }
  const ultima = migas.at(-1);
  if (ultima) migas[migas.length - 1] = { texto: ultima.texto };
  return migas;
}

/**
 * Recorta por el medio: el primer tramo (el alcance), «…» y los últimos. El último tramo nunca se recorta ni se
 * saltea, aunque el máximo no alcance para nada más.
 */
export function recortarMigas(migas: readonly Miga[], maximo: number): (Miga | "…")[] {
  if (migas.length <= Math.max(maximo, 1)) return [...migas];
  const ultima = migas.at(-1) as Miga;
  if (maximo < 3) return ["…", ultima];
  return [migas[0] as Miga, "…", ...migas.slice(migas.length - (maximo - 2))];
}

/** El ancho que declara la ruta más profunda; sin declaración, el de lectura. */
export function anchoDeRuta(coincidencias: readonly Coincidencia[]): Ancho {
  if (coincidencias.some((c) => c.noEncontrada)) return "lectura";
  for (let i = coincidencias.length - 1; i >= 0; i--) {
    const ancho = coincidencias[i]?.declaracion.ancho;
    if (ancho) return ancho;
  }
  return "lectura";
}

/** En el teléfono las migas se reducen al último tramo con «atrás»: el tramo anterior que tiene enlace. */
export function destinoDeVuelta(migas: readonly Miga[]): Miga | undefined {
  for (let i = migas.length - 2; i >= 0; i--) {
    const miga = migas[i];
    if (miga?.href) return miga;
  }
  return undefined;
}
