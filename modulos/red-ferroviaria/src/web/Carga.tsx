// El informe de carga de la red (REQ-RED-004; contrato 5.2.7: la carga nunca corrige en silencio): las importaciones
// de los listados del pliego con lo que dejó cada una, y lo que falta relevar a una fecha (REQ-RED-008, 011, 013, 017,
// 020 y 021). Todo de la línea elegida en la barra de alcance; la API filtra por el alcance del usuario.
import {
  Boton,
  Campo,
  type Columna,
  EstadoError,
  Insignia,
  Panel,
  type PropsDePagina,
  Tabla,
  useAlcance,
} from "@crm/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { obtenerImportaciones, obtenerParaRelevar } from "./api.ts";
import {
  type FilaParaRelevar,
  filasParaRelevar,
  NOMBRE_DE_LISTADO,
  nombreDeLinea,
  type ResumenDeImportacion,
  rutaDelInforme,
} from "./carga.ts";
import { Encabezado, mensajeDe } from "./comun.tsx";
import { esFecha, fechaCorta, hoyEnArgentina, kmCorto, nombreDeRamal, rangoDeKm } from "./modelo.ts";

const cifra = (r: ResumenDeImportacion, clave: string) => r.filas[clave] ?? 0;

const COLUMNAS_DE_IMPORTACIONES: readonly Columna<ResumenDeImportacion>[] = [
  {
    clave: "listado",
    titulo: "Listado",
    celda: (r) => (
      <a href={rutaDelInforme(r.importacionId)} className="red-carga__enlace">
        {NOMBRE_DE_LISTADO[r.listado] ?? r.listado}
      </a>
    ),
  },
  { clave: "linea", titulo: "Línea", celda: (r) => nombreDeLinea(r.linea) },
  { clave: "archivo", titulo: "Archivo", amplia: true, celda: (r) => r.archivo },
  { clave: "vigente", titulo: "Rige desde", celda: (r) => <span className="mono">{fechaCorta(r.vigenteDesde)}</span> },
  { clave: "leidas", titulo: "Leídas", numerica: true, celda: (r) => cifra(r, "leidas") },
  { clave: "cargadas", titulo: "Cargadas", numerica: true, celda: (r) => cifra(r, "cargadas") },
  {
    clave: "observadas",
    titulo: "Observadas",
    numerica: true,
    celda: (r) => (cifra(r, "observadas") > 0 ? <Insignia tono="atencion">{cifra(r, "observadas")}</Insignia> : 0),
  },
  {
    clave: "rechazadas",
    titulo: "Rechazadas",
    numerica: true,
    celda: (r) => (cifra(r, "rechazadas") > 0 ? <Insignia tono="alerta">{cifra(r, "rechazadas")}</Insignia> : 0),
  },
];

const COLUMNAS_PARA_RELEVAR: readonly Columna<FilaParaRelevar>[] = [
  {
    clave: "que",
    titulo: "Qué falta",
    celda: (f) => (
      <span className="red-carga__que">
        {f.que}
        <span className="red-carga__requisito">{f.requisito}</span>
      </span>
    ),
  },
  { clave: "linea", titulo: "Línea", celda: (f) => (f.linea ? nombreDeLinea(f.linea) : "Todas") },
  { clave: "cantidad", titulo: "Cantidad", numerica: true, celda: (f) => f.cantidad },
  { clave: "km", titulo: "Km", numerica: true, celda: (f) => (f.km === null ? "—" : kmCorto(f.km)) },
  {
    clave: "donde",
    titulo: "Dónde",
    amplia: true,
    celda: (f) => (
      <details className="red-carga__detalle">
        <summary>
          Ver {f.cantidad === 1 ? "el lugar" : `los ${f.cantidad} lugares`}
          <span className="oculto-visual"> de «{f.que}»</span>
        </summary>
        <ul>
          {f.items.map((i) => (
            <li key={i.clave}>
              <b>{nombreDeRamal(i.ramal)}</b>{" "}
              <span className="mono">
                {i.kmHasta === null ? `km ${kmCorto(i.kmDesde)}` : rangoDeKm(i.kmDesde, i.kmHasta)}
              </span>
              {i.detalle && ` · ${i.detalle}`}
            </li>
          ))}
        </ul>
      </details>
    ),
  },
];

function Importaciones({ linea }: { linea: string | null }) {
  const consulta = useInfiniteQuery({
    queryKey: ["red", "importaciones", linea],
    queryFn: ({ pageParam, signal }) => obtenerImportaciones({ linea, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (pagina) => pagina.siguiente,
  });
  const filas = consulta.data?.pages.flatMap((p) => p.importaciones) ?? [];
  // Si falla una página siguiente, las ya traídas quedan en la tabla y el error va donde estaba «Ver más» (T1-101).
  const fallaLaSiguiente = consulta.isFetchNextPageError;
  return (
    <Panel
      titulo="Importaciones de los listados"
      detalle={
        consulta.data
          ? `${filas.length} ${filas.length === 1 ? "importación" : "importaciones"}, de la más nueva a la más vieja`
          : undefined
      }
      alRas
    >
      <Tabla
        titulo="Importaciones de los listados del pliego"
        columnas={COLUMNAS_DE_IMPORTACIONES}
        claveDeFila={(r) => r.importacionId}
        estado={
          consulta.isPending
            ? { tipo: "cargando" }
            : consulta.isError && !fallaLaSiguiente
              ? {
                  tipo: "error",
                  mensaje: mensajeDe(consulta.error),
                  reintentar: () => void consulta.refetch(),
                  reintentando: consulta.isFetching,
                }
              : { tipo: "listo", filas }
        }
        vacio={{
          titulo: "Todavía no hay importaciones para ver",
          texto:
            "Los listados del anexo 1, el anexo 2 y el anexo III se importan por línea. Un informe es de la línea entera: si tu alcance es de algunos ramales, no lo ves.",
        }}
      />
      {fallaLaSiguiente ? (
        <div className="red-carga__mas">
          <EstadoError
            titulo="No pudimos traer más importaciones"
            alReintentar={() => void consulta.fetchNextPage()}
            reintentando={consulta.isFetchingNextPage}
          >
            {mensajeDe(consulta.error)} Las de arriba siguen siendo las que ya trajimos.
          </EstadoError>
        </div>
      ) : (
        consulta.hasNextPage && (
          <div className="red-carga__mas">
            <Boton
              variante="secundario"
              cargando={consulta.isFetchingNextPage}
              onClick={() => void consulta.fetchNextPage()}
            >
              Ver más importaciones
            </Boton>
          </div>
        )
      )}
    </Panel>
  );
}

function ParaRelevar({ linea }: { linea: string | null }) {
  const [textoDeFecha, setTextoDeFecha] = useState(() => hoyEnArgentina());
  const [fecha, setFecha] = useState(textoDeFecha);
  const consulta = useQuery({
    queryKey: ["red", "para-relevar", fecha, linea],
    queryFn: ({ signal }) => obtenerParaRelevar(fecha, linea, signal),
  });
  const filas = consulta.data ? filasParaRelevar(consulta.data.huecos, consulta.data.sinDato) : [];
  const errorDeFecha = esFecha(textoDeFecha) ? undefined : "Elegí una fecha: la red se lee siempre a un día.";
  return (
    <Panel
      titulo="Para relevar"
      detalle={`Lo que falta cargar o el pliego dejó sin dato, al ${fechaCorta(fecha)}`}
      alRas
    >
      <search className="red-filtros red-carga__filtro" aria-label="Fecha de los listados para relevar">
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
      <Tabla
        titulo="Lo que falta relevar"
        columnas={COLUMNAS_PARA_RELEVAR}
        claveDeFila={(f) => f.clave}
        estado={
          consulta.isPending
            ? { tipo: "cargando" }
            : consulta.isError
              ? {
                  tipo: "error",
                  mensaje: mensajeDe(consulta.error),
                  reintentar: () => void consulta.refetch(),
                  reintentando: consulta.isFetching,
                }
              : { tipo: "listo", filas }
        }
        vacio={{
          titulo: `No falta relevar nada al ${fechaCorta(fecha)}`,
          texto:
            "Cada km de tu red tiene sus capas, su jurisdicción y su zona de vía, y los pasos a nivel y las obras de arte tienen todos sus datos.",
        }}
      />
    </Panel>
  );
}

export default function Carga(_: PropsDePagina) {
  const { actual } = useAlcance();
  const linea = actual?.linea ?? null;
  return (
    <>
      <Encabezado
        titulo="Informe de carga"
        bajada={
          <>
            Lo que dejó cada importación de los listados del pliego
            {linea ? (
              <>
                {" "}
                de <b>{nombreDeLinea(linea)}</b>
              </>
            ) : (
              ""
            )}
            : las filas rechazadas u observadas, los totales impresos contra los calculados y lo que falta relevar. La
            carga nunca corrige en silencio (contrato 5.2.7).
          </>
        }
      />
      <Importaciones linea={linea} />
      <ParaRelevar linea={linea} />
    </>
  );
}
