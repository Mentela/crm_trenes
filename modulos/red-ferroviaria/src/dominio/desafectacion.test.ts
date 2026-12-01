import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  DIAS_PARA_LA_RESPUESTA_DEL_CONCEDENTE,
  estadoDelPedido,
  obrasEnCursoSobre,
  validarPedidoDeDesafectacion,
  validarRespuestaAlPedido,
  venceLaRespuesta,
} from "./desafectacion.ts";

function errorDe(fn: () => unknown): ErrorDeDominio {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const pedido = (cambios: Record<string, unknown> = {}) => ({
  tramoIds: ["12"],
  comunicacion: "Nota BCyL 101/2026",
  razones: "Tramo no operativo a la TdP, sin interés para la explotación",
  pedidoEl: "2026-03-02",
  obrasAdicionalesEnCurso: [],
  ...cambios,
});

describe("reloj de la respuesta del Concedente", () => {
  it("REQ-RED-032: el pedido abre un reloj de 30 días corridos: vence el día 30 contado desde el pedido", () => {
    expect(DIAS_PARA_LA_RESPUESTA_DEL_CONCEDENTE).toBe(30);
    expect(venceLaRespuesta("2026-03-02")).toBe("2026-04-01");
    // Corridos: cruza fines de semana, feriados y el cambio de año sin saltearlos.
    expect(venceLaRespuesta("2026-12-15")).toBe("2027-01-14");
    expect(venceLaRespuesta("2028-02-10")).toBe("2028-03-11");
  });

  it("REQ-RED-032: sin respuesta, el pedido está en curso hasta el día del vencimiento inclusive y después vencido", () => {
    const p = { pedidoEl: "2026-03-02", venceEl: "2026-04-01", resultado: null };
    expect(estadoDelPedido(p, "2026-03-02")).toEqual({ estado: "en-curso", diasRestantes: 30 });
    expect(estadoDelPedido(p, "2026-04-01")).toEqual({ estado: "en-curso", diasRestantes: 0 });
    expect(estadoDelPedido(p, "2026-04-02")).toEqual({ estado: "vencido", diasRestantes: -1 });
    expect(estadoDelPedido({ ...p, resultado: "aprobado" }, "2026-05-01")).toEqual({
      estado: "aprobado",
      diasRestantes: null,
    });
    expect(estadoDelPedido({ ...p, resultado: "rechazado" }, "2026-03-10").estado).toBe("rechazado");
  });
});

describe("validarPedidoDeDesafectacion", () => {
  it("REQ-RED-032: valida tramos, comunicación, razones, fecha y obras en curso informadas, y calcula el vencimiento", () => {
    expect(validarPedidoDeDesafectacion(pedido({ tramoIds: ["12", "7", "12"] }), { hoy: "2026-03-05" })).toEqual({
      tramoIds: ["7", "12"],
      comunicacion: "Nota BCyL 101/2026",
      razones: "Tramo no operativo a la TdP, sin interés para la explotación",
      pedidoEl: "2026-03-02",
      venceEl: "2026-04-01",
      obrasAdicionalesEnCurso: [],
    });
  });

  it("rechaza un pedido sin tramos, sin comunicación o razones, con fecha futura o sin las obras en curso informadas", () => {
    const error = errorDe(() =>
      validarPedidoDeDesafectacion({ tramoIds: [], comunicacion: " ", razones: "", pedidoEl: "2026-03-09" } as never, {
        hoy: "2026-03-05",
      }),
    );
    expect(error).toMatchObject({ codigo: "pedido-invalido", estado: 422 });
    expect(error.errores?.map((e) => e.campo)).toEqual([
      "tramoIds",
      "comunicacion",
      "razones",
      "pedidoEl",
      "obrasAdicionalesEnCurso",
    ]);
    expect(
      errorDe(() =>
        validarPedidoDeDesafectacion(
          pedido({ tramoIds: ["x"], obrasAdicionalesEnCurso: [{ obra: "", ramal: "c", kmDesde: 1, kmHasta: 1 }] }),
          { hoy: "2026-03-05" },
        ),
      ).errores?.map((e) => e.campo),
    ).toEqual(["tramoIds", "obrasAdicionalesEnCurso[0].obra", "obrasAdicionalesEnCurso[0].kmHasta"]);
  });
});

describe("obrasEnCursoSobre", () => {
  const obra = (kmDesde: number, kmHasta: number, ramal = "c") => ({ obra: "OA-7", ramal, kmDesde, kmHasta });

  it("REQ-RED-032: una obra adicional en curso que comparte km del tramo lo bloquea, aunque sea descendente", () => {
    const tramo = { ramal: "c", kmDesde: 100, kmHasta: 120 };
    expect(obrasEnCursoSobre(tramo, [obra(110, 130)])).toHaveLength(1);
    expect(obrasEnCursoSobre(tramo, [obra(125, 105)])).toHaveLength(1);
    expect(obrasEnCursoSobre({ ramal: "c", kmDesde: 120, kmHasta: 100 }, [obra(101, 102)])).toHaveLength(1);
  });

  it("una obra de otro ramal o contigua (solo comparte un extremo) no bloquea", () => {
    const tramo = { ramal: "c", kmDesde: 100, kmHasta: 120 };
    expect(obrasEnCursoSobre(tramo, [obra(110, 130, "c14"), obra(120, 130), obra(90, 100)])).toEqual([]);
  });
});

describe("validarRespuestaAlPedido", () => {
  it("REQ-RED-032: la respuesta lleva resultado y acto con su fecha; rige desde la fecha del acto", () => {
    expect(
      validarRespuestaAlPedido(
        { resultado: "aprobado", acto: "Resolución MT 50/2026", actoFecha: "2026-03-20" },
        { pedidoEl: "2026-03-02", autor: "usuario:bienes-1", hoy: "2026-03-20" },
      ),
    ).toEqual({
      resultado: "aprobado",
      acto: "Resolución MT 50/2026",
      actoFecha: "2026-03-20",
      fundamento: null,
      cambio: {
        vigenteDesde: "2026-03-20",
        acto: "Resolución MT 50/2026",
        actoFecha: "2026-03-20",
        fundamento: null,
        autor: "usuario:bienes-1",
        retroactivo: false,
      },
    });
  });

  it("una respuesta denegatoria no cambia la red: guarda su acto, sin cambio de vigencia", () => {
    expect(
      validarRespuestaAlPedido(
        { resultado: "rechazado", acto: " Nota MT 9/2026 ", actoFecha: "2026-03-10" },
        { pedidoEl: "2026-03-02", autor: "usuario:bienes-1", hoy: "2026-03-20" },
      ),
    ).toEqual({
      resultado: "rechazado",
      acto: "Nota MT 9/2026",
      actoFecha: "2026-03-10",
      fundamento: null,
      cambio: null,
    });
  });

  it("rechaza un resultado desconocido, una respuesta sin acto o con un acto anterior al pedido", () => {
    const opciones = { pedidoEl: "2026-03-02", autor: "usuario:bienes-1", hoy: "2026-03-20" };
    expect(
      errorDe(() =>
        validarRespuestaAlPedido({ resultado: "quizas", acto: "R 1", actoFecha: "2026-03-20" } as never, opciones),
      ),
    ).toMatchObject({ codigo: "pedido-invalido", estado: 422 });
    expect(errorDe(() => validarRespuestaAlPedido({ resultado: "aprobado" }, opciones))).toMatchObject({
      codigo: "cambio-invalido",
    });
    expect(
      errorDe(() =>
        validarRespuestaAlPedido({ resultado: "rechazado", acto: "R 1", actoFecha: "2026-03-01" }, opciones),
      ),
    ).toMatchObject({ codigo: "pedido-invalido", estado: 422 });
  });
});
