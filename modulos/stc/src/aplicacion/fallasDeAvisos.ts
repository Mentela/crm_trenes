// Las fallas de la tarea diaria de avisos, línea por línea (T1-684; REQ-STC-002). Cada línea corre aparte: si una falla, por
// ejemplo por un dato que la base rechaza, las demás avisan igual (contrato 7.7.2 y 5.2.1 inc. 7), y al terminar se lanza lo
// que falló para que el trabajo se reintente. Lo que se lanza y lo que va al log dicen qué línea fue, con la clase y el
// código del error y nunca su mensaje: el de la base puede citar la fila (REQ-PLA-003; Ley 25.326, arts. 4 y 9).
import { AuditoriaOcupada } from "@crm/auditoria";
import { codigoDelError, resumenDelError } from "@crm/nucleo/errores-en-registros";

/** De qué aviso y de qué línea es una falla; sin línea, falló antes de llegar a ellas y no salió ninguna. */
type LugarDeLaFalla = { aviso: string; empresaId?: string; linea?: string };

export type FallaDeAviso = LugarDeLaFalla & { error: unknown };

/** Recibe cada línea que falla, para seguir con las demás sin que la función lance. */
export type AlFallarUnaLinea = (falla: FallaDeAviso) => void;

export type LogDeAvisos = { error(objeto: object, mensaje: string): void };

/**
 * Corre cada línea y deja que una falla no corte las demás. `terminar`, después de la última, lanza la primera si quien
 * llama no pidió recibirlas.
 */
export function reunirFallas(alFallar?: AlFallarUnaLinea) {
  const sinEntregar: FallaDeAviso[] = [];
  const recibir = alFallar ?? ((falla: FallaDeAviso) => sinEntregar.push(falla));
  return {
    async en(lugar: LugarDeLaFalla, trabajo: () => Promise<void>): Promise<void> {
      try {
        await trabajo();
      } catch (error) {
        recibir({ ...lugar, error });
      }
    },
    terminar(): void {
      const [primera] = sinEntregar;
      if (primera) throw primera.error;
    },
  };
}

const dondeFue = ({ aviso, empresaId, linea }: LugarDeLaFalla) =>
  linea === undefined ? `${aviso} de todas las líneas` : `${aviso} de ${linea} (${empresaId})`;

/** Lo que no salió en una corrida, sin los errores originales: quien lo guarde entero no guarda un dato de la fila. */
export class AvisosSinSalir extends Error {
  override name = "AvisosSinSalir";
  constructor(fallas: readonly FallaDeAviso[]) {
    super(`No salieron: ${fallas.map((f) => `${dondeFue(f)}: ${codigoDelError(f.error)}`).join("; ")}`);
  }
}

/**
 * Deja en el log cada falla y lanza. Si todas son la auditoría ocupada, lanza ese mismo error: no es de ninguna línea, y el
 * trabajo queda con su código como cualquier otro que la encuentra ocupada (T1-640 y T1-667).
 */
export function lanzarLoQueFallo(
  fallas: readonly FallaDeAviso[],
  rastro: { tarea: string; trabajoId: string },
  log?: LogDeAvisos,
): void {
  const [primera] = fallas;
  if (!primera) return;
  for (const { error, ...lugar } of fallas) {
    const texto =
      lugar.linea === undefined
        ? "no salieron los avisos de ninguna línea"
        : "no salieron los avisos de una línea: la corrida siguió con las demás";
    log?.error({ ...rastro, ...lugar, falla: resumenDelError(error) }, texto);
  }
  throw fallas.every(({ error }) => error instanceof AuditoriaOcupada) ? primera.error : new AvisosSinSalir(fallas);
}
