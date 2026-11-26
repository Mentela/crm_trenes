import { Link, Outlet, useNavigate, useRouteContext, useRouterState } from "@tanstack/react-router";
import { LogOut, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Boton } from "../componentes/Boton.tsx";
import { useUsuario } from "../sesion/contexto.tsx";
import { nombreDeRoles, type UsuarioWeb } from "../sesion/usuario.ts";
import { ConmutadorDeTema, Marca } from "./Banda.tsx";
import { HoraOficial } from "./HoraOficial.tsx";
import { Navegacion } from "./Navegacion.tsx";
import "./shell.css";

/** Quién está conectado: nombre y rol (la CNRT lee «solo lectura»). */
function QuienSoy({ usuario, className }: { usuario: UsuarioWeb; className: string }) {
  return (
    <p className={className}>
      <span className={`${className}-nombre`}>{usuario.nombre}</span>
      <span className={`${className}-rol`}>{nombreDeRoles(usuario)}</span>
    </p>
  );
}

/** Cierra la sesión en Keycloak; si Keycloak no responde, la cierra en este navegador y va al acceso. */
function BotonSalir() {
  const { sesion } = useRouteContext({ from: "__root__" });
  const navegar = useNavigate();
  const [saliendo, setSaliendo] = useState(false);
  const salir = async () => {
    setSaliendo(true);
    if ((await sesion.salir()) === "local") {
      await navegar({ to: "/acceso", search: { motivo: "salida" }, replace: true });
    }
  };
  return (
    <Boton
      variante="fantasma"
      className="banda__salir"
      icono={<LogOut aria-hidden="true" />}
      cargando={saliendo}
      onClick={() => void salir()}
    >
      <span className="banda__salir-texto">Salir</span>
    </Boton>
  );
}

/**
 * Shell de la aplicación: banda de previ arriba (con la sesión), navegación por módulo a la izquierda (un cajón en
 * el teléfono) y el contenido de la ruta en una columna de informe. Solo se monta con sesión (guarda en rutas.tsx).
 */
export function Shell() {
  const cajon = useRef<HTMLDialogElement>(null);
  const [menuAbierto, setMenuAbierto] = useState(false);
  const ruta = useRouterState({ select: (s) => s.location.pathname });
  const usuario = useUsuario();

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
        <Marca />
        <span className="banda__espacio" />
        <HoraOficial />
        {usuario && <QuienSoy usuario={usuario} className="banda__usuario" />}
        <ConmutadorDeTema />
        <BotonSalir />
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
        {usuario && <QuienSoy usuario={usuario} className="cajon__usuario" />}
        <Navegacion alElegir={cerrarMenu} />
      </dialog>
    </div>
  );
}
