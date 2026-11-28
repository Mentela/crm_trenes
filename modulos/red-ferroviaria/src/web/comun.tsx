// Piezas que comparten las pantallas de la red: el encabezado de informe y el mensaje de un error de la API. Usan los
// componentes y los tokens de @crm/ui. El encabezado repite la estructura y las clases del de la web (`encabezado`),
// que estila el shell.
import { ErrorDeApi } from "@crm/ui";
import { type ReactNode, useEffect } from "react";
import "./red.css";

type PropsDeEncabezado = {
  titulo: string;
  /** La frase de estado: los datos clave en negrita. */
  bajada: ReactNode;
  extra?: ReactNode;
};

/** Encabezado de informe: título, bajada y, a la derecha, la acción de la página. */
export function Encabezado({ titulo, bajada, extra }: PropsDeEncabezado) {
  useEffect(() => {
    document.title = `${titulo} · CRM ferroviario`;
  }, [titulo]);
  return (
    <header className="encabezado">
      <div className="encabezado__texto">
        <h1 className="encabezado__titulo">{titulo}</h1>
        <p className="encabezado__bajada">{bajada}</p>
      </div>
      {extra && <div className="encabezado__extra">{extra}</div>}
    </header>
  );
}

/** Lo que se dice de un error al pedir datos: el mensaje de la API o uno genérico. */
export const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los datos. Probá de nuevo.";
