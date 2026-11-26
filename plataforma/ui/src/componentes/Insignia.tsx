import type { ReactNode } from "react";
import "./insignia.css";

/** Tonos con significado estricto: éxito = cumplido, atención = por vencer, alerta = vencido o cortado. */
export type TonoInsignia = "neutro" | "info" | "exito" | "atencion" | "alerta";

type Props = { tono?: TonoInsignia; punto?: boolean; children: ReactNode };

export function Insignia({ tono = "neutro", punto = false, children }: Props) {
  return (
    <span className={`insignia insignia--${tono}`}>
      {punto && <span className="insignia__punto" aria-hidden="true" />}
      {children}
    </span>
  );
}
