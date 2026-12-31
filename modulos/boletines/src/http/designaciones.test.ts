// El registro de designaciones por ruta (REQ-BOL-001; ADR 0012 punto 2), con `crm_app` y contra PostgreSQL real.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AHORA, designar, type Entorno, novedad, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RUTA = "/boletines/designaciones";
const { jefatura, controlA, controlB, deBelgrano, subcontratista, operador, concesionarioAjeno, mixto, cnrt } =
  USUARIOS;

let entorno: Entorno;
beforeAll(async () => {
  entorno = await prepararEntorno();
});
beforeEach(() => entorno.reloj.fijar(AHORA));
afterAll(() => entorno?.cerrar());

let n = 0;
/** Una persona distinta en cada test: así no se cruzan. */
const persona = () => `u-persona-${++n}`;
const pedido = (usuarioId: string, cambios: Record<string, unknown> = {}) => ({
  usuarioId,
  linea: "belgrano",
  funcion: "operador_de_control",
  vigenteDesde: "2027-03-01",
  ...cambios,
});
const crear = (usuarioId: string, cambios = {}, quien: typeof jefatura = jefatura) =>
  entorno.pedir(quien, "POST", RUTA, pedido(usuarioId, cambios));

describe("designar", () => {
  it.each(["operador_de_control", "funcionario_facultado", "agente_de_via_y_obras", "seguridad_operacional"])(
    "REQ-BOL-001: el concesionario designa a una persona como %s en una línea, con vigencia, auditoría y evento",
    async (funcion) => {
      const quien = persona();
      const r = await crear(quien, { funcion, vigenteHasta: "2027-12-31" });
      expect(r.estado, r.texto).toBe(201);
      expect(r.cuerpo).toEqual({
        id: expect.stringMatching(/^dsg_/),
        empresaId: "concesionaria",
        linea: "belgrano",
        funcion,
        usuarioId: quien,
        vigenteDesde: "2027-03-01",
        vigenteHasta: "2027-12-31",
        revocadaEn: null,
        designadoPor: "usuario:u-jefatura",
        designadoEn: "2027-03-02T01:30:00.000Z",
        actualizadaPor: "usuario:u-jefatura",
        actualizadaEn: "2027-03-02T01:30:00.000Z",
        version: 1,
        vigente: true,
      });
      expect((await entorno.pedir(controlA, "GET", `${RUTA}/${r.cuerpo.id}`)).cuerpo).toEqual(r.cuerpo);
      const { vigente: _calculado, ...guardada } = r.cuerpo;
      expect(await entorno.auditoria(`boletines.designacion/${r.cuerpo.id}`)).toEqual([
        {
          accion: "crear",
          actor: "usuario:u-jefatura",
          antes: null,
          // Ley 25.326, art. 4: la auditoría no se corrige y se exporta entera. El recurso dice qué designación es.
          despues: { ...guardada, usuarioId: "[reservado]" },
        },
      ]);
      expect((await entorno.eventos("boletines.designacion.creada")).at(-1)).toEqual({
        datos: {
          designacionId: r.cuerpo.id,
          empresaId: "concesionaria",
          linea: "belgrano",
          funcion,
          usuarioId: quien,
          vigenteDesde: "2027-03-01",
          vigenteHasta: "2027-12-31",
          revocadaEn: null,
          version: 1,
        },
        // Ley 25.326: identifica a una persona, así que no sale de los handlers internos.
        reservados: ["usuarioId"],
        externo: false,
      });
    },
  );

  it.each([
    ["una función que no existe", { funcion: "maquinista" }, 400],
    ["una línea que no existe", { linea: "roca" }, 404],
    ["una fecha que no existe", { vigenteDesde: "2027-02-30" }, 422],
    ["un comienzo anterior a hoy", { vigenteDesde: "2027-02-28" }, 422],
    ["un fin anterior al comienzo", { vigenteDesde: "2027-05-02", vigenteHasta: "2027-05-01" }, 422],
    ["una persona con espacios", { usuarioId: "Ana Prueba" }, 400],
  ])("REQ-BOL-001: rechaza %s", async (_, cambios, estado) => {
    const antes = await entorno.guardado();
    // Con Belgrano solo a cargo, una línea que no existe es una línea fuera del alcance.
    const r = await crear(persona(), cambios, deBelgrano as typeof jefatura);
    expect(r.estado, r.texto).toBe(estado);
    expect(await entorno.guardado()).toEqual(antes);
  });
});

describe("los cuerpos no convierten tipos", () => {
  it.each([
    ["usuarioId", 7],
    ["usuarioId", true],
    ["usuarioId", null],
    ["usuarioId", ["u-otra"]],
    ["linea", null],
    ["linea", ["belgrano"]],
    ["funcion", false],
    ["funcion", ["operador_de_control"]],
    ["vigenteDesde", null],
    ["vigenteDesde", ["2027-03-01"]],
    // Un fin en blanco no es «sin fin»: eso lo dice un nulo, que sí vale.
    ["vigenteHasta", ""],
    ["vigenteHasta", false],
    ["vigenteHasta", 0],
    ["vigenteHasta", ["2027-12-31"]],
  ])("REQ-BOL-001: al designar, %s %j es 400 y no guarda nada", async (campo, valor) => {
    const antes = await entorno.guardado();
    const r = await crear(persona(), { [campo]: valor });
    expect(r.estado, r.texto).toBe(400);
    expect(await entorno.guardado()).toEqual(antes);
    expect((await crear(persona(), { vigenteHasta: null })).cuerpo.vigenteHasta).toBeNull();
  });

  it.each([
    ["version", null],
    ["version", false],
    ["version", true],
    ["version", [1]],
    ["version", "1"],
    ["vigenteDesde", ["2027-03-01"]],
    ["vigenteHasta", ""],
    ["vigenteHasta", ["2027-12-31"]],
  ])("REQ-BOL-001: al cambiar la vigencia, %s %j es 400 y no cambia nada", async (campo, valor) => {
    const { id } = (await crear(persona(), { vigenteHasta: "2027-06-30" })).cuerpo;
    const antes = await entorno.guardado();
    const cambio = { version: 1, vigenteHasta: "2027-07-31" };
    const r = await entorno.pedir(jefatura, "PATCH", `${RUTA}/${id}`, { ...cambio, [campo]: valor });
    expect(r.estado, r.texto).toBe(400);
    expect(await entorno.guardado()).toEqual(antes);
    expect((await entorno.pedir(jefatura, "PATCH", `${RUTA}/${id}`, cambio)).estado).toBe(200);
  });

  it.each([[null], [false], [true], [[1]], ["1"]])(
    "REQ-BOL-001: al revocar, version %j es 400 y no revoca",
    async (version) => {
      const id = await designar(entorno, persona());
      const antes = await entorno.guardado();
      const r = await entorno.pedir(jefatura, "POST", `${RUTA}/${id}/revocacion`, { version });
      expect(r.estado, r.texto).toBe(400);
      expect(await entorno.guardado()).toEqual(antes);
      expect((await entorno.pedir(jefatura, "GET", `${RUTA}/${id}`)).cuerpo.revocadaEn).toBeNull();
    },
  );
});

describe("solo el concesionario, y nunca lo propio (ADR 0012)", () => {
  const ajenos = [
    ["un operador", operador],
    ["un subcontratista", subcontratista],
    ["un concesionario de otra empresa", concesionarioAjeno],
    ["quien además es operador", mixto],
    ["la CNRT", cnrt],
  ] as const;

  it.each(ajenos)("REQ-BOL-001: %s recibe 403 al designar, cambiar la vigencia, revocar y leer", async (_, quien) => {
    const id = await designar(entorno, persona());
    const antes = await entorno.guardado();
    expect((await entorno.pedir(quien, "POST", RUTA, pedido(persona()))).estado).toBe(403);
    expect((await entorno.pedir(quien, "POST", RUTA, {})).estado).toBe(403);
    // Exista o no: no se entera de cuáles hay.
    for (const cual of [id, "dsg_00000000-0000-4000-8000-00000000dead"]) {
      const cambio = { version: 1, vigenteHasta: "2028-01-01" };
      expect((await entorno.pedir(quien, "PATCH", `${RUTA}/${cual}`, cambio)).estado).toBe(403);
      expect((await entorno.pedir(quien, "POST", `${RUTA}/${cual}/revocacion`, { version: 1 })).estado).toBe(403);
      expect((await entorno.pedir(quien, "GET", `${RUTA}/${cual}`)).estado).toBe(403);
    }
    expect((await entorno.pedir(quien, "GET", RUTA)).estado).toBe(403);
    expect(await entorno.guardado()).toEqual(antes);
  });

  it("REQ-BOL-001: la autodesignación es 403, también con el id en mayúsculas", async () => {
    const antes = await entorno.guardado();
    for (const id of [jefatura.id, jefatura.id.toUpperCase()]) {
      expect((await crear(id)).estado, id).toBe(403);
    }
    expect(await entorno.guardado()).toEqual(antes);
  });

  it("REQ-BOL-001: la autorrevocación y el cambio de la vigencia propia son 403; otra persona sí puede", async () => {
    const id = await designar(entorno, controlB.id, "san-martin");
    const antes = await entorno.guardado();
    const cambio = { version: 1, vigenteHasta: "2028-01-01" };
    expect((await entorno.pedir(controlB, "PATCH", `${RUTA}/${id}`, cambio)).estado).toBe(403);
    expect((await entorno.pedir(controlB, "POST", `${RUTA}/${id}/revocacion`, { version: 1 })).estado).toBe(403);
    expect(await entorno.guardado()).toEqual(antes);
    expect((await entorno.pedir(controlA, "PATCH", `${RUTA}/${id}`, cambio)).estado).toBe(200);
    expect((await entorno.pedir(controlA, "POST", `${RUTA}/${id}/revocacion`, { version: 2 })).estado).toBe(200);
  });

  it("REQ-BOL-001: una designación de una línea fuera del alcance es 404 y no aparece en el listado", async () => {
    const id = await designar(entorno, persona(), "urquiza");
    const cambio = { version: 1, vigenteHasta: "2028-01-01" };
    expect((await entorno.pedir(deBelgrano, "GET", `${RUTA}/${id}`)).estado).toBe(404);
    expect((await entorno.pedir(deBelgrano, "PATCH", `${RUTA}/${id}`, cambio)).estado).toBe(404);
    expect((await entorno.pedir(deBelgrano, "POST", `${RUTA}/${id}/revocacion`, { version: 1 })).estado).toBe(404);
    expect((await crear(persona(), { linea: "urquiza" }, deBelgrano as typeof jefatura)).estado).toBe(404);
    const { designaciones } = (await entorno.pedir(deBelgrano, "GET", RUTA)).cuerpo;
    expect(designaciones.every((d: { linea: string }) => d.linea === "belgrano")).toBe(true);
    const deUrquiza = (await entorno.pedir(jefatura, "GET", `${RUTA}?linea=urquiza`)).cuerpo.designaciones;
    expect(deUrquiza.map((d: { id: string }) => d.id)).toEqual([id]);
  });

  it("REQ-BOL-001: el listado no sigue desde una designación de una línea fuera del alcance", async () => {
    const enBelgrano = await designar(entorno, persona());
    const enUrquiza = await designar(entorno, persona(), "urquiza");
    const ultima = await designar(entorno, persona());
    const desde = async (quien: typeof deBelgrano | typeof jefatura, id: string) =>
      (await entorno.pedir(quien, "GET", `${RUTA}?despuesDe=${id}&limite=200`)).cuerpo.designaciones.map(
        (d: { id: string }) => d.id,
      );
    // Contesta igual que con un id que no existe, aunque antes de esa haya una de Belgrano.
    expect(await desde(deBelgrano, enUrquiza)).toEqual([]);
    expect((await desde(deBelgrano, ultima))[0]).toBe(enBelgrano);
    expect((await desde(jefatura, enUrquiza))[0]).toBe(enBelgrano);
  });
});

describe("cambiar la vigencia y revocar", () => {
  it("REQ-BOL-001: cada cambio sube la versión, queda auditado con lo anterior y se publica", async () => {
    const id = await designar(entorno, persona());
    const cambio = await entorno.pedir(controlA, "PATCH", `${RUTA}/${id}`, { version: 1, vigenteHasta: "2027-06-30" });
    expect(cambio.cuerpo).toMatchObject({
      vigenteHasta: "2027-06-30",
      version: 2,
      actualizadaPor: "usuario:u-control-a",
    });
    const revocada = await entorno.pedir(jefatura, "POST", `${RUTA}/${id}/revocacion`, { version: 2 });
    expect(revocada.cuerpo).toMatchObject({ revocadaEn: "2027-03-02T01:30:00.000Z", version: 3, vigente: false });
    expect((await entorno.auditoria(`boletines.designacion/${id}`)).slice(1)).toMatchObject([
      { accion: "cambiar-vigencia", antes: { vigenteHasta: null }, despues: { vigenteHasta: "2027-06-30" } },
      { accion: "revocar", antes: { revocadaEn: null, version: 2 }, despues: { version: 3 } },
    ]);
    expect((await entorno.eventos("boletines.designacion.vigencia-cambiada")).at(-1)?.datos).toMatchObject({
      designacionId: id,
      vigenteHasta: "2027-06-30",
      version: 2,
    });
    expect((await entorno.eventos("boletines.designacion.revocada")).at(-1)?.datos).toMatchObject({
      designacionId: id,
      revocadaEn: "2027-03-02T01:30:00.000Z",
      version: 3,
    });
    // Revocada, no cambia más.
    const despues = { version: 3, vigenteHasta: null };
    expect((await entorno.pedir(jefatura, "PATCH", `${RUTA}/${id}`, despues)).estado).toBe(409);
    expect((await entorno.pedir(jefatura, "POST", `${RUTA}/${id}/revocacion`, { version: 3 })).estado).toBe(409);
  });

  it("REQ-BOL-001: la auditoría no guarda en claro a la persona designada, ni en lo anterior ni en lo nuevo", async () => {
    const quien = persona();
    const id = await designar(entorno, quien);
    await entorno.pedir(controlA, "PATCH", `${RUTA}/${id}`, { version: 1, vigenteHasta: "2027-06-30" });
    await entorno.pedir(controlA, "POST", `${RUTA}/${id}/revocacion`, { version: 2 });
    const registros = await entorno.auditoria(`boletines.designacion/${id}`);
    const reservado = { usuarioId: "[reservado]" };
    expect(registros).toMatchObject([
      { antes: null, despues: reservado },
      { antes: reservado, despues: reservado },
      { antes: reservado, despues: reservado },
    ]);
    expect(JSON.stringify(registros)).not.toContain(quien);
  });

  it("REQ-BOL-001: con una versión vieja es 409, y de dos cambios a la vez entra uno", async () => {
    const id = await designar(entorno, persona());
    const respuestas = await Promise.all([
      entorno.pedir(jefatura, "PATCH", `${RUTA}/${id}`, { version: 1, vigenteHasta: "2027-06-30" }),
      entorno.pedir(controlA, "POST", `${RUTA}/${id}/revocacion`, { version: 1 }),
    ]);
    expect(respuestas.map((r) => r.estado).sort()).toEqual([200, 409]);
    expect((await entorno.auditoria(`boletines.designacion/${id}`)).length).toBe(2);
  });

  it("REQ-BOL-001: la vigencia que ya corrió no se reescribe", async () => {
    const id = await designar(entorno, persona());
    const patch = (cuerpo: object) => entorno.pedir(jefatura, "PATCH", `${RUTA}/${id}`, { version: 1, ...cuerpo });
    entorno.reloj.fijar("2027-04-10T12:00:00-03:00");
    expect((await patch({ vigenteDesde: "2027-04-20" })).estado).toBe(422);
    expect((await patch({ vigenteHasta: "2027-04-09" })).estado).toBe(422);
    expect((await patch({})).estado).toBe(422);
    expect((await patch({ vigenteHasta: "2027-04-10" })).estado).toBe(200);
    // Vencida, no revive: hace falta otra designación.
    entorno.reloj.fijar("2027-04-11T12:00:00-03:00");
    const tarde = await entorno.pedir(jefatura, "PATCH", `${RUTA}/${id}`, { version: 2, vigenteHasta: null });
    expect(tarde.estado).toBe(409);
  });

  it("REQ-BOL-001: dos designaciones simultáneas de la misma persona y función no se superponen: entra una", async () => {
    const quien = persona();
    const respuestas = await Promise.all([
      crear(quien),
      crear(quien, { vigenteDesde: "2027-04-01" }, controlA as typeof jefatura),
      crear(quien, { vigenteHasta: "2027-06-01" }),
    ]);
    expect(respuestas.map((r) => r.estado).sort()).toEqual([201, 409, 409]);
    expect(respuestas.find((r) => r.estado === 409)?.cuerpo.codigo).toBe("designacion-superpuesta");
    // Otra función, otra línea u otra persona no chocan.
    expect((await crear(quien, { funcion: "funcionario_facultado" })).estado).toBe(201);
    expect((await crear(quien, { linea: "urquiza" })).estado).toBe(201);
  });

  it("REQ-BOL-001: dos períodos seguidos sí, y estirar uno sobre el otro es 409", async () => {
    const quien = persona();
    const primera = await crear(quien, { vigenteHasta: "2027-03-31" });
    expect((await crear(quien, { vigenteDesde: "2027-04-01" })).estado).toBe(201);
    const url = `${RUTA}/${primera.cuerpo.id}`;
    const r = await entorno.pedir(jefatura, "PATCH", url, { version: 1, vigenteHasta: "2027-04-01" });
    expect(r.estado, r.texto).toBe(409);
  });

  it("REQ-BOL-001: con la auditoría ocupada contesta 503 y no queda nada", async () => {
    const id = await designar(entorno, persona());
    const antes = await entorno.guardado();
    const url = `${RUTA}/${id}`;
    const respuestas = [
      await entorno.conLaAuditoriaOcupada(() => crear(persona())),
      await entorno.conLaAuditoriaOcupada(() =>
        entorno.pedir(jefatura, "PATCH", url, { version: 1, vigenteHasta: "2027-06-30" }),
      ),
      await entorno.conLaAuditoriaOcupada(() => entorno.pedir(jefatura, "POST", `${url}/revocacion`, { version: 1 })),
    ];
    expect(respuestas.map((r) => [r.estado, r.cuerpo.codigo])).toEqual(Array(3).fill([503, "auditoria-ocupada"]));
    expect(await entorno.guardado()).toEqual(antes);
    expect((await entorno.pedir(jefatura, "GET", url)).cuerpo.version).toBe(1);
  }, 20_000);
});

describe("la designación se mira a la fecha del acto (hora argentina)", () => {
  const emitir = () => entorno.pedir(controlA, "POST", "/boletines/novedades", novedad());

  it("REQ-BOL-001: vale del primer al último día, y desde que se revoca no vale más", async () => {
    const r = await crear(controlA.id, { vigenteDesde: "2027-05-10", vigenteHasta: "2027-05-12" });
    const casos: [string, number][] = [
      ["2027-05-09T23:59:59-03:00", 403],
      ["2027-05-10T00:00:00-03:00", 201],
      ["2027-05-12T23:59:59-03:00", 201],
      ["2027-05-13T00:00:00-03:00", 403],
    ];
    for (const [instante, estado] of casos) {
      entorno.reloj.fijar(instante);
      expect((await emitir()).estado, instante).toBe(estado);
      const leida = await entorno.pedir(jefatura, "GET", `${RUTA}/${r.cuerpo.id}`);
      expect(leida.cuerpo.vigente, instante).toBe(estado === 201);
    }
    entorno.reloj.fijar("2027-05-11T10:00:00-03:00");
    await entorno.pedir(jefatura, "POST", `${RUTA}/${r.cuerpo.id}/revocacion`, { version: 1 });
    expect((await emitir()).estado).toBe(403);
  });

  it("REQ-BOL-001: el id con otras mayúsculas es la misma persona: emite, se encuentra, no se repite y no se toca sola", async () => {
    const enMayusculas = controlA.id.toUpperCase();
    const r = await crear(enMayusculas, { linea: "urquiza" });
    expect(r.estado, r.texto).toBe(201);
    const emitida = await entorno.pedir(controlA, "POST", "/boletines/novedades", novedad({ linea: "urquiza" }));
    expect(emitida.estado, emitida.texto).toBe(201);
    for (const id of [controlA.id, enMayusculas, "U-Control-A"]) {
      const url = `${RUTA}?linea=urquiza&usuarioId=${id}`;
      const { designaciones } = (await entorno.pedir(jefatura, "GET", url)).cuerpo;
      expect(
        designaciones.map((d: { id: string }) => d.id),
        id,
      ).toEqual([r.cuerpo.id]);
    }
    expect((await crear(controlA.id, { linea: "urquiza" })).estado).toBe(409);
    const revocar = (quien: typeof jefatura) =>
      entorno.pedir(quien, "POST", `${RUTA}/${r.cuerpo.id}/revocacion`, { version: 1 });
    expect((await revocar(controlA as typeof jefatura)).estado).toBe(403);
    expect((await revocar(jefatura)).estado).toBe(200);
    const despues = await entorno.pedir(controlA, "POST", "/boletines/novedades", novedad({ linea: "urquiza" }));
    expect(despues.estado).toBe(403);
  });
});
