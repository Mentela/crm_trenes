// Corrección de atributos de la red por HTTP (T1-379), con el rol `crm_app`: nombre, km de una estación, progresivas de
// un tramo y datos de un paso a nivel, siempre con motivo, sin cambiar la extensión y sin pisar lo que tiene vigencia.
// Los casos van en orden: el del Acta de TdP congela la red y va al final.
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { puntosALaFecha } from "../aplicacion/puntos.ts";
import {
  ANEXO_2_DE_URQUIZA,
  crearEntorno,
  type Entorno,
  estacion,
  HOY,
  importacion,
  PASOS_DE_URQUIZA,
  RAMALES_DE_URQUIZA,
  USUARIOS,
} from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const CORRIGE = "/red/correcciones";
const motivo = "Error de tipeo en la planilla";

let e: Entorno;
let federal: string;
let patio: string;
let posadas: string;
let tramoDeU2: string;
let tramoAlLimite: string;
let ruta14: string;
let sinNombre: string;

const puntoDe = async (id: string, fecha: string) =>
  (await puntosALaFecha(e.base.db, { fecha, ramal: "uc" })).find((p) => p.estacionId === id);
const pasoDe = async (id: string, fecha: string) =>
  (await pasosANivelALaFecha(e.base.db, { fecha, linea: "urquiza" })).find((p) => p.pasoANivelId === id)?.atributos;

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquisa" });
  await e.escribir(`${CARGA}/ramales`, { id: "uc", linea: "urquiza", nombre: "Ramal UC" });
  await e.escribir(`${CARGA}/limites`, {
    ramal: "uc",
    km: 598.199,
    tipo: "fin-de-concesion",
    fuente: "Circular 5, C62",
    vigenteDesde: "2026-01-01",
  });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
    linea: "urquiza",
    estaciones: [
      estacion("Concordia", 231),
      estacion("Federral", 350),
      estacion("Patio Garupá", 580, "uc", { tipo: "patio", limitesDePatio: { kmInicio: 579, kmFin: 581 } }),
      estacion("Posadas", 598),
    ],
  });
  [, federal, patio, posadas] = estaciones.map((x: { estacionId: string }) => x.estacionId);
  await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA);
  const pasos = await pasosANivelALaFecha(e.base.db, { fecha: "2026-02-01", linea: "urquiza" });
  ruta14 = pasos.find((p) => p.km === 240.5)?.pasoANivelId as string;
  sinNombre = pasos.find((p) => p.km === 241.5)?.pasoANivelId as string;
  const { tramos } = await e.leer("/red/tramos?fecha=2026-02-01&linea=urquiza");
  tramoDeU2 = tramos.find((t: { ramal: string }) => t.ramal === "u2").tramoId;
  tramoAlLimite = tramos.find((t: { kmHasta: number }) => t.kmHasta === 598.199).tramoId;
});
afterAll(() => e?.cerrar());

/** Una corrección válida por ruta; ninguna trae motivo. */
const correcciones = (): [ruta: string, cuerpo: object][] => [
  ["nombres", { de: "estacion", id: federal, nombre: "Otro nombre" }],
  ["km-de-estaciones", { estacionId: federal, km: 352, vigenteDesde: "2026-06-01" }],
  [
    "progresivas",
    { tramoId: tramoDeU2, kmDesde: 3.36, kmHasta: 22.038, acto: "Nota AC 8/2026", actoFecha: "2026-05-01" },
  ],
  ["pasos-a-nivel", { pasoANivelId: ruta14, proteccion: "barrera-manual", vigenteDesde: "2026-05-01" }],
  ["datos-sin-dato-de-pasos-a-nivel", { pasoANivelId: sinNombre, denominacion: "Calle Rural 3" }],
];

describe("lo que vale para toda corrección", () => {
  it("REQ-RED-001: sin motivo responde 422 y no queda nada asentado", async () => {
    const antes = await e.asentados();
    for (const [ruta, cuerpo] of correcciones()) {
      for (const sin of [{}, { motivo: "" }, { motivo: "   " }]) {
        const problema = await e.rechazar(422, `${CORRIGE}/${ruta}`, { ...cuerpo, ...sin });
        expect(problema.type, ruta).toContain("motivo-obligatorio");
      }
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-001: otro rol, otra empresa u otro alcance responden 403; sin token, 401; mal formada, 400", async () => {
    const antes = await e.asentados();
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano } = USUARIOS;
    for (const [ruta, cuerpo] of correcciones()) {
      const url = `${CORRIGE}/${ruta}`;
      for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano]) {
        const r = await e.pedir("POST", quien, url, { ...cuerpo, motivo });
        expect(r.statusCode, `${ruta} con ${quien.id}: ${r.body}`).toBe(403);
      }
      await e.rechazar(401, url, { ...cuerpo, motivo }, null);
      await e.rechazar(400, url, { motivo });
      await e.rechazar(400, url, { ...cuerpo, motivo: { texto: motivo } });
      await e.rechazar(400, url, { ...cuerpo, motivo: "a\u0000b" });
    }
    // Lo del ramal UC, con alcance solo sobre el U2.
    for (const [ruta, cuerpo] of correcciones().filter(([r]) => r !== "progresivas")) {
      await e.rechazar(403, `${CORRIGE}/${ruta}`, { ...cuerpo, motivo }, USUARIOS.soloU2);
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-001: lo que no está en la red responde 404", async () => {
    const id = "999999";
    await e.rechazar(404, `${CORRIGE}/nombres`, { de: "estacion", id, nombre: "X", motivo });
    await e.rechazar(404, `${CORRIGE}/nombres`, { de: "estacion", id: "federal", nombre: "X", motivo });
    await e.rechazar(404, `${CORRIGE}/nombres`, { de: "ramal", id: "zz", nombre: "X", motivo });
    await e.rechazar(404, `${CORRIGE}/nombres`, { de: "linea", id: "san-martin", nombre: "X", motivo });
    await e.rechazar(404, `${CORRIGE}/km-de-estaciones`, {
      estacionId: id,
      km: 1,
      vigenteDesde: "2026-06-01",
      motivo,
    });
    await e.rechazar(404, `${CORRIGE}/pasos-a-nivel`, {
      pasoANivelId: id,
      zonaUrbana: true,
      vigenteDesde: "2026-06-01",
      motivo,
    });
  });
});

describe("la forma de lo que se corrige", () => {
  it("REQ-RED-033: un `null`, o un número o un sí/no mandado como texto, responde 400 y no se guarda como 0 ni como «no»", async () => {
    const antes = await e.asentados();
    const km = { estacionId: federal, vigenteDesde: "2026-06-01", motivo };
    for (const valor of [null, "352", true]) {
      await e.rechazar(400, `${CORRIGE}/km-de-estaciones`, { ...km, km: valor });
    }
    const progresivas = { tramoId: tramoDeU2, acto: "Nota AC 8/2026", actoFecha: "2026-05-01", motivo };
    await e.rechazar(400, `${CORRIGE}/progresivas`, { ...progresivas, kmDesde: null, kmHasta: 18.678 });
    const paso = { pasoANivelId: ruta14, vigenteDesde: "2026-05-01", motivo };
    for (const campo of ["zonaUrbana", "senalP1", "senalP3"]) {
      for (const valor of [null, "true", "false", 0]) {
        await e.rechazar(400, `${CORRIGE}/pasos-a-nivel`, { ...paso, [campo]: valor });
      }
    }
    expect(await e.asentados()).toEqual(antes);
    expect((await pasoDe(ruta14, HOY))?.zonaUrbana).toMatchObject({ sinDato: true });
  });

  it("REQ-RED-033: un id con ceros adelante responde 400: la historia no queda en otro recurso", async () => {
    const antes = await e.asentados();
    for (const [ruta, cuerpo] of correcciones().filter(([r]) => r !== "nombres")) {
      const [campo, id] = Object.entries(cuerpo)[0] as [string, string];
      await e.rechazar(400, `${CORRIGE}/${ruta}`, { ...cuerpo, [campo]: `00${id}`, motivo });
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: una corrección no rige desde después de hoy: un año mal escrito bloquearía las siguientes (422)", async () => {
    const antes = await e.asentados();
    for (const [ruta, cuerpo] of correcciones().filter(
      ([r]) => !["nombres", "datos-sin-dato-de-pasos-a-nivel"].includes(r),
    )) {
      for (const vigenteDesde of ["2062-06-01", "2026-06-16"]) {
        const problema = await e.rechazar(422, `${CORRIGE}/${ruta}`, { ...cuerpo, vigenteDesde, motivo });
        expect(problema.errores, ruta).toMatchObject([{ campo: "vigenteDesde" }]);
      }
    }
    expect(await e.asentados()).toEqual(antes);
  });
});

describe("POST /red/correcciones/nombres", () => {
  it("REQ-RED-001: corrige el nombre; el anterior y el motivo quedan en la auditoría y sale el evento", async () => {
    const corregido = await e.escribir(`${CORRIGE}/nombres`, {
      de: "estacion",
      id: federal,
      nombre: "Federal",
      motivo,
    });
    const datos = {
      de: "estacion",
      id: federal,
      linea: "urquiza",
      ramal: "uc",
      anterior: "Federral",
      nombre: "Federal",
      motivo,
    };
    expect(corregido).toEqual(datos);
    expect(await e.ultimoEvento()).toMatchObject({ tipo: "red-ferroviaria.nombre-corregido", datos });
    const auditoria = await e.auditoriaDe(`red.estacion/${federal}`);
    expect(auditoria.at(-1)).toMatchObject({ actor: "usuario:u-concesionario", accion: "corregir-nombre" });
    expect(JSON.stringify(auditoria.at(-1)?.antes)).toContain("Federral");
    expect(JSON.stringify(auditoria.at(-1)?.despues)).toContain(motivo);
  });

  it("REQ-RED-001: repetir la corrección, o usar el nombre de otra estación del ramal, responde 409", async () => {
    const antes = await e.asentados();
    await e.rechazar(409, `${CORRIGE}/nombres`, { de: "estacion", id: federal, nombre: "Federal", motivo });
    await e.rechazar(409, `${CORRIGE}/nombres`, { de: "estacion", id: federal, nombre: "Concordia", motivo });
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-001: el nombre de una línea pide alcance sobre la línea entera, no sobre un ramal", async () => {
    const cuerpo = { de: "linea", id: "urquiza", nombre: "Urquiza", motivo };
    await e.rechazar(403, `${CORRIGE}/nombres`, cuerpo, USUARIOS.soloU2);
    await e.escribir(`${CORRIGE}/nombres`, { de: "ramal", id: "u2", nombre: "Ramal U-2", motivo }, USUARIOS.soloU2);
    expect(await e.escribir(`${CORRIGE}/nombres`, cuerpo)).toMatchObject({ anterior: "Urquisa", ramal: null });
    const { lineas } = await e.leer("/red/ramales");
    expect(lineas[0]).toMatchObject({ nombre: "Urquiza" });
  });

  it("REQ-RED-004: el anexo 2 que imprime el nombre viejo encuentra la estación corregida y no la duplica", async () => {
    // «FEDERRAL» del anexo es la estación que ahora se llama Federal.
    const primera = await e.escribir(`${CARGA}/coordenadas-de-estaciones`, ANEXO_2_DE_URQUIZA);
    expect(primera).toMatchObject({ nuevos: 2, informe: { filas: { cargadas: 2, observadas: 1, rechazadas: 0 } } });
    // Se carga, pero el informe lo dice: la fila podría ser de otra estación todavía sin cargar.
    expect(primera.informe.entradas).toMatchObject([
      { fila: 2, estado: "observada", motivo: "nombre-anterior", texto: expect.stringContaining("FEDERRAL") },
    ]);
    expect(primera.informe.entradas[0].detalle).toMatch(/«FEDERRAL».*«Federal»/);
    expect((await e.ultimoEvento())?.datos).toMatchObject({ filas: { observadas: 1 } });
    // Se corrige otra vez con las coordenadas ya cargadas: reimportar no las pierde ni agrega nada.
    await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: federal, nombre: "Federal (ER)", motivo });
    expect(await e.escribir(`${CARGA}/coordenadas-de-estaciones`, ANEXO_2_DE_URQUIZA)).toMatchObject({
      nuevos: 0,
      informe: primera.informe,
    });
    await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: federal, nombre: "Federal", motivo });
    expect((await puntoDe(federal, "2026-02-01"))?.coordenadas).toMatchObject({ latitud: -30.95 });
    expect(await puntosALaFecha(e.base.db, { fecha: "2026-02-01", ramal: "uc" })).toHaveLength(4);
  });

  it("REQ-RED-004: repetir la carga con el nombre viejo responde 409 y dice cuál es", async () => {
    const problema = await e.rechazar(409, `${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("Federral", 350)],
    });
    expect(problema.detail).toContain(`es la estación ${federal}, que ahora se llama Federal`);
  });

  it("REQ-RED-004: si el anexo trae el nombre viejo y el nuevo, la fila del viejo se rechaza y el informe dice por qué", async () => {
    await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: posadas, nombre: "Posadas Central", motivo });
    const contenido = [
      "pagina;fila;nombre;ramal;latitud;longitud",
      `56;1;POSADAS;UC;27°22'00" S;55°54'00" O`,
      `56;2;POSADAS CENTRAL;UC;27°23'00" S;55°55'00" O`,
      `56;3;APÓSTOLES;UC;27°54'00" S;55°46'00" O`,
      "",
    ].join("\n");
    const { nuevos, informe } = await e.escribir(
      `${CARGA}/coordenadas-de-estaciones`,
      importacion("urquiza", "urquiza-anexo2-p56.csv", contenido),
    );
    expect(nuevos).toBe(1);
    expect(informe.entradas).toMatchObject([
      { fila: 1, motivo: "duplicado", detalle: expect.stringContaining("nombre anterior de la estación Posadas") },
      { fila: 3, motivo: "punto-desconocido", detalle: expect.stringContaining("anterior a una corrección") },
    ]);
  });

  it("REQ-RED-004: con dos nombres anteriores de la misma estación, repetir el archivo da el mismo informe", async () => {
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [estacion("Chajary", 400)],
    });
    const id = estaciones[0].estacionId;
    await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id, nombre: "Chajari", motivo });
    await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id, nombre: "Chajarí Norte", motivo });
    const contenido = [
      "pagina;fila;nombre;ramal;latitud;longitud",
      `57;1;CHAJARY;UC;30°45'00" S;57°59'00" O`,
      `57;2;CHAJARI;UC;30°46'00" S;57°58'00" O`,
      "",
    ].join("\n");
    const archivo = importacion("urquiza", "urquiza-anexo2-p57.csv", contenido);
    const primera = await e.escribir(`${CARGA}/coordenadas-de-estaciones`, archivo);
    expect(primera).toMatchObject({ nuevos: 1, informe: { filas: { cargadas: 1, observadas: 1, rechazadas: 1 } } });
    expect(await e.escribir(`${CARGA}/coordenadas-de-estaciones`, archivo)).toMatchObject({
      nuevos: 0,
      informe: primera.informe,
    });
  });
});

describe("POST /red/correcciones/km-de-estaciones", () => {
  it("REQ-RED-033: corrige el km desde una fecha; a la fecha anterior se lee el que regía", async () => {
    const corregido = await e.escribir(`${CORRIGE}/km-de-estaciones`, {
      estacionId: federal,
      km: 351.25,
      vigenteDesde: "2026-06-01",
      motivo,
    });
    const datos = {
      estacionId: federal,
      linea: "urquiza",
      ramal: "uc",
      kmAnterior: 350,
      km: 351.25,
      vigenteDesde: "2026-06-01",
    };
    expect(corregido).toEqual(datos);
    expect((await puntoDe(federal, "2026-05-31"))?.km).toBe(350);
    expect((await puntoDe(federal, "2026-06-01"))?.km).toBe(351.25);
    // De antes de hoy: queda marcada como retroactiva.
    expect(await e.ultimoEvento()).toMatchObject({
      tipo: "red-ferroviaria.km-de-estacion-corregido",
      datos: { ...datos, cambio: { fundamento: motivo, retroactivo: true } },
    });
    expect((await e.auditoriaDe(`red.estacion/${federal}`)).at(-1)).toMatchObject({
      accion: "corregir-km",
      antes: { km: 350 },
      despues: { km: 351.25, motivo },
    });
  });

  it("REQ-RED-033: repetirla, o fecharla antes que la vigente, responde 409", async () => {
    const cuerpo = { estacionId: federal, km: 351.25, vigenteDesde: "2026-06-01", motivo };
    await e.rechazar(409, `${CORRIGE}/km-de-estaciones`, cuerpo);
    await e.rechazar(409, `${CORRIGE}/km-de-estaciones`, { ...cuerpo, km: 352, vigenteDesde: "2026-05-01" });
  });

  it("REQ-RED-007: no pasa una estación al otro lado de un límite ni saca un patio de los suyos (422)", async () => {
    const pasada = await e.rechazar(422, `${CORRIGE}/km-de-estaciones`, {
      estacionId: posadas,
      km: 600,
      vigenteDesde: "2026-06-01",
      motivo,
    });
    expect(pasada.type).toContain("cambio-de-extension");
    const cuerpo = { estacionId: patio, vigenteDesde: "2026-06-01", motivo };
    await e.rechazar(422, `${CORRIGE}/km-de-estaciones`, { ...cuerpo, km: 582 });
    await e.escribir(`${CORRIGE}/km-de-estaciones`, { ...cuerpo, km: 579.5 });
  });

  it("REQ-RED-033: una estación dada de baja no vuelve por una corrección de km (422)", async () => {
    await e.base.pool.query("update red.km_de_estaciones set vigente_hasta = '2026-06-10' where estacion = $1", [
      posadas,
    ]);
    await e.rechazar(422, `${CORRIGE}/km-de-estaciones`, {
      estacionId: posadas,
      km: 597,
      vigenteDesde: "2026-06-12",
      motivo,
    });
    expect(await puntoDe(posadas, "2026-06-12")).toBeUndefined();
  });
});

describe("POST /red/correcciones/progresivas", () => {
  const cuerpo = () => ({
    tramoId: tramoDeU2,
    kmDesde: 3.36,
    kmHasta: 22.038,
    acto: "Nota AC 8/2026",
    actoFecha: "2026-05-01",
    motivo,
  });

  it("REQ-RED-003: corre las progresivas sin cambiar el largo; a la fecha anterior se leen las viejas", async () => {
    const tramo = await e.escribir(`${CORRIGE}/progresivas`, cuerpo());
    expect(tramo).toMatchObject({ kmDesde: 3.36, kmHasta: 22.038, vigenteDesde: "2026-05-01" });
    expect(tramo.cambio).toMatchObject({ fundamento: motivo });
    expect(tramo.cambio).not.toHaveProperty("autor");
    const { versiones } = await e.leer(`/red/tramos/${tramoDeU2}`);
    expect(versiones.map((v: { kmDesde: number }) => v.kmDesde)).toEqual([3.35, 3.36]);
    const { tramos } = await e.leer("/red/tramos?fecha=2026-04-30&ramal=u2");
    expect(tramos[0]).toMatchObject({ kmDesde: 3.35, kmHasta: 22.028 });
    await e.rechazar(409, `${CORRIGE}/progresivas`, cuerpo());
  });

  it("REQ-RED-007: el tramo corrido entero más allá de un límite, con el mismo largo, es un cambio de extensión (422)", async () => {
    const antes = await e.asentados();
    // Termina en el límite del km 598,199: pasaría a empezar en él.
    for (const [kmDesde, kmHasta] of [
      [598.199, 613.998],
      [600, 615.799],
    ]) {
      const problema = await e.rechazar(422, `${CORRIGE}/progresivas`, {
        ...cuerpo(),
        tramoId: tramoAlLimite,
        kmDesde,
        kmHasta,
      });
      expect(problema.type).toContain("cambio-de-extension");
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-003: otro largo es un cambio de extensión (422)", async () => {
    const problema = await e.rechazar(422, `${CORRIGE}/progresivas`, {
      ...cuerpo(),
      kmHasta: 22.039,
      actoFecha: "2026-06-01",
    });
    expect(problema.type).toContain("cambio-de-extension");
  });
});

describe("correcciones de un paso a nivel", () => {
  it("REQ-RED-013: cambia la protección y las señales desde una fecha; a la anterior se lee lo que regía", async () => {
    const corregido = await e.escribir(`${CORRIGE}/pasos-a-nivel`, {
      pasoANivelId: ruta14,
      proteccion: "barrera-manual",
      senalP1: true,
      vigenteDesde: "2026-05-01",
      motivo,
    });
    expect(corregido).toMatchObject({ pasoANivelId: ruta14, proteccion: "barrera-manual", senalP1: true });
    expect(corregido).not.toHaveProperty("cambio");
    expect((await pasoDe(ruta14, "2026-04-30"))?.senalP1).not.toBe(true);
    expect(await pasoDe(ruta14, "2026-05-01")).toMatchObject({ proteccion: "barrera-manual", senalP1: true });
    await e.rechazar(409, `${CORRIGE}/pasos-a-nivel`, {
      pasoANivelId: ruta14,
      proteccion: "barrera-manual",
      senalP1: true,
      vigenteDesde: "2026-05-01",
      motivo,
    });
  });

  it("REQ-RED-013: completa lo que el anexo dejó sin dato, una sola vez", async () => {
    const cuerpo = { pasoANivelId: sinNombre, denominacion: "Calle Rural 3", motivo };
    expect(await e.escribir(`${CORRIGE}/datos-sin-dato-de-pasos-a-nivel`, cuerpo)).toMatchObject({
      pasoANivelId: sinNombre,
      fundamento: motivo,
    });
    await e.rechazar(409, `${CORRIGE}/datos-sin-dato-de-pasos-a-nivel`, cuerpo);
    // Un valor que ya está no se cambia por acá: no guarda versiones.
    await e.rechazar(422, `${CORRIGE}/datos-sin-dato-de-pasos-a-nivel`, { ...cuerpo, denominacion: "Otra" });
  });
});

describe("después del Acta de TdP", () => {
  it("REQ-RED-022: se puede corregir un nombre y el inventario congelado no cambia", async () => {
    await registrarActaDeTdP(
      e.base.db,
      { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP Urquiza" },
      { actor: "usuario:vyo-1" },
      relojFijo(`${HOY}T18:00:00Z`),
    );
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    expect(congelado?.verificacion.coincide).toBe(true);
    for (const [de, id, nombre] of [
      ["linea", "urquiza", "General Urquiza"],
      ["ramal", "uc", "Troncal Urquiza"],
      ["estacion", federal, "Federal Norte"],
    ]) {
      await e.escribir(`${CORRIGE}/nombres`, { de, id, nombre, motivo });
    }
    await e.escribir(`${CORRIGE}/pasos-a-nivel`, {
      pasoANivelId: ruta14,
      zonaUrbana: true,
      vigenteDesde: HOY,
      motivo,
    });
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);
  });
});
