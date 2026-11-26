import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import "./boton.css";

export type VarianteBoton = "primario" | "secundario" | "fantasma" | "peligro";
export type TamanoBoton = "normal" | "chico";

/** Clases de un botón, para darle la misma forma a un enlace (por ejemplo, la acción de un estado vacío). */
export function clasesDeBoton(variante: VarianteBoton = "secundario", tamano: TamanoBoton = "normal"): string {
  return ["boton", `boton--${variante}`, tamano === "chico" ? "boton--chico" : ""].filter(Boolean).join(" ");
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: VarianteBoton;
  tamano?: TamanoBoton;
  /** Mientras envía: queda deshabilitado, avisa `aria-busy` y conserva su texto. */
  cargando?: boolean;
  icono?: ReactNode;
};

export function Boton({
  variante = "secundario",
  tamano = "normal",
  cargando = false,
  icono,
  type = "button",
  disabled,
  className,
  children,
  ...resto
}: Props) {
  return (
    <button
      {...resto}
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={[clasesDeBoton(variante, tamano), className].filter(Boolean).join(" ")}
    >
      {cargando ? <LoaderCircle aria-hidden="true" className="boton__giro" /> : icono}
      {children}
    </button>
  );
}
