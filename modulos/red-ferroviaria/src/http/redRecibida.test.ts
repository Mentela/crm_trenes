// Lo que congela el Acta de Toma de Posesión además de los atributos que se comparan (T1-611; REQ-RED-022; contrato 6.1.4 a
// 6.1.6 y 9.6.7; técnico 26.2.6; Ley 25.326, arts. 4 y 9). Todo por las rutas y con `crm_app`; lo congelado, que ninguna ruta
// muestra, se lee con `inventarioDeInicio`. HOY es 2026-06-15 y lo cargado rige desde el 2026-01-01.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { crearDb, exportarEsquemaCompleto } from "@crm/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { huellaDelResto } from "../aplicacion/actaDeTdP.ts";
import {
  compararConElInventarioDeInicio,
  elementosDeLaRedALaFecha,
  inventarioDeInicio,
  registrarDiscrepancia,
} from "../aplicacion/inventarioDeInicio.ts";
import type { ContenidoRecibido } from "../contratos.ts";
import { huellaDeContenido, jsonCanonico } from "../dominio/huella.ts";
import {
  crearEntorno,
  type Entorno,
  estacion,
  HOY,
  importacion,
  OBRAS_DE_URQUIZA,
  PASOS_DE_URQUIZA,
  USUARIOS,
} from "./entorno.test-utils.ts";

const ACTAS = "/red/actas-de-tdp";
const CARGA = "/red/carga-inicial";
const CORRIGE = "/red/correcciones";
const DESDE = "2026-01-01";
const SIN_DATO = { sinDato: true, texto: "" };
/** Textos que solo tienen que estar en lo congelado: ni en un evento, ni en la auditoría del acta, ni en el log. */
const CAUSA = "Descalce en el km 300 por la creciente";
const ENTRE_VIEJO = "Concordia – campo de Pérez Juan";
const NOMBRE_VIEJO = "Parada de Juan Pérez";
const MOTIVO_DE_OMISION = "Nombraba a un vecino";
const INSPECTOR = "Ing. Marta Inspectora";

const guardados = new Map<string, { version: string; huella: string; tamano: number }>();
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => {
    const archivo = { clave, version: "1", huella: huellaSha256(contenido), tamano: contenido.length };
    guardados.set(clave, archivo);
    return archivo;
  },
  leer: async ({ clave }: { clave: string }) => guardados.get(clave),
} as unknown as Almacen;

const ramales = (linea: string, filas: string[]) =>
  importacion(
    linea,
    `ramales-de-${linea}-de-perez.csv`,
    ["pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion", ...filas, ""].join("\n"),
  );
const acta = (linea: string, mas: object = {}) => ({
  linea,
  fechaDelActa: HOY,
  referenciaDelActa: `Acta ${linea}`,
  archivo: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nActa\n%%EOF\n").toString("base64") },
  ...mas,
});

const crear = () => crearEntorno({ almacen, actaDeBienes: async () => null });
const confirmar = (e: Entorno, actaId: string) =>
  e.pedir("POST", USUARIOS.otroConcesionario, `${ACTAS}/${actaId}/confirmacion`);
const descartar = (e: Entorno, actaId: string) => e.escribir(`${ACTAS}/${actaId}/descarte`, { motivo: "Otra vez" });
const contenidoDe = async (e: Entorno, linea: string) => {
  const inventario = await inventarioDeInicio(crearDb(e.base.poolApp), { linea });
  expect(inventario?.verificacion.coincide).toBe(true);
  expect(huellaDeContenido(inventario?.contenido)).toBe(inventario?.huella);
  return inventario?.contenido as ContenidoRecibido;
};
/** Registra el acta, la confirma otra persona y devuelve lo que quedó congelado. */
async function congelar(e: Entorno, linea: string, mas: object = {}) {
  const { actaId } = await e.escribir(ACTAS, acta(linea, mas));
  const r = await confirmar(e, actaId);
  expect(r.statusCode, r.body).toBe(201);
  return contenidoDe(e, linea);
}

describe("lo que congela el acta", () => {
  let e: Entorno;
  let contenido: ContenidoRecibido;
  const ids: Record<string, string> = {};
  let actualAntes: unknown;
  const deId = async (consulta: string, valores: unknown[] = []) =>
    (await e.base.pool.query<{ id: string }>(consulta, valores)).rows[0]?.id as string;
  const tramo = (c: ContenidoRecibido, km: number) =>
    c.elementos.find((x) => x.tipo === "tramo" && x.kmDesde === km) as ContenidoRecibido["elementos"][number];
  const corregirNombre = (de: string, id: string, nombre: string) =>
    e.escribir(`${CORRIGE}/nombres`, { de, id, nombre, motivo: "Mal escrito" });

  beforeAll(async () => {
    e = await crear();
    await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquisa" });
    await e.escribir(`${CARGA}/ramales`, { id: "uc", linea: "urquiza", nombre: "Troncal" });
    await e.escribir(`${CARGA}/limites`, {
      ...{ ramal: "uc", km: 582.4, tipo: "fin-de-concesion", fuente: "Circular 5, C62", vigenteDesde: DESDE },
      descripcion: "Garupá",
    });
    await e.escribir(`${CARGA}/limites`, {
      ...{ ramal: "uc", km: 700, tipo: "frontera", fuente: "Mapa", vigenteDesde: DESDE },
    });
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      ramales("urquiza", [
        `21;1;UC;${ENTRE_VIEJO};231,000;582,400;300,000;2;702,8;en operación`,
        "21;2;UC;Garupá – Posadas;582,400;598,199;15,799;;;sin operación",
        "22;1;U2;;3,350;22,028;18,678;;;en operación",
      ]),
    );
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      linea: "urquiza",
      estaciones: [
        estacion(NOMBRE_VIEJO, 235),
        estacion("Garupá", 582.4),
        estacion("Patio Garupá", 584, "uc", { tipo: "patio", limitesDePatio: { kmInicio: 580, kmFin: 586 } }),
        estacion("Posadas", 598),
        estacion("Sin tramo", 100),
        estacion("Todavía no", 300, "uc", { vigenteDesde: "2026-06-20" }),
      ],
    });
    ["corregida", "enElLimite", "patio", "masAlla", "sinTramo", "todaviaNo"].forEach((cual, i) => {
      ids[cual] = estaciones[i].estacionId;
    });
    await e.escribir(`${CARGA}/pasos-a-nivel`, PASOS_DE_URQUIZA);
    await e.escribir(`${CARGA}/obras-de-arte`, {
      ...OBRAS_DE_URQUIZA,
      contenido: OBRAS_DE_URQUIZA.contenido.replace("B;B;B;B;", "B;B;B;M;"),
    });
    ids.obra = await deId("select id::text as id from red_ferroviaria.obras_de_arte");

    // Lo que se corrige antes del acta.
    await corregirNombre("linea", "urquiza", "Urquiza");
    await corregirNombre("estacion", ids.corregida as string, "Yuquerí");
    await e.escribir(`${CARGA}/correcciones-de-filas`, {
      ...{ linea: "urquiza", pagina: 21, fila: 1, motivo: "La lámina decía otra cosa" },
      corregida: { entre: "Concordia – Garupá", vias: 1 },
    });
    await e.escribir(`${CARGA}/correcciones-de-km-de-estaciones`, {
      ...{ estacionId: ids.corregida, km: 236, motivo: "Mal leído" },
    });
    await e.escribir(`${CORRIGE}/datos-de-estaciones`, {
      ...{ estacionId: ids.corregida, caso: "mal-cargado", tipo: "apeadero", motivo: "Mal leído" },
      posicion: { latitud: `31°23'30" S`, longitud: `58°01'12" O` },
    });
    await e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, {
      ...{ obraDeArteId: ids.obra, caso: "mal-cargado", estados: { general: "B" }, motivo: "Mal leído" },
    });
    ids.tramo = await deId(
      "select tramo_id::text as id from red_ferroviaria.tramos where ramal = 'uc' and baja_cambio_id is null",
    );
    await e.escribir(`${CARGA}/situaciones`, {
      ...{ tramoId: ids.tramo, situacion: "sin-circulacion", causa: CAUSA, acto: "Acta 7/2026" },
      ...{ actoFecha: "2026-02-01", fundamento: "Se cortó la vía" },
    });
    await e.escribir(`${CARGA}/responsables`, {
      ...{ ramal: "uc", kmDesde: 231, kmHasta: 300, funcion: "mantenimiento", empresa: "vias-sa" },
      ...{ tipo: "subcontratista", acto: "Subcontrato 4/2026", actoFecha: "2026-01-02", vigenteDesde: "2026-02-01" },
      ...{ fundamento: "Lo que rige", autorizacion: { acto: "Nota AC 9/2026", fecha: "2026-01-20" } },
    });
    const anulada = await e.escribir(`${CARGA}/responsables`, {
      ...{
        ramal: "u2",
        kmDesde: 4,
        kmHasta: 5,
        funcion: "circulacion",
        empresa: "error-sa",
        tipo: "operador-de-pasajeros",
      },
      ...{ fundamento: "Lo que rige", acto: "Nota 1", actoFecha: "2026-01-02", vigenteDesde: "2026-02-01" },
    });
    await e.escribir(`${CARGA}/anulaciones-de-responsables`, {
      ...{ responsableId: anulada.responsableId, motivo: "Mal cargado" },
    });
    const elementos = () => elementosDeLaRedALaFecha(e.base.db, { linea: "urquiza", fecha: HOY });
    actualAntes = await elementos();
    contenido = await congelar(e, "urquiza");
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: la versión del formato va dentro de lo que se firma con la huella", () => {
    expect(contenido.formato).toBe(2);
    const { formato: _, ...sinFormato } = contenido;
    expect(huellaDeContenido(sinFormato)).not.toBe(huellaDeContenido(contenido));
  });

  it("REQ-RED-022: los nombres de la línea y de los ramales van con lo que decían antes de corregirse y el id", async () => {
    const correccion = await deId(
      "select id::text as id from red_ferroviaria.correcciones_de_nombres where de = 'linea'",
    );
    expect(contenido.nombres).toEqual({
      linea: {
        codigo: "urquiza",
        nombre: "Urquiza",
        correcciones: [
          {
            ...{ correccionId: `nombre/${correccion}`, campo: "nombre", caso: "mal-cargado", desde: null },
            ...{ anterior: "Urquisa", corregido: "Urquiza" },
          },
        ],
      },
      ramales: [
        { ramal: "u2", nombre: "Ramal U2", correcciones: [] },
        { ramal: "uc", nombre: "Troncal", correcciones: [] },
      ],
    });
  });

  it("REQ-RED-022: de un tramo van los nombres, las vías, «entre» y lo cargado de la planilla completo, con lo corregido", async () => {
    const { rows } = await e.base.pool.query(
      `select c.id::text as id, c.fila_id::text as fila from red_ferroviaria.correcciones_de_filas_del_listado c`,
    );
    const cargada = {
      ...{ ramal: "uc", entre: ENTRE_VIEJO, kmDesde: 231, kmHasta: 582.4, longitudDeLaPlanilla: 300 },
      ...{ vias: 2, kmDeVia: 702.8, situacion: "en-operacion" },
    };
    expect(tramo(contenido, 231).recibido).toMatchObject({
      ...{
        nombreDeLaLinea: "Urquiza",
        nombreDelRamal: "Troncal",
        entre: "Concordia – Garupá",
        vias: 1,
        kmDeVia: 702.8,
      },
      fila: {
        ...{ filaId: rows[0].fila, pagina: 21, fila: 1 },
        loCargadoDeLaPlanilla: {
          ...cargada,
          codigoDeRamal: "UC",
          observaciones: ["longitud-distinta"],
        },
        correcciones: [
          {
            ...{ correccionId: `fila-del-listado/${rows[0].id}`, campo: "fila", caso: "mal-cargado", desde: null },
            anterior: cargada,
            corregido: { ...cargada, entre: "Concordia – Garupá", vias: 1 },
          },
        ],
      },
    });
    // La calculada no se congela en ningún lado, y lo que la planilla no trae queda «sin dato».
    expect(jsonCanonico(tramo(contenido, 231).recibido)).not.toContain('"longitud":');
    expect(tramo(contenido, 3.35).recibido).toMatchObject({
      ...{ entre: SIN_DATO, vias: SIN_DATO, kmDeVia: SIN_DATO },
      fila: { correcciones: [], loCargadoDeLaPlanilla: { entre: SIN_DATO, vias: SIN_DATO, kmDeVia: SIN_DATO } },
    });
  });

  it("REQ-RED-022: de la situación van la causa, el acto, la habilitación, desde cuándo y su id", async () => {
    const situacionId = await deId(
      `select id::text as id from red_ferroviaria.situaciones where tramo_id = $1 and vigente_hasta is null`,
      [ids.tramo],
    );
    expect(tramo(contenido, 231).recibido).toMatchObject({
      situacion: {
        ...{ situacionId, causa: CAUSA, acto: "Acta 7/2026", actoFecha: "2026-02-01", fundamento: "Se cortó la vía" },
        ...{ habilitacion: null, desde: "2026-02-01" },
      },
    });
    expect(tramo(contenido, 231).atributos.situacion).toBe("sin-circulacion");
  });

  it("REQ-RED-022: una calificación corregida de «malo» a «bueno» congela los dos valores y el id, sin el inspector", async () => {
    const correccion = await deId("select id::text as id from red_ferroviaria.correcciones_de_obras_de_arte");
    const calificacionId = await deId("select id::text as id from red_ferroviaria.calificaciones_de_obras_de_arte");
    const obra = contenido.elementos.find((x) => x.tipo === "obra-de-arte");
    expect(obra?.recibido).toEqual({
      calificacion: {
        ...{ calificacionId, calificacion: "bueno", valorOriginal: "B", fecha: DESDE, origen: "inventario-inicial" },
        ...{
          observaciones: expect.stringMatching(/^PBCP de urquiza, anexo 1, listado de obras de arte/),
          inspector: SIN_DATO,
        },
      },
      correcciones: [
        {
          ...{ correccionId: `estado-de-obra/${correccion}`, campo: "calificacion", caso: "mal-cargado", desde: DESDE },
          anterior: { calificacion: "malo", valorOriginal: "M" },
          corregido: { calificacion: "bueno", valorOriginal: "B" },
        },
      ],
    });
  });

  it("REQ-RED-022: van las estaciones de los tramos, la que está justo en el límite y el patio que lo cruza, entero", async () => {
    const limiteId = await deId("select id::text as id from red_ferroviaria.limites where km = 582.4");
    expect(contenido.estaciones.map((x) => x.nombre)).toEqual(["Yuquerí", "Garupá", "Patio Garupá"]);
    const [corregida, enElLimite, patio] = contenido.estaciones;
    expect(enElLimite).toEqual({
      ...{ estacionId: ids.enElLimite, nombre: "Garupá", ramal: "uc", km: 582.4, desde: DESDE, tipo: "estacion" },
      ...{ limitesDePatio: null, posicion: SIN_DATO, fuente: "PBCP Urquiza anexo 1, p. 27", correcciones: [] },
      limitesQueToca: [{ limiteId, donde: "en-el-limite" }],
    });
    expect(patio).toMatchObject({
      ...{ estacionId: ids.patio, km: 584, tipo: "patio", limitesDePatio: { kmInicio: 580, kmFin: 586 } },
      limitesQueToca: [{ limiteId, donde: "cruza-el-patio" }],
    });
    expect(corregida).toMatchObject({
      ...{ estacionId: ids.corregida, km: 236, desde: DESDE, tipo: "apeadero", limitesDePatio: null },
      posicion: { latitud: -31.391667, longitud: -58.02 },
      limitesQueToca: [],
    });
  });

  it("REQ-RED-022: una estación corregida lleva lo anterior, lo corregido y el id: nombre, km, tipo y posición", async () => {
    const ultima = (tabla: string) => deId(`select max(id)::text as id from ${tabla}`);
    const nombre = await deId(
      "select id::text as id from red_ferroviaria.correcciones_de_nombres where de = 'estacion'",
    );
    const km = await ultima("red.versiones_de_km_de_estaciones");
    const tipo = await ultima("red_ferroviaria.correcciones_de_puntos");
    const posicion = await ultima("red_ferroviaria.correcciones_de_posiciones");
    const caso = "mal-cargado";
    expect(contenido.estaciones[0]?.correcciones).toEqual([
      {
        ...{ correccionId: `nombre/${nombre}`, campo: "nombre", caso, desde: null },
        ...{ anterior: NOMBRE_VIEJO, corregido: "Yuquerí" },
      },
      { correccionId: `km-de-estacion/${km}`, campo: "km", caso, desde: DESDE, anterior: 235, corregido: 236 },
      {
        ...{ correccionId: `tipo-de-estacion/${tipo}`, campo: "tipo", caso, desde: DESDE },
        anterior: { tipo: "estacion", limitesDePatio: null },
        corregido: { tipo: "apeadero", limitesDePatio: null },
      },
      {
        ...{ correccionId: `posicion-de-estacion/${posicion}`, campo: "posicion", caso, desde: DESDE },
        anterior: SIN_DATO,
        corregido: { latitud: -31.391667, longitud: -58.02 },
      },
    ]);
  });

  it("REQ-RED-022: una estación que no se puede ubicar va en una lista aparte, y la de más allá del límite, en otra con el límite que la deja afuera", async () => {
    expect(contenido.estacionesSinUbicar).toEqual([
      {
        ...{ estacionId: ids.sinTramo, nombre: "Sin tramo", ramal: "uc", km: 100 },
        ...{ motivo: "fuera-de-tramo", correcciones: [] },
      },
      {
        ...{ estacionId: ids.todaviaNo, nombre: "Todavía no", ramal: "uc", km: SIN_DATO },
        ...{ motivo: "todavia-no-rige", correcciones: [] },
      },
    ]);
    const limiteId = await deId("select id::text as id from red_ferroviaria.limites where km = 582.4");
    expect(contenido.estacionesMasAllaDelLimite).toEqual([
      { estacionId: ids.masAlla, nombre: "Posadas", ramal: "uc", km: 598, limiteId },
    ]);
    const { estacionesMasAllaDelLimite: _, ...sinLaLista } = contenido;
    expect(JSON.stringify(sinLaLista)).not.toContain('Posadas"');
    expect(huellaDeContenido(sinLaLista)).not.toBe(huellaDeContenido(contenido));
  });

  it("REQ-RED-006: van los responsables sin los anulados, y donde no hay otro, «concesionario (por defecto)»", async () => {
    const porDefecto = { responsable: "concesionario (por defecto)", instrumento: { acto: expect.any(String) } };
    const responsableId = await deId(
      "select id::text as id from red_ferroviaria.responsables where anulada_cambio_id is null",
    );
    expect(contenido.responsables).toEqual([
      {
        ...{ responsableId, ramal: "uc", kmDesde: 231, kmHasta: 300, funcion: "mantenimiento", responsable: "vias-sa" },
        ...{ tipo: "subcontratista", instrumento: { acto: "Subcontrato 4/2026", fecha: "2026-01-02" } },
        ...{ autorizacion: { acto: "Nota AC 9/2026", fecha: "2026-01-20" }, fundamento: "Lo que rige" },
        desde: "2026-02-01",
      },
      { ramal: "u2", kmDesde: 3.35, kmHasta: 22.028, funcion: "mantenimiento", ...porDefecto },
      { ramal: "uc", kmDesde: 300, kmHasta: 582.4, funcion: "mantenimiento", ...porDefecto },
      { ramal: "u2", kmDesde: 3.35, kmHasta: 22.028, funcion: "circulacion", ...porDefecto },
      { ramal: "uc", kmDesde: 231, kmHasta: 582.4, funcion: "circulacion", ...porDefecto },
    ]);
  });

  it("REQ-RED-007: van todos los límites que rigen, con su fuente y su descripción o «sin dato»", () => {
    expect(contenido.limites).toEqual([
      {
        ...{ limiteId: expect.stringMatching(/^\d+$/), ramal: "uc", km: 582.4, tipo: "fin-de-concesion" },
        ...{ fuente: "Circular 5, C62", descripcion: "Garupá", desde: DESDE },
      },
      {
        ...{ limiteId: expect.stringMatching(/^\d+$/), ramal: "uc", km: 700, tipo: "frontera" },
        ...{ fuente: "Mapa", descripcion: SIN_DATO, desde: DESDE },
      },
    ]);
  });

  it("REQ-RED-022: no se congela quién cargó cada dato ni el nombre del archivo, ni nada va como «[reservado]»", () => {
    const todo = JSON.stringify(contenido);
    for (const texto of ["usuario:", "u-concesionario", ".csv", "[reservado]", 'Se cortó la vía","autor']) {
      expect(todo).not.toContain(texto);
    }
  });

  it("REQ-RED-022: los atributos que se comparan son los mismos de antes: lo nuevo va fuera de `atributos`", () => {
    const sinLoNuevo = contenido.elementos.map(({ recibido: _, ...elemento }) => elemento);
    expect(sinLoNuevo).toEqual(JSON.parse(JSON.stringify(actualAntes)));
    expect(Object.keys(tramo(contenido, 231).atributos).sort()).toEqual(["kmDesde", "kmHasta", "origen", "situacion"]);
    const obra = contenido.elementos.find((x) => x.tipo === "obra-de-arte");
    expect(obra?.atributos.calificacion).toBe("bueno");
    expect(contenido.elementos.filter((x) => "recibido" in x).map((x) => x.tipo)).toEqual([
      ...["tramo", "tramo", "obra-de-arte"],
    ]);
  });

  it("REQ-RED-022: ningún evento, ni la auditoría del acta, ni el log llevan los textos que se congelan", async () => {
    const { rows } = await e.base.pool.query<{ todo: string }>(
      `select datos::text as todo from eventos.outbox where tipo like '%acta-de-tdp%' or tipo like '%inventario-de-inicio%'
       union all
       select concat(antes, despues) from auditoria.registro where accion like '%acta-de-tdp%' or accion like '%inventario%'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(5);
    const todo = rows.map((f) => f.todo).join() + e.log.join();
    for (const texto of [CAUSA, ENTRE_VIEJO, NOMBRE_VIEJO, "Garupá", "Lo que rige"]) expect(todo).not.toContain(texto);
  });

  it("REQ-RED-023: la causa de un tramo no sale en ningún evento de discrepancia", async () => {
    await registrarDiscrepancia(
      e.base.db,
      {
        ...{ linea: "urquiza", elemento: { tipo: "tramo", id: ids.tramo }, tipo: "correccion", atributo: "situacion" },
        ...{ valorNuevo: "sin-operacion", relevadoEl: HOY },
        fuente: {
          acta: "Acta de relevamiento 1",
          fotos: [
            {
              ...{ huella: "d".repeat(64), nombre: "a.jpg", tomadaEn: `${HOY}T10:00:00-03:00` },
              ...{ ramal: "uc", km: 240 },
            },
          ],
        },
      },
      { actor: "usuario:u-1" },
      { ahora: () => new Date(`${HOY}T18:00:00Z`) },
    );
    const evento = await e.ultimoEvento();
    expect(evento?.tipo).toBe("red-ferroviaria.discrepancia-registrada");
    expect(JSON.stringify(evento)).not.toContain(CAUSA);
    // Y nadie la puede pedir como si fuera un atributo: el error dice cuáles hay, y no están.
    const causa = registrarDiscrepancia(
      e.base.db,
      {
        ...{ linea: "urquiza", elemento: { tipo: "tramo", id: ids.tramo }, tipo: "correccion", atributo: "causa" },
        ...{ valorNuevo: "Otra", relevadoEl: HOY },
        fuente: {
          acta: "Acta de relevamiento 1",
          fotos: [
            {
              ...{ huella: "d".repeat(64), nombre: "a.jpg", tomadaEn: `${HOY}T10:00:00-03:00` },
              ...{ ramal: "uc", km: 240 },
            },
          ],
        },
      },
      { actor: "usuario:u-1" },
      { ahora: () => new Date(`${HOY}T18:00:00Z`) },
    );
    await expect(causa).rejects.toMatchObject({
      codigo: "discrepancia-invalida",
      message: expect.not.stringContaining("recibido"),
    });
  });

  it("REQ-RED-022: otro nombre, otra causa, otro responsable u otro límite no es un empeoramiento, y una corrección mal cargada posterior no cambia lo congelado", async () => {
    const comparar = () => compararConElInventarioDeInicio(e.base.db, { linea: "urquiza", fecha: HOY });
    const antes = await comparar();
    expect(antes).toMatchObject({ empeorados: [], correcciones: [], sinVigencia: [] });
    await corregirNombre("ramal", "uc", "Troncal Urquiza");
    await e.escribir(`${CORRIGE}/datos-de-estaciones`, {
      ...{ estacionId: ids.patio, caso: "mal-cargado", motivo: "Mal leído" },
      limitesDePatio: { kmInicio: 581, kmFin: 586 },
    });
    await e.escribir("/red/cambios/situaciones", {
      ...{ tramoId: ids.tramo, situacion: "sin-circulacion", causa: "Otra causa", acto: "Acta 8/2026" },
      ...{ actoFecha: "2026-06-10", fundamento: "Se midió otra vez", motivo: "Cambió" },
    });
    await e.escribir("/red/cambios/responsables", {
      ...{ ramal: "uc", kmDesde: 300, kmHasta: 400, funcion: "mantenimiento", empresa: "otra-sa" },
      ...{
        tipo: "subcontratista",
        acto: "Subcontrato 5/2026",
        actoFecha: "2026-06-02",
        fundamento: "Rige",
        motivo: "Cambió",
      },
      autorizacion: { acto: "Nota AC 10/2026", fecha: "2026-06-01" },
    });
    await e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, {
      ...{ obraDeArteId: ids.obra, caso: "mal-cargado", material: "Hierro", motivo: "Mal leído" },
    });
    await e.base.pool.query(
      `insert into red_ferroviaria.limites (linea, ramal, km, tipo, fuente, vigente_desde)
       values ('urquiza', 'u2', 22.028, 'empalme', 'Otra', '2026-06-01')`,
    );
    expect(await comparar()).toEqual(antes);
    expect(await contenidoDe(e, "urquiza")).toEqual(contenido);
  });
});

describe("la calificación de una inspección", () => {
  it("REQ-RED-018: el inspector va solo por el id de la calificación, ni su nombre ni una huella de él", async () => {
    const e = await crear();
    try {
      await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales("urquiza", ["21;1;UC;;231,000;582,400;351,400;;;en operación"]),
      );
      await e.escribir(`${CARGA}/obras-de-arte`, OBRAS_DE_URQUIZA);
      const { rows } = await e.base.pool.query(
        `insert into red_ferroviaria.calificaciones_de_obras_de_arte
                (obra_de_arte_id, calificacion, valor_original, fecha, origen, inspector, observaciones, actor)
         select id, 'regular', 'regular', '2026-05-10', 'inspeccion', $1, 'Fisuras en el estribo', 'usuario:u-1'
           from red_ferroviaria.obras_de_arte returning id::text as id`,
        [INSPECTOR],
      );
      const calificacionId = rows[0].id;
      const contenido = await congelar(e, "urquiza");
      expect(contenido.elementos.find((x) => x.tipo === "obra-de-arte")?.recibido).toEqual({
        calificacion: {
          ...{ calificacionId, calificacion: "regular", valorOriginal: "regular", fecha: "2026-05-10" },
          ...{ origen: "inspeccion", observaciones: "Fisuras en el estribo", inspector: { calificacionId } },
        },
        correcciones: [],
      });
      const todo = JSON.stringify(contenido);
      expect(todo).not.toContain(INSPECTOR);
      expect(todo).not.toContain(huellaSha256(Buffer.from(INSPECTOR)));
    } finally {
      await e.cerrar();
    }
  });
});

describe("lo que cambió antes y después de la fecha del acta", () => {
  it("REQ-RED-022: un cambio de antes se congela con lo anterior, y uno que rige desde después no entra ni frena la confirmación", async () => {
    const e = await crear();
    try {
      const FECHA = "2026-06-10";
      await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales("urquiza", ["21;1;UC;;231,000;582,400;351,400;;;sin operación"]),
      );
      const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
        ...{ linea: "urquiza", estaciones: [estacion("Yuquerí", 235)] },
      });
      const { estacionId } = estaciones[0];
      const mover = (km: number, fecha: string) =>
        e.escribir(`${CORRIGE}/km-de-estaciones`, { estacionId, km, vigenteDesde: fecha, motivo: "Se mudó" });
      const { rows } = await e.base.pool.query("select id::text as id from red_ferroviaria.tramos");
      const habilitacion = { obra: "Obra 12/2026", acto: "Acta de habilitación 3", fecha: "2026-03-01" };
      await e.escribir(`${CARGA}/situaciones`, {
        ...{ tramoId: rows[0].id, situacion: "en-operacion", causa: "Terminó la obra", acto: "Acta 9/2026" },
        ...{ actoFecha: "2026-03-01", fundamento: "Rige", habilitacion },
      });
      await mover(236, "2026-03-01");
      const { actaId } = await e.escribir(ACTAS, { ...acta("urquiza"), fechaDelActa: FECHA });
      await mover(237, "2026-06-12");
      expect((await e.leer(`${ACTAS}/${actaId}`)).seCongela.cambioLaRed).toBe(false);
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(201);
      const contenido = await contenidoDe(e, "urquiza");
      expect(contenido.estaciones[0]).toMatchObject({
        ...{ km: 236, desde: "2026-03-01" },
        correcciones: [{ campo: "km", caso: "cambio", desde: "2026-03-01", anterior: 235, corregido: 236 }],
      });
      expect(contenido.elementos[0]?.recibido).toMatchObject({ situacion: { habilitacion, fundamento: "Rige" } });
    } finally {
      await e.cerrar();
    }
  });
});

describe("las progresivas de un tramo corregidas antes del acta", () => {
  it("REQ-RED-022, REQ-RED-003: van los cambios que rigen hasta la fecha del acta, con los km de antes, los nuevos, desde cuándo, el acto y el id; uno que rige después no entra", async () => {
    const e = await crear();
    try {
      const FECHA = "2026-06-10";
      const ACTO = "Nota de la AC firmada por Marta Quiroga";
      await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales("urquiza", [
          "21;1;UC;;231,000;582,400;351,400;;;en operación",
          "21;2;U2;;3,350;22,028;18,678;;;en operación",
        ]),
      );
      const { rows: tramos } = await e.base.pool.query<{ id: string }>(
        "select tramo_id::text as id from red_ferroviaria.tramos where ramal = 'uc'",
      );
      const tramoId = tramos[0]?.id as string;
      const correr = (kmDesde: number, kmHasta: number, vigenteDesde: string, actoFecha: string) =>
        e.escribir(`${CORRIGE}/progresivas`, {
          ...{ tramoId, kmDesde, kmHasta, vigenteDesde, acto: ACTO, actoFecha, motivo: "La AC las volvió a medir" },
        });
      await correr(232, 583.4, "2026-03-01", "2026-02-20");
      await correr(233, 584.4, FECHA, "2026-06-01");
      const { actaId } = await e.escribir(ACTAS, { ...acta("urquiza"), fechaDelActa: FECHA });
      // Rige después de la fecha del acta: no entra, y no cambia la huella.
      await correr(234, 585.4, "2026-06-11", "2026-06-05");
      expect((await e.leer(`${ACTAS}/${actaId}`)).seCongela.cambioLaRed).toBe(false);
      const r = await confirmar(e, actaId);
      expect(r.statusCode, r.body).toBe(201);
      const contenido = await contenidoDe(e, "urquiza");
      const { rows } = await e.base.pool.query<{ id: string }>(
        "select id::text as id from red_ferroviaria.tramos where tramo_id = $1 order by vigente_desde",
        [tramoId],
      );
      const comun = { campo: "progresivas", caso: "cambio", acto: ACTO };
      const corrido = contenido.elementos.find((x) => x.id === tramoId);
      expect(corrido?.atributos).toMatchObject({ kmDesde: 233, kmHasta: 584.4 });
      expect(corrido?.recibido).toMatchObject({
        fila: { loCargadoDeLaPlanilla: { kmDesde: 231, kmHasta: 582.4 }, correcciones: [] },
        correcciones: [
          {
            ...{ correccionId: `progresivas-de-tramo/${rows[1]?.id}`, ...comun },
            ...{ desde: "2026-03-01", actoFecha: "2026-02-20" },
            ...{ anterior: { kmDesde: 231, kmHasta: 582.4 }, corregido: { kmDesde: 232, kmHasta: 583.4 } },
          },
          {
            ...{ correccionId: `progresivas-de-tramo/${rows[2]?.id}`, ...comun, desde: FECHA, actoFecha: "2026-06-01" },
            ...{ anterior: { kmDesde: 232, kmHasta: 583.4 }, corregido: { kmDesde: 233, kmHasta: 584.4 } },
          },
        ],
      });
      const otro = contenido.elementos.find((x) => x.tipo === "tramo" && x.ramal === "u2");
      expect(otro?.recibido).toMatchObject({ correcciones: [] });
      // Ni el motivo ni quién la cargó, como en las demás correcciones; y el acto, solo en lo congelado.
      expect(JSON.stringify(contenido)).not.toContain("La AC las volvió a medir");
      expect(JSON.stringify(contenido.elementos.map((x) => x.atributos))).not.toContain(ACTO);
      const { rows: escritos } = await e.base.pool.query<{ todo: string }>(
        `select datos::text as todo from eventos.outbox where tipo like '%acta-de-tdp%' or tipo like '%inventario-de-inicio%'
         union all
         select concat(antes, despues) from auditoria.registro where accion like '%acta-de-tdp%' or accion like '%inventario%'`,
      );
      expect(escritos.length).toBeGreaterThanOrEqual(4);
      expect(escritos.map((x) => x.todo).join() + e.log.join()).not.toContain(ACTO);
    } finally {
      await e.cerrar();
    }
  });
});

describe("una estación cargada más allá de un límite", () => {
  it("REQ-RED-022: una estación mal cargada del otro lado del límite se ve con el acta pendiente y no cuenta como recibida; cargada bien, entra", async () => {
    const e = await crear();
    try {
      const estaciones: Record<string, string> = {};
      // La Belgrano también tiene una del otro lado de su límite: no es de la línea del acta.
      for (const [linea, ramal, nombre] of [
        ["urquiza", "UC", "Yuquerí"],
        ["belgrano", "C", "Socompa"],
      ] as const) {
        await e.escribir(`${CARGA}/lineas`, { codigo: linea, nombre: linea });
        await e.escribir(
          `${CARGA}/listados-de-ramales`,
          ramales(linea, [`21;1;${ramal};;231,000;582,400;351,400;;;en operación`]),
        );
        const alta = await e.escribir(`${CARGA}/estaciones`, {
          linea,
          // El km es 263: se cargó 623.
          estaciones: [estacion(nombre, 623, ramal.toLowerCase()), estacion("Bien", 240, ramal.toLowerCase())],
        });
        estaciones[linea] = alta.estaciones[0].estacionId;
      }
      const limites: Record<string, string> = {};
      for (const [ramal, km] of [
        ["uc", 582.4],
        ["uc", 600],
        ["uc", 700],
        ["c", 582.4],
      ] as const) {
        const { limiteId } = await e.escribir(`${CARGA}/limites`, {
          ...{ ramal, km, tipo: "fin-de-concesion", fuente: "Mapa", vigenteDesde: DESDE },
        });
        limites[`${ramal} ${km}`] = limiteId;
      }
      const { actaId, huellaDelInventario } = await e.escribir(ACTAS, acta("urquiza"));
      // La deja afuera el límite más cercano de los que pasó.
      const limiteId = limites["uc 600"];
      const afuera = [{ estacionId: estaciones.urquiza, nombre: "Yuquerí", ramal: "uc", km: 623, limiteId }];
      for (const quien of [USUARIOS.otroConcesionario, USUARIOS.cnrt]) {
        const { seCongela } = await e.leer(`${ACTAS}/${actaId}`, quien);
        expect(seCongela.estacionesMasAllaDelLimite, quien.id).toEqual(afuera);
        expect(seCongela.cambioLaRed).toBe(false);
      }
      await descartar(e, actaId);

      // Si nadie la corrige, queda escrita en su lista y en ninguna otra.
      const belgrano = await congelar(e, "belgrano");
      expect(belgrano.estacionesMasAllaDelLimite).toEqual([
        { estacionId: estaciones.belgrano, nombre: "Socompa", ramal: "c", km: 623, limiteId: limites["c 582.4"] },
      ]);
      expect(belgrano.estaciones.map((x) => x.nombre)).toEqual(["Bien"]);
      expect(belgrano.estacionesSinUbicar).toEqual([]);

      // Su km no se corrige a través del límite (`cambio-de-extension`): se libera el nombre, se da de baja y se carga bien.
      const motivo = "Se cargó 623 y es 263";
      const deBaja = { estacionId: estaciones.urquiza, motivo };
      await e.rechazar(422, `${CARGA}/correcciones-de-km-de-estaciones`, { ...deBaja, km: 263 });
      await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: estaciones.urquiza, nombre: "Error 623", motivo });
      await e.escribir(`${CARGA}/bajas-de-estaciones`, deBaja);
      await e.escribir(`${CARGA}/estaciones`, { linea: "urquiza", estaciones: [estacion("Yuquerí", 263)] });
      const otra = await e.escribir(ACTAS, acta("urquiza"));
      expect(otra.huellaDelInventario).not.toBe(huellaDelInventario);
      expect((await e.leer(`${ACTAS}/${otra.actaId}`)).seCongela.estacionesMasAllaDelLimite).toEqual([]);
      const r = await confirmar(e, otra.actaId);
      expect(r.statusCode, r.body).toBe(201);
      const urquiza = await contenidoDe(e, "urquiza");
      expect(urquiza.estacionesMasAllaDelLimite).toEqual([]);
      expect(urquiza.estaciones.map((x) => [x.nombre, x.km])).toEqual([
        ["Bien", 240],
        ["Yuquerí", 263],
      ]);
    } finally {
      await e.cerrar();
    }
  });
});

describe("omitir un texto anterior a una corrección", () => {
  let e: Entorno;
  let estacionId: string;
  let correcciones: { correccionId: string; campo: string; anterior: string }[];
  const de = (anterior: string) => {
    const { correccionId, campo } = correcciones.find((c) => c.anterior === anterior) as (typeof correcciones)[number];
    return { correccionId, campo };
  };
  const TEXTOS = `${ACTAS}/textos-corregidos?linea=urquiza&fechaDelActa=${HOY}`;

  beforeAll(async () => {
    e = await crear();
    await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      ramales("urquiza", [`21;1;UC;${ENTRE_VIEJO};231,000;582,400;351,400;;;en operación`]),
    );
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      ...{ linea: "urquiza", estaciones: [estacion("Yuqueri", 235)] },
    });
    estacionId = estaciones[0].estacionId;
    // El nombre pasa por el de una persona y vuelve: es lo corregido de una corrección y lo anterior de la siguiente.
    for (const nombre of [NOMBRE_VIEJO, "Yuquerí"]) {
      await e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: estacionId, nombre, motivo: "Mal escrito" });
    }
    await e.escribir(`${CARGA}/correcciones-de-filas`, {
      ...{ linea: "urquiza", pagina: 21, fila: 1, motivo: "Nombra a una persona" },
      corregida: { entre: "Concordia – Garupá" },
    });
    await e.escribir(`${CARGA}/obras-de-arte`, OBRAS_DE_URQUIZA);
    await e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, {
      obraDeArteId: (await e.base.pool.query("select id::text as id from red_ferroviaria.obras_de_arte")).rows[0].id,
      ...{ caso: "mal-cargado", estados: { general: "M" }, motivo: "Mal leído" },
    });
    correcciones = (await e.leer(TEXTOS)).correcciones;
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: quien registra ve qué textos anteriores se pueden omitir; los demás, no (403)", async () => {
    expect(correcciones).toEqual([
      {
        ...{ correccionId: expect.stringMatching(/^nombre\/\d+$/), campo: "nombre" },
        ...{ de: { tipo: "estacion", id: estacionId }, anterior: "Yuqueri", corregido: NOMBRE_VIEJO },
      },
      {
        ...{ correccionId: expect.stringMatching(/^nombre\/\d+$/), campo: "nombre" },
        ...{ de: { tipo: "estacion", id: estacionId }, anterior: NOMBRE_VIEJO, corregido: "Yuquerí" },
      },
      {
        ...{ correccionId: expect.stringMatching(/^fila-del-listado\/\d+$/), campo: "entre" },
        de: { tipo: "fila-del-listado", id: expect.stringMatching(/^\d+$/) },
        ...{ anterior: ENTRE_VIEJO, corregido: "Concordia – Garupá" },
      },
    ]);
    const { cnrt, operador, subcontratista, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    for (const quien of [cnrt, operador, subcontratista, otraEmpresa, soloBelgrano, soloU2]) {
      expect((await e.pedir("GET", quien, TEXTOS)).statusCode, quien.id).toBe(403);
    }
  });

  it("REQ-RED-022: omitir un valor de estado responde 422 y no registra nada", async () => {
    const { rows } = await e.base.pool.query(
      "select id::text as id from red_ferroviaria.correcciones_de_obras_de_arte",
    );
    const antes = await e.asentados();
    for (const [correccionId, campo] of [
      [`estado-de-obra/${rows[0].id}`, "calificacion"],
      [de(ENTRE_VIEJO).correccionId, "situacion"],
      [de(ENTRE_VIEJO).correccionId, "km"],
      [de(ENTRE_VIEJO).correccionId, "clase"],
      [de(NOMBRE_VIEJO).correccionId, "tipo"],
    ]) {
      const omisiones = [{ correccionId, campo, motivo: MOTIVO_DE_OMISION }];
      const problema = await e.rechazar(422, ACTAS, acta("urquiza", { omisiones }));
      expect(problema.codigo, campo).toBe("omision-de-un-valor-de-estado");
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-022: sin motivo, repetida, de una corrección que no se congela o de un texto que volvió a valer responde 422", async () => {
    const antes = await e.asentados();
    const suya = { ...de(NOMBRE_VIEJO), motivo: MOTIVO_DE_OMISION };
    for (const omisiones of [
      [{ ...suya, motivo: " " }],
      [de(NOMBRE_VIEJO)],
      [suya, suya],
      [{ ...suya, correccionId: "nombre/999999" }],
      [{ ...suya, campo: "entre" }],
    ]) {
      const problema = await e.rechazar(422, ACTAS, acta("urquiza", { omisiones }));
      expect(problema.codigo).toBe("omision-invalida");
      expect(JSON.stringify(problema)).not.toContain(NOMBRE_VIEJO);
    }
    await e.rechazar(400, ACTAS, acta("urquiza", { omisiones: [{ ...suya, motivo: "Nombraba\u0000" }] }));
    expect(await e.asentados()).toEqual(antes);
    // El nombre omitido vuelve a ser el que vale: se congela, así que no se omite.
    const nombrar = (nombre: string) =>
      e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: estacionId, nombre, motivo: "Mal escrito" });
    await nombrar(NOMBRE_VIEJO);
    const conElNombre = await e.asentados();
    const problema = await e.rechazar(422, ACTAS, acta("urquiza", { omisiones: [suya] }));
    expect(problema.codigo).toBe("omision-invalida");
    expect(problema.detail).toContain(`${suya.correccionId}: su texto anterior es el que vale hoy`);
    expect(JSON.stringify(problema)).not.toContain(NOMBRE_VIEJO);
    expect(await e.asentados()).toEqual(conElNombre);
    await nombrar("Yuquerí");
  });

  it("REQ-RED-022: con un acta pendiente se ve lo omitido con su motivo y el id; el motivo, solo el concesionario", async () => {
    const omisiones = [{ ...de(NOMBRE_VIEJO), motivo: ` ${MOTIVO_DE_OMISION} ` }];
    const { actaId, huellaDelInventario } = await e.escribir(ACTAS, acta("urquiza", { omisiones }));
    const leida = await e.leer(`${ACTAS}/${actaId}`, USUARIOS.otroConcesionario);
    expect(leida.textosOmitidos).toEqual([{ ...de(NOMBRE_VIEJO), motivo: MOTIVO_DE_OMISION }]);
    expect(leida.seCongela.cambioLaRed).toBe(false);
    expect((await e.leer(`${ACTAS}/${actaId}`, USUARIOS.cnrt)).textosOmitidos).toEqual([de(NOMBRE_VIEJO)]);
    await descartar(e, actaId);
    // Sin pedir nada van los dos valores, y la huella es otra.
    const sinOmitir = await e.escribir(ACTAS, acta("urquiza"));
    expect(sinOmitir.huellaDelInventario).not.toBe(huellaDelInventario);
    expect((await e.leer(`${ACTAS}/${sinOmitir.actaId}`)).textosOmitidos).toEqual([]);
    await descartar(e, sinOmitir.actaId);
  });

  it("REQ-RED-022: si el texto omitido vuelve a ser el que vale, el acta pendiente no se confirma (409)", async () => {
    const omisiones = [{ ...de(NOMBRE_VIEJO), motivo: MOTIVO_DE_OMISION }];
    const { actaId } = await e.escribir(ACTAS, acta("urquiza", { omisiones }));
    const nombrar = (nombre: string) =>
      e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: estacionId, nombre, motivo: "Mal escrito" });
    await nombrar(NOMBRE_VIEJO);
    expect((await e.leer(`${ACTAS}/${actaId}`)).seCongela.cambioLaRed).toBe(true);
    expect((await confirmar(e, actaId)).json().codigo).toBe("red-cambiada");
    await descartar(e, actaId);
    expect((await e.rechazar(422, ACTAS, acta("urquiza", { omisiones }))).codigo).toBe("omision-invalida");
    await nombrar("Yuquerí");
  });

  it("REQ-RED-022: lo omitido sale de todo el contenido y queda el motivo con el id, sin la huella ni el largo", async () => {
    const omisiones = [NOMBRE_VIEJO, ENTRE_VIEJO].map((t) => ({ ...de(t), motivo: MOTIVO_DE_OMISION }));
    const contenido = await congelar(e, "urquiza", { omisiones });
    const todo = JSON.stringify(contenido);
    for (const texto of [NOMBRE_VIEJO, ENTRE_VIEJO]) {
      expect(todo).not.toContain(texto);
      expect(todo).not.toContain(huellaSha256(Buffer.from(texto)));
    }
    expect(contenido.textosOmitidos).toEqual([...omisiones].sort((a, b) => (a.correccionId < b.correccionId ? -1 : 1)));
    const omitido = { omitido: true };
    expect(contenido.estaciones[0]?.correcciones.slice(0, 2)).toMatchObject([
      { anterior: "Yuqueri", corregido: omitido },
      { anterior: omitido, corregido: "Yuquerí" },
    ]);
    expect(contenido.elementos.find((x) => x.tipo === "tramo")?.recibido).toMatchObject({
      entre: "Concordia – Garupá",
      fila: {
        loCargadoDeLaPlanilla: { entre: omitido, ramal: "uc", kmDesde: 231, kmHasta: 582.4 },
        correcciones: [{ anterior: { entre: omitido }, corregido: { entre: "Concordia – Garupá" } }],
      },
    });
    // La auditoría dice qué se omitió, sin el motivo; el evento, nada. El log, tampoco.
    const { rows } = await e.base.pool.query(
      `select despues from auditoria.registro where accion = 'registrar-acta-de-tdp' order by secuencia desc limit 1`,
    );
    expect(rows[0].despues.textosOmitidos).toEqual(
      contenido.textosOmitidos.map(({ correccionId, campo }) => ({ correccionId, campo })),
    );
    const { rows: escritos } = await e.base.pool.query(
      `select coalesce(string_agg(datos::text, ''), '') || (select string_agg(concat(antes, despues), '') from auditoria.registro
                where accion like '%acta-de-tdp%' or accion like '%inventario%') as todo
         from eventos.outbox where tipo like '%acta-de-tdp%' or tipo like '%inventario-de-inicio%'`,
    );
    expect(escritos[0].todo + e.log.join()).not.toContain(MOTIVO_DE_OMISION);
  });

  it("REQ-PLA-011: la exportación sin datos reservados no lleva el motivo de una omisión ni lo congelado", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-red-acta-"));
    const exportar = async (carpeta: string, incluirReservados: boolean) => {
      const donde = path.join(destino, carpeta);
      await exportarEsquemaCompleto(e.base.db as never, {
        ...{ esquema: "red_ferroviaria", destino: donde, formato: "json", incluirReservados },
      });
      const archivos = await readdir(donde);
      const leidos = archivos.map(async (a) => ({ a, contenido: await readFile(path.join(donde, a), "utf8") }));
      return (await Promise.all(leidos)).filter((x) => x.contenido.includes(MOTIVO_DE_OMISION)).map((x) => x.a);
    };
    try {
      expect(await exportar("sin", false)).toEqual([]);
      expect((await exportar("con", true)).sort()).toEqual(["actas_de_tdp.json", "inventarios_de_inicio.json"]);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});

describe("lo que una omisión no puede dejar a la vista", () => {
  const OTRA_FORMA = "PARADA DE  JUAN PEREZ";
  let e: Entorno;
  let estacionId: string;
  let ids: string[];
  const nombrar = (nombre: string) =>
    e.escribir(`${CORRIGE}/nombres`, { de: "estacion", id: estacionId, nombre, motivo: "Mal escrito" });
  const omitir = (cuales: number[], motivo = MOTIVO_DE_OMISION) =>
    acta("urquiza", { omisiones: cuales.map((i) => ({ correccionId: ids[i], campo: "nombre", motivo })) });
  const leerIds = async () => {
    const { correcciones } = await e.leer(`${ACTAS}/textos-corregidos?linea=urquiza&fechaDelActa=${HOY}`);
    ids = correcciones.map((c: { correccionId: string }) => c.correccionId);
  };
  /** Rechaza sin registrar nada y sin repetir el texto, y devuelve lo que dice. */
  const rechaza = async (cuerpo: object): Promise<string> => {
    const antes = await e.asentados();
    const r = await e.rechazar(422, ACTAS, cuerpo);
    expect(r.codigo).toBe("omision-invalida");
    expect(await e.asentados()).toEqual(antes);
    expect(JSON.stringify(r)).not.toMatch(/p[eé]rez|juan/i);
    return r.detail;
  };

  beforeAll(async () => {
    e = await crear();
    await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      ramales("urquiza", ["21;1;UC;;231,000;582,400;351,400;;;en operación"]),
    );
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      ...{ linea: "urquiza", estaciones: [estacion(NOMBRE_VIEJO, 235)] },
    });
    estacionId = estaciones[0].estacionId;
    for (const nombre of [OTRA_FORMA, "Yuquerí"]) await nombrar(nombre);
    await leerIds();
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: el motivo no puede decir el texto que se omite, con otras mayúsculas, tildes o espacios, ni uno de los otros", async () => {
    for (const motivo of [
      `Decía «${NOMBRE_VIEJO}»`,
      "decia parada de juan perez, un vecino",
      "ParadaDeJuanPérez",
      "Parada\u200b de Juan\u00a0Pe\u0301rez",
    ]) {
      expect(await rechaza(omitir([0, 1], motivo)), motivo).toContain("El motivo");
    }
  });

  it("REQ-RED-022: el motivo tampoco puede nombrar a la persona con dos palabras seguidas del texto, ni cortarlo con puntuación", async () => {
    for (const motivo of [
      "Nombraba a Juan Pérez",
      "Nombraba a JUAN PEREZ, un vecino",
      "Nombraba a Pérez, Juan",
      "Nombraba a Juan de la Pérez",
      "Nombraba a JuanPérez",
      "Nombraba a Juan-Pérez",
      "Nombraba a Ju.an P_é_r_e_z",
      "Decía Parada, de Juan",
      "Parada+de.Juan|Pérez",
    ]) {
      expect(await rechaza(omitir([0, 1], motivo)), motivo).toContain("El motivo");
    }
  });

  it("REQ-RED-022: el motivo tampoco puede nombrar a la persona con dos palabras del texto que no van juntas, en cualquier orden", async () => {
    for (const motivo of [
      "Nombraba a Juan, de apellido Pérez",
      "Nombraba a Pérez, un vecino que se llama JUAN",
      "Nombraba a Juan C. Pérez",
      "Era la parada de un tal Pérez",
    ]) {
      const dice = await rechaza(omitir([0, 1], motivo));
      expect(dice, motivo).toContain("El motivo");
      expect(dice, motivo).toContain("escribilo de otra forma");
    }
  });

  it("REQ-RED-022: un motivo legítimo que comparte una sola palabra con el texto se acepta", async () => {
    const motivo = "El nombre de la parada llevaba el de un vecino";
    const { actaId } = await e.escribir(ACTAS, omitir([0, 1], motivo));
    const { textosOmitidos } = await e.leer(`${ACTAS}/${actaId}`);
    expect(textosOmitidos.map((t: { motivo: string }) => t.motivo)).toEqual([motivo, motivo]);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: un motivo sin ningún carácter visible responde 422", async () => {
    for (const motivo of ["\u200b\u2060", "\u00ad", "\u3164", "\u2800", "\u202e \u0301"]) {
      expect(await rechaza(omitir([0, 1], motivo)), JSON.stringify(motivo)).toContain("Por qué se omite");
    }
  });

  it("REQ-RED-022: si queda otra forma del mismo texto responde 422 con el id de su corrección, y con las dos se registra", async () => {
    expect(await rechaza(omitir([0]))).toContain(`${ids[1]}:`);
    expect(await rechaza(omitir([1]))).toContain(`${ids[0]}:`);
    const { actaId } = await e.escribir(ACTAS, omitir([0, 1]));
    expect((await e.leer(`${ACTAS}/${actaId}`)).seCongela.cambioLaRed).toBe(false);
    await descartar(e, actaId);
  });

  it("REQ-RED-022: si otra forma del texto es la que vale hoy, se congela y no se omite ninguna: primero hay que corregirla", async () => {
    await nombrar("Parada de Juan Perez");
    await leerIds();
    for (const cuales of [[0], [0, 1]]) expect(await rechaza(omitir(cuales))).toContain("primero hay que corregirlo");
    await nombrar("Yuquerí Viejo");
    await leerIds();
    expect(ids).toHaveLength(4);
    // «Yuquerí», la tercera, no se parece a ninguno.
    const contenido = await congelar(e, "urquiza", omitir([0, 1, 3]));
    const todo = JSON.stringify(contenido);
    expect(todo).not.toMatch(/p[eé]rez/i);
    expect(contenido.estaciones[0]?.correcciones).toMatchObject([
      { anterior: { omitido: true }, corregido: { omitido: true } },
      { anterior: { omitido: true }, corregido: "Yuquerí" },
      { anterior: "Yuquerí", corregido: { omitido: true } },
      { anterior: { omitido: true }, corregido: "Yuquerí Viejo" },
    ]);
  });
});

describe("el nombre completo de una persona en el texto omitido", () => {
  it("REQ-RED-022: el motivo no puede decir el nombre y el apellido aunque el texto tenga otra palabra en el medio", async () => {
    const e = await crear();
    try {
      await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Parada de Juan Carlos Pérez" });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales("urquiza", ["21;1;UC;;231,000;582,400;351,400;;;en operación"]),
      );
      const corregido = { de: "linea", id: "urquiza", nombre: "Urquiza", motivo: "Mal escrito" };
      await e.escribir(`${CORRIGE}/nombres`, corregido);
      const { correcciones } = await e.leer(`${ACTAS}/textos-corregidos?linea=urquiza&fechaDelActa=${HOY}`);
      const omitir = (motivo: string) =>
        acta("urquiza", { omisiones: [{ correccionId: correcciones[0].correccionId, campo: "nombre", motivo }] });
      const antes = await e.asentados();
      for (const motivo of ["Nombraba a Juan Pérez, un vecino", "Nombraba a J u a n, de apellido Pe-rez"]) {
        const r = await e.rechazar(422, ACTAS, omitir(motivo));
        expect(r.codigo, motivo).toBe("omision-invalida");
        expect(JSON.stringify(r), motivo).not.toMatch(/p[eé]rez|juan|carlos/i);
      }
      expect(await e.asentados()).toEqual(antes);
      await e.escribir(ACTAS, omitir("Nombraba a un vecino de la zona"));
    } finally {
      await e.cerrar();
    }
  });
});

describe("un «entre» corregido más de una vez y el nombre de una estación sin ubicar", () => {
  const [A, B, C] = ["Concordia – Yuquerí", "Campo de Juan Pérez", "Concordia – Garupá"] as const;
  const omitido = { omitido: true };
  let e: Entorno;
  let correcciones: { correccionId: string; campo: string; anterior: string }[];
  const corregirEntre = (entre: string) =>
    e.escribir(`${CARGA}/correcciones-de-filas`, {
      ...{ linea: "urquiza", pagina: 21, fila: 1, motivo: "Mal leído", corregida: { entre } },
    });
  const omitir = (...cuales: string[]) => ({
    omisiones: cuales.map((anterior) => {
      const { correccionId, campo } = correcciones.find(
        (c) => c.anterior === anterior,
      ) as (typeof correcciones)[number];
      return { correccionId, campo, motivo: MOTIVO_DE_OMISION };
    }),
  });
  const leerCorrecciones = async () => {
    ({ correcciones } = await e.leer(`${ACTAS}/textos-corregidos?linea=urquiza&fechaDelActa=${HOY}`));
  };

  beforeAll(async () => {
    e = await crear();
    await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      ramales("urquiza", [`21;1;UC;${A};231,000;582,400;351,400;;;en operación`]),
    );
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      ...{ linea: "urquiza", estaciones: [estacion(NOMBRE_VIEJO, 100)] },
    });
    await e.escribir(`${CORRIGE}/nombres`, {
      ...{ de: "estacion", id: estaciones[0].estacionId, nombre: "Yuquerí", motivo: "Mal escrito" },
    });
  });
  afterAll(() => e?.cerrar());

  it("REQ-RED-022: omitir el «entre» que volvió a ser el que vale hoy responde 422 y no registra nada", async () => {
    for (const entre of [B, A]) await corregirEntre(entre);
    await leerCorrecciones();
    const antes = await e.asentados();
    const problema = await e.rechazar(422, ACTAS, acta("urquiza", omitir(A)));
    expect(problema.codigo).toBe("omision-invalida");
    expect(problema.detail).toContain("su texto anterior es el que vale hoy");
    expect(JSON.stringify(problema)).not.toContain(A);
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-022: el «entre» del medio, omitido, tampoco queda como lo corregido de la corrección de antes; y el nombre omitido de una estación sin ubicar sale de su lista", async () => {
    // La historia de la fila: A, B, A, B y C. Se omite B.
    for (const entre of [B, C]) await corregirEntre(entre);
    await leerCorrecciones();
    const contenido = await congelar(e, "urquiza", omitir(B, NOMBRE_VIEJO));
    const recibido = contenido.elementos.find((x) => x.tipo === "tramo")?.recibido;
    expect(recibido).toMatchObject({
      entre: C,
      fila: {
        loCargadoDeLaPlanilla: { entre: A },
        correcciones: [
          { anterior: { entre: A }, corregido: { entre: omitido } },
          { anterior: { entre: omitido }, corregido: { entre: A } },
          { anterior: { entre: A }, corregido: { entre: omitido } },
          { anterior: { entre: omitido }, corregido: { entre: C } },
        ],
      },
    });
    expect(contenido.estaciones).toEqual([]);
    expect(contenido.estacionesSinUbicar).toMatchObject([
      { nombre: "Yuquerí", motivo: "fuera-de-tramo", correcciones: [{ anterior: omitido, corregido: "Yuquerí" }] },
    ]);
    expect(JSON.stringify(contenido)).not.toMatch(/p[eé]rez/i);
  });
});

describe("un texto que contiene entero al que se omite", () => {
  it("REQ-RED-022: si queda en la historia responde 422 con su id, y si es el que vale hoy no se omite ninguno; una parte de una palabra no cuenta", async () => {
    const e = await crear();
    try {
      await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales("urquiza", ["21;1;UC;;231,000;582,400;351,400;;;en operación"]),
      );
      const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
        ...{ linea: "urquiza", estaciones: [estacion("Juan Pérez", 235)] },
      });
      const nombrar = (nombre: string) =>
        e.escribir(`${CORRIGE}/nombres`, {
          ...{ de: "estacion", id: estaciones[0].estacionId, nombre, motivo: "Mal escrito" },
        });
      const omisiones = async (...cuales: number[]) => {
        const { correcciones } = await e.leer(`${ACTAS}/textos-corregidos?linea=urquiza&fechaDelActa=${HOY}`);
        return cuales.map((i) => ({
          ...{ correccionId: correcciones[i].correccionId as string, campo: "nombre", motivo: MOTIVO_DE_OMISION },
        }));
      };
      const rechaza = async (pedidas: object[]): Promise<string> => {
        const antes = await e.asentados();
        const r = await e.rechazar(422, ACTAS, acta("urquiza", { omisiones: pedidas }));
        expect(r.codigo).toBe("omision-invalida");
        expect(JSON.stringify(r)).not.toMatch(/p[eé]rez/i);
        expect(await e.asentados()).toEqual(antes);
        return r.detail;
      };
      await nombrar("Parada (JUAN PEREZ)");
      // El que lo contiene es el que vale hoy.
      expect(await rechaza(await omisiones(0))).toContain("primero hay que corregirlo");
      // «San Juan Perezoso» tiene las mismas letras seguidas, pero no la misma palabra.
      await nombrar("San Juan Perezoso");
      await nombrar("Yuquerí");
      const [, conMas] = await omisiones(0, 1);
      expect(await rechaza(await omisiones(0))).toContain(`${conMas?.correccionId}:`);
      const contenido = await congelar(e, "urquiza", { omisiones: await omisiones(0, 1) });
      expect(contenido.estaciones[0]?.correcciones).toMatchObject([
        { anterior: { omitido: true }, corregido: { omitido: true } },
        { anterior: { omitido: true }, corregido: "San Juan Perezoso" },
        { anterior: "San Juan Perezoso", corregido: "Yuquerí" },
      ]);
      expect(JSON.stringify(contenido)).not.toMatch(/p[eé]rez(?!oso)/i);
    } finally {
      await e.cerrar();
    }
  });
});

/** El contenido como se armaba antes: sin decir su formato. */
const contenidoAnterior = async (e: Entorno, linea: string) => ({
  ...{ linea, fechaDeTdP: HOY, acta: `Acta ${linea}` },
  elementos: await elementosDeLaRedALaFecha(e.base.db, { linea, fecha: HOY }),
});

describe("lo registrado o congelado antes de este formato", () => {
  let e: Entorno;
  beforeAll(async () => {
    e = await crear();
    for (const [codigo, ramal] of [
      ["urquiza", "UC"],
      ["belgrano", "C"],
    ] as const) {
      await e.escribir(`${CARGA}/lineas`, { codigo, nombre: codigo });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales(codigo, [`21;1;${ramal};;1,000;9,000;8,000;;;en operación`]),
      );
    }
  });
  afterAll(() => e?.cerrar());

  const anterior = (linea: string) => contenidoAnterior(e, linea);

  it("REQ-RED-022: un acta registrada antes y confirmada después responde 409 y dice por qué y qué hacer", async () => {
    const huella = huellaDeContenido(await anterior("urquiza"));
    const { actaId } = await e.escribir(ACTAS, acta("urquiza"));
    // Sin el valor al azar, que las de antes no tenían.
    const resto = await huellaDelResto(e.base.db, "urquiza", HOY, null);
    await descartar(e, actaId);
    const vieja = await e.base.pool.query(
      `insert into red_ferroviaria.actas_de_tdp (linea, fecha_del_acta, referencia_del_acta, archivo_clave, archivo_version,
              archivo_huella, archivo_tamano, huella_del_inventario, huella_del_resto, registrada_por)
       select linea, fecha_del_acta, referencia_del_acta, archivo_clave || '.vieja', archivo_version, archivo_huella,
              archivo_tamano, $2, $3, registrada_por from red_ferroviaria.actas_de_tdp where id = $1 returning id::text as id`,
      [actaId, huella, resto],
    );
    const id = vieja.rows[0].id;
    // La red es la que se registró: no hay que decir que cambió.
    // La lista de las estaciones de más allá de un límite no se arma con ese formato: no se dice que no hay ninguna.
    expect((await e.leer(`${ACTAS}/${id}`)).seCongela).toMatchObject({
      ...{ cambioLaRed: false, estacionesMasAllaDelLimite: null },
    });
    const r = await confirmar(e, id);
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json()).toMatchObject({
      codigo: "acta-de-un-formato-anterior",
      detail: expect.stringMatching(/descartar.*registrar/i),
    });
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toBeNull();
    await descartar(e, id);
    expect((await congelar(e, "urquiza")).formato).toBe(2);
  });

  it("REQ-RED-022: un inventario congelado antes se lee, se verifica y se compara como se guardó, sin recalcular nada", async () => {
    const contenido = await anterior("belgrano");
    await e.base.pool.query(
      `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
       values ('belgrano', $1, 'Acta belgrano', $2::jsonb, $3, 'usuario:u-1')`,
      [HOY, jsonCanonico(contenido), huellaDeContenido(contenido)],
    );
    const leido = await inventarioDeInicio(crearDb(e.base.poolApp), { linea: "belgrano" });
    expect(leido?.contenido).toEqual(JSON.parse(jsonCanonico(contenido)));
    expect(leido?.contenido).not.toHaveProperty("formato");
    expect(leido?.verificacion).toEqual({ huellaRecalculada: huellaDeContenido(contenido), coincide: true });
    const comparacion = await compararConElInventarioDeInicio(e.base.db, { linea: "belgrano", fecha: HOY });
    expect(comparacion).toMatchObject({ empeorados: [], sinVigencia: [] });
  });

  it("REQ-RED-022: el formato y lo omitido de un acta no cambian después de registrarla", async () => {
    const { rows } = await e.base.pool.query(
      "select id::text as id from red_ferroviaria.actas_de_tdp order by id limit 1",
    );
    await e.escribir(`${CARGA}/lineas`, { codigo: "san-martin", nombre: "San Martín" });
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      ramales("san-martin", ["21;1;SM;;1,000;9,000;8,000;;;en operación"]),
    );
    const { actaId } = await e.escribir(ACTAS, acta("san-martin"));
    for (const cambio of ["formato = 1", `textos_omitidos = '[{"motivo":"x"}]'`]) {
      const cambiar = (id: string) =>
        e.base.poolApp.query(
          `update red_ferroviaria.actas_de_tdp set ${cambio}, estado = 'descartada', respondida_por = 'usuario:x',
                  respondida_en = now(), motivo_del_descarte = 'No' where id = $1`,
          [id],
        );
      await expect(cambiar(actaId)).rejects.toMatchObject({ code: "23001" });
      await expect(cambiar(rows[0].id)).rejects.toMatchObject({ code: "23001" });
    }
  });
});

describe("la API anterior, que sigue atendiendo durante el despliegue", () => {
  let e: Entorno;
  beforeAll(async () => {
    e = await crear();
    for (const [codigo, ramal] of [
      ["urquiza", "UC"],
      ["belgrano", "C"],
    ] as const) {
      await e.escribir(`${CARGA}/lineas`, { codigo, nombre: codigo });
      await e.escribir(
        `${CARGA}/listados-de-ramales`,
        ramales(codigo, [`21;1;${ramal};;1,000;9,000;8,000;;;en operación`]),
      );
    }
  });
  afterAll(() => e?.cerrar());

  /** Lo que escribe la API anterior, con sus mismas sentencias y con `crm_app`: no conoce el formato ni lo omitido. */
  const comoLaApiAnterior = {
    async registrar(linea: string) {
      const contenido = await contenidoAnterior(e, linea);
      const { rows } = await e.base.poolApp.query<{ id: string }>(
        `insert into red_ferroviaria.actas_de_tdp as a
                (linea, fecha_del_acta, referencia_del_acta, archivo_clave, archivo_version, archivo_huella, archivo_tamano,
                 huella_del_inventario, huella_del_resto, registrada_por, registrada_en)
         values ($1, $2::date, $3, $4, '1', $5, 20, $6, $5, 'usuario:quien-registra', now()) returning a.id::text as id`,
        [linea, HOY, contenido.acta, `vieja/${linea}.pdf`, "a".repeat(64), huellaDeContenido(contenido)],
      );
      return { id: rows[0]?.id as string, contenido };
    },
    /** Congela y confirma en una transacción, como hace: si la base rechaza algo, no queda nada. */
    async confirmar(id: string, contenido: Awaited<ReturnType<typeof contenidoAnterior>>) {
      const conexion = await e.base.poolApp.connect();
      try {
        await conexion.query("begin");
        const { rows } = await conexion.query(
          `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
           values ($1, $2::date, $3, $4::jsonb, $5, 'usuario:quien-confirma') returning id::text as id`,
          [contenido.linea, HOY, contenido.acta, jsonCanonico(contenido), huellaDeContenido(contenido)],
        );
        await conexion.query(
          `update red_ferroviaria.actas_de_tdp a
              set estado = 'confirmada', respondida_por = 'usuario:quien-confirma', respondida_en = now(),
                  inventario_id = $2::bigint, motivo_del_descarte = null
            where a.id = $1::bigint`,
          [id, rows[0].id],
        );
        await conexion.query("commit");
      } catch (error) {
        await conexion.query("rollback");
        throw error;
      } finally {
        conexion.release();
      }
    },
  };
  it("REQ-RED-022: la base rechaza que la API anterior confirme un acta del formato 1, y no queda nada congelado; descartarla, sí", async () => {
    const { id, contenido } = await comoLaApiAnterior.registrar("urquiza");
    await expect(comoLaApiAnterior.confirmar(id, contenido)).rejects.toMatchObject({
      code: "23514",
      message: expect.stringMatching(/formato anterior.*descarta.*registra/i),
    });
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toBeNull();
    expect((await e.leer(`${ACTAS}/${id}`)).estado).toBe("pendiente");
    const { rowCount } = await e.base.poolApp.query(
      `update red_ferroviaria.actas_de_tdp a
          set estado = 'descartada', respondida_por = 'usuario:quien-confirma', respondida_en = now(),
              inventario_id = null, motivo_del_descarte = 'Se registra de nuevo'
        where a.id = $1::bigint`,
      [id],
    );
    expect(rowCount).toBe(1);
    expect((await congelar(e, "urquiza")).formato).toBe(2);
  });

  it("REQ-RED-022: un acta del formato 1 confirmada antes de la migración se sigue leyendo, con su inventario como se guardó", async () => {
    const { id, contenido } = await comoLaApiAnterior.registrar("belgrano");
    // Se confirmó cuando la base todavía no tenía la regla.
    await e.base.pool.query("alter table red_ferroviaria.actas_de_tdp disable trigger se_responde");
    await comoLaApiAnterior.confirmar(id, contenido);
    await e.base.pool.query("alter table red_ferroviaria.actas_de_tdp enable trigger se_responde");
    const leida = await e.leer(`${ACTAS}/${id}`);
    expect(leida).toMatchObject({ estado: "confirmada", seCongela: null, textosOmitidos: [] });
    const inventario = await inventarioDeInicio(crearDb(e.base.poolApp), { linea: "belgrano" });
    expect(inventario).toMatchObject({ inventarioId: leida.inventarioId, verificacion: { coincide: true } });
    expect(inventario?.contenido).toEqual(JSON.parse(jsonCanonico(contenido)));
    expect((await e.rechazar(409, ACTAS, acta("belgrano"))).codigo).toBe("inventario-de-inicio-registrado");
  });
});
