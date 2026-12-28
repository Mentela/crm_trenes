// Parte diario de novedades (T1-40), migrado de la demo (paginas/ParteDiario.tsx) sobre @crm/ui y la ruta de T1-36.
// El contenido del parte de un día (los sucesos de ese día, los anteriores todavía abiertos, sus
// ampliaciones y los cortes de vía vigentes; SO-PE-001 V.1.5, V.1.12 y formulario /01) y el reloj de su remisión a la
// CNRT, que corre durante el día siguiente (REQ-SUC-018). Un día terminado se emite, se registra su envío con la constancia y se
// ve cómo está la remisión (T1-451, `RemisionALaCnrt.tsx`).
import {
  Boton,
  Campo,
  Cargando,
  type Columna,
  EstadoError,
  formatearDuracion,
  horaOficial,
  Insignia,
  LINEAS,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
  Tabla,
  useAhora,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { leer } from "./api.ts";
import { Encabezado, RAIZ_DEL_MODULO, useAlcanceDeLaVista } from "./comun.tsx";
import { clasificacionDe, fechaHora, ubicacionDe } from "./detalle.ts";
import {
  type AmpliacionDelParte,
  ampliacionDe,
  type CorteDeVia,
  diaLegible,
  diaOficial,
  estadoDeNovedad,
  type NovedadDelParte,
  type ParteDelDia,
  parteEntero,
  relojDelParte,
  resumenDelParte,
  rutaDelParte,
  sumarDias,
  victimasDe,
} from "./informes.ts";
import { RemisionALaCnrt } from "./RemisionALaCnrt.tsx";
import { mensajeDe, sePuedeReintentar } from "./secciones.tsx";
import "./parte.css";

type Props = PropsDePagina & {
  /** La hora con que se arma la página (los tests la fijan); sin ella, corre sola cada 30 s. */
  ahora?: Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
};

const TITULO = "Parte diario de novedades";
const PROHIBIDO = "Tu rol no permite ver el parte diario.";
const NORMA_DEL_PARTE = "SO-PE-001 V.1.5 y V.1.12";
const DIA_VALIDO = /^\d{4}-\d{2}-\d{2}$/;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;
const horaYMinutos = (iso: string) => {
  const { horas, minutos } = horaOficial(new Date(iso));
  return `${horas}:${minutos}`;
};

export default function ParteDiario({ ahora, cliente = pedir }: Props) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const hoy = diaOficial(instante);
  const { linea } = useAlcanceDeLaVista();
  const [elegido, setElegido] = useState<string | null>(null);
  // Si la página quedó abierta de un día para otro, «hoy» se corre solo; nunca se pide un día futuro.
  const dia = elegido && elegido <= hoy ? elegido : hoy;

  const consulta = useQuery({
    queryKey: ["sucesos", "parte-diario", dia, linea],
    // Con muchos sucesos la API da el parte por páginas: se muestra entero o no se muestra (REQ-SUC-018).
    queryFn: ({ signal }) =>
      parteEntero((despuesDe) =>
        leer<ParteDelDia>(rutaDelParte({ dia, linea, ...(despuesDe ? { despuesDe } : {}) }), {
          senal: signal,
          cliente,
          prohibido: PROHIBIDO,
        }),
      ),
  });

  const elegirDia = (valor: string) => {
    if (DIA_VALIDO.test(valor) && valor <= hoy) setElegido(valor);
  };
  const idDelDia = `dia-${useId()}`;
  // Al llegar a hoy, «Día siguiente» se deshabilita y perdería el foco: pasa al campo Día (WCAG 2.4.3; T1-154).
  const diaSiguiente = () => {
    const siguiente = sumarDias(dia, 1);
    elegirDia(siguiente);
    if (siguiente >= hoy) document.getElementById(idDelDia)?.focus();
  };

  const controles = (
    <div className="sucesos-parte__dia">
      <Boton variante="secundario" onClick={() => elegirDia(sumarDias(dia, -1))}>
        Día anterior
      </Boton>
      <Campo
        etiqueta="Día"
        id={idDelDia}
        type="date"
        max={hoy}
        value={dia}
        onChange={(evento) => elegirDia(evento.target.value)}
        className="sucesos-parte__campo-dia"
      />
      <Boton variante="secundario" disabled={dia >= hoy} onClick={diaSiguiente}>
        Día siguiente
      </Boton>
    </div>
  );

  const donde = linea ? ` en ${nombreDeLinea(linea)}` : "";
  const bajadaBase = `Parte del ${diaLegible(dia)}${donde}.`;

  if (consulta.isPending) {
    return (
      <>
        <Encabezado titulo={TITULO} bajada={bajadaBase} extra={controles} />
        <Cargando etiqueta={`Cargando el parte del ${diaLegible(dia)}…`} lineas={6} />
      </>
    );
  }
  // Solo sin datos: con TanStack Query v5, un refetch que falla (al volver a la ventana, con la consulta vieja) deja
  // `isError` y conserva `data`. Mirar `isError` primero desmontaría lo que se ve, lo escrito y el foco (WCAG 2.4.3 y 3.2.2).
  if (consulta.data === undefined) {
    return (
      <>
        <Encabezado titulo={TITULO} bajada={bajadaBase} extra={controles} />
        <EstadoError
          titulo="No pudimos traer el parte"
          {...(sePuedeReintentar(consulta.error) && { alReintentar: () => void consulta.refetch() })}
          reintentando={consulta.isFetching}
        >
          {mensajeDe(consulta.error)}
        </EstadoError>
      </>
    );
  }

  const parte = consulta.data;
  const resumen = resumenDelParte(parte);
  const sinNada = resumen.delDia === 0 && resumen.anteriores === 0;

  return (
    <>
      <Encabezado
        titulo={TITULO}
        extra={controles}
        bajada={
          <>
            {bajadaBase}{" "}
            {sinNada ? (
              <b>Sin novedades del día ni sucesos anteriores abiertos.</b>
            ) : (
              <>
                <b>{plural(resumen.delDia, "novedad del día", "novedades del día")}</b>,{" "}
                <b>{plural(resumen.anteriores, "suceso anterior abierto", "sucesos anteriores abiertos")}</b> y{" "}
                <b>{plural(resumen.cortes, "corte de vía vigente", "cortes de vía vigentes")}</b>.
              </>
            )}{" "}
            {parte.completo
              ? "Completo: el día terminó y el parte no cambia más."
              : `En curso: llega hasta las ${horaYMinutos(parte.corte)}.`}
          </>
        }
      />
      <div className="sucesos-detalle">
        <div className="sucesos-detalle__principal">
          <Panel titulo="Del día" detalle="Sucesos ocurridos ese día · SO-PE-001 V.1.12" alRas={resumen.delDia > 0}>
            <TablaDeNovedades
              titulo="Novedades del día"
              novedades={parte.novedadesDelDia}
              vacio={{
                titulo: "Sin novedades este día",
                texto: "Ningún accidente ni incidencia ocurrió ese día en tu alcance.",
              }}
            />
          </Panel>
          <Panel titulo="Anteriores" detalle="Todavía abiertos" alRas={resumen.anteriores > 0}>
            <TablaDeNovedades
              titulo="Sucesos anteriores abiertos"
              novedades={parte.novedadesAnteriores}
              vacio={{
                titulo: "Ningún suceso anterior abierto",
                texto: "Los sucesos de días anteriores que siguen abiertos aparecen acá hasta su cierre.",
              }}
            />
          </Panel>
          <Panel titulo="Novedades de los sucesos" detalle="Registradas ese día" alRas={parte.ampliaciones.length > 0}>
            <Tabla
              titulo="Ampliaciones"
              columnas={COLUMNAS_DE_AMPLIACIONES}
              claveDeFila={(a) => `${a.sucesoId}-${a.tipo}-${a.en}`}
              estado={{ tipo: "listo", filas: parte.ampliaciones }}
              vacio={{
                titulo: "Sin ampliaciones",
                texto: "Inicios de trabajos, normalizaciones, expedientes, medidas y cierres de ese día aparecen acá.",
              }}
            />
          </Panel>
        </div>
        <div className="sucesos-detalle__lateral">
          <Remision parte={parte} linea={linea} instante={instante} ahora={ahora} cliente={cliente} />
          <Panel titulo="Cortes de vía" detalle="Vigentes al corte">
            {parte.cortesDeVia.length === 0 ? (
              <p className="sucesos-detalle__nota">No hay cortes de vía vigentes.</p>
            ) : (
              <ul className="sucesos-cortes" aria-label="Cortes de vía vigentes">
                {parte.cortesDeVia.map((c) => (
                  <li key={c.sucesoId}>
                    <Corte corte={c} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

// --- Piezas -------------------------------------------------------------------------------------------------------

const enlaceAlSuceso = (id: string, numero: string) => (
  <a className="sucesos-enlace sucesos-mono" href={`${RAIZ_DEL_MODULO}/${encodeURIComponent(id)}`}>
    {numero}
  </a>
);

const COLUMNAS_DE_NOVEDADES: readonly Columna<NovedadDelParte>[] = [
  { clave: "suceso", titulo: "Suceso", celda: (n) => enlaceAlSuceso(n.sucesoId, n.numero) },
  {
    clave: "hora",
    titulo: "Hora",
    celda: (n) => (
      <time className="sucesos-mono" dateTime={n.horaSuceso}>
        {fechaHora(n.horaSuceso)}
      </time>
    ),
  },
  { clave: "ubicacion", titulo: "Ubicación", celda: (n) => ubicacionDe(n) },
  { clave: "clasificacion", titulo: "Clasificación", celda: (n) => clasificacionDe(n), amplia: true },
  { clave: "victimas", titulo: "Víctimas", celda: (n) => victimasDe(n.victimas) },
  {
    clave: "estado",
    titulo: "Estado",
    celda: (n) => {
      const { texto, tono } = estadoDeNovedad(n);
      return (
        <Insignia tono={tono} punto>
          {texto}
        </Insignia>
      );
    },
  },
];

function TablaDeNovedades({
  titulo,
  novedades,
  vacio,
}: {
  titulo: string;
  novedades: readonly NovedadDelParte[];
  vacio: { titulo: string; texto: string };
}) {
  return (
    <Tabla
      titulo={titulo}
      columnas={COLUMNAS_DE_NOVEDADES}
      claveDeFila={(n) => n.sucesoId}
      estado={{ tipo: "listo", filas: novedades }}
      vacio={vacio}
    />
  );
}

const COLUMNAS_DE_AMPLIACIONES: readonly Columna<AmpliacionDelParte>[] = [
  { clave: "suceso", titulo: "Suceso", celda: (a) => enlaceAlSuceso(a.sucesoId, a.numero) },
  { clave: "novedad", titulo: "Novedad", celda: (a) => ampliacionDe(a.tipo), amplia: true },
  {
    clave: "hora",
    titulo: "Hora",
    celda: (a) => (
      <time className="sucesos-mono" dateTime={a.en}>
        {fechaHora(a.en)}
      </time>
    ),
  },
];

function Corte({ corte }: { corte: CorteDeVia }) {
  return (
    <p className="sucesos-cortes__corte">
      {enlaceAlSuceso(corte.sucesoId, corte.numero)}
      <span>{ubicacionDe(corte)}</span>
      <span className="sucesos-detalle__nota">
        Cortada desde <time dateTime={corte.desde}>{fechaHora(corte.desde)}</time> ·{" "}
        <span className="sucesos-mono">{formatearDuracion(corte.minutos * 60_000)}</span>
      </span>
    </p>
  );
}

/**
 * La remisión del parte: corre durante el día siguiente; antes, se dice cuándo empieza. De un día anterior a la toma de
 * posesión no hay parte que remitir (REQ-SUC-018): ni estado, ni plazo, ni «Emitir».
 */
function Remision({
  parte: { dia, seRemite },
  linea,
  instante,
  ahora,
  cliente,
}: {
  parte: ParteDelDia;
  linea: string | null;
  instante: Date;
  ahora: Date | undefined;
  cliente: Pedir;
}) {
  const { inicio, vence } = relojDelParte(dia);
  return (
    <Panel titulo="Remisión a la CNRT" detalle="Formulario SO-PE-001/01">
      {!seRemite ? (
        <p className="sucesos-detalle__nota">No hay nada que remitir: este día es anterior a la toma de posesión.</p>
      ) : instante.getTime() < inicio.getTime() ? (
        <p className="sucesos-detalle__nota">
          El parte de este día se emite el {diaLegible(sumarDias(dia, 1))} y vence al terminar ese día (
          {NORMA_DEL_PARTE}
          ).
        </p>
      ) : (
        <RemisionALaCnrt
          tipo="parte_diario"
          periodo={dia}
          linea={linea}
          nombre="Parte diario a la CNRT"
          norma={NORMA_DEL_PARTE}
          inicio={inicio}
          vence={vence}
          ahora={ahora}
          cliente={cliente}
        />
      )}
    </Panel>
  );
}
