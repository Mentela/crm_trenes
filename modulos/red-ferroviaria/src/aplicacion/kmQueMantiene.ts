// Los km de un ramal que mantiene una empresa (T2-01; REQ-RED-006 y REQ-RED-010; contrato 21.1.1). El alcance de un
// subcontratista es por ramal y junta el mantenimiento con la circulación: quien solo opera, o mantiene una parte, no decide
// la velocidad ni la carga por eje de lo que mantiene otro.
import type { Conexion } from "../contratos.ts";
import { normalizarKm } from "../dominio/km.ts";
import { enLaVia, menos } from "../dominio/numeraciones.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { numeracionesDelRamal } from "./capas.ts";
import { responsablesALaFecha } from "./responsables.ts";

/** Unos km, en las progresivas del día desde el que rigen. */
export type KmDesdeUnDia = { kmDesde: number | string; kmHasta: number | string; vigenteDesde: FechaCivil };

/**
 * Si `empresa` tiene hoy el mantenimiento de todos esos km. Sin ninguna asignación vigente de mantenimiento en el ramal, no
 * mantiene nada, y los km que son del concesionario por defecto tampoco son suyos.
 */
export async function kmQueMantiene(
  conexion: Conexion,
  { empresa, ramal, hoy }: { empresa: string; ramal: string; hoy: FechaCivil },
): Promise<(km: readonly KmDesdeUnDia[]) => boolean> {
  const suyas = (await responsablesALaFecha(conexion, { fecha: hoy, ramal })).filter(
    (r) => r.funcion === "mantenimiento" && r.empresa === empresa,
  );
  if (suyas.length === 0) return () => false;
  const n = await numeracionesDelRamal(conexion, ramal);
  // Si se corrió un tramo, el mismo número es otra vía: se compara la vía y no los números (T1-517).
  const mantenidos = suyas.flatMap((r) => enLaVia(n, r, r.vigenteDesde));
  return (km) =>
    km.every(({ vigenteDesde, ...x }) => {
      const suyos = { kmDesde: normalizarKm(x.kmDesde, "kmDesde"), kmHasta: normalizarKm(x.kmHasta, "kmHasta") };
      return menos(enLaVia(n, suyos, vigenteDesde), mantenidos).length === 0;
    });
}
