import { Boton, useUsuario } from "@crm/ui";
import { Link, useNavigate, useRouteContext } from "@tanstack/react-router";
import { CircleHelp, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { puedeCerrarSesion } from "../pwa/cierre.ts";
import { MenuDeCuenta } from "./MenuDeCuenta.tsx";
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

/**
 * El menú de cuenta con el usuario del login. «Cerrar sesión» cierra la sesión en Keycloak; si Keycloak no responde,
 * la cierra en este navegador y va al acceso con «cierre-incompleto»: el acceso único puede seguir abierto, así que
 * nunca se confirma una salida que no ocurrió.
 */
function Cuenta({ colapsada, alAbrirAyuda }: { colapsada: boolean; alAbrirAyuda: () => void }) {
  const usuario = useUsuario();
  const { sesion } = useRouteContext({ from: "__root__" });
  const navegar = useNavigate();
  if (!usuario) return null;
  const salir = async () => {
    // Con envíos sin conexión pendientes, pregunta antes (T1-57): si no confirma, la sesión sigue abierta.
    if (!(await puedeCerrarSesion(usuario))) return;
    if ((await sesion.salir()) === "local") {
      await navegar({ to: "/acceso", search: { motivo: "cierre-incompleto" }, replace: true });
    }
  };
  return <MenuDeCuenta usuario={usuario} colapsada={colapsada} alAbrirAtajos={alAbrirAyuda} alSalir={salir} />;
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
 * ayuda, el botón de colapsar y el menú de cuenta (con el tema y «Cerrar sesión», T0-35). Se usa en la barra de
 * escritorio y en el panel del teléfono.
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
        <Cuenta colapsada={colapsada} alAbrirAyuda={alAbrirAyuda} />
      </div>
    </div>
  );
}
