// Correr un tramo no deja colgado lo que tiene encima (T1-434; REQ-RED-003 y REQ-RED-006), por la ruta y con `crm_app`:
// los responsables, las estaciones, los pasos a nivel y las obras de arte van por ramal y km, así que un tramo que se corre
// los dejaría en los km viejos. Contrato 7.2.10.2 y 21.1: quién es responsable de un tramo decide qué ve un subcontratista.
// Cada caso usa su propio ramal, con un tramo del km 10 al 20 salvo que diga otra cosa.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { candadoDelActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { obrasDeArteALaFecha } from "../aplicacion/obrasDeArte.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { darDeBajaResponsable, responsablesALaFecha } from "../aplicacion/responsables.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const CORRIGE = "/red/correcciones";
const PROGRESIVAS = `${CORRIGE}/progresivas`;
const motivo = "La AC remidió el ramal";
/** Desde cuándo rigen las progresivas nuevas. */
const DIA = "2026-05-01";

const RAMALES = {
  ejemplo: [[10, 20]],
  parcial: [[10, 20]],
  estaciones: [[10, 20]],
  pasos: [[10, 20]],
  obras: [[10, 20]],
  todo: [[10, 20]],
  descendente: [[20, 10]],
  invertir: [
    [10, 20],
    [20, 30],
  ],
  contiguos: [
    [10, 20],
    [20, 30],
  ],
  baja: [
    [10, 20],
    [20, 30],
  ],
  vacio: [
    [10, 20],
    [40, 50],
  ],
  ajeno: [
    [10, 20],
    [40, 50],
  ],
  borde: [[10, 20]],
  terminado: [[10, 20]],
  dias: [[10, 20]],
  "km-de-un-paso": [[10, 20]],
  "km-de-una-obra": [[10, 20]],
  arreglado: [[10, 20]],
  reasignado: [[10, 20]],
  "empieza-despues": [[10, 20]],
  "queda-afuera": [[10, 20]],
  "obra-nueva": [[10, 20]],
  futuro: [[10, 20]],
  "sin-tramo": [[10, 20]],
  seguidos: [
    [10, 20],
    [20, 30],
  ],
  primero: [[10, 20]],
  segundo: [[10, 20]],
} as const;
type Ramal = keyof typeof RAMALES;

let e: Entorno;
const tramos = new Map<string, string>();

const km = (n: number) => n.toFixed(3).replace(".", ",");
const planilla = (columnas: string, filas: string[]) => [columnas, ...filas, ""].join("\n");

/** Corre el tramo del ramal que empieza en `desde` a los km nuevos. */
const pedido = (ramal: Ramal, [kmDesde, kmHasta]: readonly [number, number], mas: object = {}, desde = 10) => ({
  tramoId: tramos.get(`${ramal}/${desde}`),
  kmDesde,
  kmHasta,
  acto: "Nota AC 8/2026",
  actoFecha: DIA,
  motivo,
  ...mas,
});

const asignacion = (ramal: Ramal, kmDesde: number, kmHasta: number, mas: object = {}) => ({
  ramal,
  kmDesde,
  kmHasta,
  funcion: "mantenimiento" as const,
  empresa: "vias-del-litoral",
  tipo: "subcontratista" as const,
  acto: "Contrato de subcontratación 4/2026",
  actoFecha: "2026-01-01",
  fundamento: "Subcontratación del ramal",
  autorizacion: { acto: "Resolución del Concedente 9/2025", fecha: "2025-12-01" },
  ...mas,
});
const asignar = async (...datos: Parameters<typeof asignacion>): Promise<string> =>
  (await e.escribir(`${CARGA}/responsables`, asignacion(...datos))).responsableId;

const cargarEstacion = async (ramal: Ramal, enKm: number, mas: object = {}): Promise<string> =>
  (
    await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion(`Parada ${enKm}`, enKm, ramal, mas)],
    })
  ).estaciones[0].estacionId;

let archivos = 0;
const cargarPaso = async (ramal: Ramal, enKm: number, vigenteDesde = "2026-01-01"): Promise<string> => {
  archivos += 1;
  const contenido = planilla("pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3", [
    `${100 + archivos};1;${ramal};${km(enKm)};Paso particular de Juan Pérez;Entre Ríos;Vehicular;Particular;;;;`,
  ]);
  await e.escribir(`${CARGA}/pasos-a-nivel`, {
    ...importacion("urquiza", `pan-${archivos}.csv`, contenido),
    vigenteDesde,
  });
  return (await pasosANivelALaFecha(e.base.db, { fecha: HOY, ramal })).find((p) => p.km === enKm)
    ?.pasoANivelId as string;
};
const cargarObra = async (ramal: Ramal, enKm: number, vigenteDesde = "2026-01-01"): Promise<string> => {
  archivos += 1;
  const contenido = planilla(
    "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
    [`${100 + archivos};1;${ramal};${km(enKm)};Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;`],
  );
  await e.escribir(`${CARGA}/obras-de-arte`, {
    ...importacion("urquiza", `oda-${archivos}.csv`, contenido),
    vigenteDesde,
  });
  return (await obrasDeArteALaFecha(e.base.db, { fecha: HOY, ramal })).find((o) => o.km === enKm)
    ?.obraDeArteId as string;
};

/** Rechaza correr el tramo con la lista de lo que quedaría colgado y no deja nada escrito. */
async function rechazar(cuerpo: ReturnType<typeof pedido>, errores: { campo: string; mensaje?: unknown }[]) {
  const antes = await e.asentados();
  const problema = await e.rechazar(409, PROGRESIVAS, cuerpo);
  expect(problema.codigo).toBe("tramo-con-elementos-encima");
  expect(problema.errores).toEqual(errores.map((x) => ({ mensaje: expect.any(String), ...x })));
  expect(await e.asentados()).toEqual(antes);
  const { versiones } = await e.leer(`/red/tramos/${cuerpo.tramoId}`);
  expect(versiones).toHaveLength(1);
  return problema;
}

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  const filas = Object.entries(RAMALES).flatMap(([ramal, extensiones]) => extensiones.map((x) => [ramal, x] as const));
  await e.escribir(
    `${CARGA}/listados-de-ramales`,
    importacion(
      "urquiza",
      "urquiza-ramales.csv",
      planilla(
        "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
        filas.map(([ramal, [a, b]], i) => `21;${i + 1};${ramal};A – B;${km(a)};${km(b)};${km(10)};;;en operación`),
      ),
    ),
  );
  const { tramos: cargados } = await e.leer(`/red/tramos?fecha=${HOY}&linea=urquiza&limite=100`);
  for (const t of cargados) tramos.set(`${t.ramal}/${t.kmDesde}`, t.tramoId);
});
afterAll(() => e?.cerrar());

describe("lo que cambia de responsable", () => {
  it("REQ-RED-006: el tramo del km 10 al 20 a cargo de un subcontratista no pasa a 15 a 25 (409)", async () => {
    const mantenimiento = await asignar("ejemplo", 10, 20);
    const circulacion = await asignar("ejemplo", 10, 20, { funcion: "circulacion" });
    const problema = await rechazar(pedido("ejemplo", [15, 25]), [
      { campo: `responsables/${circulacion}` },
      { campo: `responsables/${mantenimiento}` },
    ]);
    // Dice qué km cubre hoy y a cuáles va esa misma vía.
    expect(problema.errores[1].mensaje).toMatch(/mantenimiento.*km 10,000 a 20,000.*km 15,000 a 25,000/);
    expect((await responsablesALaFecha(e.base.db, { fecha: HOY, ramal: "ejemplo" })).map((r) => r.kmHasta)).toEqual([
      20, 20,
    ]);
  });

  it("REQ-RED-006: tampoco si la asignación queda dentro del tramo pero sobre otra vía (409)", async () => {
    const id = await asignar("parcial", 12, 14);
    await rechazar(pedido("parcial", [11, 21]), [{ campo: `responsables/${id}` }]);
  });

  it("REQ-RED-006: tampoco si la asignación queda entera fuera del tramo corrido (409)", async () => {
    const id = await asignar("queda-afuera", 10, 14);
    const problema = await rechazar(pedido("queda-afuera", [15, 25]), [{ campo: `responsables/${id}` }]);
    expect(problema.errores[0].mensaje).toContain("km 15,000 a 19,000");
  });

  it("REQ-RED-006: ni si el tramo pasa a los km de una asignación que hoy no lo cubre (409)", async () => {
    const id = await asignar("ajeno", 40, 50, { vigenteHasta: "2026-06-10" });
    await e.base.pool.query("update red_ferroviaria.tramos set vigente_hasta = '2026-04-30' where id = $1", [
      tramos.get("ajeno/40"),
    ]);
    const problema = await rechazar(pedido("ajeno", [35, 45]), [{ campo: `responsables/${id}` }]);
    expect(problema.errores[0].mensaje).toContain("km 40,000 a 45,000");
  });
});

describe("lo que queda fuera de todo tramo", () => {
  it("REQ-RED-003: una estación (409)", async () => {
    const id = await cargarEstacion("estaciones", 12);
    await cargarEstacion("estaciones", 17);
    const problema = await rechazar(pedido("estaciones", [15, 25]), [{ campo: `estaciones/${id}` }]);
    expect(problema.errores[0].mensaje).toContain("km 12,000");
  });

  it("REQ-RED-003: un paso a nivel (409)", async () => {
    const id = await cargarPaso("pasos", 12);
    await cargarPaso("pasos", 17);
    await rechazar(pedido("pasos", [15, 25]), [{ campo: `pasos-a-nivel/${id}` }]);
  });

  it("REQ-RED-003: una obra de arte (409)", async () => {
    const id = await cargarObra("obras", 12);
    await cargarObra("obras", 17);
    await rechazar(pedido("obras", [15, 25]), [{ campo: `obras-de-arte/${id}` }]);
  });

  it("REQ-RED-003: la lista trae todo junto, sin nombres de personas ni de empresas", async () => {
    const responsable = await asignar("todo", 10, 20);
    const parada = await cargarEstacion("todo", 12);
    const paso = await cargarPaso("todo", 13);
    const obra = await cargarObra("todo", 14);
    const problema = await rechazar(pedido("todo", [15, 25]), [
      { campo: `responsables/${responsable}` },
      { campo: `estaciones/${parada}` },
      { campo: `pasos-a-nivel/${paso}` },
      { campo: `obras-de-arte/${obra}` },
    ]);
    expect(JSON.stringify(problema)).not.toMatch(/Juan|Pérez|vias-del-litoral|usuario:|u-concesionario/);
  });

  it("REQ-RED-003: con un tramo de progresivas descendentes, igual (409)", async () => {
    const responsable = await asignar("descendente", 20, 10);
    const parada = await cargarEstacion("descendente", 12);
    await cargarEstacion("descendente", 17);
    await rechazar(pedido("descendente", [25, 15], {}, 20), [
      { campo: `responsables/${responsable}` },
      { campo: `estaciones/${parada}` },
    ]);
  });
});

describe("lo que se puede correr", () => {
  it("REQ-RED-003: un tramo sin nada encima, con su auditoría y su evento, aunque el ramal tenga otras cosas", async () => {
    await cargarEstacion("vacio", 42);
    const antes = await e.asentados();
    const tramo = await e.escribir(PROGRESIVAS, pedido("vacio", [15, 25]));
    expect(tramo).toMatchObject({ kmDesde: 15, kmHasta: 25, vigenteDesde: DIA });
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
  });

  it("REQ-RED-003: lo que ya estaba fuera de todo tramo no lo frena", async () => {
    await cargarEstacion("sin-tramo", 50);
    await e.escribir(PROGRESIVAS, pedido("sin-tramo", [15, 25]));
  });

  it("REQ-RED-003: dos tramos seguidos, de a uno desde el lado hacia el que se corren, corrigiendo solo lo que lista cada 409", async () => {
    const ids = new Map<number, string>();
    for (const enKm of [12, 18, 22, 28]) ids.set(enKm, await cargarEstacion("seguidos", enKm));
    const corregir = (viejo: number) =>
      e.escribir(`${CORRIGE}/km-de-estaciones`, {
        estacionId: ids.get(viejo),
        km: viejo + 5,
        vigenteDesde: DIA,
        motivo,
      });
    const primero = pedido("seguidos", [25, 35], {}, 20);
    const segundo = pedido("seguidos", [15, 25]);
    // Empezar por el otro lado pisa el tramo que todavía no se corrió.
    expect((await e.rechazar(409, PROGRESIVAS, segundo)).codigo).toBe("tramo-superpuesto");

    const problema = await rechazar(primero, [{ campo: `estaciones/${ids.get(22)}` }]);
    expect(problema.detail).toContain("empezando por el que está del lado hacia el que se corren");
    await corregir(22);
    await e.escribir(PROGRESIVAS, primero);
    await corregir(28);

    await rechazar(segundo, [{ campo: `estaciones/${ids.get(12)}` }]);
    await corregir(12);
    await e.escribir(PROGRESIVAS, segundo);
    await corregir(18);
  });

  it("REQ-RED-003: lo que queda justo en un extremo del tramo corrido está adentro", async () => {
    await cargarEstacion("borde", 15);
    await cargarPaso("borde", 20);
    await e.escribir(PROGRESIVAS, pedido("borde", [15, 25]));
  });

  it("REQ-RED-006: invertir el sentido deja en su vía al que cubre el tramo entero, y no al que cubre una parte", async () => {
    // Cubre los dos tramos contiguos: invertir el primero no le cambia la vía.
    await asignar("invertir", 10, 30);
    const parte = await asignar("invertir", 12, 14, { funcion: "circulacion" });
    await cargarEstacion("invertir", 12);
    const problema = await rechazar(pedido("invertir", [20, 10]), [{ campo: `responsables/${parte}` }]);
    expect(problema.errores[0].mensaje).toContain("km 16,000 a 18,000");
    await e.escribir(PROGRESIVAS, pedido("invertir", [30, 20], {}, 20));
  });

  it("REQ-RED-003: en el km que comparten dos tramos, alcanza con que quede en uno; el de al lado no cuenta", async () => {
    await cargarEstacion("contiguos", 20);
    await asignar("contiguos", 20, 30);
    await e.escribir(PROGRESIVAS, pedido("contiguos", [9, 19]));
  });

  it("REQ-RED-003: una estación que ya se corrigió desde ese día a su km nuevo no lo frena", async () => {
    const estacionId = await cargarEstacion("arreglado", 12);
    const pasoANivelId = await cargarPaso("arreglado", 13);
    const obraDeArteId = await cargarObra("arreglado", 14);
    await rechazar(pedido("arreglado", [15, 25]), [
      { campo: `estaciones/${estacionId}` },
      { campo: `pasos-a-nivel/${pasoANivelId}` },
      { campo: `obras-de-arte/${obraDeArteId}` },
    ]);
    const cambio = { caso: "cambio", vigenteDesde: DIA, motivo };
    await e.escribir(`${CORRIGE}/km-de-estaciones`, { estacionId, km: 17, vigenteDesde: DIA, motivo });
    await e.escribir(`${CORRIGE}/datos-de-pasos-a-nivel`, { pasoANivelId, km: 18, ...cambio });
    await e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, { obraDeArteId, km: 19, ...cambio });
    await e.escribir(PROGRESIVAS, pedido("arreglado", [15, 25]));
  });

  it("REQ-RED-006: con la asignación dada de baja desde ese día se corre, y se vuelve a asignar en los km nuevos", async () => {
    const responsableId = await asignar("reasignado", 10, 20);
    await rechazar(pedido("reasignado", [15, 25]), [{ campo: `responsables/${responsableId}` }]);
    await darDeBajaResponsable(
      e.base.db,
      { responsableId, vigenteDesde: DIA, fundamento: "Se corren las progresivas" },
      { actor: "usuario:vyo-1" },
    );
    await e.escribir(PROGRESIVAS, pedido("reasignado", [15, 25]));
    await asignar("reasignado", 15, 25, { vigenteDesde: DIA });
  });
});

describe("lo que empieza después de ese día", () => {
  it("REQ-RED-003 y REQ-RED-006: una estación y una asignación no se arreglan desde antes de empezar; el tramo se corre desde el día siguiente", async () => {
    const inicio = "2026-05-20";
    const siguiente = "2026-05-21";
    const estacionId = await cargarEstacion("empieza-despues", 11, { vigenteDesde: inicio });
    const responsableId = await asignar("empieza-despues", 10, 20, { vigenteDesde: inicio });
    const pasoANivelId = await cargarPaso("empieza-despues", 12, inicio);
    const lista = [{ campo: `responsables/${responsableId}` }, { campo: `estaciones/${estacionId}` }];
    const problema = await rechazar(pedido("empieza-despues", [15, 25]), [
      ...lista,
      { campo: `pasos-a-nivel/${pasoANivelId}` },
    ]);
    expect(problema.detail).toContain("hay que correr el tramo desde uno posterior");

    const corregirEstacion = { estacionId, km: 16, motivo };
    const darDeBaja = (vigenteDesde: string) =>
      darDeBajaResponsable(
        e.base.db,
        { responsableId, vigenteDesde, fundamento: "Se corren las progresivas" },
        { actor: "usuario:vyo-1" },
      );
    for (const vigenteDesde of [DIA, inicio]) {
      await e.rechazar(409, `${CORRIGE}/km-de-estaciones`, { ...corregirEstacion, vigenteDesde });
      await expect(darDeBaja(vigenteDesde)).rejects.toMatchObject({ codigo: "cambio-invalido" });
    }
    await e.escribir(`${CORRIGE}/km-de-estaciones`, { ...corregirEstacion, vigenteDesde: siguiente });
    await darDeBaja(siguiente);
    // El paso, en cambio, se corrige desde su inicio.
    await e.escribir(`${CORRIGE}/datos-de-pasos-a-nivel`, { pasoANivelId, caso: "mal-cargado", km: 17, motivo });

    await rechazar(pedido("empieza-despues", [15, 25]), lista);
    await e.escribir(PROGRESIVAS, pedido("empieza-despues", [15, 25], { vigenteDesde: siguiente }));
  });
});

describe("todos los días en que rige la corrección", () => {
  it("REQ-RED-006: no cuenta la asignación que terminó antes; sí la que termina después, aunque hoy ya no rija, y la que empieza después", async () => {
    await asignar("terminado", 10, 20, { vigenteHasta: DIA });
    const circulacion = (mas: object) => asignar("terminado", 10, 20, { funcion: "circulacion", ...mas });
    const corta = await circulacion({ vigenteHasta: "2026-05-02" });
    const nueva = await circulacion({ vigenteDesde: "2026-05-20" });
    const lista = [corta, nueva].map((id) => ({ campo: `responsables/${id}` }));
    await rechazar(pedido("terminado", [15, 25]), lista);
    await rechazar(pedido("terminado", [15, 25], { vigenteDesde: "2026-05-02" }), lista.slice(1));
  });

  it("REQ-RED-003: cuenta la estación que empieza después, la que ya se dio de baja y la que solo estuvo mal en el medio", async () => {
    const nueva = await cargarEstacion("dias", 11, { vigenteDesde: "2026-05-20" });
    const cerrada = await cargarEstacion("dias", 12);
    await e.base.pool.query("update red.km_de_estaciones set vigente_hasta = '2026-05-10' where estacion = $1", [
      cerrada,
    ]);
    const enElMedio = await cargarEstacion("dias", 18);
    for (const [enKm, vigenteDesde] of [
      [13, "2026-05-15"],
      [19, "2026-06-01"],
    ]) {
      await e.escribir(`${CORRIGE}/km-de-estaciones`, { estacionId: enElMedio, km: enKm, vigenteDesde, motivo });
    }
    const problema = await rechazar(pedido("dias", [15, 25]), [
      { campo: `estaciones/${cerrada}` },
      { campo: `estaciones/${enElMedio}` },
      { campo: `estaciones/${nueva}` },
    ]);
    expect(problema.errores.map((x: { mensaje: string }) => x.mensaje.match(/\d{4}-\d{2}-\d{2}/)?.[0])).toEqual([
      DIA,
      "2026-05-15",
      "2026-05-20",
    ]);
    // Desde un día en que ya no pasa nada de eso, solo frena la que sigue en el km 11.
    await rechazar(pedido("dias", [15, 25], { vigenteDesde: "2026-06-02" }), [{ campo: `estaciones/${nueva}` }]);
  });

  it("REQ-RED-003: cuenta el km que un paso a nivel tuvo entre dos correcciones, y el paso que empieza después", async () => {
    const pasoANivelId = await cargarPaso("km-de-un-paso", 18);
    for (const [enKm, vigenteDesde] of [
      [12, "2026-05-10"],
      [19, "2026-05-20"],
    ]) {
      const cuerpo = { pasoANivelId, caso: "cambio", km: enKm, vigenteDesde, motivo };
      await e.escribir(`${CORRIGE}/datos-de-pasos-a-nivel`, cuerpo);
    }
    const nuevo = await cargarPaso("km-de-un-paso", 11, "2026-06-01");
    const problema = await rechazar(pedido("km-de-un-paso", [15, 25]), [
      { campo: `pasos-a-nivel/${pasoANivelId}` },
      { campo: `pasos-a-nivel/${nuevo}` },
    ]);
    expect(problema.errores[0].mensaje).toMatch(/km 12,000.*2026-05-10/);
  });

  it("REQ-RED-003: cuenta la obra de arte que empieza después del cambio", async () => {
    const id = await cargarObra("obra-nueva", 11, "2026-06-01");
    const problema = await rechazar(pedido("obra-nueva", [15, 25]), [{ campo: `obras-de-arte/${id}` }]);
    expect(problema.errores[0].mensaje).toContain("2026-06-01");
  });

  it("REQ-RED-003 y REQ-RED-006: cuenta lo que empieza después de hoy", async () => {
    const vigenteDesde = "2026-08-01";
    const responsable = await asignar("futuro", 10, 20, { vigenteDesde });
    const parada = await cargarEstacion("futuro", 11, { vigenteDesde });
    const problema = await rechazar(pedido("futuro", [15, 25]), [
      { campo: `responsables/${responsable}` },
      { campo: `estaciones/${parada}` },
    ]);
    for (const { mensaje } of problema.errores) expect(mensaje).toContain(vigenteDesde);
  });

  it("REQ-RED-003: y el que tuvo una obra de arte", async () => {
    const obraDeArteId = await cargarObra("km-de-una-obra", 18);
    for (const [enKm, vigenteDesde] of [
      [12, "2026-05-10"],
      [19, "2026-05-20"],
    ]) {
      const cuerpo = { obraDeArteId, caso: "cambio", km: enKm, vigenteDesde, motivo };
      await e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, cuerpo);
    }
    await rechazar(pedido("km-de-una-obra", [15, 25]), [{ campo: `obras-de-arte/${obraDeArteId}` }]);
    await e.escribir(PROGRESIVAS, pedido("km-de-una-obra", [15, 25], { vigenteDesde: "2026-05-20" }));
  });

  it("REQ-RED-003: si el tramo de al lado se da de baja después, lo del km compartido queda colgado desde ese día", async () => {
    const id = await cargarEstacion("baja", 20);
    await e.base.pool.query("update red_ferroviaria.tramos set vigente_hasta = '2026-06-10' where id = $1", [
      tramos.get("baja/20"),
    ]);
    const problema = await rechazar(pedido("baja", [9, 19]), [{ campo: `estaciones/${id}` }]);
    expect(problema.errores[0].mensaje).toContain("2026-06-10");
  });
});

describe("dos pedidos a la vez", () => {
  const esperando = async () =>
    (
      await e.base.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
          where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`,
      )
    ).rows[0]?.n;
  /** Retiene el candado con que se ordena lo que se escribe en la línea hasta que los dos pedidos lo esperan, en orden. */
  async function aLaVez(pedidos: [string, object][]) {
    const enCurso = await e.base.db.transaction().execute(async (trx) => {
      await candadoDelActaDeTdP("urquiza").execute(trx);
      const respuestas = [];
      for (const [i, [url, cuerpo]] of pedidos.entries()) {
        respuestas.push(e.pedir("POST", USUARIOS.concesionario, url, cuerpo));
        await expect.poll(esperando, { timeout: 5000 }).toBe(i + 1);
      }
      return { respuestas };
    });
    return (await Promise.all(enCurso.respuestas)).map((r) => r.statusCode);
  }

  it("REQ-RED-006: asignar un responsable mientras se corre el tramo: el que llega segundo ve al primero", async () => {
    const responsable = (ramal: Ramal): [string, object] => [
      `${CARGA}/responsables`,
      asignacion(ramal, 10, 20, { vigenteDesde: DIA }),
    ];
    expect(await aLaVez([responsable("primero"), [PROGRESIVAS, pedido("primero", [15, 25])]])).toEqual([201, 409]);
    // Al revés, la asignación ya no cae en la red.
    expect(await aLaVez([[PROGRESIVAS, pedido("segundo", [15, 25])], responsable("segundo")])).toEqual([201, 422]);
  });
});
