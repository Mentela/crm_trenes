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
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { obtenerRamales, obtenerTira } from "./api.ts";
import { Encabezado, mensajeDe } from "./comun.tsx";
import { FichaDeLaUbicacion } from "./Ficha.tsx";
import {
  type ClaveDeSituacion,
  type Tira as DatosDeLaTira,
  type Extension,
  esFecha,
  fechaCorta,
  hoyEnArgentina,
  kmCorto,
  kmEnFraccion,
  kmMedio,
  leerKm,
  type Marca,
  NOMBRE_DE_MARCA,
  nombreDeRamal,
  ramalesDeLaVista,
  ramalQueRige,
  rangoDeKm,
  rutaDeLaFicha,
  type TipoDeMarca,
  type TramoDeLaTira,
  type UbicacionPedida,
  VISTA_DE_SITUACION,
} from "./modelo.ts";

/**
 * Variables de CSS para ubicar algo en la tira: solo porcentajes que salen del km; el estilo vive en red.css (ninguna
 * medida ni color suelto en el componente, ADR 0005).
 */
const variables = (valores: Record<`--${string}`, number>) =>
  Object.fromEntries(Object.entries(valores).map(([nombre, valor]) => [nombre, `${valor}%`])) as CSSProperties;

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
  const alTocar = (tramo: TramoDeLaTira) => (evento: MouseEvent<HTMLButtonElement>) => {
    const pista = evento.currentTarget.parentElement?.getBoundingClientRect();
    if (evento.detail === 0 || !pista || pista.width === 0) {
      alElegir(kmMedio(tramo));
      return;
    }
    const km = kmEnFraccion((evento.clientX - pista.left) / pista.width, extension);
    const [menor, mayor] = [Math.min(tramo.kmDesde, tramo.kmHasta), Math.max(tramo.kmDesde, tramo.kmHasta)];
    alElegir(Math.min(mayor, Math.max(menor, km)));
  };
  return (
    <figure className="red-tira">
      <div className="red-tira__lienzo">
        <div className="red-tira__dibujo" role="img" aria-label={tira.descripcion}>
          <div className="red-tira__carril">
            {tira.marcas.map((m: Marca) => (
              <span
                key={m.clave}
                className={`red-tira__marca red-tira__marca--${m.tipo}`}
                style={variables({ "--en": m.en })}
                title={`${m.nombre} · km ${kmCorto(m.km)}`}
              />
            ))}
          </div>
          <div className="red-tira__pista">
            {tira.tramos.map((t) => (
              <span
                key={t.tramoId}
                className={`red-tira__tramo red-tira__tramo--${t.situacion}`}
                style={variables({ "--desde": t.desde, "--largo": t.largo })}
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
              style={variables({ "--desde": t.desde, "--largo": t.largo })}
              aria-label={`Tramo ${rangoDeKm(t.kmDesde, t.kmHasta)}, ${VISTA_DE_SITUACION[t.situacion].texto.toLowerCase()}: ver la ficha`}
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
        {...(error ? { error } : {})}
      />
      <Boton type="submit" variante="primario">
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

export default function Tira(_: PropsDePagina) {
  const { actual } = useAlcance();
  const idRamal = useId();
  const [textoDeFecha, setTextoDeFecha] = useState(() => hoyEnArgentina());
  const [fecha, setFecha] = useState(textoDeFecha);
  const [elegido, setElegido] = useState<string | null>(null);
  const [ubicacion, setUbicacion] = useState<UbicacionPedida | null>(null);

  const ramales = useQuery({ queryKey: ["red", "ramales"], queryFn: ({ signal }) => obtenerRamales(signal) });
  const lineas = useMemo(
    () => (ramales.data ? ramalesDeLaVista(ramales.data, actual?.linea ?? null) : []),
    [ramales.data, actual?.linea],
  );
  const ramal = ramalQueRige(lineas, elegido, actual?.ramal ?? null);
  const tira = useQuery({
    queryKey: ["red", "tira", fecha, ramal],
    queryFn: ({ signal }) => obtenerTira(fecha, ramal as string, signal),
    enabled: ramal !== null,
  });
  const alElegir = (km: number) => ramal && setUbicacion({ fecha, ramal, km });
  const columnasDeLaTabla = useMemo(
    () => columnas((km) => ramal && setUbicacion({ fecha, ramal, km })),
    [fecha, ramal],
  );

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
    const datos = tira.data;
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
              onChange={(e) => {
                setElegido(e.target.value);
                setUbicacion(null);
              }}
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
        <Panel titulo={`Ramal ${nombre}`} detalle={datos?.extension ? extensionEnPalabras(datos.extension) : undefined}>
          {tira.isPending ? (
            <Cargando etiqueta={`Cargando la tira del ramal ${nombre}…`} lineas={3} />
          ) : tira.isError ? (
            <EstadoError
              titulo={`No pudimos cargar la tira del ramal ${nombre}`}
              alReintentar={() => void tira.refetch()}
              reintentando={tira.isFetching}
            >
              {mensajeDe(tira.error)}
            </EstadoError>
          ) : !datos?.extension ? (
            <EstadoVacio titulo={`El ramal ${nombre} no tenía tramos concesionados el ${fechaCorta(fecha)}`}>
              Probá con otra fecha. Los tramos entran con la importación del anexo I del PBCP de cada línea, o con un
              acto de afectación del Concedente (PBCG 3.2.2.1).
            </EstadoVacio>
          ) : (
            <>
              <Leyenda tira={datos} />
              <Dibujo tira={datos} alElegir={alElegir} />
              <IrAUnKm alElegir={alElegir} />
            </>
          )}
        </Panel>
        {ubicacion && (
          <FichaAbierta
            key={`${ubicacion.fecha}|${ubicacion.ramal}|${ubicacion.km}`}
            ubicacion={ubicacion}
            alCerrar={() => setUbicacion(null)}
          />
        )}
        {datos?.extension && (
          <Panel
            titulo="A lo largo del ramal"
            detalle={`${datos.marcas.length} ${datos.marcas.length === 1 ? "elemento" : "elementos"}, en el sentido del ramal`}
            alRas
          >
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
