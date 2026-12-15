// Registro semestral de accidentes e incidencias (T1-40), migrado de la demo (paginas/Registro.tsx) sobre @crm/ui y
// las rutas de T1-36. Es una consulta: los accidentes e incidencias de un semestre de la concesión (contado desde la
// TdP) con sus siete campos, a una fecha de corte, con la huella que permite verificar que el mismo corte da el mismo
// contenido, y el reloj de su remisión a la CNRT (REQ-SUC-014; técnico 8.4.1; contrato 7.6.5.1). El envío con
// constancia es de T1-72: acá el reloj nunca se da por cumplido.
import {
  Cargando,
  type Columna,
  EstadoError,
  EstadoVacio,
  LINEAS,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
  RelojDePlazo,
  Tabla,
  useAhora,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { leer } from "./api.ts";
import { CampoDeSeleccion, Encabezado, RAIZ_DEL_MODULO, useAlcanceDeLaVista } from "./comun.tsx";
import { clasificacionDe, fechaHora, ubicacionDe } from "./detalle.ts";
import { origenDe } from "./expediente.ts";
import {
  consecuenciasDe,
  diaLegible,
  type FilaDelRegistro,
  type RegistroDelSemestre,
  RUTA_DE_SEMESTRES,
  relojDeRemision,
  rutaDelRegistro,
  type SemestreElegible,
  type SemestresDelRegistro,
  semestrePorDefecto,
} from "./informes.ts";
import { Fila, mensajeDe, sePuedeReintentar } from "./secciones.tsx";

type Props = PropsDePagina & {
  /**
   * La hora del corte y del reloj (los tests la fijan); sin ella, el corte es el momento en que se abre la página según
   * el reloj del servidor.
   */
  ahora?: Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
};

const TITULO = "Registro semestral de accidentes e incidencias";
const PROHIBIDO = "Tu rol no permite ver el registro semestral.";
const NORMA = "Técnico 8.4.1; contrato 7.6.5.1";
const BAJADA = "Los accidentes e incidencias de cada semestre de la concesión, contados desde la toma de posesión.";

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;
const periodo = (s: Pick<SemestreElegible, "desde" | "hasta">) =>
  `del ${diaLegible(s.desde)} al ${diaLegible(s.hasta)}`;

/** Los semestres, con cuánto adelanta (o atrasa) el reloj del servidor al del navegador, en milisegundos. */
type SemestresConHora = SemestresDelRegistro & { desfaseDelServidor: number };

/**
 * Un cliente que anota la diferencia entre la cabecera `Date` de la respuesta (la hora del servidor, al segundo) y el
 * reloj del navegador al recibirla. La cabecera trunca al segundo y llega después de emitida, así que la diferencia
 * nunca adelanta al servidor: un corte calculado con ella no es futuro para la API. Sin cabecera, 0 (el navegador).
 */
function conRelojDelServidor(cliente: Pedir, anotar: (desfase: number) => void): Pedir {
  return async (ruta, init) => {
    const respuesta = await cliente(ruta, init);
    const fecha = Date.parse(respuesta.headers.get("date") ?? "");
    anotar(Number.isNaN(fecha) ? 0 : fecha - Date.now());
    return respuesta;
  };
}

export default function RegistroSemestral({ ahora, cliente = pedir }: Props) {
  // El corte es el momento en que se abre la página, en el reloj del servidor (T1-154): un navegador con la hora
  // adelantada no pide un corte futuro (la API lo rechaza) ni cuenta lo que todavía no pasó. Se fija una vez, con el
  // desfase que trae la respuesta de los semestres: el mismo corte da siempre el mismo contenido y la misma huella.
  const [abiertaEn] = useState(() => Date.now());
  const [corte, setCorte] = useState<string | null>(() => ahora?.toISOString() ?? null);
  // El reloj de remisión, en cambio, corre con la hora.
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const { linea } = useAlcanceDeLaVista();
  const [elegido, setElegido] = useState<number | null>(null);

  const semestres = useQuery({
    queryKey: ["sucesos", "registro-semestral", "semestres", "con-hora-del-servidor"],
    queryFn: async ({ signal }): Promise<SemestresConHora> => {
      let desfaseDelServidor = 0;
      const datos = await leer<SemestresDelRegistro>(RUTA_DE_SEMESTRES, {
        senal: signal,
        cliente: conRelojDelServidor(cliente, (d) => {
          desfaseDelServidor = d;
        }),
        prohibido: PROHIBIDO,
      });
      return { ...datos, desfaseDelServidor };
    },
    staleTime: 60 * 60_000,
  });
  const lista = semestres.data?.semestres ?? [];
  const semestre = elegido ?? semestrePorDefecto(lista);
  const desfase = semestres.data?.desfaseDelServidor;
  if (corte === null && desfase !== undefined) setCorte(new Date(abiertaEn + desfase).toISOString());

  const registro = useQuery({
    queryKey: ["sucesos", "registro-semestral", semestre, corte, linea],
    queryFn: ({ signal }) =>
      leer<RegistroDelSemestre>(rutaDelRegistro({ semestre: semestre ?? 1, corte: corte ?? "", linea }), {
        senal: signal,
        cliente,
        prohibido: PROHIBIDO,
      }),
    enabled: semestre !== null && corte !== null,
  });

  const selector =
    lista.length > 0 ? (
      <CampoDeSeleccion
        etiqueta="Semestre"
        opciones={lista.map((s) => ({
          valor: String(s.numero),
          texto: `Semestre ${s.numero} · ${periodo(s)}${s.cerrado ? "" : " (en curso)"}`,
        }))}
        value={String(semestre ?? "")}
        onChange={(evento) => setElegido(Number(evento.target.value))}
      />
    ) : undefined;

  const pagina = (bajada: ReactNode, cuerpo: ReactNode) => (
    <>
      <Encabezado titulo={TITULO} bajada={bajada} extra={selector} />
      {cuerpo}
    </>
  );

  if (semestres.isPending) return pagina(BAJADA, <Cargando etiqueta="Cargando los semestres…" lineas={4} />);
  const error = semestres.isError ? semestres.error : registro.isError ? registro.error : null;
  if (error) {
    const consulta = semestres.isError ? semestres : registro;
    return pagina(
      BAJADA,
      <EstadoError
        titulo={semestres.isError ? "No pudimos traer los semestres" : "No pudimos traer el registro"}
        {...(sePuedeReintentar(error) && { alReintentar: () => void consulta.refetch() })}
        reintentando={consulta.isFetching}
      >
        {mensajeDe(error)}
      </EstadoError>,
    );
  }
  if (semestre === null) {
    return pagina(
      BAJADA,
      <EstadoVacio titulo="Todavía no hay semestres" nivel={2}>
        El primer semestre empieza con la toma de posesión. Desde ese día, sus accidentes e incidencias aparecen acá.
      </EstadoVacio>,
    );
  }
  const datos = registro.data;
  if (!datos) {
    return pagina(BAJADA, <Cargando etiqueta={`Cargando el registro del semestre ${semestre}…`} lineas={6} />);
  }

  const elegible = lista.find((s) => s.numero === datos.semestre.numero);
  const donde = datos.filtro.linea ? ` en ${nombreDeLinea(datos.filtro.linea)}` : "";

  return pagina(
    <>
      Semestre {datos.semestre.numero}: {periodo(datos.semestre)} ·{" "}
      <b>{plural(datos.filas.length, "suceso", "sucesos")}</b>
      {donde} al {fechaHora(datos.corte)}.
    </>,
    <div className="sucesos-detalle">
      <div className="sucesos-detalle__principal">
        <Panel titulo="Accidentes e incidencias" detalle={NORMA} alRas={datos.filas.length > 0}>
          <Tabla
            titulo="Accidentes e incidencias del semestre"
            columnas={COLUMNAS}
            claveDeFila={(f) => f.sucesoId}
            estado={{ tipo: "listo", filas: datos.filas }}
            vacio={{
              titulo: "Sin accidentes ni incidencias",
              texto: "Ningún accidente ni incidencia del semestre en tu alcance hasta el corte.",
            }}
          />
        </Panel>
      </div>
      <div className="sucesos-detalle__lateral">
        <Remision registro={datos} cerrado={elegible?.cerrado ?? true} ahora={instante} />
        <Panel titulo="Contenido al corte" detalle="Verificable con la huella">
          <dl className="sucesos-ficha">
            <Fila termino="Fecha de corte" dato>
              {fechaHora(datos.corte)}
            </Fila>
            <Fila termino="Línea">
              {datos.filtro.linea ? nombreDeLinea(datos.filtro.linea) : "Todas las de tu alcance"}
            </Fila>
            <Fila termino="Huella SHA-256" dato>
              {datos.huella}
            </Fila>
          </dl>
          <p className="sucesos-detalle__nota">El mismo corte da siempre el mismo contenido y la misma huella.</p>
        </Panel>
      </div>
    </div>,
  );
}

// --- Piezas -------------------------------------------------------------------------------------------------------

function Remision({ registro, cerrado, ahora }: { registro: RegistroDelSemestre; cerrado: boolean; ahora: Date }) {
  const { inicio, vence } = relojDeRemision(registro.semestre, registro.remision);
  return (
    <Panel titulo="Remisión a la CNRT" detalle="Anexo IV 5.5">
      <div className="sucesos-detalle__pila">
        {cerrado ? (
          <RelojDePlazo
            nombre="Remisión del registro a la CNRT"
            norma={NORMA}
            inicio={inicio}
            vence={vence}
            ahora={ahora}
          />
        ) : (
          <p className="sucesos-detalle__nota">
            El plazo para remitirlo corre desde el cierre del semestre, el {diaLegible(registro.semestre.hasta)}, y
            vence el {fechaHora(registro.remision.vence)} ({NORMA}).
          </p>
        )}
        <p className="sucesos-detalle__nota">
          El envío con constancia todavía no se registra acá: el reloj no se da por cumplido.
        </p>
      </div>
    </Panel>
  );
}

const Renglones = ({ items, vacio }: { items: readonly string[]; vacio: string }) =>
  items.length === 0 ? (
    <span className="sucesos-detalle__nota">{vacio}</span>
  ) : (
    <ul className="sucesos-renglones">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

const COLUMNAS: readonly Columna<FilaDelRegistro>[] = [
  {
    clave: "suceso",
    titulo: "Suceso",
    celda: (f) => (
      <a className="sucesos-enlace sucesos-mono" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(f.sucesoId)}`}>
        {f.numero}
      </a>
    ),
  },
  {
    clave: "fecha",
    titulo: "Fecha",
    celda: (f) => (
      <time className="sucesos-mono" dateTime={f.fecha}>
        {fechaHora(f.fecha)}
      </time>
    ),
  },
  { clave: "lugar", titulo: "Lugar", celda: (f) => ubicacionDe(f.lugar) },
  { clave: "tipologia", titulo: "Tipología", celda: (f) => clasificacionDe(f.tipologia), amplia: true },
  {
    clave: "causas",
    titulo: "Causas presuntas",
    celda: (f) => <Renglones items={f.causasPresuntas ?? []} vacio="Sin investigación" />,
    amplia: true,
  },
  { clave: "consecuencias", titulo: "Consecuencias", celda: (f) => <Renglones items={consecuenciasDe(f)} vacio="—" /> },
  {
    clave: "medidas",
    titulo: "Medidas adoptadas",
    celda: (f) => (
      <Renglones
        items={f.medidasAdoptadas.map(
          (m) => `${m.descripcion} (${origenDe(m.origen)}; cumplida el ${fechaHora(m.cumplidaEn)})`,
        )}
        vacio="Ninguna cumplida"
      />
    ),
    amplia: true,
  },
  {
    clave: "informe",
    titulo: "Informe conjunto",
    celda: (f) =>
      f.informeConjunto
        ? `Versión ${f.informeConjunto.version}, firmado el ${fechaHora(f.informeConjunto.firmadoEn)}`
        : "Sin firmar",
  },
];
