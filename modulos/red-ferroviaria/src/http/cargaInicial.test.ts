// Carga inicial de la red por HTTP (T1-379), desde una base recién migrada y con el rol `crm_app`: línea, límites,
// listados, estaciones, eje, situación y responsables; quién puede (el concesionario, con su alcance) y hasta cuándo
// (el Acta de TdP de la línea; contrato 5.4.2). Los casos van en orden: cada uno parte de lo que cargó el anterior.
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import {
  ANEXO_2_DE_URQUIZA,
  crearEntorno,
  type Entorno,
  estacion,
  HOY,
  OBRAS_DE_URQUIZA,
  PASOS_DE_URQUIZA,
  RAMALES_DE_BELGRANO,
  RAMALES_DE_URQUIZA,
  USUARIOS,
} from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const LIMITE = {
  ramal: "uc",
  km: 598.199,
  tipo: "fin-de-concesion",
  fuente: "Circular 5, C62",
  vigenteDesde: "2026-01-01",
};
const EJE = {
  ramal: "u2",
  vertices: [
    [-58, -31.2],
    [-58, -31.3],
    [-58, -31.36],
  ],
  kmInicial: 3.35,
  kmFinal: 22.028,
  vigenteDesde: "2026-01-01",
  fundamento: "Relevamiento GPS",
};
const RESPONSABLE = {
  ramal: "uc",
  kmDesde: 231,
  kmHasta: 300,
  funcion: "mantenimiento",
  empresa: "vias-sa",
  tipo: "subcontratista",
  fundamento: "Lo que rige al cargar la red",
  acto: "Subcontrato 4/2026",
  actoFecha: "2026-01-02",
  vigenteDesde: "2026-02-01",
  autorizacion: { acto: "Nota AC 9/2026", fecha: "2026-01-20" },
};

let e: Entorno;
let tramoDeUc: string;
beforeAll(async () => {
  e = await crearEntorno();
});
afterAll(() => e?.cerrar());

/** Lo que cada ruta carga y para qué línea o ramal, para probar el permiso en todas. */
const cuerpos = (): [ruta: string, cuerpo: object][] => [
  ["lineas", { codigo: "urquiza", nombre: "Urquiza" }],
  ["ramales", { id: "uc", linea: "urquiza", nombre: "Ramal UC" }],
  ["limites", LIMITE],
  ["listados-de-ramales", RAMALES_DE_URQUIZA],
  ["estaciones", { linea: "urquiza", estaciones: [estacion("Yuquerí", 236)] }],
  ["coordenadas-de-estaciones", ANEXO_2_DE_URQUIZA],
  ["pasos-a-nivel", PASOS_DE_URQUIZA],
  ["obras-de-arte", OBRAS_DE_URQUIZA],
  ["ejes", { ...EJE, ramal: "uc" }],
  [
    "situaciones",
    {
      tramoId: tramoDeUc,
      situacion: "sin-circulacion",
      causa: "Convenio",
      acto: "Convenio 1",
      actoFecha: "2026-02-01",
    },
  ],
  ["responsables", RESPONSABLE],
];

describe("la carga inicial desde una base recién migrada", () => {
  it("REQ-RED-001: da de alta la línea, 409 al repetirla y 422 si no es de la concesión", async () => {
    const cuerpo = { codigo: "urquiza", nombre: "Urquiza" };
    expect(await e.escribir(`${CARGA}/lineas`, cuerpo)).toEqual(cuerpo);
    expect(await e.auditoriaDe("red.linea/urquiza")).toEqual([
      { actor: "usuario:u-concesionario", accion: "crear", antes: null, despues: cuerpo },
    ]);
    expect(await e.ultimoEvento()).toMatchObject({ tipo: "red-ferroviaria.linea-registrada", datos: cuerpo });
    await e.rechazar(409, `${CARGA}/lineas`, cuerpo);
    expect(await e.rechazar(422, `${CARGA}/lineas`, { codigo: "roca", nombre: "Roca" })).toMatchObject({
      errores: [{ campo: "codigo" }],
    });
    await e.escribir(`${CARGA}/lineas`, { codigo: "belgrano", nombre: "Belgrano" });
  });

  it("REQ-RED-007: el ramal y su límite entran antes que el listado; 409 al repetirlos", async () => {
    const ramal = { id: "uc", linea: "urquiza", nombre: "Ramal UC" };
    expect(await e.escribir(`${CARGA}/ramales`, ramal)).toEqual(ramal);
    await e.rechazar(409, `${CARGA}/ramales`, ramal);
    await e.rechazar(404, `${CARGA}/ramales`, { ...ramal, id: "sm", linea: "san-martin" });
    expect(await e.escribir(`${CARGA}/limites`, LIMITE)).toMatchObject({ linea: "urquiza", ramal: "uc", km: 598.199 });
    await e.rechazar(409, `${CARGA}/limites`, LIMITE);
    await e.rechazar(404, `${CARGA}/limites`, { ...LIMITE, ramal: "zz" });
  });

  it("REQ-RED-004: el listado de ramales carga los tramos; repetirlo da el mismo informe y no duplica", async () => {
    const primera = await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
    expect(primera).toMatchObject({ nuevos: 3, informe: { filas: { leidas: 3, cargadas: 3, rechazadas: 0 } } });
    const segunda = await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
    expect(segunda).toMatchObject({ nuevos: 0, huella: primera.huella, informe: primera.informe });
    const { tramos } = await e.leer("/red/tramos?fecha=2026-02-01&linea=urquiza");
    expect(tramos).toHaveLength(3);
    tramoDeUc = tramos.find((t: { kmDesde: number }) => t.kmDesde === 231).tramoId;
    const registrado = await e.leer(`/red/importaciones/${primera.importacionId}`);
    expect(registrado.informe).toEqual(primera.informe);
    await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_BELGRANO);
  });

  it("REQ-RED-012: las estaciones entran por lote: todas o ninguna, y 409 al repetir", async () => {
    const lote = {
      linea: "urquiza",
      estaciones: [
        estacion("Concordia", 231),
        estacion("Federral", 350),
        estacion("Patio Garupá", 580, "uc", { tipo: "patio", limitesDePatio: { kmInicio: 579, kmFin: 581 } }),
        estacion("Salto Grande", 22, "u2"),
      ],
    };
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, lote);
    expect(estaciones).toHaveLength(4);
    expect(estaciones[0]).toMatchObject({ estacionId: expect.stringMatching(/^\d+$/), nombre: "Concordia", km: 231 });

    const antes = await e.asentados();
    const problema = await e.rechazar(409, `${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("San Salvador", 280), estacion("Concordia", 231)],
    });
    expect(problema.errores[0].campo).toBe("estaciones/1");
    // La primera del lote tampoco quedó.
    expect(await e.asentados()).toEqual(antes);

    const fuera = await e.rechazar(422, `${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("San Salvador", 280), estacion("Patio Sur", 610, "uc", { tipo: "patio" })],
    });
    expect(fuera.errores[0].campo).toBe("estaciones/1/limitesDePatio");
    const ajena = await e.rechazar(422, `${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("Perico", 999, "c")],
    });
    expect(ajena.errores[0].campo).toBe("estaciones/0/ramal");
    // Un ramal que no está en la red es un 404, no uno de otra línea.
    const inexistente = await e.rechazar(404, `${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("San Salvador", 280), estacion("Perico", 999, "zz")],
    });
    expect(inexistente.detail).toContain("zz");
  });

  it("REQ-RED-012: las coordenadas del anexo 2 se cargan por nombre y repetir el archivo no duplica", async () => {
    const primera = await e.escribir(`${CARGA}/coordenadas-de-estaciones`, ANEXO_2_DE_URQUIZA);
    expect(primera.nuevos).toBe(2);
    const segunda = await e.escribir(`${CARGA}/coordenadas-de-estaciones`, ANEXO_2_DE_URQUIZA);
    expect(segunda).toMatchObject({ nuevos: 0, informe: primera.informe });
  });

  it("REQ-RED-013: los pasos a nivel entran con su informe y repetir el archivo no duplica", async () => {
    const primera = await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA);
    expect(primera.nuevos).toBe(2);
    expect(await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA)).toMatchObject({
      nuevos: 0,
      informe: primera.informe,
    });
  });

  it("REQ-RED-017: las obras de arte entran con su informe y repetir el archivo no duplica", async () => {
    expect((await e.escribir(`${CARGA}/obras-de-arte`, OBRAS_DE_URQUIZA)).nuevos).toBe(1);
    expect((await e.escribir(`${CARGA}/obras-de-arte`, OBRAS_DE_URQUIZA)).nuevos).toBe(0);
  });

  it("REQ-RED-024: el eje de un ramal, sin el autor en la respuesta; 409 al repetir", async () => {
    const eje = await e.escribir(`${CARGA}/ejes`, EJE);
    expect(eje).toEqual({
      ejeId: expect.stringMatching(/^\d+$/),
      linea: "urquiza",
      ramal: "u2",
      kmInicial: 3.35,
      kmFinal: 22.028,
      vigenteDesde: "2026-01-01",
    });
    await e.rechazar(409, `${CARGA}/ejes`, EJE);
    await e.rechazar(400, `${CARGA}/ejes`, { ...EJE, ramal: "c", vertices: [EJE.vertices[0], EJE.vertices[0]] });
  });

  it("REQ-RED-005: la situación de un tramo con su causa y su acto; a la fecha anterior se lee la del listado", async () => {
    const cuerpo = {
      tramoId: tramoDeUc,
      situacion: "a-la-demanda",
      causa: "Sin tráfico regular",
      fundamento: "Lo que rige al cargar la red",
      acto: "Nota AC 3/2026",
      actoFecha: "2026-03-01",
    };
    const situacion = await e.escribir(`${CARGA}/situaciones`, cuerpo);
    expect(situacion).toMatchObject({ ramal: "uc", situacion: "a-la-demanda", vigenteDesde: "2026-03-01" });
    expect(situacion).not.toHaveProperty("cambio");
    await e.rechazar(409, `${CARGA}/situaciones`, cuerpo);
    const del = async (fecha: string) => {
      const { situaciones } = await e.leer(`/red/situaciones?fecha=${fecha}&ramal=uc`);
      return situaciones.find((t: { tramoId: string }) => t.tramoId === tramoDeUc).situacion;
    };
    expect(await del("2026-02-28")).toBe("en-operacion");
    expect(await del("2026-03-01")).toBe("a-la-demanda");
    await e.rechazar(404, `${CARGA}/situaciones`, { ...cuerpo, tramoId: "999999" });
  });

  it("REQ-RED-006: el responsable de un rango de km; 409 al repetir y 422 sin la autorización", async () => {
    const responsable = await e.escribir(`${CARGA}/responsables`, RESPONSABLE);
    expect(responsable).toMatchObject({ linea: "urquiza", empresa: "vias-sa", kmDesde: 231, kmHasta: 300 });
    expect(responsable).not.toHaveProperty("cambio");
    await e.rechazar(409, `${CARGA}/responsables`, RESPONSABLE);
    const { autorizacion: _, ...sinAutorizacion } = RESPONSABLE;
    await e.rechazar(422, `${CARGA}/responsables`, { ...sinAutorizacion, kmDesde: 400, kmHasta: 410 });
  });
});

describe("quién carga la red", () => {
  it("REQ-RED-001: ninguna ruta de carga deja escribir a otro rol, otra empresa ni fuera del alcance (403), y nada queda asentado", async () => {
    const antes = await e.asentados();
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    for (const [ruta, cuerpo] of cuerpos()) {
      for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
        const r = await e.pedir("POST", quien, `${CARGA}/${ruta}`, cuerpo);
        expect(r.statusCode, `${ruta} con ${quien.id}: ${r.body}`).toBe(403);
      }
      await e.rechazar(401, `${CARGA}/${ruta}`, cuerpo, null);
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-012: con alcance sobre un ramal se cargan sus estaciones, y un lote con otro ramal responde 403", async () => {
    const lote = (...estaciones: object[]) => ({ linea: "urquiza", estaciones });
    await e.rechazar(
      403,
      `${CARGA}/estaciones`,
      lote(estacion("Ayuí", 15, "u2"), estacion("Yuquerí", 236)),
      USUARIOS.soloU2,
    );
    await e.escribir(`${CARGA}/estaciones`, lote(estacion("Ayuí", 15, "u2")), USUARIOS.soloU2);
  });
});

describe("la forma de la entrada", () => {
  it("REQ-RED-001: un campo que falta o con otra forma, o un texto que la base no admite responden 400", async () => {
    for (const [ruta, cuerpo] of cuerpos()) {
      await e.rechazar(400, `${CARGA}/${ruta}`, {});
      const [campo] = Object.keys(cuerpo) as [string];
      await e.rechazar(400, `${CARGA}/${ruta}`, { ...cuerpo, [campo]: { otra: "forma" } });
    }
    for (const nombre of ["Uru\u0000guay", "Uru\ud800guay"]) {
      await e.rechazar(400, `${CARGA}/ramales`, { id: "u9", linea: "urquiza", nombre });
    }
    await e.rechazar(400, `${CARGA}/estaciones`, { linea: "urquiza", estaciones: [] });
    // Sin conversión de tipos: un `null` no se guarda como 0, ni un texto como número, ni un id con otro nombre.
    for (const km of [null, "100", true]) {
      await e.rechazar(400, `${CARGA}/limites`, { ...LIMITE, km });
      await e.rechazar(400, `${CARGA}/estaciones`, {
        linea: "urquiza",
        estaciones: [{ ...estacion("Yuquerí", 236), km }],
      });
      await e.rechazar(400, `${CARGA}/responsables`, { ...RESPONSABLE, kmDesde: km });
      await e.rechazar(400, `${CARGA}/ejes`, { ...EJE, ramal: "uc", kmInicial: km });
    }
    const situacion = cuerpos().find(([ruta]) => ruta === "situaciones")?.[1];
    await e.rechazar(400, `${CARGA}/situaciones`, { ...situacion, tramoId: `00${tramoDeUc}` });
    // Con la forma bien y sin contenido, o con una fecha que no existe, no llega a la base.
    for (const [ruta, cuerpo] of [
      ["ramales", { id: "u9", linea: "urquiza", nombre: "   " }],
      ["limites", { ...LIMITE, km: 100, vigenteDesde: "2026-02-31" }],
      ["listados-de-ramales", { ...RAMALES_DE_URQUIZA, vigenteDesde: "2026-02-31" }],
      ["estaciones", { linea: "urquiza", estaciones: [estacion("  ", 240, "uc", { vigenteDesde: "2026-02-31" })] }],
      ["ejes", { ...EJE, ramal: "uc", vigenteDesde: "2026-02-31" }],
    ] as const) {
      const r = await e.pedir("POST", USUARIOS.concesionario, `${CARGA}/${ruta}`, cuerpo);
      expect([400, 422], `${ruta}: ${r.body}`).toContain(r.statusCode);
    }
  });
});

describe("hasta cuándo", () => {
  it("REQ-RED-022: con el Acta de TdP de la línea, toda la carga inicial responde 409; la otra línea sigue abierta", async () => {
    await registrarActaDeTdP(
      e.base.db,
      { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP Urquiza" },
      { actor: "usuario:vyo-1" },
      relojFijo(`${HOY}T18:00:00Z`),
    );
    const antes = await e.asentados();
    for (const [ruta, cuerpo] of cuerpos()) {
      const problema = await e.rechazar(409, `${CARGA}/${ruta}`, cuerpo);
      expect(problema.type, ruta).toContain("carga-inicial-cerrada");
    }
    expect(await e.asentados()).toEqual(antes);
    await e.escribir(`${CARGA}/ramales`, { id: "c9", linea: "belgrano", nombre: "Ramal C9" });
  });

  it("REQ-RED-022: una carga a la vez que el acta la espera y responde 409: nada entra después del congelado", async () => {
    let pedido: ReturnType<Entorno["pedir"]> | undefined;
    let respondio = false;
    await e.base.db.transaction().execute(async (trx) => {
      await registrarActaDeTdP(
        trx,
        { linea: "belgrano", fechaDeTdP: HOY, acta: "Acta de TdP Belgrano" },
        { actor: "usuario:vyo-1" },
        relojFijo(`${HOY}T18:00:00Z`),
      );
      pedido = e.pedir("POST", USUARIOS.concesionario, `${CARGA}/ramales`, {
        id: "c10",
        linea: "belgrano",
        nombre: "Ramal C10",
      });
      pedido.then(() => {
        respondio = true;
      });
      // Se espera a que el pedido quede frenado en el candado, no un tiempo fijo.
      await expect
        .poll(
          async () =>
            (
              await e.base.pool.query(
                "select 1 from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())",
              )
            ).rowCount,
          { timeout: 10_000 },
        )
        .toBe(1);
      expect(respondio).toBe(false);
    });
    expect((await pedido)?.statusCode).toBe(409);
  });
});

describe("nada se borra", () => {
  it("REQ-RED-004: no hay ruta DELETE bajo /red y el rol de la aplicación no puede borrar en la base", async () => {
    // `swagger()` es la especificación que publica la API.
    const { paths } = e.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    const rutas = Object.entries(paths).filter(([ruta]) => ruta.startsWith("/red"));
    expect(rutas.length).toBeGreaterThan(20);
    for (const [ruta, metodos] of rutas) expect(Object.keys(metodos), ruta).not.toContain("delete");
    expect((await e.pedir("DELETE", USUARIOS.concesionario, `/red/tramos/${tramoDeUc}`)).statusCode).toBe(404);
    for (const tabla of ["red.estaciones", "red.ramales", "red_ferroviaria.tramos", "red_ferroviaria.pasos_a_nivel"]) {
      await expect(e.base.poolApp.query(`delete from ${tabla}`), tabla).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("REQ-RED-001: el OpenAPI documenta cada ruta que escribe con sus respuestas", () => {
    type Operacion = { description: string; responses: Record<string, unknown> };
    const { paths } = e.app.swagger() as unknown as { paths: Record<string, Record<string, Operacion>> };
    // Todo método distinto de GET, para que una ruta nueva con PUT o PATCH tampoco pase sin estar acá.
    const escrituras = Object.entries(paths).flatMap(([ruta, metodos]) =>
      Object.entries(metodos)
        .filter(([metodo]) => metodo !== "get")
        .map(([metodo, operacion]) => [`${metodo} ${ruta}`, operacion] as const),
    );
    expect(escrituras.map(([ruta]) => ruta).sort()).toEqual([
      "post /red/actas-de-tdp",
      "post /red/actas-de-tdp/{actaId}/confirmacion",
      "post /red/actas-de-tdp/{actaId}/descarte",
      "post /red/cambios/acciones-legales-de-pasos-a-nivel",
      "post /red/cambios/bajas-de-responsables",
      "post /red/cambios/ejes",
      "post /red/cambios/responsables",
      "post /red/cambios/situaciones",
      "post /red/carga-inicial/activos-lineales",
      "post /red/carga-inicial/anexo-iii",
      "post /red/carga-inicial/anulaciones-de-responsables",
      "post /red/carga-inicial/bajas-de-estaciones",
      "post /red/carga-inicial/bajas-de-limites",
      "post /red/carga-inicial/bajas-de-obras-de-arte",
      "post /red/carga-inicial/bajas-de-pasos-a-nivel",
      "post /red/carga-inicial/bajas-de-segmentos-de-capa",
      "post /red/carga-inicial/bajas-de-tramos",
      "post /red/carga-inicial/clase-de-via-recibida",
      "post /red/carga-inicial/coordenadas-de-estaciones",
      "post /red/carga-inicial/correcciones-de-filas",
      "post /red/carga-inicial/correcciones-de-km-de-estaciones",
      "post /red/carga-inicial/ejes",
      "post /red/carga-inicial/estaciones",
      "post /red/carga-inicial/incorporaciones-de-filas",
      "post /red/carga-inicial/limites",
      "post /red/carga-inicial/lineas",
      "post /red/carga-inicial/listados-de-ramales",
      "post /red/carga-inicial/obras-de-arte",
      "post /red/carga-inicial/particiones-de-segmentos-de-clase",
      "post /red/carga-inicial/pasos-a-nivel",
      "post /red/carga-inicial/ramales",
      "post /red/carga-inicial/responsables",
      "post /red/carga-inicial/segmentos-de-capa",
      "post /red/carga-inicial/situaciones",
      "post /red/correcciones/condicion-legal-de-pasos-a-nivel",
      "post /red/correcciones/datos-de-estaciones",
      "post /red/correcciones/datos-de-obras-de-arte",
      "post /red/correcciones/datos-de-pasos-a-nivel",
      "post /red/correcciones/datos-sin-dato-de-pasos-a-nivel",
      "post /red/correcciones/inicio-de-importaciones",
      "post /red/correcciones/km-de-estaciones",
      "post /red/correcciones/nombres",
      "post /red/correcciones/pasos-a-nivel",
      "post /red/correcciones/progresivas",
      "post /red/correcciones/segmentos-de-capa",
    ]);
    // Las del Acta de TdP suben o leen un PDF del almacén, y el registro lo recibe en el cuerpo (T1-421).
    const delPdf: Record<string, string[]> = {
      "post /red/actas-de-tdp": ["413", "415", "502", "503"],
      "post /red/actas-de-tdp/{actaId}/confirmacion": ["502", "503"],
    };
    for (const [ruta, { responses }] of escrituras) {
      const esperadas = ["201", "400", "401", "403", "404", "409", "422", ...(delPdf[ruta] ?? [])].sort();
      expect(Object.keys(responses).sort(), ruta).toEqual(esperadas);
    }
    expect(paths["/red/correcciones/nombres"]?.post?.description).toMatch(
      /nombre mal escrito.*cambio de nombre real, con su acto y su fecha, no va por acá/,
    );
  });
});
