// La lectura del Acta de TdP confirmada que la red le da a otro módulo (T1-453; REQ-RED-022; PBCG 2.1.1.1; contrato
// 5.4.2; ADR 0009 §2), con el candado de la confirmación. Contra PostgreSQL real y con `crm_app`, la credencial de la API
// (ADR 0011). El acta se registra y se confirma por HTTP; el que la lee hace lo que va a hacer bienes (T1-432): toma su
// candado, lee el acta de la red, audita y congela, en una tabla de prueba que la confirmación lee por su puerto.
import type { Almacen, ArchivoGuardado } from "@crm/archivos";
import { huellaSha256 } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { crearDb, type Kysely, sql, type Transaction } from "@crm/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inventarioDeInicio } from "./aplicacion/inventarioDeInicio.ts";
import { leerActaConfirmada } from "./consultas.ts";
import type { LeerActaDeBienes } from "./contratos.ts";
import { crearEntorno, type Entorno, HOY, importacion, USUARIOS } from "./http/entorno.test-utils.ts";

const ACTAS = "/red/actas-de-tdp";
const CARGA = "/red/carga-inicial";
const LINEAS = ["urquiza", "belgrano", "san-martin"] as const;
type Linea = (typeof LINEAS)[number];
type Acta = { fechaDelActa: string; referenciaDelActa: string };
const actaDe = (linea: Linea, numero = 1): Acta => ({
  fechaDelActa: HOY,
  referenciaDelActa: `Acta de TdP ${linea} N.º ${numero}`,
});

/** Un almacén en memoria: acá no se prueba el PDF, que tiene los suyos en `http/actaDeTdP.test.ts`. */
const guardados = new Map<string, { archivo: ArchivoGuardado; tipo: string; contenido: Uint8Array }>();
const almacen: Almacen = {
  async prepararBucket() {},
  async subir({ clave, tipo, contenido }) {
    const archivo = {
      clave,
      version: "1",
      huella: huellaSha256(contenido),
      tamano: contenido.length,
    } as ArchivoGuardado;
    guardados.set(clave, { archivo, tipo, contenido });
    return archivo;
  },
  async leer({ clave }) {
    const guardado = guardados.get(clave);
    if (!guardado) throw new Error(`No está ${clave}`);
    return { ...guardado.archivo, tipo: guardado.tipo, contenido: guardado.contenido };
  },
  urlFirmada: async () => "https://almacen.invalid/acta.pdf",
};

/** Lo que hace la confirmación al leer bienes, con el candado ya tomado: por omisión, nada. */
let alLeerBienes: () => Promise<void> = async () => {};
const actaDeBienes: LeerActaDeBienes = async (conexion, { linea }) => {
  await alLeerBienes();
  const { rows } = await sql<Acta>`
    select fecha::text as "fechaDelActa", referencia as "referenciaDelActa"
      from prueba.actas_de_bienes where linea = ${linea}`.execute(conexion);
  return rows[0] ?? null;
};

let e: Entorno;
/** Quien usa la lectura: `crm_app`, con las tablas de su módulo. */
let db: Kysely<Record<string, never>>;

async function sembrar() {
  e = await crearEntorno({ almacen, actaDeBienes });
  db = crearDb(e.base.poolApp);
  await sql`
    create schema prueba;
    create table prueba.actas_de_bienes (linea text primary key, fecha date not null, referencia text not null);
    grant usage on schema prueba to crm_app;
    grant select, insert on prueba.actas_de_bienes to crm_app`.execute(e.base.db);
  for (const linea of LINEAS) {
    await e.escribir(`${CARGA}/lineas`, { codigo: linea, nombre: linea });
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      importacion(
        linea,
        `${linea}.csv`,
        [
          "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
          `21;1;R-${linea.toUpperCase()};A – B;10,000;20,000;10,000;;;en operación`,
          "",
        ].join("\n"),
      ),
    );
  }
}
beforeEach(() => {
  alLeerBienes = async () => {};
});

const registrar = async (linea: Linea, acta: Acta = actaDe(linea)): Promise<string> => {
  const contenido = Buffer.from("%PDF-1.7\nActa\n%%EOF\n").toString("base64");
  const archivo = { tipo: "application/pdf", contenido };
  return (await e.escribir(ACTAS, { linea, ...acta, archivo })).actaId;
};
const confirmar = (actaId: string) =>
  e.pedir("POST", USUARIOS.otroConcesionario, `${ACTAS}/${actaId}/confirmacion`).then((r) => r);
const leer = (linea: Linea) => db.transaction().execute((trx) => leerActaConfirmada(trx, { linea }));
const congelada = async (linea: Linea) => (await inventarioDeInicio(e.base.db, { linea })) !== null;

/** Una promesa que se cumple desde afuera. */
function senal() {
  let dar = () => {};
  const dada = new Promise<void>((resolver) => {
    dar = resolver;
  });
  return { dar, dada };
}

/** Espera a que haya `cuantas` transacciones esperando un candado en esta base. */
const esperando = (cuantas: number) =>
  expect
    .poll(
      async () =>
        (
          await e.base.pool.query(
            "select 1 from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())",
          )
        ).rowCount,
      { timeout: 10_000 },
    )
    .toBe(cuantas);

/** Suelta la confirmación parada aunque el test falle antes: si no, retiene su conexión y `cerrar` no termina. */
let soltar = () => {};
afterEach(() => soltar());

/** Confirma el acta y la deja parada con el candado tomado, sin congelar nada todavía, hasta que se la deje seguir. */
async function confirmacionEnCurso(actaId: string, despues: () => void = () => {}) {
  const adentro = senal();
  const sigue = senal();
  alLeerBienes = async () => {
    adentro.dar();
    await sigue.dada;
    despues();
  };
  soltar = sigue.dar;
  const respuesta = confirmar(actaId);
  await adentro.dada;
  return { seguir: sigue.dar, respuesta };
}

const DISTINTA = new Error("bienes no se congela con otra acta que la de la red");

/** Congela bienes en el orden que pide SPEC.md: su candado, el acta de la red y recién ahí audita y escribe. */
const congelarBienes = (linea: Linea, acta: Acta, conElCandado: () => Promise<void> = async () => {}) =>
  db.transaction().execute(async (trx: Transaction<Record<string, never>>) => {
    await sql`select pg_advisory_xact_lock(hashtextextended(${`prueba.bienes/${linea}`}, 0))`.execute(trx);
    const deLaRed = await leerActaConfirmada(trx, { linea });
    await conElCandado();
    if (deLaRed && deLaRed.referenciaDelActa !== acta.referenciaDelActa) throw DISTINTA;
    await auditar(trx, { actor: "usuario:u-bienes", accion: "congelar", recurso: `prueba.bienes/${linea}` });
    await sql`
      insert into prueba.actas_de_bienes values (${linea}, ${acta.fechaDelActa}::date, ${acta.referenciaDelActa})`.execute(
      trx,
    );
    return deLaRed;
  });

describe("el acta confirmada de la red, para otro módulo", () => {
  beforeAll(sembrar);
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: da la fecha y la referencia de la confirmada; una pendiente o descartada no cuenta, leído como crm_app", async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(db);
    expect(rows).toEqual([{ rol: "crm_app" }]);
    expect(await leer("urquiza")).toBeNull();

    const descartada = await registrar("urquiza", actaDe("urquiza", 1));
    expect(await leer("urquiza")).toBeNull();
    await e.escribir(`${ACTAS}/${descartada}/descarte`, { motivo: "Mal cargada" });
    expect(await leer("urquiza")).toBeNull();

    // La fecha y la referencia guardadas, sin los espacios de los bordes, y nada más.
    const segunda = { fechaDelActa: "2026-06-10", referenciaDelActa: "  Acta de TdP N.º 2 " };
    const r = await confirmar(await registrar("urquiza", segunda));
    expect(r.statusCode, r.body).toBe(201);
    expect(await leer("urquiza")).toEqual({ fechaDelActa: "2026-06-10", referenciaDelActa: "Acta de TdP N.º 2" });
    // No mezcla líneas, y una que no existe no tiene acta.
    expect(await leer("belgrano")).toBeNull();
    expect(await db.transaction().execute((trx) => leerActaConfirmada(trx, { linea: "no-existe" }))).toBeNull();
  });

  it("REQ-RED-022: si no se puede leer da error, nunca null", async () => {
    // Falla la lectura del acta y no una sentencia anterior: en la base de este archivo, `crm_app` se queda sin el permiso.
    await sql`revoke select on red_ferroviaria.actas_de_tdp from crm_app`.execute(e.base.db);
    try {
      await expect(leer("urquiza")).rejects.toMatchObject({
        code: "42501",
        message: "permission denied for table actas_de_tdp",
      });
    } finally {
      await sql`grant select on red_ferroviaria.actas_de_tdp to crm_app`.execute(e.base.db);
    }
    // Con el permiso de vuelta se lee la confirmada: lo que faltaba era solo eso.
    expect(await leer("urquiza")).not.toBeNull();
  });

  it("REQ-RED-022: solo con una transacción READ COMMITTED: con otra diría que no hay acta después de esperar", async () => {
    // @ts-expect-error El `Kysely` suelto no es una transacción: el candado se soltaría enseguida.
    await expect(leerActaConfirmada(db, { linea: "urquiza" })).rejects.toThrow(/dentro de la transacción/);
    for (const nivel of ["repeatable read", "serializable"] as const) {
      await expect(
        db
          .transaction()
          .setIsolationLevel(nivel)
          .execute((trx) => leerActaConfirmada(trx, { linea: "urquiza" })),
      ).rejects.toThrow(`necesita READ COMMITTED y la transacción es ${nivel.toUpperCase()}`);
    }
  });
});

describe("con una confirmación en curso", () => {
  beforeAll(sembrar);
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: con la red primero, bienes espera, ve el acta confirmada y no se congela con otra; otra línea no espera", async () => {
    const enCurso = await confirmacionEnCurso(await registrar("belgrano"));
    const deBienes = congelarBienes("belgrano", actaDe("belgrano", 2)).catch((error: unknown) => error);
    const misma = leer("belgrano");
    await esperando(2);
    // Con las dos esperando, la lectura de otra línea termina sin esperar a nadie.
    expect(await leer("urquiza")).toBeNull();
    expect(await congelada("belgrano")).toBe(false);

    enCurso.seguir();
    const confirmada = await enCurso.respuesta;
    expect(confirmada.statusCode, confirmada.body).toBe(201);
    expect(await deBienes).toBe(DISTINTA);
    expect(await misma).toEqual(actaDe("belgrano"));
    // Con la misma acta, los dos quedan congelados.
    expect(await congelarBienes("belgrano", actaDe("belgrano"))).toEqual(actaDe("belgrano"));
  });

  it("REQ-RED-022: si la confirmación en curso se deshace, quien esperaba lee que no hay acta", async () => {
    const actaId = await registrar("san-martin");
    const enCurso = await confirmacionEnCurso(actaId, () => {
      throw new Error("se cae al leer bienes");
    });
    const lectura = leer("san-martin");
    await esperando(1);
    enCurso.seguir();
    expect((await enCurso.respuesta).statusCode).toBe(500);
    expect(await lectura).toBeNull();
    // Queda pendiente: se descarta para que la línea pueda registrar otra.
    alLeerBienes = async () => {};
    await e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" });
  });

  it("REQ-RED-022: con bienes primero, la confirmación espera a que termine: con la misma acta congela la red y con otra responde 409", async () => {
    for (const [linea, numero, estado] of [
      ["urquiza", 1, 201],
      ["san-martin", 2, 409],
    ] as const) {
      const actaId = await registrar(linea);
      let confirmacion: ReturnType<typeof confirmar> | undefined;
      const deLaRed = await congelarBienes(linea, actaDe(linea, numero), async () => {
        confirmacion = confirmar(actaId);
        await esperando(1);
      });
      expect(deLaRed).toBeNull();
      const r = await confirmacion;
      expect(r?.statusCode, r?.body).toBe(estado);
      if (estado === 409) expect(r?.json().codigo).toBe("acta-distinta-de-la-de-bienes");
      expect(await congelada(linea)).toBe(estado === 201);
      expect(await leer(linea)).toEqual(estado === 201 ? actaDe(linea) : null);
    }
  });
});
