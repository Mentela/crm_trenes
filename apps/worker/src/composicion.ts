// Punto de composición del worker (ADR 0009 §2): el único lugar que arma las dependencias entre módulos. Crea la
// implementación de cada puerto de consulta (por ahora `crearConsultasDeRed()` de red ferroviaria), una sola vez, y se
// la pasa con la concesión a las fábricas de registro.ts. La red recibe de la concesión la toma de posesión (para la
// clase meta, técnico 26.2.6) y la empresa concesionaria (responsable por defecto de cada km), igual que en la API.
// Devuelve los suscriptores y las tareas de todos los módulos, listos para `crearWorker`, y no deja arrancar si un
// nombre se repite o no es del módulo que lo registra.
import type { Suscriptor } from "@crm/eventos";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import type { ConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { type ModuloDelWorker, type Puertos, modulos as registrados } from "./registro.ts";
import { type TareaProgramada, validarTareas } from "./tareas.ts";

/** La zona de los plazos del contrato: la toma de posesión es un día de la Argentina, no de UTC. */
const ZONA_DE_LA_CONCESION = "America/Argentina/Buenos_Aires";
const FECHA_CIVIL = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA_DE_LA_CONCESION,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * El día (`AAAA-MM-DD`) de la toma de posesión en la Argentina. La configuración la da como instante con zona; la red
 * cuenta el plazo de la clase exigida en fechas civiles (técnico 26.2.6: dos años desde la TdP), y la fecha UTC de un
 * instante de la noche argentina ya sería el día siguiente. Es la misma conversión que `apps/api/src/composicion.ts`:
 * una app no importa a la otra (ADR 0001), y redFerroviaria.test.ts compara las dos composiciones.
 */
export function fechaCivilDeLaTomaDePosesion(tomaDePosesion: Date): string {
  return FECHA_CIVIL.format(tomaDePosesion);
}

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
    consultasDeRed: crearConsultasDeRed({
      tomaDePosesion: fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion),
      empresaConcesionaria: configuracion.concesion.empresa,
    }),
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
