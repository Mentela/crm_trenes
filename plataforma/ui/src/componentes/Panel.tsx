import { type ReactNode, useId } from "react";
import "./panel.css";

type Props = {
  titulo: string;
  /** Contexto corto junto al título (una cuenta, la fuente). */
  detalle?: ReactNode;
  /** Acción del panel, a la derecha del título. */
  accion?: ReactNode;
  /** Sin relleno interno: para tablas y listas de renglones que llegan hasta el borde. */
  alRas?: boolean;
  children: ReactNode;
};

/** Panel blanco sobre el fondo mate. Un panel dentro de otro se aplana en una sección con filete. */
export function Panel({ titulo, detalle, accion, alRas = false, children }: Props) {
  const idTitulo = useId();
  return (
    <section className="panel" aria-labelledby={idTitulo}>
      <header className="panel__cabeza">
        <h2 className="panel__titulo" id={idTitulo}>
          {titulo}
        </h2>
        {detalle && <span className="panel__detalle">{detalle}</span>}
        {accion && <div className="panel__accion">{accion}</div>}
      </header>
      <div className={alRas ? "panel__cuerpo panel__cuerpo--al-ras" : "panel__cuerpo"}>{children}</div>
    </section>
  );
}
