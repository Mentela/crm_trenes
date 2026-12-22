// La carga completa (T1-375): controla, recién después escribe, y devuelve el resumen de lo que quedó en la base.
import path from "node:path";
import { crearAlmacen } from "@crm/archivos";
import { crearPool, migrarMonorepo } from "@crm/db";
import { admitirBase, exigirRolDeLaAplicacion } from "./base.ts";
import { generarCasos } from "./casos.ts";
import { leerEntorno } from "./entorno.ts";
import { montarAplicacion, type Pedir } from "./montaje.ts";
import { cargarCaso, claveDe, crearCliente, listarSucesos, type Suceso } from "./sucesos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");

export const SEMILLA = "crm";

export type Resumen = {
  referencia: Date;
  registrados: number;
  /** Los que ya estaban de una carga anterior. */
  existentes: number;
  porLinea: Record<string, number>;
  porEstado: Record<string, number>;
  porGravedad: Record<string, number>;
  /** El reloj de 24 h del contrato 24.3.1, de los sucesos que lo abren. */
  hechoRelevante: Record<string, number>;
  /** Los ramales que devuelve la red ferroviaria: hoy, ninguno (README). */
  ramales: number;
};

export type OpcionesDeCarga = {
  entorno: Record<string, string | undefined>;
  semilla?: string;
  referencia?: Date;
  /** Para mirar cada pedido (los tests recorren todo lo que se envía). */
  alPedir?: (pedido: Parameters<Pedir>[0]) => void;
};

const contar = <T>(cosas: readonly T[], clave: (cosa: T) => string | null): Record<string, number> => {
  const cuenta: Record<string, number> = {};
  for (const cosa of cosas) {
    const c = clave(cosa);
    if (c !== null) cuenta[c] = (cuenta[c] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(cuenta).sort(([a], [b]) => a.localeCompare(b)));
};

function relojDelHechoRelevante(suceso: Suceso, ahora: Date): string | null {
  const reloj = suceso.relojes.find((r) => r.clave === "hecho_relevante");
  if (!reloj) return null;
  if (reloj.descartadoEn) return "descartado";
  const vence = new Date(reloj.vence);
  if (reloj.cumplidoEn) return new Date(reloj.cumplidoEn) <= vence ? "comunicado a tiempo" : "comunicado tarde";
  const faltan = vence.getTime() - ahora.getTime();
  if (faltan < 0) return "vencido";
  // Como el tablero de sucesos: por vencer desde la hora 18 de las 24 (contrato 24.3.1).
  return faltan <= 6 * 3_600_000 ? "por vencer" : "corriendo";
}

export async function cargar(opciones: OpcionesDeCarga): Promise<Resumen> {
  const { semilla = SEMILLA, alPedir } = opciones;
  const entorno = leerEntorno(opciones.entorno);

  const pool = crearPool({ url: entorno.urlApp });
  try {
    await exigirRolDeLaAplicacion(pool);
    const base = await admitirBase(entorno.urlMigracion, pool, {
      semilla,
      ...(opciones.referencia ? { referencia: opciones.referencia } : {}),
    });
    try {
      // Desde acá se escribe: la base ya está marcada como de pruebas.
      await migrarMonorepo(base.pool, RAIZ);
      const almacen = crearAlmacen(entorno.archivos);
      await almacen.prepararBucket();
      const aplicacion = await montarAplicacion({
        pool,
        almacen,
        tamanoMaximoDeArchivo: entorno.archivos.tamanoMaximo,
        concesion: entorno.concesion,
      });
      try {
        const cliente = crearCliente((pedido) => {
          alPedir?.(pedido);
          return aplicacion.pedir(pedido);
        });
        const existentes = new Map((await listarSucesos(cliente)).map((s) => [claveDe(s), s.id]));
        let registrados = 0;
        const casos = generarCasos({ semilla, referencia: base.referencia });
        for (const caso of casos) {
          if (await cargarCaso(cliente, caso, existentes.get(caso.clave))) registrados += 1;
        }

        const sucesos: Suceso[] = [];
        for (const { id } of await listarSucesos(cliente)) {
          sucesos.push(await cliente.leer<Suceso>("concesionario", `/sucesos/${id}`));
        }
        const red = await cliente.leer<{ lineas: { ramales: unknown[] }[] }>("concesionario", "/red/ramales");
        const ahora = new Date();
        return {
          referencia: base.referencia,
          registrados,
          existentes: casos.length - registrados,
          porLinea: contar(sucesos, (s) => s.linea),
          porEstado: contar(sucesos, (s) => s.estado),
          porGravedad: contar(sucesos, (s) => s.gravedad),
          hechoRelevante: contar(sucesos, (s) => relojDelHechoRelevante(s, ahora)),
          ramales: red.lineas.reduce((total, l) => total + l.ramales.length, 0),
        };
      } finally {
        await aplicacion.cerrar();
      }
    } finally {
      await base.soltar();
    }
  } finally {
    await pool.end();
  }
}
