import { Boton, coincide, type OpcionDeAlcance, useAlcance, useAlcancePermitido } from "@crm/ui";
import { Check, ChevronsUpDown, Lock, RotateCw, Search } from "lucide-react";
import { type FocusEvent, type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { avisoDeRamales, opcionesALaVista } from "../logica/ramales.ts";
import { useReintentoDeRamales } from "./ramales.tsx";

type Props = {
  /** Barra colapsada: el botón queda en la sigla de la línea y el popover abre a la derecha. */
  colapsada: boolean;
};

/** La opción a la que se mueve el activo con cada tecla, dentro de las visibles. */
function destino(tecla: string, visibles: readonly OpcionDeAlcance[], activa: string | null): string | null {
  const i = visibles.findIndex((o) => o.clave === activa);
  const ultima = visibles.length - 1;
  const indice: Record<string, number> = {
    ArrowDown: i < 0 ? 0 : Math.min(i + 1, ultima),
    ArrowUp: i < 0 ? ultima : Math.max(i - 1, 0),
    Home: 0,
    End: ultima,
  };
  return visibles[indice[tecla] ?? i]?.clave ?? null;
}

/**
 * Selector de alcance de la barra lateral (docs/diseno/layout-panel.md §3, T0-33): un botón con la línea y el ramal
 * en dos renglones que abre un popover con buscador y lista (patrón combobox con listbox y aria-activedescendant).
 * Flechas, Inicio y Fin recorren, Enter elige, Esc cierra; al elegir o cerrar con Esc el foco vuelve al botón. Solo
 * ofrece lo que permite el login (REQ-PLA-006). Los ramales salen del listado de la red (T1-63, ADR 0014): sin
 * buscar, se ven los de la línea elegida; mientras carga, si falla (con «Reintentar») o si no hay, dice por qué en
 * lugar de inventarlos.
 */
export function SelectorDeAlcance({ colapsada }: Props) {
  const { opciones, ramales, actual, elegir } = useAlcance();
  const permitido = useAlcancePermitido();
  const reintento = useReintentoDeRamales();
  const base = useId();
  const [abierto, setAbierto] = useState(false);
  const [consulta, setConsulta] = useState("");
  const [activa, setActiva] = useState<string | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const raiz = useRef<HTMLDivElement>(null);

  const visibles = useMemo(() => opcionesALaVista(opciones, actual, consulta), [opciones, actual, consulta]);
  const hayResultados = visibles.length > 0;
  const hayRamalesOcultos = useMemo(
    () => opcionesALaVista(opciones, actual, "").length < opciones.length,
    [opciones, actual],
  );
  const aviso = avisoDeRamales(ramales, permitido, actual, hayRamalesOcultos, reintento?.rolNoHabilitado);
  // Sin listado de la red, «Todos los ramales» deshabilitado acompaña la lista completa o una búsqueda de ramales.
  const avisarRamales = aviso?.tipo === "deshabilitado" && coincide("Todos los ramales", consulta);
  // El resto de los avisos va debajo de la lista; invitar a elegir una línea, solo sin búsqueda.
  const motivo =
    aviso && aviso.tipo !== "deshabilitado" && (aviso.tipo !== "elegir-linea" || consulta.trim() === "") ? aviso : null;
  const idDe = (clave: string) => `${base}-opcion-${clave.replace(":", "-")}`;
  const idPopover = `${base}-popover`;
  const idLista = `${base}-lista`;
  const idRamales = `${base}-ramales`;
  const idMotivo = `${base}-motivo`;

  useEffect(() => {
    if (abierto) buscador.current?.focus();
  }, [abierto]);

  // La opción activa queda a la vista cuando la lista se desplaza. Por id y no con un selector CSS: el ramal sale
  // del token y podría traer caracteres que un selector no admite.
  // biome-ignore lint/correctness/useExhaustiveDependencies: idDe se arma de `base`, que no cambia.
  useEffect(() => {
    if (!abierto || !activa) return;
    document.getElementById(idDe(activa))?.scrollIntoView?.({ block: "nearest" });
  }, [abierto, activa]);

  const clases = colapsada ? "selector selector--colapsada" : "selector";

  if (!actual) {
    // Sin líneas asignadas no hay nada que elegir: el lugar dice el alcance (ninguno), sin forma de control.
    return (
      <div className={clases}>
        <div className="alcance alcance--vacio">
          <span className="alcance__sigla" aria-hidden="true">
            —
          </span>
          <span className="alcance__texto">
            <span className="alcance__linea">Sin líneas asignadas</span>
            <span className="alcance__ramal">Pedí el alcance a quien administra las cuentas</span>
          </span>
        </div>
      </div>
    );
  }

  const abrir = () => {
    setConsulta("");
    setActiva(actual.clave);
    setAbierto(true);
  };

  const cerrar = (devolverFoco: boolean) => {
    setAbierto(false);
    if (devolverFoco) boton.current?.focus();
  };

  const elegirOpcion = (opcion: OpcionDeAlcance) => {
    elegir(opcion);
    cerrar(true);
  };

  const alTeclearEnBoton = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!abierto && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      abrir();
    }
  };

  const alTeclearEnBuscador = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      // También evita que Esc cierre el panel del teléfono que contiene al selector.
      e.preventDefault();
      e.stopPropagation();
      cerrar(true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opcion = visibles.find((o) => o.clave === activa);
      if (opcion) elegirOpcion(opcion);
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) && hayResultados) {
      e.preventDefault();
      setActiva(destino(e.key, visibles, activa));
    }
  };

  const alCambiarConsulta = (valor: string) => {
    setConsulta(valor);
    setActiva(opcionesALaVista(opciones, actual, valor)[0]?.clave ?? null);
  };

  // El foco salió del selector (Tab, clic afuera): se cierra sin moverlo.
  const alPerderFoco = (e: FocusEvent) => {
    if (abierto && !raiz.current?.contains(e.relatedTarget as Node | null)) setAbierto(false);
  };

  return (
    <div ref={raiz} className={clases}>
      <button
        ref={boton}
        type="button"
        className="alcance"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-controls={abierto ? idPopover : undefined}
        onClick={() => (abierto ? cerrar(false) : abrir())}
        onKeyDown={alTeclearEnBoton}
        onBlur={alPerderFoco}
      >
        <span className="oculto-visual">Alcance: </span>
        <span className="alcance__sigla" aria-hidden="true">
          {actual.sigla}
        </span>
        <span className="alcance__texto">
          <span className="alcance__linea">{actual.texto}</span>
          <span className="alcance__ramal">{actual.detalle}</span>
        </span>
        <ChevronsUpDown aria-hidden="true" className="alcance__flecha" />
      </button>

      {abierto && (
        // Un clic dentro del popover no saca el foco del buscador: el teclado sigue en el combobox.
        <div
          id={idPopover}
          role="dialog"
          aria-label="Elegir alcance"
          className="selector__popover"
          onMouseDown={(e) => {
            if (e.target !== buscador.current) e.preventDefault();
          }}
        >
          <div className="selector__buscar">
            <Search aria-hidden="true" className="selector__lupa" />
            <input
              ref={buscador}
              className="selector__campo"
              type="text"
              role="combobox"
              aria-label="Buscar línea o ramal"
              aria-autocomplete="list"
              aria-expanded={hayResultados}
              aria-controls={hayResultados ? idLista : undefined}
              aria-activedescendant={activa && hayResultados ? idDe(activa) : undefined}
              aria-describedby={motivo ? idMotivo : undefined}
              placeholder="Buscar línea o ramal…"
              autoComplete="off"
              spellCheck={false}
              value={consulta}
              onChange={(e) => alCambiarConsulta(e.target.value)}
              onKeyDown={alTeclearEnBuscador}
              onBlur={alPerderFoco}
            />
          </div>

          {hayResultados && (
            <div id={idLista} role="listbox" aria-label="Líneas y ramales" className="selector__lista">
              {visibles.map((o) => {
                const elegida = o.clave === actual.clave;
                const clasesOpcion = ["opcion", o.clave === activa && "opcion--activa", elegida && "opcion--elegida"];
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado elige desde el combobox (aria-activedescendant), como pide el patrón.
                  <div
                    key={o.clave}
                    id={idDe(o.clave)}
                    role="option"
                    tabIndex={-1}
                    aria-selected={elegida}
                    className={clasesOpcion.filter(Boolean).join(" ")}
                    onClick={() => elegirOpcion(o)}
                    onPointerMove={() => setActiva(o.clave)}
                  >
                    <span className="opcion__sigla" aria-hidden="true">
                      {o.sigla}
                    </span>
                    <span className="opcion__cuerpo">
                      <span className="opcion__texto">{o.texto}</span>
                      <span className="opcion__detalle">{o.detalle}</span>
                    </span>
                    {elegida && <Check aria-hidden="true" className="opcion__marca" />}
                  </div>
                );
              })}
              {avisarRamales && (
                <div
                  id={idRamales}
                  role="option"
                  tabIndex={-1}
                  aria-selected={false}
                  aria-disabled="true"
                  aria-describedby={`${idRamales}-motivo`}
                  className="opcion opcion--deshabilitada"
                >
                  <span className="opcion__sigla" aria-hidden="true">
                    <Lock className="opcion__candado" />
                  </span>
                  <span className="opcion__cuerpo">
                    <span className="opcion__texto">Todos los ramales</span>
                  </span>
                </div>
              )}
            </div>
          )}
          {/* El motivo queda fuera de la lista (un listbox solo lleva opciones), justo debajo de la opción. */}
          {hayResultados && avisarRamales && (
            <p className="selector__motivo" id={`${idRamales}-motivo`}>
              {aviso?.texto}
            </p>
          )}
          {motivo && (
            <div className={`selector__aviso selector__aviso--${motivo.tipo}`}>
              <p className="selector__motivo" id={idMotivo}>
                {motivo.texto}
              </p>
              {motivo.tipo === "error" && reintento && (
                <Boton
                  variante="fantasma"
                  tamano="chico"
                  className="selector__reintentar"
                  icono={<RotateCw aria-hidden="true" />}
                  aria-busy={reintento.reintentando}
                  onClick={reintento.reintentar}
                  onKeyDown={(e) => {
                    // Esc cierra el selector como desde el buscador, sin cerrar el panel del teléfono.
                    if (e.key !== "Escape") return;
                    e.preventDefault();
                    e.stopPropagation();
                    cerrar(true);
                  }}
                  onBlur={alPerderFoco}
                >
                  Reintentar
                </Boton>
              )}
            </div>
          )}
          <p className="selector__vacio" role="status">
            {hayResultados ? null : `Sin resultados para «${consulta.trim()}».`}
          </p>
        </div>
      )}
    </div>
  );
}
