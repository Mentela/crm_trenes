// Tablero de sucesos (T1-38), migrado de la demo (paginas/Tablero.tsx, componentes/Reloj.tsx y componentes/Alertas.tsx)
// sobre @crm/ui y las rutas de T1-34 y T1-35. Es el panorama del centro de control: los sucesos abiertos que el usuario
// ve, por el vencimiento más próximo (REQ-SUC-034; SO-PE-001 V.7), cada uno con sus relojes del más comprometido al
// cumplido, la exposición de referencia de los vencidos (REQ-SUC-036; anexo IV 3, nunca exigible) y si es recurrente
// en su km o su paso a nivel (REQ-SUC-035; SO-PE-001 V.2.1). Al costado, los indicadores de los últimos 12 meses.
//
// Se actualiza sin recargar: la hora corre cada 30 s y cada reloj cambia de estado solo (con la misma regla que el
// servidor), y cada minuto se vuelve a leer la primera página, en una consulta aparte, para traer sucesos nuevos y
// cumplimientos; las que se cargaron con «Ver más» quedan hasta que el usuario las pida (T1-153). El estado de cada
// reloj se dice con texto e ícono, no solo con el color de la cinta.
import {
  Boton,
  Cargando,
  clasesDeBoton,
  ErrorDeApi,
  Escritura,
  EstadoError,
  EstadoVacio,
  Insignia,
  LINEAS,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
  RelojDePlazo,
  useAhora,
} from "@crm/ui";
import {
  type InfiniteData,
  keepPreviousData,
  type UseQueryResult,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { gravedad as gravedadDe } from "../dominio/catalogos.ts";
import { INVESTIGACIONES, type Investigacion } from "../dominio/situacionDeInvestigacion.ts";
import { leer } from "./api.ts";
import {
  AlSalirConFoco,
  BotonOcupable,
  CampoDeSeleccion,
  Encabezado,
  IconoDeReintentar,
  RAIZ_DEL_MODULO,
  useAlcanceDeLaVista,
} from "./comun.tsx";
import {
  estadoDelSuceso,
  fechaHora,
  INVESTIGACION_DEL_SUCESO,
  investigacionDelSuceso,
  ubicacionDe,
} from "./detalle.ts";
import {
  conPrimeraPagina,
  ESTADOS_DE_RELOJ,
  type EscenariosDePeaje,
  type EstadoDelReloj,
  type IndicadoresDelPeriodo,
  type PaginaDelTablero,
  type PaginaLeida,
  periodoDeIndicadores,
  type RelojEvaluado,
  RUTA_DE_ESCENARIOS,
  relojesPorUrgencia,
  resumenDelTablero,
  rutaDeIndicadores,
  rutaDelTablero,
  type SucesoDelTablero,
  sucesosDe,
  textoDeExposicion,
  textoDelResumenDeRecurrencia,
} from "./tablero.ts";

type Props = PropsDePagina & {
  /** La hora con que se evalúan los relojes (los tests la fijan); sin ella, corre sola cada 30 s. */
  ahora?: Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
  /** Cada cuánto se vuelve a leer el tablero, en ms (los tests lo acortan). */
  refresco?: number;
};

const PROHIBIDO = "Tu rol no permite ver el tablero de sucesos.";
const UN_MINUTO = 60_000;

/** El error de «Ver más», con el tablero (alcance y escenario) en que pasó: con otro elegido, ya no vale. */
type FallaDeVerMas = { tablero: string; error: unknown };

/** Adónde va el foco cuando lo que lo tenía desaparece (WCAG 2.4.3): un suceso o, con `null`, el pie de la lista. */
type Foco = { tablero: string; suceso: string | null };

const BAJADA = "Los sucesos abiertos con sus relojes, el vencimiento más próximo primero.";

const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los datos. Probá de nuevo.";

/** Sin sesión o sin permiso, reintentar da lo mismo: no se ofrece. */
const sePuedeReintentar = (error: unknown) =>
  !(error instanceof ErrorDeApi && (error.estado === 401 || error.estado === 403));

/** Un pedido que la API rechaza (4xx) daría lo mismo cada minuto: solo se repite solo lo que puede pasar (red, 5xx, 408 y 429). */
const seReintentaSolo = (error: unknown) =>
  !(error instanceof ErrorDeApi && error.estado >= 400 && error.estado < 500 && ![408, 429].includes(error.estado));

const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export default function TableroDeSucesos({ ahora, cliente = pedir, refresco = UN_MINUTO }: Props) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const alcance = useAlcanceDeLaVista();
  const [escenario, setEscenario] = useState("");
  const [investigacion, setInvestigacion] = useState<Investigacion | "">("");

  const escenarios = useQuery({
    queryKey: ["sucesos", "escenarios-de-peaje"],
    queryFn: ({ signal }) => leer<EscenariosDePeaje>(RUTA_DE_ESCENARIOS, { senal: signal, cliente }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const consultas = useQueryClient();
  const leerPagina = async (despuesDe: string | null, senal: AbortSignal): Promise<PaginaLeida> => ({
    ...(await leer<PaginaDelTablero>(rutaDelTablero({ ...alcance, escenario, investigacion, despuesDe }), {
      senal,
      cliente,
      prohibido: PROHIBIDO,
    })),
    leidaEn: Date.now(),
  });

  const claveDelTablero = ["sucesos", "tablero", alcance.linea, alcance.ramal, investigacion, escenario];
  const tablero = useInfiniteQuery({
    queryKey: claveDelTablero,
    queryFn: ({ signal, pageParam }) => leerPagina(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente ?? undefined,
    // Con páginas cargadas, ni refresco periódico ni al volver a la ventana: volvería a pedirlas todas (T1-153). Sin
    // ninguna no hay qué repetir, y la consulta de la primera todavía no corre: si falló, se recupera sola desde acá
    // (salvo lo que la API rechaza).
    refetchInterval: ({ state }) =>
      state.status === "error" && !state.data && seReintentaSolo(state.error) ? refresco : false,
    refetchOnWindowFocus: ({ state }) => !state.data,
    refetchOnReconnect: ({ state }) => !state.data,
    // Al cambiar de escenario se sigue viendo el tablero anterior hasta que llega el nuevo (cada exposición nombra su
    // escenario). Al cambiar de línea o de ramal, no: ningún suceso queda bajo el nombre de otra línea (T1-153).
    // Tampoco al filtrar por investigación: ninguno queda bajo un filtro que no cumple (T1-384).
    placeholderData: (previos, anterior) =>
      anterior?.queryKey[2] === alcance.linea &&
      anterior.queryKey[3] === alcance.ramal &&
      anterior.queryKey[4] === investigacion
        ? keepPreviousData(previos)
        : undefined,
  });
  const cargadas = tablero.isPlaceholderData ? undefined : tablero.data?.pages;

  // El refresco: solo la primera página, desde lo que ya se leyó (REQ-SUC-034).
  const primera = useQuery({
    queryKey: ["sucesos", "tablero-primera-pagina", alcance.linea, alcance.ramal, investigacion, escenario],
    queryFn: ({ signal }) => leerPagina(null, signal),
    enabled: cargadas !== undefined,
    initialData: () => cargadas?.[0],
    initialDataUpdatedAt: () => cargadas?.[0]?.leidaEn,
    staleTime: refresco,
    refetchInterval: refresco,
  });
  // Un error anterior a la última lectura de la primera página (con «Actualizar la lista») ya no vale.
  const fallaElRefresco = primera.isRefetchError && primera.errorUpdatedAt >= (cargadas?.[0]?.leidaEn ?? 0);
  // Lo recién leído reemplaza la primera página de la lista. Se compara la hora de cada lectura: una página siguiente
  // que se estaba pidiendo guarda la lista con la primera de antes, y así se vuelve a poner la nueva.
  const fresca = primera.data;
  const atrasada = fresca !== undefined && cargadas?.[0] !== undefined && cargadas[0].leidaEn < fresca.leidaEn;
  // biome-ignore lint/correctness/useExhaustiveDependencies: la clave es un arreglo nuevo en cada render.
  useEffect(() => {
    if (!atrasada) return;
    consultas.setQueryData<InfiniteData<PaginaLeida, string | null>>(claveDelTablero, (d) => {
      if (!d) return d;
      const pages = conPrimeraPagina(d.pages, fresca);
      return { pages, pageParams: d.pageParams.slice(0, pages.length) };
    });
  }, [atrasada, fresca, consultas]);

  // El error de «Ver más» se guarda acá y no se lee de la consulta: el refresco de la primera página lo borraría.
  const [falla, setFalla] = useState<FallaDeVerMas | null>(null);
  const esteTablero = JSON.stringify(claveDelTablero);
  const fallaDeVerMas = falla?.tablero === esteTablero ? falla.error : null;
  const [foco, setFoco] = useState<Foco | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  // En cada render mientras haya un foco pendiente: lo cargado puede dibujarse después de que se pidió.
  useEffect(() => {
    if (!foco) return;
    const actual = document.activeElement;
    const libre = !actual || actual === document.body || actual.closest(".sucesos-tablero__pie");
    // Con otro tablero elegido, o si la persona siguió por otro lado, no se le saca el foco.
    if (foco.tablero !== esteTablero || !libre) return setFoco(null);
    const pie = lista.current?.querySelector<HTMLElement>(".sucesos-tablero__mas");
    const destino =
      foco.suceso === null
        ? (pie?.querySelector("button") ?? pie)
        : [...(lista.current?.querySelectorAll<HTMLElement>("[data-suceso]") ?? [])].find(
            (e) => e.dataset.suceso === foco.suceso,
          );
    if (!destino || (destino instanceof HTMLButtonElement && destino.disabled)) return;
    destino.focus();
    setFoco(null);
  });

  async function verMas() {
    const vistos = new Set(tablero.data?.pages.flatMap((p) => p.sucesos.map((s) => s.id)));
    const r = await tablero.fetchNextPage();
    if (r.isFetchNextPageError) {
      setFalla({ tablero: esteTablero, error: r.error });
      setFoco({ tablero: esteTablero, suceso: null });
      return;
    }
    setFalla(null);
    const sucesos = sucesosDe(r.data?.pages ?? []);
    // Sin ninguno nuevo (se cerraron mientras tanto), el último: el botón que tenía el foco puede no estar más.
    const destino = sucesos.find((s) => !vistos.has(s.id)) ?? sucesos.at(-1);
    if (destino) setFoco({ tablero: esteTablero, suceso: destino.id });
  }

  async function actualizarLaLista() {
    const r = await tablero.refetch();
    // Si falla, el foco sigue en el botón: `BotonOcupable` no lo suelta (WCAG 2.4.3).
    const primero = r.data?.pages[0]?.sucesos[0];
    if (r.isError) return;
    setFalla(null);
    if (primero) setFoco({ tablero: esteTablero, suceso: primero.id });
  }

  // Lo que se ve filtrado, en palabras: «con la investigación en curso».
  const filtrado = investigacion && INVESTIGACION_DEL_SUCESO[investigacion].texto.toLowerCase();
  // En su propio renglón y no en el encabezado: dos selectores al costado dejaban al título sin ancho en una tableta.
  const opciones = (
    <search className="sucesos-opciones" aria-label="Qué muestra el tablero">
      <CampoDeSeleccion
        etiqueta="Investigación"
        ayuda="Muestra solo los sucesos en esa situación."
        vacia="Todas"
        opciones={INVESTIGACIONES.map((i) => ({ valor: i, texto: INVESTIGACION_DEL_SUCESO[i].texto }))}
        value={investigacion}
        onChange={(evento) => setInvestigacion(evento.target.value as Investigacion | "")}
      />
      <CampoDeSeleccion
        etiqueta="Escenario de peaje"
        ayuda="Valúa en US$ la exposición de referencia (anexo IV 3)."
        vacia="Tope de la línea de cada suceso"
        opciones={(escenarios.data?.escenarios ?? []).map((e) => ({ valor: e.id, texto: `${e.nombre} (${e.norma})` }))}
        value={escenario}
        onChange={(evento) => setEscenario(evento.target.value)}
      />
    </search>
  );

  // Al reintentar una primera lectura que falló, la consulta vuelve a «pendiente» y olvida el error: se guarda para
  // dejar la pantalla de error en su lugar, sin perder el foco ni repetir la alerta (WCAG 2.4.3 y 4.1.3).
  const primeraFalla = useRef<{ tablero: string; error: unknown } | null>(null);
  // Lo que se anuncia: cómo va el «Reintentar» que tocó la persona, y la lectura con que se recuperó el tablero. Los
  // reintentos que hace sola la pantalla no se anuncian mientras fallan: sería un aviso por minuto.
  const [reintento, setReintento] = useState<{ tablero: string; estado: "pidiendo" | "fallo" } | null>(null);
  const [recuperadoEn, setRecuperadoEn] = useState<number | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const focoAlTitulo = useRef(false);
  const leidaEn = cargadas?.[0]?.leidaEn;
  useEffect(() => {
    if (!focoAlTitulo.current) return;
    focoAlTitulo.current = false;
    titulo.current?.focus();
  });
  useEffect(() => {
    if (leidaEn === undefined || !primeraFalla.current) return;
    if (primeraFalla.current.tablero === esteTablero) setRecuperadoEn(leidaEn);
  }, [leidaEn, esteTablero]);
  useEffect(() => {
    if (tablero.data) primeraFalla.current = null;
    else if (tablero.isError) primeraFalla.current = { tablero: esteTablero, error: tablero.error };
  }, [tablero.data, tablero.isError, tablero.error, esteTablero]);
  const sinPrimera =
    tablero.isError && !tablero.data
      ? { error: tablero.error }
      : tablero.isPending && primeraFalla.current?.tablero === esteTablero
        ? primeraFalla.current
        : null;

  async function reintentar() {
    setReintento({ tablero: esteTablero, estado: "pidiendo" });
    const r = await tablero.refetch();
    setReintento(r.isError ? { tablero: esteTablero, estado: "fallo" } : null);
  }

  const cambioLaLista = Boolean(cargadas?.[0]?.cambioLaLista);
  // Con más de una página cargada, solo la primera se actualiza sola: las demás las pide «Actualizar la lista».
  const variasPaginas = (cargadas?.length ?? 0) > 1;
  const actualizandoLaLista = variasPaginas && tablero.isRefetching;
  // Entre dos fallas seguidas el texto cambia: si no, la segunda no se anunciaría.
  const fallaLaLista = variasPaginas && tablero.isRefetchError && !actualizandoLaLista;
  const novedad = actualizandoLaLista
    ? "Actualizando la lista…"
    : fallaLaLista
      ? "No pudimos actualizar la lista: se ve lo último que se leyó. Probá de nuevo con «Actualizar la lista»."
      : tablero.data && (fallaElRefresco || tablero.isRefetchError)
        ? "No pudimos actualizar el tablero: se ve lo último que se leyó. Se vuelve a intentar solo."
        : tablero.isPlaceholderData
          ? "Actualizando con el escenario elegido…"
          : cambioLaLista
            ? "La lista cambió desde que cargaste más sucesos: puede faltar alguno que cambió de lugar. Actualizala para verlos todos."
            : "";
  const anuncio =
    sinPrimera && reintento?.tablero === esteTablero
      ? reintento.estado === "pidiendo"
        ? "Volviendo a pedir el tablero…"
        : "Seguimos sin poder traer el tablero."
      : novedad ||
        (recuperadoEn !== null && recuperadoEn === leidaEn
          ? "Tablero actualizado."
          : filtrado && tablero.data
            ? `Se ven solo los sucesos con la ${filtrado}.`
            : "");
  // La región de estado va siempre, en el mismo lugar en los tres estados de la página y vacía si no hay novedad: un
  // lector de pantalla solo anuncia los cambios de una región que ya estaba (WCAG 4.1.3).
  const bajadaCon = (texto: ReactNode) => (
    <>
      <span>{texto}</span>{" "}
      <span className="sucesos-tablero__desactualizado" role="status">
        {anuncio}
      </span>
    </>
  );

  // Las consultas del módulo no dependen del tablero: se enlazan también mientras carga o si falla (T1-159).
  // Solo sin nada leído el error tapa la página: si falla una lectura periódica, queda lo último que se leyó.
  if (sinPrimera) {
    return (
      <>
        <Encabezado titulo="Tablero de sucesos" bajada={bajadaCon(BAJADA)} refDelTitulo={titulo} />
        {opciones}
        <EstadoError
          titulo="No pudimos traer el tablero"
          accion={
            sePuedeReintentar(sinPrimera.error) && (
              <AlSalirConFoco avisar={() => (focoAlTitulo.current = true)}>
                <BotonOcupable
                  ocupado={tablero.isFetching}
                  icono={<IconoDeReintentar />}
                  alPulsar={() => void reintentar()}
                >
                  Reintentar
                </BotonOcupable>
              </AlSalirConFoco>
            )
          }
        >
          {mensajeDe(sinPrimera.error)}
        </EstadoError>
        <Consultas />
      </>
    );
  }
  if (!tablero.data) {
    return (
      <>
        <Encabezado titulo="Tablero de sucesos" bajada={bajadaCon(BAJADA)} refDelTitulo={titulo} />
        {opciones}
        <Cargando etiqueta="Cargando el tablero…" lineas={6} />
        <Consultas />
      </>
    );
  }

  const paginas = tablero.data.pages;
  const sucesos = sucesosDe(paginas);
  const advertencia = paginas[0]?.advertencia;
  const resumen = resumenDelTablero(sucesos, instante);
  const enLaPrimera = paginas[0]?.sucesos.length ?? 0;
  const donde = alcance.linea
    ? ` en ${nombreDeLinea(alcance.linea)}${alcance.ramal ? ` · ramal ${alcance.ramal}` : ""}`
    : "";

  return (
    <>
      <Encabezado
        titulo="Tablero de sucesos"
        bajada={bajadaCon(
          <>
            <b>{plural(resumen.sucesos, "suceso abierto", "sucesos abiertos")}</b>
            {tablero.hasNextPage ? " a la vista (hay más)" : cambioLaLista && " a la vista (puede haber más)"}
            {donde}
            {filtrado && ` (solo con la ${filtrado})`}
            {resumen.sucesos > 0 && (
              <>
                {" "}
                con <b>{plural(resumen.vencidos, "reloj vencido", "relojes vencidos")}</b> y{" "}
                <b>{resumen.porVencer} por vencer</b>
              </>
            )}
            . Relojes a las <time dateTime={instante.toISOString()}>{fechaHora(instante.toISOString())}</time>;{" "}
            {variasPaginas
              ? `${enLaPrimera === 1 ? "el primer suceso se actualiza solo" : `los primeros ${enLaPrimera} sucesos se actualizan solos`}; los demás, con «Actualizar la lista».`
              : "se actualiza solo."}
          </>,
        )}
        refDelTitulo={titulo}
      />
      {opciones}
      <div className="sucesos-detalle">
        <div className="sucesos-detalle__principal">
          <Panel
            titulo="Sucesos abiertos"
            detalle="Por el vencimiento más próximo · SO-PE-001 V.7"
            alRas={sucesos.length > 0}
          >
            {sucesos.length === 0 && filtrado ? (
              <EstadoVacio
                titulo={`Ningún suceso abierto con la ${filtrado}`}
                accion={
                  <AlSalirConFoco avisar={() => (focoAlTitulo.current = true)}>
                    <Boton onClick={() => setInvestigacion("")}>Ver todos los sucesos abiertos</Boton>
                  </AlSalirConFoco>
                }
              >
                No hay sucesos abiertos en esa situación en tu alcance. Quitá el filtro para ver los demás.
              </EstadoVacio>
            ) : sucesos.length === 0 ? (
              <EstadoVacio
                titulo="No hay sucesos abiertos"
                accion={
                  <Escritura>
                    <a className={clasesDeBoton("primario")} href={`${RAIZ_DEL_MODULO}/nuevo`}>
                      Registrar un aviso
                    </a>
                  </Escritura>
                }
              >
                Ningún suceso abierto en tu alcance: todos los registrados están cerrados. Cuando se registre un aviso,
                aparece acá con sus relojes.
              </EstadoVacio>
            ) : (
              <div ref={lista}>
                <ol className="sucesos-tablero" aria-label="Sucesos abiertos">
                  {sucesos.map((s) => (
                    <li key={s.id}>
                      <Suceso suceso={s} ahora={instante} />
                    </li>
                  ))}
                </ol>
                <div className="sucesos-tablero__pie">
                  {variasPaginas && (
                    <div className="sucesos-tablero__accion">
                      <BotonOcupable
                        ocupado={tablero.isRefetching}
                        bloqueado={tablero.isFetchingNextPage}
                        alPulsar={() => void actualizarLaLista()}
                      >
                        Actualizar la lista
                      </BotonOcupable>
                      {/* Junto al botón, para quien ve la pantalla; la anuncia la región de estado. */}
                      {fallaLaLista && (
                        <p className="sucesos-tablero__desactualizado">
                          No pudimos actualizar la lista: se ve lo último que se leyó.
                        </p>
                      )}
                    </div>
                  )}
                  {tablero.hasNextPage && (
                    <div className="sucesos-tablero__mas sucesos-tablero__accion" tabIndex={-1}>
                      {fallaDeVerMas ? (
                        <EstadoError
                          titulo="No pudimos traer más sucesos"
                          {...(sePuedeReintentar(fallaDeVerMas) && { alReintentar: () => void verMas() })}
                          reintentando={tablero.isFetching}
                        >
                          {mensajeDe(fallaDeVerMas)} Lo que ya se ve queda como está.
                        </EstadoError>
                      ) : (
                        <Boton
                          cargando={tablero.isFetchingNextPage}
                          // Pedir otra página cortaría la lectura de la lista.
                          disabled={tablero.isRefetching}
                          onClick={() => void verMas()}
                        >
                          Ver más sucesos
                        </Boton>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Panel>
        </div>
        <div className="sucesos-detalle__lateral">
          <Consultas />
          <Indicadores alcance={alcance} ahora={instante} cliente={cliente} />
          {advertencia && (
            <p className="sucesos-detalle__nota">
              La exposición de referencia es una lectura propia del anexo IV 3 (UP = 100 × peaje máximo) y nunca un
              monto exigible. {advertencia}.
            </p>
          )}
        </div>
      </div>
    </>
  );
}

// --- Un suceso ----------------------------------------------------------------------------------------------------

const nombreDeClase = (clase: string) =>
  clase === "accidente" ? "Accidente" : clase === "incidente" ? "Incidente" : clase;

function Suceso({ suceso, ahora }: { suceso: SucesoDelTablero; ahora: Date }) {
  const idTitulo = useId();
  const estado = estadoDelSuceso(suceso.estado);
  const investigacion = investigacionDelSuceso(suceso.investigacion);
  const relojes = relojesPorUrgencia(suceso.relojes, ahora);
  return (
    <article
      className="sucesos-tablero__suceso"
      aria-labelledby={idTitulo}
      // Recibe el foco al llegar con «Ver más», sin sumarse al recorrido del teclado (WCAG 2.4.3).
      tabIndex={-1}
      data-suceso={suceso.id}
    >
      <header className="sucesos-tablero__cabeza">
        <h3 className="sucesos-tablero__numero" id={idTitulo}>
          <a className="sucesos-tablero__enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}`}>
            Suceso {suceso.numero}
          </a>
        </h3>
        <Insignia tono={estado.tono} punto>
          {estado.texto}
        </Insignia>
        <Insignia tono={investigacion.tono}>{investigacion.texto}</Insignia>
        <Recurrencia suceso={suceso} />
      </header>
      <p className="sucesos-tablero__lugar">
        {gravedadDe(suceso.gravedad)?.nombre ?? nombreDeClase(suceso.clase)} · {ubicacionDe(suceso)} ·{" "}
        <time dateTime={suceso.horaSuceso}>{fechaHora(suceso.horaSuceso)}</time>
      </p>
      {relojes.length === 0 ? (
        <p className="sucesos-detalle__nota">Sin relojes pendientes.</p>
      ) : (
        <ul className="sucesos-tablero__relojes" aria-label={`Relojes de ${suceso.numero}`}>
          {relojes.map((r) => (
            <li key={r.clave} className="sucesos-tablero__reloj">
              <EstadoDeReloj estado={r.estado} />
              <Reloj reloj={r} ahora={ahora} />
              {r.exposicion && (
                <p className="sucesos-tablero__exposicion">
                  <b>{r.exposicion.rotulo}:</b> {textoDeExposicion(r.exposicion)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function Reloj({ reloj, ahora }: { reloj: RelojEvaluado; ahora: Date }) {
  // Contrato 24.3.1: la hora declarada sin validar no es cumplido ni vencido (T1-172). No se dibuja el reloj que corre
  // (se pondría en rojo como vencido): un renglón quieto con la norma y la hora declarada.
  if (reloj.estado === "a_validar" && reloj.aValidarEn) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: no es un formulario; role="group" nombra el renglón, como el reloj.
      <div role="group" aria-label={reloj.nombre} className="sucesos-tablero__a-validar">
        <p className="sucesos-tablero__a-validar-nombre">
          {reloj.nombre}
          <span className="sucesos-tablero__a-validar-norma">{reloj.norma}</span>
        </p>
        <p className="sucesos-tablero__a-validar-pie">
          Envío declarado <time dateTime={reloj.aValidarEn}>{fechaHora(reloj.aValidarEn)}</time>, a validar por otro
          usuario
        </p>
      </div>
    );
  }
  return (
    <RelojDePlazo
      compacto
      nombre={reloj.nombre}
      norma={reloj.norma}
      inicio={new Date(reloj.inicio)}
      vence={new Date(reloj.vence)}
      cumplido={reloj.cumplidoEn ? new Date(reloj.cumplidoEn) : null}
      // El mismo inicio del aviso que la insignia: la cinta y la insignia dicen el mismo estado (T1-156).
      avisoDesde={new Date(reloj.avisoDesde)}
      ahora={ahora}
    />
  );
}

/** El estado del reloj en palabras y con un ícono propio: nunca solo el color (DESIGN.md). */
function EstadoDeReloj({ estado }: { estado: EstadoDelReloj }) {
  const { texto, tono, icono } = ESTADOS_DE_RELOJ[estado];
  return (
    <span className="sucesos-estado-reloj" data-estado={estado}>
      <Insignia tono={tono}>
        <Icono nombre={icono} />
        {texto}
      </Insignia>
    </span>
  );
}

/** Íconos de trazo como los de Lucide (16 px, trazo 1,6), decorativos: el estado ya está dicho en el texto. */
const TRAZOS: Record<(typeof ESTADOS_DE_RELOJ)[EstadoDelReloj]["icono"], ReactNode> = {
  reloj: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  "reloj-de-arena": (
    <>
      <path d="M5 22h14M5 2h14" />
      <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
      <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
    </>
  ),
  alerta: (
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  cumplido: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  atraso: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </>
  ),
  "a-validar": (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01" />
    </>
  ),
};

function Icono({ nombre }: { nombre: keyof typeof TRAZOS }) {
  return (
    <svg className="sucesos-icono" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {TRAZOS[nombre]}
    </svg>
  );
}

// --- Recurrencia --------------------------------------------------------------------------------------------------

/** Si el suceso es recurrente en su km o su paso a nivel (SO-PE-001 V.2.1), con lo que trae el tablero; si no, nada. */
function Recurrencia({ suceso }: { suceso: SucesoDelTablero }) {
  if (!suceso.recurrencia) return <Insignia tono="neutro">Recurrencia sin datos</Insignia>;
  const texto = textoDelResumenDeRecurrencia(suceso.recurrencia, suceso.km);
  if (!texto) return null;
  return (
    <span className="sucesos-tablero__recurrencia">
      <Insignia tono="atencion">{texto}</Insignia>
    </span>
  );
}

// --- Indicadores --------------------------------------------------------------------------------------------------

type PropsDeIndicadores = {
  alcance: { linea: string | null; ramal: string | null };
  ahora: Date;
  cliente: Pedir;
};

// --- Consultas del módulo -----------------------------------------------------------------------------------------

/**
 * El parte diario, el registro semestral y el plan de respuesta (T1-40), con el texto de su miga (`index.ts`). Son de
 * lectura, así que la CNRT también los ve (técnico 10.2). Van en la columna lateral y no en el encabezado para no
 * adelantarse, en el orden del teclado, a los sucesos abiertos (T1-159).
 */
const CONSULTAS = [
  { ruta: "/parte-diario", texto: "Parte diario" },
  { ruta: "/registro-semestral", texto: "Registro semestral" },
  { ruta: "/plan-de-respuesta", texto: "Plan de respuesta" },
] as const;

function Consultas() {
  return (
    <Panel titulo="Consultas" detalle="De lectura · técnico 10.2">
      <nav aria-label="Consultas del módulo">
        <ul className="sucesos-consultas">
          {CONSULTAS.map((c) => (
            <li key={c.ruta}>
              <a className="sucesos-enlace" href={`${RAIZ_DEL_MODULO}${c.ruta}`}>
                {c.texto}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </Panel>
  );
}

/** Fecha `AAAA-MM-DD` como «dd/mm/aaaa». */
const fecha = (iso: string) => iso.split("-").reverse().join("/");

function Indicadores({ alcance, ahora, cliente }: PropsDeIndicadores) {
  const periodo = periodoDeIndicadores(ahora);
  const consulta: UseQueryResult<IndicadoresDelPeriodo> = useQuery({
    queryKey: ["sucesos", "indicadores", periodo.desde, periodo.hasta, alcance.linea, alcance.ramal],
    queryFn: ({ signal }) =>
      leer<IndicadoresDelPeriodo>(rutaDeIndicadores(periodo, alcance), { senal: signal, cliente }),
    staleTime: 10 * UN_MINUTO,
  });
  return (
    <Panel titulo="Indicadores" detalle="Últimos 12 meses · SO-PE-001 V.1.12">
      {consulta.isPending ? (
        <Cargando etiqueta="Cargando los indicadores…" lineas={4} />
      ) : consulta.isError ? (
        <EstadoError
          titulo="No pudimos traer los indicadores"
          {...(sePuedeReintentar(consulta.error) && { alReintentar: () => void consulta.refetch() })}
          reintentando={consulta.isFetching}
        >
          {mensajeDe(consulta.error)}
        </EstadoError>
      ) : (
        <div className="sucesos-detalle__pila">
          <p className="sucesos-detalle__nota">
            Sucesos ocurridos del {fecha(consulta.data.periodo.desde)} al {fecha(consulta.data.periodo.hasta)}.
          </p>
          <dl className="sucesos-ficha sucesos-ficha--cuentas" aria-label="Por clase">
            <Fila termino="Total de sucesos" valor={consulta.data.total} />
            {consulta.data.porClase.map((c) => (
              <Fila key={c.id} termino={c.nombre} valor={c.cantidad} />
            ))}
          </dl>
          <dl className="sucesos-ficha sucesos-ficha--cuentas" aria-label="Por gravedad">
            {consulta.data.porGravedad.map((g) => (
              <Fila key={g.id} termino={g.nombre} valor={g.cantidad} />
            ))}
          </dl>
        </div>
      )}
    </Panel>
  );
}

function Fila({ termino, valor }: { termino: string; valor: number }) {
  return (
    <div className="sucesos-ficha__fila">
      <dt>{termino}</dt>
      <dd className="sucesos-mono">{valor}</dd>
    </div>
  );
}
