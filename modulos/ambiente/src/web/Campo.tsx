// Portada de la app de campo de la línea de base (REQ-AMB-001 y REQ-AMB-002; contrato 19.4.1 a 19.4.3): capturar un
// punto o un pasivo, lo que quedó en el teléfono sin enviar (o rechazado, con su motivo) y lo ya relevado en la vista.
// Lo relevado lo filtra la API por el alcance del token (T1-46): la pantalla solo ofrece lo que el usuario puede ver.
import {
  type ColaSinConexion,
  type Columna,
  clasesDeBoton,
  ErrorDeApi,
  type EstadoTabla,
  Panel,
  type PropsDePagina,
  Tabla,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  type FiltroDeLaVista,
  LIMITE_DE_LA_PORTADA,
  obtenerPasivos,
  obtenerPuntos,
  type Pagina,
  type PasivoRelevado,
  type PuntoRelevado,
} from "./api.ts";
import { colaDeCampo } from "./cola.ts";
import { Encabezado, Pendientes, rutaDe, useAlcanceDeLaVista, useEnvioAlVolver } from "./comun.tsx";
import { fechaCorta, formatearKm, NOMBRE_DE_TIPO_DE_PASIVO } from "./modelo.ts";

const ubicacion = (ramal: string, km: string) => (
  <span className="ambiente-celda">
    <span>Ramal {ramal}</span>
    <span className="mono">km {km}</span>
  </span>
);

const COLUMNAS_DE_PUNTOS: readonly Columna<PuntoRelevado>[] = [
  { clave: "ubicacion", titulo: "Ubicación", celda: (p) => ubicacion(p.ramal, formatearKm(p.km)) },
  { clave: "descripcion", titulo: "Estado relevado", amplia: true, celda: (p) => p.descripcion },
  { clave: "relevado", titulo: "Relevado", celda: (p) => <span className="mono">{fechaCorta(p.relevadoEl)}</span> },
  { clave: "fotos", titulo: "Fotos", numerica: true, celda: (p) => p.cantidadDeFotos },
];

const COLUMNAS_DE_PASIVOS: readonly Columna<PasivoRelevado>[] = [
  { clave: "tipo", titulo: "Tipo", celda: (p) => NOMBRE_DE_TIPO_DE_PASIVO[p.tipo] ?? p.tipo },
  {
    clave: "ubicacion",
    titulo: "Ubicación",
    celda: (p) => ubicacion(p.ramal, `${formatearKm(p.kmInicio)} a ${formatearKm(p.kmFin)}`),
  },
  { clave: "extension", titulo: "Extensión (m)", numerica: true, celda: (p) => p.extensionEstimadaM },
  { clave: "descripcion", titulo: "Descripción", amplia: true, celda: (p) => p.descripcion ?? "—" },
  { clave: "relevado", titulo: "Relevado", celda: (p) => <span className="mono">{fechaCorta(p.relevadoEl)}</span> },
  { clave: "fotos", titulo: "Fotos", numerica: true, celda: (p) => p.cantidadDeFotos },
];

const mensajeDe = (error: unknown) =>
  error instanceof ErrorDeApi ? error.message : "Algo falló al pedir los datos. Probá de nuevo.";

function useRelevados<T>(
  clave: string,
  filtro: FiltroDeLaVista,
  traer: (filtro: FiltroDeLaVista, senal: AbortSignal) => Promise<Pagina<T>>,
): { estado: EstadoTabla<T>; hayMas: boolean } {
  const consulta = useQuery({
    queryKey: ["ambiente", "linea-de-base", clave, filtro],
    queryFn: ({ signal }) => traer(filtro, signal),
  });
  if (consulta.isPending) return { estado: { tipo: "cargando" }, hayMas: false };
  if (consulta.isError) {
    return {
      estado: {
        tipo: "error",
        mensaje: mensajeDe(consulta.error),
        reintentar: () => void consulta.refetch(),
        reintentando: consulta.isFetching,
      },
      hayMas: false,
    };
  }
  return { estado: { tipo: "listo", filas: consulta.data.items }, hayMas: consulta.data.siguiente !== null };
}

const NOTA_DE_PUNTOS = `Se ven los primeros ${LIMITE_DE_LA_PORTADA} puntos de la vista: elegí un ramal en la barra para acotarla.`;
const NOTA_DE_PASIVOS = `Se ven los primeros ${LIMITE_DE_LA_PORTADA} pasivos de la vista: el listado completo sale de su exportación.`;

export default function Campo({ cola: colaRecibida }: PropsDePagina & { cola?: ColaSinConexion }) {
  const cola = useMemo(() => colaRecibida ?? colaDeCampo(), [colaRecibida]);
  useEnvioAlVolver(cola);
  const vista = useAlcanceDeLaVista();
  const filtro: FiltroDeLaVista = { linea: vista.linea, ramal: vista.ramal };
  const puntos = useRelevados("puntos", filtro, obtenerPuntos);
  const pasivos = useRelevados("pasivos", filtro, obtenerPasivos);

  return (
    <>
      <Encabezado
        titulo="Relevamiento de campo"
        actual="campo"
        bajada={
          <>
            Puntos y pasivos de la línea de base ambiental de <b>{vista.texto}</b>, con fotos, hora y posición de
            captura (contrato 19.4.1). Sin señal, lo capturado queda en el teléfono y se envía al volver la conexión.
          </>
        }
        extra={
          <div className="ambiente-acciones">
            <a className={clasesDeBoton("primario")} href={rutaDe("punto")}>
              Capturar punto
            </a>
            <a className={clasesDeBoton("secundario")} href={rutaDe("pasivo")}>
              Capturar pasivo
            </a>
          </div>
        }
      />
      <div className="ambiente-portada">
        <Pendientes cola={cola} />
        <Panel titulo="Puntos relevados" alRas>
          <Tabla
            titulo="Puntos de la línea de base"
            columnas={COLUMNAS_DE_PUNTOS}
            claveDeFila={(p) => p.id}
            estado={puntos.estado}
            vacio={{
              titulo: "Todavía no hay puntos relevados",
              texto: "Los puntos que captures con fotos aparecen acá apenas la API los registra.",
              accion: (
                <a className={clasesDeBoton("secundario")} href={rutaDe("punto")}>
                  Capturar punto
                </a>
              ),
            }}
          />
          {puntos.hayMas && <p className="ambiente-nota">{NOTA_DE_PUNTOS}</p>}
        </Panel>
        <Panel titulo="Pasivos relevados" alRas>
          <Tabla
            titulo="Pasivos de la línea de base"
            columnas={COLUMNAS_DE_PASIVOS}
            claveDeFila={(p) => p.id}
            estado={pasivos.estado}
            vacio={{
              titulo: "Todavía no hay pasivos relevados",
              texto: "Basurales, rezagos de infraestructura, derrames u otros anteriores a la TdP, con sus fotos.",
              accion: (
                <a className={clasesDeBoton("secundario")} href={rutaDe("pasivo")}>
                  Capturar pasivo
                </a>
              ),
            }}
          />
          {pasivos.hayMas && <p className="ambiente-nota">{NOTA_DE_PASIVOS}</p>}
        </Panel>
      </div>
    </>
  );
}
