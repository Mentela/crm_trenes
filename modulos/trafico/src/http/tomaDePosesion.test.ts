// La hora de la toma de posesión de cada línea (T2-87; REQ-TRA-001; contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3), por
// ruta, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011). Un módulo no importa la
// implementación de otro (ADR 0009 §2): del lado de la red hay una tabla de prueba y su lectura hace lo que dice el
// SPEC.md de la red (T1-453): exige READ COMMITTED, toma el candado de la línea y recién ahí lee. Las dos piezas reales
// juntas se prueban en la API (T2-89).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import type { LeerActaConfirmadaDeLaRed } from "@crm/red-ferroviaria/contratos";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cargarTomaDePosesion, confirmarTomaDePosesion, descartarTomaDePosesion } from "../aplicacion/index.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import { concesionarioDe, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const PEDIDOS = "/trafico/pedidos-de-toma-de-posesion";
const TOMAS = "/trafico/tomas-de-posesion";
const EMPRESA = "concesionaria";
const ACTA = { fechaDelActa: "2027-03-01", referenciaDelActa: "Acta de TdP N.º 1" };
const HORA = {
  linea: "belgrano",
  fechaDelActa: "2027-03-01",
  hora: "10:30",
  respaldo: "Acta de TdP N.º 1, cláusula 3",
};

/** Sin circulaciones, con ninguna hora cambia nada de lado (T2-102). */
const SIN_CAMBIOS = {
  cambianDeLado: [
    { de: "pendiente", a: "propia", trenes: 0, hechos: 0 },
    { de: "pendiente", a: "bcyl", trenes: 0, hechos: 0 },
  ],
  aceptaPropiasAntes: false,
};

const ANA = USUARIOS.concesionario;
const EVA: Usuario = { ...ANA, id: "u-eva", nombre: "u-eva" };
const conAlcance = (id: string, empresa: string, roles: Usuario["roles"]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance: { empresas: [empresa, EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
/** Los que escriben en tráfico y ven la línea, pero no son la concesionaria. */
const AJENOS = [
  conAlcance("u-operador", "operador-ejemplo", ["operador"]),
  conAlcance("u-operador-propio", EMPRESA, ["operador"]),
  conAlcance("u-subcontratista", "via-norte", ["subcontratista"]),
  conAlcance("u-los-dos-roles", EMPRESA, ["concesionario", "subcontratista"]),
  conAlcance("u-otra-concesionaria", "otra-concesionaria", ["concesionario"]),
];

/** El día siguiente al del acta: una hora que todavía no pasó no se carga (T2-05). Un test la cambia. */
const AHORA_DEL_ACTA = new Date("2027-03-02T15:00:00-03:00");
let ahora = AHORA_DEL_ACTA;

/** `CONCESION_TOMA_DE_POSESION`: un test la cambia entre dos pedidos. */
const CONFIGURADA = new Date("2027-03-01T00:00:00-03:00");
const concesion = { empresa: EMPRESA, tomaDePosesion: CONFIGURADA };

let entorno: Entorno;
let lecturas = 0;
/** Lo que pasa en la lectura de la red cuando ya tiene su candado y leyó. */
let alLeer: () => Promise<void> = async () => {};

const candadoDeLaRed = (linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`prueba.red/${linea}`}, 0))`;

const actaDeLaRed: LeerActaConfirmadaDeLaRed = async (trx, { linea }) => {
  lecturas += 1;
  const { rows: ajustes } = await sql<{ nivel: string }>`
    select current_setting('transaction_isolation') as nivel`.execute(trx);
  if (ajustes[0]?.nivel !== "read committed") throw new Error("la lectura de la red necesita READ COMMITTED");
  await candadoDeLaRed(linea).execute(trx);
  const { rows } = await sql<typeof ACTA>`
    select fecha::text as "fechaDelActa", referencia as "referenciaDelActa"
      from prueba.actas_de_la_red where linea = ${linea}`.execute(trx);
  await alLeer();
  return rows[0] ?? null;
};

const confirmarLaRed = (linea: string, acta = ACTA) =>
  sql`insert into prueba.actas_de_la_red values (${linea}, ${acta.fechaDelActa}::date, ${acta.referenciaDelActa})`.execute(
    entorno.dbDuena,
  );

const pedir = async (usuario: Usuario | null, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(payload ? { payload } : {}),
  });
const cargar = (usuario: Usuario, cambios: object = {}) => pedir(usuario, "POST", PEDIDOS, { ...HORA, ...cambios });
const confirmar = (usuario: Usuario, id: string) => pedir(usuario, "POST", `${PEDIDOS}/${id}/confirmacion`);
const descartar = (usuario: Usuario, id: string, motivo = "La hora no es la del acta") =>
  pedir(usuario, "POST", `${PEDIDOS}/${id}/descarte`, { motivo });

async function cargada(cambios: object = {}): Promise<string> {
  const r = await cargar(ANA, cambios);
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id;
}
async function fijada(cambios: object = {}) {
  const r = await confirmar(EVA, await cargada(cambios));
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

/** Todo lo que podría quedar guardado. */
async function loGuardado() {
  const { rows } = await sql`
    select (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from trafico.pedidos_de_toma_de_posesion p) as pedidos,
           (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from trafico.tomas_de_posesion t) as tomas,
           (select count(*)::int from auditoria.registro) as auditoria,
           (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena);
  return rows[0];
}

/** El pedido responde ese estado y ese código, y la base queda como estaba. */
async function noGuardaNada(hacer: () => ReturnType<typeof pedir>, estado: number, codigo?: string) {
  const antes = await loGuardado();
  const r = await hacer();
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo).toBe(codigo);
  expect(await loGuardado()).toEqual(antes);
  return r;
}

const ultimos = async (n: number) => {
  const { rows: auditoria } = await sql<{
    actor: string;
    accion: string;
    recurso: string;
    antes: unknown;
    despues: unknown;
  }>`
    select actor, accion, recurso, antes, despues from auditoria.registro order by secuencia desc limit ${n}`.execute(
    entorno.dbDuena,
  );
  const { rows: eventos } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
    select tipo, version, datos from eventos.outbox order by seq desc limit 1`.execute(entorno.dbDuena);
  return { auditoria: auditoria.reverse(), evento: eventos[0] };
};

/** Lo que va a la auditoría: lo guardado, sin la diferencia, que se calcula con la configuración del momento. */
function loAuditado<T extends { diferenciaConLaConfiguracion: unknown }>(respuesta: T) {
  const { diferenciaConLaConfiguracion: _, ...guardado } = respuesta;
  return guardado;
}

/** Una promesa que se cumple desde afuera. */
function senal() {
  let dar = () => {};
  const dada = new Promise<void>((resolver) => {
    dar = resolver;
  });
  return { dar, dada };
}
/** Espera a que una transacción de esta base espere un candado: el orden no depende de cuánto tarde. */
const hayUnaEsperando = () =>
  expect
    .poll(
      async () =>
        (
          await entorno.base.pool.query(
            "select 1 from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())",
          )
        ).rowCount,
      { timeout: 10_000 },
    )
    .toBe(1);
let soltar = () => {};

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => ahora },
    tomaDePosesion: {
      actaDeLaRed,
      concesion,
    },
  });
  await sql`
    create schema prueba;
    create table prueba.actas_de_la_red (linea text primary key, fecha date not null, referencia text not null);
    grant usage on schema prueba to crm_app;
    grant select, insert on prueba.actas_de_la_red to crm_app`.execute(entorno.dbDuena);
});
beforeEach(async () => {
  alLeer = async () => {};
  soltar = () => {};
  ahora = AHORA_DEL_ACTA;
  concesion.tomaDePosesion = CONFIGURADA;
  // Las líneas son tres y cada una tiene una sola fila que no se borra: cada test arranca de cero, con la dueña.
  await sql`
    alter table trafico.tomas_de_posesion disable trigger user;
    alter table trafico.pedidos_de_toma_de_posesion disable trigger user;
    delete from trafico.tomas_de_posesion;
    delete from trafico.pedidos_de_toma_de_posesion;
    delete from prueba.actas_de_la_red;
    alter table trafico.tomas_de_posesion enable trigger user;
    alter table trafico.pedidos_de_toma_de_posesion enable trigger user`.execute(entorno.dbDuena);
  lecturas = 0;
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("cargar la hora contra el acta de la red", () => {
  it("REQ-TRA-001: la carga una persona con su respaldo y queda pendiente, con la fecha y la referencia del acta; todavía no rige", async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.db);
    expect(rows).toEqual([{ rol: "crm_app" }]);
    await confirmarLaRed("belgrano");
    const r = await cargar(ANA);
    expect(r.statusCode, r.body).toBe(201);
    const pedido = r.json();
    expect(r.headers.location).toBe(`${PEDIDOS}/${pedido.id}`);
    expect(pedido).toEqual({
      id: expect.stringMatching(/^ptp_/),
      empresaId: EMPRESA,
      linea: "belgrano",
      version: 1,
      ...ACTA,
      tomaDePosesion: "2027-03-01T10:30:00-03:00",
      respaldo: HORA.respaldo,
      ...SIN_CAMBIOS,
      motivo: null,
      estado: "pendiente",
      cargadoPor: "usuario:u-concesionario",
      cargadoEn: "2027-03-02T18:00:00.000Z",
      respondidoPor: null,
      respondidoEn: null,
      motivoDelDescarte: null,
      diferenciaConLaConfiguracion: { configurada: "2027-03-01T00:00:00-03:00", segundos: 37_800 },
    });
    expect((await pedir(ANA, "GET", `${PEDIDOS}/${pedido.id}`)).json()).toEqual(pedido);
    expect((await pedir(ANA, "GET", TOMAS)).json()).toEqual({ tomas: [] });
    const { auditoria, evento } = await ultimos(1);
    expect(auditoria).toEqual([
      {
        actor: "usuario:u-concesionario",
        accion: "crear",
        recurso: `trafico.pedido-de-toma-de-posesion/${pedido.id}`,
        antes: null,
        despues: loAuditado(pedido),
      },
    ]);
    expect(evento).toMatchObject({
      tipo: "trafico.toma-de-posesion-cargada",
      version: 1,
      datos: { pedidoId: pedido.id, empresaId: EMPRESA, linea: "belgrano", ...ACTA, version: 1 },
    });
  });

  it("REQ-TRA-001: sin acta confirmada, 409, aunque la tenga otra línea", async () => {
    await confirmarLaRed("urquiza");
    const r = await noGuardaNada(() => cargar(ANA), 409, "sin-acta-confirmada");
    expect(r.json().detail).toContain("belgrano");
    expect(lecturas).toBe(1);
  });

  it("REQ-TRA-001: con otra fecha que la del acta, 409 que dice cuál es", async () => {
    await confirmarLaRed("belgrano");
    for (const fechaDelActa of ["2027-02-28", "2027-03-02"]) {
      const r = await noGuardaNada(() => cargar(ANA, { fechaDelActa }), 409, "fecha-distinta-de-la-del-acta");
      expect(r.json().detail).toContain("2027-03-01");
    }
  });

  it("REQ-TRA-001: si la lectura falla, sale el error y nunca se toma como «sin acta»; cuando vuelve, se carga", async () => {
    await confirmarLaRed("belgrano");
    alLeer = async () => {
      throw new Error("se cayó la lectura de la red");
    };
    await noGuardaNada(() => cargar(ANA), 500, "error-interno");
    alLeer = async () => {};
    await cargada();
  });

  it("REQ-TRA-001: sin el puerto, ningún caso de uso escribe: 503, y no «sin acta»", async () => {
    await confirmarLaRed("belgrano");
    const id = await cargada();
    const { tomaDePosesion: _, ...sinPuerto } = entorno.dependencias;
    const antes = await loGuardado();
    const sinConexion = { estado: 503, codigo: "acta-de-la-red-sin-conexion" };
    await expect(cargarTomaDePosesion(sinPuerto, ANA, HORA)).rejects.toMatchObject(sinConexion);
    await expect(confirmarTomaDePosesion(sinPuerto, EVA, id)).rejects.toMatchObject(sinConexion);
    await expect(descartarTomaDePosesion(sinPuerto, EVA, id, { motivo: "x" })).rejects.toMatchObject(sinConexion);
    expect(await loGuardado()).toEqual(antes);
  });

  it("REQ-TRA-001: la hora no se completa sola: sin ella o sin respaldo no se guarda nada", async () => {
    await confirmarLaRed("belgrano");
    await noGuardaNada(() => cargar(ANA, { hora: undefined }), 400);
    await noGuardaNada(() => cargar(ANA, { hora: "" }), 400);
    await noGuardaNada(() => cargar(ANA, { hora: "24:00" }), 400);
    await noGuardaNada(() => cargar(ANA, { respaldo: undefined }), 400);
    await noGuardaNada(() => cargar(ANA, { respaldo: "   " }), 422, "toma-de-posesion-invalida");
    // Las 00:00 valen si alguien las carga.
    const r = await cargar(ANA, { hora: "00:00" });
    expect(r.json()).toMatchObject({
      tomaDePosesion: "2027-03-01T00:00:00-03:00",
      diferenciaConLaConfiguracion: null,
    });
  });

  it("REQ-TRA-001: una hora que todavía no pasó no se carga (422), tampoco como cambio; la del mismo instante, sí", async () => {
    await confirmarLaRed("belgrano");
    ahora = new Date("2027-03-01T10:29:59.999-03:00");
    const r = await noGuardaNada(() => cargar(ANA), 422, "toma-de-posesion-invalida");
    expect(r.json().errores).toEqual([{ campo: "hora", mensaje: expect.stringContaining("todavía no pasó") }]);
    ahora = new Date("2027-03-01T10:30:00-03:00");
    await fijada();
    await noGuardaNada(() => cargar(ANA, { hora: "10:31", motivo: "x" }), 422, "toma-de-posesion-invalida");
  });

  it("REQ-TRA-001: con el acta confirmándose en la red, la carga espera y lee su resultado, sin trabarse con la auditoría", async () => {
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    const laRed = entorno.db.transaction().execute(async (trx) => {
      await candadoDeLaRed("belgrano").execute(trx);
      adentro.dar();
      await sigue.dada;
      // Audita con su candado tomado, como la confirmación real: si la carga hubiera auditado antes, se trabarían.
      await auditar<TablasDeTrafico>(trx, {
        actor: "usuario:u-red",
        accion: "confirmar",
        recurso: "prueba.red/belgrano",
      });
      await sql`insert into prueba.actas_de_la_red values ('belgrano', '2027-03-01', 'Acta de TdP N.º 1')`.execute(trx);
    });
    await adentro.dada;
    const carga = cargar(ANA);
    await hayUnaEsperando();
    sigue.dar();
    await laRed;
    expect((await carga).statusCode).toBe(201);
  });

  it("REQ-TRA-001: dos cargas a la vez de una línea se ordenan: queda una sola y la otra recibe 409", async () => {
    await confirmarLaRed("belgrano");
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    alLeer = async () => {
      adentro.dar();
      await sigue.dada;
    };
    const primera = cargar(ANA);
    await adentro.dada;
    const segunda = cargar(EVA, { hora: "11:00" });
    await hayUnaEsperando();
    // La segunda espera el candado propio, antes de leer la red.
    expect(lecturas).toBe(1);
    sigue.dar();
    expect((await primera).statusCode).toBe(201);
    const r = await segunda;
    expect(r.statusCode).toBe(409);
    expect(r.json().codigo).toBe("toma-de-posesion-pendiente");
  });
});

describe("confirmar, cambiar y descartar", () => {
  it("REQ-TRA-001: quien la cargó no la confirma, tampoco con el id escrito de otra manera (403); la confirma otra persona y ahí rige", async () => {
    await confirmarLaRed("belgrano");
    const id = await cargada();
    await noGuardaNada(() => confirmar(ANA, id), 403, "separacion-de-funciones");
    await noGuardaNada(() => confirmar({ ...ANA, id: "U-Concesionario " }, id), 403, "separacion-de-funciones");

    const r = await confirmar(EVA, id);
    expect(r.statusCode, r.body).toBe(200);
    const toma = r.json();
    expect(toma).toEqual({
      id: expect.stringMatching(/^tdp_/),
      empresaId: EMPRESA,
      linea: "belgrano",
      version: 1,
      ...ACTA,
      tomaDePosesion: "2027-03-01T10:30:00-03:00",
      respaldo: HORA.respaldo,
      ...SIN_CAMBIOS,
      pedidoId: id,
      cargadaPor: "usuario:u-concesionario",
      confirmadaPor: "usuario:u-eva",
      confirmadaEn: "2027-03-02T18:00:00.000Z",
      diferenciaConLaConfiguracion: { configurada: "2027-03-01T00:00:00-03:00", segundos: 37_800 },
    });
    // El acta se leyó una sola vez, al cargar la hora.
    expect(lecturas).toBe(1);
    expect((await pedir(ANA, "GET", `${TOMAS}/${toma.id}`)).json()).toEqual(toma);
    expect((await pedir(ANA, "GET", TOMAS)).json()).toEqual({ tomas: [toma] });
    expect((await pedir(ANA, "GET", `${PEDIDOS}/${id}`)).json()).toMatchObject({
      estado: "confirmado",
      respondidoPor: "usuario:u-eva",
    });
    const { auditoria, evento } = await ultimos(2);
    expect(auditoria.map(({ actor, accion, recurso }) => [actor, accion, recurso])).toEqual([
      ["usuario:u-eva", "confirmar", `trafico.pedido-de-toma-de-posesion/${id}`],
      ["usuario:u-eva", "crear", `trafico.toma-de-posesion/${toma.id}`],
    ]);
    expect(auditoria[1]).toMatchObject({ antes: null, despues: loAuditado(toma) });
    expect(evento).toEqual({
      tipo: "trafico.toma-de-posesion-fijada",
      version: 1,
      datos: {
        tomaDePosesionId: toma.id,
        pedidoId: id,
        empresaId: EMPRESA,
        linea: "belgrano",
        version: 1,
        ...ACTA,
        tomaDePosesion: "2027-03-01T10:30:00-03:00",
        anterior: null,
        respaldo: HORA.respaldo,
        motivo: null,
        ...SIN_CAMBIOS,
      },
    });
    await noGuardaNada(() => confirmar(EVA, id), 409, "pedido-ya-respondido");
    await noGuardaNada(() => descartar(EVA, id), 409, "pedido-ya-respondido");
  });

  it("REQ-TRA-001: cambiarla exige motivo y otra persona, sigue en la misma fila y deja el historial", async () => {
    await confirmarLaRed("belgrano");
    const primera = await fijada();
    await noGuardaNada(() => cargar(EVA, { hora: "11:15" }), 422, "toma-de-posesion-invalida");
    await noGuardaNada(() => cargar(EVA, { hora: "11:15", motivo: "  " }), 422, "toma-de-posesion-invalida");
    await noGuardaNada(
      () => cargar(EVA, { fechaDelActa: "2027-03-02", motivo: "x" }),
      409,
      "fecha-distinta-de-la-del-acta",
    );

    const motivo = "El acta complementaria corrige la hora";
    const r = await cargar(EVA, { hora: "11:15", motivo });
    expect(r.statusCode, r.body).toBe(201);
    const cambio = r.json();
    expect(cambio).toMatchObject({ version: 2, motivo, estado: "pendiente" });
    // Hasta que se confirma rige la anterior.
    expect((await pedir(ANA, "GET", `${TOMAS}/${primera.id}`)).json()).toEqual(primera);
    await noGuardaNada(() => confirmar(EVA, cambio.id), 403, "separacion-de-funciones");

    const segunda = (await confirmar(ANA, cambio.id)).json();
    expect(segunda).toMatchObject({ id: primera.id, version: 2, tomaDePosesion: "2027-03-01T11:15:00-03:00" });
    expect((await pedir(ANA, "GET", TOMAS)).json()).toEqual({ tomas: [segunda] });
    const { auditoria, evento } = await ultimos(1);
    expect(auditoria[0]).toMatchObject({
      accion: "modificar",
      antes: loAuditado(primera),
      despues: loAuditado(segunda),
    });
    expect(evento?.datos).toMatchObject({ version: 2, motivo, anterior: "2027-03-01T10:30:00-03:00" });
    const historial = await pedir(ANA, "GET", `${PEDIDOS}?linea=belgrano&estado=confirmado`);
    expect(
      historial.json().pedidos.map((p: { version: number; tomaDePosesion: string }) => [p.version, p.tomaDePosesion]),
    ).toEqual([
      [2, "2027-03-01T11:15:00-03:00"],
      [1, "2027-03-01T10:30:00-03:00"],
    ]);
  });

  it("REQ-TRA-001: si cambia la configuración entre la carga y la respuesta, el «antes» de la auditoría es el «despues» anterior", async () => {
    await confirmarLaRed("belgrano");
    const id = await cargada();
    concesion.tomaDePosesion = new Date("2027-03-01T10:30:00-03:00");
    const primera = await confirmar(EVA, id);
    // La respuesta sí la calcula con la configuración de ahora.
    expect(primera.json()).toMatchObject({ diferenciaConLaConfiguracion: null });
    concesion.tomaDePosesion = CONFIGURADA;
    const cambio = await cargada({ hora: "11:15", motivo: "El acta complementaria corrige la hora" });
    concesion.tomaDePosesion = new Date("2027-03-01T11:15:00-03:00");
    expect((await confirmar(EVA, cambio)).statusCode).toBe(200);
    const descartada = await cargada({ hora: "12:00", motivo: "Otra corrección" });
    concesion.tomaDePosesion = CONFIGURADA;
    expect((await descartar(EVA, descartada)).statusCode).toBe(200);

    const { auditoria } = await ultimos(8);
    expect(auditoria.map(({ accion }) => accion)).toEqual([
      "crear",
      "confirmar",
      "crear",
      "crear",
      "confirmar",
      "modificar",
      "crear",
      "descartar",
    ]);
    // La cadena no se corrige: entre un registro y el siguiente del mismo recurso no hay un cambio que nadie hizo.
    const ultimo = new Map<string, unknown>();
    for (const { recurso, antes, despues } of auditoria) {
      expect(antes).toEqual(ultimo.get(recurso) ?? null);
      ultimo.set(recurso, despues);
    }
    expect(JSON.stringify(auditoria)).not.toContain("diferenciaConLaConfiguracion");
  });

  it("REQ-TRA-001: una hora pendiente frena otra carga de la línea, no la de otra línea; se descarta con motivo y se vuelve a cargar", async () => {
    await confirmarLaRed("belgrano");
    await confirmarLaRed("urquiza");
    const id = await cargada();
    await noGuardaNada(() => cargar(EVA, { hora: "12:00" }), 409, "toma-de-posesion-pendiente");
    await cargada({ linea: "urquiza" });
    await noGuardaNada(() => descartar(ANA, id, " "), 422, "toma-de-posesion-invalida");
    const r = await descartar(ANA, id, "Error de carga");
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ estado: "descartado", motivoDelDescarte: "Error de carga" });
    const { auditoria, evento } = await ultimos(1);
    expect(auditoria[0]).toMatchObject({
      accion: "descartar",
      antes: { estado: "pendiente" },
      despues: loAuditado(r.json()),
    });
    expect(evento).toMatchObject({ tipo: "trafico.toma-de-posesion-descartada", datos: { pedidoId: id } });
    await noGuardaNada(() => confirmar(EVA, id), 409, "pedido-ya-respondido");
    expect((await fijada({ hora: "12:00" })).version).toBe(1);
  });

  it("REQ-TRA-001: dos confirmaciones a la vez: una fija la hora y la otra recibe 409", async () => {
    await confirmarLaRed("belgrano");
    const id = await cargada();
    const tercera: Usuario = { ...ANA, id: "u-tercera" };
    const respuestas = await Promise.all([confirmar(EVA, id), confirmar(tercera, id)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });
});

describe("quién puede", () => {
  it.each(AJENOS)(
    "REQ-TRA-001: $id ($roles de $empresa) recibe 403 al cargar, confirmar y descartar",
    async (usuario) => {
      await confirmarLaRed("belgrano");
      // Antes de mirar el cuerpo: no se entera de qué datos se aceptan.
      await noGuardaNada(() => cargar(usuario), 403);
      await noGuardaNada(() => pedir(usuario, "POST", PEDIDOS, { linea: "belgrano" }), 403);
      const id = await cargada();
      await noGuardaNada(() => confirmar(usuario, id), 403);
      await noGuardaNada(() => descartar(usuario, id), 403);
    },
  );

  it("REQ-TRA-001: un usuario de otra empresa no ve nada y recibe 404 por id, para leer y para escribir; sin token, 401", async () => {
    await confirmarLaRed("belgrano");
    const toma = await fijada();
    const id = await cargada({ motivo: "Otra hora" });
    for (const usuario of [USUARIOS.otraEmpresa, concesionarioDe("otra-concesionaria"), USUARIOS.subcontratista]) {
      expect((await pedir(usuario, "GET", TOMAS)).json()).toEqual({ tomas: [] });
      expect((await pedir(usuario, "GET", PEDIDOS)).json()).toEqual({ pedidos: [], siguiente: null });
      await noGuardaNada(() => pedir(usuario, "GET", `${TOMAS}/${toma.id}`), 404);
      await noGuardaNada(() => pedir(usuario, "GET", `${PEDIDOS}/${id}`), 404);
      await noGuardaNada(() => confirmar(usuario, id), 404);
      await noGuardaNada(() => descartar(usuario, id), 404);
      await noGuardaNada(() => cargar(usuario), 403);
    }
    for (const [metodo, url] of [
      ["GET", TOMAS],
      ["GET", `${TOMAS}/${toma.id}`],
      ["GET", PEDIDOS],
      ["POST", PEDIDOS],
      ["GET", `${PEDIDOS}/${id}`],
      ["POST", `${PEDIDOS}/${id}/confirmacion`],
      ["POST", `${PEDIDOS}/${id}/descarte`],
    ] as const) {
      expect((await pedir(null, metodo, url)).statusCode, `${metodo} ${url}`).toBe(401);
    }
  });

  it("REQ-TRA-001: con otra línea a cargo, 404 y no la ve; un id que no existe, 404", async () => {
    await confirmarLaRed("urquiza");
    const toma = await fijada({ linea: "urquiza" });
    const id = await cargada({ linea: "urquiza", motivo: "Otra hora" });
    const deBelgrano = USUARIOS.deBelgrano;
    await noGuardaNada(() => cargar(deBelgrano, { linea: "urquiza" }), 404);
    await noGuardaNada(() => confirmar(deBelgrano, id), 404);
    await noGuardaNada(() => pedir(deBelgrano, "GET", `${TOMAS}/${toma.id}`), 404);
    expect((await pedir(deBelgrano, "GET", TOMAS)).json()).toEqual({ tomas: [] });
    expect((await pedir(ANA, "GET", `${TOMAS}?linea=belgrano`)).json()).toEqual({ tomas: [] });
    await noGuardaNada(() => pedir(ANA, "GET", `${TOMAS}/tdp_x`), 404);
    await noGuardaNada(() => confirmar(ANA, "ptp_x"), 404);
  });

  it("REQ-TRA-001: la autoridad la lee y no la escribe", async () => {
    await confirmarLaRed("belgrano");
    const toma = await fijada();
    expect((await pedir(USUARIOS.cnrt, "GET", TOMAS)).json()).toEqual({ tomas: [toma] });
    await noGuardaNada(() => cargar(USUARIOS.cnrt), 403);
  });

  it("REQ-TRA-001: los pedidos salen de a páginas, los últimos primero", async () => {
    await confirmarLaRed("belgrano");
    for (const hora of ["10:00", "10:10", "10:20"]) await descartar(ANA, await cargada({ hora }));
    const horas = (r: Awaited<ReturnType<typeof pedir>>) =>
      r.json().pedidos.map((p: { tomaDePosesion: string }) => p.tomaDePosesion.slice(11, 16));
    const primera = await pedir(ANA, "GET", `${PEDIDOS}?limite=2`);
    expect(horas(primera)).toEqual(["10:20", "10:10"]);
    const segunda = await pedir(ANA, "GET", `${PEDIDOS}?limite=2&despuesDe=${primera.json().siguiente}`);
    expect(horas(segunda)).toEqual(["10:00"]);
    expect(segunda.json().siguiente).toBeNull();
  });

  it("REQ-TRA-001: `despuesDe` con el id de un pedido ajeno contesta lo mismo que con uno que no existe", async () => {
    await confirmarLaRed("belgrano");
    await confirmarLaRed("urquiza");
    const propio = await cargada();
    const ajeno = await cargada({ linea: "urquiza" });
    const despuesDe = async (usuario: Usuario, id: string) => {
      const r = await pedir(usuario, "GET", `${PEDIDOS}?despuesDe=${id}`);
      return [r.statusCode, r.json()];
    };
    const inexistente = "ptp_00000000-0000-4000-8000-000000000000";
    // Por la línea: ve el suyo, que es anterior al ajeno.
    const { deBelgrano } = USUARIOS;
    expect((await pedir(deBelgrano, "GET", PEDIDOS)).json().pedidos).toMatchObject([{ id: propio }]);
    expect(await despuesDe(deBelgrano, ajeno)).toEqual(await despuesDe(deBelgrano, inexistente));
    // Con uno que sí ve, sigue desde ahí.
    expect((await despuesDe(ANA, ajeno))[1].pedidos).toMatchObject([{ id: propio }]);
  });
});

describe("la documentación de las rutas", () => {
  it("REQ-PLA-003: los textos libres de la toma de posesión piden en OpenAPI no escribir datos de personas", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: Esquema }> } }>>;
    };
    type Esquema = { properties?: Record<string, { enum?: unknown; pattern?: string; description?: string }> };
    const libres = Object.entries(paths)
      .filter(([ruta]) => ruta.startsWith(PEDIDOS) || ruta.startsWith(TOMAS))
      .flatMap(([ruta, metodos]) =>
        Object.values(metodos).flatMap((m) =>
          Object.entries(m.requestBody?.content["application/json"]?.schema.properties ?? {})
            .filter(([, e]) => !e.enum && !e.pattern)
            .map(([campo, e]) => [ruta, campo, /no escribas nombres ni datos de personas/i.test(e.description ?? "")]),
        ),
      );
    expect(libres.sort()).toEqual([
      [PEDIDOS, "motivo", true],
      [PEDIDOS, "respaldo", true],
      [`${PEDIDOS}/{id}/descarte`, "motivo", true],
    ]);
  });
});
