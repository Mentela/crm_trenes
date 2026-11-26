import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Menu, Moon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Boton } from "../componentes/Boton.tsx";
import { HoraOficial } from "./HoraOficial.tsx";
import { Navegacion } from "./Navegacion.tsx";
import "./shell.css";
import { aplicarTema, type Tema, temaGuardado } from "./tema.ts";

/**
 * Shell de la aplicación: banda de previ arriba, navegación por módulo a la izquierda (un cajón en el
 * teléfono) y el contenido de la ruta en una columna de informe.
 */
export function Shell() {
  const cajon = useRef<HTMLDialogElement>(null);
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [tema, setTema] = useState<Tema>(temaGuardado);
  const ruta = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => aplicarTema(tema), [tema]);

  // Cambiar de ruta (también con atrás/adelante) cierra el menú del teléfono.
  // biome-ignore lint/correctness/useExhaustiveDependencies: el efecto se dispara justamente por la ruta.
  useEffect(() => {
    cajon.current?.close();
  }, [ruta]);

  const abrirMenu = () => {
    cajon.current?.showModal();
    setMenuAbierto(true);
  };
  const cerrarMenu = () => cajon.current?.close();

  return (
    <div className="shell">
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>

      <header className="banda">
        <Boton
          variante="fantasma"
          className="banda__menu"
          icono={<Menu aria-hidden="true" />}
          aria-haspopup="dialog"
          aria-expanded={menuAbierto}
          onClick={abrirMenu}
        >
          Módulos
        </Boton>
        <Link to="/" className="banda__marca">
          {/* El alto lo fija la banda (tokens); el ancho sale de la proporción del SVG. */}
          <img className="banda__logo" src="/marca/previ-blanco.svg" alt="previ" />
          <img className="banda__isologo" src="/marca/previ-isologo-blanco.svg" alt="previ" />
          <span className="banda__filete" aria-hidden="true" />
          <span className="banda__titulo">
            <b>CRM ferroviario</b>
            <span className="banda__lineas">Belgrano · San Martín · Urquiza</span>
          </span>
        </Link>
        <span className="banda__espacio" />
        <HoraOficial />
        <Boton
          variante="fantasma"
          className="banda__tema"
          icono={<Moon aria-hidden="true" />}
          aria-pressed={tema === "oscuro"}
          onClick={() => setTema(tema === "oscuro" ? "claro" : "oscuro")}
        >
          <span className="banda__tema-texto">Tema oscuro</span>
        </Boton>
      </header>

      <div className="shell__cuerpo">
        <aside className="shell__lateral">
          <Navegacion />
        </aside>
        <div className="shell__columna">
          <main id="contenido" className="shell__contenido" tabIndex={-1}>
            <Outlet />
          </main>
          <footer className="pie">
            <span>CRM ferroviario · en construcción, etapa 0</span>
            <Link to="/sistema-de-diseno" className="pie__enlace">
              Sistema de diseño
            </Link>
          </footer>
        </div>
      </div>

      {/* biome-ignore lint/a11y/useKeyWithClickEvents: el clic en el velo es un atajo; Escape y «Cerrar» cubren el teclado. */}
      <dialog
        ref={cajon}
        className="cajon"
        aria-label="Módulos"
        onClose={() => setMenuAbierto(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) cerrarMenu();
        }}
      >
        <div className="cajon__cabeza">
          <span className="cajon__titulo">Módulos</span>
          <Boton variante="fantasma" tamano="chico" icono={<X aria-hidden="true" />} onClick={cerrarMenu}>
            Cerrar
          </Boton>
        </div>
        <Navegacion alElegir={cerrarMenu} />
      </dialog>
    </div>
  );
}
