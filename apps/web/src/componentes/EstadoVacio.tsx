import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import "./estados.css";

type Props = {
  titulo: string;
  /** Qué va a aparecer acá y cómo llegar a eso. */
  children?: ReactNode;
  /** La acción sugerida: un Boton o un enlace con clasesDeBoton(). */
  accion?: ReactNode;
  icono?: ReactNode;
  /** Nivel del título dentro de la página (por defecto h3, dentro de un panel). */
  nivel?: 2 | 3;
};

/** Un estado vacío que enseña: dice qué va a haber acá y ofrece el primer paso. */
export function EstadoVacio({ titulo, children, accion, icono, nivel = 3 }: Props) {
  const Titulo = nivel === 2 ? "h2" : "h3";
  return (
    <div className="estado estado--vacio">
      <span className="estado__icono" aria-hidden="true">
        {icono ?? <Inbox />}
      </span>
      <Titulo className="estado__titulo">{titulo}</Titulo>
      {children && <p className="estado__texto">{children}</p>}
      {accion && <div className="estado__accion">{accion}</div>}
    </div>
  );
}
