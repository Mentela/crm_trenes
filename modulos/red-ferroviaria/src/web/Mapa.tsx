// El mapa de la red a una fecha (REQ-RED-024 y REQ-RED-005; circular 5, C62; PBCG 2.1.1.85 a 2.1.1.87): la capa de la
// concesión con el estado operativo de cada tramo, de la línea y el ramal elegidos en la barra de alcance. Debajo, la
// misma capa en una tabla (cada tramo con su estado y sus km), que es la alternativa accesible del dibujo y la que lista
// los tramos que todavía no tienen eje. El dibujo se carga aparte y con su propio límite de errores: si no llega o
// falla, la página y la tabla siguen; si la capa no llega, el error queda en su panel con reintento.
import {
  Boton,
  Campo,
  Cargando,
  type Columna,
  clasesDeBoton,
  EstadoError,
  EstadoVacio,
  Insignia,
  Panel,
  type PropsDePagina,
  Tabla,
  useAlcance,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { Component, type LazyExoticComponent, lazy, type ReactNode, Suspense, useMemo, useState } from "react";
import { obtenerCapa } from "./api.ts";
import { nombreDeLinea } from "./carga.ts";
import { Encabezado, mensajeDe } from "./comun.tsx";
import { importarModulo } from "./importarModulo.ts";
import {
  claveDeEstado,
  descripcionDeLaCapa,
  dibujoDeLaCapa,
  ESTADO_DEL_TRAMO,
  type FilaDeLaCapa,
  filasDeLaCapa,
  MOTIVO_SIN_GEOMETRIA,
} from "./mapa.ts";
import {
  distanciaCorta,
  esFecha,
  fechaCorta,
  hoyEnArgentina,
  kmMedio,
  nombreDeRamal,
  RAIZ_DEL_MODULO,
  rangoDeKm,
  rutaDeLaFicha,
} from "./modelo.ts";
import { urlParaReintentar } from "./reintentoDelDibujo.ts";

/** Un intento de cargar el dibujo: su número y la URL nueva con que pedirlo (`null` en el primero, por su import). */
type IntentoDelDibujo = { numero: number; url: string | null };

/** El componente del dibujo de un intento y si su archivo ya llegó (la promesa del `lazy` resolvió). */
type DibujoCargado = {
  Componente: LazyExoticComponent<typeof import("./DibujoDelMapa.tsx").default>;
  llego: () => boolean;
};

/**
 * El componente del dibujo, cargado aparte. Cada intento de carga crea un `lazy` nuevo: React guarda la promesa de un
 * `lazy`, también la fallida (T1-101). Y el navegador guarda el `import()` fallido de una URL: el reintento pide el
 * archivo con una URL nueva cuando la conoce (T1-169, ver reintentoDelDibujo.ts); si no la conoce, no hay reintento
 * con el mismo especificador (T1-228). Se marca que el archivo llegó al resolver la promesa, no por el texto del error.
 */
function dibujoCargado({ url }: IntentoDelDibujo): DibujoCargado {
  let llego = false;
  const Componente = lazy(async () => {
    const modulo = await (url === null
      ? import("./DibujoDelMapa.tsx")
      : (importarModulo(url) as Promise<typeof import("./DibujoDelMapa.tsx")>));
    llego = true;
    return modulo;
  });
  return { Componente, llego: () => llego };
}

/** Los orígenes de donde se puede volver a pedir el dibujo: el de la página y el de los chunks. */
const origenesDelDibujo = () =>
  [globalThis.location?.origin, new URL(import.meta.url).origin].filter(
    (origen): origen is string => typeof origen === "string" && origen !== "null",
  );

/** El error atrapado y cuántas veces se volvió a pintar con el archivo ya cargado (un reintento de carga crea otro `lazy`). */
type EstadoDelLimite = { error: unknown; fallo: boolean; repintados: number };

type PropsDelLimite = {
  children: ReactNode;
  /** El intento de carga que se está pintando (0, el primero). */
  intento: number;
  /** Si el archivo del dibujo de este intento llegó: con eso se sabe si lo que falló fue la carga o el pintado. */
  llego: () => boolean;
  /** Pide un intento de carga nuevo, con la URL nueva del archivo. */
  alReintentar: (url: string) => void;
};

const LA_TABLA_SIGUE = "La tabla de tramos de abajo tiene los mismos datos: cada tramo con su estado y sus km.";

/**
 * Si el dibujo no llega o falla al pintarse, lo dice y la tabla de abajo no se entera (técnico 25.2.14.2; REQ-RED-024:
 * la ubicación se lee igual sin el dibujo). Distingue qué falló (T1-228):
 * - la carga, y el error dice qué archivo: «Reintentar» lo pide con una URL nueva (T1-169);
 * - la carga, y el error no lo dice (Safari): pedirlo otra vez por el mismo `import()` devolvería el fallo guardado,
 *   así que ofrece recargar la página desde el primer fallo;
 * - el pintado, con el archivo ya cargado: «Reintentar» vuelve a pintar con el mismo módulo, sin pedirlo de nuevo.
 */
class LimiteDelDibujo extends Component<PropsDelLimite, EstadoDelLimite> {
  override state: EstadoDelLimite = { error: null, fallo: false, repintados: 0 };

  static getDerivedStateFromError(error: unknown): Partial<EstadoDelLimite> {
    return { error, fallo: true };
  }

  urlNueva = () => urlParaReintentar(this.state.error, this.props.intento + 1, origenesDelDibujo());

  volverAPedir = (url: string) => {
    this.props.alReintentar(url);
    this.setState({ error: null, fallo: false });
  };

  volverAPintar = () => this.setState(({ repintados }) => ({ error: null, fallo: false, repintados: repintados + 1 }));

  override render() {
    if (!this.state.fallo) return this.props.children;
    if (this.props.llego()) {
      return (
        <EstadoError titulo="No pudimos dibujar el mapa" alReintentar={this.volverAPintar}>
          {this.state.repintados > 0
            ? "Lo intentamos de nuevo y el mapa tampoco se pudo dibujar. Podés reintentar otra vez."
            : "El mapa no se pudo dibujar. Reintentá para volver a dibujarlo."}{" "}
          {LA_TABLA_SIGUE}
        </EstadoError>
      );
    }
    const url = this.urlNueva();
    if (url === null) {
      return (
        <EstadoError
          titulo="No pudimos dibujar el mapa"
          accion={
            <Boton variante="primario" onClick={() => window.location.reload()}>
              Recargar la página
            </Boton>
          }
        >
          El navegador no trajo el archivo del dibujo. Recargá la página para volver a pedirlo. {LA_TABLA_SIGUE}
        </EstadoError>
      );
    }
    return (
      <EstadoError titulo="No pudimos dibujar el mapa" alReintentar={() => this.volverAPedir(url)}>
        El navegador no trajo el archivo del dibujo. Reintentá para volver a pedirlo. {LA_TABLA_SIGUE}
      </EstadoError>
    );
  }
}

function Leyenda() {
  return (
    <ul className="red-tira__leyenda red-mapa__leyenda" aria-label="Estado del tramo">
      {(["operativo", "no-operativo"] as const).map((clave) => (
        <li key={clave}>
          <span className={`red-mapa__muestra red-mapa__muestra--${clave}`} aria-hidden="true" />
          {ESTADO_DEL_TRAMO[clave].texto}
        </li>
      ))}
    </ul>
  );
}

function columnas(fecha: string): readonly Columna<FilaDeLaCapa>[] {
  return [
    {
      clave: "ramal",
      titulo: "Ramal",
      celda: (f) => (
        <span className="red-mapa__ramal">
          <b>{nombreDeRamal(f.ramal)}</b>
          <span className="red-mapa__linea">{nombreDeLinea(f.linea)}</span>
        </span>
      ),
    },
    { clave: "km", titulo: "Km", celda: (f) => <span className="mono">{rangoDeKm(f.kmDesde, f.kmHasta)}</span> },
    {
      clave: "estado",
      titulo: "Estado",
      celda: (f) => {
        const vista = ESTADO_DEL_TRAMO[claveDeEstado(f)];
        return (
          <Insignia tono={vista.tono} punto>
            {vista.texto}
          </Insignia>
        );
      },
    },
    {
      clave: "eje",
      titulo: "Sobre el eje",
      celda: (f) =>
        f.motivo === null ? (
          <span className="mono">{distanciaCorta((f.longitudM ?? 0) / 1000)}</span>
        ) : (
          <Insignia tono="atencion">{MOTIVO_SIN_GEOMETRIA[f.motivo]}</Insignia>
        ),
    },
    {
      clave: "ficha",
      titulo: "Ficha",
      celda: (f) => (
        <a
          className={clasesDeBoton("fantasma", "chico")}
          href={rutaDeLaFicha({ fecha, ramal: f.ramal, km: kmMedio(f) })}
          aria-label={`Ver la ficha del ramal ${nombreDeRamal(f.ramal)}, ${rangoDeKm(f.kmDesde, f.kmHasta)}`}
        >
          Ver la ficha
        </a>
      ),
    },
  ];
}

export default function Mapa(_: PropsDePagina) {
  const { actual } = useAlcance();
  const linea = actual?.linea ?? null;
  const ramal = actual?.ramal ?? null;
  const [textoDeFecha, setTextoDeFecha] = useState(() => hoyEnArgentina());
  const [fecha, setFecha] = useState(textoDeFecha);
  const [intentoDelDibujo, setIntentoDelDibujo] = useState<IntentoDelDibujo>({ numero: 0, url: null });
  const { Componente: DibujoDelMapa, llego: dibujoLlego } = useMemo(
    () => dibujoCargado(intentoDelDibujo),
    [intentoDelDibujo],
  );

  const capa = useQuery({
    queryKey: ["red", "capa", fecha, linea],
    queryFn: ({ signal }) => obtenerCapa(fecha, linea, signal),
  });
  const filas = useMemo(() => (capa.data ? filasDeLaCapa(capa.data, ramal) : []), [capa.data, ramal]);
  const dibujo = useMemo(() => (capa.data ? dibujoDeLaCapa(capa.data, ramal) : null), [capa.data, ramal]);
  const columnasDeLaTabla = useMemo(() => columnas(fecha), [fecha]);
  const descripcion = descripcionDeLaCapa(filas, fecha);
  const errorDeFecha = esFecha(textoDeFecha) ? undefined : "Elegí una fecha: la red se lee siempre a un día.";
  const ambito = ramal
    ? `el ramal ${nombreDeRamal(ramal)}`
    : linea
      ? `la línea ${nombreDeLinea(linea)}`
      : "toda tu red";

  let cuerpoDelMapa: ReactNode;
  if (capa.isPending) {
    cuerpoDelMapa = <Cargando etiqueta="Cargando la capa de la concesión…" lineas={4} />;
  } else if (capa.isError) {
    cuerpoDelMapa = (
      <EstadoError
        titulo="No pudimos traer la capa de la concesión"
        alReintentar={() => void capa.refetch()}
        reintentando={capa.isFetching}
      >
        {mensajeDe(capa.error)}
      </EstadoError>
    );
  } else if (filas.length === 0) {
    cuerpoDelMapa = (
      <EstadoVacio titulo={`No había tramos concesionados de ${ambito} el ${fechaCorta(fecha)}`} nivel={3}>
        Probá con otra fecha o con otro alcance. Los tramos entran con la importación del anexo I del PBCP de cada
        línea, o con un acto de afectación del Concedente (PBCG 3.2.2.1).
      </EstadoVacio>
    );
  } else if (!dibujo) {
    cuerpoDelMapa = (
      <EstadoVacio titulo="Ningún tramo tiene todavía su eje georreferenciado" nivel={3}>
        El mapa se dibuja sobre el eje de cada ramal (técnico 25.2.14.2). La tabla de abajo lista los tramos y por qué
        no tienen geometría.
      </EstadoVacio>
    );
  } else {
    cuerpoDelMapa = (
      <>
        <Leyenda />
        <LimiteDelDibujo
          intento={intentoDelDibujo.numero}
          llego={dibujoLlego}
          alReintentar={(url) => setIntentoDelDibujo((anterior) => ({ numero: anterior.numero + 1, url }))}
        >
          <Suspense fallback={<Cargando etiqueta="Preparando el dibujo del mapa…" lineas={4} />}>
            <DibujoDelMapa dibujo={dibujo} fecha={fecha} descripcion={descripcion} />
          </Suspense>
        </LimiteDelDibujo>
      </>
    );
  }

  return (
    <>
      <Encabezado
        titulo="Mapa de la red"
        bajada={
          <>
            La capa de la concesión de <b>{ambito}</b> al <b>{fechaCorta(fecha)}</b>: cada tramo concesionado sobre su
            eje, con su estado operativo (circular 5, C62; PBCG 2.1.1.85 a 2.1.1.87). La tabla dice lo mismo en
            palabras.
          </>
        }
        extra={
          <a className={clasesDeBoton("secundario")} href={RAIZ_DEL_MODULO}>
            Ver la tira del ramal
          </a>
        }
      />
      <search className="red-filtros" aria-label="Fecha de la red">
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
      <Panel titulo="Capa de la concesión" detalle={capa.isSuccess && filas.length > 0 ? descripcion : undefined}>
        {cuerpoDelMapa}
      </Panel>
      {capa.isSuccess && filas.length > 0 && (
        <Panel
          titulo="Tramos de la capa"
          detalle={`${filas.length} ${filas.length === 1 ? "tramo" : "tramos"}, por ramal y km`}
          alRas
        >
          <Tabla
            titulo="Tramos de la capa con su estado y sus km"
            columnas={columnasDeLaTabla}
            claveDeFila={(f) => f.tramoId}
            estado={{ tipo: "listo", filas }}
            vacio={{ titulo: "No hay tramos en la capa" }}
          />
        </Panel>
      )}
    </>
  );
}
