// Punto de composición del worker (ADR 0009 §2): el único lugar que arma las dependencias entre módulos. Crea la
// implementación de cada puerto de consulta (por ahora `crearConsultasDeRed()` de red ferroviaria), una sola vez, y se
// la pasa con la concesión a las fábricas de registro.ts. Devuelve los suscriptores y las tareas de todos los módulos,
// listos para `crearWorker`, y no deja arrancar si un nombre se repite o no es del módulo que lo registra.
import type { Suscriptor } from "@crm/eventos";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import type { ConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { type ModuloDelWorker, type Puertos, modulos as registrados } from "./registro.ts";
import { type TareaProgramada, validarTareas } from "./tareas.ts";

export type OpcionesDeComposicion = {
  configuracion: ConfiguracionDeLosModulos;
  /** Los módulos a componer: por omisión, los de registro.ts. */
  modulos?: readonly ModuloDelWorker[];
};

export type ModulosCompuestos = {
  suscriptores: Suscriptor[];
  tareas: TareaProgramada[];
};

/** Un nombre `<modulo>.<proposito>` tiene que ser del módulo que lo registra: dos módulos no comparten cola. */
function exigirDelModulo(modulo: string, que: "La tarea" | "El suscriptor", nombre: string) {
  if (!nombre.startsWith(`${modulo}.`)) {
    throw new Error(`${que} ${nombre} del módulo ${modulo} tiene que llamarse ${modulo}.<proposito>`);
  }
}

export function componerModulos({ configuracion, modulos = registrados }: OpcionesDeComposicion): ModulosCompuestos {
  const puertos: Puertos = {
    concesion: configuracion.concesion,
    consultasDeRed: crearConsultasDeRed({ empresaConcesionaria: configuracion.concesion.empresa }),
  };
  const suscriptores: Suscriptor[] = [];
  const tareas: TareaProgramada[] = [];
  for (const modulo of modulos) {
    for (const suscriptor of modulo.suscriptores?.(puertos) ?? []) {
      exigirDelModulo(modulo.nombre, "El suscriptor", suscriptor.nombre);
      suscriptores.push(suscriptor);
    }
    for (const tarea of modulo.tareas?.(puertos) ?? []) {
      exigirDelModulo(modulo.nombre, "La tarea", tarea.nombre);
      tareas.push(tarea);
    }
  }
  // Nombres únicos en todo el sistema: cada uno es una cola de pg-boss (ADR 0003).
  validarTareas(tareas);
  const nombres = new Set<string>();
  for (const { nombre } of suscriptores) {
    if (nombres.has(nombre)) throw new Error(`Suscriptor repetido: ${nombre}`);
    nombres.add(nombre);
  }
  return { suscriptores, tareas };
}
