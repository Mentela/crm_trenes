// La marca de desfase (T2-88; REQ-TRA-036; reglamento operativo de San Martín y Urquiza, art. 32).
import { describe, expect, it } from "vitest";
import { desfaseEnSegundos, diaDe } from "./desfases.ts";

const RECEPCION = new Date("2027-03-01T10:00:00.000-03:00");
const con = (ms: number) => new Date(RECEPCION.getTime() + ms);

describe("la marca de desfase", () => {
  it("REQ-TRA-036: marca lo que pasa de 30 segundos, con el signo de la diferencia; justo 30 no", () => {
    expect(
      [0, 30_000, -30_000, 30_001, -30_001, 3_600_000].map((ms) => desfaseEnSegundos("stc", con(ms), RECEPCION)),
    ).toEqual([null, null, null, 30.001, -30.001, 3600]);
  });

  it("REQ-TRA-036: marca los tres canales de afuera y no la programación, que se hace en este sistema", () => {
    const marca = (fuente: Parameters<typeof desfaseEnSegundos>[0]) =>
      desfaseEnSegundos(fuente, con(60_000), RECEPCION);
    expect([marca("stc"), marca("operador"), marca("carga_manual"), marca("cct")]).toEqual([60, 60, 60, null]);
  });
});

describe("el día del listado", () => {
  it("REQ-TRA-036: va de las 00:00 a las 24:00 de la hora oficial argentina; sin pedirlo, hoy", () => {
    expect(diaDe("2027-02-28", RECEPCION)).toEqual({
      dia: "2027-02-28",
      desde: new Date("2027-02-28T03:00:00Z"),
      hasta: new Date("2027-03-01T03:00:00Z"),
    });
    // A las 23:30 argentinas del 28 en UTC ya es 1 de marzo.
    expect(diaDe(undefined, new Date("2027-03-01T02:30:00Z")).dia).toBe("2027-02-28");
    expect(() => diaDe("2027-02-30", RECEPCION)).toThrow(
      expect.objectContaining({ estado: 422, codigo: "dia-invalido" }),
    );
    expect(() => diaDe("2027-03-02", RECEPCION)).toThrow(
      expect.objectContaining({ estado: 422, codigo: "dia-invalido" }),
    );
  });
});
