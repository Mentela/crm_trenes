// El sistema conectado de cada línea (REQ-STC-002): siempre el simulador. Contrato 7.7.2: la licencia o el contrato
// respaldan un STC real, y el módulo rechaza ponerle uno al simulador; por eso acá no hay ninguno (README).
import { type CargaDeModulo, type Contexto, contar, diaDeHace, LINEAS, listar } from "./contexto.ts";
import { texto } from "./ficticios.ts";
import type { Cliente } from "./sucesos.ts";

type Sistema = { linea: string; tipo: string };
const RUTA = "/stc/sistemas-conectados";

export async function cargarStc(cliente: Cliente, { referencia }: Contexto): Promise<CargaDeModulo> {
  const sistemas = await listar<Sistema>(cliente, RUTA, "sistemas");
  for (const linea of LINEAS) {
    if (sistemas.some((s) => s.linea === linea)) continue;
    const alta = {
      linea,
      tipo: "simulador",
      nombre: texto("simulador del sistema de control de trenes"),
      instrumento: null,
      rigeDesde: diaDeHace(referencia, 90),
    };
    sistemas.push(await cliente.hacer<Sistema>("concesionario", RUTA, alta));
  }
  return {
    cuenta: contar(sistemas, (s) => s.tipo),
    pendientes: ["STC, licencia: el módulo la admite solo en un sistema real, y acá nunca se carga uno"],
  };
}
