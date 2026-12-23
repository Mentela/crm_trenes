// Un listado que se pide de a páginas con «Ver más» (T1-155): los simulacros, las capacitaciones y las versiones del
// plan de respuesta. Sigue el criterio del tablero (T1-153): dice cuántas filas se ven y si hay más, un error conserva
// lo cargado, el foco va a la primera fila nueva y nunca queda en el body (WCAG 2.4.3), y lo que pasa se anuncia en una
// región de estado que está siempre (WCAG 4.1.3). «Ver más» y «Reintentar» son el mismo botón: al fallar conserva el
// foco sin moverlo.
import { type Columna, EstadoError, Tabla } from "@crm/ui";
import { type InfiniteData, type UseInfiniteQueryResult, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AlSalirConFoco, BotonOcupable, IconoDeReintentar } from "./comun.tsx";
import { filasDe, type PaginaDeListado, resumenDeListado } from "./informes.ts";
import { mensajeDe, sePuedeReintentar } from "./secciones.tsx";

const DIEZ_MINUTOS = 10 * 60_000;

type Listado<F> = {
  consulta: UseInfiniteQueryResult<InfiniteData<PaginaDeListado<F>>>;
  filasEn: (paginas: readonly PaginaDeListado<F>[]) => F[];
  filas: F[];
};

/** Las páginas cargadas de un listado; `enOrden` reacomoda las filas si algo puede cambiar de lugar entre páginas. */
export function useListado<F extends { id: string }>({
  clave,
  pedirPagina,
  enOrden = (filas) => filas,
}: {
  clave: readonly unknown[];
  pedirPagina: (despuesDe: string | null, senal: AbortSignal) => Promise<PaginaDeListado<F>>;
  enOrden?: (filas: F[]) => F[];
}): Listado<F> {
  const consulta = useInfiniteQuery({
    queryKey: clave,
    queryFn: ({ signal, pageParam }) => pedirPagina(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente ?? undefined,
    staleTime: DIEZ_MINUTOS,
  });
  const filasEn = (paginas: readonly PaginaDeListado<F>[]) => enOrden(filasDe(paginas));
  return { consulta, filasEn, filas: filasEn(consulta.data?.pages ?? []) };
}

type Props<F> = {
  listado: Listado<F>;
  /** Nombre de la tabla. */
  titulo: string;
  tituloVisible?: boolean;
  columnas: readonly Columna<F>[];
  vacio: { titulo: string; texto: string };
  /** Cómo se llama una fila y cómo varias: «simulacro», «simulacros». */
  uno: string;
  varios: string;
};

/** Adónde va el foco cuando lo que lo tenía desaparece o cuando llegan filas nuevas. */
type Foco = { en: "fila"; id: string } | { en: "pie" | "listado" };

/**
 * La tabla con su pie. Guarda el último error y lo que se anuncia: quien lo usa le cambia la `key` (o la de su
 * componente) cuando cambia lo que se lista, para que nada de un listado quede en otro.
 */
export function ListadoPorPaginas<F extends { id: string }>({
  listado: { consulta, filasEn, filas },
  titulo,
  tituloVisible = false,
  columnas,
  vacio,
  uno,
  varios,
}: Props<F>) {
  const caja = useRef<HTMLDivElement>(null);
  const pie = useRef<HTMLDivElement>(null);
  const [foco, setFoco] = useState<Foco | null>(null);
  const [anuncio, setAnuncio] = useState("");
  /** El error de «Ver más». Se guarda acá: volver a leer lo cargado lo borraría de la consulta. */
  const [falla, setFalla] = useState<unknown>(null);
  // Al volver a pedir una primera página que falló, la consulta queda «pendiente» y olvida el error: se guarda para que
  // la pantalla de error, y el foco en su botón, sigan en su lugar.
  const [fallaInicial, setFallaInicial] = useState<unknown>(null);
  const cargado = consulta.data !== undefined;
  if (!cargado && consulta.error && consulta.error !== fallaInicial) setFallaInicial(consulta.error);

  const enFrase = titulo.charAt(0).toLowerCase() + titulo.slice(1);
  const resumen = resumenDeListado(filas.length, consulta.hasNextPage, uno, varios);

  // Se recuperó, por el botón o sola (al volver a la ventana): se dice qué llegó.
  useEffect(() => {
    if (!cargado || !fallaInicial) return;
    setFallaInicial(null);
    setAnuncio(filas.length === 0 ? `${vacio.titulo}.` : resumen);
  }, [cargado, fallaInicial, filas.length, resumen, vacio.titulo]);

  // En cada render mientras haya un foco pendiente: las filas pueden dibujarse después de que se pidió.
  useEffect(() => {
    if (!foco) return;
    const actual = document.activeElement;
    // Si la persona siguió por otro lado, no se le saca el foco.
    if (actual && actual !== document.body && !pie.current?.contains(actual)) return setFoco(null);
    let destino: HTMLElement | null | undefined = pie.current;
    if (foco.en === "listado") destino = caja.current?.querySelector("section") ?? caja.current;
    if (foco.en === "fila") {
      const lugar = filas.findIndex((f) => f.id === foco.id);
      destino = lugar < 0 ? null : caja.current?.querySelectorAll<HTMLElement>("tbody tr")[lugar];
      // `Tabla` no deja poner atributos en la fila; así recibe el foco sin sumarse al recorrido del teclado.
      if (destino) destino.tabIndex = -1;
    }
    if (!destino) return;
    destino.focus();
    setFoco(null);
  });

  async function reintentar() {
    setAnuncio(`Volviendo a pedir ${enFrase}…`);
    const r = await consulta.refetch();
    // El texto cambia entre dos fallas seguidas: si no, la segunda no se anunciaría.
    if (r.isError) setAnuncio(`Seguimos sin poder cargar ${enFrase}.`);
  }

  async function verMas() {
    const vistas = new Set(filas.map((f) => f.id));
    setAnuncio(falla ? `Volviendo a pedir más ${varios}…` : `Pidiendo más ${varios}…`);
    const r = await consulta.fetchNextPage();
    if (r.isFetchNextPageError) {
      // La primera falla la anuncia la alerta al aparecer; las que siguen no la cambian, y las dice la región de estado.
      setAnuncio(falla ? `Seguimos sin poder traer más ${varios}.` : "");
      setFalla(r.error);
      if (!sePuedeReintentar(r.error)) setFoco({ en: "pie" });
      return;
    }
    setFalla(null);
    const ahora = filasEn(r.data?.pages ?? []);
    setAnuncio(resumenDeListado(ahora.length, r.hasNextPage, uno, varios));
    const primera = ahora.find((f) => !vistas.has(f.id)) ?? ahora.at(-1);
    if (primera) setFoco({ en: "fila", id: primera.id });
  }

  const errorInicial = cargado ? null : (consulta.error ?? fallaInicial);
  const conPie = cargado && (consulta.hasNextPage || consulta.data.pages.length > 1);
  return (
    <div ref={caja} className="sucesos-listado" tabIndex={-1}>
      <p role="status" className="oculto-visual">
        {anuncio}
      </p>
      {errorInicial ? (
        <EstadoError
          titulo={`No pudimos cargar ${enFrase}`}
          accion={
            sePuedeReintentar(errorInicial) && (
              <AlSalirConFoco avisar={() => setFoco({ en: "listado" })}>
                <BotonOcupable
                  ocupado={consulta.isFetching}
                  icono={<IconoDeReintentar />}
                  alPulsar={() => void reintentar()}
                >
                  Reintentar
                </BotonOcupable>
              </AlSalirConFoco>
            )
          }
        >
          {mensajeDe(errorInicial)}
        </EstadoError>
      ) : (
        <Tabla
          titulo={titulo}
          tituloVisible={tituloVisible}
          columnas={columnas}
          claveDeFila={(f) => f.id}
          estado={cargado ? { tipo: "listo", filas } : { tipo: "cargando" }}
          vacio={vacio}
        />
      )}
      {conPie && (
        <div ref={pie} className="sucesos-listado__pie" tabIndex={-1}>
          <p className="sucesos-detalle__nota">{resumen}</p>
          {falla !== null && (
            <EstadoError titulo={`No pudimos traer más ${varios}`}>
              {mensajeDe(falla)} Lo que ya se ve queda como está.
            </EstadoError>
          )}
          {consulta.hasNextPage && (falla === null || sePuedeReintentar(falla)) && (
            <BotonOcupable
              ocupado={consulta.isFetchingNextPage}
              icono={falla !== null && <IconoDeReintentar />}
              alPulsar={() => void verMas()}
            >
              {falla === null ? `Ver más ${varios}` : "Reintentar"}
            </BotonOcupable>
          )}
        </div>
      )}
    </div>
  );
}
