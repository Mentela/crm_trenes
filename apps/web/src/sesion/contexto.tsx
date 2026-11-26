import { createContext, type ReactNode, useCallback, useContext, useSyncExternalStore } from "react";
import { type AlcancePermitido, SIN_ALCANCE } from "../alcance/alcance.ts";
import { puedeEscribir, type UsuarioWeb } from "./usuario.ts";

/** Lo que la interfaz lee de la sesión: el usuario actual, su alcance y el aviso de que cambió. */
export type FuenteDeSesion = {
  usuario: () => UsuarioWeb | null;
  /** Líneas y ramales que permite el login. Una fuente sin alcance no permite ninguno (mínimo privilegio). */
  alcancePermitido?: () => AlcancePermitido;
  suscribir: (oyente: () => void) => () => void;
};

const Contexto = createContext<FuenteDeSesion | null>(null);

export function ProveedorSesion({ sesion, children }: { sesion: FuenteDeSesion; children: ReactNode }) {
  return <Contexto.Provider value={sesion}>{children}</Contexto.Provider>;
}

/** El usuario con sesión, o `null`. Se vuelve a pintar cuando ingresa, renueva el token, sale o vence. */
export function useUsuario(): UsuarioWeb | null {
  const sesion = useContext(Contexto);
  if (!sesion) throw new Error("useUsuario va dentro de <ProveedorSesion>");
  // Métodos de una clase: se llaman sobre la sesión (sin perder `this`) y con referencias estables.
  const suscribir = useCallback((oyente: () => void) => sesion.suscribir(oyente), [sesion]);
  const leer = useCallback(() => sesion.usuario(), [sesion]);
  return useSyncExternalStore(suscribir, leer, leer);
}

/** Las líneas y los ramales del login (REQ-PLA-006). Se vuelve a pintar cuando cambia la sesión. */
export function useAlcancePermitido(): AlcancePermitido {
  const sesion = useContext(Contexto);
  if (!sesion) throw new Error("useAlcancePermitido va dentro de <ProveedorSesion>");
  const suscribir = useCallback((oyente: () => void) => sesion.suscribir(oyente), [sesion]);
  const leer = useCallback(() => sesion.alcancePermitido?.() ?? SIN_ALCANCE, [sesion]);
  return useSyncExternalStore(suscribir, leer, leer);
}

type PropsEscritura = {
  children: ReactNode;
  /** Lo que ve en su lugar quien no escribe (por ejemplo, una nota de solo lectura). */
  sino?: ReactNode;
};

/**
 * Envuelve toda acción de escritura (crear, editar, cerrar, firmar). La CNRT no la ve (REQ-PLA-006, técnico 10.2).
 * Es interfaz: la API rechaza la escritura igual (403) aunque alguien arme el pedido a mano.
 */
export function Escritura({ children, sino = null }: PropsEscritura) {
  return <>{puedeEscribir(useUsuario()) ? children : sino}</>;
}
