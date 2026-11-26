import { Moon } from "lucide-react";
import { Boton, type TamanoBoton } from "../componentes/Boton.tsx";
import { useTema } from "./tema.ts";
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

type PropsDelConmutador = {
  className?: string;
  /** Clase del texto «Tema oscuro»: en la barra lateral es un rótulo (tooltip); en la banda, texto visible. */
  claseDelTexto?: string;
  tamano?: TamanoBoton;
};

/** Conmutador del tema nocturno: la elección queda en este navegador. */
export function ConmutadorDeTema({
  className = "banda__tema",
  claseDelTexto = "banda__tema-texto",
  tamano,
}: PropsDelConmutador) {
  const [tema, setTema] = useTema();
  return (
    <Boton
      variante="fantasma"
      tamano={tamano}
      className={className}
      icono={<Moon aria-hidden="true" />}
      aria-pressed={tema === "oscuro"}
      onClick={() => setTema(tema === "oscuro" ? "claro" : "oscuro")}
    >
      <span className={claseDelTexto}>Tema oscuro</span>
    </Boton>
  );
}
