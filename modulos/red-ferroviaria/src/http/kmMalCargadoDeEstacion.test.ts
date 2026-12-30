// Corregir el km mal cargado de una estación, también desde su primer día (T1-651; REQ-RED-012, REQ-RED-022 y REQ-RED-004),
// por la ruta y con `crm_app`. Contrato 5.4.2, 7.2.10.2 y 9.6.7; reglamento operativo art. 14. HOY es 2026-06-15 y todo rige
// desde el 2026-01-01. Cada caso usa su ramal de Urquiza, con un tramo del km 0 al 100; los del acta, su propia línea.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDelActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { estacionesCercanas, puntosALaFecha } from "../aplicacion/puntos.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const MAL = `${CARGA}/correcciones-de-km-de-estaciones`;
const BAJAS = `${CARGA}/bajas-de-estaciones`;
const KM = "/red/correcciones/km-de-estaciones";
const DATOS = "/red/correcciones/datos-de-estaciones";
const ACTAS = "/red/actas-de-tdp";
const DESDE = "2026-01-01";
const DIA = "2026-05-01";
const FECHAS = [DESDE, DIA, HOY, "2030-01-01"];
/** Lo que alguien puede escribir de más en un texto libre: no sale en ningún evento. */
const PERSONA = "Juana Pérez";
const motivo = `La lámina decía 40, lo avisó ${PERSONA}`;

const RAMALES: Record<string, string[]> = {
  urquiza: [
    ...["u2", "primer-dia", "varios", "rechazos", "permisos", "limite", "limite-viejo", "patio", "corre", "repite"],
    ...["repite-baja", "baja", "baja-antes", "dos-veces"],
  ],
  belgrano: ["b1"],
  "san-martin": ["s1"],
};

const guardados = new Map<string, { huella: string; tamano: number }>();
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => {
    const guardado = { huella: huellaSha256(contenido), tamano: contenido.length };
    guardados.set(clave, guardado);
    return { clave, version: "1", ...guardado, retenidoHasta: new Date() };
  },
  leer: async ({ clave }: { clave: string }) => guardados.get(clave),
} as unknown as Almacen;

let e: Entorno;
beforeAll(async () => {
  e = await crearEntorno({ almacen, actaDeBienes: async () => null });
  for (const [linea, ramales] of Object.entries(RAMALES)) {
    await e.escribir(`${CARGA}/lineas`, { codigo: linea, nombre: linea });
    const contenido = [
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      ...ramales.map((ramal, i) => `21;${i + 1};${ramal};A – B;0,000;100,000;100,000;;;en operación`),
      "",
    ].join("\n");
    await e.escribir(`${CARGA}/listados-de-ramales`, importacion(linea, `${linea}.csv`, contenido));
  }
});
afterAll(() => e?.cerrar());

const filas = async (consulta: string, valores: unknown[] = []) => (await e.base.pool.query(consulta, valores)).rows;
const lote = (ramal: string, km: number, nombre: string, mas: object = {}, linea = "urquiza") => ({
  linea,
  estaciones: [estacion(nombre, km, ramal, mas)],
});
const cargar = async (ramal: string, km: number, mas: object = {}, linea = "urquiza"): Promise<string> =>
  (await e.escribir(`${CARGA}/estaciones`, lote(ramal, km, `Parada ${ramal} ${km}`, mas, linea))).estaciones[0]
    .estacionId;
const patio = (kmInicio: number, kmFin: number) => ({ tipo: "patio", limitesDePatio: { kmInicio, kmFin } });
const mal = (estacionId: string, km: number, mas: object = {}) => ({ estacionId, km, motivo, ...mas });
/** El km de cada fecha; `null` si no está. */
const kmsDe = (estacionId: string, fechas = FECHAS) =>
  Promise.all(
    fechas.map(async (fecha) => {
      const suyas = (await puntosALaFecha(e.base.db, { fecha })).filter((p) => p.estacionId === estacionId);
      expect(suyas.length, fecha).toBeLessThan(2);
      return suyas[0]?.km ?? null;
    }),
  );
/** Todas las versiones guardadas, la mal cargada incluida, en el orden en que se escribieron. */
const guardadas = async (estacionId: string) =>
  (
    await filas(
      `select km::float8 as km, vigente_desde::text as desde, vigente_hasta::text as hasta,
              mal_cargado_motivo as motivo, mal_cargado_por as por
         from red.versiones_de_km_de_estaciones where estacion = $1 order by id`,
      [estacionId],
    )
  ).map((f) => [f.km, f.desde, f.hasta, f.motivo, f.por]);

/** Rechaza y comprueba que no quedó nada escrito, ni en la red ni en la auditoría ni en los eventos. */
async function rechazar(estado: number, cuerpo: object, codigo: string, quien?: Usuario, url = MAL) {
  const foto = async () => [
    await filas(`select (select jsonb_agg(to_jsonb(v) order by v.id) from red.versiones_de_km_de_estaciones v) as km,
                        (select count(*) from red_ferroviaria.cambios) as cambios,
                        (select count(*) from red.estaciones) as estaciones`),
    await e.asentados(),
  ];
  const antes = await foto();
  const r = await e.rechazar(estado, url, cuerpo, quien);
  expect(r.codigo, JSON.stringify(r)).toBe(codigo);
  expect(await foto()).toEqual(antes);
  return r;
}

const ESPERAN = `select 1 from pg_locks where locktype = 'advisory' and not granted
                    and database = (select oid from pg_database where datname = current_database())`;
/** Retiene el candado del acta de la línea hasta que los pedidos lo esperan, en orden, y lo suelta. */
async function enOrden(linea: string, pedidos: [url: string, cuerpo: object][]) {
  const enCurso: ReturnType<Entorno["pedir"]>[] = [];
  await e.base.db.transaction().execute(async (trx) => {
    await candadoDelActaDeTdP(linea).execute(trx);
    for (const [url, cuerpo] of pedidos) {
      enCurso.push(e.pedir("POST", USUARIOS.concesionario, url, cuerpo));
      await expect.poll(async () => (await filas(ESPERAN)).length, { timeout: 10_000 }).toBe(enCurso.length);
    }
  });
  return Promise.all(enCurso);
}

describe("el km mal cargado", () => {
  it("REQ-RED-012: vale desde el primer día en todas las lecturas; el equivocado queda guardado con motivo y autor", async () => {
    const id = await cargar("primer-dia", 90);
    const r = await e.escribir(MAL, mal(id, 40.5));
    const dias = { vigenteDesde: DESDE, vigenteHasta: null };
    const donde = { estacionId: id, linea: "urquiza", ramal: "primer-dia" };
    expect(r).toEqual({ ...donde, kmAnterior: 90, km: 40.5, ...dias, motivo });

    expect(await kmsDe(id)).toEqual([40.5, 40.5, 40.5, 40.5]);
    for (const fecha of FECHAS) {
      const cerca = (km: number) => estacionesCercanas(e.base.db, { fecha, ramal: "primer-dia", km, distanciaKm: 5 });
      expect(await cerca(90), fecha).toEqual([]);
      expect(await cerca(40.5), fecha).toMatchObject([{ estacionId: id, km: 40.5, vigenteDesde: DESDE }]);
    }
    const ficha = async (km: number) =>
      JSON.stringify(await e.leer(`/red/ficha?fecha=${HOY}&ramal=primer-dia&km=${km}`));
    expect(await ficha(40.5)).toContain("Parada primer-dia 90");
    expect(await ficha(90)).not.toContain("Parada primer-dia 90");

    // Nada se borra (contrato 24.3.3).
    expect(await guardadas(id)).toEqual([
      [90, DESDE, null, motivo, "usuario:u-concesionario"],
      [40.5, DESDE, null, null, null],
    ]);
    expect((await e.auditoriaDe(`red.estacion/${id}`)).at(-1)).toEqual({
      ...{ actor: "usuario:u-concesionario", accion: "corregir-km-mal-cargado" },
      antes: { km: 90, ...dias },
      despues: { km: 40.5, ...dias, motivo },
    });
    const cambios = "select tipo, fundamento, autor from red_ferroviaria.cambios where recurso = $1";
    expect(await filas(cambios, [`estacion/${id}`])).toEqual([
      { tipo: "km-mal-cargado-de-estacion", fundamento: motivo, autor: "usuario:u-concesionario" },
    ]);
  });

  it("REQ-RED-012: el evento lleva lo corregido, con sus días, y no el motivo", async () => {
    const id = await cargar("primer-dia", 91);
    await e.escribir(MAL, mal(id, 41));
    const suyos = await filas(
      "select tipo, datos from eventos.outbox where datos->>'estacionId' = $1 order by seq offset 1",
      [id],
    );
    const corregido = { campo: "km", anterior: 91, valor: 41, vigenteDesde: DESDE, vigenteHasta: null };
    const donde = { estacionId: id, linea: "urquiza", ramal: "primer-dia" };
    expect(suyos).toEqual([
      {
        tipo: "red-ferroviaria.datos-de-estacion-corregidos",
        datos: { ...donde, caso: "mal-cargado", corregidos: [corregido] },
      },
    ]);
    expect(JSON.stringify(suyos)).not.toMatch(/Juana|lámina/);
  });

  it("REQ-RED-012: con varios km corrige el de `enFecha` o, sin ella, el último, y los demás no cambian", async () => {
    const id = await cargar("varios", 10);
    await e.escribir(KM, { estacionId: id, km: 20, vigenteDesde: DIA, motivo });
    const primero = await e.escribir(MAL, mal(id, 11, { enFecha: "2026-04-30" }));
    expect(primero).toMatchObject({ kmAnterior: 10, km: 11, vigenteDesde: DESDE, vigenteHasta: DIA });
    expect(await kmsDe(id)).toEqual([11, 20, 20, 20]);
    const ultimo = await e.escribir(MAL, mal(id, 21));
    expect(ultimo).toMatchObject({ kmAnterior: 20, km: 21, vigenteDesde: DIA, vigenteHasta: null });
    expect(await kmsDe(id)).toEqual([11, 21, 21, 21]);
    // Uno corregido se vuelve a corregir.
    await e.escribir(MAL, mal(id, 22, { enFecha: HOY }));
    expect(await kmsDe(id)).toEqual([11, 22, 22, 22]);

    const antes = await rechazar(422, mal(id, 12, { enFecha: "2025-12-31" }), "cambio-invalido");
    expect(antes.errores).toEqual([{ campo: "enFecha", mensaje: `La estación rige desde el ${DESDE}` }]);
    await rechazar(422, mal(id, 12, { enFecha: "2026-02-30" }), "cambio-invalido");
  });

  it("REQ-RED-012: rechaza sin motivo, con un texto no admitido, el mismo km y lo que no está, sin guardar nada", async () => {
    const id = await cargar("rechazos", 50);
    for (const sinMotivo of [undefined, "", "   "]) {
      await rechazar(422, mal(id, 40, { motivo: sinMotivo }), "motivo-obligatorio");
    }
    for (const noAdmitido of ["Decía\u0000 40", "Decía 40 \ud800"]) {
      await rechazar(400, mal(id, 40, { motivo: noAdmitido }), "validacion");
    }
    await rechazar(400, mal(id, "40" as unknown as number), "validacion");
    // El pedido de `km-de-estaciones`, que cambia el km desde un día, mandado acá por error.
    await rechazar(422, mal(id, 40, { vigenteDesde: HOY }), "cambio-invalido");
    await rechazar(409, mal(id, 50), "conflicto");
    await rechazar(409, mal(id, 50.0004), "conflicto");
    await rechazar(404, mal("99999999", 40), "no-encontrado");
    await e.escribir(BAJAS, { estacionId: id, motivo });
    await rechazar(404, mal(id, 40), "no-encontrado");
  });

  it("REQ-RED-012: solo el concesionario, con su alcance; lo ajeno y lo que no existe responden lo mismo", async () => {
    const id = await cargar("permisos", 50);
    for (const quien of [
      ...(["cnrt", "operador", "subcontratista", "subcontratistaDeU2"] as const),
      ...(["otraEmpresa", "soloBelgrano", "soloU2", "sinRol"] as const),
    ]) {
      await rechazar(403, mal(id, 40), "prohibido", USUARIOS[quien]);
    }
    await e.rechazar(401, MAL, mal(id, 40), null);
    const sinId = async (estacionId: string) =>
      JSON.stringify(await rechazar(403, mal(estacionId, 40), "prohibido", USUARIOS.soloU2)).replaceAll(
        estacionId,
        "N",
      );
    expect(await sinId(id)).toBe(await sinId("99999999"));
    const suya = await cargar("u2", 50);
    await e.escribir(MAL, mal(suya, 40), USUARIOS.soloU2);
    expect(await kmsDe(suya, [DESDE])).toEqual([40]);
  });
});

describe("lo que el km correcto no puede romper", () => {
  const limite = (ramal: string, km: number, mas: object = {}) => ({
    ...{ ramal, km, tipo: "fin-de-concesion", descripcion: "Fin de la concesión", fuente: "PBCP anexo 1, p. 27" },
    ...{ vigenteDesde: DESDE, ...mas },
  });

  it("REQ-RED-007: no pasa la estación al otro lado de un límite de la concesión", async () => {
    await e.escribir(`${CARGA}/limites`, limite("limite", 100));
    const id = await cargar("limite", 90);
    const r = await rechazar(422, mal(id, 100.001), "cambio-de-extension");
    expect(r.errores).toEqual([{ campo: "km", mensaje: expect.stringContaining("límite de la concesión del km 100") }]);
    await e.escribir(MAL, mal(id, 100));
  });

  it("REQ-RED-007: un límite que empezó después de que ese km dejó de regir no frena", async () => {
    await e.escribir(`${CARGA}/limites`, limite("limite-viejo", 100, { vigenteDesde: DIA }));
    const id = await cargar("limite-viejo", 90);
    await e.escribir(KM, { estacionId: id, km: 80, vigenteDesde: "2026-04-01", motivo });
    await e.escribir(MAL, mal(id, 101, { enFecha: DESDE }));
    expect(await kmsDe(id, [DESDE, "2026-04-01"])).toEqual([101, 80]);
    // El que rige con el límite, sí.
    await rechazar(422, mal(id, 101), "cambio-de-extension");
  });

  it("REQ-RED-012: el km de un patio queda entre sus límites, y con los pasos que dice el error se corrigen los dos", async () => {
    const id = await cargar("patio", 10, patio(9, 11));
    await e.escribir(MAL, mal(id, 10.5));
    const r = await rechazar(422, mal(id, 40), "punto-invalido");
    expect(r.errores).toEqual([{ campo: "km", mensaje: expect.stringContaining(`el ${DESDE} sería el 40`) }]);
    expect(r.detail).toContain(DATOS);
    const limites = (kmInicio: number, kmFin: number) =>
      e.escribir(DATOS, { estacionId: id, caso: "mal-cargado", limitesDePatio: { kmInicio, kmFin }, motivo });
    await limites(9, 41);
    await e.escribir(MAL, mal(id, 40));
    await limites(39, 41);
    for (const fecha of FECHAS) {
      const [punto] = await puntosALaFecha(e.base.db, { fecha, ramal: "patio" });
      expect(punto, fecha).toMatchObject({ km: 40, limitesDePatio: { kmInicio: 39, kmFin: 41 } });
    }
  });

  it("REQ-RED-003: si se corrió un tramo del ramal, el km va con la numeración con que se leyó", async () => {
    const id = await cargar("corre", 50);
    const [tramo] = await filas("select tramo_id::text as id from red_ferroviaria.tramos where ramal = 'corre'");
    await e.escribir(KM, { estacionId: id, km: 150, vigenteDesde: DIA, motivo });
    await e.escribir("/red/correcciones/progresivas", {
      ...{ tramoId: tramo.id, kmDesde: 100, kmHasta: 200, acto: "Nota AC 8/2026", actoFecha: DIA, motivo },
    });
    const numeracion = async (fecha: string) =>
      (await e.leer(`/red/segmentos-de-capa?ramal=corre&fecha=${fecha}`)).numeracion;
    const [antes, ahora] = [await numeracion("2026-04-30"), await numeracion(HOY)];
    expect(antes).not.toBe(ahora);
    await rechazar(409, mal(id, 140), "numeracion-concurrente");
    await rechazar(409, mal(id, 140, { numeracion: antes }), "numeracion-concurrente");
    await rechazar(409, mal(id, 40, { numeracion: ahora, enFecha: DESDE }), "numeracion-concurrente");
    await e.escribir(MAL, mal(id, 140, { numeracion: ahora }));
    await e.escribir(MAL, mal(id, 40, { numeracion: antes, enFecha: DESDE }));
    expect(await kmsDe(id)).toEqual([40, 140, 140, 140]);
  });
});

describe("repetir la carga original", () => {
  const corregirNombre = (id: string, nombre: string) =>
    e.escribir("/red/correcciones/nombres", { de: "estacion", id, nombre, motivo: "Errata" });
  const ESTACIONES = `${CARGA}/estaciones`;

  it("REQ-RED-004: no duplica la estación a la que se le corrigieron el nombre y el km", async () => {
    const original = lote("repite", 90, "Federl");
    const id = (await e.escribir(ESTACIONES, original)).estaciones[0].estacionId;
    await e.escribir(MAL, mal(id, 40));
    // Solo con el km corregido, la frena el nombre.
    await rechazar(409, original, "conflicto", undefined, ESTACIONES);
    await corregirNombre(id, "Federal");
    for (const [nombre, km] of [
      ["Federl", 90],
      ["FEDERL", 90],
      ["Federl", 40],
    ] as const) {
      const { detail } = await rechazar(409, lote("repite", km, nombre), "conflicto", undefined, ESTACIONES);
      expect(detail).toContain(`es la estación ${id}, que ahora se llama Federal por una corrección`);
      expect(detail.includes("está en el km 40")).toBe(km !== 40);
    }
    expect(await puntosALaFecha(e.base.db, { fecha: HOY, ramal: "repite" })).toMatchObject([
      { estacionId: id, nombre: "Federal", km: 40 },
    ]);
    // En un km que nunca tuvo es otra estación.
    await e.escribir(ESTACIONES, lote("repite", 70, "Federl"));
  });

  it("REQ-RED-004: tampoco vuelve si después se dio de baja por mal cargada", async () => {
    const original = lote("repite-baja", 90, "Federl");
    const id = (await e.escribir(ESTACIONES, original)).estaciones[0].estacionId;
    await e.escribir(MAL, mal(id, 40));
    await corregirNombre(id, "Federal");
    await e.escribir(BAJAS, { estacionId: id, motivo });
    const { detail } = await rechazar(409, original, "conflicto", undefined, ESTACIONES);
    expect(detail).toContain("se dio de baja por mal cargada");
    expect(detail).toContain(id);
  });
});

describe("dos pedidos a la vez", () => {
  it("REQ-RED-012: la misma corrección dos veces: entra una y la otra responde 409", async () => {
    const id = await cargar("dos-veces", 90);
    const [una, otra] = await enOrden("urquiza", [
      [MAL, mal(id, 40)],
      [MAL, mal(id, 40)],
    ]);
    expect([una?.statusCode, otra?.statusCode]).toEqual([201, 409]);
    expect(await guardadas(id)).toHaveLength(2);
  });

  it("REQ-RED-004: la baja que espera a una corrección sin confirmar no dice que la estación no existe", async () => {
    const id = await cargar("baja", 90);
    const frena = await e.base.pool.connect();
    let pedidos: ReturnType<Entorno["pedir"]>[] = [];
    try {
      // La corrección queda sin confirmar, con el km ya marcado: espera para agregar su cambio.
      await frena.query("begin");
      await frena.query("lock table red_ferroviaria.cambios in share mode");
      const quienEspera = (de: string) =>
        filas(`select pid from pg_locks where not granted and ${de}
                  and database = (select oid from pg_database where datname = current_database())`);
      const correccion = e.pedir("POST", USUARIOS.concesionario, MAL, mal(id, 40));
      pedidos = [correccion];
      correccion.catch(() => {});
      const enLaTabla = () => quienEspera("relation = 'red_ferroviaria.cambios'::regclass");
      await expect.poll(async () => (await enLaTabla()).length, { timeout: 10_000 }).toBe(1);
      const [{ pid }] = await enLaTabla();
      const baja = e.pedir("POST", USUARIOS.concesionario, BAJAS, { estacionId: id, motivo });
      pedidos.push(baja);
      baja.catch(() => {});
      // La baja espera a la corrección, no a otra cosa.
      const laEsperan = async () =>
        (await filas("select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))", [pid])).length;
      await expect.poll(laEsperan, { timeout: 10_000 }).toBe(1);
      await frena.query("commit");
    } finally {
      frena.release();
    }
    const [corregida, dadaDeBaja] = await Promise.all(pedidos);
    expect(corregida?.statusCode, corregida?.body).toBe(201);
    expect(dadaDeBaja?.statusCode, dadaDeBaja?.body).toBe(201);
    expect(dadaDeBaja?.json()).toMatchObject({ elementoId: id, kmDesde: 40, kmHasta: 40, vigenteDesde: DESDE });
    expect((await e.auditoriaDe(`red-ferroviaria.punto/${id}`)).at(-1)).toMatchObject({
      antes: { km: [{ km: 40, vigenteDesde: DESDE, vigenteHasta: null }] },
    });
    expect(await kmsDe(id)).toEqual([null, null, null, null]);
  });

  it("REQ-RED-004: la corrección que esperaba a la baja responde 404 y no escribe nada", async () => {
    const id = await cargar("baja-antes", 90);
    const respuestas = await enOrden("urquiza", [
      [BAJAS, { estacionId: id, motivo }],
      [MAL, mal(id, 40)],
    ]);
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 404]);
    expect(await guardadas(id)).toEqual([[90, DESDE, null, null, null]]);
  });
});

describe("el Acta de Toma de Posesión", () => {
  const acta = (linea: string, n: number) => ({
    linea,
    fechaDelActa: HOY,
    referenciaDelActa: `Acta de TdP ${linea} N.º ${n}`,
    archivo: { tipo: "application/pdf", contenido: Buffer.from(`%PDF-1.7\nActa ${n}\n%%EOF\n`).toString("base64") },
  });

  it("REQ-RED-022: con una pendiente o una confirmada, 409 y no cambia nada; descartada, se puede", async () => {
    const id = await cargar("b1", 90, {}, "belgrano");
    const { actaId } = await e.escribir(ACTAS, acta("belgrano", 1));
    const pendiente = await rechazar(409, mal(id, 40), "acta-de-tdp-pendiente");
    expect(pendiente.detail).toContain("el km de una estación");
    await e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" });
    await e.escribir(MAL, mal(id, 40));

    const otra = await e.escribir(ACTAS, acta("belgrano", 2));
    await e.escribir(`${ACTAS}/${otra.actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
    const cerrada = await rechazar(409, mal(id, 30), "carga-inicial-cerrada");
    expect(cerrada.detail).toContain(KM);
    // La de otra línea no frena.
    await e.escribir(MAL, mal(await cargar("primer-dia", 92), 42));
    // Lo que dice el error sirve: el km cambia desde un día, y antes se sigue leyendo el de siempre.
    await e.escribir(KM, { estacionId: id, km: 30, vigenteDesde: HOY, motivo });
    expect(await kmsDe(id, [DESDE, HOY])).toEqual([40, 30]);
  });

  it("REQ-RED-022: a la vez que el registro del acta, se ordenan: o entra antes y el acta la ve, o responde 409", async () => {
    const id = await cargar("s1", 90, {}, "san-martin");
    const [corregida, registrada] = await enOrden("san-martin", [
      [MAL, mal(id, 40)],
      [ACTAS, acta("san-martin", 1)],
    ]);
    expect([corregida?.statusCode, registrada?.statusCode]).toEqual([201, 201]);
    await e.escribir(`${ACTAS}/${registrada?.json().actaId}/descarte`, { motivo: "Se registra de nuevo" });

    const [otra, tarde] = await enOrden("san-martin", [
      [ACTAS, acta("san-martin", 2)],
      [MAL, mal(id, 30)],
    ]);
    expect([otra?.statusCode, tarde?.statusCode]).toEqual([201, 409]);
    expect(tarde?.json().codigo).toBe("acta-de-tdp-pendiente");
    expect(await kmsDe(id)).toEqual([40, 40, 40, 40]);
    // La red es la que se registró, con el km corregido: se confirma.
    await e.escribir(`${ACTAS}/${otra?.json().actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
  });
});
