// Piezas que comparten las pantallas de sucesos: el encabezado de informe, el alcance de la vista y los controles de
// formulario que @crm/ui todavía no tiene (selección, texto largo, sí o no y casilla), con la forma de `Campo`: etiqueta
// asociada, ayuda y error ligados con `aria-describedby`. Usan los tokens de @crm/ui; el encabezado repite las clases
// del de la web (`encabezado`), que estila el shell.
import { useAlcance } from "@crm/ui";
import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
} from "react";
import "./sucesos.css";

/** Dónde monta la web las páginas del módulo (ADR 0010: `/modulos/<slug>`). */
export const RAIZ_DEL_MODULO = "/modulos/sucesos";

/** Encabezado de informe: título, bajada y, si hay, acciones. Pone el título del documento. */
export function Encabezado({ titulo, bajada, extra }: { titulo: string; bajada: ReactNode; extra?: ReactNode }) {
  useEffect(() => {
    document.title = `${titulo} · CRM ferroviario`;
  }, [titulo]);
  return (
    <header className="encabezado">
      <div className="encabezado__texto">
        <h1 className="encabezado__titulo">{titulo}</h1>
        <p className="encabezado__bajada">{bajada}</p>
      </div>
      {extra && <div className="encabezado__extra">{extra}</div>}
    </header>
  );
}

/** El alcance elegido en la barra: la línea y el ramal con que arranca un formulario (o `null`). */
export function useAlcanceDeLaVista() {
  const { actual } = useAlcance();
  return { linea: actual?.linea ?? null, ramal: actual?.ramal ?? null };
}

/** Ids de ayuda y error de un campo, como los arma `Campo` de @crm/ui. */
function useDescripcion(id: string | undefined, ayuda?: ReactNode, error?: string) {
  const generado = `campo-${useId()}`;
  const idCampo = id ?? generado;
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined;
  const idError = error ? `${idCampo}-error` : undefined;
  return { idCampo, idAyuda, idError, describe: [idAyuda, idError].filter(Boolean).join(" ") || undefined };
}

/**
 * El ícono del pie de error de `Campo` (`CircleAlert` de Lucide), dibujado acá porque @crm/ui no exporta el pie y el
 * módulo no depende de Lucide: el error no se distingue solo por el color (WCAG 1.4.1). Decorativo: el texto lo dice.
 */
function IconoDeError() {
  return (
    <svg className="sucesos-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}

/** El pie de un campo como el de `Campo` de @crm/ui: la ayuda y, si hay, el error con su ícono. */
function PieDeCampo({
  ayuda,
  error,
  idAyuda,
  idError,
}: {
  ayuda?: ReactNode;
  error?: string;
  idAyuda?: string;
  idError?: string;
}) {
  return (
    <>
      {ayuda && (
        <small className="campo__ayuda" id={idAyuda}>
          {ayuda}
        </small>
      )}
      {error && (
        <p className="campo__error" id={idError}>
          <IconoDeError />
          <span>{error}</span>
        </p>
      )}
    </>
  );
}

const clasesDeCampo = (error?: string, extra?: string) =>
  ["campo", error ? "campo--error" : "", extra ?? ""].filter(Boolean).join(" ");

type PropsDeSeleccion = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  etiqueta: string;
  opciones: readonly { valor: string; texto: string }[];
  /** La opción vacía («Elegí…»); sin ella, el select arranca en la primera. */
  vacia?: string;
  ayuda?: ReactNode;
  error?: string;
};

/** Un `select` con la forma de los campos del design system. */
export function CampoDeSeleccion({
  etiqueta,
  opciones,
  vacia,
  ayuda,
  error,
  id,
  className,
  ...resto
}: PropsDeSeleccion) {
  const d = useDescripcion(id, ayuda, error);
  return (
    <div className={clasesDeCampo(error, className)}>
      <label className="campo__etiqueta" htmlFor={d.idCampo}>
        {etiqueta}
      </label>
      <select
        {...resto}
        id={d.idCampo}
        className="campo__control sucesos-seleccion"
        aria-invalid={error ? true : undefined}
        aria-describedby={d.describe}
      >
        {vacia !== undefined && <option value="">{vacia}</option>}
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
      <PieDeCampo ayuda={ayuda} error={error} idAyuda={d.idAyuda} idError={d.idError} />
    </div>
  );
}

type PropsDeTextoLargo = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  etiqueta: string;
  ayuda?: ReactNode;
  error?: string;
};

/** Texto largo con la forma de los campos del design system. */
export function CampoDeTextoLargo({ etiqueta, ayuda, error, id, className, ...resto }: PropsDeTextoLargo) {
  const d = useDescripcion(id, ayuda, error);
  return (
    <div className={clasesDeCampo(error, className)}>
      <label className="campo__etiqueta" htmlFor={d.idCampo}>
        {etiqueta}
      </label>
      <textarea
        {...resto}
        id={d.idCampo}
        className="campo__control sucesos-texto-largo"
        aria-invalid={error ? true : undefined}
        aria-describedby={d.describe}
      />
      <PieDeCampo ayuda={ayuda} error={error} idAyuda={d.idAyuda} idError={d.idError} />
    </div>
  );
}

type PropsDeSiNo = {
  etiqueta: string;
  name: string;
  valor: "" | "si" | "no";
  alCambiar: (valor: "si" | "no") => void;
  error?: string;
  id?: string;
};

/**
 * Una pregunta de sí o no: dos radios grandes en un grupo con su leyenda. El error se liga al grupo y a cada radio,
 * porque el foco de la validación cae en un radio y los lectores no siempre leen la descripción del `fieldset`.
 */
export function CampoSiNo({ etiqueta, name, valor, alCambiar, error, id }: PropsDeSiNo) {
  const d = useDescripcion(id, undefined, error);
  return (
    <fieldset
      className={clasesDeCampo(error, "sucesos-si-no")}
      aria-describedby={d.describe}
      aria-invalid={error ? true : undefined}
    >
      <legend className="campo__etiqueta">{etiqueta}</legend>
      <div className="sucesos-si-no__opciones">
        {(["si", "no"] as const).map((opcion, i) => (
          <label key={opcion} className="sucesos-opcion">
            <input
              type="radio"
              name={name}
              value={opcion}
              id={i === 0 ? d.idCampo : undefined}
              aria-describedby={d.describe}
              aria-invalid={error ? true : undefined}
              checked={valor === opcion}
              onChange={() => alCambiar(opcion)}
            />
            <span>{opcion === "si" ? "Sí" : "No"}</span>
          </label>
        ))}
      </div>
      <PieDeCampo error={error} idError={d.idError} />
    </fieldset>
  );
}

type PropsDeCasilla = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "children"> & {
  etiqueta: ReactNode;
};

/** Una casilla con su etiqueta, con área táctil de al menos 44 px. */
export function Casilla({ etiqueta, className, ...resto }: PropsDeCasilla) {
  return (
    <label className={["sucesos-opcion", className].filter(Boolean).join(" ")}>
      <input type="checkbox" {...resto} />
      <span>{etiqueta}</span>
    </label>
  );
}
