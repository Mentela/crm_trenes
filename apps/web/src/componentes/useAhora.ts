import { useEffect, useState } from "react";

/** La hora actual, renovada cada `intervaloMs`. Un solo temporizador por componente, limpio al desmontar. */
export function useAhora(intervaloMs: number, activo = true): Date {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    if (!activo) return;
    const id = window.setInterval(() => setAhora(new Date()), intervaloMs);
    return () => window.clearInterval(id);
  }, [intervaloMs, activo]);
  return ahora;
}
