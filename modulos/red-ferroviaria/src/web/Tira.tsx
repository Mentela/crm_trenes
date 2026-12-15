// La tira del ramal a una fecha (REQ-RED-001, REQ-RED-005 y REQ-RED-035; técnico 25.3.7.10: toda ubicación por ramal
// y km): cada tramo concesionado en su lugar por km con la situación que regía, y las estaciones, los pasos a nivel y
// las obras de arte a lo largo del ramal. Un ramal descendente (técnico anexo III: el F1 de Belgrano) se dibuja en su
// sentido, del km mayor al menor. Tocar un tramo, una fila o escribir un km abre la ficha de esa ubicación.
import {
  Boton,
  Campo,
  Cargando,
  type Columna,
  clasesDeBoton,
  EstadoError,
  EstadoVacio,
  Panel,
  type PropsDePagina,
  Tabla,
  useAlcance,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import {
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { obtenerRamalALaFecha, obtenerRamales, obtenerSituaciones } from "./api.ts";
import { Encabezado, mensajeDe } from "./comun.tsx";
import { FichaDeLaUbicacion } from "./Ficha.tsx";
import {
  armarTira,
  type Cercania,
  type ClaveDeSituacion,
  type Tira as DatosDeLaTira,
  distanciaCorta,
  type Extension,
  esFecha,
  fechaCorta,
  hoyEnArgentina,
  kmCorto,
  kmEnElTramo,
  kmMedio,
  leerKm,
  type Marca,
  NOMBRE_DE_MARCA,
  nombreDeRamal,
  ramalesDeLaVista,
  ramalQueRige,
  rangoDeKm,
  rutaDeLaFicha,
  type SegmentoDeLaTira,
  type TipoDeMarca,
  type TramoDeLaTira,
  type UbicacionPedida,
  VISTA_DE_SITUACION,
} from "./modelo.ts";

/**
 * Variables de CSS para ubicar algo en la tira: la columna de la grilla y porcentajes que salen del km; el estilo vive
 * en red.css (ninguna medida ni color suelto en el componente, ADR 0005).
 */
const variables = (valores: Record<`--${string}`, string | number>) => valores as CSSProperties;

/**
 * Las columnas de la grilla de la tira (T1-101): una por segmento, con su peso en km. Un tramo no baja del ancho mínimo
 * (el área táctil en pantallas táctiles), así un tramo corto se puede tocar y no se pisa con el de al lado; un hueco
 * sin tramo puede quedar en cero.
 */
const columnasDeLaGrilla = (segmentos: readonly SegmentoDeLaTira[]) =>
  segmentos.map((s) => `minmax(${s.tramoId === null ? "0" : "var(--red-tramo-minimo)"}, ${s.peso}fr)`).join(" ");

/**
 * Lo que puede abrir la ficha lleva una clave estable (el tramo, la marca o el campo del km), que sobrevive a que la tira
 * se vuelva a dibujar con otra fecha: al cerrar la ficha, el foco se busca por ella (T1-169; WCAG 2.4.3).
 */
const ATRIBUTO_DE_ORIGEN = "data-origen-de-ficha";
const origenDeLaFicha = (clave: string) => ({ [ATRIBUTO_DE_ORIGEN]: clave });

/** Lo que tenía el foco al abrir la ficha, y su clave estable si la tiene. */
type OrigenDelFoco = { elemento: HTMLElement; clave: string | null };

/**
 * Devuelve el foco al cerrar la ficha (T1-169; WCAG 2.4.3): al mismo elemento si sigue en la página; si la tira se
 * volvió a dibujar (otra fecha), al que tiene su misma clave; y si ya no está (el tramo no regía a la fecha nueva, o la
 * tira todavía carga), al título de la tira. Nunca lo deja caer en el `body`.
 */
function devolverElFoco(origen: OrigenDelFoco | null, tira: HTMLElement | null) {
  if (origen?.elemento.isConnected) {
    origen.elemento.focus();
    return;
  }
  const clave = origen?.clave;
  const mismo = clave
    ? [...document.querySelectorAll<HTMLElement>(`[${ATRIBUTO_DE_ORIGEN}]`)].find(
        (e) => e.getAttribute(ATRIBUTO_DE_ORIGEN) === clave,
      )
    : undefined;
  if (mismo) {
    mismo.focus();
    return;
  }
  const titulo = tira?.querySelector<HTMLElement>(".panel__titulo");
  if (!titulo) return;
  titulo.tabIndex = -1;
  titulo.focus();
}

/** Una ubicación elegida en la tira: la fecha es siempre la de la pantalla, así la ficha sigue a la fecha. */
type Elegida = { ramal: string; km: number };

const nombreDeTipo = (tipo: TipoDeMarca) => {
  const { uno } = NOMBRE_DE_MARCA[tipo];
  return uno.charAt(0).toUpperCase() + uno.slice(1);
};

const TIPOS_DE_MARCA: readonly TipoDeMarca[] = ["estacion", "paso-a-nivel", "obra-de-arte"];

const extensionEnPalabras = (e: Extension) => `km ${kmCorto(e.inicio)} → ${kmCorto(e.fin)} · ${e.sentido}`;

function Leyenda({ tira }: { tira: DatosDeLaTira }) {
  const presentes = new Set(tira.tramos.map((t) => t.situacion));
  const situaciones = (Object.keys(VISTA_DE_SITUACION) as ClaveDeSituacion[]).filter((s) => presentes.has(s));
  const marcas = TIPOS_DE_MARCA.filter((tipo) => tira.marcas.some((m) => m.tipo === tipo));
  return (
    <div className="red-tira__leyendas">
      <ul className="red-tira__leyenda" aria-label="Situación del tramo">
        {situaciones.map((s) => (
          <li key={s}>
            <span className={`red-tira__muestra red-tira__tramo--${s}`} aria-hidden="true" />
            {VISTA_DE_SITUACION[s].texto}
          </li>
        ))}
      </ul>
      {marcas.length > 0 && (
        <ul className="red-tira__leyenda" aria-label="Marcas sobre la tira">
          {marcas.map((tipo) => (
            <li key={tipo}>
              <span
                className={`red-tira__marca red-tira__marca--${tipo} red-tira__marca--muestra`}
                aria-hidden="true"
              />
              {nombreDeTipo(tipo)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * El dibujo del ramal: un carril con una marca por estación, PaN u OdA y la pista con los tramos. El dibujo es una
 * imagen con su descripción en palabras; encima, cada tramo es un botón: con el puntero abre la ficha del km tocado y
 * con el teclado la del km medio del tramo.
 */
function Dibujo({ tira, alElegir }: { tira: DatosDeLaTira; alElegir: (km: number) => void }) {
  const extension = tira.extension as Extension;
  // Con el puntero, el km tocado dentro del tramo; con el teclado (sin coordenadas), el km medio.
  const alTocar = (tramo: TramoDeLaTira) => (evento: MouseEvent<HTMLButtonElement>) => {
    const caja = evento.currentTarget.getBoundingClientRect();
    if (evento.detail === 0 || caja.width === 0) {
      alElegir(kmMedio(tramo));
      return;
    }
    alElegir(kmEnElTramo(tramo, (evento.clientX - caja.left) / caja.width, extension));
  };
  return (
    <figure className="red-tira">
      <div className="red-tira__lienzo" style={variables({ "--columnas": columnasDeLaGrilla(tira.segmentos) })}>
        <div className="red-tira__dibujo" role="img" aria-label={tira.descripcion}>
          <div className="red-tira__carril">
            {tira.marcas.map((m: Marca) => (
              <span
                key={m.clave}
                className={`red-tira__marca red-tira__marca--${m.tipo}`}
                style={variables({ "--columna": m.columna, "--en": `${m.enColumna}%` })}
                title={`${m.nombre} · km ${kmCorto(m.km)}`}
              />
            ))}
          </div>
          <div className="red-tira__pista">
            {tira.tramos.map((t) => (
              <span
                key={t.tramoId}
                className={`red-tira__tramo red-tira__tramo--${t.situacion}`}
                style={variables({ "--columna": t.columna })}
              />
            ))}
          </div>
        </div>
        <div className="red-tira__botones">
          {tira.tramos.map((t) => (
            <button
              key={t.tramoId}
              type="button"
              className="red-tira__boton"
              style={variables({ "--columna": t.columna })}
              aria-label={`Tramo ${rangoDeKm(t.kmDesde, t.kmHasta)}, ${VISTA_DE_SITUACION[t.situacion].texto.toLowerCase()}: ver la ficha`}
              {...origenDeLaFicha(`tramo:${t.tramoId}`)}
              title={`${rangoDeKm(t.kmDesde, t.kmHasta)} · ${VISTA_DE_SITUACION[t.situacion].texto}`}
              onClick={alTocar(t)}
            />
          ))}
        </div>
      </div>
      <figcaption className="red-tira__escala">
        <span className="mono">km {kmCorto(extension.inicio)}</span>
        <span className="red-tira__sentido">
          {extension.sentido === "descendente" ? "Progresivas descendentes" : "Progresivas ascendentes"}
        </span>
        <span className="mono">km {kmCorto(extension.fin)}</span>
      </figcaption>
    </figure>
  );
}

/** Ir a la ficha de un km escrito a mano: con coma decimal, con las reglas del km del dominio. */
function IrAUnKm({ alElegir }: { alElegir: (km: number) => void }) {
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | undefined>();
  const alEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const leido = leerKm(texto);
    if ("error" in leido) {
      setError(leido.error);
      return;
    }
    setError(undefined);
    alElegir(leido.km);
  };
  return (
    <form className="red-tira__ir" aria-label="Ficha de un km" onSubmit={alEnviar} noValidate>
      <Campo
        etiqueta="Km"
        km
        inputMode="decimal"
        autoComplete="off"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        ayuda="Con coma decimal, por ejemplo 12,345."
        {...origenDeLaFicha("ir-a-un-km:campo")}
        {...(error ? { error } : {})}
      />
      <Boton type="submit" variante="primario" {...origenDeLaFicha("ir-a-un-km:boton")}>
        Ver la ficha
      </Boton>
    </form>
  );
}

function columnas(alElegir: (km: number) => void): readonly Columna<Marca>[] {
  return [
    {
      clave: "km",
      titulo: "Km",
      celda: (m) => (
        <button
          type="button"
          className="red-tira__km mono"
          aria-label={`km ${kmCorto(m.km)}: ver la ficha de ${m.nombre}`}
          {...origenDeLaFicha(`marca:${m.clave}`)}
          onClick={() => alElegir(m.km)}
        >
          km {kmCorto(m.km)}
        </button>
      ),
    },
    {
      clave: "tipo",
      titulo: "Qué",
      celda: (m) => (
        <span className="red-tira__tipo">
          <span className={`red-tira__marca red-tira__marca--${m.tipo} red-tira__marca--muestra`} aria-hidden="true" />
          {nombreDeTipo(m.tipo)}
        </span>
      ),
    },
    { clave: "nombre", titulo: "Nombre", celda: (m) => m.nombre },
    { clave: "detalle", titulo: "Detalle", amplia: true, celda: (m) => m.detalle },
  ];
}

/**
 * La ficha abierta desde la tira: al montarse lleva el foco a su título, para que el teclado y el lector lleguen ahí.
 * Va con `key` por ubicación: otra ubicación la vuelve a montar y el foco vuelve al título.
 */
function FichaAbierta({ ubicacion, alCerrar }: { ubicacion: UbicacionPedida; alCerrar: () => void }) {
  const contenedor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const titulo = contenedor.current?.querySelector<HTMLElement>(".panel__titulo");
    if (!titulo) return;
    titulo.tabIndex = -1;
    titulo.focus();
  }, []);
  return (
    <div ref={contenedor} className="red-tira__ficha">
      <Panel
        titulo={`Ficha del km ${kmCorto(ubicacion.km)}`}
        detalle={`Ramal ${nombreDeRamal(ubicacion.ramal)} · al ${fechaCorta(ubicacion.fecha)}`}
        accion={
          <div className="red-tira__acciones">
            <a className={clasesDeBoton("fantasma", "chico")} href={rutaDeLaFicha(ubicacion)}>
              Abrir la ficha en su página
            </a>
            <Boton variante="fantasma" tamano="chico" onClick={alCerrar}>
              Cerrar la ficha
            </Boton>
          </div>
        }
      >
        <FichaDeLaUbicacion ubicacion={ubicacion} />
      </Panel>
    </div>
  );
}

/**
 * Si el ramal es más largo que el radio máximo de la ficha, lo que hay a lo largo se pidió hasta ahí: la tabla puede
 * no tener todo y se dice (T1-101), con desde dónde y hasta qué distancia se buscó.
 */
function AvisoDeCercania({ cercania }: { cercania: Cercania }) {
  return (
    <p className="red-tira__aviso" role="note">
      Este listado puede estar incompleto: el ramal es más largo de lo que abarca una consulta, y muestra lo que hay a
      hasta {distanciaCorta(cercania.distanciaKm)} del km {kmCorto(cercania.km)}. Para lo que falte, abrí la ficha de un
      km.
    </p>
  );
}

export default function Tira(_: PropsDePagina) {
  const { actual } = useAlcance();
  const idRamal = useId();
  const [textoDeFecha, setTextoDeFecha] = useState(() => hoyEnArgentina());
  const [fecha, setFecha] = useState(textoDeFecha);
  const [elegido, setElegido] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<Elegida | null>(null);
  /** Lo que tenía el foco al abrir la ficha: al cerrarla, el foco vuelve ahí o a su par redibujado (WCAG 2.4.3). */
  const origenDelFoco = useRef<OrigenDelFoco | null>(null);
  /** El panel de la tira: si el origen ya no está, el foco va a su título. */
  const regionDeLaTira = useRef<HTMLDivElement>(null);

  const ramales = useQuery({ queryKey: ["red", "ramales"], queryFn: ({ signal }) => obtenerRamales(signal) });
  const lineas = useMemo(
    () => (ramales.data ? ramalesDeLaVista(ramales.data, actual?.linea ?? null) : []),
    [ramales.data, actual?.linea],
  );
  const ramal = ramalQueRige(lineas, elegido, actual?.ramal ?? null);
  const tramos = useQuery({
    queryKey: ["red", "ramal-a-la-fecha", fecha, ramal],
    queryFn: ({ signal }) => obtenerRamalALaFecha(fecha, ramal as string, signal),
    enabled: ramal !== null,
  });
  // La situación de todos los tramos en un solo pedido, aparte: si falla, la tira se dibuja igual y lo dice (T1-101).
  const situaciones = useQuery({
    queryKey: ["red", "situaciones", fecha, ramal],
    queryFn: ({ signal }) => obtenerSituaciones(fecha, ramal as string, signal),
    enabled: ramal !== null,
  });
  const situacionesFallaron = situaciones.isError;
  const datos = useMemo(() => {
    if (!ramal || !tramos.data) return undefined;
    if (!situaciones.data && !situacionesFallaron) return undefined;
    return armarTira({
      ramal,
      tramos: tramos.data.tramos,
      situaciones: situacionesFallaron ? null : (situaciones.data ?? null),
      cercanos: tramos.data.cercanos,
    });
  }, [ramal, tramos.data, situaciones.data, situacionesFallaron]);

  // La ficha abierta es de un ramal: al cambiar de ramal se cierra. Al cambiar la fecha se recarga a la nueva.
  if (abierta && abierta.ramal !== ramal) setAbierta(null);
  const ubicacion: UbicacionPedida | null = abierta ? { fecha, ...abierta } : null;
  const abrirLaFicha = useCallback(
    (km: number) => {
      if (!ramal) return;
      const activo = document.activeElement;
      origenDelFoco.current =
        activo instanceof HTMLElement && activo !== document.body
          ? { elemento: activo, clave: activo.getAttribute(ATRIBUTO_DE_ORIGEN) }
          : null;
      setAbierta({ ramal, km });
    },
    [ramal],
  );
  const cerrarLaFicha = () => {
    setAbierta(null);
    const origen = origenDelFoco.current;
    origenDelFoco.current = null;
    devolverElFoco(origen, regionDeLaTira.current);
  };
  const columnasDeLaTabla = useMemo(() => columnas(abrirLaFicha), [abrirLaFicha]);

  const nombre = ramal ? nombreDeRamal(ramal) : "";
  const errorDeFecha = esFecha(textoDeFecha) ? undefined : "Elegí una fecha: la red se lee siempre a un día.";

  let cuerpo: ReactNode;
  if (ramales.isPending) {
    cuerpo = <Cargando etiqueta="Cargando los ramales…" lineas={2} />;
  } else if (ramales.isError) {
    cuerpo = (
      <EstadoError
        titulo="No pudimos traer los ramales"
        alReintentar={() => void ramales.refetch()}
        reintentando={ramales.isFetching}
      >
        {mensajeDe(ramales.error)}
      </EstadoError>
    );
  } else if (!ramal) {
    cuerpo = (
      <EstadoVacio titulo="No tenés ramales para ver" nivel={2}>
        Tu usuario no tiene ramales de la red en su alcance, o la red todavía no se cargó. El alcance lo da quien
        administra los accesos; los ramales entran con la importación del anexo I del PBCP de cada línea.
      </EstadoVacio>
    );
  } else {
    cuerpo = (
      <>
        <search className="red-filtros" aria-label="Ramal y fecha">
          <div className="campo">
            <label className="campo__etiqueta" htmlFor={idRamal}>
              Ramal
            </label>
            <select
              id={idRamal}
              className="campo__control red-selector"
              value={ramal}
              onChange={(e) => setElegido(e.target.value)}
            >
              {lineas.map((l) => (
                <optgroup key={l.codigo} label={l.nombre}>
                  {l.ramales.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nombre}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <Campo
            etiqueta="Red al"
            type="date"
            value={textoDeFecha}
            onChange={(e) => {
              setTextoDeFecha(e.target.value);
              if (esFecha(e.target.value)) setFecha(e.target.value);
            }}
            {...(errorDeFecha ? { error: errorDeFecha } : { ayuda: "Hora argentina. La red de ese día." })}
          />
        </search>
        <div ref={regionDeLaTira} className="red-tira__region">
          <Panel
            titulo={`Ramal ${nombre}`}
            detalle={datos?.extension ? extensionEnPalabras(datos.extension) : undefined}
          >
            {tramos.isPending ? (
              <Cargando etiqueta={`Cargando la tira del ramal ${nombre}…`} lineas={3} />
            ) : tramos.isError ? (
              <EstadoError
                titulo={`No pudimos cargar la tira del ramal ${nombre}`}
                alReintentar={() => void tramos.refetch()}
                reintentando={tramos.isFetching}
              >
                {mensajeDe(tramos.error)}
              </EstadoError>
            ) : tramos.data.tramos.length === 0 ? (
              <EstadoVacio titulo={`El ramal ${nombre} no tenía tramos concesionados el ${fechaCorta(fecha)}`}>
                Probá con otra fecha. Los tramos entran con la importación del anexo I del PBCP de cada línea, o con un
                acto de afectación del Concedente (PBCG 3.2.2.1).
              </EstadoVacio>
            ) : !datos?.extension ? (
              <Cargando etiqueta={`Cargando la tira del ramal ${nombre}…`} lineas={3} />
            ) : (
              <>
                {situacionesFallaron && (
                  <EstadoError
                    titulo="No pudimos traer la situación de los tramos"
                    alReintentar={() => void situaciones.refetch()}
                    reintentando={situaciones.isFetching}
                  >
                    {mensajeDe(situaciones.error)} La tira muestra los tramos y lo que hay a lo largo, sin su situación.
                  </EstadoError>
                )}
                <Leyenda tira={datos} />
                <Dibujo tira={datos} alElegir={abrirLaFicha} />
                <IrAUnKm alElegir={abrirLaFicha} />
              </>
            )}
          </Panel>
        </div>
        {ubicacion && (
          <FichaAbierta key={`${ubicacion.ramal}|${ubicacion.km}`} ubicacion={ubicacion} alCerrar={cerrarLaFicha} />
        )}
        {datos?.extension && (
          <Panel
            titulo="A lo largo del ramal"
            detalle={`${datos.marcas.length} ${datos.marcas.length === 1 ? "elemento" : "elementos"}, en el sentido del ramal`}
            alRas
          >
            {tramos.data?.cercania && !tramos.data.cercania.completa && (
              <AvisoDeCercania cercania={tramos.data.cercania} />
            )}
            <Tabla
              titulo="Lo que hay a lo largo del ramal"
              columnas={columnasDeLaTabla}
              claveDeFila={(m) => m.clave}
              estado={{ tipo: "listo", filas: datos.marcas }}
              vacio={{
                titulo: "No hay estaciones, pasos a nivel ni obras de arte cargados en este ramal",
                texto:
                  "Entran con la importación del anexo 2 (estaciones) y del anexo 1 del PBCP (pasos a nivel y obras de arte).",
              }}
            />
          </Panel>
        )}
      </>
    );
  }

  return (
    <>
      <Encabezado
        titulo="Tira del ramal"
        bajada={
          <>
            {ramal ? (
              <>
                El ramal <b>{nombre}</b> al <b>{fechaCorta(fecha)}</b>
              </>
            ) : (
              "Cada ramal de tu alcance a una fecha"
            )}
            : cada tramo concesionado con su situación, y las estaciones, los pasos a nivel y las obras de arte a lo
            largo de los km (PBCG 3.2.2.1; técnico 25.3.7.10). Tocá un tramo o un km para ver su ficha.
          </>
        }
      />
      {cuerpo}
    </>
  );
}
