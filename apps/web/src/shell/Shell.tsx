import { Link, Outlet, useMatches, useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { textoDeMiga } from "../alcance/alcance.ts";
import { ProveedorAlcance, useAlcance } from "../alcance/contexto.tsx";
import { Boton } from "../componentes/Boton.tsx";
import { anchoDeRuta, type Coincidencia, migasDeRuta } from "../logica/migas.ts";
import { HojaDeAtajos } from "./Ayuda.tsx";
import { Cabecera } from "./Cabecera.tsx";
import { Lateral } from "./Lateral.tsx";
import {
  esAtajoDeAyuda,
  esAtajoDeLateral,
  guardarLateral,
  lateralColapsadaGuardada,
  teclaDeComando,
} from "./lateral.ts";
import "./shell.css";

/** Las coincidencias de la ruta actual con lo que cada una declara (tramo de migas y ancho, en `staticData`). */
function useCoincidencias(): Coincidencia[] {
  return useMatches({
    select: (coincidencias) =>
      coincidencias.map((c) => ({
        pathname: c.pathname,
        params: c.params as Record<string, string>,
        declaracion: c.staticData,
        noEncontrada: c.status === "notFound",
      })),
  });
}

/**
 * Marco tipo panel (docs/diseno/layout-panel.md): barra lateral a todo el alto con la identidad de previ, colapsable
 * a una columna de íconos (⌘B / Ctrl+B, recordada en el navegador); cabecera fina con migas, búsqueda y hora
 * oficial; contenido de lectura o completo según la ruta. En el teléfono la barra abre como panel (`<dialog>`).
 * Solo se monta con sesión (guarda en rutas.tsx). El alcance elegido (línea › ramal) vive en `ProveedorAlcance`: lo
 * leen el selector de la barra, las migas y las rutas.
 */
export function Shell() {
  return (
    <ProveedorAlcance>
      <Marco />
    </ProveedorAlcance>
  );
}

function Marco() {
  const cajon = useRef<HTMLDialogElement>(null);
  const atajos = useRef<HTMLDialogElement>(null);
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [colapsada, setColapsada] = useState(lateralColapsadaGuardada);
  const ruta = useRouterState({ select: (s) => s.location.pathname });
  const coincidencias = useCoincidencias();
  const alcance = textoDeMiga(useAlcance().actual);
  const migas = useMemo(() => migasDeRuta(coincidencias, alcance), [coincidencias, alcance]);
  const ancho = anchoDeRuta(coincidencias);
  const tecla = useMemo(() => teclaDeComando(navigator.platform || navigator.userAgent), []);

  useEffect(() => guardarLateral(colapsada), [colapsada]);

  // Cambiar de ruta (también con atrás/adelante) cierra el panel del teléfono.
  // biome-ignore lint/correctness/useExhaustiveDependencies: el efecto se dispara justamente por la ruta.
  useEffect(() => {
    cajon.current?.close();
  }, [ruta]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (esAtajoDeLateral(e)) {
        e.preventDefault();
        setColapsada((c) => !c);
      } else if (esAtajoDeAyuda(e, e.target) && !atajos.current?.open) {
        e.preventDefault();
        atajos.current?.showModal();
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, []);

  const abrirMenu = () => {
    cajon.current?.showModal();
    setMenuAbierto(true);
  };
  const cerrarMenu = () => cajon.current?.close();
  const abrirAtajos = () => atajos.current?.showModal();

  return (
    <div className={colapsada ? "marco marco--colapsada" : "marco"}>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>

      <aside id="barra-lateral" className="marco__lateral" aria-label="Barra lateral">
        <Lateral
          colapsada={colapsada}
          tecla={tecla}
          alAlternar={() => setColapsada((c) => !c)}
          alAbrirAyuda={abrirAtajos}
        />
      </aside>

      <div className="marco__columna" data-ancho={ancho}>
        <Cabecera migas={migas} tecla={tecla} menuAbierto={menuAbierto} alAbrirMenu={abrirMenu} />
        <main id="contenido" className="marco__contenido" data-ancho={ancho} tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="pie">
          <span>CRM ferroviario · en construcción, etapa 0</span>
          <Link to="/sistema-de-diseno" className="pie__enlace">
            Sistema de diseño
          </Link>
        </footer>
      </div>

      {/* biome-ignore lint/a11y/useKeyWithClickEvents: el clic en el velo es un atajo; Escape y «Cerrar» cubren el teclado. */}
      <dialog
        ref={cajon}
        className="cajon"
        aria-label="Menú"
        onClose={() => setMenuAbierto(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) cerrarMenu();
        }}
      >
        <div className="cajon__cabeza">
          <span className="cajon__titulo">Menú</span>
          <Boton variante="fantasma" tamano="chico" icono={<X aria-hidden="true" />} onClick={cerrarMenu}>
            Cerrar
          </Boton>
        </div>
        <Lateral
          colapsada={false}
          tecla={tecla}
          alElegir={cerrarMenu}
          alAbrirAyuda={() => {
            cerrarMenu();
            abrirAtajos();
          }}
        />
      </dialog>

      <HojaDeAtajos tecla={tecla} ref={atajos} />
    </div>
  );
}
