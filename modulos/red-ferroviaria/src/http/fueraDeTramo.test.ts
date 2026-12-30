// Lo que se carga o se asigna fuera de los tramos (T1-508; REQ-RED-003 y REQ-RED-006), por la ruta y con `crm_app`.
// Contrato 5.4.2, 7.2.10.2 y 21.1; técnico 24.1.3. HOY es 2026-06-15 y los listados rigen desde el 2026-01-01. Cada caso usa
// su ramal; el del acta confirmada usa su propia línea y va al final.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { desafectarTramo } from "../aplicacion/desafectacion.ts";
import { inventarioDeInicio } from "../aplicacion/inventarioDeInicio.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const FUERA = "/red/relevar/fuera-de-los-tramos";
const ACTAS = "/red/actas-de-tdp";
const PROGRESIVAS = "/red/correcciones/progresivas";
const DESDE = "2026-01-01";
const motivo = "La lámina decía otra cosa";

const km = (n: number) => n.toFixed(3).replace(".", ",");
const deRamales = (ramal: string, pagina: number, filas: [number, number][], linea = "urquiza") =>
  importacion(
    linea,
    `${ramal}-p${pagina}.csv`,
    [
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      ...filas.map(
        ([a, b], i) => `${pagina};${i + 1};${ramal};A – B;${km(a)};${km(b)};${km(Math.abs(b - a))};;;en operación`,
      ),
      "",
    ].join("\n"),
  );
const dePasos = (ramal: string, pagina: number, kms: number[], linea = "urquiza") =>
  importacion(
    linea,
    `pan-${pagina}.csv`,
    [
      "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
      ...kms.map(
        (n, i) => `${pagina};${i + 1};${ramal};${km(n)};Paso de Juan Pérez ${i};Entre Ríos;Vehicular;Particular;;;;`,
      ),
      "",
    ].join("\n"),
  );
const deObras = (ramal: string, pagina: number, kms: number[]) =>
  importacion(
    "urquiza",
    `oda-${pagina}.csv`,
    [
      "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
      ...kms.map(
        (n, i) =>
          `${pagina};${i + 1};${ramal};${km(n)};Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;Obra de Juan Pérez`,
      ),
      "",
    ].join("\n"),
  );
const asignacion = (ramal: string, kmDesde: number, kmHasta: number, mas: object = {}) => ({
  ramal,
  kmDesde,
  kmHasta,
  funcion: "mantenimiento",
  empresa: "vias-del-litoral",
  tipo: "subcontratista",
  acto: "Contrato 4/2026",
  actoFecha: DESDE,
  fundamento: "Subcontratación del ramal",
  autorizacion: { acto: "Resolución del Concedente 9/2025", fecha: "2025-12-01" },
  ...mas,
});

/** Un almacén en memoria: el del acta de verdad se prueba en `actaDeTdP.test.ts`. */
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
  for (const codigo of ["urquiza", "belgrano", "san-martin"]) {
    await e.escribir(`${CARGA}/lineas`, { codigo, nombre: codigo });
  }
});
afterAll(() => e?.cerrar());

type Fuera = {
  tipo: string;
  id: string;
  linea: string;
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  masAllaDeUnLimite: boolean;
  desde?: string;
};
const importar = (cuerpo: object) => e.escribir(`${CARGA}/listados-de-ramales`, cuerpo);
const tramoEn = async (ramal: string, desde: number) =>
  (await e.leer(`/red/tramos?fecha=${HOY}&ramal=${ramal}`)).tramos.find((t: { kmDesde: number }) => t.kmDesde === desde)
    ?.tramoId as string;
const correr = async (ramal: string, desde: number, [kmDesde, kmHasta]: [number, number], vigenteDesde: string) =>
  e.escribir(PROGRESIVAS, {
    tramoId: await tramoEn(ramal, desde),
    kmDesde,
    kmHasta,
    acto: "Nota de la AC 12/2026",
    actoFecha: "2026-02-10",
    vigenteDesde,
    motivo,
  });
/** Lo que hoy no frena nada: el Concedente desafecta el tramo y lo que tenía encima queda. */
const desafectar = async (ramal: string, desde: number, vigenteDesde: string) =>
  desafectarTramo(
    e.base.db,
    {
      tramoId: await tramoEn(ramal, desde),
      acto: "Resolución del Concedente 3/2026",
      actoFecha: "2026-02-10",
      vigenteDesde,
      fundamento: "Contrato 6.3.6",
    },
    { actor: "usuario:u-concesionario" },
  );
const cargarEstaciones = (ramal: string, kms: number[], vigenteDesde = DESDE) =>
  e.escribir(`${CARGA}/estaciones`, {
    linea: "urquiza",
    estaciones: kms.map((n) => estacion(`Parada ${ramal} ${n}`, n, ramal, { vigenteDesde })),
  });
const fuera = async (ramal: string, fecha = HOY, linea = "urquiza"): Promise<Fuera[]> =>
  (await e.leer(`${FUERA}?fecha=${fecha}&linea=${linea}`)).fueraDeTramo.filter((f: Fuera) => f.ramal === ramal);
const resumen = (lista: Fuera[]) => lista.map((f) => `${f.tipo} ${f.kmDesde} ${f.kmHasta}`);
const registrarActa = (linea: string, fechaDelActa = HOY) =>
  e.escribir(ACTAS, {
    linea,
    fechaDelActa,
    referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
    archivo: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nActa\n%%EOF\n").toString("base64") },
  });

/** Rechaza la asignación (422) diciendo desde qué día y comprueba que no quedó nada escrito. */
async function rechazarAsignacion(cuerpo: object, desde: string, km: string) {
  const foto = async () => {
    const { rows } = await sql`
      select (select count(*) from red_ferroviaria.cambios) as cambios,
             (select count(*) from red_ferroviaria.responsables) as responsables`.execute(e.base.db);
    return { ...(await e.asentados()), ...(rows[0] as object) };
  };
  const antes = await foto();
  const r = await e.rechazar(422, `${CARGA}/responsables`, cuerpo);
  expect(r.codigo).toBe("responsable-fuera-de-la-concesion");
  expect(r.detail).toContain(`desde el ${desde}`);
  expect(r.detail).toContain(km);
  expect(await foto()).toEqual(antes);
}
const asignar = (...datos: Parameters<typeof asignacion>) =>
  e.escribir(`${CARGA}/responsables`, asignacion(...datos)) as Promise<{ responsableId: string }>;

describe("asignar un responsable", () => {
  it("REQ-RED-006: desde antes de un cambio de progresivas que deja parte de sus km sin tramo (422)", async () => {
    await importar(deRamales("a1", 1, [[50, 90]]));
    await correr("a1", 50, [60, 100], "2026-03-01");
    await rechazarAsignacion(asignacion("a1", 55, 70), "2026-03-01", "55 a 60");
    // En los km que son del tramo antes y después también son otra vía desde el cambio (T1-422): hasta ese día en unos, y
    // desde ese día en los nuevos.
    await asignar("a1", 60, 70, { vigenteHasta: "2026-03-01" });
    await asignar("a1", 70, 80, { vigenteDesde: "2026-03-01" });
    await asignar("a1", 90, 100, { vigenteDesde: "2026-03-01" });
  });

  it("REQ-RED-006: a plazo fijo cuentan solo los días en que rige: hasta el cambio entra, un día más no", async () => {
    await importar(deRamales("a2", 2, [[50, 90]]));
    await correr("a2", 50, [60, 100], "2026-03-01");
    await rechazarAsignacion(asignacion("a2", 50, 60, { vigenteHasta: "2026-03-02" }), "2026-03-01", "50 a 60");
    // La baja no se cuenta: el 1 de marzo ya no rige.
    await asignar("a2", 50, 60, { vigenteHasta: "2026-03-01" });
  });

  it("REQ-RED-006: desde antes de que el Concedente desafecte el tramo (422), también si la baja todavía no llegó", async () => {
    await importar(
      deRamales("a3", 3, [
        [0, 50],
        [50, 90],
        [90, 120],
      ]),
    );
    await desafectar("a3", 50, "2026-04-01");
    await desafectar("a3", 90, "2026-12-01");
    // El primer día en que algo queda afuera, no el último.
    await rechazarAsignacion(asignacion("a3", 40, 110), "2026-04-01", "50 a 90");
    await rechazarAsignacion(asignacion("a3", 95, 110), "2026-12-01", "95 a 110");
    await asignar("a3", 0, 50);
  });

  it("REQ-RED-006: en un tramo que empieza después o en uno que se sacó por mal cargado, desde el principio (422)", async () => {
    await importar(deRamales("a4", 4, [[0, 50]]));
    await importar({ ...deRamales("a4", 5, [[50, 90]]), vigenteDesde: "2026-02-01" });
    await rechazarAsignacion(asignacion("a4", 40, 60), DESDE, "50 a 60");
    await asignar("a4", 40, 60, { vigenteDesde: "2026-02-01" });

    await importar(
      deRamales("a5", 6, [
        [0, 50],
        [50, 90],
      ]),
    );
    await e.escribir(`${CARGA}/bajas-de-tramos`, { tramoId: await tramoEn("a5", 50), motivo });
    await rechazarAsignacion(asignacion("a5", 40, 60), DESDE, "50 a 60");
  });

  it("REQ-RED-006: si otro tramo cubre esos km desde el día del cambio, entra", async () => {
    await importar(deRamales("a6", 7, [[0, 50]]));
    await desafectar("a6", 0, "2026-03-01");
    await importar({ ...deRamales("a6", 8, [[0, 60]]), vigenteDesde: "2026-03-01" });
    await asignar("a6", 10, 40);
  });
});

describe("cargar fuera de los tramos avisa y guarda", () => {
  it("REQ-RED-003: una estación, con su tipo, su id y su km, sin su nombre; en el extremo de un tramo no avisa", async () => {
    await importar(deRamales("b1", 11, [[10, 50]]));
    const r = await cargarEstaciones("b1", [10, 30, 50, 50.001, 9.999]);
    expect(r.estaciones).toHaveLength(5);
    const item = (i: number, enKm: number) => ({
      tipo: "estacion",
      id: r.estaciones[i].estacionId,
      linea: "urquiza",
      ramal: "b1",
      kmDesde: enKm,
      kmHasta: enKm,
      masAllaDeUnLimite: false,
      desde: DESDE,
    });
    expect(r.fueraDeTramo).toEqual([item(3, 50.001), item(4, 9.999)]);
    expect(JSON.stringify(r.fueraDeTramo)).not.toContain("Parada");
    const { rows } = await sql`select 1 from red.km_de_estaciones where ramal = 'b1'`.execute(e.base.db);
    expect(rows).toHaveLength(5);
    // El aviso es de la respuesta: el evento no cambia.
    expect(JSON.stringify(await e.ultimoEvento())).not.toContain("fueraDeTramo");
  });

  it("REQ-RED-003: pasos a nivel importados; repetir el archivo no carga nada, da el mismo informe y avisa igual", async () => {
    await importar(deRamales("b2", 12, [[10, 50]]));
    const planilla = dePasos("b2", 112, [10, 50, 60]);
    const r = await e.escribir(`${CARGA}/pasos-a-nivel`, planilla);
    expect(r).toMatchObject({ nuevos: 3, informe: { filas: { cargadas: 3, rechazadas: 0 } } });
    expect(r.fueraDeTramo).toMatchObject([
      { tipo: "paso-a-nivel", ramal: "b2", kmDesde: 60, kmHasta: 60, desde: DESDE },
    ]);
    expect(JSON.stringify(r.fueraDeTramo)).not.toMatch(/Juan|Pérez/);
    // El informe se congela con el acta (`huellaDelResto`): el aviso va aparte y no lo cambia.
    expect(JSON.stringify(r.informe)).not.toContain("fueraDeTramo");
    const otra = await e.escribir(`${CARGA}/pasos-a-nivel`, planilla);
    expect(otra).toMatchObject({ nuevos: 0, informe: r.informe, fueraDeTramo: r.fueraDeTramo });
    // Otro archivo avisa solo de lo suyo.
    expect((await e.escribir(`${CARGA}/pasos-a-nivel`, dePasos("b2", 113, [20]))).fueraDeTramo).toEqual([]);
  });

  it("REQ-RED-003: obras de arte importadas, también en un ramal que todavía no tiene ningún tramo", async () => {
    await e.escribir(`${CARGA}/ramales`, { id: "b3", linea: "urquiza", nombre: "Ramal b3" });
    const r = await e.escribir(`${CARGA}/obras-de-arte`, deObras("b3", 121, [20, 60]));
    expect(r.nuevos).toBe(2);
    expect(resumen(r.fueraDeTramo)).toEqual(["obra-de-arte 20 20", "obra-de-arte 60 60"]);
    expect(JSON.stringify(r.fueraDeTramo)).not.toMatch(/Juan|Pérez/);
    // Cargado el listado de ramales, lo que cae en un tramo ya no está afuera.
    await importar(deRamales("b3", 13, [[10, 50]]));
    expect(resumen(await fuera("b3"))).toEqual(["obra-de-arte 60 60"]);
  });

  it("REQ-RED-003: volver a subir la planilla corregida avisa por todas sus filas cargadas, también las de antes", async () => {
    await importar(deRamales("b6", 16, [[10, 50]]));
    for (const [ruta, planilla, pagina] of [
      ["pasos-a-nivel", dePasos, 116],
      ["obras-de-arte", deObras, 126],
    ] as const) {
      const cargar = (cuerpo: object) => e.escribir(`${CARGA}/${ruta}`, cuerpo);
      const primera = await cargar(planilla("b6", pagina, [60]));
      expect(primera.fueraDeTramo).toHaveLength(1);
      // Con una fila más: las dos están cargadas y las dos se avisan.
      const conOtra = await cargar(planilla("b6", pagina, [60, 70]));
      expect(conOtra).toMatchObject({ nuevos: 1, informe: { filas: { cargadas: 2, rechazadas: 0 } } });
      expect(conOtra.fueraDeTramo.map((f: Fuera) => f.kmDesde)).toEqual([60, 70]);
      expect(conOtra.fueraDeTramo[0]).toEqual(primera.fueraDeTramo[0]);
      // Con una línea vacía de más es otro archivo con las mismas filas.
      const archivo = planilla("b6", pagina, [60, 70]) as { contenido: string };
      const conVacia = await cargar({ ...archivo, contenido: `${archivo.contenido}\n` });
      expect(conVacia).toMatchObject({ nuevos: 0, fueraDeTramo: conOtra.fueraDeTramo });
      // Y sin la segunda fila avisa solo de la que trae.
      expect((await cargar(planilla("b6", pagina, [60]))).fueraDeTramo).toEqual(primera.fueraDeTramo);
    }
  });

  it("REQ-RED-003: en un lote con fechas distintas, cada una avisa desde su primer día afuera", async () => {
    await importar(deRamales("b7", 17, [[50, 90]]));
    const r = await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: (
        [
          [95, DESDE],
          [96, "2026-04-01"],
          [60, "2026-05-01"],
        ] as const
      ).map(([n, vigenteDesde]) => estacion(`Parada b7 ${n}`, n, "b7", { vigenteDesde })),
    });
    expect(r.fueraDeTramo.map((f: Fuera) => [f.kmDesde, f.desde])).toEqual([
      [95, DESDE],
      [96, "2026-04-01"],
    ]);
  });

  it("REQ-RED-003: lo que queda afuera desde un cambio posterior también se avisa, con ese día", async () => {
    await importar(deRamales("b4", 14, [[50, 90]]));
    await correr("b4", 50, [60, 100], "2026-03-01");
    const r = await cargarEstaciones("b4", [55, 95, 70]);
    expect(r.fueraDeTramo.map((f: Fuera) => [f.kmDesde, f.desde])).toEqual([
      [55, "2026-03-01"],
      [95, DESDE],
    ]);
  });

  it("REQ-RED-007: lo que está más allá de un límite también se avisa, y dice que es por eso", async () => {
    await importar(deRamales("b5", 15, [[10, 50]]));
    const alta = { ramal: "b5", km: 50, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE };
    await e.escribir(`${CARGA}/limites`, alta);
    const r = await cargarEstaciones("b5", [5, 70]);
    expect(r.fueraDeTramo).toMatchObject([
      { kmDesde: 5, masAllaDeUnLimite: false },
      { kmDesde: 70, masAllaDeUnLimite: true },
    ]);
  });
});

describe("la lista de lo que quedó fuera de los tramos", () => {
  it("REQ-RED-007: cuenta lo que quedó afuera al sacar un tramo y al dar de baja un límite", async () => {
    await importar(
      deRamales("c1", 21, [
        [0, 50],
        [50, 90],
      ]),
    );
    await cargarEstaciones("c1", [70]);
    await e.escribir(`${CARGA}/obras-de-arte`, deObras("c1", 221, [40, 75]));
    expect(await fuera("c1")).toEqual([]);

    const limite = { km: 50, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE };
    await e.escribir(`${CARGA}/bajas-de-tramos`, { tramoId: await tramoEn("c1", 50), motivo, limite });
    const conLimite = await fuera("c1");
    expect(resumen(conLimite)).toEqual(["estacion 70 70", "obra-de-arte 75 75"]);
    expect(conLimite.map((f) => f.masAllaDeUnLimite)).toEqual([true, true]);

    await e.escribir(`${CARGA}/bajas-de-limites`, { ramal: "c1", km: 50, vigenteDesde: DESDE, motivo });
    const sinLimite = await fuera("c1");
    expect(resumen(sinLimite)).toEqual(["estacion 70 70", "obra-de-arte 75 75"]);
    expect(sinLimite.map((f) => f.masAllaDeUnLimite)).toEqual([false, false]);
    expect((await e.leer(`${ACTAS}?linea=urquiza`)).actas).toEqual([]);
  });

  it("REQ-RED-006: también los responsables y los segmentos de capa, con los km que quedaron sin tramo, y a cada fecha", async () => {
    await importar(
      deRamales("c2", 22, [
        [0, 50],
        [50, 90],
        [90, 120],
      ]),
    );
    const { responsableId } = await asignar("c2", 40, 100);
    const { segmentoId } = await e.escribir(`${CARGA}/segmentos-de-capa`, {
      ramal: "c2",
      capa: "velocidad",
      via: "unica",
      kmDesde: 80,
      kmHasta: 50,
      valor: { kmPorHora: 30 },
      vigenteDesde: DESDE,
      fundamento: "Inventario inicial",
    });
    await e.escribir(`${CARGA}/pasos-a-nivel`, dePasos("c2", 222, [50, 60, 90]));
    await desafectar("c2", 50, "2026-04-01");

    expect(await fuera("c2", "2026-03-31")).toEqual([]);
    const lista = await fuera("c2");
    expect(resumen(lista)).toEqual(["responsable 50 90", "paso-a-nivel 60 60", "segmento-de-capa 50 80"]);
    expect(lista.map((f) => f.id)).toEqual([responsableId, expect.stringMatching(/^\d+$/), segmentoId]);
    for (const f of lista) {
      expect(Object.keys(f).sort()).toEqual([
        "id",
        "kmDesde",
        "kmHasta",
        "linea",
        "masAllaDeUnLimite",
        "ramal",
        "tipo",
      ]);
    }
    // Un hueco por renglón: la asignación que queda en dos pedazos sale dos veces.
    await desafectar("c2", 0, "2026-05-01");
    expect(resumen(await fuera("c2")).filter((x) => x.startsWith("responsable"))).toEqual(["responsable 40 90"]);
    await importar({ ...deRamales("c2", 23, [[55, 60]]), vigenteDesde: "2026-05-01" });
    expect(resumen(await fuera("c2")).filter((x) => x.startsWith("responsable"))).toEqual([
      "responsable 40 55",
      "responsable 60 90",
    ]);
  });

  it("REQ-RED-006: solo lo de la línea y los ramales que cada uno ve; sin fecha, 400", async () => {
    await importar(deRamales("u2", 24, [[0, 10]]));
    await cargarEstaciones("u2", [20]);
    await importar(deRamales("bel", 25, [[0, 10]], "belgrano"));
    await e.escribir(`${CARGA}/pasos-a-nivel`, dePasos("bel", 225, [30], "belgrano"));
    const ramales = async (quien: Parameters<Entorno["leer"]>[1], url = `${FUERA}?fecha=${HOY}`) =>
      [...new Set((await e.leer(url, quien)).fueraDeTramo.map((f: Fuera) => `${f.linea}/${f.ramal}`))].sort();

    const { concesionario, cnrt, operador, soloBelgrano, soloU2, sinRol } = USUARIOS;
    const todos = await ramales(concesionario);
    expect(todos).toEqual(expect.arrayContaining(["belgrano/bel", "urquiza/c1", "urquiza/u2"]));
    // La CNRT y los operadores la leen, como los demás listados para relevar, con su alcance.
    for (const quien of [cnrt, operador]) expect(await ramales(quien)).toEqual(todos);
    expect(await ramales(soloBelgrano)).toEqual(["belgrano/bel"]);
    expect(await ramales(soloU2)).toEqual(["urquiza/u2"]);
    expect(await ramales(concesionario, `${FUERA}?fecha=${HOY}&linea=belgrano`)).toEqual(["belgrano/bel"]);

    const estado = async (quien: Parameters<Entorno["pedir"]>[1], url: string) =>
      (await e.pedir("GET", quien, url)).statusCode;
    expect(await estado(soloBelgrano, `${FUERA}?fecha=${HOY}&linea=urquiza`)).toBe(404);
    expect(await estado(sinRol, `${FUERA}?fecha=${HOY}`)).toBe(403);
    expect(await estado(null, `${FUERA}?fecha=${HOY}`)).toBe(401);
    expect(await estado(concesionario, FUERA)).toBe(400);
    expect(await estado(concesionario, `${FUERA}?fecha=2026-02-30`)).toBe(400);
  });
});

describe("antes de confirmar el Acta de Toma de Posesión", () => {
  it("REQ-RED-022: el acta pendiente trae la lista a su fecha, que no es la de hoy", async () => {
    await importar(deRamales("d1", 31, [[50, 90]]));
    await correr("d1", 50, [60, 100], "2026-03-01");
    await cargarEstaciones("d1", [55, 95]);
    const enElActa = async (actaId: string, quien = USUARIOS.otroConcesionario) =>
      (await e.leer(`${ACTAS}/${actaId}`, quien)).fueraDeTramo.filter((f: Fuera) => f.ramal === "d1");

    const vieja = await registrarActa("urquiza", "2026-02-15");
    expect(resumen(await enElActa(vieja.actaId))).toEqual(["estacion 95 95"]);
    expect(await enElActa(vieja.actaId)).toEqual(await fuera("d1", "2026-02-15"));
    await e.escribir(`${ACTAS}/${vieja.actaId}/descarte`, { motivo: "Se registra de nuevo" });

    const deHoy = await registrarActa("urquiza");
    expect(resumen(await enElActa(deHoy.actaId, USUARIOS.cnrt))).toEqual(["estacion 55 55"]);
    expect((await e.pedir("GET", USUARIOS.soloU2, `${ACTAS}/${deHoy.actaId}`)).statusCode).toBe(404);
    await e.escribir(`${ACTAS}/${deHoy.actaId}/descarte`, { motivo: "Se registra de nuevo" });
    expect(await e.leer(`${ACTAS}/${deHoy.actaId}`)).toMatchObject({ estado: "descartada", fueraDeTramo: null });
  });

  it("REQ-RED-022: el aviso no cambia lo que se congela ni invalida el acta: repetir la importación con ella pendiente, tampoco", async () => {
    await importar(deRamales("sm", 41, [[0, 50]], "san-martin"));
    const planilla = dePasos("sm", 241, [20, 60], "san-martin");
    const r = await e.escribir(`${CARGA}/pasos-a-nivel`, planilla);
    const { actaId, huellaDelInventario } = await registrarActa("san-martin");
    expect((await e.escribir(`${CARGA}/pasos-a-nivel`, planilla)).fueraDeTramo).toEqual(r.fueraDeTramo);

    const { seCongela, fueraDeTramo } = await e.leer(`${ACTAS}/${actaId}`, USUARIOS.otroConcesionario);
    expect(seCongela).toMatchObject({ cambioLaRed: false, cantidades: { "paso-a-nivel": 2, tramo: 1 } });
    expect(resumen(fueraDeTramo)).toEqual(["paso-a-nivel 60 60"]);

    // Avisa y no frena: el paso se congela igual, con lo que dice su fila.
    await e.escribir(`${ACTAS}/${actaId}/confirmacion`, {}, USUARIOS.otroConcesionario);
    const congelado = await inventarioDeInicio(e.base.db, { linea: "san-martin" });
    expect(congelado).toMatchObject({ huella: huellaDelInventario, verificacion: { coincide: true } });
    expect(JSON.stringify(congelado)).not.toContain("fueraDeTramo");
    expect(congelado?.contenido.elementos.filter((x) => x.tipo === "paso-a-nivel").map((x) => x.kmDesde)).toEqual([
      20, 60,
    ]);
    // Confirmada, la lista se sigue leyendo.
    expect(resumen(await fuera("sm", HOY, "san-martin"))).toEqual(["paso-a-nivel 60 60"]);
  });
});
