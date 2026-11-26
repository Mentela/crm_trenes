import "./estados.css";

export type FormaDeEsqueleto = "linea" | "insignia";
export type AnchoDeEsqueleto = "completo" | "largo" | "medio" | "corto";

type Props = {
  /** Renglón de texto (12 px de alto) o el lugar de una insignia (22 px, en píldora). */
  forma?: FormaDeEsqueleto;
  /** Que se parezca a lo que va a llegar: un título corto no se anuncia con un renglón entero. */
  ancho?: AnchoDeEsqueleto;
};

/**
 * La pieza base de toda carga (T0-35): la forma de lo que va a llegar, con un brillo lento que se apaga con
 * `prefers-reduced-motion`. Es decorativa y queda oculta a los lectores de pantalla: quien la usa anuncia la carga
 * una sola vez con un `role="status"` (como `Cargando` o la fila de carga de `Tabla`). Nada de spinners de página.
 */
export function Esqueleto({ forma = "linea", ancho = "completo" }: Props) {
  return <span className={`esqueleto esqueleto--${forma} esqueleto--${ancho}`} aria-hidden="true" />;
}
