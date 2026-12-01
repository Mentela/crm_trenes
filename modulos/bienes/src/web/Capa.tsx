// Capa geográfica de bienes (REQ-BIE-008; circular 5, consulta 62; PBCG 3.2.2.1 inc. 1 ap. a; contrato 6.2.1): cada
// tramo en que hay bienes, con su estado según RED a la fecha (en operación, sin operación, en traspaso o fuera de la
// concesión), dibujado como una tira por ramal en su lugar por km, y la misma información en una tabla. Cada estado se
// distingue por su marca además del color (WCAG 1.4.1; T1-102), y lo fuera de la concesión se dibuja por km.
//
// Del km sale todo: la capa se dibuja por progresiva sobre cada ramal, que es la fuente de verdad de la ubicación. El
// mapa por coordenadas llega con la red georreferenciada (los tramos todavía no tienen geometría).
import { Campo, type Columna, Insignia, Panel, type PropsDePagina, Tabla } from "@crm/ui";
import { type CSSProperties, useMemo, useState } from "react";
import { obtenerCapa } from "./api.ts";
import { CargarMas, Encabezado, useAlcanceDeLaVista, useListado } from "./comun.tsx";
import {
  agruparCapa,
  clasesDeEstado,
  descripcionDelRamal,
  fechaCorta,
  type ItemDeLaCapa,
  kmCorto,
  nombreDeLinea,
  nombreDeRamal,
  type Pagina,
  posicionEn,
  type RamalDeLaCapa,
  rangoDeKm,
  type TramoDeLaCapa,
  textoDeSituacion,
  VISTA_DE_ESTADO,
} from "./modelo.ts";

/** El orden de la leyenda: el de los estados en `VISTA_DE_ESTADO` (que sigue a `ESTADOS_DE_TRAMO` del dominio). */
const ESTADOS_DE_LA_LEYENDA = Object.keys(VISTA_DE_ESTADO) as (keyof typeof VISTA_DE_ESTADO)[];

type FilaDeTramo = TramoDeLaCapa & { linea: string; ramal: string };

const COLUMNAS: readonly Columna<FilaDeTramo>[] = [
  {
    clave: "ramal",
    titulo: "Ramal",
    celda: (t) => (
      <div className="bienes-celda">
        <span className="mono">{nombreDeRamal(t.ramal)}</span>
        <span className="bienes-celda__codigo">{nombreDeLinea(t.linea)}</span>
      </div>
    ),
  },
  {
    clave: "tramo",
    titulo: "Tramo",
    celda: (t) => (
      <div className="bienes-celda">
        <span className="mono bienes-celda__km">{rangoDeKm(t.kmDesde, t.kmHasta)}</span>
        {t.tramoId && <span className="bienes-celda__codigo mono">{t.tramoId}</span>}
      </div>
    ),
  },
  {
    clave: "estado",
    titulo: "Estado",
    celda: (t) => (
      <Insignia tono={VISTA_DE_ESTADO[t.estado].tono} punto>
        {VISTA_DE_ESTADO[t.estado].texto}
      </Insignia>
    ),
  },
  { clave: "situacion", titulo: "Situación en la red", celda: (t) => textoDeSituacion(t) },
  {
    clave: "bienes",
    titulo: "Bienes",
    amplia: true,
    celda: (t) => (
      <ul className="bienes-celda__lista">
        {t.bienes.map((b) => (
          <li key={b.bienId}>
            {b.descripcion} <span className="mono">· km {kmCorto(b.km)}</span>
            {b.actoDeAfectacion && (
              <span className="bienes-celda__codigo">
                {" "}
                · Afectado por {b.actoDeAfectacion.referencia} ({fechaCorta(b.actoDeAfectacion.fecha)})
              </span>
            )}
          </li>
        ))}
      </ul>
    ),
  },
];

/**
 * Variables de CSS para ubicar algo en la tira: solo porcentajes que salen del km; el estilo vive en bienes.css (ninguna
 * medida ni color suelto en el componente, ADR 0005).
 */
const variables = (valores: Record<`--${string}`, number>) =>
  Object.fromEntries(Object.entries(valores).map(([nombre, valor]) => [nombre, `${valor}%`])) as CSSProperties;

/** La tira de un ramal: los tramos en su lugar por km y un tic por bien. La lee quien no la ve en su nombre accesible. */
function TiraDelRamal({ ramal }: { ramal: RamalDeLaCapa }) {
  const en = (km: number) => posicionEn(km, ramal.kmDesde, ramal.kmHasta);
  return (
    <figure className="capa__ramal">
      <figcaption className="capa__titulo">
        Ramal {nombreDeRamal(ramal.ramal)} · {nombreDeLinea(ramal.linea)}
        <span className="mono">{rangoDeKm(ramal.kmDesde, ramal.kmHasta)}</span>
      </figcaption>
      <div className="capa__tira" role="img" aria-label={descripcionDelRamal(ramal)}>
        {ramal.tramos.map((t) => (
          <span
            key={t.clave}
            className={`capa__tramo ${clasesDeEstado(t.estado)}`}
            style={variables({ "--desde": en(t.kmDesde), "--largo": en(t.kmHasta) - en(t.kmDesde) })}
          />
        ))}
        {ramal.tramos.flatMap((t) =>
          t.bienes.map((b) => <span key={b.bienId} className="capa__bien" style={variables({ "--en": en(b.km) })} />),
        )}
      </div>
      <div className="capa__escala" aria-hidden="true">
        <span className="mono">km {kmCorto(ramal.kmDesde)}</span>
        <span className="mono">km {kmCorto(ramal.kmHasta)}</span>
      </div>
    </figure>
  );
}

function Leyenda() {
  return (
    <ul className="capa__leyenda" aria-label="Estados del tramo">
      {ESTADOS_DE_LA_LEYENDA.map((estado) => (
        <li key={estado}>
          <span className={`capa__muestra ${clasesDeEstado(estado)}`} aria-hidden="true" />
          {VISTA_DE_ESTADO[estado].texto}
        </li>
      ))}
    </ul>
  );
}

export default function Capa(_: PropsDePagina) {
  const alcance = useAlcanceDeLaVista();
  const [fecha, setFecha] = useState("");
  const filtro = { ...(fecha ? { fecha } : {}), linea: alcance.linea, ramal: alcance.ramal };
  const listado = useListado<ItemDeLaCapa, Pagina<ItemDeLaCapa> & { fecha: string }>(
    ["bienes", "capa", filtro],
    (despuesDe, senal) => obtenerCapa(filtro, despuesDe, senal),
  );
  const ramales = useMemo(() => agruparCapa(listado.filas), [listado.filas]);
  const filas = useMemo(
    () => ramales.flatMap((r) => r.tramos.map((t): FilaDeTramo => ({ ...t, linea: r.linea, ramal: r.ramal }))),
    [ramales],
  );
  const estado = listado.estado.tipo === "listo" ? { tipo: "listo" as const, filas } : listado.estado;
  const fechaDeLaRed = listado.primera?.fecha ?? fecha;

  return (
    <>
      <Encabezado
        titulo="Capa geográfica de bienes"
        actual="capa"
        bajada={
          <>
            Cada tramo con bienes de {alcance.texto} y su estado según la red
            {fechaDeLaRed ? (
              <>
                {" "}
                al <b>{fechaCorta(fechaDeLaRed)}</b>
              </>
            ) : null}
            : en operación, sin operación, en traspaso o fuera de la concesión (circular 5, consulta 62; contrato
            6.2.1).
          </>
        }
      />
      <search className="bienes-filtros" aria-label="Filtros de la capa">
        <Campo
          etiqueta="Capa al"
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          ayuda="Vacío: hoy. Los bienes y la red de ese día."
        />
      </search>
      {listado.estado.tipo === "listo" && ramales.length > 0 && (
        <Panel titulo="Tramos por ramal" detalle={`${listado.hayMas ? "Primeros " : ""}${listado.filas.length} bienes`}>
          <Leyenda />
          <div className="capa__ramales">
            {ramales.map((r) => (
              <TiraDelRamal key={r.clave} ramal={r} />
            ))}
          </div>
          <p className="capa__nota">
            Cada marca vertical es un bien; cada rombo, el km de bienes fuera de la concesión. Los vehículos, las
            máquinas viales y los inmuebles ubicados solo por coordenadas no tienen km: no están en la capa.
          </p>
        </Panel>
      )}
      <Panel titulo="La capa en tabla" detalle="Un renglón por tramo" alRas>
        <Tabla
          titulo="Tramos y bienes"
          columnas={COLUMNAS}
          claveDeFila={(t) => `${t.linea}|${t.ramal}|${t.clave}`}
          estado={estado}
          vacio={{
            titulo: "No hay bienes ubicados por km",
            texto:
              "La capa muestra los bienes con ramal y km. Los vehículos, las máquinas viales y los inmuebles ubicados solo por coordenadas no entran.",
          }}
        />
        <CargarMas
          que="bienes"
          cuantos={listado.filas.length}
          hayMas={listado.hayMas}
          cargando={listado.cargandoMas}
          error={listado.errorAlCargarMas}
          alCargar={listado.cargarMas}
        />
      </Panel>
    </>
  );
}
