// Simula el tope de espera de la cabeza de la auditoría que agrega T1-640 (técnico 9.1.4; REQ-PLA-003), que todavía no
// está en `auditar()`: con la cabeza tomada de verdad por otra conexión, `tomar_cabeza()` vence en la base por
// `statement_timeout`, la transacción se revierte y sale un `ErrorDeDominio` 503 `auditoria-ocupada`. No es un doble de
// la auditoría: todo lo demás corre en la base, con la credencial de la aplicación.
import type { crearPool } from "@crm/db";
import { ErrorDeDominio } from "@crm/nucleo";

type Pool = ReturnType<typeof crearPool>;
type Consultar = (texto: unknown, ...resto: unknown[]) => Promise<unknown>;

/** Un dato inventado en el mensaje del error, para comprobar que el log no lo repite (Ley 25.326, arts. 4 y 9). */
export const DATO_EN_EL_MENSAJE = "Juana de Prueba";

const auditoriaOcupada = (causa: unknown) =>
  Object.assign(
    new ErrorDeDominio({
      codigo: "auditoria-ocupada",
      titulo: "La auditoría está ocupada",
      estado: 503,
      detalle: `Otra escritura tiene tomada la auditoría (${DATO_EN_EL_MENSAJE})`,
    }),
    { cause: causa },
  );

/** Pone el tope en los clientes de un pool, o en los de todos si recibe el prototipo de la clase. */
export function simularElTope(pool: Pool, topeMs: number): void {
  const conectar = pool.connect as (...args: unknown[]) => unknown;
  const vistos = new WeakSet<object>();
  const conTope = async function (this: Pool, ...args: unknown[]) {
    // La forma con callback es la de `pool.query`, que no audita.
    if (args.length) return conectar.apply(this, args);
    const cliente = (await conectar.call(this)) as { query: Consultar };
    if (vistos.has(cliente)) return cliente;
    vistos.add(cliente);
    const consultar = cliente.query.bind(cliente) as Consultar;
    const tomarLaCabeza: Consultar = async (...consulta) => {
      await consultar(`set local statement_timeout = ${topeMs}`);
      try {
        const cabeza = await consultar(...consulta);
        await consultar("set local statement_timeout = 0");
        return cabeza;
      } catch (error) {
        if ((error as { code?: unknown }).code !== "57014") throw error;
        throw auditoriaOcupada(error);
      }
    };
    cliente.query = (texto, ...resto) =>
      typeof texto === "string" && texto.includes("auditoria.tomar_cabeza()")
        ? tomarLaCabeza(texto, ...resto)
        : consultar(texto, ...resto);
    return cliente;
  };
  Object.assign(pool, { connect: conTope });
}
