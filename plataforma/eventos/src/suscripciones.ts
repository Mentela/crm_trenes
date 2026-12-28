// Suscripciones externas (técnico 9.2.1 inc. 4 y 9.3.1): un sistema externo recibe por webhook firmado los
// eventos que coinciden con sus filtros. El secreto se genera acá y se muestra una sola vez.
import { randomBytes } from "node:crypto";
import { type Kysely, sql, type Transaction } from "@crm/db";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { opcionDeDesarrollo } from "./desarrollo.ts";
import { filtroValido } from "./filtros.ts";
import type { TablasDeEventos } from "./tablas.ts";

export type NuevaSuscripcion = { nombre: string; url: string; tipos: readonly string[] };

export type Suscripcion = { id: string; nombre: string; url: string; tipos: string[]; activa: boolean };

type Db<Esquema> = Kysely<Esquema> | Transaction<Esquema>;
const comoEventos = <Esquema>(db: Db<Esquema>) => db as unknown as Kysely<TablasDeEventos>;

export type OpcionesDeSuscripcion = {
  /**
   * Solo desarrollo y pruebas: acepta `http://` (el receptor local). En producción no se puede activar, ni por
   * código ni desde la configuración.
   */
  permitirHttp?: boolean;
};

function validar(entrada: NuevaSuscripcion, permitirHttp: boolean) {
  const errores: { campo: string; mensaje: string }[] = [];
  const nombre = entrada.nombre.trim();
  if (!nombre || nombre.length > 120) errores.push({ campo: "nombre", mensaje: "El nombre va de 1 a 120 caracteres" });
  let protocolo = "";
  let conCredenciales = false;
  try {
    const url = new URL(entrada.url);
    protocolo = url.protocol;
    conCredenciales = url.username !== "" || url.password !== "";
  } catch {
    // Queda vacío: no es una URL. El error no se guarda ni se pasa como causa: repite la dirección en `input`.
  }
  // Técnico 9.2.3: los datos salen cifrados. http solo para el receptor local de desarrollo.
  if (protocolo !== "https:" && !(permitirHttp && protocolo === "http:")) {
    errores.push({ campo: "url", mensaje: "La URL del webhook es https" });
  }
  // Ley 25.326, art. 9: una clave no se guarda en claro. No hace falta: el aviso va firmado (ADR 0003). Ningún mensaje
  // repite la dirección.
  if (conCredenciales) {
    errores.push({
      campo: "url",
      mensaje: "Sacá de la URL el usuario y la clave (lo que está antes de la @): el aviso ya va firmado",
    });
  }
  if (!entrada.tipos.length || !entrada.tipos.every(filtroValido)) {
    errores.push({ campo: "tipos", mensaje: "Indicá al menos un filtro: *, modulo.* o un tipo exacto" });
  }
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "suscripcion-invalida", titulo: "Suscripción inválida", estado: 400, errores });
  }
  return { nombre, url: entrada.url, tipos: [...entrada.tipos] };
}

/**
 * Da de alta una suscripción activa. Devuelve el secreto para verificar la firma: no se vuelve a mostrar.
 * Acá no se resuelve el host: la red se verifica en cada envío (ver `entregar` en el despachador).
 */
export async function crearSuscripcion<Esquema>(
  db: Db<Esquema>,
  entrada: NuevaSuscripcion,
  opciones: OpcionesDeSuscripcion = {},
): Promise<Suscripcion & { secreto: string }> {
  const datos = validar(entrada, opcionDeDesarrollo("permitirHttp", opciones.permitirHttp));
  const suscripcion = {
    id: nuevoId("sus"),
    ...datos,
    secreto: `whsec_${randomBytes(32).toString("base64url")}`,
  };
  await comoEventos(db).insertInto("eventos.suscripciones").values(suscripcion).execute();
  return {
    id: suscripcion.id,
    nombre: datos.nombre,
    url: datos.url,
    tipos: datos.tipos,
    activa: true,
    secreto: suscripcion.secreto,
  };
}

/**
 * Pausa o reactiva una suscripción. Mientras está pausada no se le crean entregas y las que ya tenía esperan. Un pedido
 * HTTP que ya había salido no se frena.
 */
export async function cambiarActividad<Esquema>(db: Db<Esquema>, id: string, activa: boolean): Promise<Suscripcion> {
  const fila = await comoEventos(db)
    .updateTable("eventos.suscripciones")
    .set({ activa, actualizada_en: sql<Date>`now()` })
    .where("id", "=", id)
    .returning(["id", "nombre", "url", "tipos", "activa"])
    .executeTakeFirst();
  if (!fila) throw noEncontrado("Suscripción", id);
  return fila;
}
