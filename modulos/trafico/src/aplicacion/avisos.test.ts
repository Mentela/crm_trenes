// Avisos del reloj de la comunicación del sistema de tráfico contra PostgreSQL y S3 reales (ADR 0006): una línea sin
// comunicación vigente avisa antes del día 120 y de la TdP, una sola vez por umbral; una línea comunicada, no.
import { type Kysely, sql } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { tareas } from "../worker.ts";
import { avisarComunicacionesPendientes } from "./avisos.ts";
import { editarDecision, registrarComunicacion, registrarDecision } from "./decisiones.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const transicion = { firmaDelContrato: "2026-11-02", tomaDePosesion: "2027-03-01" };
const a = (fechaHora: string) => new Date(`${fechaHora}-03:00`);
const pdf = new TextEncoder().encode("%PDF-1.7\n% constancia\n");

async function avisosDe(decisionId: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox
     where tipo = 'trafico.comunicacion-del-sistema-pendiente' and datos->>'decisionId' = ${decisionId}
     order by seq`.execute(entorno.dbDuena);
  return rows.map((r) => r.datos);
}

describe("avisos de la comunicación del sistema de tráfico", () => {
  it("REQ-TRA-002: una línea sin comunicación avisa antes del día 120 y de la TdP, una sola vez por umbral", async () => {
    const usuario = concesionarioDe("avisos-1");
    const decision = await registrarDecision(entorno.dependencias, usuario, { linea: "belgrano", ...transicion });

    // Lejos de los hitos, nada.
    await avisarComunicacionesPendientes(entorno.db, a("2026-12-01T06:23:00"));
    expect(await avisosDe(decision.id)).toEqual([]);

    // A 30 días del último día antes de la TdP.
    const emitidos = await avisarComunicacionesPendientes(entorno.db, a("2027-01-29T06:23:00"));
    expect(emitidos.filter((e) => e.decisionId === decision.id)).toEqual([
      {
        avisoId: expect.stringMatching(/^avt_/),
        decisionId: decision.id,
        empresaId: "avisos-1",
        linea: "belgrano",
        hito: "toma-de-posesion",
        umbralDias: 30,
        venceEl: "2027-02-28",
        restanteDias: 30,
      },
    ]);
    // La tarea corre de nuevo el mismo día y el siguiente: no repite.
    await avisarComunicacionesPendientes(entorno.db, a("2027-01-29T12:00:00"));
    await avisarComunicacionesPendientes(entorno.db, a("2027-01-30T06:23:00"));
    // A 30 días del día 120 se suma ese aviso.
    await avisarComunicacionesPendientes(entorno.db, a("2027-01-31T06:23:00"));
    expect((await avisosDe(decision.id)).map((d) => `${d.hito}/${d.umbralDias}`)).toEqual([
      "toma-de-posesion/30",
      "dia-120/30",
    ]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from auditoria.registro
       where actor = 'sistema:trafico.avisos-de-comunicacion' and despues->>'decisionId' = ${decision.id}`.execute(
      entorno.db,
    );
    expect(rows[0]?.n).toBe(2);
  });

  it("REQ-TRA-002: una línea con la comunicación vigente no avisa", async () => {
    const usuario = concesionarioDe("avisos-2");
    const decision = await registrarDecision(entorno.dependencias, usuario, {
      linea: "urquiza",
      ...transicion,
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    await registrarComunicacion(entorno.dependencias, usuario, decision.id, {
      version: decision.version,
      comunicadaEl: "2027-01-10",
      referencia: "NO-1",
      constancia: { tipo: "application/pdf", contenido: pdf },
    });
    await avisarComunicacionesPendientes(entorno.db, a("2027-02-23T06:23:00"));
    expect(await avisosDe(decision.id)).toEqual([]);
  });

  it("REQ-TRA-002: una línea que vuelve a una decisión ya comunicada, después de comunicar otra, avisa", async () => {
    const usuario = concesionarioDe("avisos-3");
    const constancia = { tipo: "application/pdf", contenido: pdf } as const;
    let decision = await registrarDecision(entorno.dependencias, usuario, {
      linea: "san-martin",
      ...transicion,
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    decision = await registrarComunicacion(entorno.dependencias, usuario, decision.id, {
      version: decision.version,
      comunicadaEl: "2027-01-05",
      referencia: "NO-A",
      constancia,
    });
    decision = await editarDecision(entorno.dependencias, usuario, decision.id, {
      version: decision.version,
      decision: "sistema_alternativo",
      sistema: "SGCTF X",
    });
    decision = await registrarComunicacion(entorno.dependencias, usuario, decision.id, {
      version: decision.version,
      comunicadaEl: "2027-01-10",
      referencia: "NO-B",
      constancia,
    });
    // Vuelve a mantener el BCyL sin comunicarlo: lo último que conoce la AC es el sistema alternativo.
    decision = await editarDecision(entorno.dependencias, usuario, decision.id, {
      version: decision.version,
      decision: "mantener_bcyl",
      sistema: null,
    });
    expect(decision.comunicacionVigente).toBe(false);
    expect(decision.hitos.map((h) => h.estado)).not.toContain("cumplido");
    await avisarComunicacionesPendientes(entorno.db, a("2027-01-29T06:23:00"));
    expect((await avisosDe(decision.id)).map((d) => `${d.hito}/${d.umbralDias}`)).toEqual(["toma-de-posesion/30"]);
  });

  it("REQ-TRA-002: la tarea programada del worker corre el reloj contra la base", async () => {
    const [tarea] = tareas;
    await expect(
      tarea?.manejar({
        trabajoId: "prueba",
        db: entorno.db as unknown as Kysely<object>,
        senal: new AbortController().signal,
      }),
    ).resolves.toBeUndefined();
  });
});
