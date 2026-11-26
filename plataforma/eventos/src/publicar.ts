// Publicar un evento (ADR 0003; REQ-PLA-004): se inserta en `eventos.outbox` dentro de la transacción del caso
// de uso, así el evento existe si y solo si el cambio que lo origina hace commit. El despacho es asíncrono.
import type { Kysely, Transaction } from "@crm/db";
import { ErrorDeDominio, nuevoId, relojDelSistema } from "@crm/nucleo";
import { tipoValido } from "./filtros.ts";
import { rutaReservadaValida } from "./reservados.ts";
import type { TablasDeEventos } from "./tablas.ts";
import type { Datos, Evento, NuevoEvento } from "./tipos.ts";

function validar(evento: NuevoEvento): { campo: string; mensaje: string }[] {
  const errores: { campo: string; mensaje: string }[] = [];
  if (typeof evento.tipo !== "string" || !tipoValido(evento.tipo)) {
    errores.push({
      campo: "tipo",
      mensaje: "Usá <modulo>.<hecho> en minúsculas, por ejemplo sucesos.suceso-registrado",
    });
  }
  if (!Number.isInteger(evento.version) || evento.version < 1) {
    errores.push({ campo: "version", mensaje: "La versión es un entero mayor que cero" });
  }
  if (typeof evento.datos !== "object" || evento.datos === null || Array.isArray(evento.datos)) {
    errores.push({ campo: "datos", mensaje: "Los datos son un objeto" });
  }
  if (
    evento.ocurrido !== undefined &&
    !(evento.ocurrido instanceof Date && Number.isFinite(evento.ocurrido.getTime()))
  ) {
    errores.push({ campo: "ocurrido", mensaje: "La fecha del hecho no es válida" });
  }
  if (evento.reservados?.some((ruta) => !rutaReservadaValida(ruta))) {
    errores.push({ campo: "reservados", mensaje: "Cada ruta reservada es una lista de claves separadas por puntos" });
  }
  return errores;
}

/**
 * Publica un evento en el outbox, dentro de `trx`. Fuera de una transacción se rechaza: el evento quedaría
 * aunque el cambio se revierta. Devuelve el evento tal como lo van a recibir los handlers.
 */
export async function publicar<Esquema, Tipo extends string, D extends Datos>(
  trx: Transaction<Esquema> | Kysely<Esquema>,
  evento: NuevoEvento<Tipo, D>,
): Promise<Evento<Tipo, D>> {
  if (!trx.isTransaction) {
    throw new Error("publicar() va dentro de la transacción del caso de uso (usá enTransaccion de @crm/db)");
  }
  const errores = validar(evento);
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "evento-invalido", titulo: "Evento inválido", estado: 400, errores });
  }

  const publicado: Evento<Tipo, D> = {
    id: nuevoId("evt"),
    tipo: evento.tipo,
    version: evento.version,
    ocurrido: evento.ocurrido ?? relojDelSistema.ahora(),
    // Lo que se guarda es JSON: el que publica recibe los datos como los van a ver los handlers.
    datos: JSON.parse(JSON.stringify(evento.datos)) as D,
    reservados: [...(evento.reservados ?? [])],
  };
  await (trx as unknown as Transaction<TablasDeEventos>)
    .insertInto("eventos.outbox")
    .values({
      id: publicado.id,
      tipo: publicado.tipo,
      version: publicado.version,
      ocurrido: publicado.ocurrido,
      datos: JSON.stringify(publicado.datos),
      reservados: [...publicado.reservados],
    })
    .execute();
  return publicado;
}
