// Leer y cerrar los avisos de operación (ADR 0024 y sus enmiendas; Ley 25.326, art. 9; T1-571). Por ruta, con la API armada
// como en producción (`componerModulos`) y atendida con crm_app; los avisos los deja crm_worker, y la dueña de la base solo
// mira el resultado.
import { auditar } from "@crm/auditoria";
import { crearDb, crearPool, type Kysely } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { Rol, Usuario } from "@crm/identidad";
import { USUARIOS_CON_DATOS_RESERVADOS, USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { type AvisoADejar, darPorResuelto, dejarAviso, MOTIVOS_DE_CIERRE_A_MANO } from "@crm/operacion";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { crearLog } from "./log.ts";
import { RUTA_OPENAPI } from "./openapi.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

type SinTablas = Record<string, never>;
type Aviso = Record<string, string | null> & { id: string; ruta: string };

const AVISOS = "/operacion/avisos";
const DISCO = "d1b0c5d2-0001";
const MAQUINA = "maquina-secreta-1";
const RUTA = "/tmp/ruta-secreta/crm-exportacion-abc";
const MOTIVO = "volumen-destruido";
const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;

const con = (usuario: Usuario, ...roles: Rol[]): Usuario => ({ ...usuario, roles: [...usuario.roles, ...roles] });
const { concesionario, subcontratista, operador, cnrt } = USUARIOS_DE_EJEMPLO;
const ANA: Usuario = { ...con(concesionario, "administracion"), id: "u-ana" };
const BETO: Usuario = { ...con(concesionario, "administracion"), id: "u-beto" };

/** ADR 0024, punto 7: todos los que no lo ven, también con el rol sumado a uno que no lo admite. */
const SIN_ACCESO: Record<string, Usuario> = {
  "el concesionario sin el rol": concesionario,
  "el concesionario con los datos reservados": USUARIOS_CON_DATOS_RESERVADOS["lector-datos-reservados"],
  "un subcontratista": subcontratista,
  "un operador": operador,
  "la CNRT": cnrt,
  "un subcontratista con administracion": con(subcontratista, "administracion"),
  "un operador con administracion": con(operador, "administracion"),
  "la CNRT con administracion": con(cnrt, "administracion"),
  "el concesionario que también es subcontratista": con(ANA, "subcontratista"),
  "el concesionario que también es operador": con(ANA, "operador"),
  "el concesionario que también es la CNRT": con(ANA, "cnrt"),
  "administracion solo": { ...concesionario, roles: ["administracion"] },
  "otra empresa con administracion": { ...ANA, empresa: "otra-empresa" },
};

let base: BaseDePrueba;
let worker: Kysely<SinTablas>;
let app: FastifyInstance;
let tokenDe: (usuario: Usuario) => Promise<string>;
let log = "";

beforeAll(async () => {
  base = await baseMigrada();
  worker = crearDb<SinTablas>(crearPool({ url: base.urlWorker, max: 2 }));
  const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria: concesionario.empresa });
  tokenDe = (usuario) => emisor.tokenDe(usuario);
  app = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion: leerConfiguracionDeLosModulos({}) }),
    log: crearLog("trace", {
      write(linea: string) {
        log += linea;
      },
    }),
  });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await worker?.destroy();
  await base?.cerrar();
});

beforeEach(async () => {
  // Nadie borra un aviso (ADR 0024, punto 9): los saca la dueña, para que cada test arranque sin ninguno.
  await base.pool.query("delete from operacion.avisos");
  log = "";
});

async function pedir(usuario: Usuario | null, method: "GET" | "POST", url: string, payload?: object) {
  const headers = usuario ? { authorization: `Bearer ${await tokenDe(usuario)}` } : {};
  return app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
}
const cierreDe = (id: string) => `${AVISOS}/${id}/cierre`;
const cerrar = (usuario: Usuario, id: string, payload: object = { motivo: MOTIVO }) =>
  pedir(usuario, "POST", cierreDe(id), payload);

const haceMs = (ms: number) => new Date(Date.now() - ms);
const dejar = async (datos: Partial<AvisoADejar> = {}) => {
  const aviso: AvisoADejar = {
    tipo: "resto-de-exportacion-sin-borrar",
    disco: DISCO,
    maquina: MAQUINA,
    ruta: RUTA,
    codigo: "EACCES",
    ahora: haceMs(60 * MINUTO),
    ...datos,
  };
  return (await dejarAviso(worker, aviso, auditar<SinTablas>)).id;
};
const resolver = async (ruta: string, ahora: Date) => {
  const problema = { tipo: "resto-de-exportacion-sin-borrar", disco: DISCO, ruta, ahora } as const;
  expect(await darPorResuelto(worker, problema, auditar<SinTablas>)).toBe(true);
};

const listar = async (consulta = "") => {
  const respuesta = await pedir(ANA, "GET", `${AVISOS}${consulta}`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json() as { avisos: Aviso[]; siguiente: string | null; consultadoEn: string };
};
const filaDe = async (id: string) =>
  (await base.pool.query("select resolucion, cerrado_por from operacion.avisos where id = $1", [id])).rows[0];

type Registro = { actor: string; accion: string; recurso: string; antes: unknown; despues: Record<string, unknown> };
const cuantoSeAudito = async () =>
  Number((await base.pool.query("select count(*) as n from auditoria.registro")).rows[0].n);
const auditadoDesde = async (cuantos: number) =>
  (
    await base.pool.query<Registro>(
      "select actor, accion, recurso, antes, despues from auditoria.registro order by secuencia offset $1",
      [cuantos],
    )
  ).rows;

/** ADR 0024, punto 8: ni la máquina ni la ruta, ni el id del disco. */
const sinDondeEsta = (texto: string) => {
  for (const dato of [MAQUINA, RUTA, "ruta-secreta", DISCO]) expect(texto).not.toContain(dato);
};

describe("GET /operacion/avisos", () => {
  it("da lo que muestra la pantalla: qué pasó, dónde, desde cuándo, la última revisión y la hora de la API", async () => {
    const desde = haceMs(120 * MINUTO);
    const ultimaRevision = haceMs(90 * MINUTO);
    const id = await dejar({ ahora: desde });
    expect(await dejar({ ahora: ultimaRevision })).toBe(id);

    const antes = Date.now();
    const respuesta = await pedir(ANA, "GET", AVISOS);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    // Dice en qué carpeta puede haber datos personales en claro: no queda en ninguna caché (Ley 25.326, art. 9).
    expect(respuesta.headers["cache-control"]).toBe("no-store");
    expect(respuesta.json()).toEqual({
      avisos: [
        {
          id,
          tipo: "resto-de-exportacion-sin-borrar",
          maquina: MAQUINA,
          disco: DISCO,
          ruta: RUTA,
          codigo: "EACCES",
          desde: desde.toISOString(),
          ultimaRevision: ultimaRevision.toISOString(),
          resueltoEn: null,
          resolucion: null,
          cerradoPor: null,
        },
      ],
      siguiente: null,
      consultadoEn: expect.any(String),
    });
    const consultadoEn = Date.parse(respuesta.json().consultadoEn);
    expect(consultadoEn).toBeGreaterThanOrEqual(antes);
    expect(consultadoEn).toBeLessThanOrEqual(Date.now());
  });

  it("sin avisos responde una lista vacía", async () => {
    expect(await listar()).toMatchObject({ avisos: [], siguiente: null });
  });

  it("los abiertos primero y después los resueltos en los últimos 30 días; dice si lo cerró el sistema o quién", async () => {
    const viejo = await dejar({ ruta: "/r/viejo", ahora: haceMs(40 * DIA) });
    await resolver("/r/viejo", haceMs(31 * DIA));
    const solo = await dejar({ ruta: "/r/solo", ahora: haceMs(40 * DIA) });
    await resolver("/r/solo", haceMs(29 * DIA));
    const aMano = await dejar({ ruta: "/r/a-mano" });
    expect((await cerrar(ANA, aMano)).statusCode).toBe(204);
    const abierto = await dejar({ ruta: "/r/abierto", ahora: haceMs(50 * DIA) });

    const { avisos } = await listar();
    expect(avisos.map(({ id, resolucion, cerradoPor }) => ({ id, resolucion, cerradoPor }))).toEqual([
      { id: abierto, resolucion: null, cerradoPor: null },
      { id: aMano, resolucion: MOTIVO, cerradoPor: "usuario:u-ana" },
      { id: solo, resolucion: "ya-no-esta", cerradoPor: "sistema:operacion" },
    ]);
    expect(avisos.map((a) => a.id)).not.toContain(viejo);
  });

  it("pagina con el cursor sin repetir ni saltear, también con avisos del mismo momento", async () => {
    const mismo = haceMs(60 * MINUTO);
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await dejar({ ruta: `/r/${i}`, ahora: mismo }));
    for (const i of [0, 1]) await resolver(`/r/${i}`, haceMs(10 * MINUTO));
    const enteros = (await listar()).avisos.map((a) => a.id);
    expect([...enteros].sort()).toEqual([...ids].sort());

    const vistos: string[] = [];
    let siguiente: string | null = null;
    let paginas = 0;
    do {
      const pagina = await listar(`?limite=2${siguiente ? `&despuesDe=${encodeURIComponent(siguiente)}` : ""}`);
      expect(pagina.avisos.length).toBeLessThanOrEqual(2);
      vistos.push(...pagina.avisos.map((a) => a.id));
      siguiente = pagina.siguiente;
      if (siguiente) for (const dato of [MAQUINA, DISCO, "/r/"]) expect(siguiente).not.toContain(dato);
      paginas++;
    } while (siguiente && paginas < 10);
    expect(vistos).toEqual(enteros);
    expect(paginas).toBe(3);
  });

  it("si el último de la página se resuelve antes de pedir la siguiente, no se saltea ninguno", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push(await dejar({ ruta: `/r/${i}`, ahora: haceMs((60 - i) * MINUTO) }));
    const primera = await listar("?limite=2");
    expect(primera.avisos.map((a) => a.id)).toEqual(ids.slice(0, 2));
    await resolver("/r/1", new Date());
    const segunda = await listar(`?despuesDe=${encodeURIComponent(String(primera.siguiente))}`);
    // El que se resolvió vuelve a salir, ahora como resuelto.
    expect(segunda.avisos.map((a) => a.id)).toEqual([ids[2], ids[3], ids[1]]);
  });

  it("trae 50 por omisión y a lo sumo 200; un tope o un cursor inválidos dan 400", async () => {
    for (let i = 0; i < 51; i++) await dejar({ ruta: `/r/${i}` });
    const pagina = await listar();
    expect(pagina.avisos).toHaveLength(50);
    expect(pagina.siguiente).not.toBeNull();
    expect((await listar("?limite=200")).avisos).toHaveLength(51);
    for (const consulta of ["limite=201", "limite=0", "limite=x", "despuesDe=cualquiera", "despuesDe="]) {
      expect((await pedir(ANA, "GET", `${AVISOS}?${consulta}`)).statusCode, consulta).toBe(400);
    }
  }, 30_000);

  it("cada consulta queda auditada, sin la máquina, la ruta ni la dirección pedida", async () => {
    await dejar();
    const antes = await cuantoSeAudito();
    const respuesta = await pedir(ANA, "GET", `${AVISOS}?limite=7`);
    expect(await auditadoDesde(antes)).toEqual([
      {
        actor: "usuario:u-ana",
        accion: "consulta",
        recurso: "operacion.aviso",
        antes: null,
        despues: {
          metodo: "GET",
          ruta: AVISOS,
          url: AVISOS,
          traceId: respuesta.headers["x-trace-id"],
          motivo: "administracion",
          momento: expect.any(String),
        },
      },
    ]);
  });
});

describe("POST /operacion/avisos/:id/cierre", () => {
  it("cierra con cada motivo de la lista; queda quién y cuándo, y se audita", async () => {
    for (const motivo of MOTIVOS_DE_CIERRE_A_MANO) {
      const id = await dejar({ ruta: `/r/${motivo}` });
      const antes = await cuantoSeAudito();
      const respuesta = await cerrar(BETO, id, { motivo });
      expect(respuesta.statusCode, respuesta.body).toBe(204);
      expect(respuesta.body).toBe("");
      expect(await filaDe(id)).toEqual({ resolucion: motivo, cerrado_por: "usuario:u-beto" });
      const auditado = await auditadoDesde(antes);
      expect(auditado).toHaveLength(2);
      expect(auditado[0]).toMatchObject({ actor: "usuario:u-beto", accion: "escritura", recurso: "operacion.aviso" });
      expect(auditado[1]).toEqual({
        actor: "usuario:u-beto",
        accion: "cerrar-a-mano",
        recurso: `operacion.aviso/${id}`,
        antes: null,
        despues: { tipo: "resto-de-exportacion-sin-borrar", resolucion: motivo },
      });
    }
  });

  it("uno ya resuelto da 409 y no cambia quién lo cerró, sea una persona o el sistema", async () => {
    const aMano = await dejar({ ruta: "/r/a-mano" });
    expect((await cerrar(ANA, aMano)).statusCode).toBe(204);
    const solo = await dejar({ ruta: "/r/solo" });
    await resolver("/r/solo", new Date());
    for (const id of [aMano, solo]) {
      const respuesta = await cerrar(BETO, id, { motivo: "carpeta-borrada-a-mano" });
      expect(respuesta.statusCode, respuesta.body).toBe(409);
      expect(respuesta.json()).toMatchObject({ codigo: "conflicto" });
    }
    expect(await filaDe(aMano)).toEqual({ resolucion: MOTIVO, cerrado_por: "usuario:u-ana" });
    expect(await filaDe(solo)).toEqual({ resolucion: "ya-no-esta", cerrado_por: null });
  });

  it("dos personas a la vez: una cierra y la otra recibe 409, sin cambiar quién lo cerró", async () => {
    const id = await dejar();
    const antes = await cuantoSeAudito();
    // Se retiene la fila hasta que los dos cierres la esperan: así van a la vez siempre, y no a veces.
    const traba = await base.pool.connect();
    let respuestas: Awaited<ReturnType<typeof cerrar>>[];
    try {
      await traba.query("begin");
      await traba.query("select 1 from operacion.avisos where id = $1 for update", [id]);
      const enCurso = Promise.all([
        cerrar(ANA, id, { motivo: "volumen-destruido" }),
        cerrar(BETO, id, { motivo: "carpeta-borrada-a-mano" }),
      ]);
      await expect
        .poll(
          async () =>
            (
              await base.pool.query(
                `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'
                    and query like '%update operacion.avisos%'`,
              )
            ).rowCount,
          { timeout: 10_000 },
        )
        .toBe(2);
      await traba.query("commit");
      respuestas = await enCurso;
    } finally {
      await traba.query("rollback");
      traba.release();
    }
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([204, 409]);
    const ganoAna = respuestas[0]?.statusCode === 204;
    expect(await filaDe(id)).toEqual(
      ganoAna
        ? { resolucion: "volumen-destruido", cerrado_por: "usuario:u-ana" }
        : { resolucion: "carpeta-borrada-a-mano", cerrado_por: "usuario:u-beto" },
    );
    const cierres = (await auditadoDesde(antes)).filter((r) => r.accion === "cerrar-a-mano");
    expect(cierres.map((r) => r.actor)).toEqual([ganoAna ? "usuario:u-ana" : "usuario:u-beto"]);
  });

  it("uno que no existe da 404", async () => {
    for (const id of ["avi_00000000-0000-4000-8000-000000000001", "cualquiera"]) {
      const respuesta = await cerrar(ANA, id);
      expect(respuesta.statusCode, respuesta.body).toBe(404);
      expect(respuesta.json()).toMatchObject({ codigo: "no-encontrado" });
    }
  });

  it("el motivo sale de la lista: vacío o fuera de ella da 422; sin motivo o larguísimo, 400; y no cierra", async () => {
    const id = await dejar();
    for (const motivo of ["", "   ", "ya-no-esta", "la borró Rosa Razón"]) {
      const respuesta = await cerrar(ANA, id, { motivo });
      expect(respuesta.statusCode, motivo).toBe(422);
      expect(respuesta.json()).toMatchObject({ codigo: "motivo-invalido", errores: [{ campo: "motivo" }] });
      if (motivo.trim()) expect(respuesta.body).not.toContain(motivo);
    }
    for (const cuerpo of [{}, { motivo: "x".repeat(10_000) }]) {
      const respuesta = await cerrar(ANA, id, cuerpo);
      expect(respuesta.statusCode).toBe(400);
    }
    expect((await pedir(ANA, "POST", cierreDe(id))).statusCode).toBe(400);
    expect(await filaDe(id)).toEqual({ resolucion: null, cerrado_por: null });
  });

  it("un texto de más o un «quién» en el cuerpo no se guardan ni se auditan (ADR 0024, punto 6)", async () => {
    const id = await dejar();
    const antes = await cuantoSeAudito();
    const respuesta = await cerrar(ANA, id, { motivo: MOTIVO, nota: "la borró Rosa Razón", actor: "usuario:u-beto" });
    expect(respuesta.statusCode, respuesta.body).toBe(204);
    expect(await filaDe(id)).toEqual({ resolucion: MOTIVO, cerrado_por: "usuario:u-ana" });
    expect(JSON.stringify(await auditadoDesde(antes))).not.toMatch(/Rosa|u-beto/);
    expect(log).not.toContain("Rosa");
  });
});

describe("quién puede (ADR 0024, punto 7; contrato 7.2.10.2)", () => {
  for (const [quien, usuario] of Object.entries(SIN_ACCESO)) {
    it(`${quien} recibe 403 en las dos rutas, exista o no el aviso, y no cambia nada`, async () => {
      const id = await dejar();
      const antes = await cuantoSeAudito();
      const respuestas = [
        await pedir(usuario, "GET", AVISOS),
        // El rol se controla antes que la entrada: con una inválida también es 403.
        await pedir(usuario, "GET", `${AVISOS}?limite=x`),
        await cerrar(usuario, id),
        await cerrar(usuario, id, {}),
        await cerrar(usuario, "avi_00000000-0000-4000-8000-000000000001"),
      ];
      expect(respuestas.map((r) => r.statusCode)).toEqual([403, 403, 403, 403, 403]);
      for (const { body } of respuestas) sinDondeEsta(body);
      expect(await filaDe(id)).toEqual({ resolucion: null, cerrado_por: null });
      expect(await auditadoDesde(antes)).toEqual([]);
    });
  }

  for (const [cual, alcance] of [
    ["una línea", { lineas: ["belgrano"] }],
    ["un ramal", { ramales: ["ramal-c"] }],
  ] satisfies [string, Partial<Usuario["alcance"]>][]) {
    it(`con el rol, pero con ${cual} en su alcance, recibe 404 en las dos: un aviso es de toda la concesión`, async () => {
      const id = await dejar();
      const limitado = { ...ANA, alcance: { ...ANA.alcance, ...alcance } };
      const respuestas = [await pedir(limitado, "GET", AVISOS), await cerrar(limitado, id)];
      expect(respuestas.map((r) => r.statusCode)).toEqual([404, 404]);
      for (const { body } of respuestas) sinDondeEsta(body);
      expect(await filaDe(id)).toEqual({ resolucion: null, cerrado_por: null });
    });
  }

  it("sin token, 401 en las dos", async () => {
    expect((await pedir(null, "GET", AVISOS)).statusCode).toBe(401);
    expect((await pedir(null, "POST", cierreDe(await dejar()), { motivo: MOTIVO })).statusCode).toBe(401);
  });
});

describe("dónde no salen la máquina ni la ruta (ADR 0024, punto 8; Ley 25.326, art. 9)", () => {
  it("ni en la auditoría, ni en el log, ni en un evento, ni en un error", async () => {
    const antes = await cuantoSeAudito();
    const id = await dejar();
    await listar("?limite=1");
    const errores = [await cerrar(ANA, id, { motivo: "otro" }), await cerrar(ANA, "no-existe")];
    expect((await cerrar(ANA, id)).statusCode).toBe(204);
    errores.push(await cerrar(ANA, id));
    expect(errores.map((r) => r.statusCode)).toEqual([422, 404, 409]);

    for (const { body } of errores) sinDondeEsta(body);
    const auditado = await auditadoDesde(antes);
    expect(auditado.map((r) => r.accion)).toEqual([
      "abrir",
      "consulta",
      "escritura",
      "escritura",
      "escritura",
      "cerrar-a-mano",
      "escritura",
    ]);
    sinDondeEsta(JSON.stringify(auditado));
    expect(log).toContain(AVISOS);
    sinDondeEsta(log);
    expect((await base.pool.query("select 1 from eventos.outbox")).rowCount).toBe(0);
  });

  it("tampoco si la base rechaza el cierre: su error trae la fila entera", async () => {
    const id = await dejar();
    await base.pool.query("alter table operacion.avisos add constraint de_prueba check (cerrado_por is null)");
    try {
      const respuesta = await cerrar(ANA, id);
      expect(respuesta.statusCode).toBe(500);
      sinDondeEsta(respuesta.body);
      expect(log).toContain("error no controlado");
      sinDondeEsta(log);
      expect(await filaDe(id)).toEqual({ resolucion: null, cerrado_por: null });
    } finally {
      await base.pool.query("alter table operacion.avisos drop constraint de_prueba");
    }
  });
});

describe("OpenAPI de los avisos", () => {
  it("documenta las dos rutas, sus errores, los motivos y quién lee el cierre", async () => {
    const { paths } = (await app.inject({ method: "GET", url: RUTA_OPENAPI })).json();
    const leer = paths[AVISOS].get;
    const cierre = paths[`${AVISOS}/{id}/cierre`].post;
    expect(Object.keys(leer.responses).sort()).toEqual(["200", "400", "401", "403", "404", "422", "503"]);
    expect(Object.keys(cierre.responses).sort()).toEqual(["204", "400", "401", "403", "404", "409", "422", "503"]);
    for (const ruta of [leer, cierre]) expect(ruta.security).toEqual([{ bearer: [] }]);
    const { motivo } = cierre.requestBody.content["application/json"].schema.properties;
    for (const uno of MOTIVOS_DE_CIERRE_A_MANO) expect(motivo.description).toContain(uno);
    expect(motivo.description).toContain("No escribas datos de personas");
    expect(motivo.description).toContain("exportación final");
  });
});
