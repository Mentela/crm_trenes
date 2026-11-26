import { ArrowDown, ArrowUp, Check, CornerDownLeft, Search, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  buscarComandos,
  type Comando,
  mensajeSinResultados,
  moverActivo,
  type Opcion,
  opcionesEnOrden,
} from "../comandos/comandos.ts";
import { Boton } from "../componentes/Boton.tsx";

type Props = {
  abierto: boolean;
  /** Se cerró (Esc, clic en el velo, «Cerrar» o al elegir). */
  alCerrar: () => void;
  /** Ya cerrado y con el foco devuelto: el marco navega o ejecuta. */
  alElegir: (comando: Comando) => void;
  comandos: readonly Comando[];
  recientes: readonly string[];
  puedeEscribir: boolean;
};

const TECLAS_DE_RECORRIDO = ["ArrowDown", "ArrowUp", "Home", "End"];

/** La placa de cada opción: el ícono del destino o la acción, o la sigla de la línea. */
function Placa({ comando }: { comando: Comando }) {
  const Icono = comando.icono;
  return (
    <span className="opcion__sigla comandos__placa" aria-hidden="true">
      {Icono ? <Icono /> : comando.sigla}
    </span>
  );
}

/**
 * Menú de comandos global (docs/diseno/layout-panel.md §3, T0-34): un `<dialog>` modal con un buscador (combobox) y la
 * lista agrupada (listbox con grupos y aria-activedescendant). Flechas, Inicio y Fin recorren; Enter o clic eligen;
 * Esc cierra. Al cerrar, el foco vuelve a donde estaba. En el teléfono ocupa toda la pantalla.
 */
export function MenuDeComandos({ abierto, alCerrar, alElegir, comandos, recientes, puedeEscribir }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const previo = useRef<HTMLElement | null>(null);
  const base = useId();
  const [consulta, setConsulta] = useState("");
  const [activa, setActiva] = useState<string | null>(null);

  const secciones = useMemo(
    () => buscarComandos(comandos, consulta, { puedeEscribir, recientes }),
    [comandos, consulta, puedeEscribir, recientes],
  );
  const opciones = useMemo(() => opcionesEnOrden(secciones), [secciones]);
  const claves = useMemo(() => opciones.map((o) => o.clave), [opciones]);
  // Si la activa ya no está (cambió la búsqueda), rige la primera.
  const activaVigente = activa !== null && claves.includes(activa) ? activa : (claves[0] ?? null);
  const hayResultados = opciones.length > 0;
  const idDe = (clave: string) => `${base}-opcion-${claves.indexOf(clave)}`;
  const idLista = `${base}-lista`;

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (abierto && !d.open) {
      previo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConsulta("");
      setActiva(null);
      d.showModal();
      campo.current?.focus();
    } else if (!abierto && d.open) {
      d.close();
    }
  }, [abierto]);

  // La opción activa queda a la vista cuando la lista se desplaza.
  // biome-ignore lint/correctness/useExhaustiveDependencies: idDe se arma de `base` y de las claves, que ya están.
  useEffect(() => {
    if (!abierto || activaVigente === null) return;
    document.getElementById(idDe(activaVigente))?.scrollIntoView?.({ block: "nearest" });
  }, [abierto, activaVigente, claves]);

  /** Devuelve el foco a donde estaba, si todavía existe y nadie lo movió a otro lado (otro diálogo, por ejemplo). */
  const devolverFoco = () => {
    const actual = document.activeElement;
    const libre = actual === null || actual === document.body || dialogo.current?.contains(actual);
    if (libre && previo.current?.isConnected) previo.current.focus();
  };

  const cerrar = () => dialogo.current?.close();

  const elegir = (opcion: Opcion) => {
    // Primero se cierra y vuelve el foco; recién después se navega o se abre otra cosa (la hoja de atajos).
    dialogo.current?.close();
    devolverFoco();
    alElegir(opcion.comando);
  };

  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const opcion = opciones.find((o) => o.clave === activaVigente);
      if (opcion) elegir(opcion);
    } else if (TECLAS_DE_RECORRIDO.includes(e.key) && hayResultados) {
      e.preventDefault();
      setActiva(moverActivo(e.key, claves, activaVigente));
    }
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: el clic en el velo es un atajo; Escape y «Cerrar» cubren el teclado.
    <dialog
      ref={dialogo}
      className="comandos"
      aria-label="Menú de comandos"
      onClose={() => {
        devolverFoco();
        alCerrar();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cerrar();
      }}
    >
      <div className="comandos__buscar">
        <Search aria-hidden="true" className="comandos__lupa" />
        <input
          ref={campo}
          className="comandos__campo"
          type="text"
          role="combobox"
          aria-label="Buscar destinos y acciones"
          aria-autocomplete="list"
          aria-expanded={hayResultados}
          aria-controls={hayResultados ? idLista : undefined}
          aria-activedescendant={activaVigente !== null && hayResultados ? idDe(activaVigente) : undefined}
          placeholder="Buscá módulo, línea o acción…"
          autoComplete="off"
          spellCheck={false}
          value={consulta}
          onChange={(e) => {
            setConsulta(e.target.value);
            setActiva(null);
          }}
          onKeyDown={alTeclear}
        />
        <span className="tecla comandos__esc" aria-hidden="true">
          Esc
        </span>
        <Boton
          variante="fantasma"
          tamano="chico"
          className="comandos__cerrar"
          icono={<X aria-hidden="true" />}
          onClick={cerrar}
        >
          Cerrar
        </Boton>
      </div>

      {hayResultados && (
        // Un clic en la lista no saca el foco del buscador: el teclado sigue en el combobox.
        <div
          id={idLista}
          role="listbox"
          aria-label="Destinos y acciones"
          className="comandos__lista"
          onMouseDown={(e) => e.preventDefault()}
        >
          {secciones.map((s) => (
            // biome-ignore lint/a11y/useSemanticElements: un listbox con grupos (APG) lleva role="group"; un fieldset es de formularios.
            <div key={s.grupo} role="group" aria-labelledby={`${base}-${s.grupo}`} className="comandos__seccion">
              <div role="presentation" id={`${base}-${s.grupo}`} className="comandos__grupo">
                {s.nombre}
              </div>
              {s.opciones.map((o) => {
                const esActiva = o.clave === activaVigente;
                const { comando } = o;
                const clases = [
                  "opcion",
                  "comandos__opcion",
                  esActiva && "opcion--activa",
                  comando.actual && "opcion--elegida",
                ];
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado elige desde el combobox (aria-activedescendant), como pide el patrón.
                  <div
                    key={o.clave}
                    id={idDe(o.clave)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={esActiva}
                    className={clases.filter(Boolean).join(" ")}
                    onClick={() => elegir(o)}
                    onPointerMove={() => {
                      if (!esActiva) setActiva(o.clave);
                    }}
                  >
                    <Placa comando={comando} />
                    <span className="opcion__cuerpo">
                      <span className="opcion__texto">{comando.titulo}</span>
                      {comando.detalle && <span className="opcion__detalle">{comando.detalle}</span>}
                    </span>
                    {comando.actual && (
                      <span className="comandos__actual">
                        <Check aria-hidden="true" />
                        Actual
                      </span>
                    )}
                    {comando.atajo && (
                      <span className="comandos__atajo" aria-hidden="true">
                        {comando.atajo.map((t) => (
                          <kbd className="tecla" key={t}>
                            {t}
                          </kbd>
                        ))}
                      </span>
                    )}
                    <CornerDownLeft aria-hidden="true" className="comandos__enter" />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div className="comandos__vacio" role="status">
        {hayResultados ? null : (
          <>
            <p className="comandos__vacio-titulo">{mensajeSinResultados(consulta)}</p>
            <p className="comandos__vacio-ayuda">
              Probá con el nombre o el código de un módulo (SUC, TRA), una línea o «tema».
            </p>
          </>
        )}
      </div>

      <div className="comandos__pie" aria-hidden="true">
        <span className="comandos__pista">
          <kbd className="tecla">
            <ArrowUp />
          </kbd>
          <kbd className="tecla">
            <ArrowDown />
          </kbd>
          para moverte
        </span>
        <span className="comandos__pista">
          <kbd className="tecla">
            <CornerDownLeft />
          </kbd>
          para elegir
        </span>
        <span className="comandos__pista">
          <kbd className="tecla">Esc</kbd>
          para cerrar
        </span>
      </div>
    </dialog>
  );
}
