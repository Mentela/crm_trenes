import {
  clasesDeBoton,
  Escritura,
  EstadoVacio,
  Insignia,
  Panel,
  puedeEscribir,
  textoDeMiga,
  useAlcance,
  useUsuario,
} from "@crm/ui";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight, Plus } from "lucide-react";
import { AREAS, etapaPorNumero, moduloPorSlug } from "../logica/catalogo.ts";
import type { PaginaDeLaFicha } from "../modulos.ts";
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
  return <FichaDeModulo slug={slug} />;
}

/**
 * La ficha de un módulo por su slug: la usa también el montaje (modulos.ts) si el módulo no declara su portada. Un
 * módulo montado sin portada (ambiente, con su app de campo) la recibe con las páginas que se pueden enlazar: la ficha
 * las lista en lugar del estado vacío, para que se llegue a ellas desde la navegación.
 */
export function FichaDeModulo({ slug, paginas = [] }: { slug: string; paginas?: readonly PaginaDeLaFicha[] }) {
  const alcance = textoDeMiga(useAlcance().actual);
  const escribe = puedeEscribir(useUsuario());
  // La ruta ya rechazó los slugs que no existen (rutas.tsx): acá el módulo siempre está.
  const modulo = moduloPorSlug(slug);
  if (!modulo) return null;
  const etapa = etapaPorNumero(modulo.etapa);
  const area = AREAS.find((a) => a.id === modulo.area);
  const Icono = ICONO_DE_MODULO[modulo.codigo];

  if (paginas.length > 0) {
    // La CNRT no ve las páginas de carga: la ruta igual le mostraría «solo lectura» (REQ-PLA-006).
    const visibles = paginas.filter((p) => escribe || !p.escritura);
    return (
      <>
        <EncabezadoPagina
          titulo={modulo.nombre}
          bajada={
            <>
              {area?.nombre}. Sus pantallas muestran lo de <b>{alcance}</b>, el alcance elegido en la barra.
            </>
          }
        />
        <div className="modulo">
          <Panel titulo="Pantallas" alRas>
            {visibles.length > 0 ? (
              <ul className="pantallas" aria-label={`Pantallas de ${modulo.nombre}`}>
                {visibles.map((p) => (
                  <li key={p.href}>
                    <a className="pantallas__enlace" href={p.href}>
                      <span>{p.titulo}</span>
                      <ChevronRight aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <EstadoVacio titulo="Estas pantallas son de carga" icono={Icono ? <Icono /> : undefined}>
                Tu acceso es de solo lectura y, por ahora, las pantallas de {modulo.nombre} son para cargar datos.
              </EstadoVacio>
            )}
          </Panel>
          <FichaTecnica slug={slug} />
        </div>
      </>
    );
  }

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
        <FichaTecnica slug={slug} />
      </div>
    </>
  );
}

/** De dónde sale el módulo: código, fuente, demo y carpeta. */
function FichaTecnica({ slug }: { slug: string }) {
  const modulo = moduloPorSlug(slug);
  if (!modulo) return null;
  return (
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
  );
}
