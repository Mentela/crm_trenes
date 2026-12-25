// Baja de un límite de la concesión mal cargado, por HTTP (T1-433), con el rol `crm_app`. Todos los que leen los límites
// tienen que dejar de contarlo, también a fechas pasadas. HOY es 2026-06-15 y todo rige desde el 2026-01-01. Cada caso usa
// su ramal; el del Acta de TdP congela la red y va al final.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportarEsquemaCompleto, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDeImportacion } from "../aplicacion/cargaInicial.ts";
import {
  compararConElInventarioDeInicio,
  elementosDeLaRedALaFecha,
  inventarioDeInicio,
  registrarActaDeTdP,
} from "../aplicacion/inventarioDeInicio.ts";
import { limitesALaFecha } from "../aplicacion/limites.ts";
import { obrasDeArteALaFecha, obrasDeArteCercanas } from "../aplicacion/obrasDeArte.ts";
import { puntosALaFecha } from "../aplicacion/puntos.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const BAJAS = `${CARGA}/bajas-de-limites`;
const LIMITES = `${CARGA}/limites`;
const motivo = "El km salió de otra lámina del anexo";
const AYER = "2026-01-01";
const FECHAS = [AYER, "2026-03-01", HOY];
const FUERA = "fuera-de-la-concesion";

const limite = (ramal: string, km: number, mas: object = {}) => ({
  ramal,
  km,
  tipo: "fin-de-concesion",
  fuente: "Circular 5, C62",
  vigenteDesde: AYER,
  ...mas,
});
const baja = (ramal: string, km: number, mas: object = {}) => ({ ramal, km, vigenteDesde: AYER, motivo, ...mas });
const { ramal: _, ...EN_GARUPA } = limite("uc", 582.4);

const RAMALES = importacion(
  "urquiza",
  "urquiza-ramales.csv",
  [
    "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
    "21;1;UC;Concordia – Federal;231,000;400,000;169,000;;;en operación",
    "21;2;UC;Federal – Garupá;400,000;582,400;182,400;;;sin operación",
    "21;3;UC;Garupá – Posadas;582,400;598,199;15,799;;;sin operación",
    "22;1;U2;Concordia – Salto Grande;0,000;20,000;20,000;;;en operación",
    "22;2;U2;Salto Grande – Ayuí;20,000;30,000;10,000;;;en operación",
    "23;1;U3;Entero;0,000;100,000;100,000;;;en operación",
    "24;1;U4;Uno;0,000;50,000;50,000;;;en operación",
    "24;2;U4;Dos;50,000;90,000;40,000;;;en operación",
    "25;1;U5;Uno;0,000;50,000;50,000;;;en operación",
    "25;2;U5;Dos;50,000;90,000;40,000;;;en operación",
    "",
  ].join("\n"),
);
const OBRAS = importacion(
  "urquiza",
  "urquiza-oda.csv",
  [
    "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
    ...["250,300", "450,000", "590,000"].map(
      (km, i) => `30;${i + 1};UC;${km};Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;`,
    ),
    "",
  ].join("\n"),
);

let e: Entorno;
const alcances = async (fecha: string) => {
  const obras = await obrasDeArteALaFecha(e.base.db, { fecha, ramal: "uc" });
  const puntos = await puntosALaFecha(e.base.db, { fecha, ramal: "uc" });
  return Object.fromEntries([
    ...obras.map((o) => [`obra ${o.km}`, o.alcance]),
    ...puntos.map((p) => [`estación ${p.km}`, p.alcance]),
  ]);
};
const kmDeLosTramos = async (ramal: string, fecha: string): Promise<[number, number][]> => {
  const { tramos } = await e.leer(`/red/tramos?fecha=${fecha}&ramal=${ramal}`);
  return tramos.map((t: { kmDesde: number; kmHasta: number }) => [t.kmDesde, t.kmHasta]);
};
const kmDeLosLimites = async (ramal: string, fecha: string) =>
  (await limitesALaFecha(e.base.db, { fecha, ramal })).map((l) => l.km);

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  for (const id of ["uc", "u2", "u3", "u4", "u5", "u6"]) {
    await e.escribir(`${CARGA}/ramales`, { id, linea: "urquiza", nombre: `Ramal ${id}` });
  }
  for (const cuerpo of [limite("uc", 400), limite("u2", 20), limite("u3", 50), limite("u4", 50), limite("u5", 90)]) {
    await e.escribir(LIMITES, cuerpo);
  }
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES);
  await e.escribir(`${CARGA}/obras-de-arte`, OBRAS);
  await e.escribir(`${CARGA}/estaciones`, {
    linea: "urquiza",
    estaciones: [estacion("Federal", 350), estacion("Apóstoles", 500), estacion("Posadas", 595)],
  });
});
afterAll(() => e?.cerrar());

/** Lo que responde un pedido rechazado, después de comprobar que no dejó nada: ni auditoría, ni evento, ni cambio. */
const sinRastro = async (estado: number, url: string, cuerpo: object, quien: Parameters<Entorno["rechazar"]>[3]) => {
  const cuanto = async () => {
    const { rows } = await sql`
      select (select count(*) from red_ferroviaria.cambios) as cambios, (select count(*) from red_ferroviaria.tramos) as tramos,
             (select jsonb_agg(l order by l.id) from red_ferroviaria.limites l) as limites`.execute(e.base.db);
    return { ...(await e.asentados()), ...(rows[0] as object) };
  };
  const antes = await cuanto();
  const r = await e.rechazar(estado, url, cuerpo, quien);
  expect(await cuanto()).toEqual(antes);
  return r;
};
const rechazar = (estado: number, cuerpo: object, quien?: Parameters<Entorno["rechazar"]>[3]) =>
  sinRastro(estado, BAJAS, cuerpo, quien === undefined ? USUARIOS.concesionario : quien);

describe("quién da de baja un límite y con qué", () => {
  it("REQ-RED-033: sin motivo responde 422 y no queda nada", async () => {
    for (const sin of [undefined, "", "  "]) {
      expect((await rechazar(422, { ...baja("uc", 400), motivo: sin })).type).toContain("motivo-obligatorio");
    }
  });

  it("REQ-RED-007: 401 sin token, 403 a los demás roles y fuera del alcance, 404 si no está y 400 mal formada", async () => {
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    await rechazar(401, baja("uc", 400), null);
    for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
      await rechazar(403, baja("uc", 400), quien);
    }
    await rechazar(404, baja("zz", 400));
    await rechazar(404, baja("uc", 401));
    // En ese km hay uno, pero rige desde otro día: lo dice.
    expect((await rechazar(404, baja("uc", 400, { vigenteDesde: "2026-02-01" }))).detail).toContain(AYER);
    for (const mal of [{ km: "400" }, { km: null }, { incorporarTramos: "si" }, { enSuLugar: { km: 500 } }]) {
      await rechazar(400, baja("uc", 400, mal));
    }
  });

  it("REQ-RED-007: no hay ruta para borrarlo", async () => {
    for (const url of [BAJAS, LIMITES, `${LIMITES}/1`]) {
      expect((await e.pedir("DELETE", USUARIOS.concesionario, url)).statusCode, url).toBe(404);
    }
  });
});

describe("lo que se cargó con ese límite", () => {
  it("REQ-RED-007: si van a entrar tramos a la concesión responde 409 con la lista, y no cambia nada", async () => {
    expect(await kmDeLosTramos("uc", HOY)).toEqual([[231, 400]]);
    const r = await rechazar(409, baja("uc", 400));
    expect(r.type).toContain("tramos-que-entran");
    expect(r.errores.map((x: { mensaje: string }) => x.mensaje)).toEqual([
      "la fila 2 de la página 21 (km 400,000 a 582,400)",
      "la fila 3 de la página 21 (km 582,400 a 598,199)",
    ]);
    // Con el correcto en su lugar, solo entra lo que queda de este lado.
    const conElCorrecto = await rechazar(409, baja("uc", 400, { enSuLugar: EN_GARUPA }));
    expect(conElCorrecto.errores).toHaveLength(1);
  });

  it("REQ-RED-033: sin poder auditar no queda ni la baja ni el evento", async () => {
    const antes = await e.asentados();
    await e.base.pool.query("revoke insert on auditoria.registro from crm_app");
    try {
      const cuerpo = baja("uc", 400, { enSuLugar: EN_GARUPA, incorporarTramos: true });
      expect((await e.pedir("POST", USUARIOS.concesionario, BAJAS, cuerpo)).statusCode).toBe(500);
    } finally {
      await e.base.pool.query("grant insert on auditoria.registro to crm_app");
    }
    expect(await e.asentados()).toEqual(antes);
    expect(await kmDeLosLimites("uc", HOY)).toEqual([400]);
  });

  it("REQ-RED-007: el límite deja de contar a toda fecha y lo que dejaba afuera se recalcula, con auditoría y evento", async () => {
    for (const fecha of FECHAS) {
      expect(await alcances(fecha)).toEqual({
        "obra 250.3": "concesion",
        "obra 450": FUERA,
        "obra 590": FUERA,
        "estación 350": "concesion",
        "estación 500": FUERA,
        "estación 595": FUERA,
      });
    }
    const r = await e.escribir(BAJAS, baja("uc", 400, { enSuLugar: EN_GARUPA, incorporarTramos: true }));
    expect(r).toMatchObject({
      limite: { ...limite("uc", 400), linea: "urquiza" },
      motivo,
      enSuLugar: { ...limite("uc", 582.4), linea: "urquiza" },
      tramosIncorporados: [{ kmDesde: 400, kmHasta: 582.4, pagina: 21, fila: 2 }],
    });
    expect(r.cambiosDeAlcance).toEqual([
      { tipo: "estacion", id: expect.any(String), km: 500, alcance: "concesion" },
      { tipo: "obra-de-arte", id: expect.any(String), km: 450, alcance: "concesion" },
    ]);

    for (const fecha of FECHAS) {
      expect(await kmDeLosLimites("uc", fecha)).toEqual([582.4]);
      expect(await kmDeLosTramos("uc", fecha)).toEqual([
        [231, 400],
        [400, 582.4],
      ]);
      expect(await alcances(fecha)).toEqual({
        "obra 250.3": "concesion",
        "obra 450": "concesion",
        "obra 590": FUERA,
        "estación 350": "concesion",
        "estación 500": "concesion",
        "estación 595": FUERA,
      });
      // El puerto para los otros módulos y lo que congelaría un acta de ese día.
      const [cercana] = await obrasDeArteCercanas(e.base.db, { ramal: "uc", km: 450, fecha, distanciaKm: 1 });
      expect(cercana?.alcance).toBe("concesion");
      const elementos = await elementosDeLaRedALaFecha(e.base.db, { linea: "urquiza", fecha });
      const deUc = elementos.filter((x) => x.ramal === "uc").map((x) => `${x.tipo} ${x.kmDesde}`);
      expect(deUc).toEqual(["tramo 231", "tramo 400", "obra-de-arte 250.3", "obra-de-arte 450"]);
    }
    // El tramo que entró nace con la situación y la fila que imprime el listado.
    const { situaciones } = await e.leer(`/red/situaciones?fecha=${HOY}&ramal=uc`);
    const { tramoId } = r.tramosIncorporados[0];
    expect(situaciones.find((s: { tramoId: string }) => s.tramoId === tramoId)).toMatchObject({
      situacion: "sin-operacion",
    });

    expect(await e.ultimoEvento()).toEqual({ tipo: "red-ferroviaria.limite-dado-de-baja", datos: r });
    expect((await e.auditoriaDe(`red-ferroviaria.limite/${r.limite.limiteId}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "dar-de-baja-limite",
      antes: r.limite,
      despues: r,
    });
    // La fila del límite sigue como se cargó, con quién la dio de baja y por qué.
    const { rows } = await sql`
      select l.km::text as km, l.vigente_hasta, c.tipo, c.autor, c.fundamento
        from red_ferroviaria.limites l join red_ferroviaria.cambios c on c.id = l.baja_cambio_id
       where l.id = ${r.limite.limiteId}::bigint`.execute(e.base.db);
    expect(rows).toEqual([
      {
        km: "400.000",
        vigente_hasta: null,
        tipo: "baja-de-limite",
        autor: "usuario:u-concesionario",
        fundamento: motivo,
      },
    ]);
    expect((await rechazar(409, baja("uc", 400))).detail).toContain("ya está dado de baja");
  });

  it("REQ-RED-004: repetir los listados no vuelve atrás la baja, no duplica y no rechaza lo que cambió de lado", async () => {
    // Las obras cargadas antes de la T1-433 guardan también el alcance entre los datos de su fila.
    await e.base.pool.query(`
      alter table red_ferroviaria.obras_de_arte disable trigger user;
      update red_ferroviaria.obras_de_arte set datos = datos || jsonb_build_object('alcance', alcance);
      alter table red_ferroviaria.obras_de_arte enable trigger user;`);
    const ramales = await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES);
    expect(ramales.nuevos).toBe(0);
    const obras = await e.escribir(`${CARGA}/obras-de-arte`, OBRAS);
    expect(obras).toMatchObject({ nuevos: 0, informe: { filas: { rechazadas: 0 } } });
    for (const { informe } of [ramales, obras]) {
      const afuera = informe.entradas.filter((x: { motivo: string; texto: string }) => x.motivo === FUERA);
      expect(afuera.map((x: { texto: string }) => /UC;.*(582,400;598,199|590,000)/.test(x.texto))).toContain(true);
      expect(JSON.stringify(afuera)).not.toMatch(/400,000;582,400|450,000/);
    }
    expect(await kmDeLosLimites("uc", HOY)).toEqual([582.4]);
    expect(await kmDeLosTramos("uc", HOY)).toHaveLength(2);
  });

  it("REQ-RED-007: repetir la carga del límite dado de baja responde 409; volver a cargarlo se pide y queda auditado", async () => {
    // u6 no tiene tramos: el límite se puede cargar, dar de baja y volver a cargar sin mover nada.
    const { limiteId } = await e.escribir(LIMITES, limite("u6", 10));
    expect(await e.escribir(BAJAS, baja("u6", 10))).toMatchObject({ tramosIncorporados: [], cambiosDeAlcance: [] });
    for (const cuerpo of [limite("u6", 10), limite("u6", 10, { tipo: "empalme", vigenteDesde: "2026-02-01" })]) {
      const r = await sinRastro(409, LIMITES, cuerpo, USUARIOS.concesionario);
      expect(r.type).toContain("limite-dado-de-baja");
      expect(r.detail).toContain(`El límite ${limiteId} `);
    }
    const otra = await e.escribir(LIMITES, limite("u6", 10, { volverACargar: true }));
    expect(otra.limiteId).not.toBe(limiteId);
    expect((await e.auditoriaDe(`red-ferroviaria.limite/${limiteId}`)).map((a) => a.accion)).toEqual([
      "crear",
      "dar-de-baja-limite",
      "volver-a-cargar-limite-dado-de-baja",
    ]);
    // Con uno que vale en ese punto, repetir es lo de siempre.
    expect((await e.rechazar(409, LIMITES, limite("u6", 10))).type).toContain("limite-repetido");
  });

  it("REQ-RED-007: volver a cargarlo también se pide si en ese km vale otro límite en otras fechas", async () => {
    const enero = { vigenteHasta: "2026-02-01" };
    const { limiteId } = await e.escribir(LIMITES, limite("u6", 60, enero));
    await e.escribir(LIMITES, limite("u6", 60, { vigenteDesde: "2026-02-01" }));
    await e.escribir(BAJAS, baja("u6", 60));
    const r = await sinRastro(409, LIMITES, limite("u6", 60, enero), USUARIOS.concesionario);
    expect(r.type).toContain("limite-dado-de-baja");
    expect(r.detail).toContain(`El límite ${limiteId} `);
    // Con el que vale a la vez, el error es el de siempre.
    const repetido = await sinRastro(409, LIMITES, limite("u6", 60), USUARIOS.concesionario);
    expect(repetido.type).toContain("limite-repetido");
    await e.escribir(LIMITES, limite("u6", 60, { ...enero, volverACargar: true }));
    expect((await e.auditoriaDe(`red-ferroviaria.limite/${limiteId}`)).map((a) => a.accion)).toEqual([
      "crear",
      "dar-de-baja-limite",
      "volver-a-cargar-limite-dado-de-baja",
    ]);
  });

  it("REQ-RED-033: un límite no se carga con una fecha posterior a hoy, ni solo ni en lugar del dado de baja", async () => {
    await e.escribir(LIMITES, limite("u6", 70));
    const futuro = { vigenteDesde: "2062-01-01" };
    const { ramal: _ramal, ...en75 } = limite("u6", 75, futuro);
    const solo = await sinRastro(422, LIMITES, limite("u6", 75, futuro), USUARIOS.concesionario);
    expect(solo.errores).toMatchObject([{ campo: "vigenteDesde", mensaje: expect.stringContaining("2062-01-01") }]);
    const enSuLugar = await rechazar(422, baja("u6", 70, { enSuLugar: en75 }));
    expect(enSuLugar.errores).toMatchObject([
      { campo: "enSuLugar/vigenteDesde", mensaje: expect.stringContaining("2062-01-01") },
    ]);
    // Desde hoy, sí.
    await e.escribir(BAJAS, baja("u6", 70, { enSuLugar: { ...en75, vigenteDesde: HOY } }));
    expect(await kmDeLosLimites("u6", HOY)).toContain(75);
  });

  it("REQ-RED-007: con el tipo o la fuente mal cargados, el correcto va en el mismo km y nada cambia de lado", async () => {
    const { ramal: _ramal, ...enElMismoKm } = limite("u2", 20, { tipo: "empalme", fuente: "PBCP Urquiza, p. 28" });
    const r = await e.escribir(BAJAS, baja("u2", 20, { enSuLugar: enElMismoKm }));
    expect(r).toMatchObject({ enSuLugar: { tipo: "empalme" }, tramosIncorporados: [], cambiosDeAlcance: [] });
    // Nadie volvió a cargar el dado de baja: su historia dice solo el alta y la baja, y el nuevo tiene la suya.
    const accionesDe = async (id: string) => (await e.auditoriaDe(`red-ferroviaria.limite/${id}`)).map((a) => a.accion);
    expect(await accionesDe(r.limite.limiteId)).toEqual(["crear", "dar-de-baja-limite"]);
    expect(await accionesDe(r.enSuLugar.limiteId)).toEqual(["crear"]);
    expect(await kmDeLosTramos("u2", HOY)).toEqual([[0, 20]]);
    expect(await kmDeLosLimites("u2", AYER)).toEqual([20]);
  });

  it("REQ-RED-002: la fila que el listado rechazó por cruzar el límite entra al importarlo otra vez", async () => {
    expect(await kmDeLosTramos("u3", HOY)).toEqual([]);
    await e.escribir(BAJAS, baja("u3", 50));
    expect((await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES)).nuevos).toBe(1);
    expect(await kmDeLosTramos("u3", HOY)).toEqual([[0, 100]]);
  });

  it("REQ-RED-007: 409 si una fila cruzaría otro límite o si el nuevo deja tramos de la concesión más allá", async () => {
    // Entre los dos límites no hay filas: la del km 50 al 90 cruza el del 70.
    await e.escribir(LIMITES, limite("u4", 70));
    const cruza = await rechazar(409, baja("u4", 50, { incorporarTramos: true }));
    expect(cruza.type).toContain("fila-cruza-limite");
    expect(cruza.errores[0].mensaje).toContain("cruza el límite del km 70,000");

    const { ramal: _ramal, ...en50 } = limite("u5", 50);
    const masAlla = await rechazar(409, baja("u5", 90, { enSuLugar: en50 }));
    expect(masAlla.type).toContain("tramos-mas-alla-del-limite");
    expect(masAlla.errores[0].mensaje).toContain("km 50,000 a 90,000");
    // Uno que caería adentro de un tramo se rechaza como en el alta.
    expect((await rechazar(409, baja("u5", 90, { enSuLugar: { ...en50, km: 60 } }))).type).toContain("cruza-limite");
  });

  it("REQ-RED-007: las correcciones dejan de frenar en el límite dado de baja, y siguen frenando en el que vale", async () => {
    await e.escribir(BAJAS, baja("u5", 90));
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("Una", 85, "u5"), estacion("Santo Tomé", 570)],
    });
    const correr = (i: number, km: number) => ({
      estacionId: estaciones[i].estacionId,
      km,
      vigenteDesde: "2026-05-01",
      motivo,
    });
    await e.escribir("/red/correcciones/km-de-estaciones", correr(0, 95));
    const frenada = await e.rechazar(422, "/red/correcciones/km-de-estaciones", correr(1, 590));
    expect(frenada.type).toContain("cambio-de-extension");
    const [obra] = await obrasDeArteALaFecha(e.base.db, { fecha: HOY, ramal: "uc", kmDesde: 450, kmHasta: 450 });
    const datos = { obraDeArteId: obra?.obraDeArteId, caso: "mal-cargado", km: 399, motivo };
    expect((await e.escribir("/red/correcciones/datos-de-obras-de-arte", datos)).corregidos).toHaveLength(1);
  });

  it("REQ-RED-007: dos personas a la vez: una da de baja y la otra, que esperó, recibe 409", async () => {
    await e.escribir(LIMITES, limite("u6", 40));
    const esperando = async () =>
      (
        await e.base.pool.query<{ n: number }>(
          `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
            where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
        )
      ).rows[0]?.n;
    const antes = await e.asentados();
    // Con el candado tomado desde otra conexión, los dos pedidos quedan a la vez en su transacción, en ese orden.
    const enCurso = await e.base.db.transaction().execute(async (trx) => {
      await candadoDeImportacion("urquiza").execute(trx);
      const primero = e.pedir("POST", USUARIOS.concesionario, BAJAS, baja("u6", 40));
      await expect.poll(esperando, { timeout: 5000 }).toBe(1);
      const segundo = e.pedir("POST", USUARIOS.otroConcesionario, BAJAS, baja("u6", 40));
      await expect.poll(esperando, { timeout: 5000 }).toBe(2);
      return { primero, segundo };
    });
    const [primero, segundo] = [await enCurso.primero, await enCurso.segundo];
    expect([primero.statusCode, segundo.statusCode]).toEqual([201, 409]);
    expect(segundo.json().detail).toContain("ya está dado de baja");
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
  });

  it("REQ-RED-007: vuelto a cargar un límite bien puesto, las obras y las estaciones quedan afuera otra vez; los tramos, no", async () => {
    const baja582 = await e.escribir(BAJAS, baja("uc", 582.4, { incorporarTramos: true }));
    expect(baja582.tramosIncorporados).toMatchObject([{ kmDesde: 582.4, kmHasta: 598.199 }]);
    expect(await alcances(AYER)).toMatchObject({ "obra 590": "concesion", "estación 595": "concesion" });
    await e.escribir(LIMITES, limite("uc", 582.4, { volverACargar: true }));
    expect(await alcances(AYER)).toMatchObject({ "obra 590": FUERA, "estación 595": FUERA });
    expect(await kmDeLosTramos("uc", HOY)).toHaveLength(3);
  });

  it("REQ-RED-007: la exportación del esquema lleva el límite dado de baja, su motivo y las filas que entraron", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-red-expo-"));
    try {
      const carpeta = path.join(destino, "red");
      await exportarEsquemaCompleto(e.base.db as never, {
        esquema: "red_ferroviaria",
        destino: carpeta,
        formato: "json",
      });
      const tabla = async (nombre: string) => JSON.parse(await readFile(path.join(carpeta, `${nombre}.json`), "utf8"));
      const exportado = (await tabla("limites")).find((l: { km: string }) => l.km === "400.000");
      const deLaBaja = (c: { id: string }) => String(c.id) === String(exportado.baja_cambio_id);
      expect((await tabla("cambios")).find(deLaBaja)).toMatchObject({ tipo: "baja-de-limite", fundamento: motivo });
      expect(await tabla("incorporaciones_del_listado")).toHaveLength(2);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});

/** Un listado de un solo ramal: cada fila, su número y sus km. */
const listado = (archivo: string, ramal: string, pagina: number, filas: [number, number][]) =>
  importacion(
    "urquiza",
    archivo,
    [
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      ...filas.map(
        ([desde, hasta], i) =>
          `${pagina};${i + 1};${ramal.toUpperCase()};;${desde},000;${hasta},000;${hasta - desde},000;;;en operación`,
      ),
      "",
    ].join("\n"),
  );
const importar = (cuerpo: object) => e.escribir(`${CARGA}/listados-de-ramales`, cuerpo);
const nuevoRamal = (id: string) => e.escribir(`${CARGA}/ramales`, { id, linea: "urquiza", nombre: `Ramal ${id}` });
const mensajes = (r: { errores: { mensaje: string }[] }) => r.errores.map((x) => x.mensaje);
/** Lo que quedó anotado en cada fila del listado de un ramal que estaba fuera de la concesión. */
const marcas = async (ramal: string) => {
  const { rows } = await sql`
    select f.pagina, f.fila, n.tramo_id::text as tramo, n.superpuesta_con::text as con
      from red_ferroviaria.tramos_del_listado f
      left join red_ferroviaria.incorporaciones_del_listado n on n.fila_id = f.id
     where f.ramal = ${ramal} and f.alcance = ${FUERA} order by f.id`.execute(e.base.db);
  return rows;
};

describe("filas fuera de la concesión que se superponen", () => {
  it("REQ-RED-002: de dos filas idénticas de dos listados entra la que se cargó primero; la otra queda anotada", async () => {
    await nuevoRamal("u7");
    await e.escribir(LIMITES, limite("u7", 20));
    const mal = listado("u7-p30.csv", "u7", 30, [
      [0, 20],
      [20, 40],
    ]);
    const bien = listado("u7-p31.csv", "u7", 31, [
      [0, 20],
      [20, 40],
    ]);
    await importar(mal);
    // La fila 1 se rechaza porque ya hay un tramo; la 2 entra fuera de la concesión, que no mira superposiciones.
    expect((await importar(bien)).nuevos).toBe(1);

    const aviso = await rechazar(409, baja("u7", 20));
    expect(aviso.type).toContain("tramos-que-entran");
    expect(mensajes(aviso)).toEqual([
      "la fila 2 de la página 30 (km 20,000 a 40,000)",
      "no entra la fila 2 de la página 31 (km 20,000 a 40,000): se superpone con la fila 2 de la página 30 (km 20,000 a 40,000)",
    ]);

    const r = await e.escribir(BAJAS, baja("u7", 20, { incorporarTramos: true }));
    expect(r.tramosIncorporados).toMatchObject([{ kmDesde: 20, kmHasta: 40, pagina: 30, fila: 2 }]);
    const { tramoId } = r.tramosIncorporados[0];
    expect(r.filasQueNoEntran).toEqual([
      { kmDesde: 20, kmHasta: 40, pagina: 31, fila: 2, motivo: "superposicion", tramoId },
    ]);
    expect(await kmDeLosTramos("u7", HOY)).toEqual([
      [0, 20],
      [20, 40],
    ]);
    expect(await marcas("u7")).toEqual([
      { pagina: 30, fila: 2, tramo: tramoId, con: null },
      { pagina: 31, fila: 2, tramo: null, con: tramoId },
    ]);
    expect(await e.ultimoEvento()).toEqual({ tipo: "red-ferroviaria.limite-dado-de-baja", datos: r });
    expect((await e.auditoriaDe(`red-ferroviaria.limite/${r.limite.limiteId}`)).at(-1)).toMatchObject({ despues: r });

    // Al repetir la importación el informe dice por qué esa fila no tiene tramo, y nada se duplica.
    const repetida = await importar(bien);
    expect(repetida.nuevos).toBe(0);
    expect(repetida.informe.filas).toMatchObject({ cargadas: 0, rechazadas: 2 });
    expect(repetida.informe.entradas[1]).toMatchObject({
      fila: 2,
      motivo: "superposicion",
      detalle: expect.stringContaining(`el tramo ${tramoId} `),
    });

    // Con un límite otra vez en ese punto la fila sale fuera de la concesión, y su baja ya no tiene nada que decidir.
    await e.escribir(LIMITES, limite("u7", 20, { volverACargar: true }));
    expect((await importar(bien)).informe.entradas[1]).toMatchObject({ fila: 2, motivo: FUERA });
    const otra = await e.escribir(BAJAS, baja("u7", 20));
    expect(otra).toMatchObject({ tramosIncorporados: [], filasQueNoEntran: [] });
  });

  it("REQ-RED-002: con superposición parcial manda el orden de carga, no la página, y una que no entró no frena a otra", async () => {
    await nuevoRamal("u8");
    await e.escribir(LIMITES, limite("u8", 20));
    await importar(listado("u8-p41.csv", "u8", 41, [[20, 40]]));
    await importar(
      listado("u8-p40.csv", "u8", 40, [
        [20, 30],
        [35, 60],
      ]),
    );
    // Se superpone solo con la fila 2 de la página 40, que no entra.
    await importar(listado("u8-p39.csv", "u8", 39, [[50, 70]]));

    const aviso = mensajes(await rechazar(409, baja("u8", 20)));
    expect(aviso.map((m) => m.split(" (")[0])).toEqual([
      "la fila 1 de la página 41",
      "la fila 1 de la página 39",
      "no entra la fila 1 de la página 40",
      "no entra la fila 2 de la página 40",
    ]);
    const r = await e.escribir(BAJAS, baja("u8", 20, { incorporarTramos: true }));
    const [de41] = r.tramosIncorporados;
    expect(r.tramosIncorporados).toMatchObject([
      { pagina: 41, fila: 1 },
      { pagina: 39, fila: 1 },
    ]);
    expect(r.filasQueNoEntran).toMatchObject([
      { pagina: 40, fila: 1, motivo: "superposicion", tramoId: de41.tramoId },
      { pagina: 40, fila: 2, motivo: "superposicion", tramoId: de41.tramoId },
    ]);
    expect(await kmDeLosTramos("u8", HOY)).toEqual([
      [20, 40],
      [50, 70],
    ]);
  });

  it("REQ-RED-002: la que se superpone con un tramo ya cargado no entra, y se avisa antes aunque no entre ninguna", async () => {
    await nuevoRamal("u9");
    await importar(listado("u9-p50.csv", "u9", 50, [[20, 40]]));
    const { tramos } = await e.leer(`/red/tramos?fecha=${HOY}&ramal=u9`);
    // El límite se carga después del tramo, que queda más allá.
    await e.escribir(LIMITES, limite("u9", 20));
    expect((await importar(listado("u9-p51.csv", "u9", 51, [[30, 50]]))).nuevos).toBe(1);
    // La fila cruza este otro límite; como no entra, eso no frena la baja.
    await e.escribir(LIMITES, limite("u9", 45));

    const aviso = await rechazar(409, baja("u9", 20));
    expect(aviso.type).toContain("tramos-que-entran");
    expect(mensajes(aviso)).toEqual([
      `no entra la fila 1 de la página 51 (km 30,000 a 50,000): se superpone con el tramo ${tramos[0].tramoId} (km 20,000 a 40,000)`,
    ]);
    const r = await e.escribir(BAJAS, baja("u9", 20, { incorporarTramos: true }));
    expect(r).toMatchObject({
      tramosIncorporados: [],
      filasQueNoEntran: [{ pagina: 51, fila: 1, motivo: "superposicion", tramoId: tramos[0].tramoId }],
    });
    expect(await kmDeLosTramos("u9", HOY)).toEqual([[20, 40]]);
    expect(await kmDeLosLimites("u9", HOY)).toEqual([45]);
  });
});

describe("volver a cargar con `enSuLugar` un límite dado de baja", () => {
  it("REQ-RED-007: en otro km responde 409 hasta que se pide `volverACargar`, y no guarda nada", async () => {
    await nuevoRamal("u10");
    await e.escribir(LIMITES, limite("u10", 10));
    await e.escribir(BAJAS, baja("u10", 10));
    await e.escribir(LIMITES, limite("u10", 20));
    const { ramal: _ramal, ...en10 } = limite("u10", 10);
    const r = await rechazar(409, baja("u10", 20, { enSuLugar: en10 }));
    expect(r.type).toContain("limite-dado-de-baja");
    expect(r.detail).toContain("volverACargar");
    expect(await kmDeLosLimites("u10", HOY)).toEqual([20]);

    await e.escribir(BAJAS, baja("u10", 20, { enSuLugar: { ...en10, volverACargar: true } }));
    expect(await kmDeLosLimites("u10", HOY)).toEqual([10]);
  });
});

describe("después del Acta de TdP", () => {
  it("REQ-RED-022: responde 409, y ni lo congelado ni la comparación con el inventario de inicio cambian", async () => {
    await registrarActaDeTdP(
      e.base.db,
      { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP" },
      { actor: "usuario:vyo-1" },
      relojFijo(`${HOY}T15:00:00Z`),
    );
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    expect(congelado?.verificacion.coincide).toBe(true);
    const comparar = () => compararConElInventarioDeInicio(e.base.db, { linea: "urquiza", fecha: HOY });
    const comparado = await comparar();
    const r = await rechazar(409, baja("uc", 582.4, { incorporarTramos: true }));
    expect(r.type).toContain("carga-inicial-cerrada");
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);
    expect(await comparar()).toEqual(comparado);
  });
});
