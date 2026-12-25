// El inventario inicial no se congela con otra acta que la de la red (T1-432; REQ-BIE-006; contrato 5.4.1 y 5.4.2; PBCG
// 2.1.1.1), por HTTP, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011). Un módulo no importa la
// implementación de otro (ADR 0009 §2): del lado de la red hay una tabla de prueba, y su lectura y su confirmación hacen
// lo que dice el SPEC.md de la red (T1-453): candado de la línea, después leer, y recién ahí auditar y escribir. Las dos
// piezas reales juntas se prueban en la API (T1-454).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { darDeAltaLinea } from "@crm/red";
import type { LeerActaConfirmadaDeLaRed } from "@crm/red-ferroviaria/contratos";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cerrarInformeConjunto, registrarBien, registrarRelevamiento } from "../aplicacion/index.ts";
import { candadoDelInformeSinEsperar } from "../aplicacion/observaciones.ts";
import { leerActaDelInventarioInicial } from "../consultas.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

type Acta = { fechaDelActa: string; referenciaDelActa: string };
const ACTA: Acta = { fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" };
const OTRA_FECHA: Acta = { ...ACTA, fechaDelActa: "2027-03-09" };
const OTRA_REFERENCIA: Acta = { ...ACTA, referenciaDelActa: "Acta de TdP N.º 2" };
const EMPRESA = USUARIOS.reservado.empresa;

let entorno: Entorno;
/** Lo que pasa en la lectura de la red cuando ya tiene su candado y leyó. Por omisión, nada. */
let alLeer: () => Promise<void> = async () => {};

const candadoDeLaRed = (linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`prueba.red/${linea}`}, 0))`;

const actaDeLaRed: LeerActaConfirmadaDeLaRed = async (trx, { linea }) => {
  const { rows: ajustes } = await sql<{ nivel: string }>`
    select current_setting('transaction_isolation') as nivel`.execute(trx);
  if (ajustes[0]?.nivel !== "read committed") throw new Error("la lectura de la red necesita READ COMMITTED");
  await candadoDeLaRed(linea).execute(trx);
  const { rows } = await sql<Acta>`
    select fecha::text as "fechaDelActa", referencia as "referenciaDelActa"
      from prueba.actas_de_la_red where linea = ${linea}`.execute(trx);
  await alLeer();
  return rows[0] ?? null;
};

/** La red confirma su acta como `confirmarActa`: su candado, el acta de bienes, y recién ahí audita y escribe. */
const confirmarLaRed = (linea: string, acta: Acta, conElCandado: () => Promise<void> = async () => {}) =>
  entorno.db.transaction().execute(async (trx) => {
    await candadoDeLaRed(linea).execute(trx);
    await conElCandado();
    const deBienes = await leerActaDelInventarioInicial(trx, { empresa: EMPRESA, linea });
    if (deBienes && JSON.stringify(deBienes) !== JSON.stringify(acta)) return "distinta" as const;
    await auditar<TablasDeBienes>(trx, { actor: "usuario:u-red", accion: "confirmar", recurso: `prueba.red/${linea}` });
    await sql`
      insert into prueba.actas_de_la_red values (${linea}, ${acta.fechaDelActa}::date, ${acta.referenciaDelActa})`.execute(
      trx,
    );
    return "confirmada" as const;
  });

/** Una línea nueva con un bien relevado y su informe conjunto cerrado: lo que hace falta para congelar. */
async function prepararLinea(linea: string) {
  await entorno.dbAdmin.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: linea, nombre: linea }));
  const deps = entorno.dependencias;
  const bien = await registrarBien(deps, USUARIOS.reservado, {
    clase: "transferido",
    linea,
    tipo: "vehiculo",
    descripcion: `Camioneta de ${linea}`,
  });
  await registrarRelevamiento(deps, USUARIOS.reservado, {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Regular",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  await cerrarInformeConjunto(deps, USUARIOS.reservado, { linea, motivo: "Cierre del informe (contrato 6.1)" });
}

const congelar = async (linea: string, acta: Acta) =>
  entorno.app.inject({
    method: "POST",
    url: "/bienes/inventarios-iniciales",
    headers: { authorization: `Bearer ${await entorno.token(USUARIOS.reservado)}` },
    payload: { linea, ...acta },
  });

const congelada = (linea: string) => leerActaDelInventarioInicial(entorno.db, { empresa: EMPRESA, linea });

/** Lo que dejaría un congelamiento a medias: el inventario, su auditoría y su evento. */
async function rastros(linea: string) {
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

/** Una promesa que se cumple desde afuera. */
function senal() {
  let dar = () => {};
  const dada = new Promise<void>((resolver) => {
    dar = resolver;
  });
  return { dar, dada };
}

/** Espera a que una transacción de esta base esté esperando un candado: el orden no depende de cuánto tarde. */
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

/** Suelta la que quedó parada aunque el test falle antes: si no, retiene su conexión y `cerrar` no termina. */
let soltar = () => {};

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

describe("congelar el inventario inicial con el acta de la red", () => {
  it("REQ-BIE-006: primero la red: con otra fecha u otra referencia, 409 que dice cuál es la de la red y no congela nada; con la misma, congela", async () => {
    await prepararLinea("red-primero");
    expect(await confirmarLaRed("red-primero", ACTA)).toBe("confirmada");
    for (const otra of [OTRA_FECHA, OTRA_REFERENCIA]) {
      const r = await congelar("red-primero", otra);
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json()).toMatchObject({
        codigo: "acta-distinta-de-la-de-la-red",
        detail: expect.stringContaining("«Acta de TdP N.º 1» del 2027-03-10"),
      });
      expect(await rastros("red-primero")).toEqual(NADA);
    }
    // Se compara lo que se va a guardar: sin los espacios de los bordes.
    const r = await congelar("red-primero", { ...ACTA, referenciaDelActa: "  Acta de TdP N.º 1 " });
    expect(r.statusCode, r.body).toBe(201);
    expect(await congelada("red-primero")).toEqual(ACTA);
    expect(await rastros("red-primero")).toEqual(UNO);
  });

  it("REQ-BIE-006: primero bienes: sin acta en la red se congela como siempre, y el acta de otra línea no afecta", async () => {
    await prepararLinea("bienes-primero");
    await prepararLinea("vecina");
    expect(await confirmarLaRed("vecina", ACTA)).toBe("confirmada");
    const r = await congelar("bienes-primero", OTRA_REFERENCIA);
    expect(r.statusCode, r.body).toBe(201);
    expect(await confirmarLaRed("bienes-primero", ACTA)).toBe("distinta");
    expect(await confirmarLaRed("bienes-primero", OTRA_REFERENCIA)).toBe("confirmada");
  });

  it("REQ-BIE-006: si no se puede leer el acta de la red sale el error y no se congela", async () => {
    await prepararLinea("sin-lectura");
    alLeer = async () => {
      throw new Error("se cayó la lectura de la red");
    };
    expect((await congelar("sin-lectura", ACTA)).statusCode).toBe(500);
    expect(await rastros("sin-lectura")).toEqual(NADA);
    // No quedó nada tomado: cuando la lectura vuelve, se congela.
    alLeer = async () => {};
    expect((await congelar("sin-lectura", ACTA)).statusCode).toBe(201);
  });
});

describe("las dos congelaciones a la vez", () => {
  // Si bienes auditara antes de pedir el candado de la red, tendría la cabeza de la auditoría que la confirmación
  // necesita: se trabarían y PostgreSQL cortaría una (40P01).
  it.each([
    { linea: "red-en-curso-misma", acta: ACTA, estado: 201 },
    { linea: "red-en-curso-otra", acta: OTRA_REFERENCIA, estado: 409 },
  ])(
    "REQ-BIE-006: con la confirmación de la red en curso ($linea), bienes espera y responde $estado, sin trabarse",
    async ({ linea, acta, estado }) => {
      await prepararLinea(linea);
      const adentro = senal();
      const sigue = senal();
      soltar = sigue.dar;
      const laRed = confirmarLaRed(linea, ACTA, async () => {
        adentro.dar();
        await sigue.dada;
      });
      await adentro.dada;
      const deBienes = congelar(linea, acta);
      await hayUnaEsperando();
      expect(await rastros(linea)).toEqual(NADA);

      sigue.dar();
      expect(await laRed).toBe("confirmada");
      const r = await deBienes;
      expect(r.statusCode, r.body).toBe(estado);
      if (estado === 409) expect(r.json().codigo).toBe("acta-distinta-de-la-de-la-red");
      expect(await congelada(linea)).toEqual(estado === 201 ? ACTA : null);
    },
  );

  it.each([
    { linea: "bienes-en-curso-misma", acta: ACTA, resultado: "confirmada" },
    { linea: "bienes-en-curso-otra", acta: OTRA_FECHA, resultado: "distinta" },
  ])(
    "REQ-BIE-006: con bienes congelándose ($linea), la red espera y ve el acta de bienes: $resultado, sin trabarse",
    async ({ linea, acta, resultado }) => {
      await prepararLinea(linea);
      const adentro = senal();
      const sigue = senal();
      soltar = sigue.dar;
      alLeer = async () => {
        adentro.dar();
        await sigue.dada;
      };
      const deBienes = congelar(linea, acta);
      await adentro.dada;
      // Bienes ya tiene su candado cuando lee la red: primero el suyo y después el de la red.
      expect(
        await entorno.db.transaction().execute((trx) => candadoDelInformeSinEsperar(trx, EMPRESA, linea)),
      ).toBeNull();
      const laRed = confirmarLaRed(linea, ACTA);
      await hayUnaEsperando();

      sigue.dar();
      const r = await deBienes;
      expect(r.statusCode, r.body).toBe(201);
      expect(await laRed).toBe(resultado);
      expect(await congelada(linea)).toEqual(acta);
    },
  );
});
