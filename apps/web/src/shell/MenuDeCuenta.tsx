import { ChevronsUpDown, Keyboard, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { type FocusEvent, type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { useVueltaDeCache } from "../componentes/useVueltaDeCache.ts";
import { iniciales, nombreDeRoles, type UsuarioWeb } from "../sesion/usuario.ts";
import { PREFERENCIAS_DE_TEMA, type PreferenciaDeTema, useTema } from "./tema.ts";

const TEMA: Record<PreferenciaDeTema, { texto: string; icono: ReactNode }> = {
  claro: { texto: "Claro", icono: <Sun aria-hidden="true" /> },
  oscuro: { texto: "Oscuro", icono: <Moon aria-hidden="true" /> },
  sistema: { texto: "Sistema", icono: <Monitor aria-hidden="true" /> },
};

/** Los ítems del menú, en orden: el tema, los atajos y «Cerrar sesión». */
const itemsDe = (menu: HTMLElement | null) => [...(menu?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])];

/** El ítem al que se mueve el foco con cada tecla (recorrido lineal y circular, como pide el patrón menu). */
export function itemDestino(tecla: string, cantidad: number, actual: number): number | null {
  if (cantidad === 0) return null;
  const ultimo = cantidad - 1;
  switch (tecla) {
    case "ArrowDown":
    case "ArrowRight":
      return actual >= ultimo ? 0 : actual + 1;
    case "ArrowUp":
    case "ArrowLeft":
      return actual <= 0 ? ultimo : actual - 1;
    case "Home":
      return 0;
    case "End":
      return ultimo;
    default:
      return null;
  }
}

type Props = {
  usuario: UsuarioWeb;
  /** Barra colapsada: el botón queda en el avatar y el menú abre a la derecha. */
  colapsada: boolean;
  /** Abre la hoja de atajos (la misma que «Ayuda» y «?»). */
  alAbrirAtajos: () => void;
  /** Cierra la sesión; mientras tanto, «Cerrar sesión» queda ocupado. */
  alSalir: () => Promise<void>;
};

/**
 * Menú de cuenta al pie de la barra lateral (T0-35, docs/diseno/layout-panel.md §3): un botón con el avatar, el
 * nombre y el rol que abre un menú (patrón menu de ARIA) con quién es (nombre, rol y empresa del login), el tema
 * (Claro, Oscuro o Sistema, como `menuitemradio`), la hoja de atajos y «Cerrar sesión». Flechas, Inicio y Fin
 * recorren; Enter o Espacio eligen; Esc cierra y devuelve el foco al botón; Tab o un clic afuera cierran sin moverlo.
 * Elegir un tema no cierra el menú: se ve el cambio y se puede seguir probando.
 */
export function MenuDeCuenta({ usuario, colapsada, alAbrirAtajos, alSalir }: Props) {
  const base = useId();
  const { preferencia, elegir } = useTema();
  const [abierto, setAbierto] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const idMenu = `${base}-menu`;
  const rol = nombreDeRoles(usuario);

  // Volver con «atrás» desde Keycloak restaura la página de la caché con «Cerrando sesión…»: se libera.
  useVueltaDeCache(() => setSaliendo(false));

  // Al abrir, el foco va al tema elegido (lo que más se cambia) o, si no, al primer ítem.
  useLayoutEffect(() => {
    if (!abierto) return;
    const elegido = menu.current?.querySelector<HTMLElement>("[role='menuitemradio'][aria-checked='true']");
    (elegido ?? itemsDe(menu.current)[0])?.focus();
  }, [abierto]);

  const cerrar = (devolverFoco: boolean) => {
    setAbierto(false);
    if (devolverFoco) boton.current?.focus();
  };

  const alTeclearEnBoton = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!abierto && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setAbierto(true);
    }
  };

  const alTeclearEnMenu = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      // También evita que Esc cierre el panel del teléfono que contiene al menú.
      e.preventDefault();
      e.stopPropagation();
      cerrar(true);
      return;
    }
    if (e.key === "Tab") {
      setAbierto(false);
      return;
    }
    const lista = itemsDe(menu.current);
    const destino = itemDestino(e.key, lista.length, lista.indexOf(document.activeElement as HTMLElement));
    if (destino !== null) {
      e.preventDefault();
      lista[destino]?.focus();
    }
  };

  // El foco salió del menú y del botón (clic afuera): se cierra sin moverlo.
  const alPerderFoco = (e: FocusEvent) => {
    if (abierto && !raiz.current?.contains(e.relatedTarget as Node | null)) setAbierto(false);
  };

  // Salir desmonta la barra (vuelve al acceso); si Keycloak no responde y la página sigue, el ítem se libera.
  const salir = async () => {
    setSaliendo(true);
    try {
      await alSalir();
    } finally {
      setSaliendo(false);
    }
  };

  return (
    <div ref={raiz} className={colapsada ? "cuenta cuenta--colapsada" : "cuenta"}>
      <button
        ref={boton}
        type="button"
        className="cuenta__boton"
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? idMenu : undefined}
        onClick={() => (abierto ? cerrar(false) : setAbierto(true))}
        onKeyDown={alTeclearEnBoton}
        onBlur={alPerderFoco}
      >
        <span className="oculto-visual">Cuenta: </span>
        <span className="cuenta__avatar" aria-hidden="true">
          {iniciales(usuario.nombre)}
        </span>
        <span className="cuenta__texto">
          <span className="cuenta__nombre">{usuario.nombre}</span>
          <span className="cuenta__rol">{rol}</span>
        </span>
        <ChevronsUpDown aria-hidden="true" className="cuenta__flecha" />
      </button>

      {abierto && (
        <div className="menu-cuenta" data-usa-escape="">
          <div className="menu-cuenta__quien">
            <span className="menu-cuenta__avatar" aria-hidden="true">
              {iniciales(usuario.nombre)}
            </span>
            <div className="menu-cuenta__datos">
              <p className="menu-cuenta__nombre">{usuario.nombre}</p>
              <p className="menu-cuenta__rol">{rol}</p>
              <p className="menu-cuenta__empresa">
                {usuario.empresa ? (
                  <>
                    Empresa <span className="mono">{usuario.empresa}</span>
                  </>
                ) : (
                  "Sin empresa asignada"
                )}
              </p>
            </div>
          </div>

          <div
            ref={menu}
            id={idMenu}
            role="menu"
            aria-label="Cuenta"
            className="menu-cuenta__menu"
            onKeyDown={alTeclearEnMenu}
            onBlur={alPerderFoco}
          >
            <fieldset className="menu-cuenta__tema">
              <legend className="menu-cuenta__rotulo">Tema</legend>
              <div className="menu-cuenta__temas">
                {PREFERENCIAS_DE_TEMA.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="menuitemradio"
                    tabIndex={-1}
                    aria-checked={p === preferencia}
                    className="menu-cuenta__opcion-tema"
                    onClick={() => elegir(p)}
                  >
                    {TEMA[p].icono}
                    {TEMA[p].texto}
                  </button>
                ))}
              </div>
            </fieldset>
            <hr className="menu-cuenta__filete" />
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-keyshortcuts="?"
              className="menu-cuenta__item"
              onClick={() => {
                // El foco vuelve al botón antes de abrir la hoja: al cerrarla, el diálogo lo devuelve ahí.
                cerrar(true);
                alAbrirAtajos();
              }}
            >
              <Keyboard aria-hidden="true" />
              <span className="menu-cuenta__item-texto">Atajos de teclado</span>
              <span className="tecla" aria-hidden="true">
                ?
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-busy={saliendo || undefined}
              aria-disabled={saliendo || undefined}
              className="menu-cuenta__item menu-cuenta__item--salir"
              onClick={() => {
                if (!saliendo) void salir();
              }}
            >
              <LogOut aria-hidden="true" />
              <span className="menu-cuenta__item-texto">{saliendo ? "Cerrando sesión…" : "Cerrar sesión"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
