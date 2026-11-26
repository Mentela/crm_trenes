import { useAhora } from "../componentes/useAhora.ts";
import { horaOficial } from "../logica/hora.ts";

/** Reloj de la cabecera: hora oficial de Argentina (UTC−3), la misma para todos los que miran el sistema. */
export function HoraOficial() {
  const ahora = useAhora(1000);
  const { horas, minutos, segundos } = horaOficial(ahora);
  return (
    <div className="hora-oficial" role="timer" aria-label="Hora oficial de Argentina (UTC−3)">
      <span className="hora-oficial__pulso" aria-hidden="true" />
      <time className="hora-oficial__hora" dateTime={ahora.toISOString()}>
        {horas}:{minutos}
        <span className="hora-oficial__segundos">:{segundos}</span>
      </time>
      <span className="hora-oficial__zona">Hora oficial</span>
    </div>
  );
}
