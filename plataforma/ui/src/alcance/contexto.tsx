import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useAlcancePermitido, useUsuario } from "../sesion/contexto.tsx";
import {
  type AlcanceElegido,
  type CatalogoDeRamales,
  type EstadoDeRamales,
  estadoDeRamales,
  type OpcionDeAlcance,
  opcionesDeAlcance,
  opcionVigente,
} from "./alcance.ts";
import { alcanceGuardado, guardarAlcance } from "./guardado.ts";

export type ValorDeAlcance = {
  /** Lo que el usuario del login puede elegir (REQ-PLA-006). */
  opciones: readonly OpcionDeAlcance[];
  /** Los ramales del selector: sin catálogo, cargando, error o sin ramales (con el motivo), o listos (ADR 0014). */
  ramales: EstadoDeRamales;
  /**
   * Puede ver todos los ramales pero no hay catálogo con qué elegirlos.
   * @deprecated Usar `ramales`. Queda hasta que apps/web pase el catálogo (T1-63).
   */
  ramalesPendientes: boolean;
  /** El alcance que rige en todas las pantallas; `null` si el usuario no tiene líneas. */
  actual: OpcionDeAlcance | null;
  elegir: (opcion: AlcanceElegido) => void;
};

const Contexto = createContext<ValorDeAlcance | null>(null);

/**
 * El único lugar del alcance elegido (línea › ramal): lo leen el selector, las migas y las rutas con `useAlcance`.
 * Arranca con lo último que eligió este usuario en este navegador, si todavía lo puede ver.
 *
 * `catalogo` son los ramales de la red por línea que la web pide a la API (ADR 0014): el selector ofrece los que,
 * además, permite el login. Es solo un filtro de vista: los permisos salen del token, nunca del catálogo (REQ-PLA-006).
 */
export function ProveedorAlcance({ children, catalogo }: { children: ReactNode; catalogo?: CatalogoDeRamales }) {
  const usuarioId = useUsuario()?.id ?? null;
  const permitido = useAlcancePermitido();
  const { opciones, ramalesPendientes } = useMemo(() => opcionesDeAlcance(permitido, catalogo), [permitido, catalogo]);
  const ramales = useMemo(() => estadoDeRamales(permitido, catalogo), [permitido, catalogo]);
  // Por usuario: si cambia la cuenta en la pestaña, rige lo guardado de la cuenta nueva.
  const [elegidos, setElegidos] = useState<Record<string, AlcanceElegido>>({});
  const guardado = useMemo(() => (usuarioId ? alcanceGuardado(usuarioId) : null), [usuarioId]);
  const actual = opcionVigente((usuarioId && elegidos[usuarioId]) ?? guardado, opciones);

  const elegir = useCallback(
    ({ linea, ramal }: AlcanceElegido) => {
      if (!usuarioId) return;
      setElegidos((antes) => ({ ...antes, [usuarioId]: { linea, ramal } }));
      guardarAlcance(usuarioId, { linea, ramal });
    },
    [usuarioId],
  );

  const valor = useMemo(
    () => ({ opciones, ramales, ramalesPendientes, actual, elegir }),
    [opciones, ramales, ramalesPendientes, actual, elegir],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/** El alcance elegido y lo que se puede elegir. */
export function useAlcance(): ValorDeAlcance {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useAlcance va dentro de <ProveedorAlcance>");
  return valor;
}
