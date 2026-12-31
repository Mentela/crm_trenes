// Lo que la recuperación de una corrida perdida (T1-688; REQ-PLA-004) hace cuando la cola falla o no contesta, que con
// pg-boss real no se puede provocar en el momento justo. Contra pg-boss real: corridasPerdidas.test.ts.
import { relojFijo } from "@crm/nucleo";
import { PgBoss } from "pg-boss";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { type ColaDeTareas, crearRecuperacion, idDeLaRecuperada, ultimaHora } from "./recuperacion.ts";
import { type TareaProgramada, validarTareas } from "./tareas.ts";

const tarea: TareaProgramada = {
  nombre: "stc.avisos-de-licencia",
  cron: "17 6 * * *",
  recuperaLaPerdida: true,
  async manejar() {},
};
// Solo lee el cron: no se conecta.
const interprete = new PgBoss({ connectionString: "postgres://prueba@localhost/prueba" });
const HORA = "2027-01-29T09:17:00.000Z";

function armar(findJobs: ColaDeTareas["findJobs"], ahora = "2027-01-29T10:00:00-03:00") {
  const enviados: unknown[][] = [];
  const lineas: { msg: string; falla?: { codigo?: string } }[] = [];
  const programadas: { vuelta: () => Promise<void>; ms: number }[] = [];
  const recuperacion = crearRecuperacion({
    tareas: [tarea],
    cronsPrevios: new Map([[tarea.nombre, new Date("2026-01-01T00:00:00Z")]]),
    boss: {
      findJobs,
      previewSchedule: interprete.previewSchedule.bind(interprete),
      send: (async (...args: unknown[]) => {
        enviados.push(args);
        return "id";
      }) as ColaDeTareas["send"],
    },
    log: pino({}, { write: (linea: string) => lineas.push(JSON.parse(linea)) }),
    reloj: relojFijo(ahora),
    temporizador(vuelta, ms) {
      programadas.push({ vuelta, ms });
      return () => programadas.splice(0);
    },
  });
  return { recuperacion, enviados, lineas, programadas };
}

describe("la recuperación al arrancar (T1-688)", () => {
  it("REQ-PLA-004: si la cola falla, queda en el log sin el mensaje, el worker sigue y se vuelve a intentar al minuto", async () => {
    let fallas = 1;
    const { recuperacion, enviados, lineas, programadas } = armar(async () => {
      if (fallas-- > 0) throw Object.assign(new Error("DNI 12345678"), { code: "ECONNREFUSED" });
      return [];
    });
    expect(recuperacion.iniciar()).toBeUndefined();
    await expect.poll(() => programadas.map((p) => p.ms)).toEqual([60_000]);
    expect(lineas.map((l) => l.msg)).toEqual(["no se pudo ver si se perdió una corrida: se vuelve a intentar"]);
    expect(JSON.stringify(lineas)).not.toContain("12345678");
    expect(enviados).toEqual([]);

    await programadas[0]?.vuelta();
    expect(enviados).toEqual([
      [tarea.nombre, { teniaQueSalir: HORA }, { id: idDeLaRecuperada(tarea.nombre, new Date(HORA)), startAfter: 0 }],
    ]);
  });

  it("si la cola no contesta, iniciar vuelve enseguida; al detener no queda nada programado ni se encola después", async () => {
    let contestar: (trabajos: []) => void = () => {};
    const { recuperacion, enviados, programadas } = armar(() => new Promise((listo) => (contestar = listo)));
    expect(recuperacion.iniciar()).toBeUndefined();
    const detenida = recuperacion.detener();
    contestar([]);
    await detenida;
    expect(enviados).toEqual([]);
    expect(programadas).toEqual([]);
  });

  it("si arranca justo después de la hora, espera a que el cron pueda encolar la suya", async () => {
    const { recuperacion, enviados } = armar(async () => [], "2027-01-29T06:17:30-03:00");
    recuperacion.iniciar();
    await expect.poll(() => enviados[0]?.[2]).toMatchObject({ startAfter: 90 });
  });

  it("la última hora se lee en hora argentina, y antes de la de hoy es la de ayer", () => {
    const horaDe = (ahora: string) => ultimaHora(interprete, tarea, new Date(ahora))?.toISOString();
    expect(horaDe("2027-01-29T06:16:59-03:00")).toBe("2027-01-28T09:17:00.000Z");
    expect(horaDe("2027-01-29T06:17:00-03:00")).toBe(HORA);
    expect(horaDe("2027-01-29T23:59:00-03:00")).toBe(HORA);
  });

  it("el id es el mismo para la misma corrida y otro para otro día u otra tarea", () => {
    const id = idDeLaRecuperada(tarea.nombre, new Date(HORA));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idDeLaRecuperada(tarea.nombre, new Date(HORA))).toBe(id);
    expect(idDeLaRecuperada(tarea.nombre, new Date("2027-01-30T09:17:00.000Z"))).not.toBe(id);
    expect(idDeLaRecuperada("trafico.avisos-de-comunicacion", new Date(HORA))).not.toBe(id);
  });

  it("solo la recupera una tarea de una vez por día", () => {
    expect(() => validarTareas([tarea])).not.toThrow();
    for (const cron of ["7 0,12 * * *", "17 * * * *", "17 6 * * 1"]) {
      expect(() => validarTareas([{ ...tarea, cron }]), cron).toThrow("no corre una vez por día");
    }
  });
});
