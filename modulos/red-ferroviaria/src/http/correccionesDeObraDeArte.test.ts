// Corrección del km y de los datos del anexo de una obra de arte por HTTP (T1-482), con el rol `crm_app`. Cada consumidor
// de esos datos tiene que dar, a una fecha, lo que regía ese día. HOY es 2026-06-15 y las obras rigen desde el
// 2026-01-01. Los casos del Acta de TdP congelan la red y van al final.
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
import {
  calificacionesDeObraDeArte,
  calificarObraDeArte,
  obrasDeArteALaFecha,
  obrasDeArteCercanas,
  obrasDeArteParaRelevar,
} from "../aplicacion/obrasDeArte.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const DATOS = "/red/correcciones/datos-de-obras-de-arte";
const motivo = "Relevamiento de campo, planilla 12";
const reloj = relojFijo(`${HOY}T15:00:00Z`);
const ACTOR = { actor: "usuario:vyo-1" };

const CABECERA =
  "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones";
const listado = (archivo: string, filas: string[]) =>
  importacion("urquiza", archivo, [CABECERA, ...filas, ""].join("\n"));
const fila = (n: number, km: string, tipo = "Puente metálico", tablero = "Abierto", general = "B") =>
  `30;${n};UC;${km};${tipo};${tablero};;20,00;Acero;Entre Ríos;B;B;B;${general};`;
const OBRAS = listado("urquiza-oda.csv", [
  fila(1, "240,500"),
  fila(2, "250,000"),
  fila(3, "260,000"),
  fila(4, "270,000", "Alcantarilla", ""),
  fila(5, "280,000"),
  fila(6, "290,000"),
  fila(7, "300,000"),
  fila(8, "310,000", "Puente metálico", ""),
  fila(9, "320,000"),
  fila(10, "330,000", "Puente metálico", "Abierto", ""),
  fila(11, "340,000"),
  fila(12, "350,000"),
  fila(13, "360,000"),
  fila(14, "370,000", "Obra de arte", ""),
  fila(15, "400,000"),
  fila(16, "401,000"),
  fila(17, "410,000"),
  fila(18, "411,000", "Viaducto"),
  fila(19, "420,000"),
]);

let e: Entorno;
/** El id de cada obra, por el km con que se cargó. */
const id: Record<number, string> = {};
const obra = (km: number) => {
  const encontrada = id[km];
  if (!encontrada) throw new Error(`no hay obra cargada en el km ${km}`);
  return encontrada;
};
const leer = async (obraDeArteId: string, fecha: string) =>
  (await obrasDeArteALaFecha(e.base.db, { fecha, linea: "urquiza" })).find((o) => o.obraDeArteId === obraDeArteId);
const corregir = (km: number, datos: object) => e.escribir(DATOS, { obraDeArteId: obra(km), motivo, ...datos });
const cuantas = async () => (await obrasDeArteALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })).length;
const elemento = async (obraDeArteId: string, fecha: string) =>
  (await elementosDeLaRedALaFecha(e.base.db, { linea: "urquiza", fecha, tipos: ["obra-de-arte"] })).find(
    (x) => x.id === obraDeArteId,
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
  await e.escribir(`${CARGA}/obras-de-arte`, OBRAS);
  for (const o of await obrasDeArteALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })) id[o.km] = o.obraDeArteId;
});
afterAll(() => e?.cerrar());

describe("quién corrige y con qué", () => {
  it("REQ-RED-033: sin motivo responde 422 y no queda nada asentado", async () => {
    const antes = await e.asentados();
    for (const sin of [{}, { motivo: "" }, { motivo: "  " }]) {
      const r = await e.rechazar(422, DATOS, { obraDeArteId: obra(240.5), caso: "mal-cargado", km: 240.7, ...sin });
      expect(r.type).toContain("motivo-obligatorio");
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: 401 sin token, 403 fuera del rol o del alcance, 404 si no existe y 400 mal formada", async () => {
    const antes = await e.asentados();
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    const bien = { obraDeArteId: obra(240.5), caso: "mal-cargado", km: 240.7, motivo };
    await e.rechazar(401, DATOS, bien, null);
    for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
      await e.rechazar(403, DATOS, bien, quien);
    }
    await e.rechazar(404, DATOS, { ...bien, obraDeArteId: "999999" });
    for (const mal of [
      { obraDeArteId: "007" },
      { obraDeArteId: null },
      { motivo: "a\u0000b" },
      { km: null },
      { km: "240,7" },
      { tipo: "acueducto" },
      { longitud: 0 },
      { luz: "20" },
      { estados: { general: "B\u0000" } },
      { caso: "otro" },
    ]) {
      await e.rechazar(400, DATOS, { ...bien, ...mal });
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: no hay forma de borrar una corrección", async () => {
    expect((await e.pedir("DELETE", USUARIOS.concesionario, DATOS)).statusCode).toBe(404);
  });

  it("REQ-RED-017: mirar las obras sin rol responde 403, y fuera del alcance, 404", async () => {
    for (const url of [
      `/red/ficha?ramal=uc&km=240.5&fecha=${HOY}`,
      `/red/relevar/sin-dato?linea=urquiza&fecha=${HOY}`,
    ]) {
      expect((await e.pedir("GET", USUARIOS.sinRol, url)).statusCode, url).toBe(403);
      expect((await e.pedir("GET", USUARIOS.soloBelgrano, url)).statusCode, url).toBe(404);
    }
  });
});

describe("POST /red/correcciones/datos-de-obras-de-arte", () => {
  it("REQ-RED-033: el km mal cargado se corrige desde el principio, con su auditoría y su evento", async () => {
    const obraDeArteId = obra(240.5);
    const esperado = {
      obraDeArteId,
      linea: "urquiza",
      ramal: "uc",
      caso: "mal-cargado",
      corregidos: [{ campo: "km", anterior: 240.5, valor: 240.7, vigenteDesde: "2026-01-01", vigenteHasta: null }],
      motivo,
    };
    const antes = await e.asentados();
    expect(await corregir(240.5, { caso: "mal-cargado", km: 240.7 })).toEqual(esperado);
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
    for (const fecha of ["2026-01-01", HOY]) expect((await leer(obraDeArteId, fecha))?.km).toBe(240.7);
    expect(await e.ultimoEvento()).toEqual({
      tipo: "red-ferroviaria.datos-de-obra-de-arte-corregidos",
      datos: esperado,
    });
    expect((await e.auditoriaDe(`red-ferroviaria.obra-de-arte/${obraDeArteId}`)).at(-1)).toMatchObject({
      actor: expect.stringContaining("u-concesionario"),
      accion: "corregir-datos-de-obra-de-arte",
      antes: { km: 240.5 },
      despues: esperado,
    });
    await e.rechazar(409, DATOS, { obraDeArteId, caso: "mal-cargado", km: 240.7, motivo });
    // La fila cargada no se tocó, y queda qué decía antes, quién, cuándo y por qué.
    const { rows } = await sql`
      select o.km::text as km, k.anterior, k.valor, c.autor, c.fundamento, c.registrado_en is not null as fechada
        from red_ferroviaria.obras_de_arte o
        join red_ferroviaria.correcciones_de_obras_de_arte k on k.obra_de_arte_id = o.id
        join red_ferroviaria.cambios c on c.id = k.cambio_id
       where o.id = ${obraDeArteId}::bigint`.execute(e.base.db);
    expect(rows).toEqual([
      {
        km: "240.500",
        anterior: "240.500",
        valor: "240.700",
        autor: "usuario:u-concesionario",
        fundamento: motivo,
        fechada: true,
      },
    ]);
  });

  it("REQ-RED-033: sin poder auditar no queda la corrección ni el evento", async () => {
    const antes = await e.asentados();
    await e.base.pool.query("revoke insert on auditoria.registro from crm_app");
    try {
      const datos = { obraDeArteId: obra(360), caso: "mal-cargado", km: 361, motivo };
      expect((await e.pedir("POST", USUARIOS.concesionario, DATOS, datos)).statusCode).toBe(500);
    } finally {
      await e.base.pool.query("grant insert on auditoria.registro to crm_app");
    }
    expect(await e.asentados()).toEqual(antes);
    expect((await leer(obra(360), HOY))?.km).toBe(360);
  });

  it("REQ-RED-033: lo que cambió un día rige desde ese día, y todos los que leen dan lo de cada fecha", async () => {
    const obraDeArteId = obra(250);
    await corregir(250, { caso: "cambio", km: 252, tablero: "cerrado", vigenteDesde: "2026-04-01" });
    for (const [fecha, km, otro, tablero] of [
      ["2026-03-31", 250, 252, "abierto"],
      ["2026-04-01", 252, 250, "cerrado"],
    ] as const) {
      const db = e.base.db;
      expect(await leer(obraDeArteId, fecha), fecha).toMatchObject({ km, tablero });
      const enElKm = (x: number) => obrasDeArteALaFecha(db, { fecha, ramal: "uc", kmDesde: x, kmHasta: x });
      expect((await enElKm(km)).map((o) => o.obraDeArteId)).toEqual([obraDeArteId]);
      expect(await enElKm(otro)).toEqual([]);
      const cerca = (x: number) => ({ ramal: "uc", km: x, fecha, distanciaKm: 0.5 });
      expect(await obrasDeArteCercanas(db, cerca(km))).toMatchObject([{ obraDeArteId, km, tablero }]);
      expect(await obrasDeArteCercanas(db, cerca(otro))).toEqual([]);
      expect((await elemento(obraDeArteId, fecha))?.atributos).toMatchObject({ km, tablero });
      // La ficha, por la ruta que usan las pantallas y los otros módulos.
      const enLaFicha = async (x: number) =>
        JSON.stringify(await e.leer(`/red/ficha?ramal=uc&km=${x}&fecha=${fecha}`, USUARIOS.cnrt));
      expect(await enLaFicha(km)).toContain(`"obraDeArteId":"${obraDeArteId}"`);
      expect(await enLaFicha(otro)).not.toContain(`"obraDeArteId":"${obraDeArteId}"`);
    }
  });

  it("REQ-RED-033: la lectura a una fecha sale ordenada por el km de ese día", async () => {
    await corregir(260, { caso: "cambio", km: 235, vigenteDesde: "2026-05-01" });
    const kms = async (fecha: string) =>
      (await obrasDeArteALaFecha(e.base.db, { fecha, linea: "urquiza" })).map((o) => o.km);
    for (const fecha of ["2026-04-30", "2026-05-01"]) {
      expect(await kms(fecha)).toEqual([...(await kms(fecha))].sort((a, b) => a - b));
    }
    expect((await kms("2026-05-01"))[0]).toBe(235);
  });

  it("REQ-RED-017: corrige juntos todos los datos del listado, y la clase sin tablero se lee sin él", async () => {
    const r = await corregir(270, {
      caso: "mal-cargado",
      tipo: "puente-de-hormigon",
      tablero: "cerrado",
      longitud: 12.5,
      luz: 10,
      material: "Hormigón",
      provincia: "Corrientes",
      estados: { tramo: "R", pilares: "M", alasYEstribos: "MB EA" },
      observaciones: "Con guardarriel",
    });
    expect(r.corregidos).toHaveLength(10);
    expect(r.corregidos).toContainEqual(expect.objectContaining({ campo: "longitud", anterior: null, valor: 12.5 }));
    expect(await leer(obra(270), "2026-01-01")).toMatchObject({
      tipo: "puente-de-hormigon",
      tablero: "cerrado",
      longitud: 12.5,
      luz: 10,
      material: "Hormigón",
      provincia: "AR-W",
      estados: {
        tramo: { codigos: [{ codigo: "R", significado: "regular" }] },
        pilares: { codigos: [{ codigo: "M" }] },
        alasYEstribos: { codigos: [{ codigo: "MB" }, { codigo: "EA" }] },
        general: { codigos: [{ codigo: "B" }] },
      },
      observaciones: "Con guardarriel",
    });
    await corregir(270, { caso: "cambio", tipo: "alcantarilla", vigenteDesde: "2026-03-01" });
    expect((await leer(obra(270), HOY))?.tablero).toBeNull();
    // Desde marzo es una alcantarilla: ahí no hay tablero que corregir.
    const tablero = { obraDeArteId: obra(270), tablero: "abierto", motivo };
    await e.rechazar(422, DATOS, { ...tablero, caso: "cambio", vigenteDesde: "2026-04-01" });
  });

  it("REQ-RED-017: lo que falta se completa y deja de estar para relevar desde ese día; lo equivocado vuelve a «sin dato»", async () => {
    const obraDeArteId = obra(310);
    const porRelevar = async (fecha: string) =>
      (await obrasDeArteParaRelevar(e.base.db, { fecha, linea: "urquiza" }))
        .find((o) => o.obraDeArteId === obraDeArteId)
        ?.campos.map((c) => c.campo) ?? [];
    expect(await porRelevar(HOY)).toContain("tablero");
    await corregir(310, { caso: "cambio", tablero: "cerrado", vigenteDesde: "2026-03-01" });
    expect(await porRelevar("2026-02-28")).toContain("tablero");
    expect(await porRelevar(HOY)).not.toContain("tablero");
    const enLaRuta = async () =>
      JSON.stringify(await e.leer(`/red/relevar/sin-dato?linea=urquiza&fecha=${HOY}`, USUARIOS.cnrt));
    expect(await enLaRuta()).not.toContain(`"obraDeArteId":"${obraDeArteId}"`);

    await corregir(310, { caso: "mal-cargado", tablero: null });
    expect((await leer(obraDeArteId, HOY))?.tablero).toEqual({ sinDato: true, texto: "" });
    expect(await enLaRuta()).toContain(`"obraDeArteId":"${obraDeArteId}"`);
    await e.rechazar(422, DATOS, {
      obraDeArteId,
      caso: "cambio",
      material: null,
      vigenteDesde: "2026-03-01",
      motivo,
    });
  });

  it("REQ-RED-033: una corrección equivocada se corrige otra vez, y cada paso queda en la historia", async () => {
    const obraDeArteId = obra(280);
    await corregir(280, { caso: "cambio", km: 281, vigenteDesde: "2026-03-01" });
    await corregir(280, { caso: "cambio", km: 282, vigenteDesde: "2026-05-01" });
    const medio = await corregir(280, { caso: "mal-cargado", km: 281.5, enFecha: "2026-04-10" });
    expect(medio.corregidos).toMatchObject([
      { anterior: 281, valor: 281.5, vigenteDesde: "2026-03-01", vigenteHasta: "2026-05-01" },
    ]);
    const kms = await Promise.all(
      ["2026-02-28", "2026-03-01", "2026-04-30", "2026-05-01"].map(async (f) => (await leer(obraDeArteId, f))?.km),
    );
    expect(kms).toEqual([280, 281.5, 281.5, 282]);
    // Deshacer el de mayo y después corregir el principio: vale hasta el final.
    await corregir(280, { caso: "mal-cargado", km: 281.5 });
    await corregir(280, { caso: "mal-cargado", km: 280 });
    for (const fecha of ["2026-01-01", "2026-03-01", HOY]) expect((await leer(obraDeArteId, fecha))?.km).toBe(280);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.correcciones_de_obras_de_arte
       where obra_de_arte_id = ${obraDeArteId}::bigint`.execute(e.base.db);
    expect(rows[0]?.n).toBeGreaterThanOrEqual(5);
  });

  it("REQ-RED-033: «cambio» pide su día, después del inicio de la obra, no el mismo en que empieza un valor ni a futuro (422)", async () => {
    const antes = await e.asentados();
    const base = { obraDeArteId: obra(290), km: 291, motivo };
    for (const mal of [
      { caso: "cambio" },
      { caso: "cambio", vigenteDesde: "2025-12-31" },
      { caso: "cambio", vigenteDesde: "2026-01-01" },
      { caso: "cambio", vigenteDesde: "2026-06-16" },
      { caso: "mal-cargado", vigenteDesde: "2026-02-01" },
      { caso: "mal-cargado", enFecha: "2025-12-31" },
    ]) {
      await e.rechazar(422, DATOS, { ...base, ...mal });
    }
    await e.rechazar(422, DATOS, { obraDeArteId: obra(290), caso: "mal-cargado", motivo });
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: no pasa la obra al otro lado de un límite (422) ni la deja igual a otra (409)", async () => {
    const antes = await e.asentados();
    const base = { obraDeArteId: obra(290), caso: "mal-cargado", motivo };
    expect((await e.rechazar(422, DATOS, { ...base, km: 600 })).type).toContain("cambio-de-extension");
    await e.rechazar(409, DATOS, { ...base, km: 340 });
    expect(await e.asentados()).toEqual(antes);
    expect((await leer(obra(290), HOY))?.km).toBe(290);
    // En el mismo km con otra clase no es la misma obra.
    await corregir(290, { caso: "mal-cargado", km: 340, tipo: "viaducto" });
  });

  it("REQ-RED-033: tampoco la deja igual a otra solo en unos días del medio, aunque hoy sean distintas (409)", async () => {
    const rechazada = async (km: number, datos: object, dia: string) => {
      const antes = await e.asentados();
      const r = await e.rechazar(409, DATOS, { obraDeArteId: obra(km), motivo, ...datos });
      expect(r.detail).toContain(dia);
      expect(await e.asentados()).toEqual(antes);
    };
    // La otra pasa por ese km en abril.
    await corregir(401, { caso: "cambio", km: 402, vigenteDesde: "2026-04-01" });
    await corregir(401, { caso: "cambio", km: 403, vigenteDesde: "2026-05-01" });
    await rechazada(400, { caso: "cambio", km: 402, vigenteDesde: "2026-03-01" }, "2026-04-01");
    // La propia es un viaducto en abril, como la otra.
    await corregir(410, { caso: "cambio", tipo: "viaducto", vigenteDesde: "2026-04-01" });
    await corregir(410, { caso: "cambio", tipo: "puente-metalico", vigenteDesde: "2026-05-01" });
    await rechazada(410, { caso: "cambio", km: 411, vigenteDesde: "2026-03-01" }, "2026-04-01");
    // La otra se cargó con vigencia desde abril y en mayo se corrió.
    const tardia = listado("urquiza-oda-abril.csv", [fila(201, "421,000")]);
    await e.escribir(`${CARGA}/obras-de-arte`, { ...tardia, vigenteDesde: "2026-04-01" });
    const enElKm = await obrasDeArteALaFecha(e.base.db, { fecha: HOY, ramal: "uc", kmDesde: 421, kmHasta: 421 });
    id[421] = enElKm[0]?.obraDeArteId as string;
    await corregir(421, { caso: "cambio", km: 422, vigenteDesde: "2026-05-01" });
    await rechazada(420, { caso: "cambio", km: 421, vigenteDesde: "2026-03-01" }, "2026-04-01");
    // Si el día en que coinciden queda fuera de lo que se corrige, no molesta.
    await corregir(400, { caso: "cambio", km: 402, vigenteDesde: "2026-05-01" });
  });

  it("REQ-RED-033: dos correcciones a la vez se ordenan: la segunda ve lo que dejó la primera", async () => {
    const obraDeArteId = obra(300);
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
        e.pedir("POST", USUARIOS.concesionario, DATOS, { obraDeArteId, caso: "mal-cargado", km, motivo }),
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
    expect((await leer(obraDeArteId, HOY))?.km).toBe(segunda.valor);
  });

  it("REQ-RED-004: reimportar no deshace la corrección ni duplica la obra, con lo viejo, lo nuevo o una mezcla", async () => {
    await corregir(350, { caso: "mal-cargado", km: 351, tipo: "puente-de-hormigon" });
    await corregir(350, { caso: "cambio", km: 352, vigenteDesde: "2026-05-01" });
    // Otra que el anexo trae sin una clase reconocida.
    await corregir(370, { caso: "mal-cargado", km: 371, tipo: "viaducto" });
    const total = await cuantas();
    const mezclar = (kms: string[], tipos: string[]) => kms.flatMap((km) => tipos.map((tipo) => [km, tipo] as const));
    const mezclas = [
      ...mezclar(["350,000", "351,000", "352,000"], ["Puente metálico", "Puente de hormigón"]),
      ...mezclar(["370,000", "371,000"], ["Obra de arte", "Viaducto"]),
    ];
    for (const listadoDeObras of [
      OBRAS,
      ...mezclas.map(([km, tipo], i) => listado(`urquiza-oda-${i}.csv`, [fila(101 + i, km, tipo)])),
    ]) {
      const r = await e.escribir(`${CARGA}/obras-de-arte`, listadoDeObras);
      expect(r.nuevos, JSON.stringify(r)).toBe(0);
    }
    expect(await cuantas()).toBe(total);
    expect(await leer(obra(350), HOY)).toMatchObject({ km: 352, tipo: "puente-de-hormigon" });
  });

  it("REQ-RED-033: la exportación del esquema lleva lo cargado y cada corrección", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-red-expo-"));
    try {
      const carpeta = path.join(destino, "red");
      await exportarEsquemaCompleto(e.base.db as never, {
        esquema: "red_ferroviaria",
        destino: carpeta,
        formato: "json",
      });
      const tabla = async (nombre: string) => JSON.parse(await readFile(path.join(carpeta, `${nombre}.json`), "utf8"));
      const deLaObra = (await tabla("correcciones_de_obras_de_arte")).filter(
        (c: { obra_de_arte_id: string }) => c.obra_de_arte_id === obra(240.5),
      );
      expect(deLaObra).toMatchObject([
        { campo: "km", caso: "mal-cargado", anterior: "240.500", valor: "240.700", vigente_desde: "2026-01-01" },
      ]);
      expect((await tabla("obras_de_arte")).find((o: { id: string }) => o.id === obra(240.5)).km).toBe("240.500");
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});

describe("el estado general y la calificación (REQ-RED-018)", () => {
  const calificacion = async (km: number, fecha: string) =>
    (await leer(obra(km), fecha))?.calificacion?.calificacion ?? null;

  it("REQ-RED-018: el estado general mal cargado corrige la calificación del inventario inicial; un cambio, no", async () => {
    expect(await calificacion(320, HOY)).toBe("bueno");
    await corregir(320, { caso: "cambio", estados: { general: "R" }, vigenteDesde: "2026-05-01" });
    expect((await leer(obra(320), HOY))?.estados.general).toMatchObject({ texto: "R" });
    expect(await calificacion(320, HOY)).toBe("bueno");
    await corregir(320, { caso: "mal-cargado", enFecha: "2026-02-01", estados: { general: "M" } });
    expect(await calificacion(320, HOY)).toBe("malo");
    const deLaObra = () => calificacionesDeObraDeArte(e.base.db, { obraDeArteId: obra(320) });
    expect(await deLaObra()).toMatchObject([
      { calificacion: "malo", valorOriginal: "M", origen: "inventario-inicial", fecha: "2026-01-01" },
    ]);
    expect((await elemento(obra(320), "2026-02-01"))?.atributos).toMatchObject({ calificacion: "malo" });
    await corregir(320, { caso: "mal-cargado", enFecha: "2026-02-01", estados: { general: null } });
    expect(await deLaObra()).toEqual([]);
    // La fila que dejó la importación sigue ahí.
    const { rows } = await sql`
      select calificacion from red_ferroviaria.calificaciones_de_obras_de_arte
       where obra_de_arte_id = ${obra(320)}::bigint`.execute(e.base.db);
    expect(rows).toEqual([{ calificacion: "bueno" }]);
  });

  it("REQ-RED-018: si el anexo no la traía, el estado corregido la agrega, y una inspección sigue mandando después", async () => {
    expect(await calificacion(330, HOY)).toBeNull();
    await corregir(330, { caso: "mal-cargado", estados: { general: "R" } });
    expect(await calificacion(330, HOY)).toBe("regular");
    await calificarObraDeArte(
      e.base.db,
      { obraDeArteId: obra(330), calificacion: "malo", fecha: "2026-05-01", inspector: "Ing. Paz" },
      ACTOR,
      reloj,
    );
    await corregir(330, { caso: "mal-cargado", estados: { general: "B" } });
    expect([await calificacion(330, "2026-05-01"), await calificacion(330, HOY)]).toEqual(["bueno", "malo"]);
  });
});

describe("después del Acta de TdP", () => {
  it("REQ-RED-022: se corrigen los datos y el inventario congelado no cambia; la comparación da lo que rige cada fecha", async () => {
    await registrarActaDeTdP(e.base.db, { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP" }, ACTOR, reloj);
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    expect(congelado?.verificacion.coincide).toBe(true);
    const comparada = async () => {
      const comparacion = await compararConElInventarioDeInicio(e.base.db, { linea: "urquiza", fecha: HOY });
      return JSON.stringify(comparacion).includes(`obra-de-arte/${obra(360)}`);
    };
    expect(await comparada()).toBe(false);
    await corregir(360, { caso: "mal-cargado", km: 361, material: "Hierro", estados: { general: "M" } });
    expect(await leer(obra(360), HOY)).toMatchObject({ km: 361, material: "Hierro" });
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);
    expect(await comparada()).toBe(true);
  });
});
