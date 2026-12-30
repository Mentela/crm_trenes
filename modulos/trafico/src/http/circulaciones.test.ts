// Las circulaciones y su máquina de estados (T2-05; REQ-TRA-004, REQ-TRA-036 y REQ-TRA-001; técnico 9.1.1 a 9.1.3 y
// 9.2.1; contrato 5.5.2 y 7.2.10.2), por ruta, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR
// 0011). Lo que llega del STC entra por el caso de uso, en una transacción como la de un suscriptor: su contrato lo fijan
// T2-12 y T2-13.
import { enTransaccion, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cargarTomaDePosesion, confirmarTomaDePosesion, transicionarCirculacion } from "../aplicacion/index.ts";
import type { InformeDeTransicion } from "../dominio/circulaciones.ts";
import { concesionarioDe, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const CIRCULACIONES = "/trafico/circulaciones";
const PEDIDOS = "/trafico/pedidos-de-toma-de-posesion";
const EMPRESA = "concesionaria";
const TREN = {
  linea: "belgrano",
  ramal: "c3",
  tren: "5012",
  operadorEmpresaId: "operador-ejemplo",
  salidaProgramada: "2027-03-01T12:00:00-03:00",
};

const ANA = USUARIOS.concesionario;
const EVA: Usuario = { ...ANA, id: "u-eva", nombre: "u-eva" };
const operadorDe = (empresa: string, empresas: Usuario["alcance"]["empresas"] = [empresa]): Usuario => ({
  id: `u-${empresa}`,
  nombre: `u-${empresa}`,
  empresa,
  roles: ["operador"],
  alcance: { empresas, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const OPERADOR = operadorDe("operador-ejemplo");
/** Otro operador, que además tiene a los dos y a la concesionaria en su alcance: igual no ve lo ajeno. */
const OTRO_OPERADOR = operadorDe("operador-dos", ["operador-dos", "operador-ejemplo", EMPRESA]);
const SUBCONTRATISTA = USUARIOS.subcontratista;

const AHORA = new Date("2027-03-02T15:00:00-03:00");
let ahora = AHORA;
let entorno: Entorno;
let soltar = () => {};

const pedir = async (usuario: Usuario | null, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(payload ? { payload } : {}),
  });
const programar = (usuario: Usuario, cambios: object = {}) =>
  pedir(usuario, "POST", CIRCULACIONES, { ...TREN, ...cambios });
const cargar = (usuario: Usuario, id: string, estado: string, horaDelHecho: string, mas: object = {}) =>
  pedir(usuario, "POST", `${CIRCULACIONES}/${id}/transiciones`, { estado, horaDelHecho, ...mas });
const informar = (usuario: Usuario, id: string, estado: string, horaDelHecho: string, mas: object = {}) =>
  pedir(usuario, "POST", `${CIRCULACIONES}/${id}/informes-del-operador`, { estado, horaDelHecho, ...mas });
const leer = async (id: string, usuario = ANA) => (await pedir(usuario, "GET", `${CIRCULACIONES}/${id}`)).json();
const delStc = (id: string, estado: InformeDeTransicion["estado"], horaDelHecho: string) =>
  enTransaccion(entorno.db, (trx) =>
    transicionarCirculacion(trx, entorno.dependencias, { tipo: "stc" }, id, { estado, horaDelHecho }),
  );

async function programada(cambios: object = {}): Promise<string> {
  const r = await programar(ANA, cambios);
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id;
}

/** La hora del 1 de marzo de 2027. */
const alas = (hora: string) => `2027-03-01T${hora}:00-03:00`;
const HASTA_LA_MARCHA = ["alistada", "lista_para_partir", "con_auv", "en_marcha"] as const;
/** Una circulación en marcha, con cada paso a la hora dada. */
async function enMarcha(horas: readonly [string, string, string, string], cambios: object = {}): Promise<string> {
  const id = await programada(cambios);
  for (const [i, estado] of HASTA_LA_MARCHA.entries()) {
    const r = await cargar(ANA, id, estado, alas(horas[i] as string));
    expect(r.statusCode, r.body).toBe(201);
  }
  return id;
}

/** Fija la hora de la toma de posesión entre dos personas, por los casos de uso de T2-87. */
const cargarLaToma = async (hora: string, linea = "belgrano", motivo: string | null = null) =>
  (
    await cargarTomaDePosesion(entorno.dependencias, ANA, {
      linea,
      fechaDelActa: "2027-03-01",
      hora,
      respaldo: "Acta de TdP N.º 1",
      motivo,
    })
  ).id;
const fijarLaToma = async (hora: string, linea = "belgrano", motivo: string | null = null) =>
  confirmarTomaDePosesion(entorno.dependencias, EVA, await cargarLaToma(hora, linea, motivo));

const pedirCambio = (hora: string) =>
  pedir(ANA, "POST", PEDIDOS, {
    linea: "belgrano",
    fechaDelActa: "2027-03-01",
    hora,
    respaldo: "Nota 2",
    motivo: "El acta complementaria corrige la hora",
  });

const pertenencias = async (id: string) => {
  const { pertenencia, transiciones } = await leer(id);
  return [pertenencia, transiciones.map((t: { pertenencia: string | null }) => t.pertenencia)];
};

async function loGuardado() {
  const { rows } = await sql`
    select (select count(*)::int from trafico.circulaciones) as circulaciones,
           (select count(*)::int from trafico.transiciones_de_circulacion) as transiciones,
           (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from trafico.pedidos_de_toma_de_posesion p) as pedidos,
           (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from trafico.tomas_de_posesion t) as tomas,
           (select count(*)::int from auditoria.registro) as auditoria,
           (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena);
  return rows[0];
}
async function noGuardaNada(hacer: () => ReturnType<typeof pedir>, estado: number, codigo?: string) {
  const antes = await loGuardado();
  const r = await hacer();
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo).toBe(codigo);
  expect(await loGuardado()).toEqual(antes);
  return r;
}

const ultimos = async (n: number) => {
  const { rows: auditoria } = await sql<Record<string, unknown>>`
    select actor, accion, recurso, antes, despues from auditoria.registro order by secuencia desc limit ${n}`.execute(
    entorno.dbDuena,
  );
  const { rows: eventos } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
    select tipo, version, datos from eventos.outbox order by seq desc limit ${n}`.execute(entorno.dbDuena);
  return { auditoria: auditoria.reverse(), eventos: eventos.reverse() };
};

function senal() {
  let dar = () => {};
  const dada = new Promise<void>((resolver) => {
    dar = resolver;
  });
  return { dar, dada };
}
/** Espera a que una sola conexión de esta base espere un candado de ese tipo: el orden no depende de cuánto tarde. */
const hayUnaEsperando = (advisory: boolean) =>
  expect
    .poll(
      async () =>
        (
          await entorno.base.pool.query(
            `select 1 from pg_locks l join pg_stat_activity a using (pid)
              where not l.granted and (l.locktype = 'advisory') = $1 and a.datname = current_database()`,
            [advisory],
          )
        ).rowCount,
      { timeout: 10_000 },
    )
    .toBe(1);

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => ahora },
    tomaDePosesion: {
      actaDeLaRed: async () => ({ fechaDelActa: "2027-03-01", referenciaDelActa: "Acta de TdP N.º 1" }),
      concesion: { empresa: EMPRESA, tomaDePosesion: new Date("2027-03-01T00:00:00-03:00") },
    },
  });
});
beforeEach(async () => {
  ahora = AHORA;
  soltar = () => {};
  // Nada se borra: cada test arranca de cero con la dueña y los triggers apagados.
  await sql`
    set session_replication_role = replica;
    delete from trafico.transiciones_de_circulacion;
    delete from trafico.circulaciones;
    delete from trafico.tomas_de_posesion;
    delete from trafico.pedidos_de_toma_de_posesion;
    set session_replication_role = default`.execute(entorno.dbDuena);
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("la máquina de estados", () => {
  it.each(["belgrano", "san-martin", "urquiza"])(
    "REQ-TRA-004: en %s una circulación sigue la misma máquina de estados, y cada paso guarda quién, cuándo y desde qué fuente",
    async (linea) => {
      const r = await programar(ANA, { linea });
      expect(r.statusCode, r.body).toBe(201);
      const { id } = r.json();
      expect(r.headers.location).toBe(`${CIRCULACIONES}/${id}`);
      expect((await informar(OPERADOR, id, "alistada", alas("10:00"))).statusCode).toBe(201);
      expect((await informar(OPERADOR, id, "lista_para_partir", alas("11:00"))).statusCode).toBe(201);
      await delStc(id, "con_auv", alas("11:50"));
      await delStc(id, "en_marcha", alas("12:01"));
      expect((await informar(OPERADOR, id, "arribada", alas("18:00"))).statusCode).toBe(201);
      const cerrada = await cargar(ANA, id, "cerrada", alas("18:30"));
      expect(cerrada.statusCode, cerrada.body).toBe(201);

      expect(cerrada.json()).toMatchObject({
        id: expect.stringMatching(/^cir_/),
        empresaId: EMPRESA,
        ...TREN,
        linea,
        estado: "cerrada",
        programadaPor: "usuario:u-concesionario",
        programadaEn: "2027-03-02T15:00:00-03:00",
      });
      expect(cerrada.json()).toEqual(await leer(id));
      const pasos = cerrada.json().transiciones as Record<string, string>[];
      expect(pasos.map((t) => [t.orden, t.desde, t.hacia, t.fuente, t.informadaPor, t.horaDelHecho])).toEqual([
        [1, null, "programada", "cct", "usuario:u-concesionario", "2027-03-02T15:00:00-03:00"],
        [2, "programada", "alistada", "operador", "usuario:u-operador-ejemplo", alas("10:00")],
        [3, "alistada", "lista_para_partir", "operador", "usuario:u-operador-ejemplo", alas("11:00")],
        [4, "lista_para_partir", "con_auv", "stc", "sistema:stc", alas("11:50")],
        [5, "con_auv", "en_marcha", "stc", "sistema:stc", alas("12:01")],
        [6, "en_marcha", "arribada", "operador", "usuario:u-operador-ejemplo", alas("18:00")],
        [7, "arribada", "cerrada", "carga_manual", "usuario:u-concesionario", alas("18:30")],
      ]);
    },
  );

  it("REQ-TRA-004: una transición no permitida se rechaza con el motivo y no guarda nada", async () => {
    const id = await programada();
    const salto = await noGuardaNada(() => cargar(ANA, id, "en_marcha", alas("12:00")), 409, "transicion-no-permitida");
    expect(salto.json().detail).toBe(
      "No puede pasar a «en marcha»: desde «programada» solo pasa a «alistada» o «cancelada»",
    );
    await expect(delStc(id, "arribada", alas("12:00"))).rejects.toMatchObject({ codigo: "transicion-no-permitida" });
    expect((await cargar(ANA, id, "cancelada", alas("12:00"), { motivo: "Sin locomotora" })).statusCode).toBe(201);
    const final = await noGuardaNada(() => cargar(ANA, id, "alistada", alas("12:00")), 409, "transicion-no-permitida");
    expect(final.json().detail).toBe("No puede pasar a «alistada»: «cancelada» es un estado final");
  });

  it("REQ-TRA-004: una persona dice por qué cancela, y una hora que no existe o sin huso no se guarda", async () => {
    const id = await programada();
    const sinMotivo = await noGuardaNada(
      () => cargar(ANA, id, "cancelada", alas("12:00"), { motivo: "  " }),
      422,
      "circulacion-invalida",
    );
    expect(sinMotivo.json().errores).toEqual([{ campo: "motivo", mensaje: "Decí por qué se cancela" }]);
    await noGuardaNada(() => cargar(ANA, id, "alistada", "2027-02-30T12:00:00-03:00"), 422, "circulacion-invalida");
    await noGuardaNada(() => cargar(ANA, id, "alistada", "2027-03-01T12:00:00"), 400);
    await noGuardaNada(() => cargar(ANA, id, "programada", alas("12:00")), 400);
    await noGuardaNada(() => programar(ANA, { salidaProgramada: "2027-02-30T12:00:00Z" }), 422, "circulacion-invalida");
    await noGuardaNada(() => programar(ANA, { ramal: "C 3" }), 400);
  });

  it("REQ-TRA-004: cada paso se audita y publica trafico.circulacion.transicion, sin el motivo, que se lee por la ruta", async () => {
    const id = await programada();
    const alta = await ultimos(1);
    expect(alta.auditoria).toEqual([
      {
        actor: "usuario:u-concesionario",
        accion: "crear",
        recurso: `trafico.circulacion/${id}`,
        antes: null,
        despues: {
          id,
          empresaId: EMPRESA,
          ...TREN,
          programadaPor: "usuario:u-concesionario",
          programadaEn: "2027-03-02T15:00:00-03:00",
          estado: "programada",
        },
      },
    ]);
    expect(alta.eventos[0]).toMatchObject({
      tipo: "trafico.circulacion.transicion",
      version: 1,
      datos: { circulacionId: id, orden: 1, desde: null, hacia: "programada", fuente: "cct", pertenencia: null },
    });

    const r = await cargar(ANA, id, "cancelada", alas("12:00"), { motivo: "SIN-LOCOMOTORA" });
    const { pertenencia, ...paso } = r.json().transiciones[1];
    expect(paso.motivo).toBe("SIN-LOCOMOTORA");
    const { auditoria, eventos } = await ultimos(1);
    // De quién es el hecho no se audita: depende de la toma de posesión, que puede fijarse después.
    expect(auditoria).toEqual([
      {
        actor: "usuario:u-concesionario",
        accion: "transicionar",
        recurso: `trafico.circulacion/${id}`,
        antes: { estado: "programada" },
        despues: { estado: "cancelada", transicion: paso },
      },
    ]);
    expect(eventos).toEqual([
      {
        tipo: "trafico.circulacion.transicion",
        version: 1,
        datos: {
          circulacionId: id,
          transicionId: paso.id,
          empresaId: EMPRESA,
          ...TREN,
          orden: 2,
          desde: "programada",
          hacia: "cancelada",
          fuente: "carga_manual",
          horaDelHecho: alas("12:00"),
          horaDeRecepcion: "2027-03-02T15:00:00-03:00",
          pertenencia,
        },
      },
    ]);
  });

  it("REQ-TRA-004: dos personas informan lo mismo a la vez: queda un solo paso y la otra recibe 409", async () => {
    const id = await programada();
    const respuestas = await Promise.all([
      cargar(ANA, id, "alistada", alas("10:00")),
      cargar(EVA, id, "alistada", alas("10:00")),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await leer(id)).transiciones).toHaveLength(2);
  });
});

describe("la fuente y quién informa", () => {
  it("REQ-TRA-004: la fuente sale del canal: un cuerpo que declara otra no la cambia", async () => {
    const id = await programada();
    const falsa = { fuente: "stc", informadaPor: "sistema:stc", canal: "stc" };
    const delOperador = await informar(OPERADOR, id, "alistada", alas("10:00"), falsa);
    expect(delOperador.json().transiciones.at(-1)).toMatchObject({
      fuente: "operador",
      informadaPor: "usuario:u-operador-ejemplo",
    });
    const aMano = await cargar(ANA, id, "lista_para_partir", alas("10:30"), falsa);
    expect(aMano.json().transiciones.at(-1)).toMatchObject({
      fuente: "carga_manual",
      informadaPor: "usuario:u-concesionario",
    });
  });

  it("REQ-TRA-004: un operador recibe 403 si pide «con AUV», «en marcha», «cerrada» o «cancelada»", async () => {
    const id = await programada();
    for (const estado of ["con_auv", "en_marcha", "cerrada", "cancelada"]) {
      const r = await noGuardaNada(() => informar(OPERADOR, id, estado, alas("12:00"), { motivo: "x" }), 403);
      expect(r.json().detail).toContain("control de tráfico");
    }
  });

  it("REQ-TRA-004: la carga manual es de la concesionaria: el operador del tren y un subcontratista reciben 403, y programar también", async () => {
    const id = await programada();
    const operadorConcesionario: Usuario = { ...OPERADOR, roles: ["operador", "concesionario"] };
    const otraConcesionaria: Usuario = { ...ANA, id: "u-otra", empresa: "otra-concesionaria" };
    for (const usuario of [OPERADOR, SUBCONTRATISTA, operadorConcesionario, otraConcesionaria, USUARIOS.cnrt]) {
      for (const estado of ["alistada", "con_auv", "en_marcha", "cerrada", "cancelada"]) {
        await noGuardaNada(() => cargar(usuario, id, estado, alas("12:00")), 403);
      }
      // Antes de mirar el cuerpo: no se entera de qué datos se aceptan.
      await noGuardaNada(() => pedir(usuario, "POST", CIRCULACIONES, { linea: "belgrano" }), 403);
    }
    // La ruta del operador no es de la concesionaria ni de un subcontratista: la fuente sería falsa.
    for (const usuario of [ANA, SUBCONTRATISTA]) {
      await noGuardaNada(() => informar(usuario, id, "alistada", alas("12:00")), 403);
    }
  });

  it("REQ-TRA-004: con dos operadores, cada uno informa y ve solo lo suyo, por cualquier ruta", async () => {
    const delUno = await programada();
    const delDos = await programada({ operadorEmpresaId: "operador-dos", tren: "7001" });
    for (const hacer of [
      () => informar(OTRO_OPERADOR, delUno, "alistada", alas("10:00")),
      () => cargar(OTRO_OPERADOR, delUno, "alistada", alas("10:00")),
      () => pedir(OTRO_OPERADOR, "GET", `${CIRCULACIONES}/${delUno}`),
      () => informar(OPERADOR, delDos, "alistada", alas("10:00")),
      () => cargar(OPERADOR, delDos, "alistada", alas("10:00")),
    ]) {
      await noGuardaNada(hacer, 404);
    }
    expect((await informar(OTRO_OPERADOR, delDos, "alistada", alas("10:00"))).statusCode).toBe(201);
    const vistas = async (usuario: Usuario) =>
      (await pedir(usuario, "GET", CIRCULACIONES)).json().circulaciones.map((c: { id: string }) => c.id);
    expect(await vistas(OPERADOR)).toEqual([delUno]);
    expect(await vistas(OTRO_OPERADOR)).toEqual([delDos]);
    expect(await vistas(ANA)).toEqual([delDos, delUno]);
  });
});

describe("la toma de posesión de la línea", () => {
  it("REQ-TRA-001: antes de fijar la hora nada se rechaza ni es propio: queda pendiente, con la hora del hecho y la de carga", async () => {
    // Programar se admite antes del acta, y no es un hecho de la operación.
    ahora = new Date("2027-02-20T09:00:00-03:00");
    const id = await programada();
    expect(await pertenencias(id)).toEqual([null, [null]]);

    ahora = new Date("2027-03-01T13:00:00-03:00");
    expect((await cargar(ANA, id, "alistada", alas("10:00"))).statusCode).toBe(201);
    expect((await informar(OPERADOR, id, "lista_para_partir", alas("11:00"))).statusCode).toBe(201);
    const { transiciones, pertenencia } = await delStc(id, "con_auv", alas("11:50"));
    expect(pertenencia).toBe("pendiente");
    expect(transiciones.slice(1).map((t) => [t.fuente, t.horaDelHecho, t.horaDeRecepcion, t.pertenencia])).toEqual([
      ["carga_manual", alas("10:00"), alas("13:00"), "pendiente"],
      ["operador", alas("11:00"), alas("13:00"), "pendiente"],
      ["stc", alas("11:50"), alas("13:00"), "pendiente"],
    ]);
    expect((await ultimos(1)).eventos[0]?.datos).toMatchObject({ pertenencia: "pendiente" });
  });

  it("REQ-TRA-001: al fijar la hora, lo posterior o del mismo instante pasa a propio y lo anterior queda de BCyL, aunque se haya cargado todo después", async () => {
    const antes = await enMarcha(["08:00", "08:30", "08:50", "10:29"]);
    const cruza = await enMarcha(["09:00", "09:30", "10:30", "10:31"]);
    const despues = await enMarcha(["10:30", "10:40", "10:50", "11:00"]);
    const enOtraLinea = await enMarcha(["10:30", "10:40", "10:50", "11:00"], { linea: "urquiza" });
    const guardadas = () =>
      sql`select * from trafico.transiciones_de_circulacion order by id`.execute(entorno.dbDuena).then((r) => r.rows);
    const filas = await guardadas();

    // Cargada y sin confirmar, todavía no rige.
    const pedido = await cargarLaToma("10:30");
    expect(await pertenencias(despues)).toEqual(["pendiente", [null, ...Array(4).fill("pendiente")]]);
    await confirmarTomaDePosesion(entorno.dependencias, EVA, pedido);

    expect(await pertenencias(antes)).toEqual(["bcyl", [null, "bcyl", "bcyl", "bcyl", "bcyl"]]);
    // Ya operaba antes: no cuenta como propia, aunque cada hecho posterior sí lo es.
    expect(await pertenencias(cruza)).toEqual(["bcyl", [null, "bcyl", "bcyl", "propia", "propia"]]);
    expect(await pertenencias(despues)).toEqual(["propia", [null, "propia", "propia", "propia", "propia"]]);
    expect((await pertenencias(enOtraLinea))[0]).toBe("pendiente");
    const { circulaciones } = (await pedir(ANA, "GET", `${CIRCULACIONES}?linea=belgrano`)).json();
    expect(circulaciones.map((c: { id: string; pertenencia: string }) => [c.id, c.pertenencia])).toEqual([
      [despues, "propia"],
      [cruza, "bcyl"],
      [antes, "bcyl"],
    ]);
    // Fijar la hora no toca lo guardado.
    expect(await guardadas()).toEqual(filas);
  });

  it("REQ-TRA-001: con la hora fijada cuenta la del hecho y no la de carga, por los tres canales", async () => {
    await fijarLaToma("10:30");
    const id = await programada();
    await informar(OPERADOR, id, "alistada", alas("10:29"));
    await cargar(ANA, id, "lista_para_partir", alas("10:30"));
    await delStc(id, "con_auv", "2027-03-01T10:29:59.999-03:00");
    expect((await ultimos(1)).eventos[0]?.datos).toMatchObject({ pertenencia: "bcyl" });
    await delStc(id, "en_marcha", alas("10:31"));
    expect((await ultimos(1)).eventos[0]?.datos).toMatchObject({ pertenencia: "propia" });
    expect(await pertenencias(id)).toEqual(["bcyl", [null, "bcyl", "propia", "bcyl", "propia"]]);
  });

  it("REQ-TRA-001: correr la hora más tarde que un hecho propio da 409; hasta ese instante se puede, y más temprano también", async () => {
    await fijarLaToma("10:30");
    const id = await enMarcha(["10:00", "11:00", "11:10", "11:20"]);
    const r = await noGuardaNada(() => pedirCambio("11:11"), 409, "circulaciones-propias-antes");
    expect(r.json().detail).toBe("2 hechos propios de la línea quedarían antes de 2027-03-01T11:11:00-03:00");
    // El hecho del mismo instante sigue siendo propio. Lo de otra línea y lo programado no cuentan.
    ahora = new Date("2027-03-01T10:45:00-03:00");
    await programada();
    ahora = AHORA;
    await fijarLaToma("10:30", "urquiza");
    await enMarcha(["10:40", "10:41", "10:42", "10:43"], { linea: "urquiza" });
    await fijarLaToma("11:00", "belgrano", "Corrige");
    expect(await pertenencias(id)).toEqual(["bcyl", [null, "bcyl", "propia", "propia", "propia"]]);
    // Más temprano: lo que quedó después pasa a propio.
    await fijarLaToma("10:00", "belgrano", "Corrige de nuevo");
    expect(await pertenencias(id)).toEqual(["propia", [null, "propia", "propia", "propia", "propia"]]);
  });

  it("REQ-TRA-001: la circulación es de quien era su primer paso, por orden: una llegada con la fecha vieja no pasa a BCyL un tren propio, ni una adelantada hace propio uno de BCyL", async () => {
    await fijarLaToma("10:30");
    const propio = await enMarcha(["11:00", "11:10", "11:20", "11:30"]);
    const vieja = "2026-03-01T14:00:00-03:00";
    const r = await informar(OPERADOR, propio, "arribada", vieja);
    expect(r.statusCode, r.body).toBe(201);
    // La hora corrida queda como vino y afecta solo a su paso.
    expect(r.json().transiciones.at(-1)).toMatchObject({ horaDelHecho: vieja, pertenencia: "bcyl" });
    expect(await pertenencias(propio)).toEqual(["propia", [null, "propia", "propia", "propia", "propia", "bcyl"]]);
    // Cada evento lleva la de su hecho: el del primero, con orden 2, es el que decide la circulación.
    expect((await ultimos(1)).eventos[0]?.datos).toMatchObject({ orden: 6, pertenencia: "bcyl" });

    // Por los otros dos canales, igual.
    const porElStc = await enMarcha(["11:00", "11:10", "11:20", "11:30"]);
    expect((await delStc(porElStc, "arribada", vieja)).pertenencia).toBe("propia");
    const aMano = await enMarcha(["11:00", "11:10", "11:20", "11:30"]);
    expect((await cargar(ANA, aMano, "arribada", vieja)).json().pertenencia).toBe("propia");

    // Ya operaba antes de la toma de posesión: sigue siendo de BCyL aunque llegue después.
    const deBcyl = await enMarcha(["08:00", "08:30", "08:50", "10:29"]);
    expect((await informar(OPERADOR, deBcyl, "arribada", alas("18:00"))).json().pertenencia).toBe("bcyl");

    const { circulaciones } = (await pedir(ANA, "GET", CIRCULACIONES)).json();
    expect(circulaciones.map((c: { id: string; pertenencia: string }) => [c.id, c.pertenencia])).toEqual([
      [deBcyl, "bcyl"],
      [aMano, "propia"],
      [porElStc, "propia"],
      [propio, "propia"],
    ]);
  });

  it("REQ-TRA-001 y REQ-TRA-036: si el primer paso lo informa un operador con la hora corrida, se guarda y la respuesta muestra de qué hecho sale la pertenencia, con sus dos horas", async () => {
    await fijarLaToma("10:30");
    const id = await programada();
    expect(await leer(id)).toMatchObject({ pertenencia: null, primerHecho: null });
    ahora = new Date("2027-03-01T11:00:00-03:00");
    const r = await informar(OPERADOR, id, "alistada", "2026-03-01T11:00:00-03:00");
    expect(r.statusCode, r.body).toBe(201);
    const primerHecho = {
      hacia: "alistada",
      fuente: "operador",
      horaDelHecho: "2026-03-01T11:00:00-03:00",
      horaDeRecepcion: alas("11:00"),
    };
    expect(r.json()).toMatchObject({ pertenencia: "bcyl", primerHecho });
    // Los pasos siguientes no lo tapan, y el listado lo muestra igual.
    ahora = new Date("2027-03-01T11:10:00-03:00");
    const sigue = await cargar(ANA, id, "lista_para_partir", alas("11:10"));
    expect(sigue.json().primerHecho).toEqual(primerHecho);
    const { circulaciones } = (await pedir(ANA, "GET", CIRCULACIONES)).json();
    expect(circulaciones[0]).toMatchObject({ id, pertenencia: "bcyl", primerHecho });
  });

  it("REQ-TRA-001: una hora corrida no traba para siempre el cambio de la hora de la toma", async () => {
    await fijarLaToma("10:30");
    const id = await enMarcha(["11:00", "11:10", "11:20", "11:30"]);
    // Llegó después de salir, pero informan una hora anterior a todos los pasos del tren.
    await informar(OPERADOR, id, "arribada", alas("10:31"));
    // El primer hecho propio es el de las 11:00: hasta ahí se puede correr; un minuto más, no.
    const r = await noGuardaNada(() => pedirCambio("11:01"), 409, "circulaciones-propias-antes");
    expect(r.json().detail).toBe("Un hecho propio de la línea quedaría antes de 2027-03-01T11:01:00-03:00");
    await fijarLaToma("11:00", "belgrano", "Corrige");
    expect((await pertenencias(id))[0]).toBe("propia");
  });

  it.each([
    ["vieja", "2026-03-01T10:50:00-03:00"],
    ["adelantada", "2027-03-02T10:50:00-03:00"],
  ])(
    "REQ-TRA-001: con una hora %s en el primer paso, la toma tampoco se corre por encima de los pasos propios que siguen",
    async (_, corrida) => {
      await fijarLaToma("10:30");
      const id = await programada();
      await informar(OPERADOR, id, "alistada", corrida);
      await cargar(ANA, id, "lista_para_partir", alas("11:00"));
      await cargar(ANA, id, "con_auv", alas("11:10"));
      expect((await cargar(ANA, id, "en_marcha", alas("11:20"))).statusCode).toBe(201);
      await noGuardaNada(() => pedirCambio("12:00"), 409, "circulaciones-propias-antes");
    },
  );

  it("REQ-TRA-001: un hecho propio que entra entre la carga y la confirmación del cambio también da 409, y el pedido queda para descartar", async () => {
    await fijarLaToma("10:30");
    const pedido = await cargarLaToma("12:00", "belgrano", "Corrige");
    await cargar(ANA, await programada(), "alistada", alas("11:00"));
    await noGuardaNada(
      () => pedir(EVA, "POST", `${PEDIDOS}/${pedido}/confirmacion`),
      409,
      "circulaciones-propias-antes",
    );
    expect((await pedir(EVA, "POST", `${PEDIDOS}/${pedido}/descarte`, { motivo: "Ya circulaban" })).statusCode).toBe(
      200,
    );
  });

  it("REQ-TRA-001: una transición a la vez que el cambio de la hora: el cambio espera, la ve y da 409", async () => {
    await fijarLaToma("10:30");
    const pedido = await cargarLaToma("12:00", "belgrano", "Corrige");
    const id = await programada();
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    const transicion = enTransaccion(entorno.db, async (trx) => {
      const r = await transicionarCirculacion(trx, entorno.dependencias, { tipo: "stc" }, id, {
        estado: "alistada",
        horaDelHecho: alas("11:00"),
      });
      adentro.dar();
      await sigue.dada;
      return r;
    });
    await adentro.dada;
    const confirmacion = pedir(EVA, "POST", `${PEDIDOS}/${pedido}/confirmacion`);
    await hayUnaEsperando(true);
    sigue.dar();
    expect((await transicion).transiciones.at(-1)?.pertenencia).toBe("propia");
    const r = await confirmacion;
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("circulaciones-propias-antes");
    expect(await pertenencias(id)).toEqual(["propia", [null, "propia"]]);
  });

  it("REQ-TRA-001: un cambio de la hora a la vez que una transición: la transición espera y sale con la hora nueva", async () => {
    await fijarLaToma("10:30");
    const pedido = await cargarLaToma("12:00", "belgrano", "Corrige");
    const id = await programada();
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    // La confirmación queda parada al auditar, ya con el candado de la línea.
    const tapon = entorno.dbDuena.transaction().execute(async (trx) => {
      await sql`select 1 from auditoria.cabeza for update`.execute(trx);
      adentro.dar();
      await sigue.dada;
    });
    await adentro.dada;
    const confirmacion = pedir(EVA, "POST", `${PEDIDOS}/${pedido}/confirmacion`);
    await hayUnaEsperando(false);
    const transicion = cargar(ANA, id, "alistada", alas("11:00"));
    await hayUnaEsperando(true);
    sigue.dar();
    await tapon;
    expect((await confirmacion).statusCode).toBe(200);
    expect((await transicion).json().transiciones.at(-1)).toMatchObject({ pertenencia: "bcyl" });
    expect((await ultimos(1)).eventos[0]?.datos).toMatchObject({ pertenencia: "bcyl" });
  });
});

describe("la hora de cada dato", () => {
  it("REQ-TRA-036: se guardan la hora de origen y la de recepción, con sus milisegundos, y una hora corrida no se rechaza", async () => {
    const id = await programada();
    ahora = new Date("2027-03-01T10:00:00.250-03:00");
    await delStc(id, "alistada", "2027-03-01T13:05:00.750Z");
    await informar(OPERADOR, id, "lista_para_partir", "2027-02-28T23:30-03:00");
    const { rows } = await sql`
      select fuente, hora_del_hecho, hora_de_recepcion from trafico.transiciones_de_circulacion
       where circulacion_id = ${id} and orden > 1 order by orden`.execute(entorno.dbDuena);
    expect(rows).toEqual([
      { fuente: "stc", hora_del_hecho: new Date("2027-03-01T13:05:00.750Z"), hora_de_recepcion: ahora },
      { fuente: "operador", hora_del_hecho: new Date("2027-03-01T02:30:00Z"), hora_de_recepcion: ahora },
    ]);
    // Se muestran en la hora oficial argentina, también si llegaron con otro huso.
    expect((await leer(id)).transiciones[1]).toMatchObject({
      horaDelHecho: "2027-03-01T10:05:00-03:00",
      horaDeRecepcion: "2027-03-01T10:00:00-03:00",
    });
  });
});

describe("el alcance", () => {
  it("REQ-TRA-004: un usuario de otra empresa, línea o ramal no ve nada y recibe 404 por id, para leer y para escribir; sin token, 401", async () => {
    const id = await programada({ linea: "urquiza" });
    const deOtroRamal: Usuario = { ...ANA, alcance: { ...ANA.alcance, ramales: ["u1"] } };
    for (const usuario of [
      operadorDe("operador-tres"),
      concesionarioDe("otra-concesionaria"),
      USUARIOS.deBelgrano,
      SUBCONTRATISTA,
      deOtroRamal,
    ]) {
      expect((await pedir(usuario, "GET", CIRCULACIONES)).json()).toEqual({ circulaciones: [], siguiente: null });
      await noGuardaNada(() => pedir(usuario, "GET", `${CIRCULACIONES}/${id}`), 404);
      await noGuardaNada(() => cargar(usuario, id, "alistada", alas("10:00")), 404);
      await noGuardaNada(() => informar(usuario, id, "alistada", alas("10:00")), 404);
    }
    await noGuardaNada(() => programar(USUARIOS.deBelgrano, { linea: "urquiza" }), 404);
    await noGuardaNada(() => programar(deOtroRamal), 404);
    await noGuardaNada(() => cargar(ANA, "cir_x", "alistada", alas("10:00")), 404);
    for (const [metodo, url] of [
      ["GET", CIRCULACIONES],
      ["POST", CIRCULACIONES],
      ["GET", `${CIRCULACIONES}/${id}`],
      ["POST", `${CIRCULACIONES}/${id}/transiciones`],
      ["POST", `${CIRCULACIONES}/${id}/informes-del-operador`],
    ] as const) {
      expect((await pedir(null, metodo, url)).statusCode, `${metodo} ${url}`).toBe(401);
    }
  });

  it("REQ-TRA-004: la empresa es la del usuario, no la del cuerpo; la autoridad lee; el listado filtra y sale de a páginas", async () => {
    const ajena = await programar(ANA, { empresaId: "otra", empresa_id: "otra", tren: "1" });
    expect(ajena.json().empresaId).toBe(EMPRESA);
    for (const tren of ["2", "3"]) await programada({ tren });
    await cargar(ANA, ajena.json().id, "alistada", alas("10:00"));
    const trenes = (r: Awaited<ReturnType<typeof pedir>>) =>
      r.json().circulaciones.map((c: { tren: string }) => c.tren);
    const primera = await pedir(USUARIOS.cnrt, "GET", `${CIRCULACIONES}?limite=2`);
    expect(trenes(primera)).toEqual(["3", "2"]);
    const segunda = await pedir(
      USUARIOS.cnrt,
      "GET",
      `${CIRCULACIONES}?limite=2&despuesDe=${primera.json().siguiente}`,
    );
    expect(trenes(segunda)).toEqual(["1"]);
    expect(segunda.json().siguiente).toBeNull();
    expect(trenes(await pedir(ANA, "GET", `${CIRCULACIONES}?estado=alistada`))).toEqual(["1"]);
    expect(trenes(await pedir(ANA, "GET", `${CIRCULACIONES}?linea=urquiza`))).toEqual([]);
  });
});

describe("la documentación de las rutas", () => {
  it("REQ-PLA-003: el único texto libre es el motivo, y pide en OpenAPI no escribir datos de personas", () => {
    type Esquema = { properties?: Record<string, { enum?: unknown; pattern?: string; description?: string }> };
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: Esquema }> } }>>;
    };
    const libres = Object.entries(paths)
      .filter(([ruta]) => ruta.startsWith(CIRCULACIONES))
      .flatMap(([ruta, metodos]) =>
        Object.values(metodos).flatMap((m) =>
          Object.entries(m.requestBody?.content["application/json"]?.schema.properties ?? {})
            .filter(([, e]) => !e.enum && !e.pattern)
            .map(([campo, e]) => [ruta, campo, /no escribas nombres ni datos de personas/i.test(e.description ?? "")]),
        ),
      );
    expect(libres.sort()).toEqual([
      [`${CIRCULACIONES}/{id}/informes-del-operador`, "motivo", true],
      [`${CIRCULACIONES}/{id}/transiciones`, "motivo", true],
    ]);
  });
});
