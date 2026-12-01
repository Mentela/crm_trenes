import { type Pedir, ProveedorAlcance } from "@crm/ui";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useMemo } from "react";
import { CLAVE_DE_RAMALES, obtenerRamales } from "../api.ts";
import { catalogoDeLaConsulta, rolNoHabilitadoEnLaConsulta } from "../logica/ramales.ts";
import { useRolNoHabilitado } from "../sesion/rolNoHabilitado.ts";

type Reintento = {
  reintentar: () => void;
  reintentando: boolean;
  /** Los ramales no llegaron por el 403 `rol-reservado-no-habilitado`: lo avisa la franja de roles (T1-138). */
  rolNoHabilitado: boolean;
};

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
  // Con el 403 `rol-reservado-no-habilitado` no hay catálogo ni aviso de error propio: lo da la franja de roles.
  const rolNoHabilitado = rolNoHabilitadoEnLaConsulta({ status, data, error });
  // Sin «Reintentar» para ese caso, los ramales se vuelven a pedir solos cuando la franja deja de regir (el token
  // renovado trae otros roles). Si la API responde el mismo 403, la franja vuelve y no se repite el pedido.
  const franjaVigente = useRolNoHabilitado();
  useEffect(() => {
    if (rolNoHabilitado && !franjaVigente) void refetch();
  }, [rolNoHabilitado, franjaVigente, refetch]);
  const catalogo = useMemo(
    () => (rolNoHabilitado ? undefined : catalogoDeLaConsulta({ status, data, error })),
    [rolNoHabilitado, status, data, error],
  );
  const reintento = useMemo(
    () => ({
      reintentar: () => void refetch(),
      reintentando: isFetching,
      rolNoHabilitado,
    }),
    [refetch, isFetching, rolNoHabilitado],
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
