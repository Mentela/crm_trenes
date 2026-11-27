import { ErrorDeDominio } from "@crm/nucleo";
import { calendarioAdministrativo, calendarioBancario } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import {
  type EntradaDeRelojes,
  ESTADOS_DEL_RELOJ,
  evaluarRelojDelSuceso,
  type RelojDelSuceso,
  relojesDelSuceso,
  type TipoDeReloj,
} from "./relojes.ts";

const HORA = 3_600_000;
const adm = calendarioAdministrativo();
const ar = (local: string) => new Date(`${local}-03:00`);
const mas = (d: Date, horas: number) => new Date(d.getTime() + horas * HORA);

// Lunes 16 de noviembre de 2026, 09:00 en Buenos Aires; conocido diez minutos después.
const suceso = ar("2026-11-16T09:00:00");
const conocido = ar("2026-11-16T09:10:00");

const accidenteQueInterrumpe: EntradaDeRelojes = {
  clase: "accidente",
  interrumpe: true,
  motivosDeHechoRelevante: [],
  horaSuceso: suceso,
  horaConocimiento: conocido,
};

const relojes = (entrada: Partial<EntradaDeRelojes>, calendario = adm) =>
  relojesDelSuceso({ ...accidenteQueInterrumpe, ...entrada }, calendario);

const delTipo = (lista: RelojDelSuceso[], tipo: TipoDeReloj) => {
  const r = lista.find((x) => x.tipo === tipo);
  if (!r) throw new Error(`No se abrió el reloj ${tipo}`);
  return r;
};

const tipos = (lista: RelojDelSuceso[]) => lista.map((r) => r.tipo);

function errorDe(f: () => unknown): ErrorDeDominio {
  try {
    f();
  } catch (e) {
    if (e instanceof ErrorDeDominio) return e;
    throw e;
  }
  throw new Error("No lanzó un ErrorDeDominio");
}

describe("reloj de inicio de la restitución", () => {
  it("REQ-SUC-004: un accidente que interrumpe abre un reloj obligatorio de 24 h desde el conocimiento que avisa a las 18 h", () => {
    const r = delTipo(relojes({}), "restitucion");
    expect(r.caracter).toBe("obligatorio");
    expect(r.norma).toContain("Técnico 8.3.1");
    expect(r.reloj.inicio).toEqual(conocido);
    expect(r.reloj.vencimiento).toEqual(mas(conocido, 24));
    expect(r.reloj.avisoDesde).toEqual(mas(conocido, 18));
    expect(r.multa).toMatchObject({ up: 10_000, porDia: false, norma: "Anexo IV 5.2" });
    expect(evaluarRelojDelSuceso(r, mas(conocido, 17.9)).estado).toBe("en_curso");
    expect(evaluarRelojDelSuceso(r, mas(conocido, 18)).estado).toBe("por_vencer");
    expect(evaluarRelojDelSuceso(r, mas(conocido, 24.1)).estado).toBe("vencido");
  });

  it("REQ-SUC-004: la base es la hora de conocimiento aunque el suceso sea anterior", () => {
    const tarde = ar("2026-11-16T15:00:00");
    const r = delTipo(relojes({ horaConocimiento: tarde }), "restitucion");
    expect(r.reloj.vencimiento).toEqual(mas(tarde, 24));
  });

  it("REQ-SUC-004: se cumple al registrar el inicio de los trabajos; después del vencimiento queda «cumplido tarde»", () => {
    const aTiempo = delTipo(relojes({ inicioTrabajos: mas(conocido, 5) }), "restitucion");
    expect(evaluarRelojDelSuceso(aTiempo, mas(conocido, 30))).toMatchObject({ estado: "cumplido", retrasoMs: null });
    const tarde = delTipo(relojes({ inicioTrabajos: mas(conocido, 26) }), "restitucion");
    expect(evaluarRelojDelSuceso(tarde, mas(conocido, 30))).toMatchObject({
      estado: "cumplido_tarde",
      retrasoMs: 2 * HORA,
    });
    expect(ESTADOS_DEL_RELOJ.cumplido_tarde).toBe("Cumplido tarde");
  });

  it("REQ-SUC-004: un incidente o un accidente sin interrupción no abren el reloj de restitución", () => {
    expect(tipos(relojes({ interrumpe: false }))).not.toContain("restitucion");
    expect(tipos(relojes({ clase: "incidente" }))).not.toContain("restitucion");
  });
});

describe("reloj de restablecimiento", () => {
  it("REQ-SUC-005: un suceso que interrumpe abre un reloj «objetivo» de 24 h, separado del de restitución y sin multa", () => {
    const lista = relojes({ clase: "incidente" });
    const r = delTipo(lista, "restablecimiento");
    expect(r.caracter).toBe("objetivo");
    expect(r.norma).toContain("Contrato 7.6.4.1");
    expect(r.multa).toBeNull();
    expect(r.reloj.vencimiento).toEqual(mas(conocido, 24));
    const accidente = relojes({});
    expect(delTipo(accidente, "restitucion").id).not.toBe(delTipo(accidente, "restablecimiento").id);
    expect(tipos(relojes({ interrumpe: false }))).not.toContain("restablecimiento");
  });

  it("REQ-SUC-005: se cumple al normalizar el tramo, sin depender del inicio de los trabajos", () => {
    const lista = relojes({ inicioTrabajos: mas(conocido, 2), normalizacion: mas(conocido, 30) });
    expect(evaluarRelojDelSuceso(delTipo(lista, "restitucion"), mas(conocido, 31)).estado).toBe("cumplido");
    expect(evaluarRelojDelSuceso(delTipo(lista, "restablecimiento"), mas(conocido, 31)).estado).toBe("cumplido_tarde");
  });
});

describe("reloj del hecho relevante", () => {
  it("REQ-SUC-006: con un motivo abre el reloj de 24 h desde el conocimiento (contrato 24.3.1)", () => {
    const r = delTipo(relojes({ motivosDeHechoRelevante: ["Accidente grave"] }), "hecho_relevante");
    expect(r.caracter).toBe("obligatorio");
    expect(r.norma).toContain("Contrato 24.3.1");
    expect(r.reloj.inicio).toEqual(conocido);
    expect(r.reloj.vencimiento).toEqual(mas(conocido, 24));
    expect(r.multa).toMatchObject({ up: 100, porDia: true, norma: "Anexo IV 5.5" });
  });

  it("REQ-SUC-006: sin motivo no hay reloj; descartado con fundamento deja de correr", () => {
    expect(tipos(relojes({}))).not.toContain("hecho_relevante");
    const descartado = relojes({
      motivosDeHechoRelevante: ["Personas heridas"],
      descarteDeHechoRelevante: { fundamento: "Herido leve atendido en el lugar, sin afectar la operación" },
    });
    expect(tipos(descartado)).not.toContain("hecho_relevante");
  });

  it("REQ-SUC-006: descartarlo sin fundamento se rechaza", () => {
    const error = errorDe(() =>
      relojes({ motivosDeHechoRelevante: ["Personas heridas"], descarteDeHechoRelevante: { fundamento: "  " } }),
    );
    expect(error.estado).toBe(422);
    expect(error.errores?.map((e) => e.campo)).toEqual(["descarteDeHechoRelevante.fundamento"]);
  });

  it("REQ-SUC-006: se cumple cuando sale la comunicación al Concedente y a la CNRT", () => {
    const r = delTipo(
      relojes({ motivosDeHechoRelevante: ["Accidente grave"], hechoRelevanteComunicado: mas(conocido, 20) }),
      "hecho_relevante",
    );
    expect(evaluarRelojDelSuceso(r, mas(conocido, 40)).estado).toBe("cumplido");
  });
});

describe("reloj del pedido de informe al personal", () => {
  it("REQ-SUC-007: cada pedido notificado abre un reloj de 48 h por agente que se cumple con el descargo", () => {
    const notificado = ar("2026-11-17T10:00:00");
    const lista = relojes({
      pedidosDeInforme: [
        { id: "p1", notificadoEn: notificado, descargoEn: mas(notificado, 30) },
        { id: "p2", notificadoEn: notificado, descargoEn: null },
      ],
    });
    const pedidos = lista.filter((r) => r.tipo === "pedido_de_informe");
    expect(pedidos.map((r) => r.id)).toEqual(["pedido_de_informe:p1", "pedido_de_informe:p2"]);
    for (const r of pedidos) {
      expect(r.reloj.inicio).toEqual(notificado);
      expect(r.reloj.vencimiento).toEqual(mas(notificado, 48));
      expect(r.norma).toContain("SO-PE-001");
      expect(r.multa).toMatchObject({ up: 10_000, norma: "Anexo IV 5.2" });
    }
    const [p1, p2] = pedidos as [RelojDelSuceso, RelojDelSuceso];
    expect(evaluarRelojDelSuceso(p1, mas(notificado, 50)).estado).toBe("cumplido");
    expect(evaluarRelojDelSuceso(p2, mas(notificado, 50)).estado).toBe("vencido");
  });

  it("REQ-SUC-007: dos pedidos con el mismo id, o sin id, se rechazan (cada reloj se identifica por su pedido)", () => {
    const pedido = { id: "p1", notificadoEn: conocido, descargoEn: null };
    const error = errorDe(() => relojes({ pedidosDeInforme: [pedido, pedido, { ...pedido, id: " " }] }));
    expect(error.errores?.map((e) => e.campo)).toEqual(["pedidosDeInforme.1.id", "pedidosDeInforme.2.id"]);
  });

  it("REQ-SUC-007: el reloj no guarda el nombre del agente (dato reservado), solo el id del pedido", () => {
    const [r] = relojes({ pedidosDeInforme: [{ id: "p1", notificadoEn: conocido, descargoEn: null }] }).filter(
      (x) => x.tipo === "pedido_de_informe",
    );
    expect(JSON.stringify(r)).not.toMatch(/agente":/);
  });
});

describe("reloj del expediente", () => {
  it("REQ-SUC-008: vence al final del quinto día hábil posterior al suceso, sin contar feriados nacionales", () => {
    // Miércoles 2/12/2026; el martes 8 es feriado (Inmaculada Concepción): 3, 4, 7, 9 y 10.
    const s = ar("2026-12-02T22:30:00");
    const r = delTipo(relojes({ horaSuceso: s, horaConocimiento: mas(s, 1) }), "expediente");
    expect(r.reloj.inicio).toEqual(s);
    expect(r.reloj.vencimiento).toEqual(ar("2026-12-10T23:59:59.999"));
    expect(r.multa).toMatchObject({ up: 10_000, norma: "Anexo IV 5.2" });
    expect(r.norma).toContain("Técnico 8.3.2 y 8.3.3");
  });

  it("REQ-SUC-008: se cumple al presentar el expediente y rige para accidentes e incidentes", () => {
    const r = delTipo(relojes({ clase: "incidente", expedientePresentado: ar("2026-11-20T12:00:00") }), "expediente");
    expect(evaluarRelojDelSuceso(r, ar("2026-12-01T00:00:00")).estado).toBe("cumplido");
  });

  it("REQ-SUC-008: los días hábiles se cuentan con el calendario administrativo, no con otro", () => {
    const error = errorDe(() => relojes({}, calendarioBancario()));
    expect(error.errores?.map((e) => e.campo)).toEqual(["calendario"]);
  });
});

describe("reloj de demandas y reclamos al operador de pasajeros", () => {
  const recibida = ar("2026-12-03T10:00:00"); // jueves

  it("REQ-SUC-029: con un convenio de 48 h corridas vence 48 h después de la recepción", () => {
    const [r] = relojes({
      demandas: [{ id: "d1", recibidaEn: recibida, plazo: "48_horas_corridas", avisoEn: null }],
    }).filter((x) => x.tipo === "demanda");
    expect(r?.id).toBe("demanda:d1");
    expect(r?.reloj.vencimiento).toEqual(mas(recibida, 48));
    expect(r?.multa).toBeNull();
  });

  it("REQ-SUC-029: con un convenio de 2 días hábiles vence al final del segundo hábil y se cumple con el aviso", () => {
    const [r] = relojes({
      demandas: [{ id: "d1", recibidaEn: recibida, plazo: "2_dias_habiles", avisoEn: ar("2026-12-07T18:00:00") }],
    }).filter((x) => x.tipo === "demanda");
    // Viernes 4 y lunes 7.
    expect(r?.reloj.vencimiento).toEqual(ar("2026-12-07T23:59:59.999"));
    expect(r && evaluarRelojDelSuceso(r, ar("2026-12-09T00:00:00")).estado).toBe("cumplido");
  });

  it("REQ-SUC-029: dos demandas con el mismo id se rechazan", () => {
    const demanda = { id: "d1", recibidaEn: recibida, plazo: "48_horas_corridas" as const, avisoEn: null };
    const error = errorDe(() => relojes({ demandas: [demanda, demanda] }));
    expect(error.errores?.map((e) => e.campo)).toEqual(["demandas.1.id"]);
  });

  it("REQ-SUC-029: un plazo de convenio desconocido se rechaza", () => {
    const error = errorDe(() =>
      relojes({ demandas: [{ id: "d1", recibidaEn: recibida, plazo: "5_dias" as never, avisoEn: null }] }),
    );
    expect(error.errores?.map((e) => e.campo)).toEqual(["demandas.0.plazo"]);
  });
});

describe("reloj de la denuncia a la aseguradora", () => {
  it("REQ-SUC-030: un accidente abre el reloj de 24 h desde el envío del primer parte diario que lo incluye", () => {
    const parte = ar("2026-11-17T07:00:00");
    const r = delTipo(relojes({ primerParteDiarioEn: parte }), "aseguradora");
    expect(r.caracter).toBe("procedimiento");
    expect(r.reloj.inicio).toEqual(parte);
    expect(r.reloj.vencimiento).toEqual(mas(parte, 24));
    expect(r.multa).toBeNull();
    const cumplido = delTipo(
      relojes({ primerParteDiarioEn: parte, aseguradoraNotificada: mas(parte, 3) }),
      "aseguradora",
    );
    expect(evaluarRelojDelSuceso(cumplido, mas(parte, 30)).estado).toBe("cumplido");
  });

  it("REQ-SUC-030: sin parte enviado todavía no corre, y un incidente no lo abre", () => {
    expect(tipos(relojes({}))).not.toContain("aseguradora");
    expect(tipos(relojes({ clase: "incidente", primerParteDiarioEn: conocido }))).not.toContain("aseguradora");
  });
});

describe("relojes de fuerza mayor", () => {
  // Conocido el miércoles 2/12/2026: 3, 4, 7, 9, 10, 11, 14, 15, 16 y 17 (el 8 es feriado).
  const s = ar("2026-12-02T09:00:00");

  it("REQ-SUC-031: marcar posible fuerza mayor abre el reloj de 10 DH desde el conocimiento", () => {
    const lista = relojes({
      horaSuceso: s,
      horaConocimiento: s,
      fuerzaMayor: { notificacionEn: null, informeEn: null },
    });
    const r = delTipo(lista, "fuerza_mayor_notificacion");
    expect(r.norma).toContain("Contrato 26.2");
    expect(r.reloj.vencimiento).toEqual(ar("2026-12-17T23:59:59.999"));
    expect(tipos(lista)).not.toContain("fuerza_mayor_informe");
    expect(tipos(relojes({}))).not.toContain("fuerza_mayor_notificacion");
  });

  it("REQ-SUC-031: enviada la notificación, la cumple y abre el de 10 DH para el informe", () => {
    const notificacion = ar("2026-12-10T15:00:00");
    const lista = relojes({
      horaSuceso: s,
      horaConocimiento: s,
      fuerzaMayor: { notificacionEn: notificacion, informeEn: null },
    });
    expect(evaluarRelojDelSuceso(delTipo(lista, "fuerza_mayor_notificacion"), notificacion).estado).toBe("cumplido");
    const informe = delTipo(lista, "fuerza_mayor_informe");
    expect(informe.reloj.inicio).toEqual(notificacion);
    // 11, 14, 15, 16, 17, 18, 21, 22, 23 y 24.
    expect(informe.reloj.vencimiento).toEqual(ar("2026-12-24T23:59:59.999"));
  });

  it("REQ-SUC-031: un informe sin notificación previa se rechaza", () => {
    const error = errorDe(() => relojes({ fuerzaMayor: { notificacionEn: null, informeEn: conocido } }));
    expect(error.errores?.map((e) => e.campo)).toEqual(["fuerzaMayor.informeEn"]);
  });
});

describe("validación de las horas", () => {
  it("REQ-SUC-004: la hora de conocimiento nunca es anterior a la del suceso", () => {
    const error = errorDe(() => relojes({ horaConocimiento: mas(suceso, -1) }));
    expect(error.estado).toBe(422);
    expect(error.codigo).toBe("relojes-invalidos");
    expect(error.errores?.map((e) => e.campo)).toEqual(["horaConocimiento"]);
  });

  it("REQ-SUC-004: ningún cumplimiento es anterior a la base de su reloj, y los errores salen juntos", () => {
    const error = errorDe(() =>
      relojes({
        horaSuceso: new Date("no es una fecha"),
        inicioTrabajos: mas(conocido, -1),
        pedidosDeInforme: [{ id: "p1", notificadoEn: conocido, descargoEn: mas(conocido, -2) }],
      }),
    );
    expect(error.errores?.map((e) => e.campo)).toEqual([
      "horaSuceso",
      "inicioTrabajos",
      "pedidosDeInforme.0.descargoEn",
    ]);
  });

  it("REQ-SUC-008: el orden de los relojes es estable y cada id es único", () => {
    const lista = relojes({
      motivosDeHechoRelevante: ["Accidente grave"],
      primerParteDiarioEn: mas(conocido, 20),
      fuerzaMayor: { notificacionEn: null, informeEn: null },
    });
    expect(tipos(lista)).toEqual([
      "restitucion",
      "restablecimiento",
      "hecho_relevante",
      "expediente",
      "aseguradora",
      "fuerza_mayor_notificacion",
    ]);
    expect(new Set(lista.map((r) => r.id)).size).toBe(lista.length);
  });
});
