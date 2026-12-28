// Una base de pruebas no entrega webhooks (T1-408): sus accidentes y comunicaciones son ficticios (técnico 9.1.4,
// REQ-PLA-003). Lo dice la marca `datos_de_prueba.marca`, la tabla que define apps/datos-de-prueba/src/base.ts. La
// consulta se escribe acá porque ningún proceso depende de ese paquete. crm_worker la lee por ser miembro de crm_app
// (ADR 0018).
import { enTransaccion, type Kysely, sql } from "@crm/db";

type Lectura = { marca: "ausente" | "produccion" } | { marca: "pruebas" | "dudosa"; motivo: string };

/** La base no contestó al leer la marca: no se envía ahora, y reintentar puede arreglarlo. */
export class MarcaSinRespuesta extends Error {
  constructor(codigo: unknown, original: unknown) {
    // Solo el código: el mensaje se guarda en la entrega y el original puede traer datos. El original va al log (T1-541).
    super(`No se envió: no se pudo leer la marca de la base (${typeof codigo === "string" ? codigo : "sin código"})`, {
      cause: original,
    });
    this.name = "MarcaSinRespuesta";
  }
}

const dudosa = (motivo: string): Lectura => ({ marca: "dudosa", motivo });

/** Tope de la lectura: una marca bloqueada no puede dejar parada la cola de webhooks. */
const TIEMPO_LIMITE_MS = 3000;

async function leerMarca<Esquema>(db: Kysely<Esquema>): Promise<Lectura> {
  let filas: { entorno: string }[];
  try {
    filas = await enTransaccion(db, async (trx) => {
      await sql`select set_config('statement_timeout', ${String(TIEMPO_LIMITE_MS)}, true)`.execute(trx);
      return (await sql<{ entorno: string }>`select entorno from datos_de_prueba.marca`.execute(trx)).rows;
    });
  } catch (error) {
    const codigo = (error as { code?: unknown }).code;
    if (codigo === "42P01" || codigo === "3F000") return { marca: "ausente" };
    // Clase 42: falta un permiso o la tabla tiene otra forma, y reintentar no lo arregla.
    if (typeof codigo === "string" && /^42[0-9A-Z]{3}$/.test(codigo)) {
      return dudosa(`la marca de la base existe y no se puede leer (${codigo})`);
    }
    throw new MarcaSinRespuesta(codigo, error);
  }
  if (filas.some((f) => f.entorno === "pruebas")) {
    return { marca: "pruebas", motivo: "la base está marcada entorno=pruebas" };
  }
  if (!filas.length) return dudosa("la marca de la base está vacía");
  if (filas.some((f) => f.entorno !== "produccion")) {
    return dudosa("la marca de la base tiene un valor que no es pruebas ni produccion");
  }
  if (filas.length > 1) return dudosa("la marca de la base tiene más de una fila");
  return { marca: "produccion" };
}

/**
 * Qué hacer con un envío. `retener`: no se sabe de qué base es, y la entrega espera a que la marca diga `produccion`.
 * `descartar`: la base es de pruebas y la entrega no sale nunca.
 */
export type Decision = { accion: "enviar" } | { accion: "retener" | "descartar"; motivo: string };

/**
 * Devuelve la función que decide cada envío. Lee la marca cada vez: puede aparecer o cambiar con el proceso andando.
 * Recuerda lo que vio para no confiar en un cambio que habilita: si vio `pruebas`, no se envía nada más hasta reiniciar;
 * si vio una marca dudosa, hace falta leer `produccion`. Con `exigeProduccion` (una entrega que estuvo retenida) la marca
 * ausente tampoco alcanza, aunque el proceso sea nuevo. Lanza `MarcaSinRespuesta` si la base no contesta. `alDudar`
 * recibe cada decisión dudosa una vez mientras no cambie el motivo: una marca mal puesta se tiene que ver.
 */
export function crearControlDeEnvio<Esquema>(
  db: Kysely<Esquema>,
  alDudar: (decision: Exclude<Decision, { accion: "enviar" }>) => void,
): (exigeProduccion: boolean) => Promise<Decision> {
  let vista: "pruebas" | "dudosa" | undefined;
  let avisado: string | undefined;

  const evaluar = (lectura: Lectura, exigeProduccion: boolean): Decision => {
    if (lectura.marca === "pruebas") {
      vista = "pruebas";
      return { accion: "descartar", motivo: lectura.motivo };
    }
    if (vista === "pruebas") {
      const cambio =
        lectura.marca === "ausente"
          ? "la marca de la base desapareció"
          : `la marca cambió${lectura.marca === "dudosa" ? ` (${lectura.motivo})` : ""}`;
      return { accion: "descartar", motivo: `la base estaba marcada entorno=pruebas y ${cambio}` };
    }
    if (lectura.marca === "dudosa") {
      vista = "dudosa";
      return { accion: "retener", motivo: lectura.motivo };
    }
    if (lectura.marca === "ausente") {
      if (vista === "dudosa") return { accion: "retener", motivo: "la marca de la base desapareció" };
      if (exigeProduccion) {
        return { accion: "retener", motivo: "la marca de la base no está y hay entregas que estuvieron retenidas" };
      }
      return { accion: "enviar" };
    }
    vista = undefined;
    avisado = undefined;
    return { accion: "enviar" };
  };

  return async (exigeProduccion) => {
    const lectura = await leerMarca(db);
    const decision = evaluar(lectura, exigeProduccion);
    // La base marcada como de pruebas es lo normal ahí: no se avisa.
    if (decision.accion !== "enviar" && lectura.marca !== "pruebas" && decision.motivo !== avisado) {
      avisado = decision.motivo;
      alDudar(decision);
    }
    return decision;
  };
}
