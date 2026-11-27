import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  DATOS_MINIMOS,
  type DatosDelAviso,
  datosDelAviso,
  datosFaltantes,
  estadoParaInformar,
  validarAltaDelAviso,
  validarNoAplica,
} from "./avisoInicial.ts";

const completo: DatosDelAviso = {
  horaSuceso: "2026-11-16T12:00:00.000Z",
  horaConocimiento: "2026-11-16T12:10:00.000Z",
  tren: "TC 1234",
  locomotora: "A-912",
  conductor: "Conductor de turno",
  jefeTren: "Jefe de tren de turno",
  origen: "Rosario",
  destino: "Santa Fe",
  ramal: "F1",
  km: 138.42,
  afectaViaPrincipal: true,
  magnitud: { vagones: [{ numero: "V-1", posicion: 3, estado: "descarrilado" }], detalle: "" },
  danosViaM: 40,
  clima: "Lluvia",
  accesoVehicular: false,
  otrosDatos: "Sin derrame",
};

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

describe("aviso inicial", () => {
  it("REQ-SUC-001: son los once datos mínimos de SO-PE-001 V.1.1.1, en orden", () => {
    expect(DATOS_MINIMOS.map((d) => [d.n, d.id])).toEqual([
      [1, "fecha_hora"],
      [2, "tren"],
      [3, "conductor"],
      [4, "origen_destino"],
      [5, "lugar"],
      [6, "via_principal"],
      [7, "magnitud"],
      [8, "danos_via"],
      [9, "clima"],
      [10, "acceso_vehicular"],
      [11, "otros_datos"],
    ]);
  });

  it("REQ-SUC-001: el alta rechaza un suceso sin hora del suceso, hora de conocimiento, ramal o km", () => {
    const error = errorDe(() => validarAltaDelAviso({}));
    expect(error.codigo).toBe("aviso-incompleto");
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["horaSuceso", "horaConocimiento", "ramal", "km"]);

    for (const campo of ["horaSuceso", "horaConocimiento", "ramal", "km"] as const) {
      const sinUno = errorDe(() => validarAltaDelAviso({ ...completo, [campo]: null }));
      expect(sinUno.errores?.map((e) => e.campo)).toEqual([campo]);
    }
  });

  it("REQ-SUC-001: las horas son fechas válidas con zona horaria y el km es un número no negativo", () => {
    const error = errorDe(() =>
      validarAltaDelAviso({ ...completo, horaSuceso: "ayer", horaConocimiento: "2026-11-16T12:10", km: -1 }),
    );
    expect(error.errores?.map((e) => e.campo)).toEqual(["horaSuceso", "horaConocimiento", "km"]);
    expect(errorDe(() => validarAltaDelAviso({ ...completo, km: Number.NaN })).errores?.[0]?.campo).toBe("km");
    expect(errorDe(() => validarAltaDelAviso({ ...completo, ramal: "  " })).errores?.[0]?.campo).toBe("ramal");
    expect(() => validarAltaDelAviso({ ...completo, horaSuceso: "2026-11-16T09:00:00-03:00" })).not.toThrow();
    // Una fecha que no existe no se corre al día siguiente.
    for (const horaSuceso of ["2026-02-30T10:00:00Z", "2026-13-01T10:00:00Z", "2026-11-16T24:30:00Z"]) {
      expect(errorDe(() => validarAltaDelAviso({ ...completo, horaSuceso })).errores?.[0]?.campo).toBe("horaSuceso");
    }
  });

  it("REQ-SUC-004: el alta rechaza una hora de conocimiento anterior a la del suceso (base de los relojes)", () => {
    const error = errorDe(() =>
      validarAltaDelAviso({
        ...completo,
        horaSuceso: "2026-11-16T09:30:00-03:00",
        horaConocimiento: completo.horaSuceso,
      }),
    );
    expect(error.errores?.map((e) => e.campo)).toEqual(["horaConocimiento"]);
    expect(() => validarAltaDelAviso({ ...completo, horaConocimiento: completo.horaSuceso })).not.toThrow();
  });

  it("REQ-SUC-001: un alta con los cuatro datos obligatorios pasa aunque falten otros de los once", () => {
    const minimo = { horaSuceso: completo.horaSuceso, horaConocimiento: completo.horaConocimiento, ramal: "F1", km: 3 };
    expect(() => validarAltaDelAviso(minimo)).not.toThrow();
    expect(datosFaltantes(minimo).map((d) => d.n)).toEqual([2, 3, 4, 6, 7, 8, 9, 10, 11]);
  });

  it("REQ-SUC-001: los otros datos de los once que faltan quedan listados", () => {
    expect(datosFaltantes(completo)).toEqual([]);
    const faltan = datosFaltantes({ ...completo, locomotora: " ", jefeTren: null, destino: "", clima: null });
    expect(faltan.map((d) => [d.n, d.nombre])).toEqual([
      [2, "Tren y locomotora"],
      [3, "Conductor y jefe de tren"],
      [4, "Origen y destino"],
      [9, "Estado del tiempo"],
    ]);
    // Un «no» es un dato: no afecta la vía principal, sin acceso vehicular, cero metros de vía dañada.
    expect(datosFaltantes({ ...completo, afectaViaPrincipal: false, accesoVehicular: false, danosViaM: 0 })).toEqual(
      [],
    );
    expect(datosFaltantes({ ...completo, magnitud: { vagones: [], detalle: "  " } }).map((d) => d.n)).toEqual([7]);
    expect(datosFaltantes({ ...completo, magnitud: { vagones: [], detalle: "Locomotora sola" } })).toEqual([]);
    expect(datosFaltantes({ ...completo, danosViaM: -3 }).map((d) => d.n)).toEqual([8]);
  });

  it("REQ-SUC-001: no puede pasar a «informado» mientras falte un dato sin la marca «no aplica» con fundamento", () => {
    const sinJefe = { ...completo, jefeTren: null, magnitud: null };
    expect(estadoParaInformar(sinJefe)).toEqual({
      puede: false,
      faltantes: [expect.objectContaining({ n: 3 }), expect.objectContaining({ n: 7 })],
    });
    const noAplica = [
      { dato: "conductor" as const, fundamento: "Tren de carga sin jefe de tren (dotación de un agente)" },
      { dato: "magnitud" as const, fundamento: "Corte de vía sin tren involucrado" },
    ];
    expect(estadoParaInformar(sinJefe, noAplica)).toEqual({ puede: true, faltantes: [] });
    expect(estadoParaInformar(completo)).toEqual({ puede: true, faltantes: [] });
  });

  it("REQ-SUC-001: la marca «no aplica» exige fundamento y no vale para la fecha y hora ni el lugar", () => {
    const sinFundamento = errorDe(() => validarNoAplica([{ dato: "clima", fundamento: "  " }]));
    expect(sinFundamento.codigo).toBe("no-aplica-invalido");
    expect(sinFundamento.errores).toEqual([{ campo: "noAplica.0.fundamento", mensaje: expect.any(String) }]);
    for (const dato of ["fecha_hora", "lugar"] as const) {
      const error = errorDe(() => validarNoAplica([{ dato, fundamento: "no corresponde" }]));
      expect(error.errores).toEqual([{ campo: "noAplica.0.dato", mensaje: expect.stringContaining("siempre") }]);
    }
    const repetido = errorDe(() =>
      validarNoAplica([
        { dato: "clima", fundamento: "Túnel" },
        { dato: "clima", fundamento: "Otra vez" },
      ]),
    );
    expect(repetido.errores).toEqual([{ campo: "noAplica.1.dato", mensaje: expect.stringContaining("dos veces") }]);
    const desconocido = errorDe(() => validarNoAplica([{ dato: "color" as never, fundamento: "x" }]));
    expect(desconocido.errores).toEqual([{ campo: "noAplica.0.dato", mensaje: expect.any(String) }]);
    expect(() => validarNoAplica([{ dato: "clima", fundamento: "Interior de taller" }])).not.toThrow();

    // Una marca sin fundamento no tapa el faltante.
    expect(estadoParaInformar({ ...completo, clima: null }, [{ dato: "clima", fundamento: "" }]).puede).toBe(false);
  });

  it("REQ-SUC-001: cada dato dice si está completo, como la lista de la demo", () => {
    const r = datosDelAviso({ horaSuceso: completo.horaSuceso, ramal: "F1", km: 3, afectaViaPrincipal: false });
    expect(r).toHaveLength(11);
    expect(r.filter((d) => d.completo).map((d) => d.n)).toEqual([1, 5, 6]);
  });
});
