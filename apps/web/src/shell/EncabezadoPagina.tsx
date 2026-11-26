import { type ReactNode, useEffect } from "react";

/** Título de la pestaña del navegador: «Página · CRM ferroviario». */
export function useTitulo(titulo: string) {
  useEffect(() => {
    document.title = `${titulo} · CRM ferroviario`;
  }, [titulo]);
}

type Props = {
  titulo: string;
  /** La frase de estado bajo el título: los datos clave en negrita. */
  bajada?: ReactNode;
  /** Insignias o acciones de la página, a la derecha (abajo en el teléfono). */
  extra?: ReactNode;
  /**
   * Pestañas del módulo (enlaces; el actual con aria-current="page"). Quedan pegadas bajo la cabecera al hacer
   * scroll. Ninguna pantalla las usa todavía: llegan con los módulos que tienen varias secciones.
   */
  pestanas?: ReactNode;
};

/** Encabezado de informe: título, frase de estado, acciones a la derecha y cierre con doble filete. */
export function EncabezadoPagina({ titulo, bajada, extra, pestanas }: Props) {
  useTitulo(titulo);
  return (
    <>
      <header className="encabezado">
        <div className="encabezado__texto">
          <h1 className="encabezado__titulo">{titulo}</h1>
          {bajada && <p className="encabezado__bajada">{bajada}</p>}
        </div>
        {extra && <div className="encabezado__extra">{extra}</div>}
      </header>
      {pestanas && (
        <nav className="pestanas" aria-label={`Secciones de ${titulo}`}>
          {pestanas}
        </nav>
      )}
    </>
  );
}
