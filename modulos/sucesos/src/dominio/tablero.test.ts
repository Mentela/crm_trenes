import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import { evaluarRelojDelSuceso, relojesDelSuceso, type TipoDeReloj } from "./relojes.ts";
import {
  estadoDelRelojGuardado,
  estadoDeSituacion,
  NOMBRES_DE_RELOJ,
  type RelojGuardado,
  type SucesoAlCorte,
} from "./tablero.ts";

const HORA = 3_600_000;
const ar = (local: string) => new Date(`${local}-03:00`);
const mas = (d: Date, horas: number) => new Date(d.getTime() + horas * HORA);

// Lunes 16 de noviembre de 2026, 09:00 en Buenos Aires; conocido diez minutos después.
const suceso = ar("2026-11-16T09:00:00");
const conocido = ar("2026-11-16T09:10:00");

/** Lo que guarda `relojes_del_suceso` de un reloj del dominio. */
const guardado = (r: ReturnType<typeof relojesDelSuceso>[number], descartadoEn: Date | null = null): RelojGuardado => ({
  clave: r.id,
  tipo: r.tipo,
  inicio: r.reloj.inicio,
  vence: r.reloj.vencimiento,
  cumplidoEn: r.reloj.cumplidoEn,
  descartadoEn,
});

const todos = (cumplimientos: { inicioTrabajos?: Date; normalizacion?: Date } = {}) =>
  relojesDelSuceso(
    {
      clase: "accidente",
      interrumpe: true,
      motivosDeHechoRelevante: ["victimas"],
      horaSuceso: suceso,
      horaConocimiento: conocido,
      pedidosDeInforme: [{ id: "pin-1", notificadoEn: mas(conocido, 2), descargoEn: null }],
      demandas: [{ id: "dem-1", recibidaEn: mas(conocido, 1), plazo: "2_dias_habiles", avisoEn: null }],
      ...cumplimientos,
    },
    calendarioAdministrativo(),
  );

describe("estado de un reloj guardado", () => {
  it("REQ-SUC-034: el reloj guardado da el mismo estado que el reloj del dominio en cada momento de su plazo", () => {
    const instantes = [3, 17, 18.5, 23.9, 24.5, 30, 60, 24 * 8].map((h) => mas(conocido, h));
    const casos = [
      todos(),
      // Restitución cumplida a tiempo y normalización tarde.
      todos({ inicioTrabajos: mas(conocido, 3), normalizacion: mas(conocido, 30) }),
    ];
    for (const relojes of casos) {
      for (const r of relojes) {
        for (const ahora of instantes) {
          // El dominio da el estado de un cumplimiento aunque sea posterior: acá se compara a un instante en que ya
          // pasó, que es lo que ve el tablero.
          if (r.reloj.cumplidoEn && r.reloj.cumplidoEn.getTime() > ahora.getTime()) continue;
          const esperado = evaluarRelojDelSuceso(r, ahora);
          const evaluado = estadoDelRelojGuardado(guardado(r), ahora);
          expect(evaluado?.estado, `${r.id} a ${ahora.toISOString()}`).toBe(esperado.estado);
          expect(evaluado?.avisoDesde).toEqual(r.reloj.avisoDesde);
        }
      }
    }
  });

  it("REQ-SUC-034: cubre los cinco estados: en curso, por vencer, vencido, cumplido y cumplido tarde", () => {
    const base = { clave: "restitucion", tipo: "restitucion" as const, inicio: conocido, vence: mas(conocido, 24) };
    const sinCumplir = { ...base, cumplidoEn: null, descartadoEn: null };
    expect(estadoDelRelojGuardado(sinCumplir, mas(conocido, 2))?.estado).toBe("en_curso");
    expect(estadoDelRelojGuardado(sinCumplir, mas(conocido, 19))?.estado).toBe("por_vencer");
    expect(estadoDelRelojGuardado(sinCumplir, mas(conocido, 26))).toMatchObject({
      estado: "vencido",
      retrasoMs: 2 * HORA,
    });
    const aTiempo = { ...sinCumplir, cumplidoEn: mas(conocido, 5) };
    expect(estadoDelRelojGuardado(aTiempo, mas(conocido, 26))?.estado).toBe("cumplido");
    const tarde = { ...sinCumplir, cumplidoEn: mas(conocido, 27) };
    expect(estadoDelRelojGuardado(tarde, mas(conocido, 40))).toMatchObject({
      estado: "cumplido_tarde",
      retrasoMs: 3 * HORA,
    });
  });

  it("REQ-SUC-034: a una fecha de corte, lo que pasó después no cuenta", () => {
    const r: RelojGuardado = {
      clave: "expediente",
      tipo: "expediente",
      inicio: suceso,
      vence: mas(suceso, 24 * 7),
      cumplidoEn: mas(suceso, 24 * 3),
      descartadoEn: null,
    };
    // Al corte todavía no se había cumplido: corría.
    expect(estadoDelRelojGuardado(r, mas(suceso, 24))?.estado).toBe("en_curso");
    expect(estadoDelRelojGuardado(r, mas(suceso, 24 * 4))?.estado).toBe("cumplido");
    // Antes de su inicio no corría.
    expect(estadoDelRelojGuardado(r, mas(suceso, -1))).toBeNull();
    // Descartado antes del corte no está; descartado después, al corte corría.
    const descartado = { ...r, cumplidoEn: null, descartadoEn: mas(suceso, 10) };
    expect(estadoDelRelojGuardado(descartado, mas(suceso, 11))).toBeNull();
    expect(estadoDelRelojGuardado(descartado, mas(suceso, 9))?.estado).toBe("en_curso");
  });

  it("nombra cada tipo de reloj como el dominio", () => {
    const conFuerzaMayor = relojesDelSuceso(
      {
        clase: "accidente",
        interrumpe: true,
        motivosDeHechoRelevante: ["victimas"],
        horaSuceso: suceso,
        horaConocimiento: conocido,
        pedidosDeInforme: [{ id: "pin-1", notificadoEn: mas(conocido, 2), descargoEn: null }],
        demandas: [{ id: "dem-1", recibidaEn: mas(conocido, 1), plazo: "48_horas_corridas", avisoEn: null }],
        primerParteDiarioEn: mas(conocido, 12),
        fuerzaMayor: { notificacionEn: mas(conocido, 30), informeEn: null },
      },
      calendarioAdministrativo(),
    );
    const vistos = new Set<TipoDeReloj>();
    for (const r of conFuerzaMayor) {
      expect(NOMBRES_DE_RELOJ[r.tipo]).toBe(r.nombre);
      vistos.add(r.tipo);
    }
    expect([...vistos].sort()).toEqual(Object.keys(NOMBRES_DE_RELOJ).sort());
  });
});

describe("estado de situación de una línea", () => {
  const corte = mas(conocido, 20);
  const accidente: SucesoAlCorte = {
    numero: "BEL-2026-0007",
    horaSuceso: suceso,
    ramal: "c3",
    km: 138.42,
    clase: "accidente",
    categoria: "descarrilamiento",
    subtipo: "falla_tecnica",
    gravedad: "accidente_leve",
    relojes: todos().map((r) => guardado(r)),
  };
  const incidente: SucesoAlCorte = {
    numero: "BEL-2026-0003",
    horaSuceso: mas(suceso, -48),
    ramal: "c14",
    km: 12,
    clase: "incidente",
    categoria: "incidencia",
    subtipo: null,
    gravedad: "incidente",
    relojes: [
      {
        clave: "expediente",
        tipo: "expediente",
        inicio: mas(suceso, -48),
        vence: mas(suceso, 24 * 5),
        cumplidoEn: mas(suceso, -24),
        descartadoEn: null,
      },
    ],
  };

  it("REQ-SUC-034: el estado de situación de una línea se arma con su fecha de corte y regenerarlo da lo mismo", () => {
    const entrada = { empresa: "emp-1", linea: "belgrano", corte, sucesos: [incidente, accidente] };
    const datos = estadoDeSituacion(entrada);

    expect(datos.corte).toBe(corte.toISOString());
    expect(datos.linea).toBe("belgrano");
    // Primero el que tiene el vencimiento más próximo; el incidente no tiene relojes pendientes y va al final.
    expect(datos.sucesos.map((s) => s.numero)).toEqual(["BEL-2026-0007", "BEL-2026-0003"]);
    const [primero, segundo] = datos.sucesos;
    expect(primero?.proximoVencimiento).toBe(mas(conocido, 24).toISOString());
    // A igual vencimiento, por clave: el hecho relevante, la restitución y el restablecimiento vencen juntos.
    expect(primero?.relojes.slice(0, 3)).toEqual([
      expect.objectContaining({ nombre: "Informar el hecho relevante", estado: "por_vencer" }),
      expect.objectContaining({ nombre: "Restablecer la circulación", estado: "por_vencer" }),
      expect.objectContaining({ nombre: "Iniciar la restitución", estado: "por_vencer" }),
    ]);
    expect(segundo?.proximoVencimiento).toBeNull();
    expect(segundo?.relojes).toEqual([
      expect.objectContaining({ nombre: "Presentar el expediente", estado: "cumplido" }),
    ]);
    expect(datos.resumen.sucesos).toBe(2);
    expect(datos.resumen.relojes.cumplido).toBe(1);
    expect(datos.resumen.relojes.por_vencer).toBeGreaterThan(0);
    expect(datos.sucesos[0]?.tipologia).toBe("Descarrilamientos · Por falla técnica");

    // Mismo corte, mismos datos, aunque lleguen en otro orden.
    expect(estadoDeSituacion({ ...entrada, sucesos: [accidente, incidente] })).toEqual(datos);
    expect(JSON.parse(JSON.stringify(datos))).toEqual(datos);
  });

  it("REQ-SUC-034: un cumplimiento posterior al corte no cambia el estado de situación a ese corte", () => {
    const entrada = { empresa: "emp-1", linea: "belgrano", corte, sucesos: [accidente] };
    const despues = {
      ...entrada,
      sucesos: [
        {
          ...accidente,
          relojes: todos({ inicioTrabajos: mas(corte, 1) }).map((r) => guardado(r)),
        },
      ],
    };
    expect(estadoDeSituacion(despues)).toEqual(estadoDeSituacion(entrada));
  });
});
