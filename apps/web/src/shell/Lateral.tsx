import { Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { CircleHelp, LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState } from "react";
import { Boton } from "../componentes/Boton.tsx";
import { useUsuario } from "../sesion/contexto.tsx";
import { iniciales, nombreDeRoles } from "../sesion/usuario.ts";
import { ConmutadorDeTema } from "./Banda.tsx";
import { Navegacion } from "./Navegacion.tsx";
import { SelectorDeAlcance } from "./SelectorDeAlcance.tsx";

/** Identidad de previ arriba de la barra: isologo blanco sobre la baldosa azul noche, sin recolorear. */
function Identidad({ alElegir }: { alElegir?: () => void }) {
  return (
    <Link to="/" className="identidad" onClick={alElegir}>
      <span className="identidad__baldosa">
        {/* El alto lo fija el token de la baldosa; el ancho sale de la proporción del SVG. */}
        <img className="identidad__isologo" src="/marca/previ-isologo-blanco.svg" alt="previ" />
      </span>
      <span className="identidad__texto">
        <b className="identidad__nombre">CRM ferroviario</b>
        <span className="identidad__lineas">Belgrano · San Martín · Urquiza</span>
      </span>
    </Link>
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
      tamano="chico"
      className="lateral__icono"
      icono={<LogOut aria-hidden="true" />}
      cargando={saliendo}
      onClick={() => void salir()}
    >
      <span className="rotulo">Salir</span>
    </Boton>
  );
}

/** Quién está conectado (avatar con iniciales, nombre y rol) y «Salir». El menú de cuenta llega con T0-35. */
function Cuenta() {
  const usuario = useUsuario();
  return (
    <div className="cuenta">
      {usuario && (
        <p className="cuenta__quien">
          <span className="cuenta__avatar" aria-hidden="true">
            {iniciales(usuario.nombre)}
          </span>
          <span className="cuenta__texto">
            <span className="cuenta__nombre">{usuario.nombre}</span>
            <span className="cuenta__rol">{nombreDeRoles(usuario)}</span>
          </span>
        </p>
      )}
      <BotonSalir />
    </div>
  );
}

type Props = {
  colapsada: boolean;
  /** La tecla de comando que se muestra (⌘ o Ctrl). */
  tecla: string;
  /** Alterna la barra; sin esto no hay botón de colapsar (el panel del teléfono no se colapsa). */
  alAlternar?: () => void;
  alAbrirAyuda: () => void;
  /** Se llama al elegir un destino: el panel del teléfono se cierra. */
  alElegir?: () => void;
};

/**
 * Contenido de la barra lateral: identidad, alcance, navegación por área (con su propio desplazamiento) y el pie con
 * ayuda, cuenta y el botón de colapsar. Se usa en la barra de escritorio y en el panel del teléfono.
 */
export function Lateral({ colapsada, tecla, alAlternar, alAbrirAyuda, alElegir }: Props) {
  return (
    <div className={colapsada ? "lateral lateral--colapsada" : "lateral"}>
      <div className="lateral__cabeza">
        <Identidad alElegir={alElegir} />
        <SelectorDeAlcance colapsada={colapsada} />
      </div>
      <div className="lateral__desplazable">
        <Navegacion alElegir={alElegir} />
      </div>
      <div className="lateral__pie">
        <div className="lateral__acciones">
          <Boton
            variante="fantasma"
            tamano="chico"
            className="lateral__ayuda"
            icono={<CircleHelp aria-hidden="true" />}
            aria-haspopup="dialog"
            aria-keyshortcuts="?"
            onClick={alAbrirAyuda}
          >
            <span className="lateral__ayuda-texto">Ayuda</span>
            <span className="tecla" aria-hidden="true">
              ?
            </span>
          </Boton>
          <ConmutadorDeTema tamano="chico" className="lateral__icono lateral__tema" claseDelTexto="rotulo" />
          {alAlternar && (
            <Boton
              variante="fantasma"
              tamano="chico"
              className="lateral__icono lateral__colapsar"
              icono={colapsada ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
              aria-expanded={!colapsada}
              aria-controls="barra-lateral"
              aria-keyshortcuts="Control+B Meta+B"
              onClick={alAlternar}
            >
              <span className="rotulo">
                {colapsada ? "Expandir barra lateral" : "Contraer barra lateral"}
                <span className="tecla tecla--rotulo" aria-hidden="true">
                  {tecla} B
                </span>
              </span>
            </Boton>
          )}
        </div>
        <Cuenta />
      </div>
    </div>
  );
}
