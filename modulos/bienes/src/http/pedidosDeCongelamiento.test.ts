// El inventario inicial lo pide congelar una persona y lo confirma otra (T1-476; REQ-BIE-006; PBCG 2.1.1.1; contrato
// 5.4.2 y 9.6.7), por HTTP, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011). Del lado de la red
// hay una tabla de prueba que sigue el orden de su SPEC.md, como en `actaDeLaRed.test.ts`: su candado, leer, y recién ahí
// auditar y escribir.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { darDeAltaLinea } from "@crm/red";
import type { LeerActaConfirmadaDeLaRed } from "@crm/red-ferroviaria/contratos";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as aplicacion from "../aplicacion/index.ts";
import { guardarInventarioInicial, loQueSeCongela } from "../aplicacion/inventarioInicial.ts";
import { salDelPedido } from "../aplicacion/pedidoDeCongelamientoGuardado.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const { cerrarInformeConjunto, registrarBien, registrarRelevamiento } = aplicacion;

type Acta = { fechaDelActa: string; referenciaDelActa: string };
const ACTA: Acta = { fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" };
const OTRA: Acta = { fechaDelActa: "2027-03-09", referenciaDelActa: "Acta de TdP N.º 1" };
const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const INVENTARIOS = "/bienes/inventarios-iniciales";

const QUIEN_PIDE = USUARIOS.concesionario;
const OTRA_PERSONA = USUARIOS.colega;
/** Del concesionario, con alcance sobre un solo ramal: no tiene la línea entera. */
const DE_UN_RAMAL: Usuario = {
  ...USUARIOS.colega,
  id: "u-de-un-ramal",
  alcance: { ...USUARIOS.colega.alcance, ramales: ["c3"] },
};

/** De otra empresa, con alcance también sobre la concesionaria: responde solo lo de la suya. */
const DE_OTRA_EMPRESA_CON_ALCANCE: Usuario = {
  ...USUARIOS.otraEmpresa,
  id: "u-otra-con-alcance",
  alcance: { ...USUARIOS.otraEmpresa.alcance, empresas: ["otra-concesionaria", "concesionaria"] },
};

let entorno: Entorno;
let alLeer: () => Promise<void> = async () => {};
/** Suelta la transacción que quedó parada aunque el test falle antes. */
let soltar = () => {};

const candadoDeLaRed = (linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`prueba.red/${linea}`}, 0))`;

const actaDeLaRed: LeerActaConfirmadaDeLaRed = async (trx, { linea }) => {
  await candadoDeLaRed(linea).execute(trx);
  const { rows } = await sql<Acta>`
    select fecha::text as "fechaDelActa", referencia as "referenciaDelActa"
      from prueba.actas_de_la_red where linea = ${linea}`.execute(trx);
  await alLeer();
  return rows[0] ?? null;
};

const confirmarLaRed = (linea: string, acta: Acta, conElCandado: () => Promise<void> = async () => {}) =>
  entorno.db.transaction().execute(async (trx) => {
    await candadoDeLaRed(linea).execute(trx);
    await conElCandado();
    await auditar<TablasDeBienes>(trx, { actor: "usuario:u-red", accion: "confirmar", recurso: `prueba.red/${linea}` });
    await sql`insert into prueba.actas_de_la_red values (${linea}, ${acta.fechaDelActa}::date, ${acta.referenciaDelActa})`.execute(
      trx,
    );
  });

/** Una línea nueva con un bien relevado y su informe conjunto cerrado; devuelve el id del bien. */
async function prepararLinea(linea: string, cerrar = true) {
  await entorno.dbAdmin.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: linea, nombre: linea }));
  const deps = entorno.dependencias;
  const bien = await registrarBien(deps, USUARIOS.reservado, {
    clase: "transferido",
    linea,
    tipo: "vehiculo",
    descripcion: `Camioneta de ${linea}`,
    estado: "bueno",
  });
  await registrarRelevamiento(deps, USUARIOS.reservado, {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  if (cerrar) {
    await cerrarInformeConjunto(deps, USUARIOS.reservado, { linea, motivo: "Cierre del informe (contrato 6.1)" });
  }
  return bien.id;
}

const http = async (usuario: Usuario, method: "GET" | "POST" | "PATCH", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });

const pedir = (linea: string, acta: object = ACTA, usuario: Usuario = QUIEN_PIDE) =>
  http(usuario, "POST", PEDIDOS, { linea, ...acta });
const responder = (id: string, como: "confirmacion" | "rechazo" | "retiro", usuario: Usuario, motivo?: string | null) =>
  http(usuario, "POST", `${PEDIDOS}/${id}/${como}`, como === "confirmacion" ? undefined : { motivo });
const confirmar = (id: string, usuario: Usuario = OTRA_PERSONA) => responder(id, "confirmacion", usuario);

/** Un pedido abierto en la línea. */
async function pedido(linea: string, acta: Acta = ACTA) {
  const r = await pedir(linea, acta);
  expect(r.statusCode, r.body).toBe(201);
  return r.json<{ id: string; huella: string }>();
}

const codigo = (r: { statusCode: number; json: () => { codigo?: string } }) => [r.statusCode, r.json().codigo];

const estadoDe = async (id: string) =>
  (
    await sql<{ estado: string }>`select estado from bienes.pedidos_de_congelamiento where id = ${id}`.execute(
      entorno.db,
    )
  ).rows[0]?.estado;

/** Los inventarios de la línea, y los registros y los eventos de su congelamiento. */
async function congelados(linea: string) {
  const { rows } = await sql<{ inventarios: number; auditoria: number; eventos: number }>`
    select (select count(*)::int from bienes.inventarios_iniciales where linea = ${linea}) as inventarios,
           (select count(*)::int from auditoria.registro
             where accion = 'congelar' and despues->>'linea' = ${linea}) as auditoria,
           (select count(*)::int from eventos.outbox
             where tipo = 'bienes.inventario-inicial-congelado' and datos->>'linea' = ${linea}) as eventos`.execute(
    entorno.dbAdmin,
  );
  return rows[0];
}
const NADA = { inventarios: 0, auditoria: 0, eventos: 0 };
const UNO = { inventarios: 1, auditoria: 1, eventos: 1 };

/** Lo auditado y lo publicado de un pedido, en orden, con su transacción. */
async function rastroDelPedido(id: string) {
  const auditoria = await sql<{ xmin: string; accion: string; actor: string; despues: Record<string, unknown> }>`
    select xmin::text as xmin, accion, actor, despues from auditoria.registro
     where recurso = ${`bienes.pedido-de-congelamiento/${id}`} order by secuencia`.execute(entorno.dbAdmin);
  const eventos = await sql<{ xmin: string; tipo: string; datos: Record<string, unknown> }>`
    select xmin::text as xmin, tipo, datos from eventos.outbox where datos->>'pedidoId' = ${id} order by seq`.execute(
    entorno.dbAdmin,
  );
  return { auditoria: auditoria.rows, eventos: eventos.rows };
}

/** Espera a que `cuantas` transacciones de esta base estén esperando un candado. */
const esperando = (cuantas: number) =>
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
    .toBe(cuantas);

/** Para la primera que lea el acta de la red, ya con los dos candados; `sigue` la suelta. */
function pararAlLeer() {
  let sigue = () => {};
  const suelta = new Promise<void>((resolver) => {
    sigue = resolver;
  });
  soltar = sigue;
  const adentro = new Promise<void>((entro) => {
    let primera = true;
    alLeer = async () => {
      if (!primera) return;
      primera = false;
      entro();
      await suelta;
    };
  });
  return { adentro, sigue };
}

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", { actaDeLaRed });
  await sql`
    create schema prueba;
    create table prueba.actas_de_la_red (linea text primary key, fecha date not null, referencia text not null);
    grant usage on schema prueba to crm_app;
    grant select, insert on prueba.actas_de_la_red to crm_app`.execute(entorno.dbAdmin);
});
beforeEach(() => {
  alLeer = async () => {};
  soltar = () => {};
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("pedir y confirmar", () => {
  it("REQ-BIE-006: el pedido no congela nada; quien lo mira ve qué se congela con su huella, y al confirmarlo otra persona queda congelado eso, con las dos personas en el inventario y en la auditoría", async () => {
    const bienId = await prepararLinea("dos-personas");
    const r = await pedir("dos-personas", { ...ACTA, referenciaDelActa: "  Acta de TdP N.º 1 " });
    expect(r.statusCode, r.body).toBe(201);
    const creado = r.json();
    expect(r.headers.location).toBe(`${PEDIDOS}/${creado.id}`);
    expect(creado).toMatchObject({
      ...ACTA,
      linea: "dos-personas",
      estado: "abierto",
      finDeLaLineaDeBase: "2029-03-10",
      pedidoPor: "usuario:u-concesionario",
      respondidoPor: null,
      inventarioId: null,
    });
    expect(await congelados("dos-personas")).toEqual(NADA);

    const visto = (await http(OTRA_PERSONA, "GET", `${PEDIDOS}/${creado.id}`)).json();
    expect(visto.seCongela).toMatchObject({ huella: creado.huella, cambio: false });
    expect(visto.seCongela.contenido).toMatchObject({ ...ACTA, bienes: [{ bienId, estado: "bueno", version: 1 }] });
    expect(huellaDeContenido(visto.seCongela.contenido)).toBe(creado.huella);

    const confirmado = await confirmar(creado.id);
    expect(confirmado.statusCode, confirmado.body).toBe(200);
    const { inventarioId } = confirmado.json();
    expect(confirmado.json()).toMatchObject({ estado: "confirmado", respondidoPor: "usuario:u-colega", motivo: null });
    expect(await congelados("dos-personas")).toEqual(UNO);
    const inventario = (await http(QUIEN_PIDE, "GET", `${INVENTARIOS}/${inventarioId}`)).json();
    expect(inventario).toMatchObject({
      ...ACTA,
      huella: creado.huella,
      contenido: visto.seCongela.contenido,
      congeladoPor: "usuario:u-colega",
      pedidoPor: "usuario:u-concesionario",
      pedidoId: creado.id,
    });

    const { auditoria, eventos } = await rastroDelPedido(creado.id);
    expect(auditoria.map(({ accion, actor }) => [accion, actor])).toEqual([
      ["pedir-congelamiento", "usuario:u-concesionario"],
      ["confirmar-congelamiento", "usuario:u-colega"],
    ]);
    expect(eventos.map((e) => e.tipo)).toEqual(["bienes.congelamiento-pedido", "bienes.congelamiento-confirmado"]);
    expect(eventos[1]?.datos).toMatchObject({
      pedidoPor: "usuario:u-concesionario",
      autor: "usuario:u-colega",
      inventarioId,
    });
    const { rows: congelar } = await sql<{ xmin: string; actor: string; despues: object }>`
      select xmin::text as xmin, actor, despues from auditoria.registro
       where recurso = ${`bienes.inventario-inicial/${inventarioId}`}`.execute(entorno.dbAdmin);
    expect(congelar).toMatchObject([
      {
        actor: "usuario:u-colega",
        despues: { pedidoPor: "usuario:u-concesionario", congeladoPor: "usuario:u-colega" },
      },
    ]);
    // El inventario, el pedido, su auditoría y sus eventos, en una sola transacción.
    const { rows: filas } = await sql<{ xmin: string }>`
      select xmin::text as xmin from bienes.inventarios_iniciales where id = ${inventarioId}
      union all select xmin::text from bienes.pedidos_de_congelamiento where id = ${creado.id}`.execute(
      entorno.dbAdmin,
    );
    const transacciones = [...filas, congelar[0], auditoria[1], eventos[1]].map((f) => f?.xmin);
    expect(new Set(transacciones).size).toBe(1);

    // La verificación compara también quién lo pidió con el registro encadenado.
    const verificar = async () =>
      (await http(QUIEN_PIDE, "POST", `${INVENTARIOS}/${inventarioId}/verificacion`)).json();
    expect((await verificar()).integro).toBe(true);
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query("update bienes.inventarios_iniciales set pedido_por = 'usuario:otra' where id = $1", [
        inventarioId,
      ]);
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    const alterado = await verificar();
    expect(alterado.integro).toBe(false);
    expect(JSON.stringify(alterado.comprobaciones)).toContain("pedido_por");
  });

  it("REQ-BIE-006: quien pidió no lo confirma ni lo rechaza, tampoco con su id escrito distinto; otra persona no lo retira", async () => {
    await prepararLinea("misma-persona");
    const { id } = await pedido("misma-persona");
    for (const mismo of [
      QUIEN_PIDE,
      { ...QUIEN_PIDE, id: "U-Concesionario" },
      { ...QUIEN_PIDE, id: "u-concesionario " },
    ]) {
      expect(codigo(await confirmar(id, mismo)), mismo.id).toEqual([403, "separacion-de-funciones"]);
      expect(codigo(await responder(id, "rechazo", mismo, "No va"))).toEqual([403, "separacion-de-funciones"]);
    }
    expect(codigo(await responder(id, "retiro", OTRA_PERSONA, "No va"))).toEqual([403, "no-es-quien-pidio"]);
    expect(await estadoDe(id)).toBe("abierto");
    expect(await congelados("misma-persona")).toEqual(NADA);
  });

  it("REQ-BIE-006: pedir, confirmar, rechazar, retirar y mirar exigen ser del concesionario, de la misma empresa y con la línea entera en el alcance", async () => {
    await prepararLinea("con-alcance");
    for (const usuario of [DE_UN_RAMAL, USUARIOS.soloUrquiza]) {
      expect((await pedir("con-alcance", ACTA, usuario)).statusCode, usuario.id).toBe(404);
    }
    const { operadorDeLaConcesionaria: operador, cnrt } = USUARIOS;
    for (const usuario of [operador, cnrt]) {
      expect((await pedir("con-alcance", ACTA, usuario)).statusCode, usuario.id).toBe(403);
    }
    const { id } = await pedido("con-alcance");
    // Quien pidió, si perdió el alcance sobre la línea entera, tampoco lo retira.
    const sinLaLinea: Usuario = { ...QUIEN_PIDE, alcance: DE_UN_RAMAL.alcance };
    for (const usuario of [
      DE_UN_RAMAL,
      USUARIOS.soloUrquiza,
      USUARIOS.otraEmpresa,
      DE_OTRA_EMPRESA_CON_ALCANCE,
      sinLaLinea,
    ]) {
      for (const como of ["confirmacion", "rechazo", "retiro"] as const) {
        expect((await responder(id, como, usuario, "No va")).statusCode, `${usuario.id} ${como}`).toBe(404);
      }
      expect((await http(usuario, "GET", `${PEDIDOS}/${id}`)).statusCode).toBe(404);
      const { pedidos } = (await http(usuario, "GET", PEDIDOS)).json();
      expect(pedidos.map((p: { id: string }) => p.id)).not.toContain(id);
    }
    for (const usuario of [operador, cnrt]) {
      for (const como of ["confirmacion", "rechazo", "retiro"] as const) {
        expect((await responder(id, como, usuario, "No va")).statusCode, `${usuario.id} ${como}`).toBe(403);
      }
      expect((await http(usuario, "GET", `${PEDIDOS}/${id}`)).statusCode).toBe(403);
      expect((await http(usuario, "GET", PEDIDOS)).statusCode).toBe(403);
    }
    expect((await confirmar("pci_no-existe")).statusCode).toBe(404);
    expect(await estadoDe(id)).toBe("abierto");
  });

  it("REQ-BIE-006: si lo que se va a congelar cambió desde el pedido, 409 sin congelar nada; pedido de nuevo, se congela lo nuevo", async () => {
    const bienId = await prepararLinea("contenido-cambiado");
    const viejo = await pedido("contenido-cambiado");
    // El reloj está quieto: el cambio rige desde el instante mismo del cierre del informe, y entra en lo que se congela.
    const cambio = await http(QUIEN_PIDE, "PATCH", `/bienes/inventario/${bienId}`, {
      version: 1,
      estado: "malo",
      motivo: "Corrección del estado",
    });
    expect(cambio.statusCode, cambio.body).toBe(200);

    const visto = (await http(OTRA_PERSONA, "GET", `${PEDIDOS}/${viejo.id}`)).json();
    expect(visto.seCongela).toMatchObject({ cambio: true, contenido: { bienes: [{ estado: "malo", version: 2 }] } });
    expect(visto.seCongela.huella).not.toBe(viejo.huella);
    expect(codigo(await confirmar(viejo.id))).toEqual([409, "contenido-cambiado"]);
    expect(await congelados("contenido-cambiado")).toEqual(NADA);
    expect(await estadoDe(viejo.id)).toBe("abierto");

    expect((await responder(viejo.id, "retiro", QUIEN_PIDE, "Cambió un estado")).statusCode).toBe(200);
    const nuevo = await pedido("contenido-cambiado");
    // T1-564: se congela ese contenido, con el valor al azar del pedido nuevo; por eso su huella es otra.
    const { contenido } = (await http(OTRA_PERSONA, "GET", `${PEDIDOS}/${nuevo.id}`)).json().seCongela;
    expect(contenido.sal).not.toBe(visto.seCongela.contenido.sal);
    expect(contenido).toEqual({ ...visto.seCongela.contenido, sal: contenido.sal });
    expect(nuevo.huella).toBe(huellaDeContenido(contenido));
    const confirmado = await confirmar(nuevo.id);
    expect(confirmado.statusCode, confirmado.body).toBe(200);
    const inventario = await http(QUIEN_PIDE, "GET", `${INVENTARIOS}/${confirmado.json().inventarioId}`);
    expect(inventario.json()).toMatchObject({ huella: nuevo.huella, contenido });
  });

  it("REQ-BIE-006: no se pide sin el acta, sin el informe conjunto cerrado, con otro pedido abierto ni con la línea ya congelada", async () => {
    await prepararLinea("un-pedido", false);
    expect(codigo(await pedir("un-pedido"))).toEqual([422, "informe-conjunto-abierto"]);
    await cerrarInformeConjunto(entorno.dependencias, USUARIOS.reservado, { linea: "un-pedido", motivo: "Cierre" });
    const sinActa = await pedir("un-pedido", { fechaDelActa: null, referenciaDelActa: " " });
    expect(sinActa.statusCode).toBe(422);
    expect(sinActa.json().errores).toMatchObject([{ campo: "fechaDelActa" }, { campo: "referenciaDelActa" }]);
    expect((await pedir("un-pedido", { ...ACTA, fechaDelActa: "2027-03-11" })).statusCode).toBe(422);
    // El carácter nulo no lo guarda PostgreSQL: es una falta del acta.
    const conNulo = { ...ACTA, referenciaDelActa: "Acta\0 1" };
    expect(codigo(await pedir("un-pedido", conNulo))).toEqual([422, "acta-invalida"]);
    expect(codigo(await http(OTRA_PERSONA, "POST", PEDIDOS, { linea: "un-pedido", ...conNulo }))).toEqual([
      422,
      "acta-invalida",
    ]);
    const { pedidos } = (await http(QUIEN_PIDE, "GET", `${PEDIDOS}?linea=un-pedido`)).json();
    expect(pedidos).toEqual([]);

    const { id } = await pedido("un-pedido");
    expect(codigo(await pedir("un-pedido", OTRA, OTRA_PERSONA))).toEqual([409, "pedido-de-congelamiento-abierto"]);
    expect((await confirmar(id)).statusCode).toBe(200);
    expect(codigo(await pedir("un-pedido"))).toEqual([409, "conflicto"]);
    expect(await congelados("un-pedido")).toEqual(UNO);
  });
});

describe("rechazar, retirar y consultar", () => {
  it.each([
    { como: "rechazo", usuario: OTRA_PERSONA, estado: "rechazado", accion: "rechazar-congelamiento" },
    { como: "retiro", usuario: QUIEN_PIDE, estado: "retirado", accion: "retirar-pedido-de-congelamiento" },
  ] as const)(
    "REQ-BIE-006: el $como lleva motivo, termina el pedido sin congelar y deja pedir de nuevo; el motivo queda solo en su columna reservada",
    async ({ como, usuario, estado, accion }) => {
      const linea = `con-${como}`;
      await prepararLinea(linea);
      const { id } = await pedido(linea);
      for (const motivo of [undefined, null, "", "  \n", "x".repeat(1001), "a\0b"]) {
        expect(codigo(await responder(id, como, usuario, motivo))).toEqual([422, "motivo-obligatorio"]);
      }
      expect(await estadoDe(id)).toBe("abierto");
      const motivo = "La fecha la dictó mal Juan Gómez";
      const r = await responder(id, como, usuario, ` ${motivo} `);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ estado, motivo, respondidoPor: `usuario:${usuario.id}`, inventarioId: null });

      const { auditoria, eventos } = await rastroDelPedido(id);
      expect(auditoria[1]).toMatchObject({
        accion,
        actor: `usuario:${usuario.id}`,
        despues: { motivo: "[reservado]" },
      });
      expect(eventos[1]).toMatchObject({ tipo: `bienes.congelamiento-${estado}`, xmin: auditoria[1]?.xmin });
      expect(JSON.stringify({ auditoria, eventos })).not.toContain("Juan Gómez");

      for (const [otra, quien] of [
        ["confirmacion", OTRA_PERSONA],
        ["rechazo", OTRA_PERSONA],
        ["retiro", QUIEN_PIDE],
      ] as const) {
        expect(codigo(await responder(id, otra, quien, "Otra vez"))).toEqual([409, "pedido-ya-respondido"]);
      }
      expect(await congelados(linea)).toEqual(NADA);
      expect((await http(OTRA_PERSONA, "GET", `${PEDIDOS}/${id}`)).json()).toMatchObject({ estado, seCongela: null });
      await pedido(linea);
    },
  );

  it("REQ-BIE-006: el listado filtra por línea y estado, dice cuáles puede responder cada uno y se pagina", async () => {
    await prepararLinea("para-listar");
    const primero = await pedido("para-listar");
    await responder(primero.id, "rechazo", OTRA_PERSONA, "Falta el acta");
    const segundo = await pedido("para-listar");
    const ids = async (usuario: Usuario, filtro: string) =>
      (await http(usuario, "GET", `${PEDIDOS}?linea=para-listar&${filtro}`))
        .json()
        .pedidos.map((p: { id: string }) => p.id);
    expect(await ids(QUIEN_PIDE, "estado=rechazado")).toEqual([primero.id]);
    expect(await ids(OTRA_PERSONA, "porResponder=true")).toEqual([segundo.id]);
    expect(await ids(QUIEN_PIDE, "porResponder=true")).toEqual([]);
    const pagina = (await http(QUIEN_PIDE, "GET", `${PEDIDOS}?linea=para-listar&limite=1`)).json();
    expect(pagina.pedidos).toHaveLength(1);
    const resto = await ids(QUIEN_PIDE, `despuesDe=${pagina.siguiente}`);
    expect([...pagina.pedidos.map((p: { id: string }) => p.id), ...resto].sort()).toEqual(
      [primero.id, segundo.id].sort(),
    );
  });
});

describe("el acta de la red", () => {
  it("REQ-BIE-006: si la red ya confirmó otra acta, 409 al pedir y al confirmar, que dice cuál es, y no congela nada", async () => {
    await prepararLinea("red-antes");
    await confirmarLaRed("red-antes", ACTA);
    const alPedir = await pedir("red-antes", OTRA);
    expect(codigo(alPedir)).toEqual([409, "acta-distinta-de-la-de-la-red"]);
    expect(alPedir.json().detail).toContain("«Acta de TdP N.º 1» del 2027-03-10");
    expect((await confirmar((await pedido("red-antes")).id)).statusCode).toBe(200);

    // La red confirma otra entre el pedido y su confirmación.
    await prepararLinea("red-en-el-medio");
    const { id } = await pedido("red-en-el-medio", OTRA);
    await confirmarLaRed("red-en-el-medio", ACTA);
    expect(codigo(await confirmar(id))).toEqual([409, "acta-distinta-de-la-de-la-red"]);
    expect(await congelados("red-en-el-medio")).toEqual(NADA);
    expect(await estadoDe(id)).toBe("abierto");
  });

  it("REQ-BIE-006: con la confirmación de la red en curso, confirmar el pedido espera y ve el acta de la red, sin trabarse", async () => {
    await prepararLinea("red-en-curso");
    const { id } = await pedido("red-en-curso", OTRA);
    let sigue = () => {};
    const suelta = new Promise<void>((resolver) => {
      sigue = resolver;
    });
    soltar = sigue;
    let laRed: Promise<void> = Promise.resolve();
    await new Promise<void>((adentro) => {
      laRed = confirmarLaRed("red-en-curso", ACTA, async () => {
        adentro();
        await suelta;
      });
    });
    const confirmacion = confirmar(id);
    await esperando(1);
    sigue();
    await laRed;
    expect(codigo(await confirmacion)).toEqual([409, "acta-distinta-de-la-de-la-red"]);
    expect(await congelados("red-en-curso")).toEqual(NADA);
  });
});

describe("a la vez", () => {
  it("REQ-BIE-006: dos confirmaciones a la vez congelan una sola vez", async () => {
    await prepararLinea("dos-a-la-vez");
    const { id } = await pedido("dos-a-la-vez");
    const { adentro, sigue } = pararAlLeer();
    const primera = confirmar(id);
    await adentro;
    const segunda = confirmar(id, USUARIOS.reservado);
    await esperando(1);
    sigue();
    expect((await primera).statusCode).toBe(200);
    expect(codigo(await segunda)).toEqual([409, "pedido-ya-respondido"]);
    expect(await congelados("dos-a-la-vez")).toEqual(UNO);
    const { auditoria, eventos } = await rastroDelPedido(id);
    expect([auditoria.length, eventos.length]).toEqual([2, 2]);
  });

  it("REQ-BIE-006: con la confirmación en curso, el retiro y el rechazo esperan y llegan tarde", async () => {
    await prepararLinea("retiro-tarde");
    const { id } = await pedido("retiro-tarde");
    const { adentro, sigue } = pararAlLeer();
    const confirmacion = confirmar(id);
    await adentro;
    const tarde = [
      responder(id, "retiro", QUIEN_PIDE, "Me equivoqué"),
      responder(id, "rechazo", USUARIOS.reservado, "No va"),
    ];
    await esperando(2);
    sigue();
    expect((await confirmacion).statusCode).toBe(200);
    for (const r of await Promise.all(tarde)) expect(codigo(r)).toEqual([409, "pedido-ya-respondido"]);
    expect(await estadoDe(id)).toBe("confirmado");
  });

  it("REQ-BIE-006: de dos pedidos a la vez en la misma línea queda uno", async () => {
    await prepararLinea("dos-pedidos");
    const { adentro, sigue } = pararAlLeer();
    const primero = pedir("dos-pedidos");
    await adentro;
    const segundo = pedir("dos-pedidos", OTRA, OTRA_PERSONA);
    await esperando(1);
    sigue();
    expect((await primero).statusCode).toBe(201);
    expect(codigo(await segundo)).toEqual([409, "pedido-de-congelamiento-abierto"]);
  });
});

describe("no se congela en un solo paso (T1-478)", () => {
  const enUnPaso = (linea: string, usuario: Usuario = OTRA_PERSONA) =>
    http(usuario, "POST", INVENTARIOS, { linea, ...ACTA });

  it("REQ-BIE-006: la ruta no existe y no congela, con o sin un pedido abierto, que sigue abierto hasta que lo confirma otra persona", async () => {
    await prepararLinea("un-paso");
    for (const usuario of [QUIEN_PIDE, OTRA_PERSONA]) {
      expect((await enUnPaso("un-paso", usuario)).statusCode).toBe(404);
    }
    expect(await congelados("un-paso")).toEqual(NADA);

    const { id } = await pedido("un-paso", OTRA);
    for (const usuario of [QUIEN_PIDE, OTRA_PERSONA]) {
      expect((await enUnPaso("un-paso", usuario)).statusCode).toBe(404);
    }
    expect(await congelados("un-paso")).toEqual(NADA);
    expect(await estadoDe(id)).toBe("abierto");
    expect(codigo(await confirmar(id, QUIEN_PIDE))).toEqual([403, "separacion-de-funciones"]);

    const confirmado = await confirmar(id);
    expect(confirmado.statusCode, confirmado.body).toBe(200);
    const inventario = (await http(QUIEN_PIDE, "GET", `${INVENTARIOS}/${confirmado.json().inventarioId}`)).json();
    expect(inventario).toMatchObject({
      ...OTRA,
      congeladoPor: "usuario:u-colega",
      pedidoId: id,
      pedidoPor: "usuario:u-concesionario",
    });
    // El pedido y el inventario, en la misma transacción; después ya no se confirma ni se retira.
    const { auditoria, eventos } = await rastroDelPedido(id);
    expect(auditoria[1]).toMatchObject({ accion: "confirmar-congelamiento", actor: "usuario:u-colega" });
    expect(eventos[1]).toMatchObject({ tipo: "bienes.congelamiento-confirmado", xmin: auditoria[1]?.xmin });
    const { rows } = await sql<{ xmin: string }>`
      select xmin::text as xmin from bienes.inventarios_iniciales where id = ${inventario.id}`.execute(entorno.dbAdmin);
    expect(rows[0]?.xmin).toBe(auditoria[1]?.xmin);
    expect(codigo(await confirmar(id))).toEqual([409, "pedido-ya-respondido"]);
    expect(codigo(await responder(id, "retiro", QUIEN_PIDE, "Tarde"))).toEqual([409, "pedido-ya-respondido"]);
    expect(await congelados("un-paso")).toEqual(UNO);
  });

  it("REQ-BIE-006: si se vuelve a pedir mientras se confirma, queda congelado una sola vez, en los dos órdenes; en un solo paso no hay ruta por donde cruzarse", async () => {
    // Primero la confirmación: el pedido nuevo espera y encuentra la línea congelada.
    await prepararLinea("cruce-confirmar-primero");
    const { id } = await pedido("cruce-confirmar-primero");
    const parada = pararAlLeer();
    const confirmacion = confirmar(id);
    await parada.adentro;
    expect((await enUnPaso("cruce-confirmar-primero")).statusCode).toBe(404);
    const tarde = pedir("cruce-confirmar-primero", OTRA, OTRA_PERSONA);
    await esperando(1);
    parada.sigue();
    expect((await confirmacion).statusCode).toBe(200);
    expect(codigo(await tarde)).toEqual([409, "conflicto"]);
    expect(await congelados("cruce-confirmar-primero")).toEqual(UNO);

    // Primero el pedido nuevo: encuentra el que está abierto, y la confirmación, que esperaba, congela ese.
    await prepararLinea("cruce-pedir-primero");
    const otro = await pedido("cruce-pedir-primero");
    const otraParada = pararAlLeer();
    const nuevo = pedir("cruce-pedir-primero", OTRA, OTRA_PERSONA);
    await otraParada.adentro;
    const despues = confirmar(otro.id);
    await esperando(1);
    otraParada.sigue();
    expect(codigo(await nuevo)).toEqual([409, "pedido-de-congelamiento-abierto"]);
    expect((await despues).statusCode).toBe(200);
    expect(await congelados("cruce-pedir-primero")).toEqual(UNO);
  });

  it("REQ-BIE-006: guardar el inventario sin dejar confirmado su pedido por otra persona no llega al final de la transacción, ni llamando a la función", async () => {
    await prepararLinea("a-mano");
    const { id } = await pedido("a-mano");
    // T1-564: con el valor al azar del pedido, para que lo que falte sea solo la confirmación.
    const sal = (await salDelPedido(entorno.db, id)) as string;
    const guardar = (autor: string, elPedido: { id: string; pedidoPor: string }) =>
      entorno.db.transaction().execute(async (trx) => {
        const aCongelar = await loQueSeCongela(trx, entorno.dependencias, "concesionaria", "a-mano", ACTA, sal);
        return guardarInventarioInicial(trx, aCongelar, { autor, ahora: entorno.reloj.ahora() }, elPedido);
      });
    const elPedido = { id, pedidoPor: "usuario:u-concesionario" };
    await expect(guardar("usuario:u-colega", elPedido)).rejects.toMatchObject({ code: "23514" });
    await expect(guardar("usuario:u-concesionario", elPedido)).rejects.toMatchObject({
      constraint: "congela_otra_persona",
    });
    // Sin pedido no compila; forzado, lo rechaza la base.
    const sinPedido = { id: null, pedidoPor: null } as unknown as typeof elPedido;
    await expect(guardar("usuario:u-colega", sinPedido)).rejects.toMatchObject({ constraint: "congela_con_pedido" });
    expect(Object.keys(aplicacion)).not.toContain("congelarInventarioInicial");
    expect(await congelados("a-mano")).toEqual(NADA);
    expect(await estadoDe(id)).toBe("abierto");
  });
});
