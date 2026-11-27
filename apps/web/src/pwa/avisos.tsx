import { Boton, type ColaSinConexion, useColaSinConexion } from "@crm/ui";
import { RefreshCw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useVersionNueva } from "./version.ts";
import "./pwa.css";

/**
 * Hay una versión nueva del CRM descargada (T1-68). No se activa sola: quien opera elige cuándo, y al activarla se
 * recarga la pantalla completa (registro.ts), nunca una mezcla de la versión vieja y la nueva.
 */
export function AvisoDeVersion() {
  const version = useVersionNueva();
  const [activando, setActivando] = useState(false);
  if (!version) return null;
  const activar = () => {
    if (activando) return;
    setActivando(true);
    version.activar();
  };
  return (
    <section className="aviso-de-version" role="status" aria-label="Versión nueva">
      <span className="aviso-de-version__icono" aria-hidden="true">
        <RefreshCw />
      </span>
      <p className="aviso-de-version__texto">
        <b>Hay una versión nueva del CRM.</b>{" "}
        <span>Se actualiza la pantalla completa: guardá lo que estés cargando antes.</span>
      </p>
      <Boton variante="primario" tamano="chico" cargando={activando} onClick={activar}>
        {activando ? "Actualizando…" : "Actualizar ahora"}
      </Boton>
    </section>
  );
}

function useEnLinea(): boolean {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const actualizar = () => setEnLinea(navigator.onLine !== false);
    window.addEventListener("online", actualizar);
    window.addEventListener("offline", actualizar);
    return () => {
      window.removeEventListener("online", actualizar);
      window.removeEventListener("offline", actualizar);
    };
  }, []);
  return enLinea;
}

const textoDePendientes = (n: number) => (n === 1 ? "1 envío espera la señal" : `${n} envíos esperan la señal`);

/**
 * Franja de «Sin conexión» de la shell (T1-68): la pantalla sigue abierta con lo último que se cargó, y lo que la
 * cola sin conexión guardó (T1-57) se envía solo al volver la señal. Con conexión no ocupa lugar.
 */
export function EstadoDeConexion({ cola }: { cola: ColaSinConexion }) {
  const enLinea = useEnLinea();
  const { pendientes } = useColaSinConexion(cola);
  if (enLinea) return null;
  return (
    <section className="sin-conexion" role="status" aria-label="Estado de la conexión">
      <WifiOff aria-hidden="true" className="sin-conexion__icono" />
      <p className="sin-conexion__texto">
        <b>Sin conexión.</b>{" "}
        <span>Ves lo último que se cargó; lo que se guarde sin señal se envía solo cuando vuelva.</span>
      </p>
      {pendientes.length > 0 && (
        <span className="sin-conexion__pendientes">{textoDePendientes(pendientes.length)}</span>
      )}
    </section>
  );
}
