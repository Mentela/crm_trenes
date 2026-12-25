// Avisos del reloj de la comunicación del sistema de tráfico contra PostgreSQL y S3 reales (ADR 0006): una línea sin
// comunicación vigente avisa antes del día 120 y de la TdP, una sola vez por umbral, y vencidos, una vez por día hábil;
// toda línea de la concesión avisa, tenga o no decisión; una línea comunicada, no.
import { type Kysely, sql } from "@crm/db";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { crearTareasDeTrafico } from "../worker.ts";
import { avisarComunicacionesPendientes, type ConcesionVigilada } from "./avisos.ts";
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
        falta: "decision",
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
    // Sin `reloj`: corre con la hora del sistema, como en el worker.
    const [tarea] = crearTareasDeTrafico({ ...transicion, empresa: "reloj-del-sistema", lineas: ["belgrano"] });
    await expect(
      tarea?.manejar({
        trabajoId: "prueba",
        db: entorno.db as unknown as Kysely<object>,
        senal: new AbortController().signal,
      }),
    ).resolves.toBeUndefined();
  });
});

describe("avisos con los datos de la concesión", () => {
  const LINEAS = ["belgrano", "san-martin", "urquiza"];
  const concesionDe = (empresa: string, cambios: Partial<ConcesionVigilada> = {}): ConcesionVigilada => ({
    empresa,
    lineas: LINEAS,
    ...transicion,
    ...cambios,
  });

  async function correr(concesion: ConcesionVigilada, fechaHora: string) {
    const emitidos = await avisarComunicacionesPendientes(entorno.db, a(fechaHora), { concesion });
    return emitidos.filter((e) => e.empresaId === concesion.empresa);
  }

  const resumen = (avisos: { linea: string; hito: string; umbralDias: number | null; falta: string | null }[]) =>
    avisos.map((v) => `${v.linea}/${v.hito}/${v.umbralDias ?? "vencido"}/${v.falta}`).sort();

  async function comunicar(empresa: string, linea: string, comunicadaEl: string) {
    const usuario = concesionarioDe(empresa);
    const decision = await registrarDecision(entorno.dependencias, usuario, {
      linea,
      ...transicion,
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    return registrarComunicacion(entorno.dependencias, usuario, decision.id, {
      version: decision.version,
      comunicadaEl,
      referencia: "NO-1",
      constancia: { tipo: "application/pdf", contenido: pdf },
    });
  }

  it("REQ-TRA-002: cada línea avisa aunque no tenga decisión, y dice si falta la decisión o solo la comunicación", async () => {
    const concesion = concesionDe("concesion-1");
    const usuario = concesionarioDe("concesion-1");
    // Belgrano no cargó nada; San Martín, solo las fechas; Urquiza decidió y no comunicó.
    const sinDecidir = await registrarDecision(entorno.dependencias, usuario, { linea: "san-martin", ...transicion });
    const decidida = await registrarDecision(entorno.dependencias, usuario, {
      linea: "urquiza",
      ...transicion,
      decision: "mantener_bcyl",
      decididaEl: "2026-12-10",
    });
    const emitidos = await correr(concesion, "2027-01-29T06:23:00");
    expect(resumen(emitidos)).toEqual([
      "belgrano/toma-de-posesion/30/decision",
      "san-martin/toma-de-posesion/30/decision",
      "urquiza/toma-de-posesion/30/comunicacion",
    ]);
    expect(Object.fromEntries(emitidos.map((e) => [e.linea, e.decisionId]))).toEqual({
      belgrano: null,
      "san-martin": sinDecidir.id,
      urquiza: decidida.id,
    });
    // Cargar la decisión después no repite el aviso de ese umbral.
    await registrarDecision(entorno.dependencias, usuario, { linea: "belgrano", ...transicion });
    expect(await correr(concesion, "2027-01-30T06:23:00")).toEqual([]);
  });

  it("REQ-TRA-002: el aviso sin decisión se guarda, se audita y se publica", async () => {
    const concesion = concesionDe("concesion-2", { lineas: ["urquiza"] });
    const [aviso, ...otros] = await correr(concesion, "2027-01-29T06:23:00");
    expect(otros).toEqual([]);
    const { rows } = await sql<{ tabla: number; auditados: number; publicados: unknown[] }>`
      select (select count(*)::int from trafico.avisos_de_comunicacion
               where id = ${aviso?.avisoId} and decision_id is null and falta = 'decision') as tabla,
             (select count(*)::int from auditoria.registro
               where recurso = ${`trafico.aviso-de-comunicacion/${aviso?.avisoId}`}) as auditados,
             (select json_agg(json_build_object('version', version, 'datos', datos)) from eventos.outbox
               where datos->>'avisoId' = ${aviso?.avisoId}) as publicados`.execute(entorno.dbDuena);
    expect(rows[0]).toEqual({ tabla: 1, auditados: 1, publicados: [{ version: 2, datos: aviso }] });
  });

  it("REQ-TRA-002: si la auditoría falla, el aviso no queda guardado y la corrida siguiente lo emite", async () => {
    const concesion = concesionDe("concesion-3", { lineas: ["urquiza"] });
    await sql`alter table auditoria.registro add constraint prueba_de_falla
      check (despues->>'empresaId' is distinct from 'concesion-3') not valid`.execute(entorno.dbDuena);
    try {
      await expect(correr(concesion, "2027-01-29T06:23:00")).rejects.toThrow();
    } finally {
      await sql`alter table auditoria.registro drop constraint prueba_de_falla`.execute(entorno.dbDuena);
    }
    expect(await correr(concesion, "2027-01-29T06:23:00")).toHaveLength(1);
  });

  it("REQ-TRA-002: vencido el día 120, avisa una vez por día hábil; en feriado o fin de semana, no", async () => {
    // El día 120 es el martes 2 de marzo; la TdP queda lejos.
    const concesion = concesionDe("vencido-120", { lineas: ["belgrano"], tomaDePosesion: "2027-06-01" });
    const deLoVencido = async (dia: string) =>
      (await correr(concesion, `${dia}T06:23:00`)).filter((e) => e.umbralDias === null);
    expect(await deLoVencido("2027-03-02")).toEqual([]);
    expect(await deLoVencido("2027-03-03")).toEqual([
      expect.objectContaining({ hito: "dia-120", linea: "belgrano", venceEl: "2027-03-02", restanteDias: -1 }),
    ]);
    // El mismo día, otra corrida no repite.
    expect(await deLoVencido("2027-03-03")).toEqual([]);
    expect(await deLoVencido("2027-03-04")).toHaveLength(1);
    // Sábado y domingo; 24 de marzo, Día de la Memoria; 26, Viernes Santo.
    for (const inhabil of ["2027-03-06", "2027-03-07", "2027-03-24", "2027-03-26"]) {
      expect(await deLoVencido(inhabil), inhabil).toEqual([]);
    }
    expect(await deLoVencido("2027-03-25")).toHaveLength(1);
  });

  it("REQ-TRA-002: desde la TdP avisa una vez por día hábil; si cae en feriado, desde el hábil siguiente", async () => {
    // TdP el 24 de marzo, feriado; el día 120 es el 19 de abril.
    const concesion = concesionDe("vencido-tdp", {
      lineas: ["urquiza"],
      firmaDelContrato: "2026-12-20",
      tomaDePosesion: "2027-03-24",
    });
    const deLoVencido = async (dia: string) =>
      (await correr(concesion, `${dia}T06:23:00`)).filter((e) => e.umbralDias === null);
    expect(await deLoVencido("2027-03-23")).toEqual([]);
    expect(await deLoVencido("2027-03-24")).toEqual([]);
    expect(await deLoVencido("2027-03-25")).toEqual([
      expect.objectContaining({ hito: "toma-de-posesion", venceEl: "2027-03-23", restanteDias: -2 }),
    ]);
    expect(await deLoVencido("2027-03-25")).toEqual([]);
    expect(await deLoVencido("2027-03-29")).toHaveLength(1);
  });

  it("REQ-TRA-002: dos corridas a la vez no duplican ni lo vencido ni los umbrales", async () => {
    const concesion = concesionDe("a-la-vez");
    // 1 de marzo: la TdP ya venció y el día 120 está a 1 día, con sus dos umbrales.
    const corridas = await Promise.all([1, 2, 3].map(() => correr(concesion, "2027-03-01T06:23:00")));
    expect(resumen(corridas.flat())).toEqual(
      LINEAS.flatMap((l) => [
        `${l}/dia-120/30/decision`,
        `${l}/dia-120/7/decision`,
        `${l}/toma-de-posesion/vencido/decision`,
      ]),
    );
    const { rows } = await sql<Record<string, number>>`
      select (select count(*)::int from trafico.avisos_de_comunicacion where empresa_id = 'a-la-vez') as guardados,
             (select count(*)::int from auditoria.registro where despues->>'empresaId' = 'a-la-vez') as auditados,
             (select count(*)::int from eventos.outbox where datos->>'empresaId' = 'a-la-vez') as publicados`.execute(
      entorno.dbDuena,
    );
    expect(rows[0]).toEqual({ guardados: 9, auditados: 9, publicados: 9 });
  });

  it("REQ-TRA-002: lo vencido deja de avisar cuando la línea comunica a la AC", async () => {
    const concesion = concesionDe("comunica-tarde", { lineas: ["belgrano", "urquiza"] });
    await comunicar("comunica-tarde", "belgrano", "2027-01-10");
    expect(new Set((await correr(concesion, "2027-03-03T06:23:00")).map((e) => e.linea))).toEqual(new Set(["urquiza"]));
    await comunicar("comunica-tarde", "urquiza", "2027-01-15");
    expect(await correr(concesion, "2027-03-04T06:23:00")).toEqual([]);
  });

  it("REQ-TRA-002: si las fechas de la decisión difieren, usa las de la concesión y la diferencia queda en el log", async () => {
    const concesion = concesionDe("otras-fechas", { lineas: ["belgrano", "urquiza"] });
    const usuario = concesionarioDe("otras-fechas");
    // Con las fechas de la decisión, el 29 de enero no avisaría nada.
    const decision = await registrarDecision(entorno.dependencias, usuario, {
      linea: "belgrano",
      firmaDelContrato: "2026-12-15",
      tomaDePosesion: "2027-06-01",
    });
    await registrarDecision(entorno.dependencias, usuario, { linea: "urquiza", ...transicion });
    const enElLog: { objeto: object; mensaje: string | undefined }[] = [];
    const emitidos = await avisarComunicacionesPendientes(entorno.db, a("2027-01-29T06:23:00"), {
      concesion,
      log: { warn: (objeto, mensaje) => enElLog.push({ objeto, mensaje }) },
    });
    expect(emitidos.filter((e) => e.decisionId === decision.id)).toEqual([
      expect.objectContaining({ hito: "toma-de-posesion", umbralDias: 30, venceEl: "2027-02-28" }),
    ]);
    // Solo la que difiere.
    expect(enElLog).toEqual([
      {
        objeto: {
          decisionId: decision.id,
          empresaId: "otras-fechas",
          linea: "belgrano",
          deLaDecision: { firmaDelContrato: "2026-12-15", tomaDePosesion: "2027-06-01" },
          deLaConcesion: transicion,
        },
        mensaje: expect.stringContaining("los avisos usan las de la concesión"),
      },
    ]);
  });

  it("REQ-TRA-002: un umbral avisado antes de que existiera el índice por línea no se repite", async () => {
    const concesion = concesionDe("aviso-viejo", { lineas: ["belgrano"] });
    const decision = await registrarDecision(entorno.dependencias, concesionarioDe("aviso-viejo"), {
      linea: "belgrano",
      ...transicion,
    });
    await sql`insert into trafico.avisos_de_comunicacion
        (id, empresa_id, linea, decision_id, hito, umbral_dias, vence_el)
      values (${nuevoId("avt")}, 'aviso-viejo', 'belgrano', ${decision.id}, 'toma-de-posesion', 30, '2027-02-28')`.execute(
      entorno.db,
    );
    expect(await correr(concesion, "2027-01-29T06:23:00")).toEqual([]);
    expect(resumen(await correr(concesion, "2027-01-31T06:23:00"))).toEqual(["belgrano/dia-120/30/decision"]);
  });

  it("REQ-TRA-002: una decisión que pasa a otra línea no deja callada a la línea nueva", async () => {
    const concesion = concesionDe("cambia-de-linea", { lineas: ["belgrano", "urquiza"] });
    const usuario = concesionarioDe("cambia-de-linea");
    const decision = await registrarDecision(entorno.dependencias, usuario, { linea: "belgrano", ...transicion });
    // Solo Belgrano vigilada, para que Urquiza todavía no tenga su aviso.
    await correr({ ...concesion, lineas: ["belgrano"] }, "2027-01-29T06:23:00");
    await editarDecision(entorno.dependencias, usuario, decision.id, { version: decision.version, linea: "urquiza" });
    const emitidos = await correr(concesion, "2027-01-30T06:23:00");
    expect(emitidos.map((e) => `${e.linea}/${e.decisionId}`)).toEqual([`urquiza/${decision.id}`]);
  });

  it("REQ-TRA-002: las decisiones que no son de la concesión siguen avisando, con sus propias fechas", async () => {
    const decision = await registrarDecision(entorno.dependencias, concesionarioDe("ajena"), {
      linea: "belgrano",
      ...transicion,
    });
    const concesion = concesionDe("la-concesion", { tomaDePosesion: "2027-12-01", firmaDelContrato: "2027-08-01" });
    await avisarComunicacionesPendientes(entorno.db, a("2027-01-29T06:23:00"), { concesion });
    expect((await avisosDe(decision.id)).map((d) => d.venceEl)).toEqual(["2027-02-28"]);
  });

  it("REQ-TRA-002: la tarea armada con los datos de la concesión avisa las líneas sin decisión, con su log", async () => {
    const [tarea, ...otras] = crearTareasDeTrafico({
      ...concesionDe("por-la-tarea"),
      reloj: relojFijo(a("2027-01-29T06:23:00")),
    });
    expect(otras).toEqual([]);
    await registrarDecision(entorno.dependencias, concesionarioDe("por-la-tarea"), {
      linea: "belgrano",
      ...transicion,
      tomaDePosesion: "2027-03-02",
    });
    const enElLog: unknown[] = [];
    await tarea?.manejar({
      trabajoId: "prueba",
      db: entorno.db as unknown as Kysely<object>,
      senal: new AbortController().signal,
      log: { warn: (objeto) => enElLog.push(objeto) },
    });
    const { rows } = await sql<{ linea: string }>`
      select linea from trafico.avisos_de_comunicacion where empresa_id = 'por-la-tarea' order by linea`.execute(
      entorno.db,
    );
    expect(rows.map((r) => r.linea)).toEqual(LINEAS);
    expect(enElLog).toHaveLength(1);
  });
});
