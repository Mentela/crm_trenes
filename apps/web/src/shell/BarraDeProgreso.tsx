import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import "./progreso.css";

/**
 * Una navegación que tarda menos que esto no muestra la barra: un destello en cada clic distrae más de lo que avisa.
 * Las rutas que hoy resuelven al instante no la muestran nunca.
 */
export const RETARDO_DE_PROGRESO = 150;

/** Lo que la barra tarda en llenarse y desaparecer cuando la navegación termina (el --dur-media de tokens.css). */
export const CIERRE_DE_PROGRESO = 220;

type Fase = "oculta" | "cargando" | "terminando";

/**
 * Barra fina de progreso arriba de todo (T0-35, docs/diseno/layout-panel.md §3) mientras dura una navegación que
 * tarda: aparece si sigue pendiente después del retardo, avanza rápido al principio y cada vez más lento (no sabe
 * cuánto falta, y no lo finge), y al terminar se llena y se desvanece. Con `prefers-reduced-motion` queda quieta y
 * se va sin transición (shell.css).
 */
export function BarraDeProgreso({ pendiente }: { pendiente: boolean }) {
  const [fase, setFase] = useState<Fase>("oculta");

  useEffect(() => {
    if (pendiente) {
      const reloj = window.setTimeout(() => setFase("cargando"), RETARDO_DE_PROGRESO);
      return () => window.clearTimeout(reloj);
    }
    setFase((antes) => (antes === "cargando" ? "terminando" : "oculta"));
  }, [pendiente]);

  useEffect(() => {
    if (fase !== "terminando") return;
    const reloj = window.setTimeout(() => setFase("oculta"), CIERRE_DE_PROGRESO);
    return () => window.clearTimeout(reloj);
  }, [fase]);

  if (fase === "oculta") return null;
  return (
    <div className={`progreso progreso--${fase}`} role="progressbar" aria-label="Cargando la página">
      <span className="progreso__barra" />
    </div>
  );
}

/** La barra conectada al router: pendiente mientras el router resuelve la próxima ruta (código, guardas, datos). */
export function ProgresoDeNavegacion() {
  const pendiente = useRouterState({ select: (s) => s.status === "pending" });
  return <BarraDeProgreso pendiente={pendiente} />;
}
