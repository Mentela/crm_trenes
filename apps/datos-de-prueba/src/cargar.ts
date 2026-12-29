// La carga completa (T1-375): controla, recién después escribe, y devuelve el resumen de lo que quedó en la base.
import path from "node:path";
import { crearAlmacen } from "@crm/archivos";
import { migrarMonorepo } from "@crm/db";
import { type Reloj, relojDelSistema } from "@crm/nucleo";
import { cargarAcceso } from "./acceso.ts";
import { cargarAmbiente } from "./ambiente.ts";
import { admitirBase } from "./base.ts";
import { cargarBienes } from "./bienes.ts";
import { generarCasos } from "./casos.ts";
import { type CargaDeModulo, type Contexto, contar, leerContexto } from "./contexto.ts";
import { leerEntorno } from "./entorno.ts";
import { cargarGestionAmbiental } from "./gestionAmbiental.ts";
import { montarAplicacion, type Pedir } from "./montaje.ts";
import { cargarPeaje } from "./peaje.ts";
import { cargarPlanDeRespuesta } from "./planDeRespuesta.ts";
import { cargarRed } from "./red.ts";
import { cargarSeguimiento } from "./seguimientoDeSucesos.ts";
import { cargarStc } from "./stc.ts";
import {
  type Cliente,
  cargarCaso,
  crearCliente,
  listarSucesos,
  reconocer,
  type Suceso,
  sucesosDeLaCarga,
} from "./sucesos.ts";
import { cargarTrafico } from "./trafico.ts";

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
  /** La red y los demás módulos: qué hay en cada uno, por estado, y qué no se pudo cargar y por qué. */
  modulos: Record<string, CargaDeModulo>;
  /** Lo que tiene que hacer otra persona para que la base cargada se use bien. */
  avisos: string[];
};

/** Van después de los sucesos. Cada uno mira lo que ya hay y agrega lo que falta. */
const MODULOS: readonly [string, (cliente: Cliente, contexto: Contexto) => Promise<CargaDeModulo>][] = [
  ["Bienes", cargarBienes],
  ["Ambiente", cargarAmbiente],
  ["Gestión ambiental", cargarGestionAmbiental],
  ["Acceso", cargarAcceso],
  ["Peaje", cargarPeaje],
  ["Tráfico", cargarTrafico],
  ["STC", cargarStc],
  ["Plan de respuesta", cargarPlanDeRespuesta],
  ["Seguimiento de sucesos", cargarSeguimiento],
];

export type OpcionesDeCarga = {
  entorno: Record<string, string | undefined>;
  semilla?: string;
  referencia?: Date;
  /** La hora a la que se carga (los tests, para que la medianoche no caiga en el medio). Por omisión, la real. */
  reloj?: Reloj;
  /** Para mirar cada pedido (los tests recorren todo lo que se envía). */
  alPedir?: (pedido: Parameters<Pedir>[0]) => void | Promise<void>;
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
  const { semilla = SEMILLA, alPedir, reloj = relojDelSistema } = opciones;
  const entorno = leerEntorno(opciones.entorno);

  const almacen = crearAlmacen(entorno.archivos);
  const base = await admitirBase(
    entorno,
    { semilla, reloj, ...(opciones.referencia ? { referencia: opciones.referencia } : {}) },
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
      reloj,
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
      // Antes que los sucesos: cada uno guarda si pasó dentro de la concesión al registrarse.
      const modulos: Resumen["modulos"] = { "Red ferroviaria": await cargarRed(cliente, base.referencia, reloj) };
      const casos = generarCasos({ semilla, referencia: base.referencia });
      const existentes = reconocer(casos, await listarSucesos(cliente));
      let registrados = 0;
      for (const caso of casos) {
        if (await cargarCaso(cliente, caso, existentes.get(caso.clave), reloj)) registrados += 1;
      }
      const { tomaDePosesion } = entorno.concesion;
      const contexto = await leerContexto(cliente, {
        referencia: base.referencia,
        tomaDePosesion,
        reloj,
        sucesos: sucesosDeLaCarga(casos, await listarSucesos(cliente)),
      });
      for (const [nombre, cargarModulo] of MODULOS) modulos[nombre] = await cargarModulo(cliente, contexto);

      const sucesos: Suceso[] = [];
      for (const { id } of await listarSucesos(cliente)) {
        sucesos.push(await cliente.leer<Suceso>("concesionario", `/sucesos/${id}`));
      }
      const ahora = reloj.ahora();
      return {
        referencia: base.referencia,
        registrados,
        existentes: casos.length - registrados,
        porLinea: contar(sucesos, (s) => s.linea),
        porEstado: contar(sucesos, (s) => s.estado),
        porGravedad: contar(sucesos, (s) => s.gravedad),
        hechoRelevante: contar(sucesos, (s) => relojDelHechoRelevante(s, ahora)),
        modulos,
        avisos: base.avisos,
      };
    } finally {
      await aplicacion.cerrar();
    }
  } finally {
    await base.soltar();
  }
}
