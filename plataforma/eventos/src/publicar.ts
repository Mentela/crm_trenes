// Publicar un evento (ADR 0003; REQ-PLA-004): se inserta en `eventos.outbox` dentro de la transacción del caso
// de uso, así el evento existe si y solo si el cambio que lo origina hace commit. El despacho es asíncrono.
import type { Kysely, Transaction } from "@crm/db";
import { ErrorDeDominio, nuevoId, relojDelSistema } from "@crm/nucleo";
import { motivoDeExterno } from "./definicion.ts";
import { tipoValido } from "./filtros.ts";
import { rutaPresente, rutaReservadaValida } from "./reservados.ts";
import type { TablasDeEventos } from "./tablas.ts";
import type { Datos, Evento, NuevoEvento } from "./tipos.ts";

/** `datos` ya normalizados a JSON (lo que se guarda): una clave con `undefined` no cuenta como presente. */
function validar(evento: NuevoEvento, datos: Datos | undefined): { campo: string; mensaje: string }[] {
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
  } else if (datos) {
    // Ley 25.326: una ruta con errata no sacaría nada y el dato reservado saldría en la entrega externa.
    const ausentes = (evento.reservados ?? []).filter((ruta) => !rutaPresente(datos, ruta));
    if (ausentes.length) {
      errores.push({
        campo: "reservados",
        mensaje: `Rutas reservadas que no están en los datos: ${ausentes.join(", ")}`,
      });
    }
  }
  return errores;
}

const esObjeto = (valor: unknown): valor is Datos =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

/**
 * Publica un evento en el outbox, dentro de `trx`. Fuera de una transacción se rechaza: el evento quedaría
 * aunque el cambio se revierta. Devuelve el evento tal como lo van a recibir los handlers.
 *
 * Si puede salir a un sistema externo lo dice su definición (`eventoExterno`), no quien publica (T1-550).
 */
export async function publicar<Esquema, Tipo extends string, D extends Datos>(
  trx: Transaction<Esquema> | Kysely<Esquema>,
  evento: NuevoEvento<Tipo, D>,
): Promise<Evento<Tipo, D>> {
  if (!trx.isTransaction) {
    throw new Error("publicar() va dentro de la transacción del caso de uso (usá enTransaccion de @crm/db)");
  }
  // Lo que se guarda es JSON: el que publica recibe los datos como los van a ver los handlers.
  const datos = esObjeto(evento.datos) ? (JSON.parse(JSON.stringify(evento.datos)) as D) : undefined;
  const errores = validar(evento, datos);
  if (errores.length || !datos) {
    throw new ErrorDeDominio({ codigo: "evento-invalido", titulo: "Evento inválido", estado: 400, errores });
  }

  const publicado: Evento<Tipo, D> = {
    id: nuevoId("evt"),
    tipo: evento.tipo,
    version: evento.version,
    ocurrido: evento.ocurrido ?? relojDelSistema.ahora(),
    datos,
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
      // Contrato 7.6.5.1 y técnico 9.2.1 inc. 4: sale solo lo declarado. No se mira nada más de `evento`.
      externo: motivoDeExterno(publicado.tipo, publicado.version) !== undefined,
    })
    .execute();
  return publicado;
}
