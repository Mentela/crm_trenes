import { getRouteApi, Link } from "@tanstack/react-router";
import { FilePlus } from "lucide-react";
import { clasesDeBoton } from "../componentes/Boton.tsx";
import { EstadoVacio } from "../componentes/EstadoVacio.tsx";
import { Insignia } from "../componentes/Insignia.tsx";
import { Panel } from "../componentes/Panel.tsx";
import { etapaPorNumero, moduloPorSlug } from "../logica/catalogo.ts";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";

const ruta = getRouteApi("/_app/modulos/$slug/nuevo");

/**
 * Alta de un registro del módulo. Es la ruta de escritura de cada módulo (la guarda por rol la cierra a la CNRT);
 * mientras el módulo no está habilitado, dice cuándo llega. El formulario lo trae la carpeta web/ del módulo.
 */
export function RegistroNuevo() {
  const { slug } = ruta.useParams();
  const modulo = moduloPorSlug(slug);
  if (!modulo) return null;
  const etapa = etapaPorNumero(modulo.etapa);
  return (
    <>
      <EncabezadoPagina
        titulo={`Nuevo registro · ${modulo.nombre}`}
        bajada={
          <>
            El alta llega con el módulo, en la{" "}
            <b>
              etapa {modulo.etapa}, {etapa?.nombre}
            </b>{" "}
            ({etapa?.ventana}).
          </>
        }
        extra={<Insignia>Sin habilitar</Insignia>}
      />
      <Panel titulo="Formulario de alta">
        <EstadoVacio
          titulo="Todavía no se pueden cargar registros"
          icono={<FilePlus />}
          accion={
            <Link to="/modulos/$slug" params={{ slug }} className={clasesDeBoton("secundario")}>
              Volver al módulo
            </Link>
          }
        >
          Cuando se habilite, acá vas a cargar el registro con su ubicación por ramal y km; cada alta queda en la
          auditoría.
        </EstadoVacio>
      </Panel>
    </>
  );
}
