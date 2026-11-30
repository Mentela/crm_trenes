import { Boton, puedeEscribir, textoDeMiga, useAlcance, useUsuario } from "@crm/ui";
import { Link, Outlet, useMatches, useNavigate, useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { type Comando, sumarReciente } from "../comandos/comandos.ts";
import { comandosDelMarco, esDestinoDelMarco } from "../comandos/marco.ts";
import { guardarRecientes, recientesGuardados } from "../comandos/recientes.ts";
import { comandosRegistrados, useVersionDelRegistro } from "../comandos/registro.ts";
import { moduloDeCamino } from "../logica/catalogo.ts";
import { anchoDeRuta, type Coincidencia, migasDeRuta } from "../logica/migas.ts";
import { textoDelPie } from "../logica/pie.ts";
import { EstadoDeConexion } from "../pwa/avisos.tsx";
import { colaDeLaWeb } from "../pwa/cola.ts";
import { AvisoDeRolNoHabilitado } from "../sesion/AvisoDeRolNoHabilitado.tsx";
import { HojaDeAtajos } from "./Ayuda.tsx";
import { Cabecera } from "./Cabecera.tsx";
import { Lateral } from "./Lateral.tsx";
import {
  esAtajoDeAyuda,
  esAtajoDeComandos,
  esAtajoDeLateral,
  guardarLateral,
  lateralColapsadaGuardada,
  teclaDeComando,
} from "./lateral.ts";
import { MenuDeComandos } from "./MenuDeComandos.tsx";
import { AlcanceConLaRed } from "./ramales.tsx";
import { useTema } from "./tema.ts";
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
 * Los comandos del menú para la pantalla actual: los del marco (destinos, alcance permitido, tema, atajos y la acción
 * de escritura del módulo en pantalla) y los que registraron los módulos.
 */
function useComandos(ruta: string, atajos: RefObject<HTMLDialogElement | null>): Comando[] {
  const { opciones, actual, elegir } = useAlcance();
  // El comando de tema cambia entre Claro y Oscuro a partir del que rige; Sistema se elige en el menú de cuenta.
  const { tema, elegir: cambiarTema } = useTema();
  const version = useVersionDelRegistro();
  // Del camino y no del parámetro `$slug`: las páginas de un módulo montado (modulos.ts) no lo tienen.
  const moduloActual = moduloDeCamino(ruta)?.slug ?? null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` cambia cuando un módulo registra o quita comandos.
  return useMemo(
    () => [
      ...comandosDelMarco({
        opcionesDeAlcance: opciones,
        alcanceActual: actual?.clave ?? null,
        elegirAlcance: elegir,
        tema,
        cambiarTema,
        abrirAtajos: () => atajos.current?.showModal(),
        moduloActual,
      }),
      ...comandosRegistrados({ ruta }),
    ],
    [opciones, actual, elegir, tema, cambiarTema, moduloActual, ruta, version, atajos],
  );
}

/**
 * Los últimos destinos visitados (Ir a), por usuario y recordados en este navegador. Cada visita a un destino lo sube
 * al primer lugar; el destino en pantalla no se ofrece como reciente.
 */
function useRecientes(ruta: string): string[] {
  const usuarioId = useUsuario()?.id ?? null;
  const [porUsuario, setPorUsuario] = useState<Record<string, string[]>>({});
  const guardados = useMemo(() => (usuarioId ? recientesGuardados(usuarioId) : []), [usuarioId]);
  const recientes = (usuarioId && porUsuario[usuarioId]) || guardados;

  useEffect(() => {
    if (!usuarioId || !esDestinoDelMarco(ruta)) return;
    setPorUsuario((antes) => {
      const lista = sumarReciente(antes[usuarioId] ?? recientesGuardados(usuarioId), ruta);
      guardarRecientes(usuarioId, lista);
      return { ...antes, [usuarioId]: lista };
    });
  }, [usuarioId, ruta]);

  return useMemo(() => recientes.filter((r) => r !== ruta), [recientes, ruta]);
}

/**
 * Marco tipo panel (docs/diseno/layout-panel.md): barra lateral a todo el alto con la identidad de previ, colapsable
 * a una columna de íconos (⌘B / Ctrl+B, recordada en el navegador); cabecera fina con migas, búsqueda y hora
 * oficial; contenido de lectura o completo según la ruta. En el teléfono la barra abre como panel (`<dialog>`).
 * Solo se monta con sesión (guarda en rutas.tsx). El alcance elegido (línea › ramal) vive en `ProveedorAlcance`, con
 * los ramales de la red como catálogo (`AlcanceConLaRed`, ADR 0014): lo
 * leen el selector de la barra, las migas y las rutas. El menú de comandos (⌘K / Ctrl+K o «Buscar…») ofrece los
 * destinos, el alcance y las acciones del marco más las que registren los módulos (comandos/registro.ts).
 */
export function Shell() {
  return (
    <AlcanceConLaRed>
      <Marco />
    </AlcanceConLaRed>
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
  const comandos = useComandos(ruta, atajos);
  const [comandosAbierto, setComandosAbierto] = useState(false);
  const recientes = useRecientes(ruta);
  const usuario = useUsuario();
  const navegar = useNavigate();

  useEffect(() => guardarLateral(colapsada), [colapsada]);

  // Cambiar de ruta (también con atrás/adelante) cierra el panel del teléfono.
  // biome-ignore lint/correctness/useExhaustiveDependencies: el efecto se dispara justamente por la ruta.
  useEffect(() => {
    cajon.current?.close();
  }, [ruta]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (esAtajoDeComandos(e)) {
        // También le gana a la búsqueda del navegador (Ctrl+K en Chrome y Firefox). Con el menú abierto, lo cierra.
        e.preventDefault();
        atajos.current?.close();
        setComandosAbierto((a) => !a);
      } else if (esAtajoDeLateral(e)) {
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
  const elegirComando = (comando: Comando) => {
    if (comando.destino) void navegar({ to: comando.destino });
    comando.ejecutar?.();
  };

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
        <Cabecera
          migas={migas}
          tecla={tecla}
          menuAbierto={menuAbierto}
          alAbrirMenu={abrirMenu}
          comandosAbierto={comandosAbierto}
          alAbrirComandos={() => setComandosAbierto(true)}
        />
        <AvisoDeRolNoHabilitado />
        <EstadoDeConexion cola={colaDeLaWeb} />
        <main id="contenido" className="marco__contenido" data-ancho={ancho} tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="pie">
          <span>{textoDelPie(import.meta.env.DEV)}</span>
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
      <MenuDeComandos
        abierto={comandosAbierto}
        alCerrar={() => setComandosAbierto(false)}
        alElegir={elegirComando}
        comandos={comandos}
        recientes={recientes}
        puedeEscribir={puedeEscribir(usuario)}
      />
    </div>
  );
}
