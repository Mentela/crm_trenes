import { type AnchoDeEsqueleto, Esqueleto } from "./Esqueleto.tsx";
import "./estados.css";

type Props = {
  /** Qué está cargando, dicho a quien no ve el esqueleto. */
  etiqueta?: string;
  /** Renglones del esqueleto: que se parezca a lo que va a llegar. */
  lineas?: number;
};

const ANCHOS: readonly AnchoDeEsqueleto[] = ["completo", "largo", "medio"];

/** Esqueleto de una región en lugar de un spinner en medio del contenido; anuncia la carga una sola vez. */
export function Cargando({ etiqueta = "Cargando…", lineas = 3 }: Props) {
  return (
    <div className="cargando">
      <span role="status" className="oculto-visual">
        {etiqueta}
      </span>
      <div className="cargando__esqueleto" aria-hidden="true">
        {Array.from({ length: lineas }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: renglones decorativos, siempre en el mismo orden.
          <Esqueleto key={i} ancho={ANCHOS[i % ANCHOS.length]} />
        ))}
      </div>
    </div>
  );
}
