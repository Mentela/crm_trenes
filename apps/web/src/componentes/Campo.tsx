import { CircleAlert } from "lucide-react";
import { type InputHTMLAttributes, useId } from "react";
import "./campo.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  etiqueta: string;
  /** Cómo completarlo bien: va debajo y se lee con el campo. */
  ayuda?: string;
  /** Qué está mal y cómo corregirlo. Marca el campo como inválido y se anuncia con él. */
  error?: string;
  /** Kilómetro: el valor va en mono tabular, como todo dato que se compara. */
  km?: boolean;
  id?: string;
};

export function Campo({ etiqueta, ayuda, error, km = false, id, className, ...resto }: Props) {
  const generado = useId();
  const idCampo = id ?? `campo-${generado}`;
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined;
  const idError = error ? `${idCampo}-error` : undefined;
  const describe = [idAyuda, idError].filter(Boolean).join(" ") || undefined;

  return (
    <div className={["campo", error ? "campo--error" : "", className].filter(Boolean).join(" ")}>
      <label className="campo__etiqueta" htmlFor={idCampo}>
        {etiqueta}
      </label>
      <input
        {...resto}
        id={idCampo}
        className={["campo__control", km ? "campo__control--km" : ""].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        aria-describedby={describe}
      />
      {ayuda && (
        <small className="campo__ayuda" id={idAyuda}>
          {ayuda}
        </small>
      )}
      {error && (
        <p className="campo__error" id={idError}>
          <CircleAlert aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
