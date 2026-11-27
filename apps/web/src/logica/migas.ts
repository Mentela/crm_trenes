// Migas de la cabecera y ancho del contenido (docs/diseno/layout-panel.md, tarea T0-32). Cada ruta declara en su
// `staticData` el tramo que suma a las migas y el ancho que usa; la shell los lee de las coincidencias de la ruta
// actual (useMatches) con estas funciones puras.

/** De lectura (formularios, informes, expedientes, hasta ~1200 px) o completo (tablas, mapas, tableros). */
export type Ancho = "lectura" | "completo";

/** Lo que una ruta declara en `staticData`. */
export type DeclaracionDeRuta = {
  /** El tramo que la ruta suma a las migas; una función si depende de los parámetros (el nombre del módulo). */
  miga?: string | ((params: Record<string, string>) => string | undefined);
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

function textoDeMiga(c: Coincidencia): string | undefined {
  const { miga } = c.declaracion;
  return typeof miga === "function" ? miga(c.params) : miga;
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
    const texto = textoDeMiga(c);
    if (!texto) continue;
    const href = normalizar(c.pathname);
    // La portada de un módulo montado (ruta `/` de sus páginas, ADR 0010) comparte camino con el módulo: su tramo
    // reemplaza al del módulo en lugar de repetir la misma dirección.
    if (migas.length > 1 && migas.at(-1)?.href === href) migas.pop();
    migas.push({ texto, href });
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
