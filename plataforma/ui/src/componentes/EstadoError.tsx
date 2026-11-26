import { RotateCw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Boton } from "./Boton.tsx";
import "./estados.css";

type Props = {
  /** El problema, dicho como lo vive quien usa el sistema. */
  titulo: string;
  /** Qué pasó y qué se puede hacer. */
  children?: ReactNode;
  alReintentar?: () => void;
  reintentando?: boolean;
  /** Otra salida además del reintento (por ejemplo, volver al panorama). */
  accion?: ReactNode;
};

/** Error con su salida: dice qué falló y deja reintentar sin perder el lugar. */
export function EstadoError({ titulo, children, alReintentar, reintentando = false, accion }: Props) {
  return (
    <div className="estado estado--error" role="alert">
      <span className="estado__icono" aria-hidden="true">
        <TriangleAlert />
      </span>
      <p className="estado__titulo">{titulo}</p>
      {children && <p className="estado__texto">{children}</p>}
      {(alReintentar || accion) && (
        <div className="estado__accion">
          {alReintentar && (
            <Boton icono={<RotateCw aria-hidden="true" />} cargando={reintentando} onClick={alReintentar}>
              Reintentar
            </Boton>
          )}
          {accion}
        </div>
      )}
    </div>
  );
}
