// REQ-ACC-020 (contrato 7.2.6.1 a 7.2.6.3; técnico 5.6.1 a 5.6.4): las condiciones de cada operador, por las rutas, con dos
// operadores, atendidas como `crm_app` y con los archivos en el almacén real.
import { sql } from "@crm/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, TAMANO_MAXIMO_DE_ARCHIVO, USUARIOS } from "../entorno.test-utils.ts";
import { archivo, ayudas, CONDICIONES, evidencia, MOTIVO, pdf, RESPONSABLE } from "../fiscalizacion.test-utils.ts";
import { crearTareasDeAcceso } from "../worker.ts";

const {
  concesionarioA,
  concesionarioB,
  concesionarioConReservados,
  operadorNorte,
  operadorSur,
  concesionarioDelOperador,
  subcontratista,
  cnrt,
} = USUARIOS;
/** Operador y concesionario de la concesionaria, con Belgrano en su alcance. */
const operadorDeLaConcesionaria = { ...concesionarioA, id: "u-op-conc", roles: ["operador" as const] };

let entorno: Entorno;
const { pedir, hacer, operador, acreditar, acreditarTodo, eventos, loQueSalio, guardado, conLaAuditoriaOcupada } =
  ayudas(() => entorno);

const aptitudDe = async (id: string, usuario: Parameters<typeof pedir>[0] = concesionarioA) => {
  const respuesta = await pedir(usuario, "GET", `/acceso/operadores/${id}/aptitud`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
};
const publicadas = async (id: string) =>
  (await eventos("acceso.operador.aptitud")).filter((datos) => datos.operadorId === id);
const correrLaTarea = async () => {
  const [tarea] = crearTareasDeAcceso({ concesion: entorno.dependencias.concesion, reloj: entorno.reloj });
  await tarea?.manejar({ db: entorno.db as never, senal: new AbortController().signal, trabajoId: "t" });
};
/** Lo que el log anotó como error desde esa línea: quién y qué evidencia, sin nada más de ella. */
const erroresDelLog = (desde: number) =>
  entorno.log.slice(desde).flatMap((linea) => {
    const { level, usuario, evidencia: cual, msg } = JSON.parse(linea);
    return level >= 50 ? [{ usuario, evidencia: cual, msg }] : [];
  });

const HOY = "2026-06-10T15:00:00-03:00";
let norte: string;
let sur: string;

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: "crm-pruebas-acceso-operadores" });
}, 60_000);
// Cada test con sus operadores: la base no se vacía, porque nada de esto se borra.
beforeEach(() => entorno.reloj.fijar(HOY));
afterAll(() => entorno?.cerrar());

describe("las seis condiciones", () => {
  it("REQ-ACC-020: sin evidencia no es apto; con las seis aceptadas y vigentes sí, y se publica con el motivo", async () => {
    norte = await operador("cargas-norte");
    sur = await operador("cargas-sur");
    const vacio = await aptitudDe(norte);
    expect(vacio).toMatchObject({ apto: false, desde: null, operadorEmpresaId: "cargas-norte" });
    expect(vacio.faltas).toEqual(CONDICIONES.map((condicion) => ({ condicion, causa: "sin-evidencia" })));

    await acreditarTodo(norte);

    const completo = await aptitudDe(norte);
    expect(completo).toMatchObject({ apto: true, faltas: [], desde: "2026-06-10T18:00:00.000Z" });
    expect(completo.condiciones).toHaveLength(6);
    expect(completo.condiciones[0]).toMatchObject({
      condicion: "inscripcion-rnof",
      venceEl: "2027-06-10",
      responsable: RESPONSABLE,
      causa: null,
      porVencer: false,
    });
    const cambios = await publicadas(norte);
    expect(cambios).toHaveLength(6);
    expect(cambios[0]).toMatchObject({
      apto: false,
      motivo: expect.stringContaining("material-rodante: sin-evidencia"),
    });
    expect(cambios.at(-1)).toEqual({
      operadorId: norte,
      empresaId: "concesionaria",
      operadorEmpresaId: "cargas-norte",
      linea: "belgrano",
      numero: 6,
      apto: true,
      desde: "2026-06-10T18:00:00.000Z",
      detectadaEn: "2026-06-10T18:00:00.000Z",
      motivo: null,
      faltas: [],
    });
    // El otro operador sigue sin nada: lo de uno no toca al otro.
    expect((await aptitudDe(sur)).apto).toBe(false);
    expect(await publicadas(sur)).toEqual([]);
  });

  it("REQ-ACC-020: una evidencia presentada no cuenta hasta que se acepta, y una rechazada no cuenta", async () => {
    const recurso = `/acceso/operadores/${sur}`;
    const presentada = await hacer(operadorSur, `${recurso}/evidencias`, evidencia("inscripcion-rnof"));
    expect(presentada).toMatchObject({
      estado: "presentada",
      empresaId: "cargas-sur",
      operadorEmpresaId: "cargas-sur",
    });
    expect((await aptitudDe(sur)).faltas).toHaveLength(6);
    const sinMotivo = await pedir(concesionarioA, "POST", `/acceso/evidencias/${presentada.id}/resolucion`, {
      resultado: "rechazada",
    });
    expect(sinMotivo.statusCode, sinMotivo.body).toBe(422);
    const rechazada = await hacer(concesionarioA, `/acceso/evidencias/${presentada.id}/resolucion`, {
      resultado: "rechazada",
      motivo: MOTIVO,
    });
    expect(rechazada).toMatchObject({ estado: "rechazada", resolucion: { por: "usuario:u-conc-a", motivo: MOTIVO } });
    expect((await aptitudDe(sur)).faltas).toHaveLength(6);
    const otraVez = await pedir(concesionarioA, "POST", `/acceso/evidencias/${presentada.id}/resolucion`, {
      resultado: "aceptada",
    });
    expect(otraVez.statusCode, otraVez.body).toBe(409);
  });

  it("REQ-ACC-020: revocar pasa a «no apto» en el acto; volver exige evidencia presentada después", async () => {
    const recurso = `/acceso/operadores/${norte}`;
    const antes = (await publicadas(norte)).length;
    const vieja = await hacer(operadorNorte, `${recurso}/evidencias`, evidencia("personal-habilitado"));
    const vigente = (await aptitudDe(norte)).condiciones.find(
      (c: { condicion: string }) => c.condicion === "personal-habilitado",
    ).evidenciaId;
    entorno.reloj.fijar("2026-06-11T10:00:00-03:00");
    await hacer(concesionarioA, `/acceso/evidencias/${vigente}/revocacion`, { motivo: MOTIVO });

    expect(await aptitudDe(norte)).toMatchObject({
      apto: false,
      desde: "2026-06-11T13:00:00.000Z",
      faltas: [{ condicion: "personal-habilitado", causa: "revocada" }],
    });
    const cambios = (await publicadas(norte)).slice(antes);
    expect(cambios).toMatchObject([{ apto: false, motivo: "personal-habilitado: revocada" }]);

    // La que ya estaba presentada no sirve: no es evidencia nueva.
    const conLaVieja = await pedir(concesionarioA, "POST", `/acceso/evidencias/${vieja.id}/resolucion`, {
      resultado: "aceptada",
    });
    expect(conLaVieja.statusCode, conLaVieja.body).toBe(409);
    expect((await aptitudDe(norte)).apto).toBe(false);

    entorno.reloj.fijar("2026-06-12T10:00:00-03:00");
    await acreditar(recurso, "personal-habilitado");
    expect(await aptitudDe(norte)).toMatchObject({ apto: true, desde: "2026-06-12T13:00:00.000Z" });
  });

  it("REQ-ACC-020: el alta sin confirmar de la concesionaria como operador no es apta, y no resuelve quien presentó", async () => {
    const propia = await operador("concesionaria", "urquiza");
    const url = `/acceso/operadores/${propia}`;
    const { id } = await hacer(concesionarioA, `${url}/evidencias`, evidencia("inscripcion-rnof"));
    const misma = await pedir(concesionarioA, "POST", `/acceso/evidencias/${id}/resolucion`, { resultado: "aceptada" });
    expect(misma.statusCode, misma.body).toBe(403);
    await hacer(concesionarioB, `/acceso/evidencias/${id}/resolucion`, { resultado: "aceptada" });
    expect((await aptitudDe(propia)).faltas).toContainEqual({ condicion: "alta-del-operador", causa: "sin-confirmar" });
  });
});

describe("vencimientos", () => {
  it("REQ-ACC-020: 30 días antes avisa una sola vez por operador y condición; al vencer pasa a «no apto»", async () => {
    const id = await operador("cargas-norte", "urquiza");
    await acreditarTodo(id, { venceEl: "2026-12-31" });
    await acreditar(`/acceso/operadores/${id}`, "inscripcion-rnof", { venceEl: "2026-07-20" });
    // Vale la que vence más tarde: la de julio no molesta.
    const avisos = async () =>
      (await eventos("acceso.condicion-por-vencer")).filter((datos) => datos.operadorId === id);

    entorno.reloj.fijar("2026-11-30T00:05:00-03:00");
    await correrLaTarea();
    expect(await avisos()).toEqual([]);

    entorno.reloj.fijar("2026-12-01T00:05:00-03:00");
    await correrLaTarea();
    await correrLaTarea();
    const enviados = await avisos();
    expect(enviados.map((a) => a.condicion).sort()).toEqual([...CONDICIONES].sort());
    expect(enviados[0]).toMatchObject({ venceEl: "2026-12-31", operadorEmpresaId: "cargas-norte", linea: "urquiza" });
    entorno.reloj.fijar("2026-12-15T00:05:00-03:00");
    await correrLaTarea();
    expect(await avisos()).toHaveLength(6);

    // El último día todavía vale.
    entorno.reloj.fijar("2026-12-31T23:05:00-03:00");
    await correrLaTarea();
    expect((await publicadas(id)).at(-1)).toMatchObject({ apto: true });
    entorno.reloj.fijar("2027-01-01T00:05:00-03:00");
    // Se calcula al leer: no espera a la tarea.
    expect(await aptitudDe(id)).toMatchObject({ apto: false, desde: "2027-01-01T03:00:00.000Z" });
    const antes = (await publicadas(id)).length;
    await correrLaTarea();
    await correrLaTarea();
    const nuevas = (await publicadas(id)).slice(antes);
    expect(nuevas).toMatchObject([
      { apto: false, desde: "2027-01-01T03:00:00.000Z", detectadaEn: "2027-01-01T03:05:00.000Z" },
    ]);
    expect(nuevas[0]?.faltas).toEqual(CONDICIONES.map((condicion) => ({ condicion, causa: "vencida" })));
  });

  it("REQ-ACC-020: con una condición ya avisada, avisa solo la que se suma, y dos corridas a la vez no repiten", async () => {
    const id = await operador("cargas-avisos");
    const recurso = `/acceso/operadores/${id}`;
    await acreditar(recurso, "inscripcion-rnof", { venceEl: "2026-06-20" });
    await acreditar(recurso, "material-rodante", { venceEl: "2026-07-15" });
    const avisadas = async () =>
      (await eventos("acceso.condicion-por-vencer")).filter((a) => a.operadorId === id).map((a) => a.condicion);
    await correrLaTarea();
    expect(await avisadas()).toEqual(["inscripcion-rnof"]);
    entorno.reloj.fijar("2026-06-16T00:05:00-03:00");
    await Promise.all([correrLaTarea(), correrLaTarea()]);
    expect(await avisadas()).toEqual(["inscripcion-rnof", "material-rodante"]);
  });

  it("REQ-ACC-020: la falla de un operador no corta los demás, y la corrida siguiente termina lo que faltó", async () => {
    entorno.reloj.fijar("2027-08-01T00:05:00-03:00");
    const uno = await operador("cargas-uno");
    const otro = await operador("cargas-otro");
    await sql`
      create function acceso.fallar_uno() returns trigger language plpgsql as $$
      begin if new.operador_id = ${sql.lit(uno)} then raise exception 'falla de prueba'; end if; return new; end $$`.execute(
      entorno.dbDuena,
    );
    await sql`create trigger fallar_uno before insert on acceso.aptitudes
      for each row execute function acceso.fallar_uno()`.execute(entorno.dbDuena);
    try {
      await expect(correrLaTarea()).rejects.toThrow(/No se pudo fiscalizar a 1 de \d+ operadores/);
    } finally {
      await sql`drop trigger fallar_uno on acceso.aptitudes`.execute(entorno.dbDuena);
    }
    expect(await publicadas(uno)).toEqual([]);
    expect(await publicadas(otro)).toMatchObject([{ apto: false }]);
    await correrLaTarea();
    expect(await publicadas(uno)).toMatchObject([{ apto: false }]);
    expect(await publicadas(otro)).toHaveLength(1);
  });
});

describe("otras acreditaciones (técnico 5.6.4)", () => {
  it("REQ-ACC-020: la que configura el concesionario se exige desde su fecha, y al retirarla deja de exigirse", async () => {
    const id = await operador("cargas-extra");
    await acreditarTodo(id);
    const nueva = { codigo: "plan-de-emergencias", descripcion: "Plan de emergencias aprobado" };
    const hoy = await pedir(concesionarioA, "POST", "/acceso/acreditaciones", {
      ...nueva,
      exigibleDesde: "2026-06-10",
    });
    expect(hoy.statusCode, hoy.body).toBe(422);
    const acreditacion = await hacer(concesionarioA, "/acceso/acreditaciones", {
      ...nueva,
      exigibleDesde: "2026-06-20",
    });
    expect((await aptitudDe(id)).apto).toBe(true);
    entorno.reloj.fijar("2026-06-20T08:00:00-03:00");
    expect((await aptitudDe(id)).faltas).toEqual([{ condicion: "plan-de-emergencias", causa: "sin-evidencia" }]);
    await acreditar(`/acceso/operadores/${id}`, "plan-de-emergencias");
    expect((await aptitudDe(id)).apto).toBe(true);

    await hacer(concesionarioA, `/acceso/acreditaciones/${acreditacion.id}/retiro`, { motivo: "Ya lo cubre el RO" });
    expect((await aptitudDe(id)).condiciones).toHaveLength(6);
    const repetida = await pedir(concesionarioA, "POST", "/acceso/acreditaciones", {
      ...nueva,
      exigibleDesde: "2026-07-20",
    });
    expect(repetida.statusCode, repetida.body).toBe(409);
    const deLasSeis = await pedir(concesionarioA, "POST", "/acceso/acreditaciones", {
      ...nueva,
      codigo: "inscripcion-rnof",
      exigibleDesde: "2026-07-20",
    });
    expect(deLasSeis.statusCode, deLasSeis.body).toBe(422);
    expect((await pedir(operadorNorte, "GET", "/acceso/acreditaciones")).json().acreditaciones).toHaveLength(1);
  });
});

describe("quién hace qué (contrato 7.2.10.2)", () => {
  it("REQ-ACC-020: el operador solo adjunta lo suyo: aceptar, revocar y exigir responden 403 también sobre lo propio", async () => {
    const id = await operador("cargas-norte-2");
    const suyo = {
      ...operadorNorte,
      empresa: "cargas-norte-2",
      alcance: { ...operadorNorte.alcance, empresas: ["cargas-norte-2"] },
    };
    const presentada = await hacer(suyo, `/acceso/operadores/${id}/evidencias`, evidencia("inscripcion-rnof"));
    const antes = await guardado();
    const acciones: [string, object][] = [
      [`/acceso/evidencias/${presentada.id}/resolucion`, { resultado: "aceptada" }],
      [`/acceso/evidencias/${presentada.id}/revocacion`, { motivo: "x" }],
      ["/acceso/acreditaciones", { codigo: "otra", descripcion: "Otra", exigibleDesde: "2027-01-01" }],
    ];
    for (const [url, cuerpo] of acciones) {
      for (const quien of [suyo, operadorDeLaConcesionaria, concesionarioDelOperador, subcontratista, cnrt]) {
        const respuesta = await pedir(quien, "POST", url, cuerpo);
        expect(respuesta.statusCode, `${quien.id} ${url} ${respuesta.body}`).toBe(403);
      }
    }
    for (const quien of [subcontratista, cnrt, concesionarioDelOperador]) {
      const respuesta = await pedir(
        quien,
        "POST",
        `/acceso/operadores/${id}/evidencias`,
        evidencia("inscripcion-rnof"),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(403);
    }
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-ACC-020: lo de un operador no existe para otro: no sale en los listados y por id responde 404", async () => {
    const { id } = await hacer(operadorNorte, `/acceso/operadores/${norte}/evidencias`, evidencia("inscripcion-rnof"));
    const antes = await guardado();
    for (const [metodo, url, cuerpo] of [
      ["GET", `/acceso/operadores/${norte}/aptitud`],
      ["GET", `/acceso/evidencias/${id}`],
      ["POST", `/acceso/operadores/${norte}/evidencias`, evidencia("inscripcion-rnof")],
      ["POST", `/acceso/evidencias/${id}/resolucion`, { resultado: "aceptada" }],
      ["POST", `/acceso/evidencias/${id}/revocacion`, { motivo: "x" }],
    ] as const) {
      const respuesta = await pedir(operadorSur, metodo, url, cuerpo);
      expect(respuesta.statusCode, `${metodo} ${url} ${respuesta.body}`).toBe(404);
    }
    expect(await guardado()).toEqual(antes);
    const vistas = (await pedir(operadorSur, "GET", "/acceso/evidencias")).json().evidencias;
    expect(new Set(vistas.map((e: { operadorEmpresaId: string }) => e.operadorEmpresaId))).toEqual(
      new Set(["cargas-sur"]),
    );
    const filtradas = await pedir(operadorSur, "GET", `/acceso/evidencias?operadorId=${norte}`);
    expect(filtradas.json().evidencias).toEqual([]);
    // Norte solo tiene Belgrano en su alcance: lo suyo de Urquiza tampoco.
    const lineas = (await pedir(operadorNorte, "GET", "/acceso/evidencias?limite=200")).json().evidencias;
    expect(new Set(lineas.map((e: { linea: string }) => e.linea))).toEqual(new Set(["belgrano"]));
  });

  it("REQ-ACC-020: las empresas salen del usuario y del operador registrado, nunca del cuerpo", async () => {
    const cuerpo = { ...evidencia("inscripcion-rnof"), empresaId: "cargas-sur", operadorEmpresaId: "cargas-sur" };
    const creada = await hacer(concesionarioA, `/acceso/operadores/${norte}/evidencias`, cuerpo);
    expect(creada).toMatchObject({ empresaId: "concesionaria", operadorEmpresaId: "cargas-norte", linea: "belgrano" });
  });

  it("REQ-ACC-020: listar de a páginas da cada evidencia una sola vez, por estado", async () => {
    const url = `/acceso/evidencias?operadorId=${norte}&estado=aceptada`;
    const todas = (await pedir(concesionarioA, "GET", `${url}&limite=200`)).json().evidencias;
    const ids: string[] = [];
    let siguiente: string | null = "";
    while (siguiente !== null) {
      const proxima: string = `${url}&limite=2${siguiente && `&despuesDe=${siguiente}`}`;
      const pagina: { evidencias: { id: string }[]; siguiente: string | null } = (
        await pedir(concesionarioA, "GET", proxima)
      ).json();
      ids.push(...pagina.evidencias.map((e) => e.id));
      siguiente = pagina.siguiente;
    }
    expect(ids).toEqual(todas.map((e: { id: string }) => e.id));
    expect(todas.every((e: { estado: string }) => e.estado === "aceptada")).toBe(true);
  });
});

describe("el archivo de la evidencia (ADR 0002; Ley 25.326)", () => {
  it("REQ-ACC-020: lo que no cumple responde 422 antes de anotar o subir nada", async () => {
    const antes = await guardado();
    const subidas = entorno.subidas.length;
    for (const [cambios, campo] of [
      [{ condicion: "otra-cosa" }, "condicion"],
      [{ venceEl: null }, "venceEl"],
      [{ venceEl: "2026-06-09" }, "venceEl"],
      [{ venceEl: "2026-02-30" }, "venceEl"],
      [{ responsable: "  " }, "responsable"],
    ] as const) {
      const respuesta = await pedir(
        concesionarioA,
        "POST",
        `/acceso/operadores/${norte}/evidencias`,
        evidencia("inscripcion-rnof", cambios),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([campo]);
    }
    const grande = new Uint8Array(TAMANO_MAXIMO_DE_ARCHIVO + 1);
    grande.set(pdf());
    for (const malo of [
      archivo(new TextEncoder().encode("<html></html>")),
      archivo(pdf(), "text/html"),
      archivo(grande),
    ]) {
      const respuesta = await pedir(
        concesionarioA,
        "POST",
        `/acceso/operadores/${norte}/evidencias`,
        evidencia("inscripcion-rnof", { archivo: malo }),
      );
      expect([413, 415, 422], respuesta.body).toContain(respuesta.statusCode);
    }
    expect(await guardado()).toEqual(antes);
    expect(entorno.subidas).toHaveLength(subidas);
  });

  it("REQ-ACC-020: con la auditoría ocupada, 503 sin evidencia; la clave quedó anotada y el reintento no sube otra copia", async () => {
    const antes = await guardado();
    const subidas = entorno.subidas.length;
    const cuerpo = evidencia("seguro-de-responsabilidad-civil");
    const url = `/acceso/operadores/${norte}/evidencias`;
    const ocupada = await conLaAuditoriaOcupada(() => pedir(operadorNorte, "POST", url, cuerpo));
    expect(ocupada.statusCode, ocupada.body).toBe(503);
    expect(ocupada.headers["retry-after"]).toBe("2");
    expect(await guardado()).toEqual({ ...antes, cargas: (antes.cargas ?? 0) + 1 });
    const { rows } = await sql<{ id: string; clave: string }>`
      select id, clave from acceso.cargas_de_evidencias order by registrado_en desc, id desc limit 50`.execute(
      entorno.dbDuena,
    );
    const anotada = rows.find((r) => r.clave === entorno.subidas.at(-1));
    expect(anotada).toBeDefined();

    const creada = await hacer(operadorNorte, url, cuerpo);
    expect(creada.id).toBe(anotada?.id);
    expect(entorno.subidas).toHaveLength(subidas + 1);
    expect((await guardado()).cargas).toBe((antes.cargas ?? 0) + 1);

    const resolver = () =>
      pedir(concesionarioA, "POST", `/acceso/evidencias/${creada.id}/resolucion`, { resultado: "aceptada" });
    const previo = await guardado();
    expect((await conLaAuditoriaOcupada(resolver)).statusCode).toBe(503);
    expect(await guardado()).toEqual(previo);
    expect((await resolver()).statusCode).toBe(200);
  }, 30_000);

  it("REQ-ACC-020: si el almacén falla, queda la clave anotada y no hay evidencia", async () => {
    const antes = await guardado();
    const { almacen } = entorno.dependencias;
    if (!almacen) throw new Error("sin almacén");
    const { subir } = almacen;
    almacen.subir = () => Promise.reject(new Error("almacén caído"));
    try {
      const url = `/acceso/operadores/${norte}/evidencias`;
      expect((await pedir(operadorNorte, "POST", url, evidencia("inscripcion-rnof"))).statusCode).toBe(500);
    } finally {
      almacen.subir = subir;
    }
    expect(await guardado()).toEqual({ ...antes, cargas: (antes.cargas ?? 0) + 1 });
  });

  it("REQ-ACC-020: el operador baja lo que cargó su empresa; lo de otra es 404; la CNRT y el concesionario sin el rol, 403; todo se audita", async () => {
    const contenido = pdf();
    const { id } = await hacer(
      operadorNorte,
      `/acceso/operadores/${norte}/evidencias`,
      evidencia("personal-habilitado", { archivo: archivo(contenido) }),
    );
    const url = `/acceso/evidencias/${id}/archivo`;
    const antes = (await guardado()).registros ?? 0;
    const respuesta = await pedir(operadorNorte, "GET", url);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.headers["cache-control"]).toBe("no-store");
    expect(new Uint8Array(await (await fetch(respuesta.json().url)).arrayBuffer())).toEqual(contenido);
    expect((await guardado()).registros).toBe(antes + 1);

    for (const [quien, estado] of [
      [operadorSur, 404],
      [subcontratista, 404],
      [cnrt, 403],
      [concesionarioA, 403],
      // Tener el rol no alcanza: por esta ruta no dice para qué lo quiere.
      [concesionarioConReservados, 403],
      [concesionarioDelOperador, 403],
    ] as const) {
      const previos = (await guardado()).registros ?? 0;
      const rechazo = await pedir(quien, "GET", url);
      expect(rechazo.statusCode, `${quien.id} ${rechazo.body}`).toBe(estado);
      expect((await guardado()).registros, quien.id).toBe(previos + 1);
    }

    // Lo que cargó el concesionario sobre este operador no lo cargó su empresa.
    const ajena = await hacer(
      concesionarioA,
      `/acceso/operadores/${norte}/evidencias`,
      evidencia("personal-habilitado"),
    );
    expect((await pedir(operadorNorte, "GET", `/acceso/evidencias/${ajena.id}/archivo`)).statusCode).toBe(404);

    const desde = entorno.log.length;
    const ocupada = await conLaAuditoriaOcupada(() => pedir(operadorSur, "GET", url));
    expect(ocupada.statusCode, ocupada.body).toBe(503);
    expect(erroresDelLog(desde)).toEqual([
      { usuario: "u-op-sur", evidencia: id, msg: "No se pudo auditar un intento rechazado de ver una evidencia" },
    ]);
  }, 30_000);

  it("REQ-ACC-020: el concesionario baja el archivo solo con el rol de datos reservados y un motivo, que queda guardado y no sale en la auditoría", async () => {
    // Después de la revocación de más arriba: una anterior no se podría aceptar.
    entorno.reloj.fijar("2026-06-20T10:00:00-03:00");
    const contenido = pdf();
    const { id } = await hacer(
      operadorNorte,
      `/acceso/operadores/${norte}/evidencias`,
      evidencia("personal-habilitado", { archivo: archivo(contenido) }),
    );
    const url = `/acceso/evidencias/${id}/archivo/lecturas`;
    const motivo = "Controlar la licencia de Ramiro Reservado antes de aceptarla";
    const previos = await guardado();
    for (const quien of [concesionarioA, operadorNorte, operadorSur, subcontratista, cnrt]) {
      const respuesta = await pedir(quien, "POST", url, { motivo });
      expect(respuesta.statusCode, `${quien.id} ${respuesta.body}`).toBe(403);
    }
    for (const vacio of ["", "   ", "x".repeat(501)]) {
      const respuesta = await pedir(concesionarioConReservados, "POST", url, { motivo: vacio });
      expect(respuesta.statusCode, respuesta.body).toBe(422);
      expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["motivo"]);
    }
    expect((await pedir(concesionarioConReservados, "POST", url, {})).statusCode).toBe(400);
    expect(await guardado()).toEqual(previos);
    // El rol no amplía el alcance.
    const soloUrquiza = {
      ...concesionarioConReservados,
      id: "u-conc-urquiza",
      alcance: { ...concesionarioConReservados.alcance, lineas: ["urquiza"] },
    };
    expect((await pedir(soloUrquiza, "POST", url, { motivo })).statusCode).toBe(404);
    const deOtraEmpresa = { ...concesionarioConReservados, id: "u-otro", empresa: "cargas-norte" };
    expect((await pedir(deOtraEmpresa, "POST", url, { motivo })).statusCode).toBe(403);

    const antes = (await guardado()).registros ?? 0;
    const respuesta = await pedir(concesionarioConReservados, "POST", url, { motivo: `  ${motivo} ` });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.headers["cache-control"]).toBe("no-store");
    expect(new Uint8Array(await (await fetch(respuesta.json().url)).arrayBuffer())).toEqual(contenido);
    expect((await guardado()).registros).toBe(antes + 1);
    const { rows } = await sql<{ actor: string; despues: Record<string, unknown>; texto: string }>`
      select r.actor, r.despues, t.texto from auditoria.registro r
        join acceso.textos_de_la_auditoria t on t.id = r.despues->'textosGuardados'->0->>'id'
       where r.recurso = ${`acceso.evidencia/${id}`} and r.accion = 'leer-archivo'`.execute(entorno.dbDuena);
    expect(rows).toMatchObject([
      { actor: "usuario:u-conc-r", texto: motivo, despues: { evidenciaId: id, motivo: "[reservado]" } },
    ]);
    expect(await loQueSalio()).not.toContain("Ramiro");

    // Quien la acepta puede verla antes: el mismo usuario, con los dos roles.
    await hacer(concesionarioConReservados, `/acceso/evidencias/${id}/resolucion`, { resultado: "aceptada" });

    const desde = entorno.log.length;
    const ocupada = await conLaAuditoriaOcupada(() => pedir(concesionarioConReservados, "POST", url, { motivo }));
    expect(ocupada.statusCode, ocupada.body).toBe(503);
    expect(erroresDelLog(desde)).toEqual([
      { usuario: "u-conc-r", evidencia: id, msg: "No se pudo auditar el pedido de una evidencia: no se mostró" },
    ]);
  }, 30_000);

  it("REQ-ACC-020: ni el responsable, ni los motivos, ni la huella salen en la auditoría, los eventos, el log o los errores", async () => {
    const { rows } = await sql<{ dato: string }>`
      select huella as dato from acceso.cargas_de_evidencias union all select sal from acceso.cargas_de_evidencias`.execute(
      entorno.dbDuena,
    );
    expect(rows.length).toBeGreaterThan(20);
    const salio = await loQueSalio();
    expect(salio).toContain("acceso.evidencia/");
    for (const dato of [RESPONSABLE, "Marta", MOTIVO, "Julio", ...rows.map((r) => r.dato)]) {
      expect(salio).not.toContain(dato);
    }
    const error = await pedir(
      concesionarioA,
      "POST",
      `/acceso/operadores/${norte}/evidencias`,
      evidencia("inscripcion-rnof", { venceEl: "ayer" }),
    );
    expect(error.statusCode).toBe(422);
    expect(error.body).not.toContain("Marta");
  });

  it("REQ-ACC-020: sin el almacén configurado responde 503 y no anota nada", async () => {
    const antes = await guardado();
    const { almacen } = entorno.dependencias;
    delete entorno.dependencias.almacen;
    try {
      const respuesta = await pedir(
        operadorNorte,
        "POST",
        `/acceso/operadores/${norte}/evidencias`,
        evidencia("inscripcion-rnof"),
      );
      expect(respuesta.statusCode, respuesta.body).toBe(503);
      expect(respuesta.json().codigo).toBe("almacen-no-configurado");
    } finally {
      entorno.dependencias.almacen = almacen;
    }
    expect(await guardado()).toEqual(antes);
  });
});
