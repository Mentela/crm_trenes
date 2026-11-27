// Alcance por ramal derivado de la red ferroviaria (ADR 0009 §4, REQ-RED-006).
// Contrato 21.1 y 21.2: el subcontratista de ramal trabaja solo en los ramales que tiene asignados; con el
// contrato 7.2.10.2 (cada empresa ve solo lo suyo), ve solo esos ramales.
// La plataforma no importa módulos: define la interfaz, `modulos/red-ferroviaria` la implementa (sale de los
// responsables de cada tramo) y las apps la inyectan al registrar el plugin. Es inversión de dependencias.

import { type Alcance, type Ambito, SIN_RESTRICCION } from "./permisos.ts";

/**
 * El ejecutor de consultas del llamador, como `Conexion` de `@crm/red` (el `QueryExecutorProvider` de Kysely:
 * un `Kysely` o una `Transaction`). Se declara por su forma para no sumar Kysely a identidad, que no consulta
 * la base: solo se lo pasa a la implementación, que tipa sus tablas por dentro.
 */
export type Conexion = { getExecutor(): unknown };

/** Un ramal que la empresa mantiene u opera. */
export type RamalAsignado = { readonly linea: string; readonly ramal: string };

export type ConsultaDeAsignaciones = {
  empresa: string;
  /** Fecha de vigencia explícita (ADR 0009 §2): sin «ahora» implícito. */
  fecha: Date;
};

/** Puerto de consulta: qué ramales mantiene u opera una empresa a una fecha. Nunca escribe. */
export interface AsignacionesDeRed {
  ramalesAsignados(conexion: Conexion, consulta: ConsultaDeAsignaciones): Promise<readonly RamalAsignado[]>;
}

/** Sin empresas, líneas ni ramales: no ve ningún recurso. Es lo que queda si la red no responde (se niega). */
export const ALCANCE_VACIO: Alcance = Object.freeze({
  empresas: Object.freeze([]),
  lineas: Object.freeze([]),
  ramales: Object.freeze([]),
}) as Alcance;

const cubre = (ambito: Ambito, valor: string) => ambito === SIN_RESTRICCION || ambito.includes(valor);

/**
 * Achica el alcance del token a los ramales asignados por la red. Nunca suma: un ramal entra solo si su línea y
 * el ramal ya estaban en el token; las empresas quedan como vinieron. Función pura.
 */
export function alcanceSegunRed(alcance: Alcance, asignados: readonly RamalAsignado[]): Alcance {
  const dentro = asignados.filter((a) => cubre(alcance.lineas, a.linea) && cubre(alcance.ramales, a.ramal));
  return {
    empresas: alcance.empresas,
    lineas: [...new Set(dentro.map((a) => a.linea))],
    ramales: [...new Set(dentro.map((a) => a.ramal))],
  };
}

/** La implementación vive en otro paquete: lo que devuelve se comprueba antes de usarlo para autorizar. */
export function sonRamalesAsignados(valor: unknown): valor is readonly RamalAsignado[] {
  return (
    Array.isArray(valor) &&
    valor.every(
      (a: unknown) =>
        typeof a === "object" &&
        a !== null &&
        typeof (a as Record<string, unknown>).linea === "string" &&
        typeof (a as Record<string, unknown>).ramal === "string",
    )
  );
}
