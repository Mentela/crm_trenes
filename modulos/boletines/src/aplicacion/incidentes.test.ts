// El boletín de incidente que nace de un suceso (REQ-BOL-001; SO-001 IV.3.2.1; ADR 0003 y 0009 §3): el suscriptor corre
// con la credencial del worker (`crm_worker`, ADR 0018), en la transacción que recibe, contra PostgreSQL real.
import { crearDb, crearPool, enTransaccion, type Kysely } from "@crm/db";
import type { Evento } from "@crm/eventos";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AHORA, type Entorno, eventoDeSuceso, PROHIBIDOS, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearSuscriptoresDeBoletines } from "../worker.ts";

const RUTA = "/boletines/novedades";
let entorno: Entorno;
let pool: ReturnType<typeof crearPool>;
let dbWorker: Kysely<object>;

beforeAll(async () => {
  entorno = await prepararEntorno();
  pool = crearPool({ url: entorno.base.urlWorker });
  dbWorker = crearDb<object>(pool);
});
afterAll(async () => {
  await pool?.end();
  await entorno?.cerrar();
});

/** Como lo corre el despachador: cada evento en su transacción. */
async function recibir(evento: Evento): Promise<void> {
  const [suscriptor] = crearSuscriptoresDeBoletines({ reloj: entorno.reloj });
  await enTransaccion(dbWorker, (trx) => suscriptor?.manejar(evento, trx) ?? Promise.reject(new Error("falta")));
}
const boletinesDe = async (evento: Evento) =>
  entorno.dbDuena
    .selectFrom("boletines.boletines_de_novedades")
    .selectAll()
    .where("suceso_id", "=", (evento.datos as { sucesoId: string }).sucesoId)
    .execute();
const serie = async (linea: string) =>
  (
    await entorno.dbDuena
      .selectFrom("boletines.boletines_de_novedades")
      .select("numero")
      .where("linea", "=", linea)
      .orderBy("numero")
      .execute()
  ).map((f) => f.numero);

describe("boletín de incidente desde un suceso", () => {
  it("REQ-BOL-001: queda vinculado al suceso, numerado, auditado y publicado, con lo mínimo", async () => {
    const evento = eventoDeSuceso();
    await recibir(evento);
    const { sucesoId } = evento.datos as { sucesoId: string };
    const { cuerpo } = await entorno.pedir(USUARIOS.jefatura, "GET", `${RUTA}?tipo=incidente`);
    expect(cuerpo.boletines).toEqual([
      {
        id: expect.stringMatching(/^bno_/),
        numero: 1,
        tipo: "incidente",
        empresaId: "concesionaria",
        linea: "belgrano",
        ramal: "c3",
        km: 87.125,
        texto:
          "Incidente vinculado al suceso BEL-2027-0001 de la empresa concesionaria. Los datos del suceso los ve quien tenga acceso a él.",
        autor: "sistema:boletines.incidentes-desde-sucesos",
        emitidoEn: new Date(AHORA).toISOString(),
        sucesoId,
        sucesoNumero: "BEL-2027-0001",
      },
    ]);
    const [boletin] = cuerpo.boletines;
    const auditoria = await entorno.auditoria(`boletines.novedad/${boletin.id}`);
    expect(auditoria).toEqual([
      {
        accion: "emitir",
        actor: "sistema:boletines.incidentes-desde-sucesos",
        antes: null,
        despues: { ...boletin, texto: "[reservado]", eventoId: evento.id },
      },
    ]);
    const publicados = await entorno.eventos("boletines.novedad.emitida");
    expect(publicados.map((e) => e.datos)).toMatchObject([{ boletinId: boletin.id, tipo: "incidente", sucesoId }]);

    // Ley 25.326, art. 4 inc. 1: ni personas, ni cantidad de víctimas, ni textos del suceso, en ningún lado.
    const todo = JSON.stringify([await boletinesDe(evento), auditoria, publicados]);
    for (const dato of PROHIBIDOS) expect(todo).not.toContain(dato);
  });

  it("REQ-BOL-001: el mismo evento otra vez, también a la vez, no emite otro ni consume un número", async () => {
    const evento = eventoDeSuceso({ linea: "urquiza" });
    await Promise.all([recibir(evento), recibir(evento), recibir(evento)]);
    await recibir(evento);
    // Otro evento de alta del mismo suceso tampoco: un suceso tiene un boletín de incidente.
    await recibir({ ...evento, id: "evt_otro" });
    expect(await boletinesDe(evento)).toHaveLength(1);
    expect(await serie("urquiza")).toEqual([1]);
    const publicados = await entorno.eventos("boletines.novedad.emitida");
    expect(publicados.filter((e) => e.datos.linea === "urquiza")).toHaveLength(1);
  });

  it("REQ-BOL-001: sucesos simultáneos y en otro orden que el de los hechos dan una serie sin huecos", async () => {
    const eventos = Array.from({ length: 8 }, (_, i) =>
      eventoDeSuceso(
        { linea: "san-martin", numero: `SAN-2027-000${8 - i}` },
        { ocurrido: new Date(Date.UTC(2027, 1, 20 - i)) },
      ),
    );
    await Promise.all([...eventos, ...eventos].map(recibir));
    expect(await serie("san-martin")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  // Lo que acepta el alta de sucesos (`modulos/sucesos/src/http/esquemasDeSucesos.ts` y su migración 0002): cualquier código
  // de línea y de ramal de hasta 60 caracteres, un km que entre en `numeric(9, 3)` y la empresa del token, que solo tiene
  // que decir algo. Lo que cae fuera de la concesión no se rechaza: se marca. Un suceso real nunca queda sin su boletín.
  it.each([
    ["una línea que no es de la concesión", { linea: "roca", fueraDeLaConcesion: true, numero: "ROC-2027-0001" }],
    ["la línea y el ramal más cortos", { linea: "0", ramal: "0", numero: "0-2027-0001" }],
    ["la línea y el ramal más largos", { linea: "a".repeat(60), ramal: `a${"-".repeat(59)}`, numero: "AAA-2027-0001" }],
    ["el km cero", { km: 0 }],
    ["el primer metro", { km: 0.001 }],
    ["un km que ningún ramal tiene", { km: 99_999.001 }],
    ["un km de seis cifras", { km: 100_000 }],
    ["el km más grande", { km: 999_999.999 }],
    ["una empresa con espacios en su código", { empresaId: "Cargas del Sur" }],
    ["una empresa con un código largo", { empresaId: "e".repeat(250) }],
    // El alta de sucesos no le pone tope: el boletín sale igual, y la empresa entera está en su campo.
    ["una empresa con un código que no entra en el texto", { empresaId: "e".repeat(12_000) }],
    ["una empresa con un código de letras de a dos unidades", { empresaId: "🚂".repeat(3_000) }],
    ["un número de más de cuatro cifras", { numero: "BEL-2027-123456789" }],
  ])("REQ-BOL-001: %s, que sucesos acepta, tiene su boletín de incidente", async (_, cambios) => {
    const evento = eventoDeSuceso(cambios);
    await recibir(evento);
    const [fila] = await boletinesDe(evento);
    const { numero, empresaId, linea, ramal, km } = evento.datos as Record<string, unknown>;
    const leido = await entorno.pedir(USUARIOS.jefatura, "GET", `${RUTA}/${fila?.id}`);
    expect(leido.estado, leido.texto).toBe(200);
    expect(leido.cuerpo).toMatchObject({ tipo: "incidente", sucesoNumero: numero, empresaId, linea, ramal, km });
    expect(leido.cuerpo.texto).toMatch(
      /^Incidente vinculado al suceso \S+ de la empresa .+ quien tenga acceso a él\.$/,
    );
    expect(leido.cuerpo.texto).not.toContain("\ufffd");
    // El listado lo encuentra por su línea, también si no es de la concesión.
    const lista = await entorno.pedir(USUARIOS.jefatura, "GET", `${RUTA}?linea=${linea}&ramal=${ramal}`);
    expect(lista.cuerpo.boletines).toContainEqual(leido.cuerpo);
  });

  it("REQ-BOL-001: la hora de emisión se lee con el turno tomado, no cuando llega el evento", async () => {
    const evento = eventoDeSuceso();
    const alLiberarse = "2027-03-01T22:31:07-03:00";
    try {
      await entorno.mientrasOtraNoConfirma({
        tomar: "select pg_advisory_xact_lock(hashtextextended('boletines.numeracion/belgrano', 0))",
        pedir: () => recibir(evento),
        alEsperar: () => entorno.reloj.fijar(alLiberarse),
      });
    } finally {
      entorno.reloj.fijar(AHORA);
    }
    expect((await boletinesDe(evento))[0]?.emitido_en).toEqual(new Date(alLiberarse));
  });

  it("REQ-BOL-001: una línea que no es de la concesión lleva su propia serie", async () => {
    const eventos = [1, 2, 3].map((n) => eventoDeSuceso({ linea: "mitre", numero: `MIT-2027-000${n}` }));
    const antes = await serie("belgrano");
    await Promise.all(eventos.map(recibir));
    expect(await serie("mitre")).toEqual([1, 2, 3]);
    expect(await serie("belgrano")).toEqual(antes);
  });

  it("REQ-BOL-001: un evento que no se puede leer falla solo él, sin repetir sus datos, y los demás siguen", async () => {
    const antes = await entorno.guardado();
    const ilegibles = [
      eventoDeSuceso({ sucesoId: null }),
      eventoDeSuceso({ numero: PROHIBIDOS[2] }),
      eventoDeSuceso({ linea: PROHIBIDOS[0] }),
      eventoDeSuceso({ linea: "Roca" }),
      eventoDeSuceso({ km: 1_000_000 }),
      eventoDeSuceso({ km: -0.001 }),
      eventoDeSuceso({ ramal: PROHIBIDOS[0] }),
      eventoDeSuceso({ km: "12" }),
      eventoDeSuceso({ empresaId: "" }),
      eventoDeSuceso({}, { datos: null as never }),
      // Una versión que este lector no conoce se ve en las fallas del worker: no se pierde un incidente en silencio.
      eventoDeSuceso({}, { version: 2 }),
    ];
    const bueno = eventoDeSuceso();
    const resultados = await Promise.allSettled([...ilegibles, bueno].map(recibir));
    expect(resultados.map((r) => r.status)).toEqual([...ilegibles.map(() => "rejected"), "fulfilled"]);
    for (const r of resultados) {
      if (r.status !== "rejected") continue;
      expect(r.reason.name).toBe("EventoDeSucesoIlegible");
      for (const dato of PROHIBIDOS) expect(String(r.reason.message)).not.toContain(dato);
    }
    expect(await entorno.guardado()).toEqual({
      ...antes,
      boletines: antes.boletines + 1,
      registros: antes.registros + 1,
      eventos: antes.eventos + 1,
    });
  });

  it("REQ-BOL-001: con la auditoría ocupada falla, no deja nada y al reintentar entra con el número que seguía", async () => {
    const evento = eventoDeSuceso();
    const antes = await entorno.guardado();
    const numeros = await serie("belgrano");
    await expect(entorno.conLaAuditoriaOcupada(() => recibir(evento))).rejects.toMatchObject({
      codigo: "auditoria-ocupada",
    });
    expect(await entorno.guardado()).toEqual(antes);
    await recibir(evento);
    expect((await boletinesDe(evento))[0]?.numero).toBe(numeros.length + 1);
  });

  it("REQ-BOL-001: lo ve quien ya puede ver ese suceso y la concesionaria; nadie más", async () => {
    const evento = eventoDeSuceso({ empresaId: "cargas-sur", numero: "BEL-2027-0900" });
    await recibir(evento);
    const [fila] = await boletinesDe(evento);
    const leer = async (quien: Parameters<Entorno["pedir"]>[0]) =>
      (await entorno.pedir(quien, "GET", `${RUTA}/${fila?.id}`)).estado;
    // El operador que registró el suceso, y la concesionaria aunque el suceso sea de otra empresa.
    expect(await leer(USUARIOS.operador)).toBe(200);
    expect(await leer(USUARIOS.jefatura)).toBe(200);
    expect(await leer(USUARIOS.otroOperador)).toBe(404);
    // Su alcance no llega a la empresa del suceso, aunque sea de su ramal.
    expect(await leer(USUARIOS.subcontratista)).toBe(404);
    // Concesionario y operador a la vez: la plataforma lo rechaza antes de llegar al módulo (contrato 7.2.10.2).
    expect(await leer(USUARIOS.mixto)).toBe(403);
    const vistos = async (quien: Parameters<Entorno["pedir"]>[0]) =>
      (await entorno.pedir(quien, "GET", RUTA)).cuerpo.boletines.map((b: { empresaId: string }) => b.empresaId);
    expect(await vistos(USUARIOS.operador)).toEqual(["cargas-sur"]);
    expect(await vistos(USUARIOS.otroOperador)).toEqual([]);
    expect(await vistos(USUARIOS.jefatura)).toContain("cargas-sur");
  });

  it("REQ-BOL-001: en la concesionaria, quien tiene un solo ramal no lee ni lista el incidente ajeno de otro", async () => {
    const { delRamalC3 } = USUARIOS;
    const emitido = async (ramal: string) => {
      const evento = eventoDeSuceso({ empresaId: "cargas-sur", ramal });
      await recibir(evento);
      return (await boletinesDe(evento))[0]?.id;
    };
    const enC3 = await emitido("c3");
    const enC14 = await emitido("c14");
    const leer = async (id: string | undefined) => (await entorno.pedir(delRamalC3, "GET", `${RUTA}/${id}`)).estado;
    expect([await leer(enC3), await leer(enC14)]).toEqual([200, 404]);
    const { boletines } = (await entorno.pedir(delRamalC3, "GET", `${RUTA}?limite=200`)).cuerpo;
    expect(boletines[0].id).toBe(enC3);
    expect(new Set(boletines.map((b: { ramal: string }) => b.ramal))).toEqual(new Set(["c3"]));
    const desdeElDeC14 = await entorno.pedir(delRamalC3, "GET", `${RUTA}?despuesDe=${enC14}`);
    expect(desdeElDeC14.cuerpo.boletines).toEqual([]);
  });

  it("REQ-BOL-001: el de una línea que no es de la concesión lo ve la concesionaria con toda la concesión a cargo y quien ya puede ver el suceso; nadie más", async () => {
    const { jefatura } = USUARIOS;
    /** De la concesionaria, con otro alcance. */
    const con = (lineas: readonly string[] | typeof SIN_RESTRICCION, ramales: typeof lineas = SIN_RESTRICCION) => ({
      ...jefatura,
      id: "u-parcial",
      alcance: { empresas: ["concesionaria"], lineas, ramales },
    });
    const emitido = async (empresaId: string) => {
      const evento = eventoDeSuceso({ empresaId, linea: "sarmiento", ramal: "s1", numero: "SAR-2027-0001" });
      await recibir(evento);
      return (await boletinesDe(evento))[0]?.id;
    };
    // Uno anterior de cada empresa: el cursor de uno visible siempre tiene qué devolver.
    await emitido("cargas-sur");
    await emitido("concesionaria");
    const ajeno = await emitido("cargas-sur");
    const propio = await emitido("concesionaria");
    const ve = async (quien: Usuario, id: string | undefined) => {
      const { estado } = await entorno.pedir(quien, "GET", `${RUTA}/${id}`);
      const { cuerpo } = await entorno.pedir(quien, "GET", `${RUTA}?linea=sarmiento`);
      const listado = cuerpo.boletines.some((b: { id: string }) => b.id === id);
      const paginado = await entorno.pedir(quien, "GET", `${RUTA}?despuesDe=${id}&limite=200`);
      // Por id, en el listado y como cursor, la misma respuesta.
      expect([estado === 200, paginado.cuerpo.boletines.length > 0].every((v) => v === listado)).toBe(true);
      return listado;
    };
    const casos: [string, Usuario, boolean, boolean][] = [
      ["toda la concesión", jefatura, true, true],
      ["el operador del suceso", USUARIOS.operador, true, false],
      ["otro operador", USUARIOS.otroOperador, false, false],
      ["un subcontratista", USUARIOS.subcontratista, false, false],
      ["solo Belgrano", USUARIOS.deBelgrano, false, false],
      // Ven el suceso de su empresa; el de otra, no: no tienen toda la concesión a cargo.
      ["ese ramal", con(SIN_RESTRICCION, ["s1"]), false, true],
      ["esa línea", con(["sarmiento"]), false, true],
    ];
    for (const [quien, usuario, veElAjeno, veElPropio] of casos) {
      expect([await ve(usuario, ajeno), await ve(usuario, propio)], quien).toEqual([veElAjeno, veElPropio]);
    }
  });

  it("REQ-BOL-001: dos sucesos de Belgrano con el mismo número, de dos empresas, dan boletines que se distinguen", async () => {
    // Sucesos numera por empresa: el número solo no dice cuál es.
    const eventos = ["concesionaria", "cargas-sur"].map((empresaId) =>
      eventoDeSuceso({ empresaId, numero: "BEL-2027-0777" }),
    );
    const textos: (string | undefined)[] = [];
    for (const evento of eventos) {
      await recibir(evento);
      textos.push((await boletinesDe(evento))[0]?.texto);
    }
    expect(textos[0]).toContain("BEL-2027-0777 de la empresa concesionaria.");
    expect(textos[1]).toContain("BEL-2027-0777 de la empresa cargas-sur.");
  });
});
