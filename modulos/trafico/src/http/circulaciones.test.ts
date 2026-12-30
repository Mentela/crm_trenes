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
const DESFASES = `${CIRCULACIONES}/desfases`;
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
const desfases = (usuario: Usuario, consulta = "") => pedir(usuario, "GET", `${DESFASES}${consulta}`);
/** Las filas de `sinDatos`: de cada línea, las fuentes de las que no llegó nada. */
const sinDatosDe = (porLinea: Record<string, readonly string[]>) =>
  Object.entries(porLinea).flatMap(([linea, fuentes]) => fuentes.map((fuente) => ({ linea, fuente })));
const TODAS = ["stc", "operador", "carga_manual"] as const;
const NADA_EN_NINGUNA = sinDatosDe({ belgrano: TODAS, "san-martin": TODAS, urquiza: TODAS });
const delStc = (id: string, estado: InformeDeTransicion["estado"], horaDelHecho: string) =>
  enTransaccion(entorno.db, (trx) =>
    transicionarCirculacion(trx, entorno.dependencias, { tipo: "stc" }, id, { estado, horaDelHecho }),
  );

/** Cada una con su número, desde el de `TREN`: el mismo tren no se programa dos veces (T2-88). */
let numero = 0;
async function programada(cambios: object = {}): Promise<string> {
  const r = await programar(ANA, { tren: String(Number(TREN.tren) + numero++), ...cambios });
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
  numero = 0;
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
    const { pertenencia, horaCorregida, ...paso } = r.json().transiciones[1];
    expect(horaCorregida).toBeNull();
    expect(paso.motivo).toBe("SIN-LOCOMOTORA");
    const { auditoria, eventos } = await ultimos(1);
    // De quién es el hecho no se audita: depende de la toma de posesión, que puede fijarse después. Tampoco la hora
    // corregida, que tiene su propio registro (T2-101).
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
      desfaseSegundos: -365 * 86_400,
      horaCorregida: null,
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

describe("el mismo tren, una sola vez", () => {
  it("REQ-TRA-004: un doble clic no programa dos veces el mismo tren: 409 y no guarda nada, tampoco con un espacio en el número", async () => {
    const id = await programada();
    for (const tren of ["5012", " 5012", "5012 ", "  5012  "]) {
      const r = await noGuardaNada(() => programar(EVA, { tren }), 409, "circulacion-ya-programada");
      expect(r.json().detail).toContain(id);
    }
    // El mismo instante escrito con otro huso es la misma salida.
    await noGuardaNada(() => programar(ANA, { salidaProgramada: "2027-03-01T15:00:00Z" }), 409);
    // Sigue siendo el mismo tren aunque ya haya salido y llegado.
    for (const estado of [...HASTA_LA_MARCHA, "arribada", "cerrada"]) {
      expect((await cargar(ANA, id, estado, alas("12:00"))).statusCode).toBe(201);
      await noGuardaNada(() => programar(ANA), 409, "circulacion-ya-programada");
    }
  });

  it("REQ-TRA-004: el 409 sugiere cancelar el otro solo si se puede; si ya salió, pide revisar la salida o el número", async () => {
    const id = await programada();
    const detalle = async () =>
      (await noGuardaNada(() => programar(ANA), 409, "circulacion-ya-programada")).json().detail as string;
    const seCancela = [await detalle()];
    for (const estado of ["alistada", "lista_para_partir", "con_auv"]) {
      expect((await cargar(ANA, id, estado, alas("12:00"))).statusCode).toBe(201);
      seCancela.push(await detalle());
    }
    for (const texto of seCancela) {
      expect(texto).toContain(id);
      expect(texto).toContain("primero cancelá ese");
      expect(texto).not.toContain("ya salió");
    }
    for (const estado of ["en_marcha", "arribada", "cerrada"]) {
      expect((await cargar(ANA, id, estado, alas("12:00"))).statusCode).toBe(201);
      const texto = await detalle();
      expect(texto, estado).toContain(id);
      expect(texto, estado).toContain("Ese tren ya salió: revisá la salida o el número");
      expect(texto, estado).not.toMatch(/cancel/i);
    }
  });

  it("REQ-TRA-004: un tren guardado con un espacio antes de la migración 0006 también cuenta como el mismo", async () => {
    await programada();
    await sql`
      set session_replication_role = replica;
      alter table trafico.circulaciones drop constraint tren_sin_espacios_en_los_bordes;
      update trafico.circulaciones set tren = '5012 ';
      alter table trafico.circulaciones
        add constraint tren_sin_espacios_en_los_bordes check (tren = btrim(tren)) not valid;
      set session_replication_role = default`.execute(entorno.dbDuena);
    await noGuardaNada(() => programar(ANA), 409, "circulacion-ya-programada");
  });

  it("REQ-TRA-004: el número se guarda sin los espacios de los bordes, y los de adentro quedan", async () => {
    const r = await programar(ANA, { tren: " 50 12 " });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().tren).toBe("50 12");
    const { auditoria, eventos } = await ultimos(1);
    expect(auditoria[0]?.despues).toMatchObject({ tren: "50 12" });
    expect(eventos[0]?.datos).toMatchObject({ tren: "50 12" });
    await noGuardaNada(() => programar(ANA, { tren: "   " }), 400);
  });

  it("REQ-TRA-004: una salida programada con fracción de segundo se rechaza con 422, sin truncarla; en cero, con otro huso o sin segundos, no", async () => {
    for (const salidaProgramada of ["2027-03-01T12:00:00.500-03:00", "2027-03-01T15:00:00.001Z"]) {
      const r = await noGuardaNada(() => programar(ANA, { salidaProgramada }), 422, "circulacion-invalida");
      expect(r.json().errores).toEqual([
        { campo: "salidaProgramada", mensaje: expect.stringContaining("sin fracción de segundo") },
      ]);
    }
    const id = await programada({ salidaProgramada: "2027-03-01T12:00:00.000-03:00" });
    expect((await leer(id)).salidaProgramada).toBe(alas("12:00"));
    await noGuardaNada(() => programar(ANA, { salidaProgramada: "2027-03-01T12:00-03:00" }), 409);
  });

  it("REQ-TRA-004: un tren guardado con fracción de segundo antes de la migración 0007 es el mismo que se ve sin ella", async () => {
    const id = await programada();
    await sql`
      set session_replication_role = replica;
      alter table trafico.circulaciones drop constraint salida_sin_fraccion_de_segundo;
      update trafico.circulaciones set salida_programada = '2027-03-01T12:00:00.500-03:00';
      alter table trafico.circulaciones add constraint salida_sin_fraccion_de_segundo
        check (extract(microseconds from salida_programada) % 1000000 = 0) not valid;
      set session_replication_role = default`.execute(entorno.dbDuena);
    const r = await noGuardaNada(() => programar(ANA), 409, "circulacion-ya-programada");
    expect(r.json().detail).toContain(id);
    for (const salidaProgramada of ["2027-03-01T12:00:01-03:00", "2027-03-01T11:59:59-03:00"]) {
      expect((await programar(ANA, { salidaProgramada })).statusCode).toBe(201);
    }
    // Sigue como vino, y sus pasos se informan igual.
    expect((await cargar(ANA, id, "alistada", alas("10:00"))).statusCode).toBe(201);
  });

  it("REQ-TRA-004: con otra línea, ramal, número, operador o salida es otro tren; y uno cancelado se puede volver a programar", async () => {
    const id = await programada();
    for (const cambios of [
      { linea: "urquiza" },
      { ramal: "c4" },
      { tren: "5013" },
      { operadorEmpresaId: "operador-dos" },
      { salidaProgramada: "2027-03-02T12:00:00-03:00" },
    ]) {
      expect((await programar(ANA, cambios)).statusCode, JSON.stringify(cambios)).toBe(201);
    }
    await cargar(ANA, id, "cancelada", alas("10:00"), { motivo: "Sin locomotora" });
    expect((await programar(ANA)).statusCode).toBe(201);
    await noGuardaNada(() => programar(ANA), 409, "circulacion-ya-programada");
  });

  it("REQ-TRA-004: con dos pedidos a la vez queda un solo tren: el segundo espera el candado de la línea, lo ve y da 409", async () => {
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    // El primero queda parado al auditar, ya con el candado de la línea.
    const tapon = entorno.dbDuena.transaction().execute(async (trx) => {
      await sql`select 1 from auditoria.cabeza for update`.execute(trx);
      adentro.dar();
      await sigue.dada;
    });
    await adentro.dada;
    const primero = programar(ANA);
    await hayUnaEsperando(false);
    const segundo = programar(EVA, { tren: "5012 " });
    await hayUnaEsperando(true);
    sigue.dar();
    await tapon;
    expect((await primero).statusCode).toBe(201);
    const r = await segundo;
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("circulacion-ya-programada");
    expect((await pedir(ANA, "GET", CIRCULACIONES)).json().circulaciones).toHaveLength(1);
  });
});

describe("la hora de cada dato", () => {
  it("REQ-TRA-036: un dato externo cuya hora difiere en más de 30 segundos de la de recepción queda marcado con la diferencia, por los tres canales, y no se rechaza", async () => {
    const id = await programada();
    ahora = new Date("2027-03-01T10:00:00-03:00");
    const guardado = [
      // Justo 30 segundos no es «más de 30», para ningún lado.
      await delStc(id, "alistada", "2027-03-01T10:00:30-03:00"),
      (await informar(OPERADOR, id, "lista_para_partir", "2027-03-01T09:59:30-03:00")).json(),
      // Adelantada: da positivo. Atrasada: negativo.
      await delStc(id, "con_auv", "2027-03-01T10:00:30.001-03:00"),
      (await cargar(ANA, id, "en_marcha", "2027-03-01T09:59:29.999-03:00")).json(),
      (await informar(OPERADOR, id, "arribada", "2027-03-01T11:00:00-03:00")).json(),
    ];
    expect(guardado.map((c) => c.transiciones.at(-1).desfaseSegundos)).toEqual([null, null, 30.001, -30.001, 3600]);
    const leida = await leer(id);
    expect(leida.transiciones.map((t: { desfaseSegundos: number }) => t.desfaseSegundos)).toEqual([
      null,
      null,
      null,
      30.001,
      -30.001,
      3600,
    ]);
    // Las dos horas siguen como llegaron.
    expect(leida.transiciones.at(-1)).toMatchObject({ horaDelHecho: alas("11:00"), horaDeRecepcion: alas("10:00") });
    // La marca sale de dos horas que no cambian: también queda en la auditoría.
    expect((await ultimos(1)).auditoria[0]?.despues).toMatchObject({ transicion: { desfaseSegundos: 3600 } });
  });

  it("REQ-TRA-036: la programación no es un dato externo: no lleva marca ni cuenta en el listado", async () => {
    const id = await programada();
    expect((await leer(id)).transiciones[0].desfaseSegundos).toBeNull();
    expect((await desfases(ANA)).json()).toEqual({
      dia: "2027-03-02",
      fuentes: [],
      sinDatos: NADA_EN_NINGUNA,
    });
  });

  it("REQ-TRA-036 y REQ-TRA-001: la marca del primer paso se ve en el tren, y se piden solo esos: es la hora que decide de quién es", async () => {
    await fijarLaToma("10:30");
    ahora = new Date("2027-03-01T11:00:00-03:00");
    const corrido = await programada();
    const enHora = await programada();
    const corridoDespues = await programada();
    await informar(OPERADOR, corrido, "alistada", "2026-03-01T11:00:00-03:00");
    for (const id of [enHora, corridoDespues]) await informar(OPERADOR, id, "alistada", alas("11:00"));
    // Una hora corrida en otro paso no es este caso.
    await informar(OPERADOR, corridoDespues, "lista_para_partir", "2026-03-01T11:00:00-03:00");
    const vistos = async (consulta: string) =>
      (await pedir(ANA, "GET", `${CIRCULACIONES}${consulta}`))
        .json()
        .circulaciones.map((c: { id: string; pertenencia: string; primerHecho: { desfaseSegundos: number } }) => [
          c.id,
          c.pertenencia,
          c.primerHecho.desfaseSegundos,
        ]);
    expect(await vistos("")).toEqual([
      [corridoDespues, "propia", null],
      [enHora, "propia", null],
      [corrido, "bcyl", -365 * 86_400],
    ]);
    expect(await vistos("?primerHechoConDesfase=true")).toEqual([[corrido, "bcyl", -365 * 86_400]]);
    expect((await desfases(ANA)).json().fuentes).toMatchObject([
      { fuente: "operador", informados: 4, adelantados: 0, atrasados: 2, primerosHechos: 1 },
    ]);
  });

  it("REQ-TRA-036: el listado de fuentes con desfase sale por día argentino de recepción, por línea y fuente, y al operador lo nombra", async () => {
    const paso = async (cambios: object, hacer: (id: string) => Promise<unknown>) => hacer(await programada(cambios));
    const delDos = { operadorEmpresaId: "operador-dos" };
    // 1 de marzo, 23:59:59 argentinas: en UTC ya es 2.
    ahora = new Date("2027-03-01T23:59:59.999-03:00");
    await paso({}, (id) => informar(OPERADOR, id, "alistada", "2027-03-02T01:00:00-03:00"));
    // 2 de marzo, desde las 00:00.
    ahora = new Date("2027-03-02T00:00:00-03:00");
    await paso({}, (id) => informar(OPERADOR, id, "alistada", "2027-03-02T00:01:00-03:00"));
    await paso({}, (id) => informar(OPERADOR, id, "alistada", "2027-03-01T23:00:00-03:00"));
    await paso({}, (id) => informar(OPERADOR, id, "alistada", "2027-03-01T23:50:00-03:00"));
    await paso({}, (id) => informar(OPERADOR, id, "alistada", "2027-03-02T00:00:00-03:00"));
    await paso(delDos, (id) => informar(OTRO_OPERADOR, id, "alistada", "2027-03-02T00:02:00-03:00"));
    await paso({ linea: "urquiza" }, (id) => cargar(ANA, id, "alistada", "2027-03-01T22:00:00-03:00"));

    const vacia = { adelantados: 0, atrasados: 0, mayorAdelantoSegundos: null, mayorAtrasoSegundos: null };
    const delUno = {
      linea: "belgrano",
      fuente: "operador",
      operadorEmpresaId: "operador-ejemplo",
      informados: 4,
      adelantados: 1,
      atrasados: 2,
      mayorAdelantoSegundos: 60,
      mayorAtrasoSegundos: -3600,
      primerosHechos: 3,
    };
    const dos = {
      ...vacia,
      linea: "belgrano",
      fuente: "operador",
      operadorEmpresaId: "operador-dos",
      informados: 1,
      adelantados: 1,
      mayorAdelantoSegundos: 120,
      primerosHechos: 1,
    };
    const aMano = {
      ...vacia,
      linea: "urquiza",
      fuente: "carga_manual",
      operadorEmpresaId: null,
      informados: 1,
      atrasados: 1,
      mayorAtrasoSegundos: -7200,
      primerosHechos: 1,
    };
    // Del STC no llegó nada: no figura en hora ni con desfase, sino sin datos.
    const hoy = (await desfases(ANA)).json();
    expect(hoy).toEqual({
      dia: "2027-03-02",
      fuentes: [dos, delUno, aMano],
      sinDatos: sinDatosDe({ belgrano: ["stc", "carga_manual"], "san-martin": TODAS, urquiza: ["stc", "operador"] }),
    });
    expect((await desfases(ANA, "?dia=2027-03-02")).json()).toEqual(hoy);
    expect((await desfases(ANA, "?linea=urquiza")).json()).toMatchObject({
      fuentes: [aMano],
      sinDatos: sinDatosDe({ urquiza: ["stc", "operador"] }),
    });
    expect((await desfases(ANA, "?dia=2027-03-01")).json()).toMatchObject({
      fuentes: [{ informados: 1, mayorAdelantoSegundos: 3600.001 }],
    });

    // Cada uno ve lo suyo: un operador, solo lo de sus trenes, también lo que otra fuente informó de ellos.
    expect((await desfases(OPERADOR)).json().fuentes).toEqual([delUno, aMano]);
    expect((await desfases(OTRO_OPERADOR)).json().fuentes).toEqual([dos]);
    expect((await desfases(USUARIOS.deBelgrano)).json().fuentes).toEqual([dos, delUno]);
    expect((await desfases(USUARIOS.cnrt)).json().fuentes).toEqual([dos, delUno, aMano]);
    for (const usuario of [operadorDe("operador-tres"), concesionarioDe("otra-concesionaria")]) {
      expect((await desfases(usuario)).json()).toMatchObject({
        fuentes: [],
        sinDatos: NADA_EN_NINGUNA,
      });
    }
  });

  it("REQ-TRA-036: la respuesta muestra la marca guardada, la misma por la que se filtra, también con microsegundos cargados por SQL", async () => {
    const [marcado, sinMarca] = [await programada(), await programada()];
    const cargarPorSql = (id: string, n: number, hecho: string, recepcion: string) =>
      sql`insert into trafico.transiciones_de_circulacion
            (id, circulacion_id, empresa_id, operador_empresa_id, linea, ramal, orden, desde, hacia, fuente,
             informada_por, hora_del_hecho, hora_de_recepcion)
          values (${`trc_00000000-0000-4000-8000-00000000000${n}`}, ${id}, ${EMPRESA}, ${TREN.operadorEmpresaId},
                  ${TREN.linea}, ${TREN.ramal}, 2, 'programada', 'alistada', 'stc', 'sistema:stc',
                  ${hecho}::timestamptz, ${recepcion}::timestamptz)`.execute(entorno.dbDuena);
    // Al milisegundo, el primero queda en 30 segundos justos y el segundo en 30,001: al revés de lo guardado.
    await cargarPorSql(marcado, 1, "2027-03-01T10:00:30.0004-03:00", "2027-03-01T10:00:00-03:00");
    await cargarPorSql(sinMarca, 2, "2027-03-01T10:00:30.001-03:00", "2027-03-01T10:00:00.0019-03:00");
    const { circulaciones } = (await pedir(ANA, "GET", `${CIRCULACIONES}?primerHechoConDesfase=true`)).json();
    expect(circulaciones).toMatchObject([{ id: marcado, primerHecho: { desfaseSegundos: 30.0004 } }]);
    const vistas = async (id: string) => {
      const { primerHecho, transiciones } = await leer(id);
      return [primerHecho.desfaseSegundos, transiciones[1].desfaseSegundos];
    };
    expect(await vistas(marcado)).toEqual([30.0004, 30.0004]);
    expect(await vistas(sinMarca)).toEqual([null, null]);
  });

  it("REQ-TRA-036: con varios datos corridos de una misma fuente, el listado muestra el mayor adelanto y el mayor atraso", async () => {
    for (const hora of ["15:02", "15:10", "15:05", "14:58", "14:30", "14:55"]) {
      await informar(OPERADOR, await programada(), "alistada", `2027-03-02T${hora}:00-03:00`);
    }
    expect((await desfases(ANA)).json().fuentes).toMatchObject([
      { adelantados: 3, mayorAdelantoSegundos: 600, atrasados: 3, mayorAtrasoSegundos: -1800 },
    ]);
  });

  it("REQ-TRA-036: el listado de un día futuro da 422; hoy, por la hora argentina, no", async () => {
    // 1 de marzo, 23:30 argentinas: en UTC ya es 2.
    ahora = new Date("2027-03-01T23:30:00-03:00");
    const r = await noGuardaNada(() => desfases(ANA, "?dia=2027-03-02"), 422, "dia-invalido");
    expect(r.json().errores).toEqual([{ campo: "dia", mensaje: "Ese día todavía no llegó: hoy es 2027-03-01" }]);
    expect((await desfases(ANA, "?dia=2027-03-01")).statusCode).toBe(200);
    ahora = new Date("2027-03-02T00:00:00-03:00");
    expect((await desfases(ANA, "?dia=2027-03-02")).statusCode).toBe(200);
  });

  it("REQ-TRA-036: una fuente en hora no sale en el listado, y en su línea tampoco como sin datos", async () => {
    await informar(OPERADOR, await programada(), "alistada", "2027-03-02T15:00:30-03:00");
    expect((await desfases(ANA)).json()).toEqual({
      dia: "2027-03-02",
      fuentes: [],
      sinDatos: sinDatosDe({ belgrano: ["stc", "carga_manual"], "san-martin": TODAS, urquiza: TODAS }),
    });
  });

  it("REQ-TRA-036: sin filtrar, una línea en hora se distingue de una de la que no llegó nada", async () => {
    // Belgrano informó en hora por los tres canales; de las otras dos no llegó nada.
    const id = await programada();
    await delStc(id, "alistada", "2027-03-02T15:00:00-03:00");
    await informar(OPERADOR, id, "lista_para_partir", "2027-03-02T15:00:00-03:00");
    await cargar(ANA, id, "con_auv", "2027-03-02T15:00:00-03:00");
    const { fuentes, sinDatos } = (await desfases(ANA)).json();
    expect(fuentes).toEqual([]);
    expect(sinDatos).toEqual(sinDatosDe({ "san-martin": TODAS, urquiza: TODAS }));
    expect((await desfases(ANA, "?linea=belgrano")).json().sinDatos).toEqual([]);
    expect((await desfases(ANA, "?linea=urquiza")).json().sinDatos).toEqual(sinDatosDe({ urquiza: TODAS }));
  });

  it("REQ-TRA-036: `sinDatos` nombra solo líneas del alcance y no cambia por lo que informaron otros", async () => {
    const soloUrquiza: Usuario = { ...OPERADOR, alcance: { ...OPERADOR.alcance, lineas: ["urquiza"] } };
    const casos: [Usuario, object[]][] = [
      [USUARIOS.deBelgrano, sinDatosDe({ belgrano: TODAS })],
      [SUBCONTRATISTA, sinDatosDe({ belgrano: TODAS })],
      [soloUrquiza, sinDatosDe({ urquiza: TODAS })],
      [OPERADOR, NADA_EN_NINGUNA],
      [concesionarioDe("otra-concesionaria"), NADA_EN_NINGUNA],
    ];
    const vistos = () => Promise.all(casos.map(async ([usuario]) => (await desfases(usuario)).json()));
    const esperado = casos.map(([, sinDatos]) => ({ dia: "2027-03-02", fuentes: [], sinDatos }));
    expect(await vistos()).toEqual(esperado);

    // Otro operador informa, y con la hora corrida, donde ninguno de ellos lo ve.
    const delDos = { operadorEmpresaId: "operador-dos" };
    const id = await programada({ ...delDos, linea: "san-martin", ramal: "sm1" });
    expect((await informar(OTRO_OPERADOR, id, "alistada", alas("10:00"))).statusCode).toBe(201);
    await delStc(id, "lista_para_partir", alas("10:00"));
    expect(await vistos()).toEqual(esperado);
    // Quien lo ve, sí se entera; y el operador, tampoco si el tren ajeno es de una línea en la que él corre.
    expect((await desfases(ANA)).json().sinDatos).toEqual(
      sinDatosDe({ belgrano: TODAS, "san-martin": ["carga_manual"], urquiza: TODAS }),
    );
    const enUrquiza = await programada({ ...delDos, linea: "urquiza" });
    expect((await informar(OTRO_OPERADOR, enUrquiza, "alistada", alas("10:00"))).statusCode).toBe(201);
    expect((await desfases(soloUrquiza)).json()).toEqual(esperado[2]);

    // Pedir una línea fuera del alcance no la nombra.
    expect((await desfases(USUARIOS.deBelgrano, "?linea=san-martin")).json()).toMatchObject({
      fuentes: [],
      sinDatos: [],
    });
  });

  it("REQ-TRA-036: el OpenAPI dice que `sinDatos` va por línea y fuente", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, { get: { responses: Record<string, { content: Record<string, { schema: unknown }> }> } }>;
    };
    expect(paths[DESFASES]?.get.responses["200"]?.content["application/json"]?.schema).toMatchObject({
      properties: {
        sinDatos: {
          items: {
            properties: { linea: { enum: ["belgrano", "san-martin", "urquiza"] }, fuente: { enum: [...TODAS] } },
          },
        },
      },
    });
  });

  it("REQ-TRA-036: un día mal escrito da 400, uno que no existe 422 y sin token 401", async () => {
    await noGuardaNada(() => desfases(ANA, "?dia=1/3/2027"), 400);
    const r = await noGuardaNada(() => desfases(ANA, "?dia=2027-02-30"), 422, "dia-invalido");
    expect(r.json().errores).toEqual([{ campo: "dia", mensaje: "Una fecha que exista, como 2027-03-01" }]);
    expect((await pedir(null, "GET", DESFASES)).statusCode).toBe(401);
  });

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

describe("la página siguiente del listado", () => {
  it("REQ-TRA-004: `despuesDe` con el id de un tren ajeno contesta lo mismo que con uno que no existe", async () => {
    const propio = await programada();
    const ajeno = await programada({ operadorEmpresaId: "operador-dos", linea: "urquiza" });
    const inexistente = "cir_00000000-0000-4000-8000-000000000000";
    const despuesDe = async (usuario: Usuario, id: string) => {
      const r = await pedir(usuario, "GET", `${CIRCULACIONES}?despuesDe=${id}`);
      return [r.statusCode, r.json()];
    };
    // Por el operador del tren, por la línea y por la empresa que la programó.
    for (const usuario of [OPERADOR, USUARIOS.deBelgrano, SUBCONTRATISTA]) {
      expect((await pedir(usuario, "GET", CIRCULACIONES)).json().circulaciones).toMatchObject([{ id: propio }]);
      expect(await despuesDe(usuario, ajeno), usuario.id).toEqual(await despuesDe(usuario, inexistente));
    }
    // Un operador con la empresa del otro en su alcance tampoco lo distingue.
    const delUno: Usuario = {
      ...OPERADOR,
      alcance: { ...OPERADOR.alcance, empresas: ["operador-ejemplo", "operador-dos"] },
    };
    expect(await despuesDe(delUno, ajeno)).toEqual(await despuesDe(delUno, inexistente));
    // Con uno suyo, sigue desde ahí.
    expect((await despuesDe(ANA, ajeno))[1].circulaciones).toMatchObject([{ id: propio }]);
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
