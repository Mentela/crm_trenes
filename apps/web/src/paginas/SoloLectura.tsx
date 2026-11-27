import { clasesDeBoton, EstadoVacio, Panel, useUsuario } from "@crm/ui";
import { Link } from "@tanstack/react-router";
import { Eye } from "lucide-react";
import type { ReactNode } from "react";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";

/** «Solo lectura» en una ruta de escritura de un módulo, con la vuelta a la portada del módulo. */
export function SoloLecturaDeModulo({ slug }: { slug: string }) {
  return (
    <SoloLectura
      volver={
        <Link to="/modulos/$slug" params={{ slug }} className={clasesDeBoton("secundario")}>
          Volver al módulo
        </Link>
      }
    />
  );
}

/**
 * Lo que ve quien no escribe al abrir una ruta de escritura (por ejemplo, desde un enlace copiado). La guarda
 * (`exigirEscritura` de @crm/ui) la muestra en lugar de la pantalla; la API rechaza la escritura igual (REQ-PLA-006).
 */
export function SoloLectura({ volver }: { volver: ReactNode }) {
  const usuario = useUsuario();
  const esCnrt = usuario?.roles.includes("cnrt") ?? false;
  return (
    <>
      <EncabezadoPagina
        titulo="Tu acceso es de solo lectura"
        bajada={
          esCnrt ? (
            <>
              Tu cuenta es de la <b>CNRT</b>: consultás los registros de tráfico y mantenimiento sin modificarlos, y
              cada consulta queda auditada (técnico 10.2).
            </>
          ) : (
            <>
              Tu cuenta no tiene un rol que permita cargar ni modificar registros. Si te hace falta, pedíselo a quien
              administra los accesos de tu empresa.
            </>
          )
        }
      />
      <Panel titulo="Esta pantalla es para cargar datos">
        <EstadoVacio titulo="No hay nada para cargar desde tu cuenta" icono={<Eye />} accion={volver}>
          Si hace falta registrar o corregir algo, pedíselo al concesionario: cada cambio queda en la auditoría con
          quién lo hizo.
        </EstadoVacio>
      </Panel>
    </>
  );
}
