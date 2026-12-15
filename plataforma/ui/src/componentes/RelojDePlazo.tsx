import { type CSSProperties, Fragment, type ReactNode } from "react";
import { estadoDePlazo, gruposDeCifra } from "../logica/plazo.ts";
import "./reloj.css";
import { useAhora } from "./useAhora.ts";

type Props = {
  /** Qué hay que cumplir: «Hecho relevante a la CNRT». */
  nombre: string;
  /** El artículo del que sale el plazo. Ningún reloj sin su norma (DESIGN.md). */
  norma: string;
  inicio: Date;
  vence: Date;
  cumplido?: Date | null;
  /**
   * Desde cuándo está «por vencer» según el módulo dueño del plazo (el `avisoDesde` de su API), para que la
   * cinta coincida con la insignia. Fuera del plazo se acota; si falta, el último cuarto del plazo.
   */
  avisoDesde?: Date | null;
  /** Para fijar la hora (tests, documentos); si falta, el reloj corre solo cada 30 s. */
  ahora?: Date;
  /** Qué lo cumple, cuándo vence o la exposición de referencia: va en una línea debajo. */
  pie?: ReactNode;
  /** Versión de renglón para listas y tarjetas: cinta más corta y cifra chica, sin pie. */
  compacto?: boolean;
};

/**
 * Reloj de plazo: un renglón de informe con el nombre y su norma, la cinta del plazo dividida en cuartos
 * y la cifra tabular alineada a la derecha. El estado se lee en palabras («restan», «vencido hace»,
 * «por vencer»), no solo en el color de la cinta (WCAG 2.2, 1.4.1 y 1.3.1).
 */
export function RelojDePlazo({
  nombre,
  norma,
  inicio,
  vence,
  cumplido,
  avisoDesde,
  ahora,
  pie,
  compacto = false,
}: Props) {
  const reloj = useAhora(30_000, ahora === undefined && !cumplido);
  const vista = estadoDePlazo(
    { inicio, vence, cumplido: cumplido ?? null, avisoDesde: avisoDesde ?? null },
    ahora ?? reloj,
  );
  const instante = cumplido ?? vence;
  const clases = ["reloj", `reloj--${vista.estado}`, compacto ? "reloj--compacto" : ""].filter(Boolean).join(" ");

  return (
    // biome-ignore lint/a11y/useSemanticElements: no es un formulario; role="group" nombra el renglón sin fieldset.
    <div role="group" aria-label={nombre} className={clases} style={{ "--avance": vista.avance } as CSSProperties}>
      <p className="reloj__nombre">
        {nombre}
        <span className="reloj__norma">{norma}</span>
      </p>
      <span className="reloj__cinta" aria-hidden="true">
        <span className="reloj__relleno" />
      </span>
      <p className="reloj__cifra">
        <time dateTime={instante.toISOString()}>
          {/* El texto queda directo en <time> y con espacios comunes («2 h 15 min»): lo que se lee no cambia. Entre
              grupos va un corte vacío, y el reloj compacto parte solo ahí, nunca entre número y unidad (T1-215). */}
          {gruposDeCifra(vista.figura).map((grupo, i) => (
            <Fragment key={grupo}>
              {i > 0 && <span className="reloj__corte" />}
              {i > 0 ? ` ${grupo}` : grupo}
            </Fragment>
          ))}
        </time>
        <small>
          {vista.estado === "por-vencer" ? (
            // Corriendo y por vencer comparten la leyenda «restan»: el estado va aparte, en palabras (T1-176).
            <>
              {/* Los espacios quedan fuera del punto oculto: el lector no junta «restan» con «por vencer». */}
              <span>{vista.leyenda}</span> <span aria-hidden="true">·</span>{" "}
              <span className="reloj__estado">por vencer</span>
            </>
          ) : (
            vista.leyenda
          )}
        </small>
      </p>
      {pie && !compacto && <p className="reloj__pie">{pie}</p>}
    </div>
  );
}
