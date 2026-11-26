import type { ReactNode } from "react";
import { Esqueleto } from "./Esqueleto.tsx";
import { EstadoError } from "./EstadoError.tsx";
import { EstadoVacio } from "./EstadoVacio.tsx";
import "./tabla.css";

export type Columna<T> = {
  clave: string;
  titulo: string;
  celda: (fila: T) => ReactNode;
  /** Cifras: mono tabular y alineadas a la derecha, para que se puedan comparar. */
  numerica?: boolean;
  /** Texto largo: la columna no baja de un ancho cómodo de lectura y la tabla se desplaza antes de apretarla. */
  amplia?: boolean;
};

const claseDeCelda = <T,>(c: Columna<T>) =>
  [c.numerica ? "tabla__celda--numerica" : "", c.amplia ? "tabla__celda--amplia" : ""].filter(Boolean).join(" ") ||
  undefined;

export type EstadoTabla<T> =
  | { tipo: "cargando" }
  | { tipo: "error"; mensaje: string; reintentar: () => void; reintentando?: boolean }
  | { tipo: "listo"; filas: readonly T[] };

type Props<T> = {
  /** Nombre de la tabla: es su caption y sale en los mensajes de carga y de error. */
  titulo: string;
  /** Muestra el caption (si el panel ya lo titula, queda solo para lectores de pantalla). */
  tituloVisible?: boolean;
  columnas: readonly Columna<T>[];
  claveDeFila: (fila: T) => string;
  estado: EstadoTabla<T>;
  vacio: { titulo: string; texto?: string; accion?: ReactNode };
};

const FILAS_DE_CARGA = 3;

/** «Pasos a nivel del ramal F1» → «pasos a nivel del ramal F1»: baja solo la inicial y respeta las siglas. */
function enMitadDeFrase(titulo: string): string {
  const [primera = "", segunda = ""] = titulo;
  if (segunda && segunda === segunda.toUpperCase() && segunda !== segunda.toLowerCase()) return titulo;
  return primera.toLowerCase() + titulo.slice(1);
}

/**
 * Tabla con renglones de informe: encabezado hundido, filetes de 1 px y cifras tabulares. Cuando no hay
 * filas, la reemplazan sus estados: esqueleto mientras carga, vacío con acción y error con reintento.
 */
export function Tabla<T>({ titulo, tituloVisible = false, columnas, claveDeFila, estado, vacio }: Props<T>) {
  if (estado.tipo === "error") {
    return (
      <EstadoError
        titulo={`No pudimos cargar ${enMitadDeFrase(titulo)}`}
        alReintentar={estado.reintentar}
        reintentando={estado.reintentando ?? false}
      >
        {estado.mensaje}
      </EstadoError>
    );
  }
  if (estado.tipo === "listo" && estado.filas.length === 0) {
    return (
      <EstadoVacio titulo={vacio.titulo} accion={vacio.accion}>
        {vacio.texto}
      </EstadoVacio>
    );
  }

  const cargando = estado.tipo === "cargando";
  return (
    // Región desplazable propia: una tabla ancha nunca empuja la página de costado en el teléfono.
    // biome-ignore lint/a11y/noNoninteractiveTabindex: la región se enfoca para desplazarla con el teclado.
    <section className="tabla-envoltura" tabIndex={0} aria-label={titulo}>
      {cargando && (
        <span role="status" className="oculto-visual">
          {`Cargando ${enMitadDeFrase(titulo)}…`}
        </span>
      )}
      <table className="tabla" aria-busy={cargando || undefined}>
        <caption className={tituloVisible ? "tabla__titulo" : "oculto-visual"}>{titulo}</caption>
        <thead>
          <tr>
            {columnas.map((c) => (
              <th key={c.clave} scope="col" className={claseDeCelda(c)}>
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {estado.tipo === "cargando"
            ? Array.from({ length: FILAS_DE_CARGA }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: renglones de carga, sin identidad propia.
                <tr key={i}>
                  {columnas.map((c) => (
                    <td key={c.clave}>
                      <Esqueleto ancho="largo" />
                    </td>
                  ))}
                </tr>
              ))
            : estado.filas.map((fila) => (
                <tr key={claveDeFila(fila)}>
                  {columnas.map((c) => (
                    <td key={c.clave} className={claseDeCelda(c)}>
                      {c.celda(fila)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </section>
  );
}
