// La base compara la hora con que se registra un surco con la suya (T2-118). Los tests usan un reloj fijo, de otro día: la dueña
// apaga ese control, y solo ese. `conLaHoraDeLaBase` lo prende para probarlo.
import type { BaseDePrueba } from "@crm/db/pruebas";

type Pool = BaseDePrueba["pool"];
const TABLAS = ["surcos", "versiones_de_surco", "aprobaciones_de_surco", "descartes_de_surco"];
const poner = async (pool: Pool, como: "enable" | "disable") => {
  for (const tabla of TABLAS) {
    await pool.query(`alter table trafico.${tabla} ${como} trigger a_la_hora_de_la_base`);
  }
};

export const sinLaHoraDeLaBase = (pool: Pool) => poner(pool, "disable");

export async function conLaHoraDeLaBase(pool: Pool, hacer: () => Promise<void>): Promise<void> {
  await poner(pool, "enable");
  try {
    await hacer();
  } finally {
    await poner(pool, "disable");
  }
}
