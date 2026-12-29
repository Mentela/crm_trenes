// Piezas que comparten las pantallas de sucesos: el encabezado de informe, el alcance de la vista y los controles de
// formulario que @crm/ui todavía no tiene (selección, texto largo, sí o no y casilla), con la forma de `Campo`: etiqueta
// asociada, ayuda y error ligados con `aria-describedby`. Usan los tokens de @crm/ui; el encabezado repite las clases
// del de la web (`encabezado`), que estila el shell.
import { clasesDeBoton, GiroDeCarga, PieDeError, useAlcance } from "@crm/ui";
import {
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import "./sucesos.css";

/** Dónde monta la web las páginas del módulo (ADR 0010: `/modulos/<slug>`). */
export const RAIZ_DEL_MODULO = "/modulos/sucesos";

/** Encabezado de informe: título, bajada y, si hay, acciones. Pone el título del documento. */
export function Encabezado({
  titulo,
  bajada,
  extra,
  refDelTitulo,
}: {
  titulo: string;
  bajada: ReactNode;
  extra?: ReactNode;
  /** Para llevar el foco al título cuando lo que lo tenía desaparece (WCAG 2.4.3). */
  refDelTitulo?: Ref<HTMLHeadingElement>;
}) {
  useEffect(() => {
    document.title = `${titulo} · CRM ferroviario`;
  }, [titulo]);
  return (
    <header className="encabezado">
      <div className="encabezado__texto">
        <h1 className="encabezado__titulo" ref={refDelTitulo} tabIndex={refDelTitulo ? -1 : undefined}>
          {titulo}
        </h1>
        <p className="encabezado__bajada">{bajada}</p>
      </div>
      {extra && <div className="encabezado__extra">{extra}</div>}
    </header>
  );
}

/**
 * Un botón que no pierde el foco mientras trabaja (WCAG 2.4.3): ocupado, queda `aria-disabled` y `aria-busy` en vez
 * de `disabled` e ignora los clics. Es un `button` con las clases de `Boton`, porque el `cargando` de `Boton` lo
 * deshabilitaría (y el foco caería en el body) y `Boton` no deja poner `aria-busy` sin `cargando`. Lo usan
 * «Reintentar» del informe y «Verificar y reenviar» del alta sin confirmar (T1-327), y «Actualizar la lista» del
 * tablero (T1-153). `bloqueado` lo deja igual de atenuado y sin responder, sin el giro: trabaja otra cosa.
 */
export function BotonOcupable({
  ocupado,
  bloqueado = false,
  icono,
  alPulsar,
  children,
}: {
  ocupado: boolean;
  bloqueado?: boolean;
  icono?: ReactNode;
  alPulsar: () => void;
  children: ReactNode;
}) {
  // No usa `Boton cargando`: un botón `disabled` pierde el foco (WCAG 2.4.3). Se ve igual de atenuado por
  // `.sucesos-reintentar[aria-disabled="true"]` en sucesos.css.
  return (
    <button
      type="button"
      className={`${clasesDeBoton()} sucesos-reintentar`}
      aria-disabled={ocupado || bloqueado || undefined}
      aria-busy={ocupado || undefined}
      onClick={() => {
        if (!ocupado && !bloqueado) alPulsar();
      }}
    >
      {ocupado ? <GiroDeCarga /> : icono}
      {children}
    </button>
  );
}

/** La flecha circular de «Reintentar», dibujada en línea como la de `EstadoError` (decorativa). */
export function IconoDeReintentar() {
  return (
    <svg className="sucesos-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

/** Avisa si lo que envuelve desaparece con el foco adentro: el navegador lo dejaría en el body (WCAG 2.4.3). */
export function AlSalirConFoco({ avisar, children }: { avisar: () => void; children: ReactNode }) {
  const caja = useRef<HTMLSpanElement>(null);
  const ultimo = useRef(avisar);
  ultimo.current = avisar;
  useLayoutEffect(() => {
    const nodo = caja.current;
    return () => {
      if (nodo?.contains(document.activeElement)) ultimo.current();
    };
  }, []);
  return <span ref={caja}>{children}</span>;
}

/** El alcance elegido en la barra: la línea y el ramal con que arranca un formulario (o `null`). */
export function useAlcanceDeLaVista() {
  const { actual } = useAlcance();
  return { linea: actual?.linea ?? null, ramal: actual?.ramal ?? null };
}

/** Ids de ayuda y error de un campo, como los arma `Campo` de @crm/ui. `delGrupo` es la ayuda que comparte con otros. */
function useDescripcion(id: string | undefined, ayuda?: ReactNode, error?: string, delGrupo?: string) {
  const generado = `campo-${useId()}`;
  const idCampo = id ?? generado;
  const idAyuda = ayuda ? `${idCampo}-ayuda` : undefined;
  const idError = error ? `${idCampo}-error` : undefined;
  return { idCampo, idAyuda, idError, describe: [idAyuda, delGrupo, idError].filter(Boolean).join(" ") || undefined };
}

/** El pie de ayuda, como el de `Campo` de @crm/ui: un solo lugar para el id que nombra `aria-describedby`. */
export function PieDeAyuda({ id, children }: { id: string; children: ReactNode }) {
  return (
    <small className="campo__ayuda" id={id}>
      {children}
    </small>
  );
}

/**
 * Lo que pide no escribir nombres en un dato cuyo valor sale en claro en las exportaciones (Ley 25.326, arts. 4 y 9;
 * T1-586). Va una vez por grupo de campos, y cada campo la nombra con `descritoPor`. No valida ni frena el guardado.
 * Toda pantalla que cargue o edite uno de esos datos la lleva (SPEC.md, «Rutas del suceso»).
 */
export function AyudaSinNombres({ id }: { id: string }) {
  return <PieDeAyuda id={id}>No escribas nombres de personas: lo que pongas acá queda a la vista.</PieDeAyuda>;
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
      {d.idAyuda && <PieDeAyuda id={d.idAyuda}>{ayuda}</PieDeAyuda>}
      {d.idError && <PieDeError id={d.idError}>{error}</PieDeError>}
    </div>
  );
}

type PropsDeTexto = InputHTMLAttributes<HTMLInputElement> & {
  etiqueta: string;
  error?: string;
  /** El id de la ayuda que el campo comparte con los de su grupo. */
  descritoPor: string;
};

/** Un `Campo` de @crm/ui de texto con la ayuda de su grupo: `Campo` solo se describe con una ayuda propia. */
export function CampoDeTexto({ etiqueta, error, descritoPor, id, className, ...resto }: PropsDeTexto) {
  const d = useDescripcion(id, undefined, error, descritoPor);
  return (
    <div className={clasesDeCampo(error, className)}>
      <label className="campo__etiqueta" htmlFor={d.idCampo}>
        {etiqueta}
      </label>
      <input
        {...resto}
        id={d.idCampo}
        className="campo__control"
        aria-invalid={error ? true : undefined}
        aria-describedby={d.describe}
      />
      {d.idError && <PieDeError id={d.idError}>{error}</PieDeError>}
    </div>
  );
}

type PropsDeTextoLargo = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  etiqueta: string;
  ayuda?: ReactNode;
  error?: string;
  /** El id de una ayuda que está fuera del campo (la de su grupo). */
  descritoPor?: string;
};

/** Texto largo con la forma de los campos del design system. */
export function CampoDeTextoLargo({ etiqueta, ayuda, error, descritoPor, id, className, ...resto }: PropsDeTextoLargo) {
  const d = useDescripcion(id, ayuda, error, descritoPor);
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
      {d.idAyuda && <PieDeAyuda id={d.idAyuda}>{ayuda}</PieDeAyuda>}
      {d.idError && <PieDeError id={d.idError}>{error}</PieDeError>}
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
      {d.idError && <PieDeError id={d.idError}>{error}</PieDeError>}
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
