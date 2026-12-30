// Dar de baja una estación, un paso a nivel, una obra de arte o un segmento de capa mal cargado, y ver lo que se sacó y se
// corrigió antes del acta (T1-514), por la ruta y con `crm_app`. Circular 5, C62; contrato 5.4.2 y 9.6.7. HOY es 2026-06-15 y
// todo rige desde el 2026-01-01. Cada caso usa su ramal; los del acta congelan la red y van al final.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarActivo, tableroDeLaCarga } from "../aplicacion/activos.ts";
import { asignarAutoridadVialDePaso, registrarSenalColocada } from "../aplicacion/autoridadVial.ts";
import { darDeBajaPasoANivel } from "../aplicacion/bajaDePasoANivel.ts";
import { atributosALaFecha, cambiarClaseDeVia, registrarSegmentoDeCapa } from "../aplicacion/capas.ts";
import {
  condicionesLegalesALaFecha,
  historiaLegalDelPasoANivel,
  registrarAccionLegalDePaso,
} from "../aplicacion/condicionLegal.ts";
import { candadoDelActaDeTdP, elementosDeLaRedALaFecha, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { calificarObraDeArte, obrasDeArteALaFecha } from "../aplicacion/obrasDeArte.ts";
import { cambiarAtributosDePasoANivel, pasoANivelPorId, pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { estacionesCercanas, puntosALaFecha } from "../aplicacion/puntos.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const TRAMOS = `${CARGA}/bajas-de-tramos`;
const ESTACIONES = `${CARGA}/bajas-de-estaciones`;
const PASOS = `${CARGA}/bajas-de-pasos-a-nivel`;
const OBRAS = `${CARGA}/bajas-de-obras-de-arte`;
const SEGMENTOS = `${CARGA}/bajas-de-segmentos-de-capa`;
const motivo = "Es de otra concesión: la lámina decía otro ramal";
const DESDE = "2026-01-01";
const FECHAS = [DESDE, "2026-03-01", HOY, "2030-01-01"];
const ACTOR = { actor: "usuario:u-concesionario" };
const reloj = relojFijo(`${HOY}T15:00:00Z`);

const km = (n: number) => n.toFixed(3).replace(".", ",");
const planilla = (nombre: string, encabezado: string, filas: string[]) =>
  importacion("urquiza", nombre, [encabezado, ...filas, ""].join("\n"));
const deRamales = (ramal: string, pagina: number, filas: [number, number][]) =>
  planilla(
    `ramales-${pagina}.csv`,
    "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
    filas.map(([a, b], i) => `${pagina};${i + 1};${ramal};A – B;${km(a)};${km(b)};${km(b - a)};;;en operación`),
  );
const dePasos = (ramal: string, pagina: number, enKm: number[]) =>
  planilla(
    `pan-${pagina}.csv`,
    "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
    enKm.map((n, i) => `${pagina};${i + 1};${ramal};${km(n)};Paso de Juan Pérez;Entre Ríos;Vehicular;Particular;;;;`),
  );
const deObras = (ramal: string, pagina: number, enKm: number[]) =>
  planilla(
    `oda-${pagina}.csv`,
    "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
    enKm.map((n, i) => `${pagina};${i + 1};${ramal};${km(n)};Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;`),
  );
/** Una fila del anexo III con cuatro capas; sin `exigida`, la clase queda sin la suya. */
const delAnexoIII = (ramal: string, pagina: number, filas: [number, number, string][]) =>
  planilla(
    `anexo3-${pagina}.csv`,
    "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
    filas.map(([a, b, e], i) => `${pagina};${i + 1};${ramal};A – B;;${km(a)};${km(b)};${km(b - a)};20;30;II;ML;${e}`),
  );
const deActivos = (ramal: string, pagina: number, desde: number, hasta: number) =>
  planilla(
    `lineales-${pagina}.csv`,
    "pagina;fila;ramal;via;km_desde;km_hasta;longitud;division;corredor;categoria;nombre;conservacion;balasto;perfil_riel;durmientes_por_km;toneladas_por_eje",
    [
      `${pagina};1;${ramal};;${km(desde)};${km(hasta)};${km(hasta - desde)};5;Troncal;U.(B);A – B;Bueno;Piedra;42,18;1.500;20`,
    ],
  );

/** Un almacén de mentira: acá solo importa que el acta quede registrada. */
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => ({
    ...{ clave, version: "1", huella: huellaSha256(contenido), tamano: contenido.length, retenidoHasta: new Date() },
  }),
} as unknown as Almacen;

let e: Entorno;
beforeAll(async () => {
  e = await crearEntorno({ almacen });
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
});
afterAll(() => e?.cerrar());

const importar = (ruta: string, cuerpo: object) => e.escribir(`${CARGA}/${ruta}`, cuerpo);
const ramalConTramo = (ramal: string, pagina: number, filas: [number, number][] = [[0, 100]]) =>
  importar("listados-de-ramales", deRamales(ramal, pagina, filas));
const tramoDe = async (ramal: string): Promise<string> =>
  (await e.leer(`/red/tramos?fecha=${HOY}&ramal=${ramal}`)).tramos[0]?.tramoId;
const cargarEstacion = async (ramal: string, enKm: number, nombre = `Parada ${ramal} ${enKm}`): Promise<string> =>
  (await importar("estaciones", { linea: "urquiza", estaciones: [estacion(nombre, enKm, ramal)] })).estaciones[0]
    .estacionId;
const cargarPaso = async (ramal: string, pagina: number, enKm = 10): Promise<string> => {
  await importar("pasos-a-nivel", dePasos(ramal, pagina, [enKm]));
  return (await pasosDe(ramal))[0] as string;
};
const cargarObra = async (ramal: string, pagina: number, enKm = 20): Promise<string> => {
  await importar("obras-de-arte", deObras(ramal, pagina, [enKm]));
  return (await obrasDe(ramal))[0] as string;
};
const pasosDe = async (ramal: string, fecha = HOY) =>
  (await pasosANivelALaFecha(e.base.db, { fecha, ramal })).map((p) => p.pasoANivelId);
const obrasDe = async (ramal: string, fecha = HOY) =>
  (await obrasDeArteALaFecha(e.base.db, { fecha, ramal })).map((o) => o.obraDeArteId);
type Segmento = { segmentoId: string; versionId: string; capa: string; kmDesde: number };
const segmentosDe = async (ramal: string, fecha = HOY): Promise<Segmento[]> =>
  (await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${fecha}`)).segmentos;
const segmentoDe = async (ramal: string, capa: string) =>
  (await segmentosDe(ramal)).find((s) => s.capa === capa) as Segmento;
const cargarSegmento = async (ramal: string, capa: string, valor: object, mas: object = {}): Promise<string> =>
  (
    await importar("segmentos-de-capa", {
      ...{ ramal, capa, kmDesde: 0, kmHasta: 50, valor, vigenteDesde: DESDE, fundamento: "Inventario inicial" },
      ...mas,
    })
  ).segmentoId;
const bajas = async (quien?: Parameters<Entorno["leer"]>[1], mas = "") =>
  e.leer(`/red/bajas-y-correcciones?linea=urquiza${mas}`, quien);

/** Rechaza y comprueba que no quedó nada escrito. */
async function rechazar(estado: number, url: string, cuerpo: object, codigo: string, quien = USUARIOS.concesionario) {
  const foto = async () => {
    const { rows } = await sql`
      select (select count(*) from red_ferroviaria.cambios) as cambios,
             (select count(*) from red_ferroviaria.bajas_de_elementos) as bajas,
             (select count(*) from red_ferroviaria.segmentos_de_capa where reemplazada_por is not null) as versiones`.execute(
      e.base.db,
    );
    return { ...(await e.asentados()), ...(rows[0] as object) };
  };
  const antes = await foto();
  const r = await e.rechazar(estado, url, cuerpo, quien);
  expect(r.codigo).toBe(codigo);
  expect(await foto()).toEqual(antes);
  return r;
}
const campos = (r: { errores: { campo: string }[] }) => r.errores.map((x) => x.campo);

describe("dar de baja una estación", () => {
  it("REQ-RED-007: no cuenta a ninguna fecha, queda con motivo y autor, y el evento no los lleva", async () => {
    await ramalConTramo("a1", 1);
    const estacionId = await cargarEstacion("a1", 40);
    await rechazar(422, ESTACIONES, { estacionId }, "motivo-obligatorio");
    await rechazar(422, ESTACIONES, { estacionId, motivo: "  " }, "motivo-obligatorio");
    const coordenadas = planilla("anexo2-a1.csv", "pagina;fila;nombre;ramal;latitud;longitud", [
      `61;1;Parada a1 40;A1;31°23'30" S;58°01'12" O`,
    ]);
    expect((await importar("coordenadas-de-estaciones", coordenadas)).nuevos).toBe(1);

    const r = await e.escribir(ESTACIONES, { estacionId, motivo });
    expect(r).toEqual({
      ...{ tipo: "estacion", elementoId: estacionId, linea: "urquiza", ramal: "a1", kmDesde: 40, kmHasta: 40 },
      ...{ capa: null, vigenteDesde: DESDE, pagina: null, fila: null, motivo },
    });
    for (const fecha of FECHAS) {
      expect(await puntosALaFecha(e.base.db, { fecha, ramal: "a1" }), fecha).toEqual([]);
      expect(await estacionesCercanas(e.base.db, { fecha, ramal: "a1", km: 40, distanciaKm: 50 }), fecha).toEqual([]);
    }
    expect(JSON.stringify(await e.leer(`/red/ficha?fecha=${HOY}&ramal=a1&km=40`))).not.toContain("Parada a1");

    expect((await e.auditoriaDe(`red-ferroviaria.punto/${estacionId}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "dar-de-baja-por-mal-cargado",
      antes: { nombre: "Parada a1 40", km: [{ km: 40 }] },
      despues: { motivo, kmDesde: 40 },
    });
    const evento = await e.ultimoEvento();
    expect(evento).toEqual({
      tipo: "red-ferroviaria.elemento-dado-de-baja",
      datos: {
        ...{ tipo: "estacion", elementoId: estacionId, linea: "urquiza", ramal: "a1", kmDesde: 40, kmHasta: 40 },
        ...{ capa: null, vigenteDesde: DESDE },
      },
    });
    // Sigue en la base: nada se borró.
    const { rows } = await sql`select nombre from red.estaciones where id = ${estacionId}::bigint`.execute(e.base.db);
    expect(rows).toEqual([{ nombre: "Parada a1 40" }]);

    // Lo que la nombra responde como si no estuviera, y repetir la baja, que ya se hizo.
    await rechazar(409, ESTACIONES, { estacionId, motivo }, "conflicto");
    await rechazar(404, ESTACIONES, { estacionId: "999999", motivo }, "no-encontrado");
    await e.rechazar(404, "/red/correcciones/km-de-estaciones", { estacionId, km: 41, vigenteDesde: HOY, motivo });
    await e.rechazar(404, "/red/correcciones/nombres", { de: "estacion", id: estacionId, nombre: "Otra", motivo });
  });

  it("REQ-RED-004: ni las coordenadas ni la carga la traen de vuelta, y se dice por qué", async () => {
    await ramalConTramo("a2", 2);
    const estacionId = await cargarEstacion("a2", 40);
    const filas = [`62;1;Parada a2 40;A2;31°23'30" S;58°01'12" O`];
    const archivo = (nombre: string, f: string[]) => planilla(nombre, "pagina;fila;nombre;ramal;latitud;longitud", f);
    expect((await importar("coordenadas-de-estaciones", archivo("a2.csv", filas))).nuevos).toBe(1);
    const calibracion = async () =>
      JSON.stringify(await e.leer(`/red/relevar/calibracion?fecha=${HOY}&umbralM=50&ramal=a2`));
    expect(await calibracion()).toContain("Parada a2 40");
    await e.escribir(ESTACIONES, { estacionId, motivo });
    expect(await calibracion()).not.toContain("Parada a2 40");
    // La fila que ya estaba cargada, y otra que la nombra.
    for (const cuerpo of [
      archivo("a2.csv", filas),
      archivo("a2-bis.csv", [(filas[0] as string).replace("62;1", "62;2")]),
    ]) {
      const r = await importar("coordenadas-de-estaciones", cuerpo);
      expect(r).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 0, rechazadas: 1 } } });
      expect(r.informe.entradas).toMatchObject([{ estado: "rechazada", motivo: "dado-de-baja" }]);
      expect(r.informe.entradas[0].detalle).toContain(estacionId);
      expect(JSON.stringify(r.informe)).not.toContain(motivo);
      expect((await importar("coordenadas-de-estaciones", cuerpo)).informe).toEqual(r.informe);
    }
    // El nombre sigue ocupado: 409 que lo dice, y no un error de la base.
    const otra = { linea: "urquiza", estaciones: [estacion("Parada a2 40", 45, "a2")] };
    expect((await e.rechazar(409, `${CARGA}/estaciones`, otra)).detail).toContain("se dio de baja por mal cargada");
    await cargarEstacion("a2", 45, "Parada a2 correcta");
  });

  it("REQ-RED-004: con el nombre corregido antes de la baja, repetir la carga original tampoco la trae de vuelta", async () => {
    await ramalConTramo("a3", 3);
    const estacionId = await cargarEstacion("a3", 40, "Federl");
    const corregir = (nombre: string) =>
      e.escribir("/red/correcciones/nombres", { de: "estacion", id: estacionId, nombre, motivo: "Errata" });
    await corregir("Federal");
    const original = { linea: "urquiza", estaciones: [estacion("Federl", 40, "a3")] };
    expect((await e.rechazar(409, `${CARGA}/estaciones`, original)).detail).toContain("ahora se llama Federal");
    await e.escribir(ESTACIONES, { estacionId, motivo });

    for (const nombre of ["Federl", "FEDERL"]) {
      const { detail } = await e.rechazar(409, `${CARGA}/estaciones`, {
        ...original,
        estaciones: [estacion(nombre, 40, "a3")],
      });
      expect(detail).toContain("se dio de baja por mal cargada");
      expect(detail).toContain(estacionId);
      expect(detail).not.toContain(motivo);
    }
    expect(await puntosALaFecha(e.base.db, { fecha: HOY, ramal: "a3" })).toEqual([]);

    // El anexo 2 que la nombra como antes, en una fila que nunca se cargó: lo dice, y no pide cargarla.
    const filas = `63;1;Federl;A3;31°23'30" S;58°01'12" O`;
    const anexo = planilla("a3.csv", "pagina;fila;nombre;ramal;latitud;longitud", [filas]);
    const r = await importar("coordenadas-de-estaciones", anexo);
    expect(r).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 0, rechazadas: 1 } } });
    expect(r.informe.entradas).toMatchObject([{ estado: "rechazada", motivo: "dado-de-baja" }]);
    expect(r.informe.entradas[0].detalle).toContain(estacionId);
    expect((await importar("coordenadas-de-estaciones", anexo)).informe).toEqual(r.informe);

    // En otro km es otra estación: se carga, y la fila del anexo es de ella.
    const otra = await cargarEstacion("a3", 45, "Federl");
    expect((await importar("coordenadas-de-estaciones", anexo)).nuevos).toBe(1);
    const puntos = await puntosALaFecha(e.base.db, { fecha: HOY, ramal: "a3" });
    expect(puntos).toMatchObject([
      { estacionId: otra, nombre: "Federl", km: 45, coordenadas: { origen: { pagina: 63, fila: 1 } } },
    ]);
  });

  it("REQ-RED-012: la posición de una estación dada de baja no va a otra que antes se llamaba como ella", async () => {
    await ramalConTramo("a4", 4);
    const central = await cargarEstacion("a4", 80, "Retiro");
    await e.escribir("/red/correcciones/nombres", { de: "estacion", id: central, nombre: "Central", motivo: "Errata" });
    const retiro = await cargarEstacion("a4", 5, "Retiro");
    await e.escribir(ESTACIONES, { estacionId: retiro, motivo });
    const anexo = planilla("a4.csv", "pagina;fila;nombre;ramal;latitud;longitud", [
      `64;1;RETIRO;A4;31°23'30" S;58°01'12" O`,
    ]);
    const r = await importar("coordenadas-de-estaciones", anexo);
    expect(r).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 0, rechazadas: 1 } } });
    expect(r.informe.entradas).toMatchObject([{ estado: "rechazada", motivo: "dado-de-baja" }]);
    expect(r.informe.entradas[0].detalle).toContain(retiro);
    expect((await importar("coordenadas-de-estaciones", anexo)).informe).toEqual(r.informe);
    expect(await puntosALaFecha(e.base.db, { fecha: HOY, ramal: "a4" })).toMatchObject([
      { estacionId: central, nombre: "Central", coordenadas: null },
    ]);
  });
});

describe("dar de baja un paso a nivel y una obra de arte", () => {
  it("REQ-RED-004: el paso no cuenta a ninguna fecha y repetir la importación no lo trae de vuelta", async () => {
    await ramalConTramo("b1", 11);
    const archivo = dePasos("b1", 111, [10, 30]);
    const primera = await importar("pasos-a-nivel", archivo);
    const [pasoANivelId, queda] = (await pasosDe("b1")) as [string, string];
    const r = await e.escribir(PASOS, { pasoANivelId, motivo });
    expect(r).toMatchObject({
      tipo: "paso-a-nivel",
      elementoId: pasoANivelId,
      kmDesde: 10,
      pagina: 111,
      fila: 1,
      motivo,
    });
    const evento = JSON.stringify(await e.ultimoEvento());
    expect(evento).not.toMatch(/Juan|Pérez|lámina/);
    for (const fecha of FECHAS) {
      expect(await pasosDe("b1", fecha), fecha).toEqual([queda]);
      // Lo usan sucesos y otros módulos por el puerto: existe, y no rige ningún día.
      expect(await pasoANivelPorId(e.base.db, { id: pasoANivelId, fecha }), fecha).toMatchObject({ vigente: false });
      const legales = await condicionesLegalesALaFecha(e.base.db, { fecha, linea: "urquiza" });
      expect(
        legales.map((l) => l.pasoANivelId).filter((id) => id === queda || id === pasoANivelId),
        fecha,
      ).toEqual([queda]);
    }
    await expect(historiaLegalDelPasoANivel(e.base.db, { pasoANivelId })).rejects.toMatchObject({ estado: 404 });
    const tablero = await tableroDeLaCarga(e.base.db, { fecha: HOY, linea: "urquiza" });
    const enLaLinea = (await pasosANivelALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })).length;
    expect(tablero.find((f) => f.clase === "paso-a-nivel")?.cantidad).toBe(enLaLinea);
    const relevar = JSON.stringify(await e.leer(`/red/relevar/sin-dato?fecha=${HOY}&ramal=b1`));
    expect(relevar).toContain(`"pasoANivelId":"${queda}"`);
    expect(relevar).not.toContain(`"pasoANivelId":"${pasoANivelId}"`);

    const otra = await importar("pasos-a-nivel", archivo);
    expect(otra).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 1, rechazadas: 1 } } });
    const suyas = otra.informe.entradas.filter((x: { motivo: string }) => x.motivo === "dado-de-baja");
    expect(suyas).toMatchObject([{ estado: "rechazada", pagina: 111, fila: 1 }]);
    expect(suyas[0].detalle).toContain(pasoANivelId);
    // Las demás entradas del informe son las de siempre.
    const deLaOtra = (i: { entradas: { fila: number }[] }) => i.entradas.filter((x) => x.fila === 2);
    expect(deLaOtra(otra.informe)).toEqual(deLaOtra(primera.informe));
    expect((await importar("pasos-a-nivel", archivo)).informe).toEqual(otra.informe);
    expect(await pasosDe("b1")).toEqual([queda]);

    // Otra fila del listado sí puede traer el correcto, en el mismo km.
    expect((await importar("pasos-a-nivel", dePasos("b1", 112, [10]))).nuevos).toBe(1);
    await rechazar(409, PASOS, { pasoANivelId, motivo }, "conflicto");
    await e.rechazar(404, "/red/correcciones/datos-de-pasos-a-nivel", {
      ...{ pasoANivelId, caso: "mal-cargado", km: 11, motivo },
    });
    await e.rechazar(404, "/red/correcciones/pasos-a-nivel", {
      ...{ pasoANivelId, vigenteDesde: HOY, zonaUrbana: true, motivo },
    });
    await expect(
      cambiarAtributosDePasoANivel(
        e.base.db as never,
        { pasoANivelId, vigenteDesde: HOY, zonaUrbana: true, fundamento: "x" } as never,
        ACTOR,
        reloj,
      ),
    ).rejects.toMatchObject({ estado: 404 });
  });

  it("REQ-RED-004: la obra no cuenta a ninguna fecha y repetir la importación no la trae de vuelta", async () => {
    await ramalConTramo("b2", 12);
    const archivo = deObras("b2", 121, [10, 30]);
    await importar("obras-de-arte", archivo);
    const [obraDeArteId, queda] = (await obrasDe("b2")) as [string, string];
    expect(await e.escribir(OBRAS, { obraDeArteId, motivo })).toMatchObject({
      ...{ tipo: "obra-de-arte", elementoId: obraDeArteId, kmDesde: 10, kmHasta: 10, pagina: 121, fila: 1 },
    });
    for (const fecha of FECHAS) expect(await obrasDe("b2", fecha), fecha).toEqual([queda]);
    const tablero = await tableroDeLaCarga(e.base.db, { fecha: HOY, linea: "urquiza" });
    const enLaLinea = (await obrasDeArteALaFecha(e.base.db, { fecha: HOY, linea: "urquiza" })).length;
    expect(tablero.find((f) => f.clase === "obra-de-arte")?.cantidad).toBe(enLaLinea);

    const otra = await importar("obras-de-arte", archivo);
    expect(otra).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 1, rechazadas: 1 } } });
    expect(otra.informe.entradas).toContainEqual(
      expect.objectContaining({ estado: "rechazada", motivo: "dado-de-baja", pagina: 121, fila: 1 }),
    );
    expect((await importar("obras-de-arte", archivo)).informe).toEqual(otra.informe);
    expect((await importar("obras-de-arte", deObras("b2", 122, [10]))).nuevos).toBe(1);
    await rechazar(409, OBRAS, { obraDeArteId, motivo }, "conflicto");
    await e.rechazar(404, "/red/correcciones/datos-de-obras-de-arte", {
      ...{ obraDeArteId, caso: "mal-cargado", km: 11, motivo },
    });
    const inspeccion = { obraDeArteId, calificacion: "malo", fecha: "2026-03-01", inspector: "Ing. Gómez" };
    await expect(calificarObraDeArte(e.base.db as never, inspeccion as never, ACTOR, reloj)).rejects.toMatchObject({
      estado: 404,
    });
  });

  it.each([
    ["un paso a nivel", "b3", 13, "pasos-a-nivel", dePasos, pasosDe, PASOS, "pasoANivelId"],
    ["una obra de arte", "b4", 14, "obras-de-arte", deObras, obrasDe, OBRAS, "obraDeArteId"],
  ] as const)(
    "REQ-RED-004: %s que vuelve por otro archivo entra observado: ahí hay uno dado de baja",
    async (...caso) => {
      const [, ramal, pagina, ruta, planillaDe, suyos, url, campo] = caso;
      await ramalConTramo(ramal, pagina);
      const [a, b] = [planillaDe(ramal, 10 * pagina, [10]), planillaDe(ramal, 10 * pagina + 1, [10, 30])];
      await importar(ruta, a);
      const conDuplicado = await importar(ruta, b);
      const delMotivo = (i: { entradas: { motivo: string }[] }, m: string) => i.entradas.filter((x) => x.motivo === m);
      expect(delMotivo(conDuplicado.informe, "duplicado")).toHaveLength(1);
      expect(delMotivo(conDuplicado.informe, "dado-de-baja")).toEqual([]);
      const primero = (await suyos(ramal))[0] as string;
      await e.escribir(url, { [campo]: primero, motivo });

      expect((await importar(ruta, a)).informe.filas).toMatchObject({ cargadas: 0, rechazadas: 1 });
      const r = await importar(ruta, b);
      expect(r).toMatchObject({ nuevos: 1, informe: { filas: { cargadas: 2, rechazadas: 0 } } });
      const avisos = delMotivo(r.informe, "dado-de-baja");
      expect(avisos).toMatchObject([{ estado: "observada", pagina: 10 * pagina + 1, fila: 1 }]);
      expect(avisos[0]).toMatchObject({ detalle: expect.stringContaining(`(${primero})`) });
      expect(JSON.stringify(avisos.map((x) => ({ ...x, texto: "" })))).not.toMatch(/lámina|concesionario|Juan|Pérez/);
      // Las demás entradas de la fila que ya estaba son las de siempre.
      const deLaOtra = (i: { entradas: { fila: number }[] }) => i.entradas.filter((x) => x.fila === 2);
      expect(deLaOtra(r.informe)).toEqual(deLaOtra(conDuplicado.informe));
      expect(await importar(ruta, b)).toMatchObject({ nuevos: 0, informe: r.informe });

      // Otra baja después no cambia el informe de lo que ya estaba cargado.
      const c = planillaDe(ramal, 10 * pagina + 2, [50]);
      const deC = await importar(ruta, c);
      const otro = (await suyos(ramal)).find((id) => id !== primero) as string;
      await e.escribir(url, { [campo]: otro, motivo });
      expect((await importar(ruta, c)).informe).toEqual(deC.informe);
    },
  );

  it("REQ-RED-004: también avisa en el km que tuvo antes de una corrección, y no en otro ramal", async () => {
    await ramalConTramo("b5", 15);
    await ramalConTramo("b6", 16);
    const pasoANivelId = await cargarPaso("b5", 151, 10);
    await e.escribir("/red/correcciones/datos-de-pasos-a-nivel", { pasoANivelId, caso: "mal-cargado", km: 12, motivo });
    await e.escribir(PASOS, { pasoANivelId, motivo });
    const avisa = async (ramal: string, pagina: number, enKm: number) =>
      (await importar("pasos-a-nivel", dePasos(ramal, pagina, [enKm]))).informe.entradas
        .filter((x: { motivo: string }) => x.motivo === "dado-de-baja")
        .map((x: { detalle: string }) => x.detalle.includes(`(${pasoANivelId})`));
    expect(await avisa("b5", 152, 10)).toEqual([true]);
    expect(await avisa("b5", 153, 12)).toEqual([true]);
    expect(await avisa("b5", 154, 14)).toEqual([]);
    expect(await avisa("b6", 161, 10)).toEqual([]);

    // El que ya estaba en ese km, con otro nombre, da el mismo informe que antes de la baja del vecino.
    const [uno, otro] = [dePasos("b6", 162, [40]), dePasos("b6", 163, [40])];
    const vecino = { ...otro, contenido: otro.contenido.replace("Paso de Juan Pérez", "Paso del molino") };
    await importar("pasos-a-nivel", uno);
    const antes = (await importar("pasos-a-nivel", vecino)).informe;
    expect(antes.filas).toMatchObject({ cargadas: 1 });
    const sacado = (await pasosANivelALaFecha(e.base.db, { fecha: HOY, ramal: "b6" })).filter((p) => p.km === 40)[0];
    await e.escribir(PASOS, { pasoANivelId: sacado?.pasoANivelId, motivo });
    expect((await importar("pasos-a-nivel", vecino)).informe).toEqual(antes);
  });
});

describe("dar de baja un segmento de capa", () => {
  it("REQ-RED-004: vale para las seis capas: deja de contar a toda fecha y sus km quedan libres", async () => {
    await ramalConTramo("c1", 21);
    await cargarSegmento("c1", "clase", { recibida: "II" });
    await cargarSegmento("c1", "velocidad", { kmPorHora: 30 });
    await cargarSegmento("c1", "carga-por-eje", { toneladas: 20 });
    await importar("activos-lineales", deActivos("C1", 212, 0, 50));
    for (const [capa, valor] of [
      ["intervencion", { intervencion: "renovacion" }],
      ["regimen", { regimen: "tarifa-regulada" }],
    ] as const) {
      const datos = {
        ramal: "c1",
        capa,
        kmDesde: 0,
        kmHasta: 50,
        valor,
        vigenteDesde: DESDE,
        fundamento: "Inventario",
      };
      await registrarSegmentoDeCapa(e.base.db as never, datos as never, ACTOR, reloj);
    }
    const cargados = await segmentosDe("c1");
    expect(cargados.map((s) => s.capa).sort()).toEqual(
      ["carga-por-eje", "clase", "intervencion", "regimen", "superestructura", "velocidad"].sort(),
    );
    for (const { segmentoId, capa } of cargados) {
      const r = await e.escribir(SEGMENTOS, { segmentoId, motivo });
      expect(r).toMatchObject({ tipo: "segmento-de-capa", elementoId: segmentoId, capa, kmDesde: 0, kmHasta: 50 });
      await rechazar(409, SEGMENTOS, { segmentoId, motivo }, "conflicto");
    }
    for (const fecha of FECHAS) expect(await segmentosDe("c1", fecha), fecha).toEqual([]);
    const a = await atributosALaFecha(e.base.db, { fecha: HOY, ramal: "c1", km: 10 } as never);
    expect(JSON.stringify(a)).not.toContain("30");
    await cargarSegmento("c1", "velocidad", { kmPorHora: 30 });
    // 9.6.7 y anexo IV 5.2: haber sacado un valor menor no deja subir sin el acto.
    const mas = { ramal: "c1", capa: "carga-por-eje", kmDesde: 0, kmHasta: 50, valor: { toneladas: 25 } };
    const sube = await e.rechazar(422, `${CARGA}/segmentos-de-capa`, {
      ...{ ...mas, vigenteDesde: DESDE, fundamento: "Inventario inicial" },
    });
    expect(campos(sube)).toEqual(["acto"]);
  });

  it("REQ-RED-004: la fila del anexo III con una parte dada de baja se observa; con todo, se rechaza", async () => {
    await ramalConTramo("c2", 22);
    const archivo = delAnexoIII("C2", 221, [[0, 50, ""]]);
    const primera = await importar("anexo-iii", archivo);
    expect((await importar("anexo-iii", archivo)).informe).toEqual(primera.informe);
    const { segmentoId } = await segmentoDe("c2", "intervencion");
    expect(await e.escribir(SEGMENTOS, { segmentoId, motivo })).toMatchObject({ pagina: 221, fila: 1 });

    const parte = await importar("anexo-iii", archivo);
    expect(parte).toMatchObject({
      nuevos: 0,
      informe: { filas: { cargadas: 1, observadas: 1, rechazadas: 0 }, segmentos: { intervencion: 0, velocidad: 1 } },
    });
    const observada = parte.informe.entradas.filter((x: { motivo: string }) => x.motivo === "dado-de-baja");
    expect(observada).toMatchObject([{ estado: "observada", pagina: 221, fila: 1 }]);
    expect(observada[0].detalle).toContain(`intervencion (${segmentoId})`);

    for (const s of await segmentosDe("c2")) await e.escribir(SEGMENTOS, { segmentoId: s.segmentoId, motivo });
    const todo = await importar("anexo-iii", archivo);
    expect(todo).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 0, rechazadas: 1 } } });
    expect(todo.informe.entradas).toMatchObject([{ estado: "rechazada", motivo: "dado-de-baja" }]);
    expect((await importar("anexo-iii", archivo)).informe).toEqual(todo.informe);

    // Los activos lineales, con un solo segmento por fila.
    const lineales = deActivos("C2", 222, 0, 50);
    await importar("activos-lineales", lineales);
    await e.escribir(SEGMENTOS, { segmentoId: (await segmentoDe("c2", "superestructura")).segmentoId, motivo });
    const r = await importar("activos-lineales", lineales);
    expect(r).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 0, rechazadas: 1 } } });
    expect(r.informe.entradas).toMatchObject([{ estado: "rechazada", motivo: "dado-de-baja" }]);
    expect(await segmentosDe("c2")).toEqual([]);
  });

  it("REQ-RED-004: de una fila que un corrimiento partió, la parte que quedó en su km sale y la fila se observa", async () => {
    await ramalConTramo("c4", 24, [
      [0, 20],
      [20, 50],
    ]);
    const lineales = deActivos("C4", 241, 0, 50);
    const primera = await importar("activos-lineales", lineales);
    const tramos: { tramoId: string; kmDesde: number }[] = (await e.leer(`/red/tramos?fecha=${HOY}&ramal=c4`)).tramos;
    await e.escribir("/red/correcciones/progresivas", {
      ...{ tramoId: tramos.find((t) => t.kmDesde === 20)?.tramoId, kmDesde: 120, kmHasta: 150 },
      ...{ acto: "Nota AC 8/2026", actoFecha: "2026-05-01", motivo: "La AC remidió el ramal" },
    });
    const partes = await segmentosDe("c4");
    expect(partes.map((s) => s.kmDesde).sort((a, b) => a - b)).toEqual([0, 120]);
    // Partir una fila no es darla de baja: el informe sigue igual.
    expect((await importar("activos-lineales", lineales)).informe).toEqual(primera.informe);

    const [quieta, corrida] = [0, 120].map((desde) => partes.find((s) => s.kmDesde === desde)?.segmentoId as string);
    await rechazar(409, SEGMENTOS, { segmentoId: corrida, motivo }, "elemento-con-dependencias");
    await e.escribir(SEGMENTOS, { segmentoId: quieta, motivo });

    const parte = await importar("activos-lineales", lineales);
    expect(parte).toMatchObject({ nuevos: 0, informe: { filas: { cargadas: 1, observadas: 1, rechazadas: 0 } } });
    const deBaja = parte.informe.entradas.filter((x: { motivo: string }) => x.motivo === "dado-de-baja");
    expect(deBaja).toMatchObject([{ estado: "observada", pagina: 241, fila: 1 }]);
    expect(deBaja[0].detalle).toContain(`superestructura (${quieta})`);
    expect(deBaja[0].detalle).not.toContain(motivo);
    expect((await importar("activos-lineales", lineales)).informe).toEqual(parte.informe);
    expect((await segmentosDe("c4")).map((s) => s.segmentoId)).toEqual([corrida]);
  });

  const PARTICIONES = `${CARGA}/particiones-de-segmentos-de-clase`;
  const actoDeLaAC = { acto: "Nota AC 8/2026", actoFecha: "2026-05-01" };
  /** Parte la clase del ramal en esos km, en ese orden, y devuelve las partes por km. */
  const partirEn = async (ramal: string, cortes: readonly number[]) => {
    const deClase = async () =>
      ((await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${HOY}&capa=clase`)).segmentos as Rango[]).sort(
        (a, b) => a.kmDesde - b.kmDesde,
      );
    type Rango = Segmento & { kmHasta: number };
    for (const km of cortes) {
      const entero = (await deClase()).find((s) => s.kmDesde < km && km < s.kmHasta);
      await e.escribir(PARTICIONES, { versionId: entero?.versionId, km, motivo: "Dos clases recibidas" });
    }
    return deClase();
  };

  it.each([
    ["c5", 25, [240, 220]],
    ["c6", 26, [220, 240]],
  ] as const)(
    "REQ-RED-004: corrido con acto y partido, ninguna parte sale solo con el motivo (%s)",
    async (...caso) => {
      const [ramal, pagina, cortes] = caso;
      await ramalConTramo(ramal, pagina, [[0, 50]]);
      await cargarSegmento(ramal, "clase", { recibida: "II" });
      await e.escribir("/red/correcciones/progresivas", {
        ...{ tramoId: await tramoDe(ramal), kmDesde: 200, kmHasta: 250, motivo: "La AC remidió el ramal" },
        ...actoDeLaAC,
      });
      const partes = await partirEn(ramal, cortes);
      expect(partes.map((s) => [s.kmDesde, s.kmHasta])).toEqual([
        [200, 220],
        [220, 240],
        [240, 250],
      ]);
      for (const { segmentoId, kmDesde } of partes) {
        const r = await e.pedir("POST", USUARIOS.concesionario, SEGMENTOS, { segmentoId, motivo });
        expect([r.statusCode, r.json().codigo], `km ${kmDesde}`).toEqual([409, "elemento-con-dependencias"]);
        expect(campos(r.json()), `km ${kmDesde}`).toEqual([expect.stringMatching(/^cambios\/\d+$/)]);
      }
    },
  );

  it.each([
    ["c7", 27, [30, 20]],
    ["c8", 28, [20, 30]],
  ] as const)("REQ-RED-004: con el km corregido con acto y partido, tampoco (%s)", async (...caso) => {
    const [ramal, pagina, cortes] = caso;
    await ramalConTramo(ramal, pagina, [[0, 50]]);
    await cargarSegmento(ramal, "clase", { recibida: "II" });
    const { versionId } = await segmentoDe(ramal, "clase");
    await e.escribir("/red/correcciones/segmentos-de-capa", {
      ...{ versionId, caso: "mal-cargado", kmDesde: 10, kmHasta: 40, motivo: "Errata", ...actoDeLaAC },
    });
    const partes = await partirEn(ramal, cortes);
    expect(partes.map((s) => [s.kmDesde, s.kmHasta])).toEqual([
      [10, 20],
      [20, 30],
      [30, 40],
    ]);
    for (const { segmentoId, kmDesde } of partes) {
      const r = await e.pedir("POST", USUARIOS.concesionario, SEGMENTOS, { segmentoId, motivo });
      expect([r.statusCode, r.json().codigo], `km ${kmDesde}`).toEqual([409, "elemento-con-dependencias"]);
    }
  });

  it("REQ-RED-004: la parte nueva que el corrimiento dejó en su km sale con el motivo, aunque se parta después", async () => {
    await ramalConTramo("c9", 29, [
      [0, 20],
      [20, 50],
    ]);
    await cargarSegmento("c9", "clase", { recibida: "II" });
    const tramos: { tramoId: string; kmDesde: number }[] = (await e.leer(`/red/tramos?fecha=${HOY}&ramal=c9`)).tramos;
    // El que se corre es el que conserva el id: el acto llegó al segmento del que nació la parte, después de partirlo.
    await e.escribir("/red/correcciones/progresivas", {
      ...{ tramoId: tramos.find((t) => t.kmDesde === 0)?.tramoId, kmDesde: 100, kmHasta: 120 },
      ...{ ...actoDeLaAC, motivo: "La AC remidió el ramal" },
    });
    const partes = await partirEn("c9", [40]);
    expect(partes.map((s) => s.kmDesde)).toEqual([20, 40, 100]);
    const [una, otra, corrida] = partes.map((s) => s.segmentoId);
    await rechazar(409, SEGMENTOS, { segmentoId: corrida, motivo }, "elemento-con-dependencias");
    await e.escribir(SEGMENTOS, { segmentoId: otra, motivo });
    await e.escribir(SEGMENTOS, { segmentoId: una, motivo });
  });

  it("REQ-RED-009: con la clase exigida pide el acto de la AC, y ya no se corrige, no se cambia ni se parte", async () => {
    await ramalConTramo("c3", 23);
    await importar("anexo-iii", delAnexoIII("C3", 231, [[0, 50, "III"]]));
    const { segmentoId, versionId } = await segmentoDe("c3", "clase");
    expect(campos(await rechazar(422, SEGMENTOS, { segmentoId, motivo }, "cambio-invalido"))).toEqual(["acto"]);
    const conActo = { segmentoId, motivo, acto: "Nota AC 12/2026", actoFecha: "2026-05-01" };
    await rechazar(422, SEGMENTOS, { ...conActo, actoFecha: undefined }, "cambio-invalido");
    await e.escribir(SEGMENTOS, conActo);
    expect((await segmentosDe("c3")).map((s) => s.capa)).not.toContain("clase");
    expect((await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${segmentoId}`)).at(-1)).toMatchObject({
      despues: { acto: "Nota AC 12/2026", actoFecha: "2026-05-01", motivo },
    });
    await e.rechazar(404, "/red/correcciones/segmentos-de-capa", {
      ...{ versionId, caso: "mal-cargado", kmHasta: 40, motivo },
    });
    await e.rechazar(404, `${CARGA}/particiones-de-segmentos-de-clase`, { versionId, km: 20, motivo });
    await expect(
      cambiarClaseDeVia(
        e.base.db as never,
        { segmentoId, actual: "I", vigenteDesde: HOY, fundamento: "x" } as never,
        ACTOR,
        reloj,
      ),
    ).rejects.toMatchObject({ estado: 404 });
    // Otra exigida en esos km sigue pidiendo el acto de la AC (contrato 9.6.7).
    const otra = await e.rechazar(422, `${CARGA}/segmentos-de-capa`, {
      ...{ ramal: "c3", capa: "clase", kmDesde: 0, kmHasta: 50, valor: { exigida: "II" }, vigenteDesde: DESDE },
      fundamento: "Inventario inicial",
    });
    expect(campos(otra)).toEqual(["acto"]);
  });
});

describe("el elemento y el tramo", () => {
  it("REQ-RED-007: primero sale el elemento y después el tramo, con todo lo que puede tener encima", async () => {
    await ramalConTramo("d1", 31);
    const estacionId = await cargarEstacion("d1", 40);
    const pasoANivelId = await cargarPaso("d1", 311);
    const obraDeArteId = await cargarObra("d1", 312);
    await importar("anexo-iii", delAnexoIII("D1", 313, [[0, 50, ""]]));
    const tramoId = await tramoDe("d1");
    const frena = await e.rechazar(409, TRAMOS, { tramoId, motivo });
    expect(frena.codigo).toBe("tramo-con-elementos-encima");
    expect(frena.detail).toContain("bajas-de-*");
    expect(frena.detail).not.toContain("anulaciones-de-responsables");
    expect(frena.errores).toHaveLength(7);
    await e.escribir(ESTACIONES, { estacionId, motivo });
    await e.escribir(PASOS, { pasoANivelId, motivo });
    await e.escribir(OBRAS, { obraDeArteId, motivo });
    const segmentos = await segmentosDe("d1");
    for (const s of segmentos.slice(1)) await e.escribir(SEGMENTOS, { segmentoId: s.segmentoId, motivo });
    expect((await e.rechazar(409, TRAMOS, { tramoId, motivo })).errores).toHaveLength(1);
    await e.escribir(SEGMENTOS, { segmentoId: segmentos[0]?.segmentoId, motivo });
    await e.escribir(TRAMOS, { tramoId, motivo });
    for (const fecha of FECHAS) {
      const elementos = await elementosDeLaRedALaFecha(e.base.db, { linea: "urquiza", fecha });
      expect(
        elementos.filter((x) => x.ramal === "d1"),
        fecha,
      ).toEqual([]);
    }
  });

  it("REQ-RED-003: lo dado de baja en un km sin tramo deja de avisarse, también al repetir la importación", async () => {
    await ramalConTramo("d2", 32, [[0, 50]]);
    const archivo = dePasos("d2", 321, [70]);
    expect((await importar("pasos-a-nivel", archivo)).fueraDeTramo).toHaveLength(1);
    const obras = deObras("d2", 322, [80]);
    expect((await importar("obras-de-arte", obras)).fueraDeTramo).toHaveLength(1);
    const estacionId = await cargarEstacion("d2", 90);
    const fuera = async () => (await e.leer(`/red/relevar/fuera-de-los-tramos?fecha=${HOY}&ramal=d2`)).fueraDeTramo;
    expect(await fuera()).toHaveLength(3);
    await e.escribir(PASOS, { pasoANivelId: (await pasosDe("d2"))[0], motivo });
    await e.escribir(OBRAS, { obraDeArteId: (await obrasDe("d2"))[0], motivo });
    await e.escribir(ESTACIONES, { estacionId, motivo });
    expect(await fuera()).toEqual([]);
    expect((await importar("pasos-a-nivel", archivo)).fueraDeTramo).toEqual([]);
    expect((await importar("obras-de-arte", obras)).fueraDeTramo).toEqual([]);
  });
});

describe("lo que no se saca en silencio", () => {
  it("REQ-RED-004: un acto o un registro que depende del paso da 409, dice cuál y no nombra a nadie", async () => {
    await ramalConTramo("e1", 41);
    await importar("pasos-a-nivel", dePasos("e1", 411, [1, 2, 3, 4, 5, 6, 7]));
    const ids = await pasosDe("e1");
    const en = (n: number) => ids[n - 1] as string;
    const db = e.base.db as never;
    const denuncia = {
      pasoANivelId: en(1),
      fecha: "2026-02-15",
      tipo: "Denuncia a Juan Pérez",
      constancia: "Expte. 1",
    };
    await registrarAccionLegalDePaso(db, denuncia, ACTOR, reloj);
    const autoridad = { pasoANivelId: en(2), nivel: "municipal", nombre: "Municipio de Juan Pérez", vigenteDesde: HOY };
    await asignarAutoridadVialDePaso(db, { ...autoridad, fundamento: "Relevamiento" } as never, ACTOR, reloj);
    const senal = { pasoANivelId: en(3), senal: "p1", fecha: "2026-03-01", constancia: "OT de Juan Pérez" };
    await registrarSenalColocada(db, senal as never, ACTOR, reloj);
    const cierre = { pasoANivelId: en(4), acto: "Acta de Juan Pérez", actoFecha: "2026-02-15", fundamento: "x" };
    await darDeBajaPasoANivel(db, cierre, ACTOR, reloj);
    const barrera = { ramal: "e1", clase: "barrera-automatica", km: 5, descripcion: "Barrera de Juan Pérez" };
    const vinculo = { tipo: "paso-a-nivel", id: en(5) };
    await registrarActivo(db, { ...barrera, fuente: "x", vinculo, vigenteDesde: DESDE } as never, ACTOR);
    const legal = "/red/correcciones/condicion-legal-de-pasos-a-nivel";
    const condicion = { pasoANivelId: en(6), caso: "mal-cargado", motivo };
    await e.escribir(legal, { ...condicion, condicion: "no-autorizado" });

    for (const [n, esperados] of [
      [1, ["acciones-legales"]],
      [2, ["autoridad-vial"]],
      [3, ["senales-colocadas"]],
      [4, [expect.stringMatching(/^cambios\/\d+$/), "vigenteHasta"]],
      [5, ["activos"]],
      [6, ["condicion-legal"]],
    ] as const) {
      const r = await rechazar(409, PASOS, { pasoANivelId: en(n), motivo }, "elemento-con-dependencias");
      expect(campos(r), `km ${n}`).toEqual(esperados);
      expect(JSON.stringify(r)).not.toMatch(/Juan|Pérez/);
    }
    // La condición legal también mal cargada se corrige a «sin dato», y entonces sale.
    await e.escribir(legal, { ...condicion, condicion: "sin-dato" });
    await e.escribir(PASOS, { pasoANivelId: en(6), motivo });
  });

  it("REQ-RED-004: una inspección, un activo vinculado o un acto frenan la obra, la estación y el segmento", async () => {
    await ramalConTramo("e2", 42);
    const db = e.base.db as never;
    const obraDeArteId = await cargarObra("e2", 421);
    const inspeccion = { obraDeArteId, calificacion: "malo", fecha: "2026-03-01", inspector: "Juan Pérez" };
    await calificarObraDeArte(db, inspeccion as never, ACTOR, reloj);
    const obra = await rechazar(409, OBRAS, { obraDeArteId, motivo }, "elemento-con-dependencias");
    expect(campos(obra)).toEqual(["calificaciones"]);
    expect(JSON.stringify(obra)).not.toMatch(/Juan|Pérez/);

    const estacionId = await cargarEstacion("e2", 40);
    const vinculo = { tipo: "punto", id: estacionId };
    const adv = { ramal: "e2", clase: "aparato-de-via", km: 40, descripcion: "ADV 1", fuente: "x", vinculo };
    await registrarActivo(db, { ...adv, vigenteDesde: DESDE } as never, ACTOR);
    const punto = await rechazar(409, ESTACIONES, { estacionId, motivo }, "elemento-con-dependencias");
    expect(campos(punto)).toEqual(["activos"]);

    const acto = { acto: "Nota de Juan Pérez a la AC", actoFecha: "2026-01-01", fundamento: "Relevamiento" };
    const segmentoId = await cargarSegmento("e2", "velocidad", { kmPorHora: 30 }, acto);
    const segmento = await rechazar(409, SEGMENTOS, { segmentoId, motivo }, "elemento-con-dependencias");
    expect(segmento.errores).toEqual([
      { campo: expect.stringMatching(/^cambios\/\d+$/), mensaje: "tiene un acto del Concedente, del 2026-01-01" },
    ]);
  });

  it("REQ-RED-004: a lo dado de baja no se le vincula nada", async () => {
    await ramalConTramo("e3", 43);
    const pasoANivelId = await cargarPaso("e3", 431);
    await e.escribir(PASOS, { pasoANivelId, motivo });
    const vinculo = { tipo: "paso-a-nivel", id: pasoANivelId };
    const barrera = { ramal: "e3", clase: "barrera-automatica", km: 10, descripcion: "x", fuente: "x", vinculo };
    await expect(
      registrarActivo(e.base.db as never, { ...barrera, vigenteDesde: DESDE } as never, ACTOR),
    ).rejects.toMatchObject({ codigo: "activo-invalido" });
  });
});

describe("quién escribe y quién lee", () => {
  it("REQ-RED-004: escribe solo el concesionario, con alcance sobre el ramal", async () => {
    await ramalConTramo("f1", 51);
    const pedidos: [string, object][] = [
      [ESTACIONES, { estacionId: await cargarEstacion("f1", 40), motivo }],
      [PASOS, { pasoANivelId: await cargarPaso("f1", 511), motivo }],
      [OBRAS, { obraDeArteId: await cargarObra("f1", 512), motivo }],
      [SEGMENTOS, { segmentoId: await cargarSegmento("f1", "velocidad", { kmPorHora: 30 }), motivo }],
    ];
    for (const [url, cuerpo] of pedidos) {
      for (const quien of [
        ...[USUARIOS.soloU2, USUARIOS.soloBelgrano, USUARIOS.otraEmpresa, USUARIOS.subcontratista],
        ...[USUARIOS.cnrt, USUARIOS.sinRol],
      ]) {
        expect((await e.pedir("POST", quien, url, cuerpo)).statusCode, `${url} ${quien.id}`).toBe(403);
      }
      await e.rechazar(401, url, cuerpo, null);
      await e.rechazar(400, url, { ...cuerpo, motivo: "con\u0000nulo" });
      await e.rechazar(400, url, { motivo });
    }
    expect(await pasosDe("f1")).toHaveLength(1);
    // El texto de ayuda del motivo pide no nombrar a nadie (es para siempre: nada se borra).
    const { paths } = e.app.swagger() as unknown as {
      paths: Record<string, { post: { requestBody: { content: { "application/json": { schema: object } } } } }>;
    };
    for (const [url] of pedidos) {
      const esquema = JSON.stringify(paths[url]?.post.requestBody.content["application/json"].schema);
      expect(esquema, url).toContain("No escribas nombres ni datos de personas");
    }
  });

  it("REQ-RED-004 y REQ-RED-007: la lectura junta lo sacado y lo corregido; motivo y autor, solo al concesionario", async () => {
    await ramalConTramo("f2", 52, [
      [0, 50],
      [50, 90],
    ]);
    await importar("limites", {
      ...{ ramal: "f2", km: 95, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE },
    });
    const pasoANivelId = await cargarPaso("f2", 521, 20);
    const segmentoId = await cargarSegmento("f2", "velocidad", { kmPorHora: 30 });
    await e.escribir(`${CARGA}/bajas-de-limites`, {
      ...{ ramal: "f2", km: 95, vigenteDesde: DESDE, motivo: "El límite estaba en otra lámina" },
    });
    await e.escribir(PASOS, { pasoANivelId, motivo });
    await e.escribir(SEGMENTOS, { segmentoId, motivo });
    const tramoId = (await e.leer(`/red/tramos?fecha=${HOY}&ramal=f2`)).tramos[1].tramoId;
    await e.escribir(TRAMOS, { tramoId, motivo });
    const deLaFila = { linea: "urquiza", pagina: 52, fila: 2 };
    await e.escribir(`${CARGA}/correcciones-de-filas`, { ...deLaFila, corregida: { kmHasta: 85 }, motivo });
    await e.escribir(`${CARGA}/correcciones-de-filas`, { ...deLaFila, corregida: { kmHasta: 80 }, motivo });

    const todo = await bajas(undefined, "&limite=6");
    type Elemento = { que: string; tipo: string; id: string; kmDesde: number; kmHasta: number; motivo: string };
    const elementos = todo.elementos as (Elemento & { autor: string; registradoEn: string; antes: object })[];
    expect(elementos.map((x) => [x.que, x.tipo, x.kmDesde, x.kmHasta])).toEqual([
      ["correccion", "fila-del-listado", 50, 80],
      ["correccion", "fila-del-listado", 50, 85],
      ["baja", "tramo", 50, 90],
      ["baja", "segmento-de-capa", 0, 50],
      ["baja", "paso-a-nivel", 20, 20],
      ["baja", "limite", 95, 95],
    ]);
    expect(elementos[0]).toMatchObject({
      antes: { kmHasta: 85, kmDesde: 50 },
      ahora: { kmHasta: 80 },
      pagina: 52,
      fila: 2,
    });
    expect(elementos[1]).toMatchObject({ antes: { kmHasta: 90 }, ahora: { kmHasta: 85, situacion: "en-operacion" } });
    expect(elementos[2]).toMatchObject({ id: tramoId, antes: null, ahora: null, pagina: 52, fila: 2 });
    expect(elementos[3]).toMatchObject({ id: segmentoId, capa: "velocidad", pagina: null });
    expect(elementos[4]).toMatchObject({ id: pasoANivelId, ramal: "f2", pagina: 521, fila: 1, motivo });
    expect(elementos[5]).toMatchObject({ ramal: "f2", motivo: "El límite estaba en otra lámina" });
    for (const x of elementos) {
      expect(x.autor).toBe("usuario:u-concesionario");
      expect(x.registradoEn).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
    // La denominación de un paso puede ser la de una persona: no va.
    expect(JSON.stringify(todo)).not.toMatch(/Juan|Pérez/);

    // Pagina sin repetir ni saltear, y llega a lo primero que se sacó.
    const vistos: string[] = [];
    let cursor = "";
    do {
      const pagina = await bajas(undefined, `&limite=4${cursor}`);
      vistos.push(...pagina.elementos.map((x: { cambioId: string }) => x.cambioId));
      cursor = pagina.siguiente ? `&cursor=${encodeURIComponent(pagina.siguiente)}` : "";
    } while (cursor !== "");
    const { rows: cuantas } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.cambios
       where tipo in ('baja-de-tramo', 'baja-de-limite', 'baja-de-estacion', 'baja-de-paso-a-nivel', 'baja-de-obra-de-arte',
                      'baja-de-segmento', 'correccion-de-fila')`.execute(e.base.db);
    expect(new Set(vistos).size).toBe(vistos.length);
    expect(vistos).toHaveLength(cuantas[0]?.n as number);

    // Quien no es del concesionario ve qué se sacó, sin el motivo ni quién.
    for (const quien of [USUARIOS.cnrt, USUARIOS.operador, USUARIOS.subcontratista, USUARIOS.otraEmpresa]) {
      const r = await bajas(quien, "&limite=6");
      expect(
        r.elementos.map((x: { cambioId: string }) => x.cambioId),
        quien.id,
      ).toEqual(vistos.slice(0, 6));
      expect(JSON.stringify(r), quien.id).not.toMatch(/motivo|autor|u-concesionario|lámina/);
    }
    expect((await bajas(USUARIOS.soloU2)).elementos).toEqual([]);
    const url = "/red/bajas-y-correcciones";
    const estado = async (q: string, quien: Parameters<Entorno["pedir"]>[1] = USUARIOS.concesionario) =>
      (await e.pedir("GET", quien, `${url}${q}`)).statusCode;
    expect(await estado("?linea=urquiza", USUARIOS.soloBelgrano)).toBe(404);
    expect(await estado("?linea=urquiza", USUARIOS.sinRol)).toBe(403);
    expect(await estado("?linea=urquiza", null)).toBe(401);
    expect(await estado("")).toBe(400);
    expect(await estado("?linea=urquiza&cursor=xyz")).toBe(400);
  });

  it("REQ-RED-004: una fila corregida que cambió de ramal la ve quien tiene los dos", async () => {
    await ramalConTramo("f3", 53);
    await ramalConTramo("u2", 54);
    const corregirA = async (pagina: number, de: string, corregida: object) => {
      await e.escribir(TRAMOS, { tramoId: await tramoDe(de), motivo });
      await e.escribir(`${CARGA}/correcciones-de-filas`, { linea: "urquiza", pagina, fila: 1, corregida, motivo });
    };
    await corregirA(54, "u2", { kmHasta: 90 });
    await corregirA(53, "f3", { ramal: "u2", kmDesde: 200, kmHasta: 300 });
    const vistos = async (quien?: Parameters<Entorno["leer"]>[1]) =>
      (await bajas(quien, "&limite=4")).elementos.map((x: { que: string; pagina: number }) => [x.que, x.pagina]);
    expect((await vistos()).slice(0, 2)).toEqual([
      ["correccion", 53],
      ["baja", 53],
    ]);
    expect(await vistos(USUARIOS.soloU2)).toEqual([
      ["correccion", 54],
      ["baja", 54],
    ]);
  });
});

describe("a la vez y con el Acta de Toma de Posesión", () => {
  it("REQ-RED-004: dos personas a la vez: una lo saca y la otra recibe 409; una inspección a la vez no se pierde", async () => {
    await ramalConTramo("g1", 61);
    const cuerpo = { pasoANivelId: await cargarPaso("g1", 611), motivo };
    const respuestas = await Promise.all([
      e.pedir("POST", USUARIOS.concesionario, PASOS, cuerpo),
      e.pedir("POST", USUARIOS.otroConcesionario, PASOS, cuerpo),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);

    // La inspección que se confirma mientras la baja espera la frena.
    const obraDeArteId = await cargarObra("g1", 612);
    let pedido: ReturnType<Entorno["pedir"]> | undefined;
    await e.base.db.transaction().execute(async (trx) => {
      const datos = { obraDeArteId, calificacion: "malo", fecha: "2026-03-01", inspector: "x" };
      await calificarObraDeArte(trx as never, datos as never, ACTOR, reloj);
      pedido = e.pedir("POST", USUARIOS.concesionario, OBRAS, { obraDeArteId, motivo });
      pedido.catch(() => {});
      await esperandoUnCandado();
    });
    expect((await pedido)?.json()).toMatchObject({ status: 409, codigo: "elemento-con-dependencias" });

    // Y un activo que se le vincula a la vez, también.
    const estacionId = await cargarEstacion("g1", 30);
    await e.base.db.transaction().execute(async (trx) => {
      const vinculo = { tipo: "punto", id: estacionId };
      const activo = {
        ramal: "g1",
        clase: "aparato-de-via",
        km: 30,
        descripcion: "x",
        fuente: "x",
        vigenteDesde: DESDE,
      };
      await registrarActivo(trx as never, { ...activo, vinculo } as never, ACTOR);
      pedido = e.pedir("POST", USUARIOS.concesionario, ESTACIONES, { estacionId, motivo });
      pedido.catch(() => {});
      await esperandoUnCandado();
    });
    expect((await pedido)?.json()).toMatchObject({ status: 409, errores: [{ campo: "activos" }] });
  });

  it.each([
    ["del km", "g3", 63, "km-de-estaciones", (id: string) => ({ estacionId: id, km: 41, vigenteDesde: HOY })],
    ["del nombre", "g4", 64, "nombres", (id: string) => ({ de: "estacion", id, nombre: "Otra" })],
  ] as const)(
    "REQ-RED-004: la corrección %s que esperaba a la baja de la estación no escribe nada",
    async (...caso) => {
      const [, ramal, pagina, ruta, corregida] = caso;
      await ramalConTramo(ramal, pagina);
      const estacionId = await cargarEstacion(ramal, 40);
      const pedidos: ReturnType<Entorno["pedir"]>[] = [];
      const pedir = async (url: string, cuerpo: object) => {
        const pedido = e.pedir("POST", USUARIOS.concesionario, url, cuerpo);
        pedido.catch(() => {});
        pedidos.push(pedido);
        await esperandoUnCandado(pedidos.length);
      };
      // Los dos ya ubicaron la estación y esperan el candado del acta, en orden: primero la baja.
      await e.base.db.transaction().execute(async (trx) => {
        await candadoDelActaDeTdP("urquiza").execute(trx);
        await pedir(ESTACIONES, { estacionId, motivo });
        await pedir(`/red/correcciones/${ruta}`, { ...corregida(estacionId), motivo });
      });
      expect((await Promise.all(pedidos)).map((r) => r.statusCode)).toEqual([201, 404]);
      const { rows } = await sql`select k.km::float8 as km, e.nombre from red.km_de_estaciones k
      join red.estaciones e on e.id = k.estacion where e.id = ${estacionId}::bigint`.execute(e.base.db);
      expect(rows).toEqual([{ km: 40, nombre: `Parada ${ramal} 40` }]);
    },
  );

  it("REQ-RED-022: con un acta pendiente, 409; en carrera con su registro, espera y 409; confirmada, 409", async () => {
    await ramalConTramo("g2", 62);
    const pedidos: [string, object][] = [
      [ESTACIONES, { estacionId: await cargarEstacion("g2", 40), motivo }],
      [PASOS, { pasoANivelId: await cargarPaso("g2", 621), motivo }],
      [OBRAS, { obraDeArteId: await cargarObra("g2", 622), motivo }],
      [SEGMENTOS, { segmentoId: await cargarSegmento("g2", "velocidad", { kmPorHora: 30 }), motivo }],
    ];
    const acta = (n: number) => ({
      linea: "urquiza",
      fechaDelActa: HOY,
      referenciaDelActa: `Acta de TdP urquiza N.º ${n}`,
      archivo: { tipo: "application/pdf", contenido: Buffer.from(`%PDF-1.7\nActa ${n}\n%%EOF\n`).toString("base64") },
    });
    // Los ramales de este archivo, con lo que se sacó, no traban el acta.
    const { actaId } = await e.escribir("/red/actas-de-tdp", acta(1));
    for (const [url, cuerpo] of pedidos) await rechazar(409, url, cuerpo, "acta-de-tdp-pendiente");
    await e.escribir(`/red/actas-de-tdp/${actaId}/descarte`, { motivo: "Se registra de nuevo" });

    // Descartada, vuelve a poderse.
    await e.escribir(ESTACIONES, pedidos[0]?.[1] as object);
    pedidos.shift();

    for (const [url, cuerpo] of pedidos) {
      let pedido: ReturnType<Entorno["pedir"]> | undefined;
      await e.base.db
        .transaction()
        .execute(async (trx) => {
          await registrarActaDeTdP(
            trx,
            { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP urquiza N.º 2" },
            ACTOR,
            reloj,
          );
          pedido = e.pedir("POST", USUARIOS.concesionario, url, cuerpo);
          pedido.catch(() => {});
          await esperandoUnCandado();
          if (url !== SEGMENTOS) throw new Error("se deshace");
        })
        .catch((error) => expect(error.message).toBe("se deshace"));
      // Deshecho el registro, la baja que esperaba entra; confirmado, recibe el 409.
      expect((await pedido)?.statusCode, url).toBe(url === SEGMENTOS ? 409 : 201);
    }
    await rechazar(409, SEGMENTOS, pedidos.at(-1)?.[1] as object, "carga-inicial-cerrada");

    // El acta congeló la red sin nada de lo que se dio de baja.
    const { rows } = await sql<{ elementos: { tipo: string; id: string }[] }>`
      select contenido -> 'elementos' as elementos from red_ferroviaria.inventarios_de_inicio
       where linea = 'urquiza'`.execute(e.base.db);
    const congelados = new Set(rows[0]?.elementos.map((x) => `${x.tipo}/${x.id}`));
    const { rows: sacados } = await sql<{ clave: string }>`
      select tipo || '/' || elemento_id as clave from red_ferroviaria.bajas_de_elementos`.execute(e.base.db);
    expect(sacados.length).toBeGreaterThan(20);
    expect(sacados.filter((s) => congelados.has(s.clave))).toEqual([]);
    // Y lo que se sacó se sigue viendo.
    expect((await bajas()).elementos.length).toBeGreaterThan(20);
  });
});

/** Espera a que un pedido, o `cuantos`, quede frenado en un candado, no un tiempo fijo. */
async function esperandoUnCandado(cuantos = 1) {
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
    .toBe(cuantos);
}
