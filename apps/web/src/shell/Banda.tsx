import "./banda.css";

/** Logo de previ y nombre del sistema, en la banda de las pantallas sin sesión (sin enlace: no hay a dónde ir). */
export function Marca() {
  return (
    <span className="banda__marca">
      {/* El alto lo fija la banda (tokens); el ancho sale de la proporción del SVG. */}
      <img className="banda__logo" src="/marca/previ-blanco.svg" alt="previ" />
      <img className="banda__isologo" src="/marca/previ-isologo-blanco.svg" alt="previ" />
      <span className="banda__filete" aria-hidden="true" />
      <span className="banda__titulo">
        <b>CRM ferroviario</b>
        <span className="banda__lineas">Belgrano · San Martín · Urquiza</span>
      </span>
    </span>
  );
}
