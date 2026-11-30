import { type Pedir, ProveedorAlcance } from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { CLAVE_DE_RAMALES, obtenerRamales } from "../api.ts";
import { catalogoDeLaConsulta } from "../logica/ramales.ts";

type Reintento = { reintentar: () => void; reintentando: boolean };

const ContextoDeReintento = createContext<Reintento | null>(null);

/**
 * El alcance de la shell con los ramales de la red (ADR 0014, opción A): pide `GET /red/ramales` una vez por sesión
 * (la caché se vacía al salir, main.tsx) y se los pasa a `ProveedorAlcance` como catálogo. @crm/ui los cruza con lo
 * que permite el token; acá solo se traen. El selector lee de este mismo lugar cómo volver a pedirlos si fallaron.
 */
export function AlcanceConLaRed({ children, cliente }: { children: ReactNode; cliente?: Pedir }) {
  const consulta = useQuery({
    queryKey: CLAVE_DE_RAMALES,
    queryFn: ({ signal }) => obtenerRamales(signal, cliente),
  });
  const { status, data, error, refetch, isFetching } = consulta;
  const catalogo = useMemo(() => catalogoDeLaConsulta({ status, data, error }), [status, data, error]);
  const reintento = useMemo(
    () => ({ reintentar: () => void refetch(), reintentando: isFetching }),
    [refetch, isFetching],
  );
  return (
    <ContextoDeReintento.Provider value={reintento}>
      <ProveedorAlcance catalogo={catalogo}>{children}</ProveedorAlcance>
    </ContextoDeReintento.Provider>
  );
}

/** Cómo volver a pedir los ramales; `null` fuera de `AlcanceConLaRed` (el selector sin catálogo no reintenta). */
export function useReintentoDeRamales(): Reintento | null {
  return useContext(ContextoDeReintento);
}
