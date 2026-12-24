// Corrección del km, los datos del anexo y la condición legal de un paso a nivel por HTTP (T1-419), con el rol
// `crm_app`. Cada consumidor de esos datos tiene que dar, a una fecha, lo que regía ese día. HOY es 2026-06-15 y los
// pasos rigen desde el 2026-01-01. El caso del Acta de TdP congela la red y va al final.
import { sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asignarAutoridadVialDePaso } from "../aplicacion/autoridadVial.ts";
import { darDeBajaPasoANivel } from "../aplicacion/bajaDePasoANivel.ts";
import { candadoDeImportacion } from "../aplicacion/cargaInicial.ts";
import { bajaPorCierreDeCruce, mensajesRechazados } from "../aplicacion/cierreDeCruce.ts";
import { historiaLegalDelPasoANivel, pasosNoAutorizadosExpuestos } from "../aplicacion/condicionLegal.ts";
import { elementosDeLaRedALaFecha, inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import {
  pasoANivelPorId,
  pasosANivelALaFecha,
  pasosANivelCercanos,
  pasosANivelCercanosDeVarias,
} from "../aplicacion/pasosANivel.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const DATOS = "/red/correcciones/datos-de-pasos-a-nivel";
const CONDICION = "/red/correcciones/condicion-legal-de-pasos-a-nivel";
const COMPLETAR = "/red/correcciones/datos-sin-dato-de-pasos-a-nivel";
const motivo = "Relevamiento de campo, planilla 12";
const reloj = relojFijo(`${HOY}T15:00:00Z`);
const ACTOR = { actor: "usuario:vyo-1" };

const CABECERA = "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3";
const listado = (archivo: string, filas: string[]) =>
  importacion("urquiza", archivo, [CABECERA, ...filas, ""].join("\n"));
const fila = (n: number, km: string, nombre: string, tipo = "Vehicular") =>
  `40;${n};UC;${km};${nombre};Entre Ríos;${tipo};Público;;;;`;
const PASOS = listado("urquiza-pan.csv", [
  fila(1, "240,500", "Ruta Nacional 14"),
  fila(2, "241,500", ""),
  fila(3, "250,000", "Calle Norte"),
  fila(4, "260,000", "Calle Sur"),
  fila(5, "270,000", "Calle Este"),
  fila(6, "280,000", "Calle Oeste"),
  fila(7, "290,000", "Calle Alta"),
  fila(8, "300,000", "Calle Baja"),
  fila(9, "310,000", "Calle Real"),
  fila(10, "320,000", "Calle Mayor"),
  fila(11, "330,000", "Calle Once"),
  fila(12, "340,000", "Calle Doce"),
  fila(13, "350,000", "Calle Trece"),
  fila(14, "360,000", "Calle Catorce"),
  fila(15, "370,000", "Calle Quince"),
  fila(16, "380,000", "Calle Dieciséis"),
  fila(17, "390,000", ""),
]);

let e: Entorno;
/** El id de cada paso, por el km con que se cargó. */
const id: Record<number, string> = {};
const paso = (km: number) => {
  const encontrado = id[km];
  if (!encontrado) throw new Error(`no hay paso cargado en el km ${km}`);
  return encontrado;
};
const leer = async (pasoANivelId: string, fecha: string) =>
  (await pasosANivelALaFecha(e.base.db, { fecha, linea: "urquiza" })).find((p) => p.pasoANivelId === pasoANivelId);
const corregir = (km: number, datos: object) => e.escribir(DATOS, { pasoANivelId: paso(km), motivo, ...datos });
const expuesto = async (km: number, fecha: string) =>
  (await pasosNoAutorizadosExpuestos(e.base.db, { fecha, linea: "urquiza" })).some((p) => p.pasoANivelId === paso(km));
const cuantos = async () => (await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })).length;

/** El cierre de un cruce irregular el 2026-05-01, como llega de sucesos. */
const cerrarCruce = (cruceId: string, km: number, evento: string) =>
  e.base.db.transaction().execute((trx) =>
    bajaPorCierreDeCruce(
      trx as never,
      {
        id: evento,
        tipo: "sucesos.cruce-irregular-cerrado",
        version: 1,
        ocurrido: new Date("2026-05-01T13:00:00Z"),
        datos: {
          sucesoId: `suc_${evento}`,
          numero: "SUC-2026-000001",
          empresaId: "emp",
          linea: "urquiza",
          ramal: "uc",
          km,
          cruceId,
          cerradoEn: "2026-05-01T10:00:00-03:00",
          actaDeCierre: "doc_1",
        },
        reservados: [],
      },
      reloj,
    ),
  );

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/ramales`, { id: "uc", linea: "urquiza", nombre: "Ramal UC" });
  await e.escribir(`${CARGA}/limites`, {
    ramal: "uc",
    km: 598.199,
    tipo: "fin-de-concesion",
    fuente: "Circular 5, C62",
    vigenteDesde: "2026-01-01",
  });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS);
  for (const p of await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })) id[p.km] = p.pasoANivelId;
});
afterAll(() => e?.cerrar());

const correcciones = (): [ruta: string, cuerpo: object][] => [
  [DATOS, { pasoANivelId: paso(240.5), caso: "mal-cargado", km: 240.7 }],
  [CONDICION, { pasoANivelId: paso(240.5), condicion: "no-autorizado", vigenteDesde: "2026-02-01" }],
];

describe("lo que vale para las dos rutas", () => {
  it("REQ-RED-033: sin motivo responde 422 y no queda nada asentado", async () => {
    const antes = await e.asentados();
    for (const [ruta, cuerpo] of correcciones()) {
      for (const sin of [{}, { motivo: "" }, { motivo: "  " }]) {
        expect((await e.rechazar(422, ruta, { ...cuerpo, ...sin })).type).toContain("motivo-obligatorio");
      }
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: 401 sin token, 403 fuera del rol o del alcance, 404 si no existe y 400 mal formada", async () => {
    const antes = await e.asentados();
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    for (const [ruta, cuerpo] of correcciones()) {
      const bien = { ...cuerpo, motivo };
      await e.rechazar(401, ruta, bien, null);
      for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
        await e.rechazar(403, ruta, bien, quien);
      }
      await e.rechazar(404, ruta, { ...bien, pasoANivelId: "999999" });
      for (const mal of [{ pasoANivelId: "007" }, { pasoANivelId: null }, { motivo: "a\u0000b" }]) {
        await e.rechazar(400, ruta, { ...bien, ...mal });
      }
    }
    const datos = { pasoANivelId: paso(240.5), caso: "mal-cargado", motivo };
    for (const mal of [{ km: null }, { km: true }, { tipo: "aereo" }, { caso: "otro", km: 1 }]) {
      await e.rechazar(400, DATOS, { ...datos, ...mal });
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: ninguna rige desde después de hoy (422)", async () => {
    const manana = "2026-06-16";
    await e.rechazar(422, DATOS, { pasoANivelId: paso(240.5), caso: "cambio", km: 1, vigenteDesde: manana, motivo });
    await e.rechazar(422, CONDICION, {
      pasoANivelId: paso(240.5),
      condicion: "no-autorizado",
      vigenteDesde: manana,
      motivo,
    });
  });

  it("REQ-RED-033: no hay forma de borrar una corrección", async () => {
    for (const ruta of [DATOS, CONDICION]) {
      expect((await e.pedir("DELETE", USUARIOS.concesionario, ruta)).statusCode).toBe(404);
    }
  });
});

describe("POST /red/correcciones/datos-de-pasos-a-nivel", () => {
  it("REQ-RED-033: el km mal cargado se corrige desde el principio, con su auditoría y su evento", async () => {
    const pasoANivelId = paso(240.5);
    const esperado = {
      pasoANivelId,
      linea: "urquiza",
      ramal: "uc",
      caso: "mal-cargado",
      corregidos: [{ campo: "km", anterior: 240.5, valor: 240.7, vigenteDesde: "2026-01-01", vigenteHasta: null }],
      motivo,
    };
    expect(await corregir(240.5, { caso: "mal-cargado", km: 240.7 })).toEqual(esperado);
    expect((await leer(pasoANivelId, "2026-01-01"))?.km).toBe(240.7);
    expect((await leer(pasoANivelId, HOY))?.km).toBe(240.7);
    expect(await e.ultimoEvento()).toEqual({
      tipo: "red-ferroviaria.datos-de-paso-a-nivel-corregidos",
      datos: esperado,
    });
    expect((await e.auditoriaDe(`red-ferroviaria.paso-a-nivel/${pasoANivelId}`)).at(-1)).toMatchObject({
      actor: expect.stringContaining("u-concesionario"),
      accion: "corregir-datos-de-paso-a-nivel",
      antes: { km: 240.5 },
      despues: esperado,
    });
    await e.rechazar(409, DATOS, { pasoANivelId, caso: "mal-cargado", km: 240.7, motivo });
    // La fila cargada no se tocó: es lo que imprime el anexo.
    const { rows } = await sql<{ km: string }>`
      select km::text as km from red_ferroviaria.pasos_a_nivel where id = ${pasoANivelId}::bigint`.execute(e.base.db);
    expect(rows).toEqual([{ km: "240.500" }]);
  });

  it("REQ-RED-033: lo que cambió un día rige desde ese día, y todos los que leen el km dan el de cada fecha", async () => {
    const pasoANivelId = paso(250);
    await corregir(250, { caso: "cambio", km: 252, vigenteDesde: "2026-04-01" });
    for (const [fecha, km, otro] of [
      ["2026-03-31", 250, 252],
      ["2026-04-01", 252, 250],
    ] as const) {
      const db = e.base.db;
      expect((await leer(pasoANivelId, fecha))?.km, fecha).toBe(km);
      expect(await pasoANivelPorId(db, { id: pasoANivelId, fecha })).toMatchObject({ km, vigente: true });
      const enElKm = (x: number) => pasosANivelALaFecha(db, { fecha, ramal: "uc", kmDesde: x, kmHasta: x });
      expect((await enElKm(km)).map((p) => p.pasoANivelId)).toEqual([pasoANivelId]);
      expect(await enElKm(otro)).toEqual([]);
      const cerca = (x: number) => ({ ramal: "uc", km: x, fecha, distanciaKm: 0.5 });
      expect(await pasosANivelCercanos(db, cerca(km))).toMatchObject([{ pasoANivelId, km }]);
      expect(await pasosANivelCercanos(db, cerca(otro))).toEqual([]);
      const elementos = await elementosDeLaRedALaFecha(db, { linea: "urquiza", fecha, tipos: ["paso-a-nivel"] });
      expect(JSON.stringify(elementos.find((x) => x.id === pasoANivelId))).toContain(`"km":${km}`);
    }
    // En lote, cada ubicación con su propia fecha.
    const lote = await pasosANivelCercanosDeVarias(e.base.db, [
      { ramal: "uc", km: 250, fecha: "2026-03-31", distanciaKm: 0.5 },
      { ramal: "uc", km: 250, fecha: "2026-04-01", distanciaKm: 0.5 },
      { ramal: "uc", km: 252, fecha: "2026-04-01", distanciaKm: 0.5 },
    ]);
    expect(lote.map((pasos) => pasos.map((p) => p.pasoANivelId))).toEqual([[pasoANivelId], [], [pasoANivelId]]);
  });

  it("REQ-RED-033: la lectura a una fecha sale ordenada por el km de ese día", async () => {
    await corregir(260, { caso: "cambio", km: 235, vigenteDesde: "2026-05-01" });
    const kms = async (fecha: string) =>
      (await pasosANivelALaFecha(e.base.db, { fecha, linea: "urquiza" })).map((p) => p.km);
    for (const fecha of ["2026-04-30", "2026-05-01"]) {
      expect(await kms(fecha)).toEqual([...(await kms(fecha))].sort((a, b) => a - b));
    }
    expect((await kms("2026-05-01"))[0]).toBe(235);
  });

  it("REQ-RED-013: corrige juntos la denominación, la provincia, el tipo y el carácter", async () => {
    const r = await corregir(270, {
      caso: "mal-cargado",
      denominacion: "Calle del Este",
      provincia: "Corrientes",
      tipo: "peatonal",
      caracter: "particular",
    });
    expect(r.corregidos).toHaveLength(4);
    expect(await leer(paso(270), "2026-01-01")).toMatchObject({
      denominacion: "Calle del Este",
      provincia: "AR-W",
      tipo: "peatonal",
      caracter: "particular",
    });
  });

  it("REQ-RED-013: lo completado a mano también se corrige; lo que está sin dato se completa, no se corrige", async () => {
    const pasoANivelId = paso(241.5);
    await e.rechazar(422, DATOS, { pasoANivelId, caso: "mal-cargado", denominacion: "Calle Rural 3", motivo });
    await e.escribir(COMPLETAR, { pasoANivelId, denominacion: "Calle Rural 3", motivo });
    await corregir(241.5, { caso: "mal-cargado", denominacion: "Calle Rural 8" });
    expect((await leer(pasoANivelId, HOY))?.denominacion).toBe("Calle Rural 8");
  });

  it("REQ-RED-033: una corrección equivocada se corrige otra vez, y cada paso queda en la historia", async () => {
    const pasoANivelId = paso(280);
    await corregir(280, { caso: "cambio", km: 281, vigenteDesde: "2026-03-01" });
    await corregir(280, { caso: "cambio", km: 282, vigenteDesde: "2026-05-01" });
    // El valor del medio estaba mal: se dice con un día en que regía.
    const medio = await corregir(280, { caso: "mal-cargado", km: 281.5, enFecha: "2026-04-10" });
    expect(medio.corregidos).toMatchObject([
      { anterior: 281, valor: 281.5, vigenteDesde: "2026-03-01", vigenteHasta: "2026-05-01" },
    ]);
    const kms = await Promise.all(
      ["2026-02-28", "2026-03-01", "2026-04-30", "2026-05-01"].map(async (f) => (await leer(pasoANivelId, f))?.km),
    );
    expect(kms).toEqual([280, 281.5, 281.5, 282]);
    // Deshacer: el cambio de mayo no existió.
    await corregir(280, { caso: "mal-cargado", km: 281.5 });
    expect((await leer(pasoANivelId, HOY))?.km).toBe(281.5);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.correcciones_de_pasos_a_nivel
       where paso_a_nivel_id = ${pasoANivelId}::bigint`.execute(e.base.db);
    expect(rows[0]?.n).toBe(4);
  });

  it("REQ-RED-033: «cambio» pide su día, después del inicio del paso y no el mismo en que empieza un valor (422)", async () => {
    const antes = await e.asentados();
    const base = { pasoANivelId: paso(290), km: 291, motivo };
    await e.rechazar(422, DATOS, { ...base, caso: "cambio" });
    await e.rechazar(422, DATOS, { ...base, caso: "cambio", vigenteDesde: "2025-12-31" });
    await e.rechazar(422, DATOS, { ...base, caso: "cambio", vigenteDesde: "2026-01-01" });
    await e.rechazar(422, DATOS, { ...base, caso: "mal-cargado", vigenteDesde: "2026-02-01" });
    await e.rechazar(422, DATOS, { ...base, caso: "mal-cargado", enFecha: "2025-12-31" });
    await e.rechazar(422, DATOS, { pasoANivelId: paso(290), caso: "mal-cargado", motivo });
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: no pasa el paso al otro lado de un límite (422) ni lo deja igual a otro (409)", async () => {
    const antes = await e.asentados();
    const base = { pasoANivelId: paso(290), caso: "mal-cargado", motivo };
    expect((await e.rechazar(422, DATOS, { ...base, km: 600 })).type).toContain("cambio-de-extension");
    await e.rechazar(409, DATOS, { ...base, km: 300, denominacion: "CALLE BAJA" });
    expect(await e.asentados()).toEqual(antes);
    expect((await leer(paso(290), HOY))?.km).toBe(290);
  });

  it("REQ-RED-033: dos correcciones a la vez se ordenan: la segunda ve lo que dejó la primera", async () => {
    const pasoANivelId = paso(300);
    const esperando = async () => {
      const { rows } = await e.base.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
          where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
      );
      return rows[0]?.n;
    };
    // Con el candado tomado, los dos pedidos llegan a estar a la vez en su propia transacción.
    const pedidos = await e.base.db.transaction().execute(async (trx) => {
      await candadoDeImportacion("urquiza").execute(trx);
      const enCurso = [301, 302].map((km) =>
        e.pedir("POST", USUARIOS.concesionario, DATOS, { pasoANivelId, caso: "mal-cargado", km, motivo }),
      );
      await expect.poll(esperando, { timeout: 5000 }).toBe(2);
      return { enCurso };
    });
    const respuestas = await Promise.all(pedidos.enCurso);
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 201]);
    const [a, b] = respuestas.map((r) => r.json().corregidos[0]);
    const [primera, segunda] = a.anterior === 300 ? [a, b] : [b, a];
    expect(primera.anterior).toBe(300);
    expect(segunda.anterior).toBe(primera.valor);
    expect((await leer(pasoANivelId, HOY))?.km).toBe(segunda.valor);
  });

  it("REQ-RED-004: reimportar el listado no deshace la corrección ni duplica el paso", async () => {
    const [total, km] = [await cuantos(), (await leer(paso(240.5), HOY))?.km];
    const sinNuevos = async (listadoDePasos: object) => {
      const r = await e.escribir(`${CARGA}/pasos-a-nivel`, listadoDePasos);
      expect(r.nuevos, JSON.stringify(r)).toBe(0);
      expect(await cuantos()).toBe(total);
    };
    await sinNuevos(PASOS);
    // Otro archivo con el dato viejo, y otro con el dato bueno: es el mismo paso.
    await sinNuevos(listado("urquiza-pan-2.csv", [fila(1, "240,500", "Ruta Nacional 14")]));
    await sinNuevos(listado("urquiza-pan-3.csv", [fila(1, "240,700", "Ruta Nacional 14")]));
    expect((await leer(paso(240.5), HOY))?.km).toBe(km);
  });

  it("REQ-RED-004: con el km y la denominación corregidos, ninguna mezcla de lo viejo y lo nuevo duplica el paso", async () => {
    await corregir(380, { caso: "mal-cargado", km: 381, denominacion: "Calle Mal Leída" });
    await corregir(380, { caso: "mal-cargado", km: 382, denominacion: "Calle Sáenz" });
    await e.escribir(COMPLETAR, { pasoANivelId: paso(390), denominacion: "Calle Rural 5", motivo });
    await corregir(390, { caso: "mal-cargado", km: 391, denominacion: "Calle Rural 6" });
    const total = await cuantos();
    const mezclas = (kms: string[], nombres: string[]) => kms.flatMap((km) => nombres.map((n) => [km, n] as const));
    const filas = [
      ...mezclas(["380,000", "381,000", "382,000"], ["Calle Dieciséis", "Calle Mal Leída", "Calle Sáenz"]),
      ...mezclas(["390,000", "391,000"], ["", "Calle Rural 5", "Calle Rural 6"]),
    ].map(([km, nombre], i) => fila(101 + i, km, nombre));
    const r = await e.escribir(`${CARGA}/pasos-a-nivel`, listado("urquiza-pan-4.csv", filas));
    expect(r.nuevos, JSON.stringify(r)).toBe(0);
    expect(await cuantos()).toBe(total);
  });

  it("REQ-RED-014: el cierre de un cruce irregular busca el paso en el km que regía ese día", async () => {
    const pasoANivelId = paso(310);
    await corregir(310, { caso: "cambio", km: 312, vigenteDesde: "2026-04-01" });
    await e.escribir(CONDICION, { pasoANivelId, condicion: "no-autorizado", vigenteDesde: "2026-02-01", motivo });
    const cerrar = (km: number, evento: string) => cerrarCruce(pasoANivelId, km, evento);
    await cerrar(310, "evt_viejo");
    expect(await mensajesRechazados(e.base.db)).toHaveLength(1);
    expect(await leer(pasoANivelId, HOY)).toBeDefined();
    await cerrar(312, "evt_bueno");
    expect(await leer(pasoANivelId, HOY)).toBeUndefined();
    // Dado de baja, ya no se corrige.
    await e.rechazar(422, DATOS, { pasoANivelId, caso: "mal-cargado", km: 311, motivo });
  });

  it("REQ-RED-033: la baja no deja un dato vigente después de su fin (422)", async () => {
    const pasoANivelId = paso(330);
    await corregir(330, { caso: "cambio", denominacion: "Calle Once Bis", vigenteDesde: "2026-05-01" });
    const baja = (vigenteDesde: string) =>
      darDeBajaPasoANivel(e.base.db, { pasoANivelId, vigenteDesde, fundamento: "Cierre" }, ACTOR, reloj);
    await expect(baja("2026-05-01")).rejects.toMatchObject({ estado: 422 });
    await expect(baja("2026-05-02")).resolves.toMatchObject({ vigenteHasta: "2026-05-02" });
  });

  it("REQ-RED-014: un cambio que se deshizo no frena la baja por un cierre anterior, y el paso deja de estar expuesto", async () => {
    const pasoANivelId = paso(370);
    await e.escribir(CONDICION, { pasoANivelId, condicion: "no-autorizado", vigenteDesde: "2026-02-01", motivo });
    await corregir(370, { caso: "cambio", km: 372, vigenteDesde: "2026-06-01" });
    await corregir(370, { caso: "mal-cargado", km: 370 });
    expect(await expuesto(370, HOY)).toBe(true);
    const rechazados = (await mensajesRechazados(e.base.db)).length;
    await cerrarCruce(pasoANivelId, 370, "evt_deshecho");
    expect(await mensajesRechazados(e.base.db)).toHaveLength(rechazados);
    expect([await expuesto(370, "2026-04-30"), await expuesto(370, HOY)]).toEqual([true, false]);
  });

  it("REQ-RED-013: un paso con autoridad vial no puede ser peatonal en esos días, ni al revés (422)", async () => {
    const asignar = (km: number, vigenteDesde: string) =>
      asignarAutoridadVialDePaso(
        e.base.db,
        { pasoANivelId: paso(km), nivel: "municipal", nombre: "Municipio", vigenteDesde, fundamento: "Convenio" },
        ACTOR,
        reloj,
      );
    await asignar(340, "2026-04-01");
    const peatonal = { pasoANivelId: paso(340), tipo: "peatonal", motivo };
    await e.rechazar(422, DATOS, { ...peatonal, caso: "mal-cargado" });
    await e.rechazar(422, DATOS, { ...peatonal, caso: "cambio", vigenteDesde: "2026-05-01" });
    // Peatonal hasta mayo y vehicular después: la autoridad entra recién desde mayo.
    await corregir(350, { caso: "mal-cargado", tipo: "peatonal" });
    await corregir(350, { caso: "cambio", tipo: "vehicular", vigenteDesde: "2026-05-01" });
    await expect(asignar(350, "2026-04-01")).rejects.toMatchObject({ estado: 422 });
    await expect(asignar(350, "2026-05-01")).resolves.toMatchObject({ nombre: "Municipio" });
  });
});

describe("POST /red/correcciones/condicion-legal-de-pasos-a-nivel", () => {
  it("REQ-RED-014: registra la condición desde una fecha y la cambia después; la exposición sigue lo que regía cada día", async () => {
    const pasoANivelId = paso(320);
    const base = { pasoANivelId, motivo };
    const primera = { ...base, condicion: "no-autorizado", vigenteDesde: "2026-02-01" };
    expect(await e.escribir(CONDICION, primera)).toMatchObject({
      pasoANivelId,
      condicion: "no-autorizado",
      antecedente: null,
      vigenteDesde: "2026-02-01",
      vigenteHasta: null,
    });
    expect((await e.ultimoEvento())?.tipo).toBe("red-ferroviaria.condicion-legal-de-paso-cambiada");
    await e.rechazar(409, CONDICION, primera);
    await e.rechazar(422, CONDICION, { ...base, condicion: "autorizado", vigenteDesde: "2026-04-01" });
    const segunda = { ...base, condicion: "autorizado", antecedente: "Res. 12/2026", vigenteDesde: "2026-04-01" };
    // No rige desde antes, ni desde el mismo día, que la condición vigente.
    await e.rechazar(422, CONDICION, { ...segunda, vigenteDesde: "2026-02-01" });
    await e.escribir(CONDICION, segunda);
    expect([
      await expuesto(320, "2026-01-31"),
      await expuesto(320, "2026-03-31"),
      await expuesto(320, "2026-04-01"),
    ]).toEqual([false, true, false]);
    const { condiciones } = await historiaLegalDelPasoANivel(e.base.db, { pasoANivelId });
    expect(condiciones.map((c) => c.cambio.fundamento)).toEqual([motivo, motivo]);
  });

  it("REQ-RED-014: corregir el tipo cambia la exposición a la multa del anexo IV 5.3.3 desde su fecha", async () => {
    const pasoANivelId = paso(300);
    await e.escribir(CONDICION, { pasoANivelId, condicion: "no-autorizado", vigenteDesde: "2026-02-01", motivo });
    await corregir(300, { caso: "cambio", tipo: "peatonal", vigenteDesde: "2026-05-01" });
    expect([await expuesto(300, "2026-04-30"), await expuesto(300, "2026-05-01")]).toEqual([true, false]);
    await corregir(300, { caso: "mal-cargado", tipo: "vehicular" });
    expect(await expuesto(300, "2026-05-01")).toBe(true);
  });

  it("REQ-RED-033: después de deshacer un cambio, lo mal cargado se corrige desde el principio y un cambio llega hasta el final", async () => {
    const pasoANivelId = paso(360);
    await e.escribir(CONDICION, { pasoANivelId, condicion: "no-autorizado", vigenteDesde: "2026-01-01", motivo });
    const FECHAS = ["2026-01-01", "2026-02-15", "2026-03-01", HOY];
    // El tipo que se lee cada día y si ese día se expone a la multa del anexo IV 5.3.3.
    const enCadaFecha = () =>
      Promise.all(FECHAS.map(async (f) => [(await leer(pasoANivelId, f))?.tipo, await expuesto(360, f)]));
    const [vehicular, peatonal] = [
      ["vehicular", true],
      ["peatonal", false],
    ];
    await corregir(360, { caso: "cambio", tipo: "peatonal", vigenteDesde: "2026-03-01" });
    await corregir(360, { caso: "mal-cargado", tipo: "vehicular" });
    expect(await enCadaFecha()).toEqual([vehicular, vehicular, vehicular, vehicular]);

    const corregido = await corregir(360, { caso: "mal-cargado", tipo: "peatonal" });
    const desdeElPrincipio = { vigenteDesde: "2026-01-01", vigenteHasta: null };
    expect(corregido.corregidos).toEqual([
      { campo: "tipo", anterior: "vehicular", valor: "peatonal", ...desdeElPrincipio },
    ]);
    expect(await enCadaFecha()).toEqual([peatonal, peatonal, peatonal, peatonal]);

    // El 1 de marzo ya no empieza ningún valor distinto: un cambio real de ese día se admite.
    await corregir(360, { caso: "cambio", tipo: "vehicular", vigenteDesde: "2026-03-01" });
    expect(await enCadaFecha()).toEqual([peatonal, peatonal, vehicular, vehicular]);

    // Deshecho ese, un cambio de antes tampoco se corta el 1 de marzo.
    await corregir(360, { caso: "mal-cargado", tipo: "peatonal" });
    await corregir(360, { caso: "cambio", tipo: "vehicular", vigenteDesde: "2026-02-01" });
    expect(await enCadaFecha()).toEqual([peatonal, vehicular, vehicular, vehicular]);
  });
});

describe("después del Acta de TdP", () => {
  it("REQ-RED-022: se corrigen los datos y la condición, y el inventario congelado no cambia", async () => {
    await registrarActaDeTdP(e.base.db, { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP" }, ACTOR, reloj);
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    expect(congelado?.verificacion.coincide).toBe(true);
    await corregir(290, { caso: "mal-cargado", km: 291, denominacion: "Calle Altísima" });
    await e.escribir(CONDICION, {
      pasoANivelId: paso(290),
      condicion: "no-autorizado",
      vigenteDesde: "2026-02-01",
      motivo,
    });
    expect((await leer(paso(290), HOY))?.km).toBe(291);
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);
  });
});
