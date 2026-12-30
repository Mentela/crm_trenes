// Las rutas de lo que cambia durante la concesión (T1-422; REQ-RED-005, 006, 014 y 024), atendidas con `crm_app`. Contrato
// 5.4.2, 7.2.10.2, 7.4, 21.1 y 21.2; anexo IV 5.3.3. HOY es 2026-06-15 y los listados rigen desde el 2026-01-01. Cada caso
// usa su ramal de Urquiza; los del Acta de TdP, su propia línea.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pasosNoAutorizadosExpuestos } from "../aplicacion/condicionLegal.ts";
import { candadoDelActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { tramosALaFecha } from "../aplicacion/redALaFecha.ts";
import { ramalesAsignados, responsablesALaFecha } from "../aplicacion/responsables.ts";
import { situacionesDelTramo } from "../aplicacion/situacion.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const SITUACIONES = "/red/cambios/situaciones";
const RESPONSABLES = "/red/cambios/responsables";
const BAJAS = "/red/cambios/bajas-de-responsables";
const EJES = "/red/cambios/ejes";
const ACCIONES = "/red/cambios/acciones-legales-de-pasos-a-nivel";
const ANULACIONES = `${CARGA}/anulaciones-de-responsables`;
const ACTAS = "/red/actas-de-tdp";
const DESDE = "2026-01-01";
const INVERSION = "2026-05-01";
const VISPERA = "2026-04-30";
/** Lo que alguien puede escribir de más en un texto libre: no sale en ningún evento. */
const PERSONA = "Juana Pérez";
const motivo = `Lo pidió ${PERSONA}`;

const UNO: [number, number][] = [[0, 10]];
const RAMALES: Record<string, Record<string, [number, number][]>> = {
  urquiza: {
    ...Object.fromEntries(
      ["u2", "sit", "sit-dos", "sit-a-la-vez", "asig", "plazo", "abierta", "bajas-dos", "anulada", "anula-dos"].map(
        (r) => [r, UNO],
      ),
    ),
    ...Object.fromEntries(
      [
        "ejemplo",
        "ejemplo-carga",
        "entero",
        "sin-medio",
        "vieja",
        "corre-antes",
        "corre-despues",
        "eje",
        "eje-corrido",
      ].map((r) => [r, UNO]),
    ),
    ...{ "tramo-mal": UNO, libre: UNO, paso: UNO, permisos: UNO, evento: UNO },
    seguidos: [
      [0, 10],
      [10, 20],
    ],
    "dos-veces": [[0, 10]],
  },
  belgrano: { b1: UNO },
  "san-martin": { s1: UNO, s2: UNO },
};

const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => {
    const guardado = { huella: huellaSha256(contenido), tamano: contenido.length };
    guardados.set(clave, guardado);
    return { clave, version: "1", ...guardado, retenidoHasta: new Date() };
  },
  leer: async ({ clave }: { clave: string }) => guardados.get(clave),
} as unknown as Almacen;
const guardados = new Map<string, { huella: string; tamano: number }>();

const km = (n: number) => n.toFixed(3).replace(".", ",");
let e: Entorno;
const tramos = new Map<string, string>();
const pasos = new Map<string, string>();
const tramoDe = (ramal: string) => tramos.get(ramal) as string;

beforeAll(async () => {
  e = await crearEntorno({ almacen, actaDeBienes: async () => null });
  for (const [linea, ramales] of Object.entries(RAMALES)) {
    await e.escribir(`${CARGA}/lineas`, { codigo: linea, nombre: linea });
    const filas = Object.entries(ramales).flatMap(([ramal, suyos]) => suyos.map((t) => [ramal, t] as const));
    const contenido = [
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      ...filas.map(([ramal, [a, b]], i) => `21;${i + 1};${ramal};A – B;${km(a)};${km(b)};${km(b - a)};;;en operación`),
      "",
    ].join("\n");
    await e.escribir(`${CARGA}/listados-de-ramales`, importacion(linea, `${linea}.csv`, contenido));
  }
  for (const t of await tramosALaFecha(e.base.db, { fecha: HOY })) {
    if (t.kmDesde === 0) tramos.set(t.ramal, t.tramoId);
  }
  for (const [linea, ramal, pagina] of [
    ["urquiza", "paso", 40],
    ["san-martin", "s1", 41],
  ] as const) {
    const contenido = [
      "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
      `${pagina};1;${ramal};3,000;Ruta 14;Entre Ríos;Vehicular;Público;;;;`,
      "",
    ].join("\n");
    await e.escribir(`${CARGA}/pasos-a-nivel`, importacion(linea, `pan-${linea}.csv`, contenido));
    const [paso] = await pasosANivelALaFecha(e.base.db, { fecha: HOY, ramal });
    pasos.set(ramal, paso?.pasoANivelId as string);
    await e.escribir("/red/correcciones/condicion-legal-de-pasos-a-nivel", {
      ...{ pasoANivelId: paso?.pasoANivelId, caso: "mal-cargado", enFecha: HOY, condicion: "no-autorizado", motivo },
    });
  }
});
afterAll(() => e?.cerrar());

const situacion = (ramal: string, mas: object = {}) => ({
  tramoId: tramoDe(ramal),
  situacion: "clausurado-transitorio",
  causa: `Descalce que denunció ${PERSONA}`,
  acto: "Nota AC 9/2026",
  actoFecha: "2026-06-01",
  motivo,
  ...mas,
});
const asignacion = (ramal: string, kmDesde: number, kmHasta: number, mas: object = {}) => ({
  ramal,
  kmDesde,
  kmHasta,
  funcion: "mantenimiento",
  empresa: "vias-del-litoral",
  tipo: "subcontratista",
  acto: "Contrato 4/2026",
  actoFecha: DESDE,
  autorizacion: { acto: "Resolución del Concedente 9/2025", fecha: "2025-12-01" },
  motivo,
  ...mas,
});
const asignar = async (...datos: Parameters<typeof asignacion>): Promise<string> =>
  (await e.escribir(RESPONSABLES, asignacion(...datos))).responsableId;
const eje = (ramal: string, mas: object = {}) => ({
  ...{ ramal, kmInicial: 0, kmFinal: 10, vigenteDesde: "2026-03-01", motivo },
  vertices: [
    [-58, -31],
    [-58, -31.09],
  ],
  ...mas,
});
const accion = (ramal: string, mas: object = {}) => ({
  pasoANivelId: pasos.get(ramal),
  fecha: "2026-05-10",
  tipo: `Reivindicación contra ${PERSONA}`,
  constancia: `Expediente 1234/2026, ${PERSONA} s/ paso`,
  ...mas,
});
const correr = (ramal: string, [kmDesde, kmHasta]: [number, number], actoFecha = INVERSION) =>
  e.escribir("/red/correcciones/progresivas", {
    ...{ tramoId: tramoDe(ramal), kmDesde, kmHasta, acto: "Nota AC 8/2026", actoFecha, motivo },
  });

/** Quién cubre qué ese día: los km y la empresa. */
const cubren = async (ramal: string, fecha: string) =>
  (await responsablesALaFecha(e.base.db, { ramal, fecha })).map((r) => [r.kmDesde, r.kmHasta, r.empresa]);
const foto = async () => {
  const { rows } = await sql`
    select (select count(*) from red_ferroviaria.cambios) as cambios,
           (select count(*) from red_ferroviaria.situaciones) as situaciones,
           (select jsonb_agg(to_jsonb(r) order by r.id) from red_ferroviaria.responsables r) as responsables,
           (select count(*) from red.ejes) as ejes,
           (select count(*) from red_ferroviaria.acciones_legales_de_pasos) as acciones`.execute(e.base.db);
  return { ...(await e.asentados()), ...(rows[0] as object) };
};
/** Rechaza sin dejar nada escrito. */
async function rechazar(
  estado: number,
  url: string,
  cuerpo: object,
  codigo: string,
  quien: Usuario = USUARIOS.concesionario,
) {
  const antes = await foto();
  const r = await e.rechazar(estado, url, cuerpo, quien);
  expect(r.codigo).toBe(codigo);
  expect(await foto()).toEqual(antes);
  return r;
}
/** Retiene el candado de la línea hasta que los pedidos lo esperan, en orden, y lo suelta. */
async function enOrden(pedidos: [url: string, cuerpo: object][], linea = "urquiza") {
  const enCurso = await e.base.db.transaction().execute(async (trx) => {
    await candadoDelActaDeTdP(linea).execute(trx);
    const respuestas: ReturnType<Entorno["pedir"]>[] = [];
    for (const [url, cuerpo] of pedidos) {
      respuestas.push(e.pedir("POST", USUARIOS.concesionario, url, cuerpo));
      await expect
        .poll(
          async () =>
            (
              await e.base.pool.query(
                `select 1 from pg_locks where locktype = 'advisory' and not granted
                    and database = (select oid from pg_database where datname = current_database())`,
              )
            ).rowCount,
          { timeout: 10_000 },
        )
        .toBe(respuestas.length);
    }
    return { respuestas };
  });
  return Promise.all(enCurso.respuestas);
}
const registrarActa = (linea: string): Promise<{ actaId: string }> =>
  e.escribir(ACTAS, {
    linea,
    fechaDelActa: HOY,
    referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
    archivo: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nActa\n%%EOF\n").toString("base64") },
  });

describe("la situación de un tramo", () => {
  it("REQ-RED-005: cambia con su causa y su acto, sin pisar la anterior, y queda auditada y publicada sin los textos", async () => {
    const tramoId = tramoDe("sit");
    const r = await e.escribir(SITUACIONES, situacion("sit"));
    expect(r).toMatchObject({ tramoId, situacion: "clausurado-transitorio", vigenteDesde: "2026-06-01" });
    expect(r).not.toHaveProperty("cambio");
    expect((await situacionesDelTramo(e.base.db, { tramoId })).map((s) => [s.situacion, s.vigenteHasta])).toEqual([
      ["en-operacion", "2026-06-01"],
      ["clausurado-transitorio", null],
    ]);
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({
      tipo: "red-ferroviaria.situacion-cambiada",
      datos: {
        nueva: { situacion: "clausurado-transitorio", causa: "[reservado]", cambio: { acto: "Nota AC 9/2026" } },
      },
    });
    expect(JSON.stringify(evento)).not.toContain(PERSONA);
    expect((await e.auditoriaDe(`red-ferroviaria.tramo/${tramoId}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "cambiar-situacion",
      antes: { situacion: "en-operacion" },
      despues: { cambio: { fundamento: motivo, retroactivo: true } },
    });
  });

  it("REQ-RED-005: un tramo no operativo vuelve a operar solo con la habilitación de la obra (contrato 7.4)", async () => {
    await e.escribir(SITUACIONES, situacion("sit-dos"));
    const reabre = situacion("sit-dos", { situacion: "en-operacion", actoFecha: "2026-06-10" });
    const { errores } = await rechazar(422, SITUACIONES, reabre, "cambio-invalido");
    expect(errores).toMatchObject([{ campo: "habilitacion" }]);
    const habilitacion = { obra: "OA-2026-004", acto: "Acta de habilitación 4/2026", fecha: "2026-06-09" };
    expect(await e.escribir(SITUACIONES, { ...reabre, habilitacion })).toMatchObject({ habilitacion });
  });

  it("REQ-RED-005: sin causa o sin acto, 400; sin motivo, a futuro o desde antes de la que rige, 422; repetida, 409", async () => {
    for (const falta of ["causa", "acto", "actoFecha"]) {
      await rechazar(400, SITUACIONES, situacion("libre", { [falta]: undefined }), "validacion");
    }
    await rechazar(422, SITUACIONES, situacion("libre", { motivo: " " }), "motivo-obligatorio");
    await rechazar(422, SITUACIONES, situacion("libre", { vigenteDesde: "2026-06-16" }), "cambio-invalido");
    await rechazar(422, SITUACIONES, situacion("libre", { vigenteDesde: "2025-12-31" }), "cambio-invalido");
    await rechazar(422, SITUACIONES, situacion("libre", { vigenteDesde: DESDE }), "cambio-invalido");
    await e.escribir(SITUACIONES, situacion("libre"));
    await rechazar(409, SITUACIONES, situacion("libre"), "conflicto");
  });

  it("REQ-RED-005: dos cambios a la vez del mismo tramo se ordenan y el segundo ve al primero", async () => {
    const [primero, segundo] = await enOrden([
      [SITUACIONES, situacion("sit-a-la-vez", { actoFecha: "2026-06-02" })],
      [SITUACIONES, situacion("sit-a-la-vez", { situacion: "a-la-demanda", actoFecha: "2026-06-05" })],
    ]);
    // Con la clausura ya puesta, el segundo pide la habilitación de la obra.
    expect([primero?.statusCode, segundo?.statusCode]).toEqual([201, 422]);
    expect(segundo?.json().errores).toMatchObject([{ campo: "habilitacion" }]);
  });
});

describe("asignar un responsable", () => {
  it("REQ-RED-006: con su instrumento y a plazo fijo; a un subcontratista, con la autorización del Concedente", async () => {
    const sin = await rechazar(422, RESPONSABLES, asignacion("asig", 0, 5, { autorizacion: null }), "cambio-invalido");
    expect(sin.errores).toMatchObject([{ campo: "autorizacion" }]);
    const tarde = { acto: "Resolución 1/2026", fecha: "2026-02-01" };
    await rechazar(422, RESPONSABLES, asignacion("asig", 0, 5, { autorizacion: tarde }), "cambio-invalido");
    await rechazar(422, RESPONSABLES, asignacion("asig", 0, 5, { motivo: undefined }), "motivo-obligatorio");
    await rechazar(422, RESPONSABLES, asignacion("asig", 0, 5, { vigenteDesde: "2026-06-16" }), "cambio-invalido");
    await rechazar(422, RESPONSABLES, asignacion("asig", 5, 12), "responsable-fuera-de-la-concesion");

    const r = await e.escribir(RESPONSABLES, asignacion("asig", 0, 5, { vigenteHasta: "2027-01-01" }));
    expect(r).toMatchObject({
      kmDesde: 0,
      kmHasta: 5,
      vigenteHasta: "2027-01-01",
      instrumento: { acto: "Contrato 4/2026" },
    });
    await rechazar(409, RESPONSABLES, asignacion("asig", 4, 6), "responsable-superpuesto");
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({
      tipo: "red-ferroviaria.responsable-asignado",
      datos: { responsableId: r.responsableId },
    });
    expect(JSON.stringify(evento)).not.toContain(PERSONA);
    expect(await e.auditoriaDe(`red-ferroviaria.responsable/${r.responsableId}`)).toMatchObject([
      { accion: "asignar-responsable", despues: { cambio: { fundamento: motivo } } },
    ]);
  });

  it.each([
    ["por la ruta nueva", RESPONSABLES, "ejemplo"],
    ["en la carga inicial", `${CARGA}/responsables`, "ejemplo-carga"],
  ])(
    "REQ-RED-006: %s, desde antes de un corrimiento con el que pasa a otra vía se rechaza, y las dos que dice el mensaje se cargan",
    async (_que, url, ramal) => {
      await correr(ramal, [10, 0]);
      const { motivo: fundamento, ...deLaCarga } = asignacion(ramal, 0, 7, { vigenteDesde: VISPERA });
      const pedido = url === RESPONSABLES ? { ...deLaCarga, motivo } : { ...deLaCarga, fundamento };
      const { detail } = await rechazar(422, url, pedido, "responsable-cambia-de-via");
      expect(detail).toContain(`El ${INVERSION} se corrió un tramo`);
      expect(detail).toContain("en dos asignaciones, una hasta ese día y otra desde ahí");

      const dichas = [
        ...detail.matchAll(/km (\S+) a (\S+) con `vigenteDesde` ([\d-]+)(?: y `vigenteHasta` ([\d-]+))?/g),
      ].map(([, a, b, vigenteDesde, vigenteHasta]) => ({
        kmDesde: Number(a.replace(",", ".")),
        kmHasta: Number(b.replace(",", ".")),
        vigenteDesde,
        ...(vigenteHasta && { vigenteHasta }),
      }));
      expect(dichas).toEqual([
        { kmDesde: 0, kmHasta: 7, vigenteDesde: VISPERA, vigenteHasta: INVERSION },
        { kmDesde: 10, kmHasta: 3, vigenteDesde: INVERSION },
      ]);
      for (const una of dichas) await e.escribir(url, { ...pedido, ...una });
      expect(await cubren(ramal, VISPERA)).toEqual([[0, 7, "vias-del-litoral"]]);
      expect(await cubren(ramal, INVERSION)).toEqual([[10, 3, "vias-del-litoral"]]);
    },
  );

  it("REQ-RED-006: si el corrimiento no le cambia la vía, o no está en el medio, entra como antes", async () => {
    await correr("entero", [10, 0]);
    await asignar("entero", 0, 10);
    await correr("sin-medio", [10, 0]);
    await asignar("sin-medio", 0, 7, { vigenteHasta: INVERSION });
    await asignar("sin-medio", 0, 7, { vigenteDesde: INVERSION });
    await asignar("sin-medio", 3, 7, { funcion: "circulacion" });
  });

  it("REQ-RED-006: con dos tramos o dos corrimientos, el mensaje dice todas las asignaciones, y se cargan", async () => {
    const cargarLasDichas = async (pedido: ReturnType<typeof asignacion>) => {
      const { detail } = await rechazar(422, RESPONSABLES, pedido, "responsable-cambia-de-via");
      const dichas = [
        ...detail.matchAll(/km (\S+) a (\S+) con `vigenteDesde` ([\d-]+)(?: y `vigenteHasta` ([\d-]+))?/g),
      ].map(([, a, b, desde, hasta]) => ({
        ...{ kmDesde: Number(a.replace(",", ".")), kmHasta: Number(b.replace(",", ".")), vigenteDesde: desde },
        ...(hasta && { vigenteHasta: hasta }),
      }));
      for (const una of dichas) await e.escribir(RESPONSABLES, { ...pedido, ...una });
      return dichas.length;
    };
    await correr("seguidos", [10, 0]);
    // Del 5 al 15: del primer tramo cambia de punta, y del segundo sigue igual.
    expect(await cargarLasDichas(asignacion("seguidos", 5, 15))).toBe(3);
    expect(await cubren("seguidos", VISPERA)).toEqual([
      [5, 10, "vias-del-litoral"],
      [10, 15, "vias-del-litoral"],
    ]);
    expect(await cubren("seguidos", HOY)).toEqual([
      [5, 0, "vias-del-litoral"],
      [10, 15, "vias-del-litoral"],
    ]);

    await correr("dos-veces", [10, 0], "2026-03-01");
    await correr("dos-veces", [0, 10], INVERSION);
    expect(await cargarLasDichas(asignacion("dos-veces", 2, 7))).toBe(3);
    const cubiertos = await Promise.all(["2026-02-28", VISPERA, HOY].map((fecha) => cubren("dos-veces", fecha)));
    expect(cubiertos.map(([una]) => una)).toEqual([
      [2, 7, "vias-del-litoral"],
      [8, 3, "vias-del-litoral"],
      [2, 7, "vias-del-litoral"],
    ]);
  });

  it("REQ-RED-003: con km leídos en otras progresivas da 409, antes que decir en qué km va; en orden con quien corre el tramo", async () => {
    await correr("vieja", [10, 0]);
    const de = async (fecha: string) =>
      (await e.leer(`/red/segmentos-de-capa?ramal=vieja&fecha=${fecha}`)).numeracion as string;
    const pedido = asignacion("vieja", 0, 7, { vigenteDesde: VISPERA });
    for (const numeracion of [undefined, await de(HOY)]) {
      const r = await rechazar(409, RESPONSABLES, { ...pedido, numeracion }, "numeracion-concurrente");
      expect(r.detail).toContain(`fecha=${VISPERA}`);
    }
    await rechazar(422, RESPONSABLES, { ...pedido, numeracion: await de(VISPERA) }, "responsable-cambia-de-via");

    const corre = (ramal: string): [string, object] => [
      "/red/correcciones/progresivas",
      { ...{ tramoId: tramoDe(ramal), kmDesde: 10, kmHasta: 0, acto: "Nota 8", actoFecha: INVERSION, motivo } },
    ];
    const asigna = (ramal: string): [string, object] => [
      RESPONSABLES,
      asignacion(ramal, 0, 7, { vigenteDesde: INVERSION }),
    ];
    const estados = async (...pedidos: [string, object][]) => (await enOrden(pedidos)).map((r) => r.statusCode);
    expect(await estados(corre("corre-antes"), asigna("corre-antes"))).toEqual([201, 409]);
    expect(await estados(asigna("corre-despues"), corre("corre-despues"))).toEqual([201, 409]);
    expect(await cubren("corre-antes", HOY)).toEqual([]);
  });
});

describe("terminar una asignación", () => {
  it("REQ-RED-006: una abierta termina desde el día pedido, y los km vuelven al concesionario", async () => {
    const responsableId = await asignar("abierta", 0, 10);
    const baja = { responsableId, vigenteDesde: "2026-06-10", motivo };
    await rechazar(422, BAJAS, { ...baja, motivo: undefined }, "motivo-obligatorio");
    await rechazar(422, BAJAS, { ...baja, vigenteDesde: "2026-06-16" }, "cambio-invalido");
    await rechazar(422, BAJAS, { ...baja, vigenteDesde: DESDE }, "cambio-invalido");
    expect(await e.escribir(BAJAS, baja)).toMatchObject({
      responsableId,
      vigenteHasta: "2026-06-10",
      finAnterior: null,
    });
    const quien = (fecha: string) => ramalesAsignados(e.base.db, { empresa: "vias-del-litoral", fecha });
    expect((await quien("2026-06-09")).map((r) => r.ramal)).toContain("abierta");
    expect((await quien("2026-06-10")).map((r) => r.ramal)).not.toContain("abierta");
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({ tipo: "red-ferroviaria.responsable-dado-de-baja", datos: { responsableId } });
    expect(JSON.stringify(evento)).not.toContain(PERSONA);
  });

  it("REQ-RED-006: una a plazo fijo adelanta su fin, y el que tenía queda; alargarla se rechaza", async () => {
    const responsableId = await asignar("plazo", 0, 7, { vigenteHasta: "2026-12-31" });
    const el = (vigenteDesde: string) => ({ responsableId, vigenteDesde, motivo });
    expect(await e.escribir(BAJAS, el("2026-06-10"))).toMatchObject({
      ...{ vigenteHasta: "2026-06-10", finAnterior: "2026-12-31" },
    });
    for (const dia of ["2026-06-10", "2026-06-12"]) {
      const { detail } = await rechazar(422, BAJAS, el(dia), "cambio-invalido");
      expect(detail).toContain("solo puede adelantarla");
    }
    // Otra vez para antes: el tramo se corre desde ese día sin esperar a que venza (T1-434).
    await e.escribir(BAJAS, el(INVERSION));
    await correr("plazo", [10, 0]);
    const { rows } = await sql`
      select f.fin_anterior::text as antes, f.fin::text as fin, c.fundamento, c.autor
        from red_ferroviaria.fines_adelantados_de_responsables f
        join red_ferroviaria.cambios c on c.id = f.cambio_id
       where f.responsable_id = ${responsableId}::bigint order by f.id`.execute(e.base.db);
    const [fundamento, autor] = [motivo, "usuario:u-concesionario"];
    expect(rows).toEqual([
      { antes: "2026-12-31", fin: "2026-06-10", fundamento, autor },
      { antes: "2026-06-10", fin: INVERSION, fundamento, autor },
    ]);
    expect((await e.auditoriaDe(`red-ferroviaria.responsable/${responsableId}`)).slice(1)).toMatchObject([
      { accion: "dar-de-baja-responsable", antes: { vigenteHasta: "2026-12-31" }, despues: { baja: { fundamento } } },
      {
        accion: "dar-de-baja-responsable",
        antes: { vigenteHasta: "2026-06-10" },
        despues: { vigenteHasta: INVERSION },
      },
    ]);
  });

  it("REQ-RED-006: dos bajas a la vez se ordenan: la segunda no alarga la primera", async () => {
    const responsableId = await asignar("bajas-dos", 0, 10);
    const el = (vigenteDesde: string): [string, object] => [BAJAS, { responsableId, vigenteDesde, motivo }];
    const respuestas = await enOrden([el("2026-06-05"), el("2026-06-10")]);
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 422]);
    expect([await cubren("bajas-dos", "2026-06-04"), await cubren("bajas-dos", "2026-06-05")]).toEqual([
      [[0, 10, "vias-del-litoral"]],
      [],
    ]);
  });
});

describe("anular una asignación cargada por error", () => {
  it("REQ-RED-006: no se borra y deja de contar a toda fecha, también para lo que ve un subcontratista; sus km quedan libres", async () => {
    const responsableId = await asignar("anulada", 0, 7, { empresa: "cargada-mal" });
    const ve = async (fecha: string) => (await ramalesAsignados(e.base.db, { empresa: "cargada-mal", fecha })).length;
    expect([await ve(DESDE), await ve(HOY)]).toEqual([1, 1]);
    await rechazar(422, ANULACIONES, { responsableId }, "motivo-obligatorio");
    const r = await e.escribir(ANULACIONES, { responsableId, motivo });
    expect(r).toMatchObject({ responsableId, empresa: "cargada-mal", kmDesde: 0, kmHasta: 7 });
    expect([await ve(DESDE), await ve(HOY)]).toEqual([0, 0]);
    expect([await cubren("anulada", DESDE), await cubren("anulada", HOY)]).toEqual([[], []]);
    const ficha = await e.leer(`/red/ficha?ramal=anulada&km=3&fecha=${HOY}`);
    expect(ficha.responsables.mantenimiento).toMatchObject({ porDefecto: true });

    const { rows } = await sql<{ empresa: string }>`
      select empresa from red_ferroviaria.responsables where id = ${responsableId}::bigint`.execute(e.base.db);
    expect(rows).toEqual([{ empresa: "cargada-mal" }]);
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({
      tipo: "red-ferroviaria.responsable-anulado",
      datos: { responsableId, linea: "urquiza", ramal: "anulada", vigenteDesde: DESDE, vigenteHasta: null },
    });
    expect(JSON.stringify(evento)).not.toContain(PERSONA);
    expect((await e.auditoriaDe(`red-ferroviaria.responsable/${responsableId}`)).at(-1)).toMatchObject({
      ...{
        accion: "anular-responsable",
        antes: { empresa: "cargada-mal" },
        despues: { anulacion: { fundamento: motivo } },
      },
    });
    // Quien confirma el acta la ve entre lo que se sacó.
    const { elementos } = await e.leer("/red/bajas-y-correcciones?linea=urquiza");
    expect(elementos[0]).toMatchObject({
      que: "baja",
      tipo: "responsable",
      id: responsableId,
      ramal: "anulada",
      motivo,
    });

    await rechazar(409, ANULACIONES, { responsableId, motivo }, "conflicto");
    await rechazar(404, BAJAS, { responsableId, vigenteDesde: HOY, motivo }, "no-encontrado");
    // El tramo se puede correr y los km, asignar de nuevo.
    await correr("anulada", [10, 0]);
    await asignar("anulada", 3, 10, { vigenteDesde: INVERSION });
  });

  it("REQ-RED-006: a la vez que su baja, o dos veces: la que llega segunda se rechaza", async () => {
    const [una, otra] = [await asignar("anula-dos", 0, 5), await asignar("anula-dos", 5, 10)];
    const anula = (responsableId: string): [string, object] => [ANULACIONES, { responsableId, motivo }];
    const estados = async (...pedidos: [string, object][]) => (await enOrden(pedidos)).map((r) => r.statusCode);
    expect(await estados(anula(una), [BAJAS, { responsableId: una, vigenteDesde: HOY, motivo }])).toEqual([201, 404]);
    expect(await estados(anula(otra), anula(otra))).toEqual([201, 409]);
  });
});

describe("el eje de un ramal", () => {
  it("REQ-RED-024: uno nuevo rige desde su fecha y el anterior queda con su fin; desde antes, 409", async () => {
    await e.escribir(EJES, eje("eje"));
    const r = await e.escribir(EJES, eje("eje", { vigenteDesde: "2026-06-01" }));
    expect(r).toMatchObject({ ramal: "eje", kmInicial: 0, kmFinal: 10, vigenteDesde: "2026-06-01" });
    const { rows } = await sql`
      select vigente_desde::text as desde, vigente_hasta::text as hasta from red.ejes
       where ramal = 'eje' order by 1`.execute(e.base.db);
    expect(rows).toEqual([
      { desde: "2026-03-01", hasta: "2026-06-01" },
      { desde: "2026-06-01", hasta: null },
    ]);
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({
      tipo: "red-ferroviaria.eje-registrado",
      datos: { cambio: { fundamento: "[reservado]" } },
    });
    expect((await e.auditoriaDe("red-ferroviaria.eje/eje")).at(-1)).toMatchObject({
      ...{ accion: "registrar-eje", despues: { cambio: { fundamento: motivo } } },
    });
    await rechazar(409, EJES, eje("eje", { vigenteDesde: "2026-05-01" }), "vigencia-superpuesta");
    await rechazar(422, EJES, eje("eje", { vigenteDesde: "2026-06-16" }), "cambio-invalido");
    await rechazar(422, EJES, eje("eje", { vigenteDesde: HOY, motivo: "" }), "motivo-obligatorio");
  });

  it("REQ-RED-024: con km leídos antes de correr el tramo da 409, y con los de su fecha se guarda", async () => {
    await correr("eje-corrido", [10, 0]);
    const nuevo = eje("eje-corrido", { vigenteDesde: INVERSION });
    for (const numeracion of [undefined, "0"]) {
      const r = await rechazar(409, EJES, { ...nuevo, numeracion }, "numeracion-concurrente");
      expect(r.detail).toContain(`fecha=${INVERSION}`);
    }
    await e.escribir(EJES, nuevo);
  });
});

describe("la acción legal por un paso a nivel", () => {
  it("REQ-RED-014: lo saca de los expuestos desde su fecha, y sus textos no salen del módulo", async () => {
    const pasoANivelId = pasos.get("paso") as string;
    const expuesto = async (fecha: string) =>
      (await pasosNoAutorizadosExpuestos(e.base.db, { fecha, linea: "urquiza" })).map((p) => p.pasoANivelId);
    expect(await expuesto(HOY)).toEqual([pasoANivelId]);
    const r = await e.escribir(ACCIONES, accion("paso"));
    expect(r).toEqual({ accionId: expect.stringMatching(/^\d+$/), pasoANivelId, fecha: "2026-05-10" });
    expect([await expuesto("2026-05-09"), await expuesto("2026-05-10"), await expuesto(HOY)]).toEqual([
      [pasoANivelId],
      [],
      [],
    ]);
    const evento = await e.ultimoEvento();
    expect(evento).toMatchObject({ tipo: "red-ferroviaria.accion-legal-de-paso-registrada", datos: { ...r } });
    const auditada = (await e.auditoriaDe(`red-ferroviaria.paso-a-nivel/${pasoANivelId}`)).at(-1);
    expect(auditada).toMatchObject({ despues: { tipo: "[reservado]", constancia: "[reservado]" } });
    expect(JSON.stringify([evento, auditada])).not.toContain(PERSONA);

    // La misma, dos veces a la vez o después: una sola. Otra del mismo día, sí.
    await rechazar(409, ACCIONES, accion("paso"), "conflicto");
    const otra = accion("paso", { constancia: "Expediente 9/2026" });
    const respuestas = await enOrden([
      [ACCIONES, otra],
      [ACCIONES, otra],
    ]);
    expect(respuestas.map((x) => x.statusCode)).toEqual([201, 409]);
  });

  it("REQ-RED-014: sin fecha, tipo o constancia, o con un texto de más de su tope, 400; a futuro, 422", async () => {
    for (const falta of ["fecha", "tipo", "constancia"]) {
      await rechazar(400, ACCIONES, accion("paso", { [falta]: undefined }), "validacion");
    }
    await rechazar(400, ACCIONES, accion("paso", { tipo: "x".repeat(201) }), "validacion");
    await rechazar(400, ACCIONES, accion("paso", { constancia: "x".repeat(501) }), "validacion");
    await rechazar(422, ACCIONES, accion("paso", { constancia: "  " }), "paso-a-nivel-invalido");
    await rechazar(422, ACCIONES, accion("paso", { fecha: "2026-06-16" }), "paso-a-nivel-invalido");
  });
});

describe("quién escribe", () => {
  /** Cada ruta con un pedido que valdría, y cómo se nombra lo que no existe. */
  const pedidos = async (): Promise<[url: string, cuerpo: object, campo: string, inexistente: string][]> => {
    const responsableId = await asignar("permisos", 0, 10, { funcion: "circulacion" });
    return [
      [SITUACIONES, situacion("permisos"), "tramoId", "999999"],
      [RESPONSABLES, asignacion("permisos", 0, 10), "ramal", "no-existe"],
      [BAJAS, { responsableId, vigenteDesde: HOY, motivo }, "responsableId", "999999"],
      [ANULACIONES, { responsableId, motivo }, "responsableId", "999999"],
      [EJES, eje("permisos"), "ramal", "no-existe"],
      [ACCIONES, accion("paso", { fecha: "2026-06-14" }), "pasoANivelId", "999999"],
    ];
  };

  it("REQ-RED-006: solo el concesionario, con su alcance; con uno restringido, lo ajeno y lo que no existe responden igual", async () => {
    for (const [url, cuerpo, campo, inexistente] of await pedidos()) {
      expect((await e.pedir("POST", null, url, cuerpo)).statusCode, url).toBe(401);
      const { otraEmpresa, subcontratista, operador, cnrt, sinRol, soloU2, soloBelgrano } = USUARIOS;
      for (const quien of [otraEmpresa, subcontratista, operador, cnrt, sinRol]) {
        await rechazar(403, url, cuerpo, "prohibido", quien);
      }
      const id = (cuerpo as Record<string, string>)[campo] as string;
      const soloLineas: Usuario = {
        ...soloBelgrano,
        alcance: { ...soloBelgrano.alcance, ramales: SIN_RESTRICCION },
      };
      for (const quien of [soloU2, soloBelgrano, soloLineas]) {
        const ajeno = await rechazar(403, url, cuerpo, "prohibido", quien);
        const nada = await rechazar(403, url, { ...cuerpo, [campo]: inexistente }, "prohibido", quien);
        expect(JSON.stringify(nada).replaceAll(inexistente, id), url).toBe(JSON.stringify(ajeno));
      }
      await rechazar(404, url, { ...cuerpo, [campo]: inexistente }, "no-encontrado");
    }
  });

  it("REQ-RED-006: con alcance sobre un solo ramal escribe en ese ramal", async () => {
    const { responsableId } = await e.escribir(RESPONSABLES, asignacion("u2", 0, 10), USUARIOS.soloU2);
    await e.escribir(BAJAS, { responsableId, vigenteDesde: HOY, motivo }, USUARIOS.soloU2);
    await e.escribir(ANULACIONES, { responsableId, motivo }, USUARIOS.soloU2);
    await e.escribir(SITUACIONES, situacion("u2"), USUARIOS.soloU2);
    await e.escribir(EJES, eje("u2"), USUARIOS.soloU2);
  });
});

describe("sacar un tramo mal cargado con una asignación encima (T1-420)", () => {
  it("REQ-RED-006: el 409 manda a anular la asignación, por una ruta que existe, y con eso el tramo sale", async () => {
    const TRAMOS = `${CARGA}/bajas-de-tramos`;
    const tramoId = tramoDe("tramo-mal");
    const responsableId = await asignar("tramo-mal", 0, 10);
    const sola = await rechazar(409, TRAMOS, { tramoId, motivo }, "tramo-con-elementos-encima");
    expect(sola.errores).toEqual([expect.objectContaining({ campo: `responsables/${responsableId}` })]);
    expect(sola.detail).toContain(ANULACIONES);
    expect(sola.detail).not.toContain("bajas-de-*");
    expect(e.app.hasRoute({ method: "POST", url: ANULACIONES })).toBe(true);
    // Con otra cosa encima, dice cómo sale cada una.
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      ...{ linea: "urquiza", estaciones: [estacion("Parada 4", 4, "tramo-mal")] },
    });
    const { detail } = await rechazar(409, TRAMOS, { tramoId, motivo }, "tramo-con-elementos-encima");
    for (const como of [ANULACIONES, "bajas-de-*"]) expect(detail).toContain(como);
    await e.escribir(`${CARGA}/bajas-de-estaciones`, { estacionId: estaciones[0].estacionId, motivo });
    await e.escribir(ANULACIONES, { responsableId, motivo });
    await e.escribir(TRAMOS, { tramoId, motivo });
  });
});

describe("el Acta de Toma de Posesión", () => {
  it("REQ-RED-022: con una pendiente, anular da 409; lo demás entra, y si cambia la red de ese día la confirmación da 409", async () => {
    const [una, otra] = [await asignar("b1", 0, 5, { vigenteHasta: "2027-01-01" }), await asignar("b1", 5, 10)];
    const { actaId } = await registrarActa("belgrano");
    await rechazar(409, ANULACIONES, { responsableId: otra, motivo }, "acta-de-tdp-pendiente");
    await e.escribir(BAJAS, { responsableId: una, vigenteDesde: "2026-06-10", motivo });
    const confirmar = `${ACTAS}/${actaId}/confirmacion`;
    expect((await e.rechazar(409, confirmar, {}, USUARIOS.otroConcesionario)).codigo).toBe("red-cambiada");
    // Descartada, se puede anular.
    await e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" });
    await e.escribir(ANULACIONES, { responsableId: otra, motivo });
  });

  it("REQ-RED-022: con el acta confirmada, los cambios valen y no tocan la extensión ni lo congelado; anular da 409", async () => {
    const responsableId = await asignar("s1", 0, 5, { vigenteHasta: "2027-01-01" });
    const { actaId } = await registrarActa("san-martin");
    await e.escribir(`${ACTAS}/${actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
    const congelado = async () => {
      const { rows } = await sql`
        select (select jsonb_agg(to_jsonb(i)) from red_ferroviaria.inventarios_de_inicio i) as inventario,
               (select jsonb_agg(to_jsonb(t) order by t.id) from red_ferroviaria.tramos t) as tramos,
               (select jsonb_agg(to_jsonb(l) order by l.id) from red_ferroviaria.limites l) as limites`.execute(
        e.base.db,
      );
      return rows[0] as { inventario: unknown[] };
    };
    const antes = await congelado();
    expect(antes.inventario).toHaveLength(1);

    await rechazar(409, ANULACIONES, { responsableId, motivo }, "carga-inicial-cerrada");
    await rechazar(
      409,
      `${CARGA}/responsables`,
      { ...asignacion("s2", 0, 5), motivo: undefined },
      "carga-inicial-cerrada",
    );
    // T1-420: lo que después del acta se registra por otra ruta la nombra, y esa ruta existe; lo demás pide el acto.
    for (const [ruta, cuerpo, despues] of [
      ["situaciones", situacion("s1", { actoFecha: HOY }), SITUACIONES],
      ["responsables", asignacion("s2", 0, 5), RESPONSABLES],
      ["ejes", eje("s1"), EJES],
      ["anulaciones-de-responsables", { responsableId, motivo }, BAJAS],
    ] as const) {
      const { motivo: elMotivo, ...sinMotivo } = cuerpo as { motivo?: string };
      const pedido = ruta === "anulaciones-de-responsables" ? { ...sinMotivo, motivo: elMotivo } : sinMotivo;
      const { detail } = await rechazar(409, `${CARGA}/${ruta}`, pedido, "carga-inicial-cerrada");
      expect(detail, ruta).toContain(`\`${despues}\``);
      expect(detail, ruta).not.toContain("acto del Concedente");
      expect(e.app.hasRoute({ method: "POST", url: despues }), despues).toBe(true);
    }
    const ramalNuevo = { id: "s9", linea: "san-martin", nombre: "S9" };
    expect((await rechazar(409, `${CARGA}/ramales`, ramalNuevo, "carga-inicial-cerrada")).detail).toContain(
      "acto del Concedente",
    );
    await e.escribir(SITUACIONES, situacion("s1", { actoFecha: HOY }));
    await e.escribir(BAJAS, { responsableId, vigenteDesde: "2026-06-10", motivo });
    await e.escribir(RESPONSABLES, asignacion("s1", 0, 10, { vigenteDesde: "2026-06-10" }));
    await e.escribir(EJES, eje("s1"));
    await e.escribir(ACCIONES, accion("s1"));
    expect(await congelado()).toEqual(antes);
  });
});
