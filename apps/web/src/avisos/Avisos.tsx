import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Aviso, cerrarAviso, type TonoDeAviso, useAvisos } from "./avisos.ts";
import "./avisos.css";

const ICONO: Record<TonoDeAviso, ReactNode> = {
  exito: <CircleCheck />,
  info: <Info />,
  atencion: <TriangleAlert />,
  error: <CircleAlert />,
};

/** El tono dicho en palabras para quien no ve el ícono: el estado no depende del color (DESIGN.md). */
const TONO_EN_PALABRAS: Record<TonoDeAviso, string> = {
  exito: "Listo: ",
  info: "",
  atencion: "Atención: ",
  error: "Error: ",
};

/** Hay algo abierto que es dueño de Esc (un `<dialog>`, el menú de comandos, un popover): el aviso no se lo quita. */
const otroUsaEscape = () => document.querySelector("dialog[open], [data-usa-escape]") !== null;

/**
 * Un aviso de la pila. Se va solo cuando pasa su duración, salvo los de error; el tiempo se detiene mientras el
 * puntero está encima o el foco adentro, para que nadie lo pierda mientras lo lee (WCAG 2.2.1).
 */
function AvisoFlotante({ aviso, alCerrar }: { aviso: Aviso; alCerrar: (id: string, conFoco: boolean) => void }) {
  const [enPausa, setEnPausa] = useState(false);
  const raiz = useRef<HTMLLIElement>(null);
  const tieneFoco = () => raiz.current?.contains(document.activeElement) ?? false;

  // En el mismo paso en que se pinta: el tiempo corre desde que el aviso está a la vista.
  useLayoutEffect(() => {
    if (aviso.duracion === null || enPausa) return;
    const reloj = window.setTimeout(() => alCerrar(aviso.id, false), aviso.duracion);
    return () => window.clearTimeout(reloj);
  }, [aviso, enPausa, alCerrar]);

  return (
    <li
      ref={raiz}
      data-aviso={aviso.id}
      className={`flotante flotante--${aviso.tono}`}
      onPointerEnter={() => setEnPausa(true)}
      onPointerLeave={() => setEnPausa(tieneFoco())}
      onFocus={() => setEnPausa(true)}
      onBlur={(e) => setEnPausa(raiz.current?.contains(e.relatedTarget as Node | null) ?? false)}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        alCerrar(aviso.id, true);
      }}
    >
      <span className="flotante__icono" aria-hidden="true">
        {ICONO[aviso.tono]}
      </span>
      <div className="flotante__texto">
        <p className="flotante__titulo">
          <span className="oculto-visual">{TONO_EN_PALABRAS[aviso.tono]}</span>
          {aviso.titulo}
        </p>
        {aviso.detalle && <p className="flotante__detalle">{aviso.detalle}</p>}
      </div>
      <button type="button" className="flotante__cerrar" onClick={() => alCerrar(aviso.id, tieneFoco())}>
        <X aria-hidden="true" />
        <span className="oculto-visual">Cerrar aviso</span>
      </button>
    </li>
  );
}

/**
 * La pila de avisos, abajo a la derecha (T0-35). Se monta una sola vez, en la raíz de las rutas: así anuncia también
 * en las pantallas sin sesión. La región `aria-live="polite"` está siempre en la página, vacía o no, para que los
 * lectores de pantalla anuncien lo que entra sin cortar lo que estaban leyendo. Esc cierra el más nuevo (o el que
 * tiene el foco) cuando no hay un diálogo o un menú abierto que lo use.
 */
export function Avisos() {
  const avisos = useAvisos();
  const ultimos = useRef(avisos);
  ultimos.current = avisos;

  const cerrar = useRef((id: string, conFoco: boolean) => {
    // Si el foco estaba en el aviso que se va, pasa al más nuevo que queda o al contenido: nunca se pierde en <body>.
    const quedan = ultimos.current.filter((a) => a.id !== id);
    cerrarAviso(id);
    if (!conFoco) return;
    const otro = quedan.at(-1);
    const destino = otro
      ? document.querySelector<HTMLElement>(`[data-aviso="${otro.id}"] .flotante__cerrar`)
      : document.getElementById("contenido");
    destino?.focus();
  }).current;

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      const nuevo = ultimos.current.at(-1);
      if (e.key !== "Escape" || e.defaultPrevented || !nuevo || otroUsaEscape()) return;
      e.preventDefault();
      cerrar(nuevo.id, false);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [cerrar]);

  return (
    <div className="avisos">
      <ol className="avisos__pila" aria-live="polite" aria-label="Avisos">
        {avisos.map((aviso) => (
          <AvisoFlotante key={aviso.id} aviso={aviso} alCerrar={cerrar} />
        ))}
      </ol>
    </div>
  );
}
