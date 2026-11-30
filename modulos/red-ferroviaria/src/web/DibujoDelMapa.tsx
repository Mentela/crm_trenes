// El dibujo de la capa de la concesión (REQ-RED-024): un SVG con un trazo por tramo sobre su eje georreferenciado,
// verde continuo si opera y rojo cortado si no (REQ-RED-005; el trazo cortado ayuda a no depender del color). Cada
// tramo es un enlace a la ficha de su km medio a la fecha, con su nombre en palabras: se recorre con Tab. Se carga
// aparte de la página (`lazy`): si este archivo no llega o falla al dibujar, la página y la tabla siguen.
import type { Dibujo } from "./mapa.ts";
import { rutaDeLaFicha } from "./modelo.ts";

type Props = { dibujo: Dibujo; fecha: string; descripcion: string };

export default function DibujoDelMapa({ dibujo, fecha, descripcion }: Props) {
  return (
    <figure className="red-mapa">
      {/* biome-ignore lint/a11y/useSemanticElements: un SVG no puede ser un fieldset; el grupo nombra el dibujo y deja navegables los enlaces de los tramos (con role="img" quedarían ocultos). */}
      <svg
        className="red-mapa__lienzo"
        viewBox={dibujo.vista}
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label={`Mapa de la capa de la concesión. ${descripcion}`}
      >
        {dibujo.trazos.map((t) => (
          <a
            key={t.tramoId}
            className="red-mapa__enlace"
            href={rutaDeLaFicha({ fecha, ramal: t.ramal, km: t.km })}
            aria-label={t.etiqueta}
          >
            <title>{t.etiqueta}</title>
            {/* Área de toque ancha e invisible: un trazo fino no se puede tocar con el dedo. */}
            <path className="red-mapa__toque" d={t.d} vectorEffect="non-scaling-stroke" />
            <path
              className={`red-mapa__tramo red-mapa__tramo--${t.operativo ? "operativo" : "no-operativo"}`}
              d={t.d}
              vectorEffect="non-scaling-stroke"
            />
          </a>
        ))}
      </svg>
      <figcaption className="red-mapa__pie">
        Norte arriba. Esquema sobre el eje georreferenciado de cada ramal, sin mapa de fondo. Tocá un tramo para ver la
        ficha de su km medio.
      </figcaption>
    </figure>
  );
}
