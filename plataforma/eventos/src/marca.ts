// Una base de pruebas no entrega webhooks (T1-408): sus accidentes y comunicaciones son ficticios (técnico 9.1.4,
// REQ-PLA-003). Lo dice la marca `datos_de_prueba.marca`, la tabla que define apps/datos-de-prueba/src/base.ts. La
// consulta se escribe acá porque ningún proceso depende de ese paquete. crm_worker la lee por ser miembro de crm_app
// (ADR 0018).
import { enTransaccion, type Kysely, sql } from "@crm/db";

type Lectura = { marca: "ausente" | "produccion" } | { marca: "pruebas" | "dudosa"; motivo: string };

/** La base no contestó al leer la marca: no se envía ahora, y reintentar puede arreglarlo. */
export class MarcaSinRespuesta extends Error {
  constructor(codigo: unknown) {
    // Solo el código: el mensaje original puede traer datos de la conexión.
    super(`No se envió: no se pudo leer la marca de la base (${typeof codigo === "string" ? codigo : "sin código"})`);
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
    throw new MarcaSinRespuesta(codigo);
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
 * Devuelve la función que dice, antes de cada envío, por qué no se puede enviar, o `null` si se puede. Lee la marca cada
 * vez: puede aparecer o cambiar con el proceso andando. Recuerda lo que vio para no confiar en un cambio que habilita:
 * si vio `pruebas`, no se envía nada más hasta reiniciar; si vio una marca dudosa, hace falta leer `produccion`.
 * Lanza `MarcaSinRespuesta` si la base no contesta. `alDudar` recibe cada motivo dudoso una vez mientras no cambie: perder entregas por una marca mal puesta se tiene que ver.
 */
export function crearControlDeEnvio<Esquema>(
  db: Kysely<Esquema>,
  alDudar: (motivo: string) => void,
): () => Promise<string | null> {
  let vista: "pruebas" | "dudosa" | undefined;
  let avisado: string | undefined;

  const evaluar = (lectura: Lectura): Lectura => {
    if (lectura.marca === "pruebas") vista = "pruebas";
    else if (lectura.marca === "dudosa") vista ??= "dudosa";
    else if (vista && lectura.marca === "ausente") return dudosa("la marca de la base desapareció");
    else if (vista === "pruebas") return dudosa("la base estaba marcada entorno=pruebas y la marca cambió");
    else vista = undefined;
    return lectura;
  };

  return async () => {
    const lectura = evaluar(await leerMarca(db));
    if (!("motivo" in lectura)) {
      avisado = undefined;
      return null;
    }
    if (lectura.marca === "dudosa" && lectura.motivo !== avisado) {
      avisado = lectura.motivo;
      alDudar(lectura.motivo);
    }
    return lectura.motivo;
  };
}
