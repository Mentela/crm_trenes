import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Menu, Search } from "lucide-react";
import { Boton } from "../componentes/Boton.tsx";
import { destinoDeVuelta, type Miga, recortarMigas } from "../logica/migas.ts";
import { HoraOficial } from "./HoraOficial.tsx";

/** Tramos que entran en la cabecera antes de recortar por el medio. */
const MAXIMO_DE_MIGAS = 4;

/** «Alcance › Módulo › Pantalla»: los tramos intermedios se acortan con «…»; el último, nunca. */
export function Migas({ migas }: { migas: readonly Miga[] }) {
  return (
    <nav className="migas" aria-label="Ruta de navegación">
      <ol className="migas__lista">
        {recortarMigas(migas, MAXIMO_DE_MIGAS).map((tramo, i) => (
          <li className="migas__tramo" key={tramo === "…" ? "recorte" : `${i}-${tramo.texto}`}>
            {i > 0 && <ChevronRight aria-hidden="true" className="migas__separador" />}
            {tramo === "…" ? (
              <span className="migas__recorte">…</span>
            ) : tramo.href ? (
              <Link to={tramo.href} className="migas__enlace">
                {tramo.texto}
              </Link>
            ) : (
              <span className="migas__actual" aria-current="page">
                {tramo.texto}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

type Props = {
  migas: readonly Miga[];
  tecla: string;
  menuAbierto: boolean;
  alAbrirMenu: () => void;
  comandosAbierto: boolean;
  alAbrirComandos: () => void;
};

/**
 * Cabecera fina sobre el contenido (no sobre la barra): migas a la izquierda; a la derecha, el disparador del menú de
 * comandos y la hora oficial. En el teléfono: menú, título de la página con «atrás» y la búsqueda como ícono.
 */
export function Cabecera({ migas, tecla, menuAbierto, alAbrirMenu, comandosAbierto, alAbrirComandos }: Props) {
  const vuelta = destinoDeVuelta(migas);
  const titulo = migas.at(-1)?.texto;
  return (
    <header className="cabecera">
      <Boton
        variante="fantasma"
        className="cabecera__menu"
        icono={<Menu aria-hidden="true" />}
        aria-haspopup="dialog"
        aria-expanded={menuAbierto}
        onClick={alAbrirMenu}
      >
        <span className="oculto-visual">Menú</span>
      </Boton>
      {vuelta?.href && (
        <Link to={vuelta.href} className="cabecera__vuelta" aria-label={`Volver a ${vuelta.texto}`}>
          <ChevronLeft aria-hidden="true" />
        </Link>
      )}
      <p className="cabecera__titulo">{titulo}</p>
      <Migas migas={migas} />
      <span className="cabecera__espacio" />
      <button
        type="button"
        className="buscar"
        aria-haspopup="dialog"
        aria-expanded={comandosAbierto}
        aria-keyshortcuts="Control+K Meta+K"
        onClick={alAbrirComandos}
      >
        <Search aria-hidden="true" className="buscar__icono" />
        <span className="buscar__texto">Buscar…</span>
        <span className="tecla" aria-hidden="true">
          {tecla} K
        </span>
      </button>
      <HoraOficial />
    </header>
  );
}
