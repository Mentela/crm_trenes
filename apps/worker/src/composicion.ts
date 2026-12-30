// Punto de composición del worker (ADR 0009 §2): el único lugar que arma las dependencias entre módulos. Crea la
// implementación de cada puerto de consulta (por ahora `crearConsultasDeRed()` de red ferroviaria), una sola vez, y se
// la pasa con la concesión a las fábricas de registro.ts. La red recibe de la concesión la toma de posesión (para la
// clase meta, técnico 26.2.6) y la empresa concesionaria (responsable por defecto de cada km), igual que en la API.
// El mismo día de la toma de posesión va a los avisos de STC y de tráfico (T1-389).
// También arma, una sola vez, el almacén de evidencias de @crm/archivos (T1-207), que el worker solo consulta y lee, y el
// de exportaciones (T1-125) para el trabajo `exportacion.completa` (T1-126).
// El puerto que mira en pg-boss el trabajo de un pedido de exportación (T1-267) usa el pg-boss del worker, que arranca
// después: `crearWorker` se lo pasa con `alIniciarPgBoss`.
// Devuelve los suscriptores, las tareas y los trabajos de todos los módulos, listos para `crearWorker`, y no deja
// arrancar si un nombre se repite o no es del módulo que lo registra.
import { type Almacen, crearAlmacen, crearAlmacenDeExportaciones } from "@crm/archivos";
import { filtroValido, type Suscriptor } from "@crm/eventos";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { crearConsultasDeRed } from "@crm/red-ferroviaria/consultas";
import type { PgBoss } from "pg-boss";
import type { ConfiguracionDeExportacion } from "./configuracionDeExportacion.ts";
import type { ConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import type { ConfiguracionDelDisco } from "./configuracionDelDisco.ts";
import type { DependenciasDeExportacionCompleta } from "./exportacion/exportacionCompleta.ts";
import { crearTrabajosDelPedido } from "./exportacion/trabajosDelPedido.ts";
import { type ModuloDelWorker, type Puertos, modulos as registrados } from "./registro.ts";
import { RegistroInvalido } from "./registroInvalido.ts";
import { type TareaProgramada, validarTareas } from "./tareas.ts";
import { type TrabajoADemanda, validarTrabajos } from "./trabajos.ts";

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

/** La del trabajo de exportación y la del disco donde deja los restos que no puede borrar (ADR 0024; T1-427). */
export type ExportacionDelWorker = ConfiguracionDeExportacion & { disco: ConfiguracionDelDisco };

export type OpcionesDeComposicion = {
  configuracion: ConfiguracionDeLosModulos;
  /** La del trabajo `exportacion.completa`; sin ella (`null`, solo fuera de producción) el trabajo no se registra. */
  exportacion?: ExportacionDelWorker | null;
  /** El almacén de evidencias: por omisión, el de la configuración. Los tests pasan uno de prueba. */
  almacen?: Almacen;
  /** La hora de las tareas de STC y de tráfico: por omisión, la del sistema. Los tests pasan una fija. */
  reloj?: Reloj;
  /** Los módulos a componer: por omisión, los de registro.ts. */
  modulos?: readonly ModuloDelWorker[];
};

export type ModulosCompuestos = {
  suscriptores: Suscriptor[];
  tareas: TareaProgramada[];
  trabajos: TrabajoADemanda[];
  /** Para `crearWorker`: le da a las tareas compuestas el pg-boss del worker, que arranca después de componer. */
  alIniciarPgBoss(boss: PgBoss): void;
};

/** Las dependencias del trabajo de exportación completa: la credencial de lectura y el almacén de T1-125. */
function dependenciasDeExportacion(
  configuracion: ExportacionDelWorker | null | undefined,
): DependenciasDeExportacionCompleta | null {
  if (!configuracion) return null;
  return {
    databaseUrlExportacion: configuracion.databaseUrl,
    almacen: crearAlmacenDeExportaciones(configuracion.archivos, configuracion.exportaciones),
    vencimientoDias: configuracion.exportaciones.vencimientoDias,
    disco: configuracion.disco,
  };
}

/** Un nombre `<modulo>.<proposito>` tiene que ser del módulo que lo registra: dos módulos no comparten cola. */
function exigirDelModulo(modulo: string, que: "La tarea" | "El suscriptor" | "El trabajo", nombre: string) {
  if (!nombre.startsWith(`${modulo}.`)) {
    throw new RegistroInvalido(`${que} ${nombre} del módulo ${modulo} tiene que llamarse ${modulo}.<proposito>`);
  }
}

const NOMBRE_DE_SUSCRIPTOR = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

/** Las mismas reglas del despachador, que lanza un `Error` común: el log no diría qué suscriptor es (T1-582). */
function validarSuscriptor({ nombre, tipos }: Suscriptor) {
  if (!NOMBRE_DE_SUSCRIPTOR.test(nombre)) {
    throw new RegistroInvalido(`Suscriptor con nombre inválido "${nombre}": usá <modulo>.<proposito>`);
  }
  if (!tipos.length || !tipos.every(filtroValido)) {
    throw new RegistroInvalido(`El suscriptor ${nombre} tiene un filtro inválido: usá *, modulo.* o un tipo exacto`);
  }
}

export function componerModulos({
  configuracion,
  exportacion,
  almacen = crearAlmacen(configuracion.archivos),
  reloj = relojDelSistema,
  modulos = registrados,
}: OpcionesDeComposicion): ModulosCompuestos {
  let boss: PgBoss | undefined;
  const puertos: Puertos = {
    concesion: configuracion.concesion,
    consultasDeRed: crearConsultasDeRed({
      tomaDePosesion: fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion),
      empresaConcesionaria: configuracion.concesion.empresa,
    }),
    diaDeLaTomaDePosesion: fechaCivilDeLaTomaDePosesion(configuracion.concesion.tomaDePosesion),
    reloj,
    almacen,
    tamanoMaximoDeArchivo: configuracion.archivos.tamanoMaximo,
    exportacion: dependenciasDeExportacion(exportacion),
    trabajosDelPedido: crearTrabajosDelPedido(() => {
      if (!boss) throw new Error("pg-boss no está iniciado: falta pasar `alIniciarPgBoss` a crearWorker");
      return boss;
    }),
  };
  const suscriptores: Suscriptor[] = [];
  const tareas: TareaProgramada[] = [];
  const trabajos: TrabajoADemanda[] = [];
  for (const modulo of modulos) {
    for (const suscriptor of modulo.suscriptores?.(puertos) ?? []) {
      exigirDelModulo(modulo.nombre, "El suscriptor", suscriptor.nombre);
      validarSuscriptor(suscriptor);
      suscriptores.push(suscriptor);
    }
    for (const tarea of modulo.tareas?.(puertos) ?? []) {
      exigirDelModulo(modulo.nombre, "La tarea", tarea.nombre);
      tareas.push(tarea);
    }
    for (const trabajo of modulo.trabajos?.(puertos) ?? []) {
      exigirDelModulo(modulo.nombre, "El trabajo", trabajo.nombre);
      if (trabajo.encoladoPor) exigirDelModulo(modulo.nombre, "El suscriptor", trabajo.encoladoPor.suscriptor);
      trabajos.push(trabajo);
    }
  }
  // Nombres únicos en todo el sistema: cada uno es una cola de pg-boss (ADR 0003).
  validarTareas(tareas);
  validarTrabajos(trabajos, tareas);
  const nombres = new Set<string>();
  for (const nombre of [
    ...suscriptores.map((s) => s.nombre),
    ...trabajos.flatMap((t) => (t.encoladoPor ? [t.encoladoPor.suscriptor] : [])),
  ]) {
    if (nombres.has(nombre)) throw new RegistroInvalido(`Suscriptor repetido: ${nombre}`);
    nombres.add(nombre);
  }
  return {
    suscriptores,
    tareas,
    trabajos,
    alIniciarPgBoss(iniciado) {
      boss = iniciado;
    },
  };
}
