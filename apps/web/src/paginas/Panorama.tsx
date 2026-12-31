import { Boton, type Columna, Esqueleto, horaOficial, Insignia, Panel, Tabla, type TonoInsignia } from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { obtenerSalud } from "../api.ts";
import { ETAPAS, type Etapa, MODULOS } from "../logica/catalogo.ts";
import { esRolNoHabilitado } from "../logica/errores.ts";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";
import { AvisosDeOperacion } from "./AvisosDeOperacion.tsx";
import "./paginas.css";

const ESTADO_DE_ETAPA: Record<Etapa["estado"], { texto: string; tono: TonoInsignia }> = {
  "en-curso": { texto: "En curso", tono: "info" },
  pendiente: { texto: "Pendiente", tono: "neutro" },
  cerrada: { texto: "Cerrada", tono: "exito" },
};

const columnasDeEtapas: Columna<Etapa>[] = [
  { clave: "numero", titulo: "Etapa", celda: (e) => e.numero, numerica: true },
  { clave: "nombre", titulo: "Nombre", celda: (e) => <span className="panorama__etapa">{e.nombre}</span> },
  { clave: "objetivo", titulo: "Qué tiene que quedar andando", celda: (e) => e.objetivo, amplia: true },
  { clave: "ventana", titulo: "Ventana", celda: (e) => <span className="panorama__ventana">{e.ventana}</span> },
  {
    clave: "estado",
    titulo: "Estado",
    celda: (e) => (
      <Insignia tono={ESTADO_DE_ETAPA[e.estado].tono} punto={e.estado === "en-curso"}>
        {ESTADO_DE_ETAPA[e.estado].texto}
      </Insignia>
    ),
  },
];

/** Estado de la API en una línea del encabezado: en línea, consultando o sin conexión con reintento. */
function EstadoServidor() {
  const salud = useQuery({
    queryKey: ["salud"],
    queryFn: ({ signal }) => obtenerSalud(signal),
    refetchInterval: 60_000,
  });

  if (salud.isPending) {
    // Esqueleto con la forma de lo que va a llegar (la insignia y la nota), no un spinner (T0-35).
    return (
      <p className="servidor" data-testid="servidor-cargando">
        <span role="status" className="oculto-visual">
          Consultando el servidor…
        </span>
        <Esqueleto forma="insignia" ancho="corto" />
        <Esqueleto ancho="medio" />
      </p>
    );
  }
  // El 403 `rol-reservado-no-habilitado` lo avisa la franja de asignación de roles (T1-138): la API respondió, así
  // que está en línea, y la pantalla no suma un segundo aviso.
  const rolNoHabilitado = salud.isError && esRolNoHabilitado(salud.error);
  if (salud.isError && !rolNoHabilitado) {
    return (
      <div className="servidor" role="alert">
        <Insignia tono="alerta" punto>
          Sin conexión con el servidor
        </Insignia>
        <Boton
          tamano="chico"
          icono={<RotateCw aria-hidden="true" />}
          cargando={salud.isFetching}
          onClick={() => void salud.refetch()}
        >
          Reintentar
        </Boton>
      </div>
    );
  }
  const consultada = new Date(rolNoHabilitado ? salud.errorUpdatedAt : salud.dataUpdatedAt);
  const { horas, minutos } = horaOficial(consultada);
  return (
    <p className="servidor" data-testid="estado-servidor">
      <Insignia tono="exito" punto>
        En línea
      </Insignia>
      <span className="servidor__nota">
        API consultada a las{" "}
        <time className="mono" dateTime={consultada.toISOString()}>
          {horas}:{minutos}
        </time>
      </span>
    </p>
  );
}

export function Panorama() {
  const enCurso = ETAPAS.find((e) => e.estado === "en-curso");
  return (
    <>
      <EncabezadoPagina
        titulo="Panorama"
        bajada={
          <>
            La construcción está en la{" "}
            <b>
              etapa {enCurso?.numero}, {enCurso?.nombre}
            </b>{" "}
            ({enCurso?.ventana}). Cada uno de los <b>{MODULOS.length} módulos</b> se habilita cuando pasa sus pruebas y
            su revisión; mientras tanto, su página dice qué va a cubrir y de qué artículo del pliego sale.
          </>
        }
        extra={<EstadoServidor />}
      />
      <AvisosDeOperacion />
      <Panel titulo="Etapas de construcción" detalle="Plan raíz" alRas>
        <Tabla
          titulo="Etapas de construcción"
          columnas={columnasDeEtapas}
          claveDeFila={(e) => String(e.numero)}
          estado={{ tipo: "listo", filas: ETAPAS }}
          vacio={{ titulo: "Todavía no hay etapas cargadas" }}
        />
      </Panel>
    </>
  );
}
