// Avisos de una línea que no puede operar (REQ-STC-002, T1-387) contra PostgreSQL real (ADR 0006): la licencia vencida,
// uno por día hábil; la línea con el simulador, sin sistema o sin licencia vigente, 30 y 7 días antes de la TdP y cada día hábil desde la TdP;
// y la ruta que los lista, por rol y por empresa.
import type { Kysely } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { calendarioAdministrativo, fechaCivilAR } from "@crm/plazos";
import { beforeEach, describe, expect, it } from "vitest";
import { avisarVencimientosDeLicencias } from "../aplicacion/avisos.ts";
import {
  type AvisoDeLineaEmitido,
  avisarLineasQueNoPuedenOperar,
  type ConcesionDeLosAvisos,
} from "../aplicacion/avisosDeLinea.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearTareasDeStc } from "../worker.ts";

let entorno: Entorno;

const SISTEMAS = "/stc/sistemas-conectados";
const AVISOS = `${SISTEMAS}/avisos`;
const LINEAS = ["belgrano", "san-martin", "urquiza"];
/** Una TdP lejana: en los tests de la licencia vencida no hay avisos por la TdP. */
const SIN_TDP: ConcesionDeLosAvisos = { empresa: "concesionaria", lineas: LINEAS, tomaDePosesion: "2099-01-01" };
const CON_TDP: ConcesionDeLosAvisos = { ...SIN_TDP, tomaDePosesion: "2027-03-01" };

/** Mediodía argentino de una fecha. */
const el = (fecha: string) => new Date(`${fecha}T12:00:00-03:00`);

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", SISTEMAS, {
    linea: "belgrano",
    tipo: "stc_bcyl",
    nombre: "STC de BCyL",
    // Vence el jueves 16 de marzo de 2028; el viernes 24 es feriado.
    instrumento: { tipo: "licencia", referencia: "LIC-1", vigenteDesde: "2027-01-01", venceEl: "2028-03-16" },
    rigeDesde: "2027-01-01",
    ...cambios,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json() as { id: string };
}

const simulador = (linea: string, rigeDesde = "2026-12-01") => ({
  linea,
  tipo: "simulador",
  nombre: "Simulador del STC",
  instrumento: null,
  rigeDesde,
});

async function renovar(sistemaId: string, vigenteDesde: string) {
  const respuesta = await pedir(USUARIOS.concesionario, "POST", `${SISTEMAS}/${sistemaId}/renovaciones`, {
    tipo: "licencia",
    referencia: "LIC-2",
    vigenteDesde,
    venceEl: "2030-03-20",
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
}

const avisar = (fecha: string, concesion = SIN_TDP) => avisarLineasQueNoPuedenOperar(entorno.db, concesion, el(fecha));

const resumen = (avisos: AvisoDeLineaEmitido[]) =>
  avisos.map((a) => [
    a.datos.linea,
    a.tipo === "licencia-vencida" ? a.datos.referencia : a.datos.motivo,
    a.tipo === "licencia-vencida" ? null : a.datos.umbralDias,
  ]);

async function cuantos(tabla: string, condicion = "true") {
  const { rows } = await entorno.base.pool.query<{ n: number }>(
    `select count(*)::int as n from ${tabla} where ${condicion}`,
  );
  return rows[0]?.n;
}

// Cada test arranca sin sistemas ni avisos: los de una línea dependen de todo lo cargado, y no se pueden borrar.
beforeEach(async () => {
  entorno = await prepararEntorno();
  return () => entorno.cerrar();
}, 60_000);

describe("licencia vencida", () => {
  it("REQ-STC-002: avisa una vez por día hábil mientras siga así: ni el fin de semana ni un feriado", async () => {
    const { id } = await crear();
    expect(await avisar("2028-03-16")).toEqual([]);
    expect(await avisar("2028-03-17")).toEqual([
      {
        tipo: "licencia-vencida",
        datos: {
          avisoId: expect.stringMatching(/^avs_/),
          sistemaId: id,
          empresaId: "concesionaria",
          linea: "belgrano",
          tipoDeInstrumento: "licencia",
          referencia: "LIC-1",
          venceEl: "2028-03-16",
          restanteDias: -1,
        },
      },
    ]);
    // Sábado y domingo, y el viernes 24, feriado del Día de la Memoria.
    expect(await avisar("2028-03-18")).toEqual([]);
    expect(await avisar("2028-03-19")).toEqual([]);
    expect(resumen(await avisar("2028-03-20"))).toEqual([["belgrano", "LIC-1", null]]);
    expect(resumen(await avisar("2028-03-23"))).toEqual([["belgrano", "LIC-1", null]]);
    expect(await avisar("2028-03-24")).toEqual([]);
    expect(resumen(await avisar("2028-03-27"))).toEqual([["belgrano", "LIC-1", null]]);
  });

  it("REQ-STC-002: correr la tarea de nuevo el mismo día no duplica, tampoco con varias corridas a la vez", async () => {
    await crear();
    const corridas = await Promise.all(Array.from({ length: 4 }, () => avisar("2028-03-17")));
    expect(corridas.flat()).toHaveLength(1);
    expect(await avisar("2028-03-17")).toEqual([]);
    expect(await cuantos("stc.avisos_de_linea")).toBe(1);
    expect(await cuantos("eventos.outbox", "tipo = 'stc.licencia-vencida'")).toBe(1);
    expect(await cuantos("auditoria.registro", "recurso like 'stc.aviso-de-linea/%'")).toBe(1);
  });

  it("REQ-STC-002: el aviso, la auditoría y el evento se guardan en la misma transacción", async () => {
    await crear();
    const [emitido] = await avisar("2028-03-17");
    const avisoId = emitido?.datos.avisoId as string;
    const { rows } = await entorno.base.pool.query(
      `select a.xmin::text = r.xmin::text and a.xmin::text = o.xmin::text as juntos, r.actor, r.accion,
              r.despues, o.datos, a.conservar_hasta::text as conservar_hasta
         from stc.avisos_de_linea a
         join auditoria.registro r on r.recurso = 'stc.aviso-de-linea/' || a.id
         join eventos.outbox o on o.datos->>'avisoId' = a.id
        where a.id = $1`,
      [avisoId],
    );
    expect(rows).toEqual([
      {
        juntos: true,
        actor: "sistema:stc.avisos-de-licencia",
        accion: "crear",
        despues: emitido?.datos,
        datos: emitido?.datos,
        conservar_hasta: "2087-02-28",
      },
    ]);
  });

  it("REQ-STC-002: si el evento no se puede publicar, no queda el aviso y la próxima corrida lo emite", async () => {
    await crear();
    await entorno.base.pool.query(`
      create function public.rechazar_evento() returns trigger language plpgsql as $$
        begin raise exception 'outbox caído'; end $$;
      create trigger caido before insert on eventos.outbox for each row
        when (new.tipo = 'stc.licencia-vencida') execute function public.rechazar_evento()`);
    await expect(avisar("2028-03-17")).rejects.toThrow("outbox caído");
    expect(await cuantos("stc.avisos_de_linea")).toBe(0);
    expect(await cuantos("auditoria.registro", "recurso like 'stc.aviso-de-linea/%'")).toBe(0);
    await entorno.base.pool.query("drop trigger caido on eventos.outbox");
    expect(await avisar("2028-03-17")).toHaveLength(1);
  });

  it("REQ-STC-002: deja de avisar cuando rige la renovación, no cuando se carga", async () => {
    const { id } = await crear();
    await renovar(id, "2028-03-21");
    expect(await avisar("2028-03-20")).toHaveLength(1);
    expect(await avisar("2028-03-21")).toEqual([]);
  });

  it("REQ-STC-002: deja de avisar cuando rige un sistema nuevo con su contrato", async () => {
    await crear();
    await crear({
      tipo: "alternativo",
      nombre: "Otro sistema",
      instrumento: { tipo: "contrato", referencia: "C-1", vigenteDesde: "2028-03-21", venceEl: "2033-03-20" },
      rigeDesde: "2028-03-21",
    });
    expect(await avisar("2028-03-20")).toHaveLength(1);
    expect(await avisar("2028-03-21")).toEqual([]);
  });

  it("REQ-STC-002: cada empresa y cada línea tienen su aviso, también fuera de la concesión", async () => {
    await crear();
    await crear({ linea: "urquiza" });
    await crear({}, USUARIOS.otraEmpresa);
    const avisos = await avisar("2028-03-17");
    expect(avisos.map((a) => [a.datos.empresaId, a.datos.linea])).toEqual([
      ["concesionaria", "belgrano"],
      ["concesionaria", "urquiza"],
      ["otra-concesionaria", "belgrano"],
    ]);
  });
});

describe("línea con el simulador o sin sistema", () => {
  it("REQ-STC-002: desde 30 y desde 7 días antes de la TdP avisa cada línea de la concesión, una vez por umbral", async () => {
    await crear();
    const { id } = await crear(simulador("san-martin"));
    expect(await avisar("2027-01-28", CON_TDP)).toEqual([]);
    const a30 = await avisar("2027-01-29", CON_TDP);
    const comunes = {
      avisoId: expect.stringMatching(/^avs_/),
      empresaId: "concesionaria",
      tomaDePosesion: "2027-03-01",
      venceEl: "2027-02-28",
      umbralDias: 30,
      restanteDias: 30,
    };
    expect(a30).toEqual([
      { tipo: "linea-sin-sistema", datos: { ...comunes, linea: "san-martin", motivo: "simulador", sistemaId: id } },
      { tipo: "linea-sin-sistema", datos: { ...comunes, linea: "urquiza", motivo: "sin-sistema", sistemaId: null } },
    ]);
    // Entre un umbral y el otro no repite; el domingo 21 de febrero, a 7 días, sale el segundo.
    expect(await avisar("2027-02-20", CON_TDP)).toEqual([]);
    expect(resumen(await avisar("2027-02-21", CON_TDP))).toEqual([
      ["san-martin", "simulador", 7],
      ["urquiza", "sin-sistema", 7],
    ]);
    expect(await avisar("2027-02-28", CON_TDP)).toEqual([]);

    const { rows } = await entorno.base.pool.query(
      `select a.linea, a.conservar_hasta::text as conservar_hasta, o.tipo
         from stc.avisos_de_linea a
         join auditoria.registro r on r.recurso = 'stc.aviso-de-linea/' || a.id and r.xmin::text = a.xmin::text
         join eventos.outbox o on o.datos->>'avisoId' = a.id and o.xmin::text = a.xmin::text
        where a.umbral_dias = 30 order by a.linea`,
    );
    expect(rows).toEqual([
      { linea: "san-martin", conservar_hasta: "2087-02-28", tipo: "stc.linea-sin-sistema" },
      // Sin sistema no hay de dónde tomar la fecha: se conserva sin límite.
      { linea: "urquiza", conservar_hasta: null, tipo: "stc.linea-sin-sistema" },
    ]);
  });

  it("REQ-STC-002: desde la TdP avisa una vez por día hábil hasta que rige un sistema real; con dos corridas a la vez no duplica", async () => {
    const soloUrquiza = { ...CON_TDP, lineas: ["urquiza"] };
    const corridas = await Promise.all([avisar("2027-03-01", soloUrquiza), avisar("2027-03-01", soloUrquiza)]);
    expect(corridas.flat().map((a) => a.datos)).toEqual([
      expect.objectContaining({ motivo: "sin-sistema", umbralDias: null, restanteDias: -1 }),
    ]);
    expect(await avisar("2027-03-06", soloUrquiza)).toEqual([]);
    expect(await avisar("2027-03-08", soloUrquiza)).toHaveLength(1);
    // Miércoles 24 de marzo: feriado.
    expect(await avisar("2027-03-24", soloUrquiza)).toEqual([]);
    await crear({ linea: "urquiza", rigeDesde: "2027-03-30" });
    expect(await avisar("2027-03-29", soloUrquiza)).toHaveLength(1);
    expect(await avisar("2027-03-30", soloUrquiza)).toEqual([]);
  });

  it("REQ-STC-002: con dos corridas a la vez, cada umbral sale una sola vez; si la TdP cambia, vuelve a avisar", async () => {
    const soloUrquiza = { ...CON_TDP, lineas: ["urquiza", "urquiza"] };
    const corridas = await Promise.all([avisar("2027-02-25", soloUrquiza), avisar("2027-02-25", soloUrquiza)]);
    expect(
      corridas
        .flat()
        .map((a) => a.tipo === "linea-sin-sistema" && a.datos.umbralDias)
        .sort(),
    ).toEqual([30, 7]);
    const postergada = { ...soloUrquiza, tomaDePosesion: "2027-03-15" };
    expect(resumen(await avisar("2027-02-25", postergada))).toEqual([["urquiza", "sin-sistema", 30]]);
  });

  it("REQ-STC-002: un sistema ya cargado que rige desde la TdP resuelve la línea antes de esa fecha", async () => {
    await crear(simulador("urquiza"));
    await crear({ linea: "urquiza", rigeDesde: "2027-03-01" });
    expect(await avisar("2027-02-25", { ...CON_TDP, lineas: ["urquiza"] })).toEqual([]);
  });
});

describe("línea con una licencia que todavía no empezó", () => {
  it("REQ-STC-002: avisa antes y después de la TdP, y queda resuelta el día que la licencia empieza", async () => {
    const concesion = { ...CON_TDP, lineas: ["belgrano"] };
    const { id } = await crear({
      instrumento: { tipo: "licencia", referencia: "LIC-9", vigenteDesde: "2027-03-04", venceEl: "2031-12-31" },
    });
    const listado = async (hoy: string) => {
      entorno.dependencias.reloj = { ahora: () => el(hoy) };
      const respuesta = await pedir(USUARIOS.concesionario, "GET", AVISOS);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      const { avisos } = respuesta.json() as { avisos: Record<string, unknown>[] };
      return avisos.map((a) => [a.tipo, a.motivo, a.umbralDias, a.avisadoEl, a.sinResolver]);
    };

    const [a30, ...otros] = await avisar("2027-01-29", concesion);
    expect(otros).toEqual([]);
    expect(a30).toEqual({
      tipo: "linea-sin-sistema",
      datos: {
        avisoId: expect.stringMatching(/^avs_/),
        empresaId: "concesionaria",
        linea: "belgrano",
        motivo: "instrumento-no-vigente",
        sistemaId: id,
        tomaDePosesion: "2027-03-01",
        venceEl: "2027-02-28",
        umbralDias: 30,
        restanteDias: 30,
      },
    });
    expect(await listado("2027-01-29")).toEqual([
      ["linea-sin-sistema", "instrumento-no-vigente", 30, "2027-01-29", true],
    ]);
    expect(resumen(await avisar("2027-02-21", concesion))).toEqual([["belgrano", "instrumento-no-vigente", 7]]);
    const corridas = await Promise.all([avisar("2027-03-01", concesion), avisar("2027-03-01", concesion)]);
    expect(resumen(corridas.flat())).toEqual([["belgrano", "instrumento-no-vigente", null]]);
    expect(await avisar("2027-03-03", concesion)).toHaveLength(1);
    expect((await listado("2027-03-03")).map((a) => a.at(-1))).toEqual([true, true, true, true]);

    expect(await avisar("2027-03-04", concesion)).toEqual([]);
    expect((await listado("2027-03-04")).map((a) => a.at(-1))).toEqual([false, false, false, false]);
  });
});

describe("tarea programada con los datos de la concesión", () => {
  it("REQ-STC-002: cuenta los días hábiles con el calendario que recibe y, sin uno, con el administrativo", async () => {
    // Lunes 8 de marzo de 2027.
    const concesion = { ...CON_TDP, lineas: ["urquiza"], reloj: { ahora: () => el("2027-03-08") } };
    const conAsueto = calendarioAdministrativo([
      { anio: 2027, inhabilesAdministrativos: [{ fecha: "2027-03-08", nombre: "Asueto administrativo" }] },
    ]);
    const correr = async (configuracion: Parameters<typeof crearTareasDeStc>[0]) => {
      for (const tarea of crearTareasDeStc(configuracion)) {
        await tarea.manejar({
          trabajoId: "t-1",
          db: entorno.db as unknown as Kysely<object>,
          senal: new AbortController().signal,
        });
      }
      return cuantos("stc.avisos_de_linea");
    };
    expect(await correr({ ...concesion, calendario: conAsueto })).toBe(0);
    expect(await correr(concesion)).toBe(1);
  });

  it("REQ-STC-002: emite los tres avisos con la hora del sistema y una segunda corrida no suma ninguno", async () => {
    const hoy = fechaCivilAR(new Date());
    const dentroDe = (dias: number) =>
      new Date(Date.parse(`${hoy}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
    await crear({
      rigeDesde: dentroDe(-300),
      instrumento: {
        tipo: "licencia",
        referencia: "LIC-HOY",
        vigenteDesde: dentroDe(-300),
        venceEl: dentroDe(60),
      },
    });
    // Que hoy sea o no día hábil no cambia el resultado: los dos avisos son por umbral.
    const [tarea] = crearTareasDeStc({ ...SIN_TDP, lineas: ["belgrano", "urquiza"], tomaDePosesion: dentroDe(20) });
    const correr = () =>
      tarea?.manejar({
        trabajoId: "t-1",
        db: entorno.db as unknown as Kysely<object>,
        senal: new AbortController().signal,
      });
    const publicados = async () =>
      (await entorno.base.pool.query("select tipo, datos->>'linea' as linea from eventos.outbox order by seq")).rows
        .filter(({ tipo }) => tipo !== "stc.sistema-conectado-registrado")
        .map(({ tipo, linea }) => [tipo, linea]);
    await correr();
    const esperados = [
      ["stc.licencia-por-vencer", "belgrano"],
      ["stc.linea-sin-sistema", "urquiza"],
    ];
    expect(await publicados()).toEqual(esperados);
    await correr();
    expect(await publicados()).toEqual(esperados);
  });
});

describe("listado de los avisos de la empresa", () => {
  type Aviso = {
    id: string;
    tipo: string;
    linea: string;
    empresaId: string;
    sinResolver: boolean;
    avisadoEl: string;
    umbralDias: number | null;
  };

  /** El listado leído el día `hoy`. */
  async function listar(hoy: string, usuario: Usuario = USUARIOS.concesionario, consulta = "") {
    entorno.dependencias.reloj = { ahora: () => el(hoy) };
    const respuesta = await pedir(usuario, "GET", `${AVISOS}${consulta}`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    return respuesta.json() as { avisos: Aviso[]; siguiente: string | null };
  }

  it("REQ-STC-002: solo el concesionario los lee: 403 para el operador, el subcontratista y la CNRT, 401 sin token", async () => {
    for (const usuario of [USUARIOS.operador, USUARIOS.subcontratista, USUARIOS.cnrt]) {
      expect((await pedir(usuario, "GET", AVISOS)).statusCode, usuario.id).toBe(403);
    }
    expect((await pedir(null, "GET", AVISOS)).statusCode).toBe(401);
    expect(await listar("2028-03-20")).toEqual({ avisos: [], siguiente: null });
  });

  it("REQ-STC-002: cada empresa ve solo los suyos, y un usuario de una línea, solo los de su línea", async () => {
    await crear();
    await crear({ linea: "urquiza" });
    await crear({}, USUARIOS.otraEmpresa);
    await avisar("2028-03-17");
    const lineas = async (usuario: Usuario) =>
      (await listar("2028-03-17", usuario)).avisos.map((a) => `${a.empresaId}/${a.linea}`).sort();
    // El concesionario tiene el alcance abierto a todas las empresas: igual ve solo los de la suya.
    expect(await lineas(USUARIOS.concesionario)).toEqual(["concesionaria/belgrano", "concesionaria/urquiza"]);
    expect(await lineas(USUARIOS.deBelgrano)).toEqual(["concesionaria/belgrano"]);
    expect(await lineas(USUARIOS.otraEmpresa)).toEqual(["otra-concesionaria/belgrano"]);
  });

  it("REQ-STC-002: los que siguen sin resolver van primero, el más nuevo antes, y se pagina sin repetir ni saltear", async () => {
    const { id } = await crear();
    const concesion = { ...CON_TDP, lineas: ["belgrano", "urquiza"] };
    await avisar("2027-01-29", concesion);
    await avisar("2027-03-01", concesion);
    await avisar("2027-03-02", concesion);
    // Urquiza se resuelve el 3 de marzo; Belgrano vence un año después y sigue vencida.
    await crear({
      linea: "urquiza",
      instrumento: { tipo: "licencia", referencia: "LIC-U", vigenteDesde: "2027-01-01", venceEl: "2031-12-31" },
      rigeDesde: "2027-03-03",
    });
    await avisar("2028-03-17", concesion);
    await avisar("2028-03-20", concesion);

    const { avisos } = await listar("2028-03-21");
    expect(avisos.map((a) => [a.sinResolver, a.tipo, a.linea, a.avisadoEl])).toEqual([
      [true, "licencia-vencida", "belgrano", "2028-03-20"],
      [true, "licencia-vencida", "belgrano", "2028-03-17"],
      [false, "linea-sin-sistema", "urquiza", "2027-03-02"],
      [false, "linea-sin-sistema", "urquiza", "2027-03-01"],
      [false, "linea-sin-sistema", "urquiza", "2027-01-29"],
    ]);
    expect(avisos[0]).toEqual({
      id: expect.stringMatching(/^avs_/),
      tipo: "licencia-vencida",
      empresaId: "concesionaria",
      linea: "belgrano",
      sinResolver: true,
      motivo: null,
      sistemaId: id,
      referencia: "LIC-1",
      venceEl: "2028-03-16",
      restanteDias: -5,
      umbralDias: null,
      avisadoEl: "2028-03-20",
    });
    expect(avisos[4]).toMatchObject({
      motivo: "sin-sistema",
      sistemaId: null,
      referencia: null,
      venceEl: "2027-02-28",
      umbralDias: 30,
    });

    const porPaginas: Aviso[] = [];
    let siguiente: string | null = null;
    do {
      const pagina = await listar(
        "2028-03-21",
        USUARIOS.concesionario,
        `?limite=2${siguiente ? `&despuesDe=${siguiente}` : ""}`,
      );
      expect(pagina.avisos.length).toBeLessThanOrEqual(2);
      porPaginas.push(...pagina.avisos);
      siguiente = pagina.siguiente;
    } while (siguiente);
    expect(porPaginas).toEqual(avisos);
  });

  it("REQ-STC-002: el aviso a 90 días también sale, y se resuelve al cargar una renovación que empieza al vencer", async () => {
    const { id } = await crear();
    await avisarVencimientosDeLicencias(entorno.db, el("2028-01-10"));
    const [aviso] = (await listar("2028-01-10")).avisos;
    expect(aviso).toMatchObject({
      id: expect.stringMatching(/^avl_/),
      tipo: "licencia-por-vencer",
      sinResolver: true,
      referencia: "LIC-1",
      restanteDias: 66,
      umbralDias: 90,
    });
    // Vencida sin renovar, el de 90 días también sigue sin resolver.
    expect((await listar("2028-03-20")).avisos.map((a) => a.sinResolver)).toEqual([true]);
    await renovar(id, "2028-03-17");
    expect((await listar("2028-01-10")).avisos.map((a) => a.sinResolver)).toEqual([false]);
    // Cuando vence la renovación, el aviso de la licencia anterior sigue resuelto.
    expect((await listar("2030-04-01")).avisos.map((a) => a.sinResolver)).toEqual([false]);
  });

  it("REQ-STC-002: antes de la TdP sigue sin resolver hasta que se carga un sistema para ese día; volver al simulador no reabre los viejos", async () => {
    const concesion = { ...CON_TDP, lineas: ["urquiza"] };
    await crear(simulador("urquiza"));
    await avisar("2027-01-29", concesion);
    const estados = async (hoy: string) => (await listar(hoy)).avisos.map((a) => a.sinResolver);
    expect(await estados("2027-02-01")).toEqual([true]);
    expect(await estados("2027-03-05")).toEqual([true]);
    await crear({ linea: "urquiza", rigeDesde: "2027-03-01" });
    expect(await estados("2027-02-01")).toEqual([false]);
    await crear(simulador("urquiza", "2027-06-01"));
    await avisar("2027-06-01", concesion);
    expect((await listar("2027-06-02")).avisos.map((a) => [a.avisadoEl, a.sinResolver])).toEqual([
      ["2027-06-01", true],
      ["2027-01-29", false],
    ]);
  });

  it("REQ-STC-002: si la TdP se posterga, los avisos de la anterior dejan de estar sin resolver y mandan los de la nueva", async () => {
    await crear(simulador("urquiza"));
    await avisar("2027-01-29", { ...CON_TDP, lineas: ["urquiza"] });
    const estados = async (hoy: string) => (await listar(hoy)).avisos.map((a) => [a.avisadoEl, a.sinResolver]);
    entorno.dependencias.tomaDePosesion = CON_TDP.tomaDePosesion;
    expect(await estados("2027-03-20")).toEqual([["2027-01-29", true]]);
    entorno.dependencias.tomaDePosesion = "2027-06-01";
    expect(await estados("2027-03-20")).toEqual([["2027-01-29", false]]);
    await avisar("2027-05-03", { ...CON_TDP, lineas: ["urquiza"], tomaDePosesion: "2027-06-01" });
    expect(await estados("2027-05-03")).toEqual([
      ["2027-05-03", true],
      ["2027-01-29", false],
    ]);
  });

  it("un cursor inventado y un límite fuera de rango dan 400", async () => {
    const inventado = Buffer.from("1|2028-02-30|avs_x").toString("base64url");
    for (const cursor of ["cualquiera", inventado, "", "%00"]) {
      const respuesta = await pedir(USUARIOS.concesionario, "GET", `${AVISOS}?despuesDe=${cursor}`);
      expect(respuesta.statusCode, cursor).toBe(400);
      expect(respuesta.json()).toMatchObject({ codigo: "cursor-invalido" });
    }
    expect((await pedir(USUARIOS.concesionario, "GET", `${AVISOS}?limite=201`)).statusCode).toBe(400);
  });

  it("la ruta publica en OpenAPI su respuesta y sus errores", () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: object }>>;
    };
    expect(Object.keys(documento.paths[AVISOS]?.get?.responses ?? {})).toEqual(["200", "400", "401", "403"]);
  });
});
