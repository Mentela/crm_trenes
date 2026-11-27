// Lo que una pantalla muestra de la cola sin conexión (T1-57): los pendientes y los rechazos del usuario de la
// sesión, nunca lo capturado por otro en el mismo teléfono. Se vuelve a leer cuando cambia la cola o la sesión.

import { useEffect, useState } from "react";
import { useUsuario } from "../sesion/contexto.tsx";
import type { UsuarioWeb } from "../sesion/usuario.ts";
import type { ColaSinConexion, EntradaDeCola } from "./cola.ts";

export type EstadoDeLaCola = {
  cargando: boolean;
  pendientes: EntradaDeCola[];
  /** Rechazos definitivos de la API, con su motivo: quedan a la vista hasta que quien capturó los descarte. */
  rechazados: EntradaDeCola[];
  error: Error | null;
};

const INICIAL: EstadoDeLaCola = { cargando: true, pendientes: [], rechazados: [], error: null };

export function useColaSinConexion(cola: ColaSinConexion): EstadoDeLaCola {
  const usuario = useUsuario();
  // Lo leído queda marcado con el usuario y la cola de los que salió: apenas cambia la sesión, se deja de mostrar lo
  // del anterior aunque la lectura nueva todavía no haya llegado (teléfono compartido).
  const [leido, setLeido] = useState<{ de: UsuarioWeb | null; cola: ColaSinConexion; estado: EstadoDeLaCola } | null>(
    null,
  );

  useEffect(() => {
    let vigente = true;
    const setEstado = (estado: EstadoDeLaCola) => setLeido({ de: usuario, cola, estado });
    const leer = () => {
      cola.entradasDe(usuario).then(
        (entradas) => {
          if (!vigente) return;
          setEstado({
            cargando: false,
            pendientes: entradas.filter((e) => e.estado === "pendiente"),
            rechazados: entradas.filter((e) => e.estado === "rechazado"),
            error: null,
          });
        },
        (error: unknown) => {
          if (!vigente) return;
          setEstado({
            cargando: false,
            pendientes: [],
            rechazados: [],
            error: error instanceof Error ? error : new Error(String(error)),
          });
        },
      );
    };
    leer();
    const dejar = cola.suscribir(leer);
    return () => {
      vigente = false;
      dejar();
    };
  }, [cola, usuario]);

  return leido && leido.de === usuario && leido.cola === cola ? leido.estado : INICIAL;
}
