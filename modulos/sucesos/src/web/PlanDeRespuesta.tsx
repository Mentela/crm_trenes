// Plan de respuesta ante emergencias (T1-40), migrado de la demo (paginas/PlanRespuesta.tsx) sobre @crm/ui y las
// rutas del plan. Es una consulta por línea: qué PRE rige (el propio comunicado a la CNRT o el del anexo 1;
// REQ-SUC-019), los relojes anuales de revisión y de simulacro con los cambios significativos sin atender (REQ-SUC-020
// y REQ-SUC-021), los simulacros, la capacitación del año con el personal que falta (REQ-SUC-022) y las versiones.
// Cada sección carga y falla por su cuenta: si una no llega, las demás se siguen viendo.
import {
  Cargando,
  type Columna,
  EstadoError,
  EstadoVacio,
  Insignia,
  LINEAS,
  Panel,
  type Pedir,
  type PropsDePagina,
  pedir,
  RelojDePlazo,
  SIN_RESTRICCION,
  Tabla,
  useAhora,
  useAlcancePermitido,
  useUsuario,
} from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { leer } from "./api.ts";
import { CampoDeSeleccion, Encabezado, useAlcanceDeLaVista } from "./comun.tsx";
import { ubicacionDe } from "./detalle.ts";
import {
  accionesPendientes,
  CATEGORIAS_DE_PERSONAL,
  type Capacitacion,
  diaLegible,
  diaOficial,
  etiquetaDe,
  masRecientesPrimero,
  PARTICIPANTES,
  type PaginaDeCapacitaciones,
  type PaginaDeSimulacros,
  type PaginaDeVersiones,
  relojAnual,
  rutaDeCapacitaciones,
  rutaDeFaltantes,
  rutaDeSimulacros,
  rutaDeSituacion,
  rutaDeVersiones,
  type Simulacro,
  type SinCapacitacion,
  type SituacionDelPlan,
  TIPOS_DE_CAMBIO,
  type VersionDelPre,
} from "./informes.ts";
import { ListadoPorPaginas, useListado } from "./Listado.tsx";
import { estadoDeTabla, Fila, mensajeDe, sePuedeReintentar } from "./secciones.tsx";

type Props = PropsDePagina & {
  /** La hora con que se evalúan los relojes (los tests la fijan); sin ella, corre sola cada 30 s. */
  ahora?: Date;
  /** El cliente HTTP (los tests lo reemplazan). */
  cliente?: Pedir;
};

const TITULO = "Plan de respuesta ante emergencias";
const PROHIBIDO = "Tu rol no permite ver el plan de respuesta.";
const BAJADA = "Qué PRE rige en la línea, sus revisiones y simulacros anuales, y la capacitación del personal.";
/** Años de capacitación que se ofrecen para consultar, del actual hacia atrás. */
const ANIOS_A_LA_VISTA = 5;
const DIEZ_MINUTOS = 10 * 60_000;

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const nombreDeLinea = (linea: string) => LINEAS.find((l) => l.id === linea)?.nombre ?? linea;

/** Las líneas que el usuario puede consultar (el token manda: la API vuelve a filtrar). */
function useLineasPermitidas() {
  const { lineas } = useAlcancePermitido();
  return lineas === SIN_RESTRICCION ? LINEAS : LINEAS.filter((l) => lineas.includes(l.id));
}

export default function PlanDeRespuesta({ ahora, cliente = pedir }: Props) {
  const vivo = useAhora(30_000, ahora === undefined);
  const instante = ahora ?? vivo;
  const anioActual = Number(diaOficial(instante).slice(0, 4));
  const permitidas = useLineasPermitidas();
  const alcance = useAlcanceDeLaVista();
  const usuario = useUsuario();
  const [elegida, setElegida] = useState<string | null>(null);
  // Sin elegir, la empresa la decide la API (la del usuario; para la CNRT, la concesionaria: contrato 7.6.2).
  const [empresaElegida, setEmpresaElegida] = useState<string | null>(null);
  const linea =
    [elegida, alcance.linea].find((l) => l && permitidas.some((p) => p.id === l)) ?? permitidas[0]?.id ?? null;

  const situacion = useQuery({
    queryKey: ["sucesos", "plan-de-respuesta", "situacion", linea, empresaElegida],
    queryFn: ({ signal }) =>
      leer<SituacionDelPlan>(rutaDeSituacion(linea ?? "", empresaElegida), {
        senal: signal,
        cliente,
        prohibido: PROHIBIDO,
      }),
    enabled: linea !== null,
  });

  const empresas = situacion.data?.empresas ?? [];
  const selector =
    permitidas.length > 1 || empresas.length > 1 ? (
      <>
        {permitidas.length > 1 && (
          <CampoDeSeleccion
            etiqueta="Línea"
            opciones={permitidas.map((l) => ({ valor: l.id, texto: l.nombre }))}
            value={linea ?? ""}
            onChange={(evento) => {
              setElegida(evento.target.value);
              setEmpresaElegida(null);
            }}
          />
        )}
        {empresas.length > 1 && (
          <CampoDeSeleccion
            etiqueta="Empresa"
            opciones={empresas.map((e) => ({ valor: e, texto: e }))}
            value={situacion.data?.empresaId ?? ""}
            onChange={(evento) => setEmpresaElegida(evento.target.value)}
          />
        )}
      </>
    ) : undefined;

  if (linea === null) {
    return (
      <>
        <Encabezado titulo={TITULO} bajada={BAJADA} />
        <EstadoVacio titulo="Sin líneas asignadas" nivel={2}>
          Tu usuario no tiene ninguna línea en su alcance. Pedí que te la asignen para ver su plan de respuesta.
        </EstadoVacio>
      </>
    );
  }
  if (situacion.isPending) {
    return (
      <>
        <Encabezado titulo={TITULO} bajada={BAJADA} extra={selector} />
        <Cargando etiqueta="Cargando la situación del plan…" lineas={6} />
      </>
    );
  }
  // Solo sin datos: con TanStack Query v5, un refetch que falla (al volver a la ventana, con la consulta vieja) deja
  // `isError` y conserva `data`. Mirar `isError` primero desmontaría lo que se ve, lo escrito y el foco (WCAG 2.4.3 y 3.2.2).
  if (situacion.data === undefined) {
    return (
      <>
        <Encabezado titulo={TITULO} bajada={BAJADA} extra={selector} />
        <EstadoError
          titulo="No pudimos traer el plan de respuesta"
          {...(sePuedeReintentar(situacion.error) && { alReintentar: () => void situacion.refetch() })}
          reintentando={situacion.isFetching}
        >
          {mensajeDe(situacion.error)}
        </EstadoError>
      </>
    );
  }

  const datos = situacion.data;
  const version = datos.vigente.version;
  const empresa = datos.empresaId;
  // Si el plan no es del propio usuario (la CNRT) o puede elegir entre varios, la cabecera dice de quién es.
  const deQuien = empresas.length > 1 || empresa !== usuario?.empresa ? `, para ${empresa},` : "";
  // Los listados empiezan de cero con otro plan: ni el error ni el aviso de uno quedan en el otro.
  const plan = JSON.stringify([linea, empresa]);
  return (
    <>
      <Encabezado
        titulo={TITULO}
        extra={selector}
        bajada={
          <>
            En {nombreDeLinea(linea)}
            {deQuien} rige <b>{version ? `la versión ${version.numero} del PRE propio` : "el PRE del anexo 1"}</b>
            {datos.revisionPendiente && (
              <>
                {" "}
                y hay <b>una revisión pendiente</b> por cambios significativos
              </>
            )}
            .
          </>
        }
      />
      <div className="sucesos-detalle">
        <div className="sucesos-detalle__principal">
          <Vigente situacion={datos} />
          <Relojes situacion={datos} ahora={instante} />
          <Simulacros key={plan} linea={linea} empresa={empresa} cliente={cliente} />
          <Capacitaciones linea={linea} empresa={empresa} anioActual={anioActual} cliente={cliente} />
        </div>
        <div className="sucesos-detalle__lateral">
          <Versiones key={plan} linea={linea} empresa={empresa} cliente={cliente} />
        </div>
      </div>
    </>
  );
}

// --- Situación ----------------------------------------------------------------------------------------------------

function Vigente({ situacion }: { situacion: SituacionDelPlan }) {
  const version = situacion.vigente.version;
  return (
    <Panel titulo="PRE vigente" detalle="Contrato 7.6.2; técnico 8.1">
      {version ? (
        <dl className="sucesos-ficha">
          <Fila termino="Versión">
            Versión {version.numero} · {version.titulo}
          </Fila>
          <Fila termino="Documento" dato>
            {version.documento}
          </Fila>
          <Fila termino="Revisada el" dato>
            {diaLegible(version.revisadaEl)}
          </Fila>
          <Fila termino="Responsable">{version.responsable}</Fila>
          <Fila termino="Rige desde" dato>
            {diaLegible(version.vigenteDesde)}
          </Fila>
          <Fila termino="Comunicada a la CNRT (contrato 7.6.2.1)">
            {version.comunicadaEl
              ? `${diaLegible(version.comunicadaEl)} · ${version.constanciaCnrt ?? ""}`
              : "Sin comunicar"}
          </Fila>
          <Fila termino="Coordinada con (contrato 7.6.2.2)">
            {version.coordinaciones.length === 0
              ? "Ningún operador"
              : `${plural(version.coordinaciones.length, "operador", "operadores")}: ${version.coordinaciones.map((c) => c.operador).join(", ")}`}
          </Fila>
        </dl>
      ) : (
        <div className="sucesos-detalle__pila">
          <p>
            Rige el PRE del anexo 1: <b>{(situacion.vigente.documentos ?? ["SO-001", "SO-PE-001"]).join(" y ")}</b>.
          </p>
          <p className="sucesos-detalle__nota">
            Hasta que una versión propia se comunique a la CNRT, rige el plan de BCyL (técnico 8.1.6 y anexo 1).
          </p>
        </div>
      )}
    </Panel>
  );
}

function Relojes({ situacion, ahora }: { situacion: SituacionDelPlan; ahora: Date }) {
  const revision = relojAnual(situacion.revision);
  const simulacro = relojAnual(situacion.simulacro);
  return (
    <Panel titulo="Relojes anuales" detalle="Desde la última vez o la toma de posesión">
      <div className="sucesos-detalle__pila">
        <RelojDePlazo
          nombre="Revisión anual del PRE"
          norma="Contrato 7.6.2.3; técnico 8.1.4"
          inicio={revision.inicio}
          vence={revision.vence}
          ahora={ahora}
          pie={
            situacion.revision.ultimaVersion
              ? `Última revisión: versión ${situacion.revision.ultimaVersion}, del ${diaLegible(situacion.revision.base)}.`
              : "Todavía no hay una revisión propia: corre desde la toma de posesión."
          }
        />
        <RelojDePlazo
          nombre="Simulacro anual"
          norma="Contrato 7.6.2.4"
          inicio={simulacro.inicio}
          vence={simulacro.vence}
          ahora={ahora}
          pie={
            situacion.simulacro.ultimo
              ? `Último simulacro: ${diaLegible(situacion.simulacro.ultimo)}.`
              : "Todavía no hay simulacros: corre desde la toma de posesión."
          }
        />
        {situacion.revisionPendiente && (
          <div className="sucesos-detalle__faltan">
            <Insignia tono="atencion" punto>
              Revisión pendiente
            </Insignia>
            <ul aria-label="Cambios significativos sin atender">
              {situacion.cambiosPendientes.map((c) => (
                <li key={c.id}>
                  <b>{etiquetaDe(TIPOS_DE_CAMBIO, c.tipo)}</b> · {c.descripcion} ({diaLegible(c.ocurridoEl)})
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

// --- Simulacros ---------------------------------------------------------------------------------------------------

const COLUMNAS_DE_SIMULACROS: readonly Columna<Simulacro>[] = [
  { clave: "fecha", titulo: "Fecha", celda: (s) => <span className="sucesos-mono">{diaLegible(s.fecha)}</span> },
  { clave: "ubicacion", titulo: "Ubicación", celda: (s) => ubicacionDe(s) },
  { clave: "escenario", titulo: "Escenario", celda: (s) => s.escenario, amplia: true },
  {
    clave: "participantes",
    titulo: "Participantes",
    celda: (s) => (
      <ul className="sucesos-renglones">
        {s.participantes.map((p) => (
          <li key={`${p.tipo}-${p.nombre}`}>
            {etiquetaDe(PARTICIPANTES, p.tipo)}: {p.nombre}
          </li>
        ))}
      </ul>
    ),
    amplia: true,
  },
  {
    clave: "acciones",
    titulo: "Acciones derivadas",
    celda: (s) =>
      s.acciones.length === 0
        ? "Ninguna"
        : `${accionesPendientes(s)} ${accionesPendientes(s) === 1 ? "pendiente" : "pendientes"} de ${s.acciones.length}`,
  },
];

/** Lo que piden las secciones: la línea y la empresa de la situación que se muestra. */
type DeLaSituacion = { linea: string; empresa: string; cliente: Pedir };

function Simulacros({ linea, empresa, cliente }: DeLaSituacion) {
  const listado = useListado<Simulacro>({
    clave: ["sucesos", "plan-de-respuesta", "simulacros", linea, empresa],
    pedirPagina: async (despuesDe, senal) => {
      const p = await leer<PaginaDeSimulacros>(rutaDeSimulacros(linea, empresa, despuesDe), { senal, cliente });
      return { filas: p.simulacros, siguiente: p.siguiente };
    },
    enOrden: masRecientesPrimero,
  });
  return (
    <Panel titulo="Simulacros" detalle="Contrato 7.6.2.4" alRas={listado.filas.length > 0}>
      <ListadoPorPaginas
        listado={listado}
        titulo="Simulacros de la línea"
        columnas={COLUMNAS_DE_SIMULACROS}
        vacio={{
          titulo: "Sin simulacros registrados",
          texto: "Los simulacros con los operadores y los organismos públicos aparecen acá, el más reciente primero.",
        }}
        uno="simulacro"
        varios="simulacros"
      />
    </Panel>
  );
}

// --- Capacitación -------------------------------------------------------------------------------------------------

const COLUMNAS_DE_CAPACITACIONES: readonly Columna<Capacitacion>[] = [
  { clave: "fecha", titulo: "Fecha", celda: (c) => <span className="sucesos-mono">{diaLegible(c.fecha)}</span> },
  { clave: "contenido", titulo: "Contenido", celda: (c) => c.contenido, amplia: true },
  { clave: "instructor", titulo: "Instructor", celda: (c) => c.instructor },
  { clave: "asistentes", titulo: "Asistentes", celda: (c) => c.asistentes.length, numerica: true },
  { clave: "constancia", titulo: "Constancia", celda: (c) => c.constancia },
];

const COLUMNAS_DE_FALTANTES: readonly Columna<SinCapacitacion["personal"][number]>[] = [
  { clave: "legajo", titulo: "Legajo", celda: (p) => <span className="sucesos-mono">{p.legajo}</span> },
  { clave: "nombre", titulo: "Nombre", celda: (p) => p.nombre, amplia: true },
  { clave: "categoria", titulo: "Categoría", celda: (p) => etiquetaDe(CATEGORIAS_DE_PERSONAL, p.categoria) },
];

function Capacitaciones({ linea, empresa, anioActual, cliente }: DeLaSituacion & { anioActual: number }) {
  const [anio, setAnio] = useState(anioActual);
  const faltantes = useQuery({
    queryKey: ["sucesos", "plan-de-respuesta", "faltantes", linea, empresa, anio],
    queryFn: ({ signal }) => leer<SinCapacitacion>(rutaDeFaltantes(linea, anio, empresa), { senal: signal, cliente }),
    staleTime: DIEZ_MINUTOS,
  });
  const anios = Array.from({ length: ANIOS_A_LA_VISTA }, (_, i) => String(anioActual - i));
  return (
    <Panel
      titulo="Capacitación del personal"
      detalle="Técnico 8.1.7 inc. 3"
      accion={
        <CampoDeSeleccion
          etiqueta="Año"
          opciones={anios.map((a) => ({ valor: a, texto: a }))}
          value={String(anio)}
          onChange={(evento) => setAnio(Number(evento.target.value))}
          className="sucesos-anio"
        />
      }
    >
      <div className="sucesos-detalle__pila">
        <CapacitacionesDelAnio
          key={JSON.stringify([linea, empresa, anio])}
          linea={linea}
          empresa={empresa}
          anio={anio}
          cliente={cliente}
        />
        <Tabla
          titulo={`Personal sin capacitación en ${anio}`}
          tituloVisible
          columnas={COLUMNAS_DE_FALTANTES}
          claveDeFila={(p) => p.id}
          estado={estadoDeTabla(faltantes, (d) => d.personal)}
          vacio={{
            titulo: "Todo el personal está capacitado",
            texto: `Todo el personal operativo y jerárquico activo del padrón asistió a una capacitación en ${anio}.`,
          }}
        />
      </div>
    </Panel>
  );
}

function CapacitacionesDelAnio({ linea, empresa, anio, cliente }: DeLaSituacion & { anio: number }) {
  const listado = useListado<Capacitacion>({
    clave: ["sucesos", "plan-de-respuesta", "capacitaciones", linea, empresa, anio],
    pedirPagina: async (despuesDe, senal) => {
      const ruta = rutaDeCapacitaciones(linea, anio, empresa, despuesDe);
      const p = await leer<PaginaDeCapacitaciones>(ruta, { senal, cliente });
      return { filas: p.capacitaciones, siguiente: p.siguiente };
    },
    enOrden: masRecientesPrimero,
  });
  return (
    <ListadoPorPaginas
      listado={listado}
      titulo={`Capacitaciones de ${anio}`}
      tituloVisible
      columnas={COLUMNAS_DE_CAPACITACIONES}
      vacio={{
        titulo: `Sin capacitaciones en ${anio}`,
        texto: "Cada capacitación en el PRE aparece acá con su contenido, instructor, asistentes y constancia.",
      }}
      uno="capacitación"
      varios="capacitaciones"
    />
  );
}

// --- Versiones ----------------------------------------------------------------------------------------------------

const COLUMNAS_DE_VERSIONES: readonly Columna<VersionDelPre>[] = [
  { clave: "numero", titulo: "Versión", celda: (v) => v.numero, numerica: true },
  // La fecha por la que van ordenadas: una revisión anterior puede regir desde más tarde.
  {
    clave: "vigente",
    titulo: "Rige desde",
    celda: (v) => <span className="sucesos-mono">{diaLegible(v.vigenteDesde)}</span>,
  },
  {
    clave: "comunicada",
    titulo: "Comunicada",
    celda: (v) =>
      v.comunicadaEl ? <span className="sucesos-mono">{diaLegible(v.comunicadaEl)}</span> : "Sin comunicar",
  },
  {
    clave: "revisada",
    titulo: "Revisada",
    celda: (v) => <span className="sucesos-mono">{diaLegible(v.revisadaEl)}</span>,
  },
];

function Versiones({ linea, empresa, cliente }: DeLaSituacion) {
  const listado = useListado<VersionDelPre>({
    clave: ["sucesos", "plan-de-respuesta", "versiones", linea, empresa],
    pedirPagina: async (despuesDe, senal) => {
      const p = await leer<PaginaDeVersiones>(rutaDeVersiones(linea, empresa, despuesDe), { senal, cliente });
      return { filas: p.versiones, siguiente: p.siguiente };
    },
  });
  return (
    <Panel titulo="Versiones" detalle="Contrato 7.6.2.3" alRas={listado.filas.length > 0}>
      <ListadoPorPaginas
        listado={listado}
        titulo="Versiones del PRE"
        columnas={COLUMNAS_DE_VERSIONES}
        vacio={{
          titulo: "Sin versiones propias",
          texto: "Cada revisión del PRE propio aparece acá con su fecha y su comunicación a la CNRT.",
        }}
        uno="versión"
        varios="versiones"
      />
    </Panel>
  );
}
