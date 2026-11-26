import { Eye } from "lucide-react";
import type { ReactNode } from "react";
import { EstadoVacio } from "../componentes/EstadoVacio.tsx";
import { Panel } from "../componentes/Panel.tsx";
import { useUsuario } from "../sesion/contexto.tsx";
import { EncabezadoPagina } from "../shell/EncabezadoPagina.tsx";

/**
 * Lo que ve quien no escribe al abrir una ruta de escritura (por ejemplo, desde un enlace copiado). La guarda
 * (sesion/guardas.ts) la muestra en lugar de la pantalla; la API rechaza la escritura igual (REQ-PLA-006).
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
