// El informe de una importación (REQ-RED-004; contrato 5.2.7; hallazgos 09, 10, 12 y 13): las cifras de la carga, los
// totales que imprime el listado contra los que suma la carga, cada fila rechazada u observada con el archivo, la
// página, la fila, el motivo y el texto original, y los km sin tramo entre dos tramos cargados.
import {
  Boton,
  Cargando,
  type Columna,
  clasesDeBoton,
  EstadoError,
  Insignia,
  Panel,
  type PropsDePagina,
  Tabla,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { obtenerImportacion } from "./api.ts";
import {
  cifrasDe,
  type EntradaDelInforme,
  entradasDelInforme,
  type FilaDeTotal,
  type FiltroDeEntradas,
  filtrarEntradas,
  huecosDelInforme,
  importacionDeLaRuta,
  NOMBRE_DE_LISTADO,
  nombreDeLinea,
  textoDeMotivo,
  totalesDelInforme,
  VISTA_DE_ESTADO,
  vistaDeTotal,
} from "./carga.ts";
import { Encabezado, mensajeDe } from "./comun.tsx";
import { fechaCorta, hoyEnArgentina, kmCorto, nombreDeRamal, RAIZ_DEL_MODULO, rangoDeKm } from "./modelo.ts";

const RUTA_DE_LAS_IMPORTACIONES = `${RAIZ_DEL_MODULO}/carga`;

const volver = (
  <a className={clasesDeBoton("secundario")} href={RUTA_DE_LAS_IMPORTACIONES}>
    Ver todas las importaciones
  </a>
);

const kmONada = (km: number | null) => (km === null ? "—" : kmCorto(km));
const conSigno = (km: number | null) => (km === null ? "—" : `${km > 0 ? "+" : ""}${kmCorto(km)}`);

const COLUMNAS_DE_TOTALES: readonly Columna<FilaDeTotal>[] = [
  { clave: "concepto", titulo: "Concepto", celda: (t) => t.nombre },
  { clave: "impreso", titulo: "Impreso", numerica: true, celda: (t) => kmONada(t.impreso) },
  { clave: "calculado", titulo: "Calculado", numerica: true, celda: (t) => kmONada(t.calculado) },
  { clave: "diferencia", titulo: "Diferencia", numerica: true, celda: (t) => conSigno(t.diferencia) },
  {
    clave: "cierra",
    titulo: "¿Cierra?",
    celda: (t) => {
      const vista = vistaDeTotal(t);
      return <Insignia tono={vista.tono}>{vista.texto}</Insignia>;
    },
  },
];

const COLUMNAS_DE_ENTRADAS: readonly Columna<EntradaDelInforme>[] = [
  {
    clave: "estado",
    titulo: "Estado",
    celda: (e) => (
      <Insignia tono={VISTA_DE_ESTADO[e.estado].tono} punto>
        {VISTA_DE_ESTADO[e.estado].texto}
      </Insignia>
    ),
  },
  {
    clave: "donde",
    titulo: "Dónde",
    celda: (e) => (
      <span className="mono">
        {e.pagina === null ? `línea ${e.lineaDelArchivo}` : `p. ${e.pagina}, fila ${e.fila ?? "—"}`}
      </span>
    ),
  },
  { clave: "motivo", titulo: "Motivo", celda: (e) => textoDeMotivo(e.motivo) },
  { clave: "detalle", titulo: "Detalle", amplia: true, celda: (e) => e.detalle },
  {
    clave: "texto",
    titulo: "Texto original",
    amplia: true,
    celda: (e) => <code className="red-carga__texto">{e.texto || "(vacía)"}</code>,
  },
];

type Hueco = ReturnType<typeof huecosDelInforme>[number];

const COLUMNAS_DE_HUECOS: readonly Columna<Hueco>[] = [
  { clave: "ramal", titulo: "Ramal", celda: (h) => nombreDeRamal(h.ramal) },
  { clave: "km", titulo: "Km", celda: (h) => <span className="mono">{rangoDeKm(h.kmDesde, h.kmHasta)}</span> },
  { clave: "longitud", titulo: "Longitud (km)", numerica: true, celda: (h) => kmCorto(h.longitud) },
];

const FILTROS: readonly { valor: FiltroDeEntradas; texto: string }[] = [
  { valor: "todas", texto: "Todas" },
  { valor: "rechazada", texto: "Rechazadas" },
  { valor: "observada", texto: "Observadas" },
];

function Entradas({ entradas }: { entradas: EntradaDelInforme[] }) {
  const [filtro, setFiltro] = useState<FiltroDeEntradas>("todas");
  const nombre = useId();
  const visibles = filtrarEntradas(entradas, filtro);
  return (
    <Panel
      titulo="Filas rechazadas y observadas"
      detalle="Rechazada: no se cargó. Observada: se cargó con la observación a la vista."
      alRas
    >
      {entradas.length > 0 && (
        <fieldset className="red-carga__filtro">
          <legend>Mostrar</legend>
          {FILTROS.map((f) => (
            <label key={f.valor} className="red-carga__opcion">
              <input
                type="radio"
                name={nombre}
                value={f.valor}
                checked={filtro === f.valor}
                onChange={() => setFiltro(f.valor)}
              />
              {f.texto} ({filtrarEntradas(entradas, f.valor).length})
            </label>
          ))}
        </fieldset>
      )}
      <Tabla
        titulo="Filas rechazadas y observadas del archivo"
        columnas={COLUMNAS_DE_ENTRADAS}
        claveDeFila={(e) => `${e.lineaDelArchivo}|${e.motivo}|${e.estado}`}
        estado={{ tipo: "listo", filas: visibles }}
        vacio={
          entradas.length === 0
            ? {
                titulo: "La carga no rechazó ni observó ninguna fila",
                texto: "Cada fila del listado se cargó tal como vino.",
              }
            : { titulo: `No hay filas ${filtro === "rechazada" ? "rechazadas" : "observadas"} en este informe` }
        }
      />
    </Panel>
  );
}

/**
 * La huella SHA-256 del archivo, entera (T1-101): en un campo de solo lectura que se selecciona entero al llegar con
 * Tab (para copiarla con Ctrl+C) y con un botón que la copia y lo anuncia. Sirve para cotejar el archivo importado con
 * el que se tiene a mano.
 */
function Huella({ huella }: { huella: string }) {
  const id = useId();
  const [aviso, setAviso] = useState("");
  /** El cuadro pendiente que escribe el aviso: se cancela si llega otro clic o si la huella se desmonta. */
  const cuadro = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (cuadro.current !== null) cancelAnimationFrame(cuadro.current);
    },
    [],
  );
  /** Lo último que se escribió en el aviso (o que está por escribirse). */
  const escrito = useRef("");
  /**
   * Cada «Copiar» se anuncia (T1-169; WCAG 4.1.3). Un texto distinto del que hay se escribe enseguida; si es el mismo,
   * el lector no vería el cambio: el aviso se vacía y el texto vuelve en el cuadro siguiente.
   */
  const anunciar = (texto: string) => {
    if (cuadro.current !== null) cancelAnimationFrame(cuadro.current);
    cuadro.current = null;
    const repetido = escrito.current === texto;
    escrito.current = texto;
    if (!repetido) {
      setAviso(texto);
      return;
    }
    // Vacío ya pintado antes del cuadro siguiente, para que el texto vuelva a ser un cambio.
    flushSync(() => setAviso(""));
    cuadro.current = requestAnimationFrame(() => {
      cuadro.current = null;
      setAviso(texto);
    });
  };
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(huella);
      anunciar("Huella copiada");
    } catch {
      anunciar("No pudimos copiarla: seleccioná el campo y copiala con Ctrl+C");
    }
  };
  return (
    <div className="red-carga__huella">
      <dt id={id}>Huella SHA-256</dt>
      <dd>
        <input
          className="campo__control mono red-carga__huella-valor"
          aria-labelledby={id}
          readOnly
          value={huella}
          spellCheck={false}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Boton variante="fantasma" tamano="chico" aria-label="Copiar la huella" onClick={() => void copiar()}>
          Copiar
        </Boton>
        <span className="red-carga__aviso" role="status">
          {aviso}
        </span>
      </dd>
    </div>
  );
}

export default function InformeDeImportacion({ params }: PropsDePagina) {
  const id = importacionDeLaRuta(params);
  const consulta = useQuery({
    queryKey: ["red", "importacion", id],
    queryFn: ({ signal }) => obtenerImportacion(id as string, signal),
    enabled: id !== null,
  });

  if (id === null) {
    return (
      <>
        <Encabezado titulo="Informe de una importación" bajada="Lo que dejó la carga de un listado del pliego." />
        <EstadoError titulo="Esta dirección no es una importación" accion={volver}>
          El informe se abre desde la lista de importaciones del informe de carga.
        </EstadoError>
      </>
    );
  }

  const datos = consulta.data;
  const titulo = datos
    ? `Informe de ${NOMBRE_DE_LISTADO[datos.listado] ?? datos.listado}`
    : "Informe de una importación";
  const entradas = datos ? entradasDelInforme(datos.informe) : [];
  const totales = datos ? totalesDelInforme(datos.informe) : [];
  const huecos = datos ? huecosDelInforme(datos.informe) : [];

  return (
    <>
      <Encabezado
        titulo={titulo}
        bajada={
          datos ? (
            <>
              Línea <b>{nombreDeLinea(datos.linea)}</b>, archivo <b>{datos.archivo}</b>, que rige desde el{" "}
              <b>{fechaCorta(datos.vigenteDesde)}</b>. La carga nunca corrige en silencio (contrato 5.2.7).
            </>
          ) : (
            "Lo que dejó la carga de un listado del pliego (contrato 5.2.7)."
          )
        }
        extra={volver}
      />
      {consulta.isPending ? (
        <Panel titulo="Resumen de la carga">
          <Cargando etiqueta="Cargando el informe de la importación…" lineas={4} />
        </Panel>
      ) : consulta.isError ? (
        <EstadoError
          titulo="No pudimos traer el informe de la importación"
          alReintentar={() => void consulta.refetch()}
          reintentando={consulta.isFetching}
          accion={volver}
        >
          {mensajeDe(consulta.error)}
        </EstadoError>
      ) : (
        <>
          <Panel titulo="Resumen de la carga" detalle={`Importación ${datos?.importacionId}`}>
            <dl className="red-carga__cifras">
              {cifrasDe(datos?.filas ?? {}).map((c) => (
                <div key={c.clave} className="red-carga__cifra">
                  <dt>{c.nombre}</dt>
                  <dd>{c.valor}</dd>
                </div>
              ))}
            </dl>
            <dl className="red-carga__datos">
              <div>
                <dt>Registrada</dt>
                <dd className="mono">{datos ? fechaCorta(hoyEnArgentina(new Date(datos.registradoEn))) : "—"}</dd>
              </div>
              {datos && <Huella huella={datos.huella} />}
            </dl>
          </Panel>
          {totales.length > 0 && (
            <Panel titulo="Totales impresos contra calculados" detalle="En km; diferencia = calculado − impreso" alRas>
              <Tabla
                titulo="Totales impresos contra calculados"
                columnas={COLUMNAS_DE_TOTALES}
                claveDeFila={(t) => t.concepto}
                estado={{ tipo: "listo", filas: totales }}
                vacio={{ titulo: "El listado no imprime totales" }}
              />
            </Panel>
          )}
          <Entradas entradas={entradas} />
          {huecos.length > 0 && (
            <Panel titulo="Huecos entre tramos" detalle="Km sin tramo entre dos tramos cargados del mismo ramal" alRas>
              <Tabla
                titulo="Huecos entre tramos cargados"
                columnas={COLUMNAS_DE_HUECOS}
                claveDeFila={(h) => `${h.ramal}|${h.kmDesde}`}
                estado={{ tipo: "listo", filas: huecos }}
                vacio={{ titulo: "Sin huecos" }}
              />
            </Panel>
          )}
        </>
      )}
    </>
  );
}
