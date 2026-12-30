// La corrección de la hora de un paso ya informado, entre dos personas (T2-101; REQ-TRA-001; contrato 5.4.1, 5.5.2 y
// 7.2.10.2). Por ruta, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011).
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const CIRCULACIONES = "/trafico/circulaciones";
const PEDIDOS = "/trafico/pedidos-de-toma-de-posesion";
const CORRECCIONES = "/trafico/pedidos-de-correccion-de-hora";
const EMPRESA = "concesionaria";
const ANA = USUARIOS.concesionario;
const EVA: Usuario = { ...ANA, id: "u-eva", nombre: "u-eva" };
const de = (id: string, empresa: string, roles: Usuario["roles"], empresas = [empresa]): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles,
  alcance: { empresas, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
/** El que corre los trenes de estos tests, que son todos suyos salvo que se diga. */
const OPERADOR = de("u-operador", "operador-ejemplo", ["operador"]);
/** Otro, que además tiene en su alcance a los dos y a la concesionaria: igual no ve lo ajeno. */
const OTRO_OPERADOR = de("u-operador-dos", "operador-dos", ["operador"], ["operador-dos", "operador-ejemplo", EMPRESA]);
const OTRA_CONCESIONARIA = concesionarioDe("otra-concesionaria");

const AHORA = new Date("2027-03-02T15:00:00-03:00");
let ahora = AHORA;
let entorno: Entorno;
let soltar = () => {};
let numero = 0;

const pedir = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
const alas = (hora: string) => `2027-03-01T${hora}:00-03:00`;
const informar = (id: string, estado: string, horaDelHecho: string, usuario = ANA) =>
  pedir(usuario, "POST", `${CIRCULACIONES}/${id}/${usuario === ANA ? "transiciones" : "informes-del-operador"}`, {
    estado,
    horaDelHecho,
  });
const PASOS = ["alistada", "lista_para_partir", "con_auv", "en_marcha", "arribada"] as const;
/** Un tren con un paso a cada una de esas horas; sin horas, solo programado. */
async function tren(horas: readonly string[], cambios: object = {}): Promise<string> {
  const r = await pedir(ANA, "POST", CIRCULACIONES, {
    linea: "belgrano",
    ramal: "c3",
    tren: String(5000 + numero++),
    operadorEmpresaId: "operador-ejemplo",
    salidaProgramada: alas("12:00"),
    ...cambios,
  });
  expect(r.statusCode, r.body).toBe(201);
  const { id } = r.json();
  for (const [i, hora] of horas.entries()) {
    const paso = await informar(id, PASOS[i] as string, alas(hora));
    expect(paso.statusCode, paso.body).toBe(201);
  }
  return id;
}
type Paso = { id: string; horaDelHecho: string; horaCorregida: string | null; pertenencia: string | null };
const leer = async (id: string, usuario = ANA) => (await pedir(usuario, "GET", `${CIRCULACIONES}/${id}`)).json();
/** El id del paso de ese orden: 1 la programación, 2 el primer hecho. */
const pasoDe = async (id: string, orden = 2) => ((await leer(id)).transiciones as Paso[])[orden - 1]?.id as string;
const pertenencias = async (id: string) => {
  const { pertenencia, transiciones } = await leer(id);
  return [pertenencia, ...transiciones.slice(1).map((t: Paso) => t.pertenencia)];
};

const TEXTOS = { motivo: "El operador informó con la hora corrida", respaldo: "Boletín de vía N.º 7" };
const pedirCorreccion = (transicionId: string, hora: string, mas: object = {}, usuario = ANA) =>
  pedir(usuario, "POST", CORRECCIONES, {
    linea: "belgrano",
    transicionId,
    horaCorregida: alas(hora),
    ...TEXTOS,
    ...mas,
  });
const confirmar = (id: string, usuario = EVA) => pedir(usuario, "POST", `${CORRECCIONES}/${id}/confirmacion`);
const descartar = (id: string, usuario = EVA, motivo = "La hora buena era otra") =>
  pedir(usuario, "POST", `${CORRECCIONES}/${id}/descarte`, { motivo });
async function pedida(transicionId: string, hora: string, mas: object = {}) {
  const r = await pedirCorreccion(transicionId, hora, mas);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
async function corregida(transicionId: string, hora: string, mas: object = {}) {
  const r = await confirmar((await pedida(transicionId, hora, mas)).id);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

const cargarLaToma = (hora: string, mas: object = {}) =>
  pedir(ANA, "POST", PEDIDOS, {
    linea: "belgrano",
    fechaDelActa: "2027-03-01",
    hora,
    respaldo: "Acta de TdP N.º 1",
    ...mas,
  });
async function tomaCargada(hora: string, mas: object = {}) {
  const r = await cargarLaToma(hora, mas);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
const confirmarLaToma = (id: string) => pedir(EVA, "POST", `${PEDIDOS}/${id}/confirmacion`);
async function tomaFijada(hora: string, mas: object = {}) {
  const r = await confirmarLaToma((await tomaCargada(hora, mas)).id);
  expect(r.statusCode, r.body).toBe(200);
}
const CAMBIO = { motivo: "El acta complementaria corrige la hora" };
const ACEPTA = { ...CAMBIO, aceptaPropiasAntes: true };

async function loGuardado() {
  const { rows } = await sql`
    select (select jsonb_agg(to_jsonb(t) order by t.id) from trafico.transiciones_de_circulacion t) as pasos,
           (select jsonb_agg(to_jsonb(p) order by p.id) from trafico.pedidos_de_correccion_de_hora p) as correcciones,
           (select jsonb_agg(to_jsonb(p) order by p.id) from trafico.pedidos_de_toma_de_posesion p) as pedidos,
           (select jsonb_agg(to_jsonb(t) order by t.id) from trafico.tomas_de_posesion t) as tomas,
           (select count(*)::int from auditoria.registro) as auditoria,
           (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena);
  return rows[0] as Record<string, unknown>;
}
async function noGuardaNada(hacer: () => ReturnType<typeof pedir>, estado: number, codigo?: string) {
  const antes = await loGuardado();
  const r = await hacer();
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo).toBe(codigo);
  expect(await loGuardado()).toEqual(antes);
  return r;
}
async function ultimos() {
  const { rows: auditoria } = await sql<Record<string, unknown>>`
    select actor, accion, recurso, antes, despues from auditoria.registro order by secuencia desc limit 1`.execute(
    entorno.dbDuena,
  );
  const { rows: eventos } = await sql<{ tipo: string; version: number; externo: boolean; datos: unknown }>`
    select tipo, version, externo, datos from eventos.outbox order by seq desc limit 1`.execute(entorno.dbDuena);
  return { auditoria: auditoria[0], evento: eventos[0] };
}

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
/** El primero queda parado al auditar, ya con el candado de la línea; el segundo tiene que esperar ese candado. */
async function unoAntesQueOtro(primero: () => ReturnType<typeof pedir>, segundo: () => ReturnType<typeof pedir>) {
  const adentro = senal();
  const sigue = senal();
  soltar = sigue.dar;
  const tapon = entorno.dbDuena.transaction().execute(async (trx) => {
    await sql`select 1 from auditoria.cabeza for update`.execute(trx);
    adentro.dar();
    await sigue.dada;
  });
  await adentro.dada;
  const uno = primero();
  await hayUnaEsperando(false);
  const dos = segundo();
  await hayUnaEsperando(true);
  sigue.dar();
  await tapon;
  return [await uno, await dos] as const;
}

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
    delete from trafico.pedidos_de_correccion_de_hora;
    delete from trafico.transiciones_de_circulacion;
    delete from trafico.circulaciones;
    delete from trafico.tomas_de_posesion;
    delete from trafico.pedidos_de_toma_de_posesion;
    set session_replication_role = default`.execute(entorno.dbDuena);
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("corregir la hora entre dos personas", () => {
  it("REQ-TRA-001: pedida no cambia nada; confirmada por otra persona, el tren cambia de lado y la respuesta dice de cuál a cuál", async () => {
    await tomaFijada("10:30");
    // Salió a las 11:00, pero el operador informó las 09:00: quedó de BCyL.
    const id = await tren(["09:00", "11:10"]);
    const paso = await pasoDe(id);
    expect(await pertenencias(id)).toEqual(["bcyl", "bcyl", "propia"]);

    const correccion = await pedida(paso, "11:00", { motivo: `  ${TEXTOS.motivo} ` });
    const cambioDeLado = { de: "bcyl", a: "propia", cambiaElHecho: true, cambiaElTren: true };
    expect(correccion).toEqual({
      id: expect.stringMatching(/^pch_/),
      empresaId: EMPRESA,
      operadorEmpresaId: "operador-ejemplo",
      linea: "belgrano",
      ramal: "c3",
      circulacionId: id,
      tren: "5000",
      transicionId: paso,
      orden: 2,
      hacia: "alistada",
      version: 1,
      horaDelHecho: alas("09:00"),
      horaAnterior: alas("09:00"),
      horaCorregida: alas("11:00"),
      cambioDeLado,
      ...TEXTOS,
      estado: "pendiente",
      pedidoPor: "usuario:u-concesionario",
      pedidoEn: "2027-03-02T15:00:00-03:00",
      respondidoPor: null,
      respondidoEn: null,
      motivoDelDescarte: null,
    });
    // Quien confirma la ve antes, por id y en el listado. Mientras está pedida, el tren sigue donde estaba.
    expect((await pedir(EVA, "GET", `${CORRECCIONES}/${correccion.id}`)).json()).toEqual(correccion);
    expect((await pedir(EVA, "GET", CORRECCIONES)).json()).toEqual({ correcciones: [correccion], siguiente: null });
    expect(await pertenencias(id)).toEqual(["bcyl", "bcyl", "propia"]);
    expect((await leer(id)).primerHecho.horaCorregida).toBeNull();

    await noGuardaNada(() => confirmar(correccion.id, ANA), 403, "separacion-de-funciones");
    await noGuardaNada(
      () => confirmar(correccion.id, { ...ANA, id: "U-Concesionario " }),
      403,
      "separacion-de-funciones",
    );
    const r = await confirmar(correccion.id);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({
      ...correccion,
      estado: "confirmado",
      respondidoPor: "usuario:u-eva",
      respondidoEn: "2027-03-02T15:00:00-03:00",
    });
    expect(await pertenencias(id)).toEqual(["propia", "propia", "propia"]);
    // Quedan a la vista las dos horas, en el detalle y en el listado.
    const vista = await leer(id);
    expect(vista.transiciones[1]).toMatchObject({ horaDelHecho: alas("09:00"), horaCorregida: alas("11:00") });
    expect(vista.transiciones[2].horaCorregida).toBeNull();
    const { circulaciones } = (await pedir(ANA, "GET", CIRCULACIONES)).json();
    expect(circulaciones[0]).toMatchObject({
      pertenencia: "propia",
      primerHecho: { horaDelHecho: alas("09:00"), horaCorregida: alas("11:00") },
    });
    await noGuardaNada(() => confirmar(correccion.id), 409, "pedido-ya-respondido");
    await noGuardaNada(() => descartar(correccion.id), 409, "pedido-ya-respondido");
  });

  it("REQ-TRA-001: vale para cualquier paso: el que no es el primero cambia de lado el hecho y no el tren; la programación no se corrige", async () => {
    await tomaFijada("10:30");
    const id = await tren(["09:00", "09:10", "09:20"]);
    expect((await corregida(await pasoDe(id, 4), "10:30")).cambioDeLado).toEqual({
      de: "bcyl",
      a: "propia",
      cambiaElHecho: true,
      cambiaElTren: false,
    });
    expect(await pertenencias(id)).toEqual(["bcyl", "bcyl", "bcyl", "propia"]);
    // Sin cruzar la hora de la toma no cambia de lado nada, y al revés pasa a BCyL.
    expect((await corregida(await pasoDe(id, 3), "10:29")).cambioDeLado).toMatchObject({
      de: "bcyl",
      a: "bcyl",
      cambiaElHecho: false,
      cambiaElTren: false,
    });
    const programacion = await noGuardaNada(
      async () => pedirCorreccion(await pasoDe(id, 1), "10:00"),
      422,
      "correccion-invalida",
    );
    expect(programacion.json().errores).toMatchObject([{ campo: "transicionId" }]);
  });

  it("REQ-TRA-001: con la línea sin su toma de posesión, el hecho sigue pendiente y al fijarla vale la hora corregida", async () => {
    const id = await tren(["09:00"]);
    expect((await corregida(await pasoDe(id), "11:00")).cambioDeLado).toMatchObject({
      de: "pendiente",
      a: "pendiente",
      cambiaElTren: false,
    });
    expect(await pertenencias(id)).toEqual(["pendiente", "pendiente"]);
    await tomaFijada("10:30");
    expect(await pertenencias(id)).toEqual(["propia", "propia"]);
  });

  it("REQ-TRA-001: una hora posterior al reloj da 422; también la misma hora, una que no existe, con fracción, de otra línea o sin motivo o respaldo", async () => {
    const id = await tren(["09:00"]);
    const paso = await pasoDe(id);
    const campos = async (mas: object) =>
      (await noGuardaNada(() => pedirCorreccion(paso, "10:00", mas), 422, "correccion-invalida"))
        .json()
        .errores.map((e: { campo: string }) => e.campo);
    const futura = await noGuardaNada(
      () => pedirCorreccion(paso, "10:00", { horaCorregida: "2027-03-02T15:00:01-03:00" }),
      422,
      "correccion-invalida",
    );
    expect(futura.json().errores).toEqual([
      { campo: "horaCorregida", mensaje: "Esa hora todavía no pasó: ahora son las 2027-03-02T15:00:00-03:00" },
    ]);
    expect(await campos({ horaCorregida: alas("09:00") })).toEqual(["horaCorregida"]);
    expect(await campos({ horaCorregida: "2027-03-01T12:00:00Z" })).toEqual(["horaCorregida"]);
    expect(await campos({ horaCorregida: "2027-02-30T10:00:00-03:00" })).toEqual(["horaCorregida"]);
    expect(await campos({ horaCorregida: "2027-03-01T10:00:00.500-03:00" })).toEqual(["horaCorregida"]);
    expect(await campos({ linea: "urquiza" })).toEqual(["linea"]);
    expect(await campos({ motivo: "  ", respaldo: " " })).toEqual(["motivo", "respaldo"]);
    for (const falta of [{ motivo: undefined }, { respaldo: undefined }, { horaCorregida: "ayer" }]) {
      await noGuardaNada(() => pedirCorreccion(paso, "10:00", falta), 400);
    }
    // La de este mismo instante ya pasó.
    expect((await pedida(paso, "10:00", { horaCorregida: "2027-03-02T15:00:00-03:00" })).estado).toBe("pendiente");
  });

  it("REQ-TRA-001: hay una sola sin confirmar por paso; se descarta con motivo, también quien la pidió, y no vale", async () => {
    await tomaFijada("10:30");
    const id = await tren(["09:00", "09:10"]);
    const paso = await pasoDe(id);
    const primera = await pedida(paso, "11:00");
    await noGuardaNada(() => pedirCorreccion(paso, "11:05"), 409, "correccion-pendiente");
    // Otro paso del mismo tren tiene la suya, y confirmarla no traba la primera.
    await corregida(await pasoDe(id, 3), "11:10");
    await noGuardaNada(() => descartar(primera.id, ANA, "  "), 422, "correccion-invalida");
    const r = await descartar(primera.id, ANA);
    expect(r.json()).toMatchObject({ estado: "descartado", motivoDelDescarte: "La hora buena era otra" });
    expect(await pertenencias(id)).toEqual(["bcyl", "bcyl", "propia"]);
    await noGuardaNada(() => confirmar(primera.id), 409, "pedido-ya-respondido");
  });

  it("REQ-TRA-001: una corrección mal hecha se corrige con otra: vale la última confirmada y las anteriores quedan a la vista", async () => {
    await tomaFijada("10:30");
    const id = await tren(["09:00"]);
    const paso = await pasoDe(id);
    await corregida(paso, "11:00");
    await noGuardaNada(() => pedirCorreccion(paso, "11:00"), 422, "correccion-invalida");
    expect(await corregida(paso, "09:05")).toMatchObject({
      version: 2,
      horaDelHecho: alas("09:00"),
      horaAnterior: alas("11:00"),
      horaCorregida: alas("09:05"),
      cambioDeLado: { de: "propia", a: "bcyl", cambiaElTren: true },
    });
    expect(await pertenencias(id)).toEqual(["bcyl", "bcyl"]);
    expect((await leer(id)).transiciones[1]).toMatchObject({
      horaDelHecho: alas("09:00"),
      horaCorregida: alas("09:05"),
    });
    // La original también se puede volver a poner.
    await corregida(paso, "09:00");
    const { correcciones } = (await pedir(ANA, "GET", `${CORRECCIONES}?circulacionId=${id}`)).json();
    expect(correcciones.map((c: { version: number; horaCorregida: string }) => [c.version, c.horaCorregida])).toEqual([
      [3, alas("09:00")],
      [2, alas("09:05")],
      [1, alas("11:00")],
    ]);
  });

  it("REQ-TRA-001 y REQ-TRA-036: el informe original, su auditoría y su marca de desfase quedan intactos", async () => {
    await tomaFijada("10:30");
    const id = await tren(["09:00"]);
    const original = async () => ({
      pasos: (await loGuardado()).pasos,
      auditoria: (
        await sql`select * from auditoria.registro where recurso = ${`trafico.circulacion/${id}`} order by secuencia`.execute(
          entorno.dbDuena,
        )
      ).rows,
      marcados: (await pedir(ANA, "GET", `${CIRCULACIONES}?primerHechoConDesfase=true`))
        .json()
        .circulaciones.map((c: { id: string; primerHecho: { desfaseSegundos: number } }) => [
          c.id,
          c.primerHecho.desfaseSegundos,
        ]),
      desfases: (await pedir(ANA, "GET", `${CIRCULACIONES}/desfases`)).json(),
    });
    const antes = await original();
    expect(antes.marcados).toEqual([[id, -30 * 3600]]);
    await corregida(await pasoDe(id), "11:00");
    expect(await original()).toEqual(antes);
  });

  it("REQ-TRA-001: pedir, confirmar y descartar se auditan enteros y publican su evento, sin los textos ni las personas", async () => {
    await tomaFijada("10:30");
    const paso = await pasoDe(await tren(["09:00"]));
    const evento = (c: Record<string, unknown>) => {
      const { id: pedidoId, motivo, respaldo, motivoDelDescarte, estado, ...resto } = c;
      const { pedidoPor, pedidoEn, respondidoPor, respondidoEn, ...datos } = resto;
      return { version: 1, externo: false, datos: { pedidoId, ...datos } };
    };
    const recurso = (c: { id: string }) => `trafico.pedido-de-correccion-de-hora/${c.id}`;
    const primera = await pedida(paso, "11:00");
    expect(await ultimos()).toEqual({
      auditoria: {
        actor: "usuario:u-concesionario",
        accion: "crear",
        recurso: recurso(primera),
        antes: null,
        despues: primera,
      },
      evento: { tipo: "trafico.correccion-de-hora-pedida", ...evento(primera) },
    });
    const descartada = (await descartar(primera.id)).json();
    expect(await ultimos()).toEqual({
      auditoria: {
        actor: "usuario:u-eva",
        accion: "descartar",
        recurso: recurso(primera),
        antes: primera,
        despues: descartada,
      },
      evento: { tipo: "trafico.correccion-de-hora-descartada", ...evento(descartada) },
    });
    const segunda = await pedida(paso, "11:00");
    const confirmada = (await confirmar(segunda.id)).json();
    expect(await ultimos()).toEqual({
      auditoria: {
        actor: "usuario:u-eva",
        accion: "confirmar",
        recurso: recurso(segunda),
        antes: segunda,
        despues: confirmada,
      },
      evento: { tipo: "trafico.correccion-de-hora-confirmada", ...evento(confirmada) },
    });
  });
});

describe("quién corrige y quién ve", () => {
  it("REQ-TRA-001: el operador que informó el paso no la pide, no la confirma ni la descarta (403), ni con el cuerpo mal hecho", async () => {
    const id = await tren([]);
    expect((await informar(id, "alistada", alas("09:00"), OPERADOR)).statusCode).toBe(201);
    const paso = await pasoDe(id);
    const { id: correccion } = await pedida(paso, "11:00");
    const conOtroRol = { ...OPERADOR, roles: ["operador", "concesionario"] } as Usuario;
    for (const usuario of [OPERADOR, conOtroRol, USUARIOS.subcontratista, USUARIOS.cnrt]) {
      await noGuardaNada(() => pedirCorreccion(paso, "11:00", {}, usuario), 403);
      await noGuardaNada(() => pedir(usuario, "POST", CORRECCIONES, { transicionId: paso }), 403);
      await noGuardaNada(() => pedir(usuario, "POST", CORRECCIONES, { transicionId: "\u0000" }), 403);
      await noGuardaNada(() => confirmar(correccion, usuario), 403);
      await noGuardaNada(() => descartar(correccion, usuario), 403);
    }
  });

  it("REQ-TRA-001: quien no ve el tren recibe 404 en todas las rutas y no lo encuentra en el listado", async () => {
    const id = await tren(["09:00"]);
    const paso = await pasoDe(id);
    const { id: correccion } = await pedida(paso, "11:00");
    const enOtroRamal = await tren(["09:00"], { ramal: "c4" });
    const { id: delOtroRamal } = await pedida(await pasoDe(enOtroRamal), "11:00");
    const casos = [
      [OTRO_OPERADOR, paso, correccion, 0],
      [OTRA_CONCESIONARIA, paso, correccion, 0],
      // Limitado al ramal c3: ve la primera y no la otra.
      [USUARIOS.subcontratista, await pasoDe(enOtroRamal), delOtroRamal, 1],
    ] as const;
    for (const [usuario, suPaso, suCorreccion, ve] of casos) {
      await noGuardaNada(() => pedirCorreccion(suPaso, "11:00", {}, usuario), 404);
      await noGuardaNada(() => pedir(usuario, "GET", `${CORRECCIONES}/${suCorreccion}`), 404);
      await noGuardaNada(() => confirmar(suCorreccion, usuario), 404);
      await noGuardaNada(() => descartar(suCorreccion, usuario), 404);
      expect((await pedir(usuario, "GET", CORRECCIONES)).json().correcciones).toHaveLength(ve);
      // Con el id de una ajena contesta igual que con uno que no existe.
      expect((await pedir(usuario, "GET", `${CORRECCIONES}?despuesDe=${suCorreccion}`)).json().correcciones).toEqual(
        [],
      );
    }
    await noGuardaNada(() => pedirCorreccion("trc_00000000-0000-4000-8000-000000000000", "11:00"), 404);
    await noGuardaNada(() => pedirCorreccion("no-es-un-id", "11:00"), 400);
  });

  it("REQ-TRA-001: un operador ve la hora original y la corregida de sus trenes, sin ningún texto escrito (contrato 7.2.10.2)", async () => {
    await tomaFijada("10:30");
    const id = await tren(["09:00"]);
    await corregida(await pasoDe(await tren(["09:00"], { operadorEmpresaId: "operador-dos" })), "11:00");
    const paso = await pasoDe(id);
    const descartada = await pedida(paso, "11:05");
    await descartar(descartada.id);
    const vigente = await corregida(paso, "11:00");

    const listado = async (usuario: Usuario) => (await pedir(usuario, "GET", CORRECCIONES)).json().correcciones;
    const suyas = (await listado(ANA)).filter((c: { circulacionId: string }) => c.circulacionId === id);
    expect(suyas).toHaveLength(2);
    const sin = (c: object) => ({ ...c, motivo: null, respaldo: null, motivoDelDescarte: null });
    expect(await listado(OPERADOR)).toEqual(suyas.map(sin));
    for (const c of suyas) {
      expect((await pedir(OPERADOR, "GET", `${CORRECCIONES}/${c.id}`)).json()).toEqual(sin(c));
    }
    const visto = await leer(id, OPERADOR);
    expect(visto).toMatchObject({
      pertenencia: "propia",
      primerHecho: { horaDelHecho: alas("09:00"), horaCorregida: alas("11:00") },
    });
    expect(JSON.stringify(visto)).not.toContain(TEXTOS.motivo);
    // Los demás que ven el tren leen los textos.
    for (const usuario of [USUARIOS.cnrt, USUARIOS.subcontratista]) {
      expect((await pedir(usuario, "GET", `${CORRECCIONES}/${vigente.id}`)).json()).toEqual(vigente);
    }
  });

  it("REQ-TRA-001: el listado se filtra por línea, estado y tren, en páginas", async () => {
    const [uno, dos] = [await tren(["09:00", "09:10"]), await tren(["09:00"], { linea: "urquiza" })];
    const a = await corregida(await pasoDe(uno), "09:01");
    const b = await pedida(await pasoDe(uno, 3), "09:11");
    const c = await pedida(await pasoDe(dos), "09:02", { linea: "urquiza" });
    const ids = async (consulta: string) => {
      const r = await pedir(ANA, "GET", `${CORRECCIONES}?${consulta}`);
      expect(r.statusCode, r.body).toBe(200);
      const { correcciones, siguiente } = r.json();
      return [correcciones.map((x: { id: string }) => x.id), siguiente];
    };
    expect(await ids("linea=urquiza")).toEqual([[c.id], null]);
    expect(await ids("estado=confirmado")).toEqual([[a.id], null]);
    expect(await ids(`circulacionId=${uno}`)).toEqual([[b.id, a.id], null]);
    expect(await ids("limite=2")).toEqual([[c.id, b.id], b.id]);
    expect(await ids(`limite=2&despuesDe=${b.id}`)).toEqual([[a.id], null]);
    expect((await pedir(ANA, "GET", `${CORRECCIONES}?circulacionId=x`)).statusCode).toBe(400);
  });

  it("REQ-PLA-003: los textos libres son tres; su ayuda dice quién los lee y pide no escribir datos de personas", () => {
    type Esquema = { properties?: Record<string, { enum?: unknown; pattern?: string; description?: string }> };
    type Cuerpo = { content: Record<string, { schema: Esquema }> };
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: Cuerpo; responses: Record<string, Cuerpo> }>>;
    };
    const libres = Object.entries(paths)
      .filter(([ruta]) => ruta.startsWith(CORRECCIONES))
      .flatMap(([ruta, metodos]) =>
        Object.values(metodos).flatMap((m) =>
          Object.entries(m.requestBody?.content["application/json"]?.schema.properties ?? {})
            .filter(([, e]) => !e.enum && !e.pattern)
            .map(([campo, { description = "" }]) => {
              expect(description).toMatch(/lo leen todos los que ven el tren.*subcontratista.*CNRT; un operador, no/i);
              expect(description).toMatch(/no escribas nombres ni datos de personas/i);
              return `${ruta} ${campo}`;
            }),
        ),
      );
    expect(libres.sort()).toEqual([
      `${CORRECCIONES} motivo`,
      `${CORRECCIONES} respaldo`,
      `${CORRECCIONES}/{id}/descarte motivo`,
    ]);
    const respuesta = paths[`${CORRECCIONES}/{id}`]?.get?.responses["200"]?.content["application/json"]?.schema;
    for (const campo of ["motivo", "respaldo", "motivoDelDescarte"]) {
      expect(respuesta?.properties?.[campo]?.description, campo).toContain("no se muestra");
    }
  });
});

describe("la hora de la toma de posesión mira la hora corregida", () => {
  const cambian = (aPropia: [number, number], aBcyl: [number, number], cambio = true) => [
    { de: cambio ? "bcyl" : "pendiente", a: "propia", trenes: aPropia[0], hechos: aPropia[1] },
    { de: cambio ? "propia" : "pendiente", a: "bcyl", trenes: aBcyl[0], hechos: aBcyl[1] },
  ];

  it("REQ-TRA-001: el 409 al correr la hora mira la corregida: frena lo que ahora es propio y no lo que dejó de serlo", async () => {
    await tomaFijada("10:30");
    const paso = await pasoDe(await tren(["11:00"]));
    await noGuardaNada(() => cargarLaToma("12:00", CAMBIO), 409, "circulaciones-propias-antes");
    // Con la hora buena, ese tren era de BCyL: ya no frena.
    await corregida(paso, "09:00");
    const pedido = await tomaCargada("12:00", CAMBIO);
    expect(pedido.cambianDeLado).toEqual(cambian([0, 0], [0, 0]));
    // Pedido el cambio, otra corrección deja un hecho propio antes: la confirmación lo ve y también da 409.
    await corregida(paso, "11:30");
    const r = await noGuardaNada(() => confirmarLaToma(pedido.id), 409, "circulaciones-propias-antes");
    expect(r.json().detail).toContain("Un hecho propio");
  });

  it("REQ-TRA-001: para saber si un paso va antes que los previos de su tren también se mira la corregida", async () => {
    await tomaFijada("10:00");
    const id = await tren(["14:05", "10:10"]);
    // El de las 10:10 no frena: va antes que el primero. Con el primero corregido a las 10:05, sí.
    expect((await tomaCargada("10:20", CAMBIO)).cambianDeLado).toEqual(cambian([0, 0], [0, 1]));
    const { pedidos } = (await pedir(ANA, "GET", `${PEDIDOS}?estado=pendiente`)).json();
    await pedir(EVA, "POST", `${PEDIDOS}/${pedidos[0].id}/descarte`, { motivo: "Se pide de nuevo" });
    await corregida(await pasoDe(id), "10:05");
    const r = await noGuardaNada(() => cargarLaToma("10:20", CAMBIO), 409, "circulaciones-propias-antes");
    expect(r.json().detail).toContain("2 hechos propios");
  });

  it("REQ-TRA-001: la cuenta de trenes y hechos que cambian de lado usa la hora corregida, en la primera carga y en un cambio", async () => {
    const id = await tren(["09:00", "09:10"]);
    await corregida(await pasoDe(id), "11:00");
    const primera = await tomaCargada("10:30");
    expect(primera.cambianDeLado).toEqual(cambian([1, 1], [0, 1], false));
    expect((await confirmarLaToma(primera.id)).statusCode).toBe(200);
    expect((await tomaCargada("12:00", ACEPTA)).cambianDeLado).toEqual(cambian([0, 0], [1, 1]));
  });

  it.each([
    ["en la primera carga", () => Promise.resolve(), "10:30", {}],
    ["en un cambio más temprano", () => tomaFijada("12:00"), "10:30", CAMBIO],
    ["en un cambio más tarde, aceptado", () => tomaFijada("08:00"), "10:30", ACEPTA],
  ] as const)(
    "REQ-TRA-001: %s, confirmar una corrección con el pedido pendiente cambia sus números y su confirmación da 409",
    async (_, preparar, hora, mas) => {
      await preparar();
      const id = await tren(["09:00"]);
      const paso = await pasoDe(id);
      const correccion = await pedida(paso, "11:00");
      const viejo = await tomaCargada(hora, mas);
      expect((await confirmar(correccion.id)).statusCode).toBe(200);
      await noGuardaNada(() => confirmarLaToma(viejo.id), 409, "cambiaron-los-numeros");
      await pedir(EVA, "POST", `${PEDIDOS}/${viejo.id}/descarte`, { motivo: "Se corrigió un paso" });
      const nuevo = await tomaCargada(hora, mas);
      expect(nuevo.cambianDeLado).not.toEqual(viejo.cambianDeLado);
      expect((await confirmarLaToma(nuevo.id)).statusCode).toBe(200);
      expect(await pertenencias(id)).toEqual(["propia", "propia"]);
    },
  );

  it("REQ-TRA-001: dos correcciones que se compensan dejan los mismos números con otros trenes: también da 409", async () => {
    const [uno, dos] = [await tren(["09:00"]), await tren(["11:00"])];
    const pedido = await tomaCargada("10:30");
    await corregida(await pasoDe(uno), "11:00");
    await corregida(await pasoDe(dos), "09:00");
    const r = await noGuardaNada(() => confirmarLaToma(pedido.id), 409, "cambiaron-los-numeros");
    expect(r.json().detail).toContain("no son los mismos");
  });

  it("REQ-TRA-001: una corrección que no cambia de lado nada no traba el pedido pendiente", async () => {
    const paso = await pasoDe(await tren(["09:00"]));
    const pedido = await tomaCargada("10:30");
    await corregida(paso, "09:30");
    expect((await confirmarLaToma(pedido.id)).statusCode).toBe(200);
  });

  it("REQ-TRA-001: si la hora de la toma cambió después de pedir la corrección, ya no cambia de lado como decía: 409 y se pide de nuevo", async () => {
    await tomaFijada("10:30");
    const id = await tren(["09:00"]);
    const paso = await pasoDe(id);
    const vieja = await pedida(paso, "10:00");
    expect(vieja.cambioDeLado).toMatchObject({ de: "bcyl", a: "bcyl" });
    await tomaFijada("09:30", CAMBIO);
    const r = await noGuardaNada(() => confirmar(vieja.id), 409, "cambio-de-lado-distinto");
    expect(r.json().detail).toContain("de «bcyl» a «propia»");
    await descartar(vieja.id);
    expect((await corregida(paso, "10:00")).cambioDeLado).toMatchObject({ a: "propia", cambiaElTren: true });
    expect(await pertenencias(id)).toEqual(["propia", "propia"]);
  });
});

describe("a la vez que otras escrituras de la línea", () => {
  it("REQ-TRA-001: una corrección antes que la confirmación de la hora de la toma: la toma espera, la ve y da 409", async () => {
    const correccion = await pedida(await pasoDe(await tren(["09:00"])), "11:00");
    const pedido = await tomaCargada("10:30");
    const [uno, dos] = await unoAntesQueOtro(
      () => confirmar(correccion.id),
      () => confirmarLaToma(pedido.id),
    );
    expect(uno.statusCode, uno.body).toBe(200);
    expect(dos.json(), dos.body).toMatchObject({ status: 409, codigo: "cambiaron-los-numeros" });
  });

  it("REQ-TRA-001: la confirmación de la hora de la toma antes que una corrección: la corrección espera, la ve y da 409", async () => {
    const correccion = await pedida(await pasoDe(await tren(["09:00"])), "11:00");
    const pedido = await tomaCargada("10:30");
    const [uno, dos] = await unoAntesQueOtro(
      () => confirmarLaToma(pedido.id),
      () => confirmar(correccion.id),
    );
    expect(uno.statusCode, uno.body).toBe(200);
    expect(dos.json(), dos.body).toMatchObject({ status: 409, codigo: "cambio-de-lado-distinto" });
  });

  it("REQ-TRA-001: una corrección y un paso nuevo del mismo tren se ordenan, en los dos sentidos, y quedan los dos", async () => {
    await tomaFijada("10:30");
    for (const primeroLaCorreccion of [true, false]) {
      const id = await tren(["09:00"]);
      const correccion = await pedida(await pasoDe(id), "11:00");
      const pasos = [() => confirmar(correccion.id), () => informar(id, "lista_para_partir", alas("11:10"))] as const;
      const [uno, dos] = await (primeroLaCorreccion
        ? unoAntesQueOtro(pasos[0], pasos[1])
        : unoAntesQueOtro(pasos[1], pasos[0]));
      expect([uno.statusCode, dos.statusCode]).toEqual(primeroLaCorreccion ? [200, 201] : [201, 200]);
      if (primeroLaCorreccion) expect(dos.json().pertenencia).toBe("propia");
      expect(await pertenencias(id)).toEqual(["propia", "propia", "propia"]);
    }
  });

  it("REQ-TRA-001: dos personas confirman la misma, o piden sobre el mismo paso: vale una y la otra recibe 409", async () => {
    const paso = await pasoDe(await tren(["09:00"]));
    const pedidas = await unoAntesQueOtro(
      () => pedirCorreccion(paso, "11:00"),
      () => pedirCorreccion(paso, "11:05"),
    );
    expect(pedidas.map((r) => r.statusCode)).toEqual([201, 409]);
    const { id } = pedidas[0].json();
    const respuestas = await unoAntesQueOtro(
      () => confirmar(id),
      () => confirmar(id, { ...EVA, id: "u-luz" }),
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual([200, 409]);
  });

  it("REQ-TRA-001: corregir, informar y cambiar la hora de la toma todo junto, en dos líneas: ninguno se traba con otro", async () => {
    const LINEAS = ["belgrano", "urquiza"] as const;
    for (const hora of ["10:30", "12:00", "10:00"]) {
      const trenes = await Promise.all(LINEAS.flatMap((linea) => [1, 2, 3].map(() => tren(["09:00"], { linea }))));
      const correcciones: string[] = [];
      for (const [i, id] of trenes.entries()) {
        correcciones.push((await pedida(await pasoDe(id), "11:00", { linea: LINEAS[i < 3 ? 0 : 1] })).id);
      }
      const tomas: string[] = [];
      for (const linea of LINEAS) tomas.push((await tomaCargada(hora, { ...ACEPTA, linea })).id);
      const [corregidas, pasos, confirmadas] = await Promise.all([
        Promise.all(correcciones.map((id) => confirmar(id))),
        Promise.all(trenes.map((id) => informar(id, "lista_para_partir", alas("11:10")))),
        Promise.all(tomas.map((id) => confirmarLaToma(id))),
      ]);
      expect(pasos.map((r) => r.statusCode)).toEqual(Array(6).fill(201));
      for (const r of [...corregidas, ...confirmadas]) {
        if (r.statusCode !== 200) expect(r.json().status, r.body).toBe(409);
      }
      // Los que recibieron 409 se descartan: el tren queda donde dicen la hora que vale y la toma que rige.
      for (const [i, r] of confirmadas.entries()) {
        if (r.statusCode === 409) await pedir(EVA, "POST", `${PEDIDOS}/${tomas[i]}/descarte`, { motivo: "Cambió" });
      }
      const rigen = (await pedir(ANA, "GET", "/trafico/tomas-de-posesion")).json().tomas as {
        linea: string;
        tomaDePosesion: string;
      }[];
      for (const [i, id] of trenes.entries()) {
        const rige = rigen.find((t) => t.linea === LINEAS[i < 3 ? 0 : 1])?.tomaDePosesion;
        const vale = alas(corregidas[i]?.statusCode === 200 ? "11:00" : "09:00");
        expect((await leer(id)).pertenencia).toBe(rige === undefined ? "pendiente" : vale >= rige ? "propia" : "bcyl");
      }
    }
  });
});
