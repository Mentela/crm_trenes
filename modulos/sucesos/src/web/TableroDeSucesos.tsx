// Tablero de sucesos (T1-38), migrado de la demo (paginas/Tablero.tsx, componentes/Reloj.tsx y componentes/Alertas.tsx)
// sobre @crm/ui y las rutas de T1-34 y T1-35. Es el panorama del centro de control: los sucesos abiertos que el usuario
// ve, por el vencimiento más próximo (REQ-SUC-034; SO-PE-001 V.7), cada uno con sus relojes del más comprometido al
// cumplido, la exposición de referencia de los vencidos (REQ-SUC-036; anexo IV 3, nunca exigible) y si es recurrente
// en su km o su paso a nivel (REQ-SUC-035; SO-PE-001 V.2.1). Al costado, los indicadores de los últimos 12 meses.
//
// Se actualiza sin recargar: la hora corre cada 30 s y cada reloj cambia de estado solo (con la misma regla que el
// servidor), y el tablero se vuelve a leer cada minuto para traer sucesos nuevos y cumplimientos. El estado de cada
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
import { keepPreviousData, type UseQueryResult, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { gravedad as gravedadDe } from "../dominio/catalogos.ts";
import { leer } from "./api.ts";
import { CampoDeSeleccion, Encabezado, RAIZ_DEL_MODULO, useAlcanceDeLaVista } from "./comun.tsx";
import { estadoDelSuceso, fechaHora, ubicacionDe } from "./detalle.ts";
import {
  ESTADOS_DE_RELOJ,
  type EscenariosDePeaje,
  type EstadoDelReloj,
  type IndicadoresDelPeriodo,
  type PaginaDelTablero,
  periodoDeIndicadores,
  type RecurrenciaDelSuceso,
  type RelojEvaluado,
  RUTA_DE_ESCENARIOS,
  relojesPorUrgencia,
  resumenDelTablero,
  rutaDeIndicadores,
  rutaDelTablero,
  rutaDeRecurrencia,
  type SucesoDelTablero,
  textoDeExposicion,
  textoDeRecurrencia,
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
const BAJADA = "Los sucesos abiertos con sus relojes, el vencimiento más próximo primero.";

const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los datos. Probá de nuevo.";

/** Sin sesión o sin permiso, reintentar da lo mismo: no se ofrece. */
const sePuedeReintentar = (error: unknown) =>
  !(error instanceof ErrorDeApi && (error.estado === 401 || error.estado === 403));

const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export default function TableroDeSucesos({ ahora, cliente = pedir, refresco = UN_MINUTO }: Props) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const alcance = useAlcanceDeLaVista();
  const [escenario, setEscenario] = useState("");

  const escenarios = useQuery({
    queryKey: ["sucesos", "escenarios-de-peaje"],
    queryFn: ({ signal }) => leer<EscenariosDePeaje>(RUTA_DE_ESCENARIOS, { senal: signal, cliente }),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const tablero = useInfiniteQuery({
    queryKey: ["sucesos", "tablero", alcance.linea, alcance.ramal, escenario],
    queryFn: ({ signal, pageParam }) =>
      leer<PaginaDelTablero>(rutaDelTablero({ ...alcance, escenario, despuesDe: pageParam }), {
        senal: signal,
        cliente,
        prohibido: PROHIBIDO,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (ultima) => ultima.siguiente ?? undefined,
    refetchInterval: refresco,
    // Al cambiar de escenario se sigue viendo el tablero anterior hasta que llega el nuevo.
    placeholderData: keepPreviousData,
  });

  const selector = (
    <CampoDeSeleccion
      etiqueta="Escenario de peaje"
      ayuda="Valúa en US$ la exposición de referencia (anexo IV 3)."
      vacia="Tope de la línea de cada suceso"
      opciones={(escenarios.data?.escenarios ?? []).map((e) => ({ valor: e.id, texto: `${e.nombre} (${e.norma})` }))}
      value={escenario}
      onChange={(evento) => setEscenario(evento.target.value)}
    />
  );

  // Las consultas del módulo no dependen del tablero: se enlazan también mientras carga o si falla (T1-159).
  if (tablero.isPending) {
    return (
      <>
        <Encabezado titulo="Tablero de sucesos" bajada={BAJADA} />
        <Cargando etiqueta="Cargando el tablero…" lineas={6} />
        <Consultas />
      </>
    );
  }
  // Solo sin nada leído el error tapa la página: si falla una lectura periódica, queda lo último que se leyó.
  if (tablero.isError && !tablero.data) {
    return (
      <>
        <Encabezado titulo="Tablero de sucesos" bajada={BAJADA} />
        <EstadoError
          titulo="No pudimos traer el tablero"
          {...(sePuedeReintentar(tablero.error) && { alReintentar: () => void tablero.refetch() })}
          reintentando={tablero.isFetching}
        >
          {mensajeDe(tablero.error)}
        </EstadoError>
        <Consultas />
      </>
    );
  }

  const paginas = tablero.data.pages;
  const sucesos = paginas.flatMap((p) => p.sucesos);
  const advertencia = paginas[0]?.advertencia;
  const resumen = resumenDelTablero(sucesos, instante);
  const donde = alcance.linea
    ? ` en ${nombreDeLinea(alcance.linea)}${alcance.ramal ? ` · ramal ${alcance.ramal}` : ""}`
    : "";

  return (
    <>
      <Encabezado
        titulo="Tablero de sucesos"
        bajada={
          <>
            <b>{plural(resumen.sucesos, "suceso abierto", "sucesos abiertos")}</b>
            {tablero.hasNextPage && " a la vista (hay más)"}
            {donde}
            {resumen.sucesos > 0 && (
              <>
                {" "}
                con <b>{plural(resumen.vencidos, "reloj vencido", "relojes vencidos")}</b> y{" "}
                <b>{resumen.porVencer} por vencer</b>
              </>
            )}
            . Relojes a las <time dateTime={instante.toISOString()}>{fechaHora(instante.toISOString())}</time>; se
            actualiza solo.
            {tablero.isRefetchError && (
              <span className="sucesos-tablero__desactualizado" role="status">
                {" "}
                No pudimos actualizar el tablero: se ve lo último que se leyó. Se vuelve a intentar solo.
              </span>
            )}
          </>
        }
        extra={selector}
      />
      <div className="sucesos-detalle">
        <div className="sucesos-detalle__principal">
          <Panel
            titulo="Sucesos abiertos"
            detalle="Por el vencimiento más próximo · SO-PE-001 V.7"
            alRas={sucesos.length > 0}
          >
            {sucesos.length === 0 ? (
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
              <>
                <ol className="sucesos-tablero" aria-label="Sucesos abiertos">
                  {sucesos.map((s) => (
                    <li key={s.id}>
                      <Suceso suceso={s} ahora={instante} cliente={cliente} />
                    </li>
                  ))}
                </ol>
                {tablero.hasNextPage && (
                  <div className="sucesos-tablero__mas">
                    <Boton cargando={tablero.isFetchingNextPage} onClick={() => void tablero.fetchNextPage()}>
                      Ver más sucesos
                    </Boton>
                  </div>
                )}
              </>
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

function Suceso({ suceso, ahora, cliente }: { suceso: SucesoDelTablero; ahora: Date; cliente: Pedir }) {
  const idTitulo = useId();
  const estado = estadoDelSuceso(suceso.estado);
  const relojes = relojesPorUrgencia(suceso.relojes, ahora);
  return (
    <article className="sucesos-tablero__suceso" aria-labelledby={idTitulo}>
      <header className="sucesos-tablero__cabeza">
        <h3 className="sucesos-tablero__numero" id={idTitulo}>
          <a className="sucesos-tablero__enlace" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(suceso.id)}`}>
            Suceso {suceso.numero}
          </a>
        </h3>
        <Insignia tono={estado.tono} punto>
          {estado.texto}
        </Insignia>
        <Recurrencia id={suceso.id} cliente={cliente} />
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

/** Si el suceso es recurrente en su km o su paso a nivel (SO-PE-001 V.2.1); mientras llega o si no lo es, nada. */
function Recurrencia({ id, cliente }: { id: string; cliente: Pedir }) {
  const consulta = useQuery({
    queryKey: ["sucesos", id, "recurrencia"],
    queryFn: ({ signal }) => leer<RecurrenciaDelSuceso>(rutaDeRecurrencia(id), { senal: signal, cliente }),
    staleTime: 10 * UN_MINUTO,
  });
  if (consulta.isError) return <Insignia tono="neutro">Recurrencia sin datos</Insignia>;
  const texto = consulta.data ? textoDeRecurrencia(consulta.data) : null;
  return texto ? <Insignia tono="atencion">{texto}</Insignia> : null;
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
