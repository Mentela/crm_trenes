import { X } from "lucide-react";
import { type Ref, useId } from "react";
import { Boton } from "../componentes/Boton.tsx";

type Props = { tecla: string; ref: Ref<HTMLDialogElement> };

/**
 * Hoja de atajos de teclado (abre con «?», con «Ayuda» al pie de la barra o desde el menú de comandos). Lista solo los
 * atajos que ya andan: ⌘K, ⌘B y «?» (docs/diseno/layout-panel.md §3). Ninguno es de una sola letra que pise un campo.
 */
export function HojaDeAtajos({ tecla, ref }: Props) {
  const titulo = useId();
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: el clic en el velo es un atajo; Escape y «Cerrar» cubren el teclado.
    <dialog
      ref={ref}
      className="atajos"
      aria-labelledby={titulo}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="atajos__cabeza">
        <h2 className="atajos__titulo" id={titulo}>
          Atajos de teclado
        </h2>
        <Boton
          variante="fantasma"
          tamano="chico"
          icono={<X aria-hidden="true" />}
          onClick={(e) => e.currentTarget.closest("dialog")?.close()}
        >
          Cerrar
        </Boton>
      </div>
      <dl className="atajos__lista">
        <div className="atajos__fila">
          <dt>Abrir el menú de comandos</dt>
          <dd>
            <kbd className="tecla">{tecla}</kbd>
            <kbd className="tecla">K</kbd>
          </dd>
        </div>
        <div className="atajos__fila">
          <dt>Contraer o expandir la barra lateral</dt>
          <dd>
            <kbd className="tecla">{tecla}</kbd>
            <kbd className="tecla">B</kbd>
          </dd>
        </div>
        <div className="atajos__fila">
          <dt>Abrir esta hoja de atajos</dt>
          <dd>
            <kbd className="tecla">?</kbd>
          </dd>
        </div>
      </dl>
    </dialog>
  );
}
