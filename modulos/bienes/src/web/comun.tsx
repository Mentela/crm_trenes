// Piezas que comparten las pantallas de bienes: el encabezado de informe con las pestañas del módulo, el selector de
// un filtro, el listado paginado sobre TanStack Query y el «Cargar más». Usan los componentes y los tokens de @crm/ui.
// El encabezado repite la estructura y las clases del de la web (`encabezado`, `pestanas`), que estila el shell.
import { Boton, ErrorDeApi, type EstadoTabla, useAlcance } from "@crm/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { type ReactNode, type SelectHTMLAttributes, useEffect, useId } from "react";
import type { Pagina } from "./modelo.ts";
import "./bienes.css";

/** Dónde monta la web las páginas del módulo (ADR 0010: `/modulos/<slug>`). */
export const RAIZ_DEL_MODULO = "/modulos/bienes";

export type Seccion = "inventario" | "relevamiento" | "capa";

const SECCIONES: readonly { clave: Seccion; texto: string; ruta: string }[] = [
  { clave: "inventario", texto: "Inventario", ruta: RAIZ_DEL_MODULO },
  { clave: "relevamiento", texto: "Relevamiento", ruta: `${RAIZ_DEL_MODULO}/relevamiento` },
  { clave: "capa", texto: "Capa de bienes", ruta: `${RAIZ_DEL_MODULO}/capa` },
];

type PropsDeEncabezado = {
  titulo: string;
  /** La frase de estado: los datos clave en negrita. */
  bajada: ReactNode;
  actual: Seccion;
  extra?: ReactNode;
};

/** Encabezado de informe: título, bajada, cierre con doble filete y las pestañas del módulo (la actual marcada). */
export function Encabezado({ titulo, bajada, actual, extra }: PropsDeEncabezado) {
  useEffect(() => {
    document.title = `${titulo} · CRM ferroviario`;
  }, [titulo]);
  return (
    <>
      <header className="encabezado">
        <div className="encabezado__texto">
          <h1 className="encabezado__titulo">{titulo}</h1>
          <p className="encabezado__bajada">{bajada}</p>
        </div>
        {extra && <div className="encabezado__extra">{extra}</div>}
      </header>
      <nav className="pestanas" aria-label="Secciones de bienes">
        {SECCIONES.map((s) => (
          <a key={s.clave} href={s.ruta} aria-current={s.clave === actual ? "page" : undefined}>
            {s.texto}
          </a>
        ))}
      </nav>
    </>
  );
}

/** El alcance elegido en la barra, en palabras: «Belgrano · Ramal C3» o «Todas las líneas». */
export function useAlcanceDeLaVista() {
  const { actual } = useAlcance();
  const texto = !actual
    ? "tu alcance"
    : actual.linea === null
      ? "todas las líneas"
      : [actual.texto, actual.ramal ? actual.detalle : null].filter(Boolean).join(" · ");
  return { linea: actual?.linea ?? null, ramal: actual?.ramal ?? null, texto };
}

type PropsDeSelector = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "children"> & {
  etiqueta: string;
  opciones: readonly { valor: string; texto: string }[];
  /** El texto de la opción vacía: «Todas», «Todos». */
  todas: string;
};

/** Un filtro de lista: un `select` con su etiqueta, con la forma de los campos del design system. */
export function Selector({ etiqueta, opciones, todas, className, ...resto }: PropsDeSelector) {
  const id = `selector-${useId()}`;
  return (
    <div className={["campo", className].filter(Boolean).join(" ")}>
      <label className="campo__etiqueta" htmlFor={id}>
        {etiqueta}
      </label>
      <select {...resto} id={id} className="campo__control bienes-selector">
        <option value="">{todas}</option>
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
    </div>
  );
}

const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los datos. Probá de nuevo.";

/**
 * Un listado de la API de a páginas (`despuesDe`), sobre `useInfiniteQuery`: el estado de la tabla (cargando, error con
 * reintento o las filas ya traídas), si hay más y cómo pedirlas.
 */
export function useListado<T, P extends Pagina<T> = Pagina<T>>(
  clave: readonly unknown[],
  traer: (despuesDe: string | null, senal: AbortSignal) => Promise<P>,
) {
  const consulta = useInfiniteQuery({
    queryKey: clave,
    queryFn: ({ pageParam, signal }) => traer(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima: P) => ultima.siguiente ?? undefined,
  });
  const filas = consulta.data?.pages.flatMap((p) => p.items) ?? [];
  const estado: EstadoTabla<T> = consulta.isPending
    ? { tipo: "cargando" }
    : consulta.isError && !consulta.data
      ? {
          tipo: "error",
          mensaje: mensajeDe(consulta.error),
          reintentar: () => void consulta.refetch(),
          reintentando: consulta.isFetching,
        }
      : { tipo: "listo", filas };
  return {
    estado,
    filas,
    primera: consulta.data?.pages[0],
    hayMas: consulta.hasNextPage,
    cargarMas: () => void consulta.fetchNextPage(),
    cargandoMas: consulta.isFetchingNextPage,
    errorAlCargarMas: consulta.isFetchNextPageError ? mensajeDe(consulta.error) : null,
  };
}

/** Pie de un listado: cuántos se ven y el botón para traer la página siguiente, con su error si falla. */
export function CargarMas({
  cuantos,
  hayMas,
  cargando,
  error,
  alCargar,
  que,
}: {
  cuantos: number;
  hayMas: boolean;
  cargando: boolean;
  error: string | null;
  alCargar: () => void;
  /** Qué se lista, en plural: «bienes», «tramos». */
  que: string;
}) {
  if (!hayMas && !error) return null;
  return (
    <div className="bienes-mas">
      <p className="bienes-mas__nota">
        Se ven <b>{cuantos}</b> {que}; hay más con estos filtros.
      </p>
      {error && (
        <p className="bienes-mas__error" role="alert">
          No pudimos traer la página siguiente: {error}
        </p>
      )}
      <Boton cargando={cargando} onClick={alCargar}>
        {error ? "Reintentar" : "Cargar más"}
      </Boton>
    </div>
  );
}
