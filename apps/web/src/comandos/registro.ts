// Registro abierto de comandos (T0-34): las acciones de cada módulo («Nuevo suceso») entran al menú sin tocar el menú.
// Como dice el ADR 0010, un módulo no importa apps/web: exporta sus descriptores desde modulos/<m>/src/web y el
// montaje (apps/web/src/modulos.ts) los registra acá con `registrarComandos`. Las de escritura se marcan con
// `escritura: true` y el menú no se las ofrece a quien es de solo lectura (REQ-PLA-006). El registro vive en el
// navegador, mientras la página esté abierta.

import { useSyncExternalStore } from "react";
import type { Comando } from "./comandos.ts";

/** Lo que el menú le cuenta a cada fuente para que decida qué ofrecer. */
export type ContextoDeRegistro = { ruta: string };

export type FuenteDeComandos = (contexto: ContextoDeRegistro) => readonly Comando[];

const fuentes = new Map<string, FuenteDeComandos>();
const oyentes = new Set<() => void>();
/** Cambia con cada registro: es la «foto» que lee `useSyncExternalStore`. */
let version = 0;

function avisar() {
  version++;
  for (const oyente of oyentes) oyente();
}

/**
 * Registra los comandos de un módulo. Sus ids quedan prefijados con el del módulo («sucesos:nuevo-suceso»): dos
 * módulos no se pisan. Registrar otra vez con el mismo id reemplaza la fuente. Devuelve cómo quitarla.
 */
export function registrarComandos(modulo: string, fuente: FuenteDeComandos): () => void {
  fuentes.set(modulo, fuente);
  avisar();
  return () => {
    if (fuentes.get(modulo) !== fuente) return;
    fuentes.delete(modulo);
    avisar();
  };
}

/** Los comandos de todos los módulos registrados para el contexto actual, en el orden en que se registraron. */
export function comandosRegistrados(contexto: ContextoDeRegistro): Comando[] {
  return [...fuentes].flatMap(([modulo, fuente]) => fuente(contexto).map((c) => ({ ...c, id: `${modulo}:${c.id}` })));
}

export function suscribirRegistro(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** Se vuelve a pintar cuando un módulo registra o quita comandos; los comandos se piden con `comandosRegistrados`. */
export function useVersionDelRegistro(): number {
  return useSyncExternalStore(suscribirRegistro, () => version);
}
