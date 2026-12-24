// La carga completa (T1-375): controla, recién después escribe, y devuelve el resumen de lo que quedó en la base.
import path from "node:path";
import { crearAlmacen } from "@crm/archivos";
import { migrarMonorepo } from "@crm/db";
import { admitirBase } from "./base.ts";
import { generarCasos } from "./casos.ts";
import { leerEntorno } from "./entorno.ts";
import { montarAplicacion, type Pedir } from "./montaje.ts";
import { cargarCaso, crearCliente, listarSucesos, reconocer, type Suceso } from "./sucesos.ts";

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
  alPedir?: (pedido: Parameters<Pedir>[0]) => void | Promise<void>;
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

  const almacen = crearAlmacen(entorno.archivos);
  const base = await admitirBase(
    entorno,
    { semilla, ...(opciones.referencia ? { referencia: opciones.referencia } : {}) },
    () => almacen.prepararBucket(),
  );
  try {
    // La base ya está marcada como de pruebas: desde acá se le pueden escribir datos.
    await migrarMonorepo(base.pool, RAIZ);
    const aplicacion = await montarAplicacion({
      pool: base.poolApp,
      almacen,
      tamanoMaximoDeArchivo: entorno.archivos.tamanoMaximo,
      concesion: entorno.concesion,
    });
    try {
      const cliente = crearCliente(async (pedido) => {
        await alPedir?.(pedido);
        const respuesta = await aplicacion.pedir(pedido);
        // La ruta lo contesta como un error 500: acá se corta y se dice por qué.
        const rechazo = base.rechazo();
        if (rechazo) throw rechazo;
        return respuesta;
      });
      const casos = generarCasos({ semilla, referencia: base.referencia });
      const existentes = reconocer(casos, await listarSucesos(cliente));
      let registrados = 0;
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
}
