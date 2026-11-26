import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { textoDeMiga } from "../alcance/alcance.ts";
import { useAlcance } from "../alcance/contexto.tsx";
import { clasesDeBoton } from "../componentes/Boton.tsx";
import { EstadoVacio } from "../componentes/EstadoVacio.tsx";
import { Insignia } from "../componentes/Insignia.tsx";
import { Panel } from "../componentes/Panel.tsx";
import { AREAS, etapaPorNumero, moduloPorSlug } from "../logica/catalogo.ts";
import { Escritura } from "../sesion/contexto.tsx";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";
import { ICONO_DE_MODULO } from "../shell/iconos.ts";
import "./paginas.css";

const ruta = getRouteApi("/_app/modulos/$slug");

/**
 * Página de un módulo. Mientras el módulo no tiene pantallas, muestra su ficha (de dónde sale y cuándo llega)
 * y un estado vacío; cuando se habilite, su carpeta web/ reemplaza el estado vacío.
 */
export function PaginaModulo() {
  const { slug } = ruta.useParams();
  const alcance = textoDeMiga(useAlcance().actual);
  // La ruta ya rechazó los slugs que no existen (rutas.tsx): acá el módulo siempre está.
  const modulo = moduloPorSlug(slug);
  if (!modulo) return null;
  const etapa = etapaPorNumero(modulo.etapa);
  const area = AREAS.find((a) => a.id === modulo.area);
  const Icono = ICONO_DE_MODULO[modulo.codigo];

  return (
    <>
      <EncabezadoPagina
        titulo={modulo.nombre}
        bajada={
          <>
            {area?.nombre}. Llega en la{" "}
            <b>
              etapa {modulo.etapa}, {etapa?.nombre}
            </b>{" "}
            ({etapa?.ventana}). Va a mostrar lo de <b>{alcance}</b>, el alcance elegido en la barra.
          </>
        }
        extra={
          <>
            <Insignia>Sin habilitar</Insignia>
            {/* La acción de escritura del módulo: la CNRT no la ve (REQ-PLA-006). */}
            <Escritura>
              <Link to="/modulos/$slug/nuevo" params={{ slug }} className={clasesDeBoton("primario")}>
                <Plus aria-hidden="true" />
                Nuevo registro
              </Link>
            </Escritura>
          </>
        }
      />
      <div className="modulo">
        <Panel titulo="Pantallas" alRas>
          <EstadoVacio
            titulo={`${modulo.nombre} todavía no tiene pantallas`}
            icono={Icono ? <Icono /> : undefined}
            accion={
              <Link to="/" className={clasesDeBoton("secundario")}>
                Ver el panorama
              </Link>
            }
          >
            Cuando se habilite, acá van a estar sus registros, cada plazo con la norma que lo respalda y la auditoría de
            cada cambio.
          </EstadoVacio>
        </Panel>
        <Panel titulo="Ficha del módulo">
          <dl className="ficha">
            <div className="ficha__fila">
              <dt>Código</dt>
              <dd className="mono">{modulo.codigo}</dd>
            </div>
            <div className="ficha__fila">
              <dt>Fuente principal</dt>
              <dd>{modulo.fuente}</dd>
            </div>
            <div className="ficha__fila">
              <dt>Desde la demo</dt>
              <dd>{modulo.desdeLaDemo ?? "Nada: se construye de cero"}</dd>
            </div>
            <div className="ficha__fila">
              <dt>Carpeta</dt>
              <dd className="mono">{modulo.carpeta}</dd>
            </div>
          </dl>
        </Panel>
      </div>
    </>
  );
}
