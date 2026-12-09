/**
 * Volver a pedir el archivo del dibujo del mapa (T1-169). El navegador guarda en su mapa de módulos el `import()` que
 * falló: pedir de nuevo la misma URL devuelve el mismo error sin ir a la red. Para reintentar de verdad hay que pedir
 * otra URL: la del archivo que falló, con un parámetro de reintento.
 *
 * El empaquetador resuelve `import("./DibujoDelMapa.tsx")` al nombre del chunk con su hash, que el código no conoce;
 * Chromium y Firefox lo dicen en el error («Failed to fetch dynamically imported module: <url>»). Safari no: en ese
 * caso no hay URL nueva y la pantalla ofrece recargar la página.
 */

/** Una URL absoluta dentro de un mensaje de error, hasta el primer espacio o comilla. */
const URL_EN_EL_MENSAJE = /https?:\/\/[^\s"'`<>]+/g;

/** Solo se vuelve a pedir un módulo de JavaScript (no una hoja de estilos ni otra cosa que nombre el error). */
const ES_UN_MODULO = /\.(?:m?js|jsx|tsx?)$/;

/**
 * La URL con que reintentar, o `null` si el error no dice qué archivo falló. Solo vale una URL de los orígenes dados
 * (el de la página y el de los chunks): nunca se importa algo de afuera porque lo diga un mensaje.
 */
export function urlParaReintentar(error: unknown, intento: number, origenes: readonly string[]): string | null {
  // El error del navegador puede llegar envuelto en otro (con `cause`): se mira la cadena, con un tope.
  let actual: unknown = error;
  for (let nivel = 0; nivel < 5 && actual instanceof Error; nivel++, actual = actual.cause) {
    for (const [texto] of actual.message.matchAll(URL_EN_EL_MENSAJE)) {
      let url: URL;
      try {
        url = new URL(texto);
      } catch {
        continue;
      }
      if (!origenes.includes(url.origin) || !ES_UN_MODULO.test(url.pathname)) continue;
      url.searchParams.set("reintento", String(intento));
      return url.href;
    }
  }
  return null;
}
