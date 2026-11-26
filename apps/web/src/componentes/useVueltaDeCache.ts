import { useEffect, useRef } from "react";

/**
 * Avisa cuando el navegador restaura la página de su caché (bfcache), por ejemplo al volver con «atrás» desde
 * Keycloak: la página vuelve tal como quedó, con los botones que estaban ocupados. Quien lo usa los libera acá.
 * Una carga normal (`persisted: false`) no avisa.
 */
export function useVueltaDeCache(alVolver: () => void): void {
  // La última función, sin volver a suscribirse en cada render.
  const actual = useRef(alVolver);
  actual.current = alVolver;
  useEffect(() => {
    const alMostrar = (evento: PageTransitionEvent) => {
      if (evento.persisted) actual.current();
    };
    window.addEventListener("pageshow", alMostrar);
    return () => window.removeEventListener("pageshow", alMostrar);
  }, []);
}
