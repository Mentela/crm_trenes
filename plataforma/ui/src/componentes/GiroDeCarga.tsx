import { LoaderCircle } from "lucide-react";
import "./boton.css";

/**
 * El ícono que gira mientras un botón envía (decorativo; queda quieto con `prefers-reduced-motion`). Es el mismo que
 * dibuja `Boton cargando`.
 */
export function GiroDeCarga() {
  return <LoaderCircle aria-hidden="true" className="boton__giro" />;
}
