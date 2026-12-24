// Alta de una línea y de un ramal en la carga inicial (T1-379), con las funciones de `plataforma/red` (ADR 0009 §1) en
// la transacción que también audita y publica. Un ramal nace sin tramos: no forma parte de la concesión hasta que el
// listado del anexo I le carga uno (REQ-RED-001). Darlo de alta antes sirve para registrar sus límites, que la
// importación necesita para no cargar como concesionado lo que está más allá (REQ-RED-007; circular 5, C62).
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { type DatosLineaRegistrada, type DatosRamalRegistrado, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { exigirLineaDeLaConcesion } from "../dominio/cargaInicial.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

/** Rechaza una línea que no es de la concesión (`linea-fuera-de-la-concesion`, 422) y una que ya está (409). */
export async function registrarLinea<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosLineaRegistrada,
  contexto: ContextoDeEscritura,
): Promise<DatosLineaRegistrada> {
  const datos = { codigo: entrada.codigo, nombre: entrada.nombre.trim() };
  exigirLineaDeLaConcesion(datos.codigo);
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    await darDeAltaLinea(trx, datos);
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red.linea/${datos.codigo}`,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.lineaRegistrada, datos });
    return datos;
  });
}

/** Rechaza una línea que no está en la red (404) y un ramal con un id o un nombre que ya está en uso (409). */
export async function registrarRamal<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosRamalRegistrado,
  contexto: ContextoDeEscritura,
): Promise<DatosRamalRegistrado> {
  const datos = { id: entrada.id, linea: entrada.linea, nombre: entrada.nombre.trim() };
  return enTransaccion(db as unknown as Kysely<TablasDeRedFerroviaria>, async (trx) => {
    await darDeAltaRamal(trx, datos);
    await auditar<TablasDeRedFerroviaria>(trx, {
      actor: contexto.actor,
      accion: "crear",
      recurso: `red.ramal/${datos.id}`,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.ramalRegistrado, datos });
    return datos;
  });
}
