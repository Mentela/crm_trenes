import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import "./campo.css";

type Props = {
  /** El id que el control nombra en su `aria-describedby`, para que el error se anuncie con él. */
  id: string;
  /** Qué está mal y cómo corregirlo. */
  children: ReactNode;
};

/**
 * El pie de error de un campo: el mensaje con el ícono de alerta (decorativo, el texto es lo que se lee), para no
 * depender solo del color (WCAG 1.4.1) y nombrar el error en texto (3.3.1). Es el mismo que dibuja `Campo`.
 */
export function PieDeError({ id, children }: Props) {
  return (
    <p className="campo__error" id={id}>
      <CircleAlert aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
