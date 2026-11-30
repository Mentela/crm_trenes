import { ShieldAlert } from "lucide-react";
import { useRolNoHabilitado } from "./rolNoHabilitado.ts";
import "./rol-no-habilitado.css";

/** El texto que fija T1-109 para el 403 `rol-reservado-no-habilitado`. */
export const TEXTO_DE_ROL_NO_HABILITADO =
  "Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles";

/**
 * Franja de la shell, bajo la cabecera, para el 403 `rol-reservado-no-habilitado` (T1-109): la API rechaza lo que
 * pide quien tiene un rol reservado mal asignado. No es una sesión vencida, así que no lleva al acceso: dice qué
 * pasa y a quién recurrir. Se va sola cuando el token trae otros roles o sale la sesión (rolNoHabilitado.ts).
 * `role="alert"`: frena el trabajo, así que se anuncia apenas aparece.
 */
export function AvisoDeRolNoHabilitado() {
  if (!useRolNoHabilitado()) return null;
  return (
    <section className="rol-no-habilitado" role="alert" aria-label="Asignación de roles">
      <ShieldAlert aria-hidden="true" className="rol-no-habilitado__icono" />
      <p className="rol-no-habilitado__texto">
        <b>{TEXTO_DE_ROL_NO_HABILITADO}.</b>{" "}
        <span>Tu sesión sigue abierta: cuando la corrijan, este aviso se va solo.</span>
      </p>
    </section>
  );
}
