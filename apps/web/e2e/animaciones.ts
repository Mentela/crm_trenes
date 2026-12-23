import type { Locator } from "@playwright/test";

/**
 * Espera a que terminen las animaciones de entrada de `region` y de lo que contiene antes de medir (T1-333): el aviso
 * flotante, el cajón del menú y el menú de cuenta entran desplazándose (`translate`), y una medida tomada a mitad de
 * camino dio 43,99 px en CI. Se elige esperar y no emular `reducedMotion: "reduce"` para medir lo que ve quien no
 * pidió menos movimiento. Las animaciones infinitas (giro del botón ocupado, esqueleto) no terminan: no se esperan.
 */
export async function sinAnimaciones(region: Locator) {
  await region.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((animacion) =>
          Number.isFinite(animacion.effect?.getComputedTiming().endTime ?? Number.POSITIVE_INFINITY),
        )
        // Una animación cancelada (el elemento se fue) rechaza `finished`: ya no hay nada que esperar.
        .map((animacion) => animacion.finished.catch(() => undefined)),
    ),
  );
}
