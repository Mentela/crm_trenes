// El 403 `rol-reservado-no-habilitado` (contrato en plataforma/ui/SPEC.md, T1-113): la sesión es válida pero la
// asignación de roles está mal, así que no se reinicia la sesión (T1-109). El cliente HTTP lo avisa a la sesión de la
// web (cliente.ts) y la shell lo muestra con <AvisoDeRolNoHabilitado />.

import { type UsuarioWeb, useUsuario } from "@crm/ui";
import { useSyncExternalStore } from "react";

/**
 * A quién respondió la API ese 403, con qué roles y de qué empresa: el aviso rige mientras siga adentro así. La
 * empresa cuenta porque la asignación se puede corregir de los dos lados (el rol o la empresa del usuario).
 */
export type MarcaDeRolNoHabilitado = { usuario: string; roles: string };

const rolesDe = (usuario: UsuarioWeb) => `${[...usuario.roles].sort().join(" ")}@${usuario.empresa ?? ""}`;

/**
 * El aviso sigue en pie: es el mismo usuario con los mismos roles y la misma empresa. Si corrigen la asignación, el
 * token renovado trae otros claims y el aviso se va; otro usuario en la misma pestaña no lo hereda.
 */
export function rolNoHabilitadoVigente(marca: MarcaDeRolNoHabilitado | null, usuario: UsuarioWeb | null): boolean {
  return marca !== null && usuario !== null && marca.usuario === usuario.id && marca.roles === rolesDe(usuario);
}

let marca: MarcaDeRolNoHabilitado | null = null;
const oyentes = new Set<() => void>();

function publicar(nueva: MarcaDeRolNoHabilitado | null) {
  if (nueva?.usuario === marca?.usuario && nueva?.roles === marca?.roles) return;
  marca = nueva;
  for (const oyente of oyentes) oyente();
}

/** La API respondió ese 403 a `usuario`. Sin usuario (el pedido llevó token, no debería pasar) no hay a quién avisar. */
export function avisarRolNoHabilitado(usuario: UsuarioWeb | null) {
  if (usuario) publicar({ usuario: usuario.id, roles: rolesDe(usuario) });
}

/** Al salir de la sesión, y entre tests. */
export function olvidarRolNoHabilitado() {
  publicar(null);
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

const leer = () => marca;

/** Hay que mostrarle el aviso a quien está adentro. */
export function useRolNoHabilitado(): boolean {
  const usuario = useUsuario();
  return rolNoHabilitadoVigente(useSyncExternalStore(suscribir, leer, leer), usuario);
}
