// Los boletines de novedades por ruta (REQ-BOL-001; técnico 9.3.1 inc. 2; SO-001 IV.3.2.1), con la credencial de la API
// (`crm_app`, ADR 0011) y contra PostgreSQL real. La auditoría y el outbox se leen con la dueña.
import { sql } from "@crm/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AHORA, designar, type Entorno, novedad, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const RUTA = "/boletines/novedades";
const {
  jefatura,
  controlA,
  controlB,
  subcontratista,
  operador,
  concesionarioAjeno,
  mixto,
  cnrt,
  deBelgrano,
  delRamalC3,
} = USUARIOS;

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno();
  for (const linea of ["belgrano", "san-martin", "urquiza"]) {
    await designar(entorno, controlA.id, linea);
    await designar(entorno, controlB.id, linea);
  }
});
beforeEach(() => entorno.reloj.fijar(AHORA));
afterAll(() => entorno?.cerrar());

const numerosDe = async (linea: string) => {
  const { rows } = await sql<{ numero: number }>`
    select numero from boletines.boletines_de_novedades where linea = ${linea} order by numero`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.numero);
};
const hasta = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("emitir un boletín de novedades", () => {
  it("REQ-BOL-001: lleva número, fecha y hora, tipo, línea, ramal, km, texto y autor, y deja su auditoría y su evento", async () => {
    const texto = "Paso a nivel con la barrera baja";
    const r = await entorno.pedir(
      controlA,
      "POST",
      RUTA,
      novedad({ tipo: "alerta", km: 120.5004, texto: ` ${texto} ` }),
    );
    expect(r.estado, r.texto).toBe(201);
    expect(r.cabeceras.location).toBe(`${RUTA}/${r.cuerpo.id}`);
    const [ultimo] = (await numerosDe("belgrano")).slice(-1);
    expect(r.cuerpo).toEqual({
      id: expect.stringMatching(/^bno_/),
      numero: ultimo,
      tipo: "alerta",
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      km: 120.5,
      texto,
      autor: "usuario:u-control-a",
      emitidoEn: "2027-03-02T01:30:00.000Z",
      sucesoId: null,
      sucesoNumero: null,
    });
    expect((await entorno.pedir(controlB, "GET", `${RUTA}/${r.cuerpo.id}`)).cuerpo).toEqual(r.cuerpo);

    // Ley 25.326, art. 4: la cadena no se corrige, así que el texto escrito a mano no se copia.
    expect(await entorno.auditoria(`boletines.novedad/${r.cuerpo.id}`)).toEqual([
      { accion: "emitir", actor: "usuario:u-control-a", antes: null, despues: { ...r.cuerpo, texto: "[reservado]" } },
    ]);
    const evento = (await entorno.eventos("boletines.novedad.emitida")).at(-1);
    expect(evento).toEqual({
      datos: {
        boletinId: r.cuerpo.id,
        numero: ultimo,
        tipo: "alerta",
        empresaId: "concesionaria",
        linea: "belgrano",
        ramal: "c3",
        km: 120.5,
        emitidoEn: "2027-03-02T01:30:00.000Z",
        sucesoId: null,
      },
      reservados: [],
      externo: false,
    });
  });

  it("REQ-BOL-001: la empresa sale del usuario y el número de la serie, nunca del cuerpo", async () => {
    const r = await entorno.pedir(
      controlA,
      "POST",
      RUTA,
      novedad({ empresaId: "cargas-sur", numero: 900, autor: "x" }),
    );
    expect(r.estado, r.texto).toBe(201);
    expect(r.cuerpo).toMatchObject({ empresaId: "concesionaria", autor: "usuario:u-control-a" });
    expect(await numerosDe("belgrano")).toEqual(hasta(r.cuerpo.numero));
  });

  it("REQ-BOL-001: emisiones simultáneas de dos personas dan una serie sin huecos ni repetidos, y cada línea tiene la suya", async () => {
    const pedidos = Array.from({ length: 16 }, (_, i) =>
      entorno.pedir(
        i % 2 ? controlA : controlB,
        "POST",
        RUTA,
        novedad({ linea: i % 4 === 3 ? "urquiza" : "san-martin", ramal: "u1" }),
      ),
    );
    expect((await Promise.all(pedidos)).map((r) => r.estado)).toEqual(Array(16).fill(201));
    expect(await numerosDe("san-martin")).toEqual(hasta(12));
    expect(await numerosDe("urquiza")).toEqual(hasta(4));
  });

  it("REQ-BOL-001: si otra conexión tiene un número sin confirmar, la emisión espera; si aquella se revierte, no queda hueco", async () => {
    const antes = (await numerosDe("urquiza")).length;
    const otra = await entorno.base.poolApp.connect();
    try {
      await otra.query("begin");
      const { rows } = await otra.query(
        `insert into boletines.boletines_de_novedades (id, empresa_id, linea, ramal, km, tipo, texto, autor, emitido_en)
         values ('bno_00000000-0000-4000-8000-000000000001', 'concesionaria', 'urquiza', 'u1', 1, 'novedad', 'Texto',
           'usuario:u', now()) returning numero`,
      );
      expect(rows[0]?.numero).toBe(antes + 1);
      const enEspera = entorno.pedir(controlA, "POST", RUTA, novedad({ linea: "urquiza", ramal: "u1" }));
      await expect
        .poll(async () => {
          const { rows: esperando } = await entorno.base.pool.query(
            `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted
              and database = (select oid from pg_database where datname = current_database())`,
          );
          return esperando[0]?.n;
        })
        .toBe(1);
      await otra.query("rollback");
      const r = await enEspera;
      expect(r.estado, r.texto).toBe(201);
      expect(r.cuerpo.numero).toBe(antes + 1);
    } finally {
      otra.release();
    }
    expect(await numerosDe("urquiza")).toEqual(hasta(antes + 1));
  });

  it("REQ-BOL-001: si la numeración de la línea sigue tomada, contesta 503 con su espera y no guarda nada", async () => {
    const otra = await entorno.base.poolApp.connect();
    try {
      await otra.query("begin");
      await otra.query("select pg_advisory_xact_lock(hashtextextended('boletines.numeracion/belgrano', 0))");
      const antes = await entorno.guardado();
      const r = await entorno.pedir(controlA, "POST", RUTA, novedad());
      expect(r.estado, r.texto).toBe(503);
      expect(r.cuerpo.codigo).toBe("numeracion-ocupada");
      expect(r.cabeceras["retry-after"]).toBe("2");
      expect(await entorno.guardado()).toEqual(antes);
      // Otra línea no espera.
      expect((await entorno.pedir(controlA, "POST", RUTA, novedad({ linea: "urquiza" }))).estado).toBe(201);
    } finally {
      await otra.query("rollback");
      otra.release();
    }
  });

  it("REQ-BOL-001: con la auditoría ocupada contesta 503, no queda nada y el número no se pierde", async () => {
    const antes = await entorno.guardado();
    const serie = await numerosDe("belgrano");
    const r = await entorno.conLaAuditoriaOcupada(() => entorno.pedir(controlA, "POST", RUTA, novedad()));
    expect(r.estado, r.texto).toBe(503);
    expect(r.cuerpo.codigo).toBe("auditoria-ocupada");
    expect(await entorno.guardado()).toEqual(antes);
    const siguiente = await entorno.pedir(controlA, "POST", RUTA, novedad());
    expect(siguiente.cuerpo.numero).toBe(serie.length + 1);
  });

  it.each([
    ["un texto en blanco", { texto: " \n " }, 422],
    ["un km negativo", { km: -1 }, 400],
    // Lo que emite una persona es de la concesión; el incidente de un suceso, de donde haya sido.
    ["una línea que no es de la concesión", { linea: "roca" }, 400],
    ["un km que ningún ramal tiene", { km: 100_000 }, 400],
    ["un tipo que no existe", { tipo: "vía libre" }, 400],
    // Un boletín de incidente nace del suceso, con su vínculo: no se carga a mano.
    ["un incidente a mano", { tipo: "incidente" }, 400],
    ["un ramal que no es un código", { ramal: "Ramal C 3" }, 400],
    ["un carácter nulo", { texto: "a\u0000" }, 422],
    ["un surrogate suelto", { texto: "a\ud800" }, 422],
  ])("REQ-BOL-001: rechaza %s y no guarda nada", async (_, cambios, estado) => {
    const antes = await entorno.guardado();
    const r = await entorno.pedir(controlA, "POST", RUTA, novedad(cambios));
    expect(r.estado, r.texto).toBe(estado);
    expect(await entorno.guardado()).toEqual(antes);
  });

  // Sin esto, un km nulo quedaba emitido, auditado y publicado en el km 0, y un boletín no se corrige ni se borra.
  it.each([
    ["km", null],
    ["km", false],
    ["km", true],
    ["km", [5]],
    ["km", "5"],
    ["km", ""],
    ["texto", null],
    ["texto", false],
    ["texto", 5],
    ["texto", ["Un texto"]],
    ["ramal", null],
    ["ramal", true],
    ["ramal", 3],
    ["ramal", ["c3"]],
    ["linea", null],
    ["linea", false],
    ["linea", ["belgrano"]],
    ["tipo", null],
    ["tipo", ["novedad"]],
  ])("REQ-BOL-001: no convierte tipos: %s %j es 400, no emite ni consume número", async (campo, valor) => {
    const antes = await entorno.guardado();
    const serie = await numerosDe("belgrano");
    const r = await entorno.pedir(controlA, "POST", RUTA, novedad({ [campo]: valor }));
    expect(r.estado, r.texto).toBe(400);
    expect(await entorno.guardado()).toEqual(antes);
    const siguiente = await entorno.pedir(controlA, "POST", RUTA, novedad({ km: 0 }));
    expect(siguiente.cuerpo).toMatchObject({ numero: serie.length + 1, km: 0 });
  });

  it("REQ-BOL-001: la hora de emisión se lee con el turno tomado, no cuando llega el pedido", async () => {
    const alLiberarse = "2027-03-01T22:31:07-03:00";
    const r = await entorno.mientrasOtraNoConfirma({
      tomar: "select pg_advisory_xact_lock(hashtextextended('boletines.numeracion/belgrano', 0))",
      pedir: () => entorno.pedir(controlA, "POST", RUTA, novedad()),
      alEsperar: () => entorno.reloj.fijar(alLiberarse),
    });
    expect(r.estado, r.texto).toBe(201);
    expect(r.cuerpo.emitidoEn).toBe(new Date(alLiberarse).toISOString());
  });
});

describe("quién emite (REQ-BOL-001; ADR 0012; RO art. 14)", () => {
  it.each([
    ["un operador", operador],
    ["un subcontratista", subcontratista],
    ["la CNRT", cnrt],
    ["un concesionario de otra empresa", concesionarioAjeno],
    ["quien además es operador", mixto],
    ["alguien de la concesionaria sin designación", jefatura],
  ])("REQ-BOL-001: %s recibe 403, también con el cuerpo mal formado si no es de la concesionaria", async (_, quien) => {
    const antes = await entorno.guardado();
    expect((await entorno.pedir(quien, "POST", RUTA, novedad())).estado).toBe(403);
    if (quien !== jefatura) expect((await entorno.pedir(quien, "POST", RUTA, { linea: 1 })).estado).toBe(403);
    expect(await entorno.guardado()).toEqual(antes);
  });

  it("REQ-BOL-001: una línea fuera del alcance es 404", async () => {
    expect((await entorno.pedir(deBelgrano, "POST", RUTA, novedad({ linea: "urquiza" }))).estado).toBe(404);
  });

  it("REQ-BOL-001: un ramal fuera del alcance es 404, también con la designación vigente en la línea", async () => {
    await designar(entorno, delRamalC3.id);
    const antes = await entorno.guardado();
    expect((await entorno.pedir(delRamalC3, "POST", RUTA, novedad({ ramal: "c14" }))).estado).toBe(404);
    expect(await entorno.guardado()).toEqual(antes);
    expect((await entorno.pedir(delRamalC3, "POST", RUTA, novedad({ ramal: "c3" }))).estado).toBe(201);
  });

  // ADR 0012: una revocación en curso y el acto se ordenan entre sí. La segunda espera más que los 2 s de la numeración:
  // ese tope es solo de la numeración.
  it.each([
    ["recién hecha", 0],
    ["que tarda más de 2 s en confirmarse", 2_200],
  ])(
    "REQ-BOL-001: una revocación sin confirmar, %s, frena la emisión, que después da 403",
    async (_, esperaMinimaMs) => {
      const quien = { ...controlA, id: `u-por-revocar-${esperaMinimaMs}` };
      const id = await designar(entorno, quien.id);
      const antes = await entorno.guardado();
      const r = await entorno.mientrasOtraNoConfirma({
        tomar: `update boletines.designaciones set revocada_en = now(), actualizada_por = 'usuario:u-jefatura',
                actualizada_en = now(), version = version + 1 where id = '${id}'`,
        pedir: () => entorno.pedir(quien, "POST", RUTA, novedad()),
        esperaMinimaMs,
      });
      expect(r.estado, r.texto).toBe(403);
      expect(await entorno.guardado()).toEqual(antes);
    },
  );

  it("REQ-BOL-001: otra función u otra línea no alcanza", async () => {
    await designar(entorno, deBelgrano.id, "belgrano", "seguridad_operacional");
    await designar(entorno, deBelgrano.id, "urquiza");
    expect((await entorno.pedir(deBelgrano, "POST", RUTA, novedad())).estado).toBe(403);
  });
});

describe("quién lee", () => {
  it("REQ-BOL-001: otra empresa no ve nada ajeno: 404 por id, y ni en el listado ni por el número", async () => {
    const { cuerpo } = await entorno.pedir(controlA, "POST", RUTA, novedad({ ramal: "c14" }));
    for (const quien of [operador, concesionarioAjeno, subcontratista]) {
      const r = await entorno.pedir(quien, "GET", `${RUTA}/${cuerpo.id}`);
      expect(r.estado).toBe(404);
      const inexistente = "bno_00000000-0000-4000-8000-00000000dead";
      const otro = await entorno.pedir(quien, "GET", `${RUTA}/${inexistente}`);
      // La respuesta no distingue lo ajeno de lo que no existe (contrato 7.2.10.2).
      expect(r.texto.replaceAll(cuerpo.id, "")).toBe(otro.texto.replaceAll(inexistente, ""));
      const porNumero = await entorno.pedir(quien, "GET", `${RUTA}?linea=belgrano&numero=${cuerpo.numero}`);
      expect(porNumero.cuerpo).toEqual({ boletines: [], siguiente: null });
      expect((await entorno.pedir(quien, "GET", `${RUTA}?despuesDe=${cuerpo.id}`)).cuerpo.boletines).toEqual([]);
    }
    for (const quien of [operador, concesionarioAjeno]) {
      expect((await entorno.pedir(quien, "GET", RUTA)).cuerpo).toEqual({ boletines: [], siguiente: null });
    }
    // El subcontratista ve los de su ramal, y ninguno de otro.
    const suyos = (await entorno.pedir(subcontratista, "GET", RUTA)).cuerpo.boletines;
    expect(new Set(suyos.map((b: { ramal: string }) => b.ramal))).toEqual(new Set(["c3"]));
  });

  it("REQ-BOL-001: en la concesionaria, quien tiene un solo ramal no lee ni lista una novedad de otro", async () => {
    const enC3 = (await entorno.pedir(controlA, "POST", RUTA, novedad({ ramal: "c3" }))).cuerpo;
    const enC14 = (await entorno.pedir(controlA, "POST", RUTA, novedad({ ramal: "c14" }))).cuerpo;
    const leer = async (id: string) => (await entorno.pedir(delRamalC3, "GET", `${RUTA}/${id}`)).estado;
    expect([await leer(enC3.id), await leer(enC14.id)]).toEqual([200, 404]);
    const { boletines } = (await entorno.pedir(delRamalC3, "GET", `${RUTA}?limite=200`)).cuerpo;
    expect(boletines[0].id).toBe(enC3.id);
    expect(new Set(boletines.map((b: { ramal: string }) => b.ramal))).toEqual(new Set(["c3"]));
    const desdeElDeC14 = await entorno.pedir(delRamalC3, "GET", `${RUTA}?despuesDe=${enC14.id}`);
    expect(desdeElDeC14.cuerpo.boletines).toEqual([]);
  });

  it("REQ-BOL-001: el listado va del último al primero, de a páginas y con filtros", async () => {
    const primera = (await entorno.pedir(controlA, "GET", `${RUTA}?linea=san-martin&limite=5`)).cuerpo;
    expect(primera.boletines.map((b: { numero: number }) => b.numero)).toEqual([12, 11, 10, 9, 8]);
    const url = `${RUTA}?linea=san-martin&limite=50&despuesDe=${primera.siguiente}`;
    const resto = (await entorno.pedir(controlA, "GET", url)).cuerpo;
    expect(resto.boletines.map((b: { numero: number }) => b.numero)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(resto.siguiente).toBeNull();
    const alertas = (await entorno.pedir(controlA, "GET", `${RUTA}?tipo=alerta`)).cuerpo.boletines;
    expect(alertas).toHaveLength(1);
    expect((await entorno.pedir(controlA, "GET", `${RUTA}?linea=san-martin&ramal=c3`)).cuerpo.boletines).toEqual([]);
  });

  it("REQ-BOL-001: el listado y la lectura no escriben nada", async () => {
    const antes = await entorno.guardado();
    await entorno.pedir(controlA, "GET", RUTA);
    expect(await entorno.guardado()).toEqual(antes);
  });
});
