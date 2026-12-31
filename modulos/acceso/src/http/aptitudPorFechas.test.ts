// Desde cuándo un operador no es apto y cuándo se supo (REQ-ACC-020; contrato 7.2.6.1; anexo IV 5.2: la multa es por circular
// incumpliendo), por las rutas y con la tarea del worker, atendidas como `crm_app`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { ayudas, evidencia, MOTIVO } from "../fiscalizacion.test-utils.ts";
import { crearSuscriptoresDeAcceso, crearTareasDeAcceso } from "../worker.ts";

const { concesionarioA, concesionarioB } = USUARIOS;
const HOY = "2026-06-10T15:00:00-03:00";

let entorno: Entorno;
const { pedir, hacer, operador, acreditar, acreditarTodo, eventos, guardado } = ayudas(() => entorno);

const aptitudDe = async (id: string) => (await pedir(concesionarioA, "GET", `/acceso/operadores/${id}/aptitud`)).json();
/** Lo publicado de un operador desde el evento `n`, en orden, solo con lo que se mira acá. */
const publicadas = async (id: string, n = 0) =>
  (await eventos("acceso.operador.aptitud"))
    .filter((datos) => datos.operadorId === id)
    .slice(n)
    .map(({ numero, apto, desde, detectadaEn, motivo }) => ({ numero, apto, desde, detectadaEn, motivo }));
const correrLaTarea = async () => {
  const [tarea] = crearTareasDeAcceso({ concesion: entorno.dependencias.concesion, reloj: entorno.reloj });
  await tarea?.manejar({ db: entorno.db as never, senal: new AbortController().signal, trabajoId: "t" });
};
/** Un operador apto con todo hasta el 10 de junio de 2027, salvo lo que se pida; seis eventos publicados. */
const apto = async (empresa: string, vencimientos: Record<string, string> = {}) => {
  const id = await operador(empresa);
  const ids = await acreditarTodo(id);
  for (const [condicion, venceEl] of Object.entries(vencimientos)) {
    // La de acreditarTodo vence más tarde: se revoca, y se acredita de nuevo con la fecha pedida.
    entorno.reloj.fijar("2026-06-10T15:10:00-03:00");
    await hacer(concesionarioA, `/acceso/evidencias/${ids[condicion]}/revocacion`, { motivo: MOTIVO });
    entorno.reloj.fijar("2026-06-10T15:20:00-03:00");
    ids[condicion] = await acreditar(`/acceso/operadores/${id}`, condicion, { venceEl });
  }
  expect((await aptitudDe(id)).apto).toBe(true);
  return { id, ids, n: (await publicadas(id)).length };
};

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: "crm-pruebas-acceso-fechas" });
}, 60_000);
beforeEach(() => entorno.reloj.fijar(HOY));
afterAll(() => entorno?.cerrar());

describe("la aptitud mira la fecha", () => {
  it("REQ-ACC-020: vencida hoy es no apto hoy, con su fecha, aunque la tarea no haya corrido", async () => {
    const { id, n } = await apto("fecha-hoy", { "personal-habilitado": "2026-06-20" });
    entorno.reloj.fijar("2026-06-20T23:59:59-03:00");
    expect(await aptitudDe(id)).toMatchObject({ apto: true });
    entorno.reloj.fijar("2026-06-21T00:00:00-03:00");
    expect(await aptitudDe(id)).toMatchObject({
      apto: false,
      desde: "2026-06-21T03:00:00.000Z",
      faltas: [{ condicion: "personal-habilitado", causa: "vencida" }],
    });
    // No corrió nada: lo contesta la consulta sola.
    expect(await publicadas(id, n)).toEqual([]);
  });
});

describe("desde cuándo y cuándo se detectó", () => {
  it("REQ-ACC-020: `desde` es el inicio del día siguiente al vencimiento y la detección va aparte; correr de nuevo no repite", async () => {
    const { id, n } = await apto("fecha-tarde", { "personal-habilitado": "2026-06-20" });
    entorno.reloj.fijar("2026-06-24T09:30:00-03:00");
    await correrLaTarea();
    await correrLaTarea();
    expect(await publicadas(id, n)).toEqual([
      {
        numero: n + 1,
        apto: false,
        desde: "2026-06-21T03:00:00.000Z",
        detectadaEn: "2026-06-24T12:30:00.000Z",
        motivo: "personal-habilitado: vencida",
      },
    ]);
  });

  it("REQ-ACC-020: dos vencimientos en días distintos detectados juntos salen en orden, como si se hubieran detectado cada día", async () => {
    const { id, n } = await apto("fecha-dos", {
      "personal-habilitado": "2026-06-22",
      "inscripcion-rnof": "2026-06-20",
    });
    entorno.reloj.fijar("2026-06-25T09:30:00-03:00");
    await Promise.all([correrLaTarea(), correrLaTarea()]);
    const comun = { apto: false, desde: "2026-06-21T03:00:00.000Z", detectadaEn: "2026-06-25T12:30:00.000Z" };
    expect(await publicadas(id, n)).toEqual([
      { ...comun, numero: n + 1, motivo: "inscripcion-rnof: vencida" },
      { ...comun, numero: n + 2, motivo: "inscripcion-rnof: vencida; personal-habilitado: vencida" },
    ]);
    expect(await aptitudDe(id)).toMatchObject({ apto: false, desde: comun.desde });
  });

  it("REQ-ACC-020: a quien le falta una acreditación nueva deja de ser apto el día en que empezó a exigirse", async () => {
    const { id, n } = await apto("fecha-acreditacion");
    const { id: acreditacion } = await hacer(concesionarioA, "/acceso/acreditaciones", {
      codigo: "plan-nuevo",
      descripcion: "Plan nuevo",
      exigibleDesde: "2026-06-15",
    });
    entorno.reloj.fijar("2026-06-18T09:00:00-03:00");
    expect(await aptitudDe(id)).toMatchObject({ apto: false, desde: "2026-06-15T03:00:00.000Z" });
    // Retirarla antes de que corra la tarea no borra los días en que se exigió, y vuelve a ser apto en el acto.
    await hacer(concesionarioA, `/acceso/acreditaciones/${acreditacion}/retiro`, { motivo: "La reemplaza otra" });
    expect(await publicadas(id, n)).toEqual([
      {
        numero: n + 1,
        apto: false,
        desde: "2026-06-15T03:00:00.000Z",
        detectadaEn: "2026-06-18T12:00:00.000Z",
        motivo: "plan-nuevo: sin-evidencia",
      },
      {
        numero: n + 2,
        apto: true,
        desde: "2026-06-18T12:00:00.000Z",
        detectadaEn: "2026-06-18T12:00:00.000Z",
        motivo: null,
      },
    ]);
  });

  it("REQ-ACC-020: retirar una acreditación mientras se resuelven evidencias de varios operadores no los traba", async () => {
    const { id: acreditacion } = await hacer(concesionarioA, "/acceso/acreditaciones", {
      codigo: "plan-a-la-vez",
      descripcion: "Plan",
      exigibleDesde: "2026-06-15",
    });
    const operadores = [await apto("a-la-vez-1"), await apto("a-la-vez-2"), await apto("a-la-vez-3")];
    entorno.reloj.fijar("2026-06-18T09:00:00-03:00");
    const presentadas = [];
    for (const { id } of operadores) {
      const url = `/acceso/operadores/${id}/evidencias`;
      presentadas.push((await hacer(concesionarioA, url, evidencia("material-rodante"))).id);
    }
    const respuestas = await Promise.all([
      ...presentadas.map((id) =>
        pedir(concesionarioB, "POST", `/acceso/evidencias/${id}/resolucion`, { resultado: "aceptada" }),
      ),
      pedir(concesionarioA, "POST", `/acceso/acreditaciones/${acreditacion}/retiro`, { motivo: "Ya no" }),
    ]);
    expect(respuestas.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    for (const { id, n } of operadores) {
      expect((await publicadas(id, n)).map((a) => [a.numero, a.apto, a.desde])).toEqual([
        [n + 1, false, "2026-06-15T03:00:00.000Z"],
        [n + 2, true, "2026-06-18T12:00:00.000Z"],
      ]);
    }
  });

  it("REQ-ACC-020: el que nunca fue apto no lo es desde que se registró", async () => {
    const id = await operador("fecha-nunca");
    entorno.reloj.fijar("2026-06-13T09:00:00-03:00");
    await correrLaTarea();
    expect(await publicadas(id)).toMatchObject([
      { numero: 1, apto: false, desde: "2026-06-10T18:00:00.000Z", detectadaEn: "2026-06-13T12:00:00.000Z" },
    ]);
  });
});

describe("un período sin aptitud no se pierde si algo cambia antes de que corra la tarea", () => {
  const vencida = (n: number, detectadaEn: string) => ({
    numero: n + 1,
    apto: false,
    desde: "2026-06-21T03:00:00.000Z",
    detectadaEn,
    motivo: "personal-habilitado: vencida",
  });

  it("REQ-ACC-020: al aceptar la renovación sale primero lo que había vencido y después el «apto»", async () => {
    const { id, n } = await apto("lapso-acepta", { "personal-habilitado": "2026-06-20" });
    entorno.reloj.fijar("2026-06-25T10:00:00-03:00");
    await acreditar(`/acceso/operadores/${id}`, "personal-habilitado");
    const ahora = "2026-06-25T13:00:00.000Z";
    expect(await publicadas(id, n)).toEqual([
      vencida(n, ahora),
      { numero: n + 2, apto: true, desde: ahora, detectadaEn: ahora, motivo: null },
    ]);
    await correrLaTarea();
    expect(await publicadas(id, n)).toHaveLength(2);
  });

  it("REQ-ACC-020: al rechazar o revocar otra evidencia también", async () => {
    const rechazo = await apto("lapso-rechaza", { "personal-habilitado": "2026-06-20" });
    const revocacion = await apto("lapso-revoca", { "personal-habilitado": "2026-06-20" });
    entorno.reloj.fijar("2026-06-25T10:00:00-03:00");
    const ahora = "2026-06-25T13:00:00.000Z";
    const { id } = await hacer(
      concesionarioA,
      `/acceso/operadores/${rechazo.id}/evidencias`,
      evidencia("inscripcion-rnof"),
    );
    await hacer(concesionarioA, `/acceso/evidencias/${id}/resolucion`, { resultado: "rechazada", motivo: MOTIVO });
    expect(await publicadas(rechazo.id, rechazo.n)).toEqual([vencida(rechazo.n, ahora)]);

    const url = `/acceso/evidencias/${revocacion.ids["inscripcion-rnof"]}/revocacion`;
    await hacer(concesionarioA, url, { motivo: MOTIVO });
    expect(await publicadas(revocacion.id, revocacion.n)).toEqual([
      vencida(revocacion.n, ahora),
      {
        ...vencida(revocacion.n, ahora),
        numero: revocacion.n + 2,
        motivo: "inscripcion-rnof: revocada; personal-habilitado: vencida",
      },
    ]);
  });

  it("REQ-ACC-020 y REQ-ACC-021: al llegar una verificación de STC de ese operador también", async () => {
    const { id, n } = await apto("lapso-stc", { "personal-habilitado": "2026-06-20" });
    entorno.reloj.fijar("2026-06-25T10:00:00-03:00");
    const [suscriptor] = crearSuscriptoresDeAcceso({
      concesion: entorno.dependencias.concesion,
      reloj: entorno.reloj,
    });
    await entorno.db.transaction().execute(async (trx) => {
      await suscriptor?.manejar(
        {
          id: "evt-lapso",
          tipo: "stc.terminal.compatibilidad",
          version: 1,
          datos: {
            operador: "lapso-stc",
            locomotora: "L-1",
            identificador: "T",
            version: "1",
            compatible: true,
            ultimaVerificacion: "2026-06-25T09:00:00-03:00",
          },
        } as never,
        trx as never,
      );
    });
    expect(await publicadas(id, n)).toEqual([vencida(n, "2026-06-25T13:00:00.000Z")]);
  });

  it("REQ-ACC-020: el alta de la concesionaria, al confirmarse, también, y cuenta en el acto", async () => {
    const id = await operador("concesionaria", "urquiza");
    const url = `/acceso/operadores/${id}`;
    const presentar = async (condicion: string, venceEl: string) => {
      const creada = await hacer(concesionarioA, `${url}/evidencias`, evidencia(condicion, { venceEl }));
      await hacer(concesionarioB, `/acceso/evidencias/${creada.id}/resolucion`, { resultado: "aceptada" });
    };
    await presentar("personal-habilitado", "2026-06-20");
    entorno.reloj.fijar("2026-06-25T10:00:00-03:00");
    const n = (await publicadas(id)).length;
    const confirmada = await pedir(concesionarioB, "POST", `${url}/confirmacion`);
    expect(confirmada.statusCode, confirmada.body).toBe(200);
    const nuevas = await publicadas(id, n);
    expect(nuevas.map((e) => [e.numero, e.apto, e.desde])).toEqual([
      [n + 1, false, "2026-06-10T18:00:00.000Z"],
      [n + 2, false, "2026-06-10T18:00:00.000Z"],
    ]);
    expect(nuevas[0]?.motivo).toContain("alta-del-operador: sin-confirmar");
    expect(nuevas[0]?.motivo).toContain("personal-habilitado: vencida");
    expect(nuevas[1]?.motivo).not.toContain("alta-del-operador");
  });

  it("REQ-ACC-020: si el cambio falla, lo que había vencido no queda a medias y lo registra la tarea", async () => {
    const { id, ids, n } = await apto("lapso-falla", { "personal-habilitado": "2026-06-20" });
    entorno.reloj.fijar("2026-06-25T10:00:00-03:00");
    const antes = await guardado();
    const otraVez = await pedir(concesionarioA, "POST", `/acceso/evidencias/${ids["personal-habilitado"]}/resolucion`, {
      resultado: "aceptada",
    });
    expect(otraVez.statusCode, otraVez.body).toBe(409);
    expect(await guardado()).toEqual(antes);
    entorno.reloj.fijar("2026-06-25T11:05:00-03:00");
    await correrLaTarea();
    expect(await publicadas(id, n)).toEqual([vencida(n, "2026-06-25T14:05:00.000Z")]);
  });
});
