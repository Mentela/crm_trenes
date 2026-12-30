// La red (T1-380) y los módulos de la etapa 1 (T1-376) contra PostgreSQL y S3 reales. La base compartida empieza como las
// de antes de T1-380, con algunos sucesos y sin red, y una carga con la misma semilla la completa. La toma de posesión
// ya pasó, para llegar al pasivo que se detecta después. Los casos con una persona en el medio van en bases aparte, que
// se cortan ahí mismo: ninguna carga de más.
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { verificarCadena } from "@crm/auditoria";
import { migrarMonorepo } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admitirBase } from "./base.ts";
import { BIENES_POR_LINEA } from "./bienes.ts";
import { cargar, type Resumen, SEMILLA } from "./cargar.ts";
import { generarCasos } from "./casos.ts";
import { diaDeHace, fechaCivil, leerContexto } from "./contexto.ts";
import { leerEntorno } from "./entorno.ts";
import { type Aplicacion, montarAplicacion, type Pedido, USUARIOS } from "./montaje.ts";
import { exigirSinDatosDePersonas, REGLAS, textosPorCampo } from "./reglas.test-utils.ts";
import { cargarSeguimiento } from "./seguimientoDeSucesos.ts";
import { cargarCaso, claveDe, crearCliente, type Suceso } from "./sucesos.ts";

const DIA = 86_400_000;
/**
 * Todas las cargas y las personas de este archivo pasan en el mismo instante (T1-589): si la medianoche argentina cayera
 * entre dos cargas, el parte de la víspera saldría a tiempo en una y tarde en la otra. La base sigue con la hora real y
 * fecha sola algunos registros. Por eso el instante va una hora adelante: nada de lo que ella fecha queda en el futuro.
 */
const REFERENCIA = new Date(Date.now() + 3_600_000);
const RELOJ = relojFijo(REFERENCIA);
const TOMA_DE_POSESION = new Date(REFERENCIA.getTime() - 60 * DIA).toISOString();
/** Los sucesos que ya tenía la base que se cargó antes, sin red. */
const DE_ANTES = 3;

let base: BaseDePrueba;
let s3: S3DePrueba;
let aplicacion: Aplicacion;
let conRed: Resumen;
let repetida: Resumen;
/** Lo que se envió al completar la base, y al repetir la carga. */
const despues: Pedido[] = [];
const alRepetir: Pedido[] = [];

const entorno = () => ({
  NODE_ENV: "test",
  DATABASE_URL: base.urlApp,
  DATABASE_URL_MIGRACION: base.urlMigrador,
  ARCHIVOS_S3_ENDPOINT: s3.endpoint,
  ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
  ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
  ARCHIVOS_S3_BUCKET: "crm-pruebas-datos",
  CONCESION_TOMA_DE_POSESION: TOMA_DE_POSESION,
});

const cargarAnotando = (pedidos: Pedido[]) =>
  cargar({
    entorno: entorno(),
    referencia: REFERENCIA,
    reloj: RELOJ,
    alPedir: (pedido) => {
      if (pedido.metodo !== "GET") pedidos.push(pedido);
    },
  });

/** Deja la base como una carga de antes de T1-380, que se cortó: marcada, migrada y con sucesos, sin red. */
async function cargarSinRed() {
  const entornoLeido = leerEntorno(entorno());
  const admitida = await admitirBase(
    entornoLeido,
    { semilla: SEMILLA, referencia: REFERENCIA, reloj: RELOJ },
    async () => {},
  );
  try {
    await migrarMonorepo(admitida.pool, path.resolve(import.meta.dirname, "../../.."));
    const vieja = await montar(base);
    const casos = generarCasos({ semilla: SEMILLA, referencia: admitida.referencia });
    for (const caso of casos.slice(0, DE_ANTES)) await cargarCaso(crearCliente(vieja.pedir), caso, undefined, RELOJ);
    await vieja.cerrar();
  } finally {
    await admitida.soltar();
  }
}

/** Como lo deja T1-404 en el realm: el ramal, en minúscula, como en los módulos. */
const SUBCONTRATISTA = {
  ...USUARIOS.subcontratista,
  alcance: { ...USUARIOS.subcontratista.alcance, ramales: ["c3"] },
};

function montar({ poolApp }: BaseDePrueba, reloj = RELOJ) {
  const configuracion = configuracionDesdeEntorno(entorno());
  return montarAplicacion({
    pool: poolApp,
    almacen: crearAlmacen(configuracion),
    tamanoMaximoDeArchivo: configuracion.tamanoMaximo,
    usuarios: { subcontratista: SUBCONTRATISTA },
    reloj,
    concesion: {
      empresa: "concesionaria",
      tomaDePosesion: new Date(TOMA_DE_POSESION),
      finDeConcesion: "2077-02-28",
    },
  });
}

beforeAll(async () => {
  [base, s3] = await Promise.all([crearBaseDePrueba(), levantarS3DePrueba()]);
  await cargarSinRed();
  conRed = await cargarAnotando(despues);
  repetida = await cargarAnotando(alRepetir);
  aplicacion = await montar(base);
});

/** La red y los sucesos, para copiarla en cada caso con una persona: ninguno los vuelve a cargar. */
let hastaLosSucesos: BaseDePrueba;
beforeAll(async () => {
  hastaLosSucesos = await crearBaseDePrueba();
  const carga = cargar({
    entorno: {
      ...entorno(),
      DATABASE_URL: hastaLosSucesos.urlApp,
      DATABASE_URL_MIGRACION: hastaLosSucesos.urlMigrador,
    },
    referencia: REFERENCIA,
    reloj: RELOJ,
    alPedir: ({ metodo, url }) => {
      if (metodo === "POST" && url.startsWith("/bienes/")) throw new Error("hasta acá");
    },
  });
  await expect(carga).rejects.toThrow("hasta acá");
});

afterAll(async () => {
  await hastaLosSucesos?.cerrar();
  await aplicacion?.cerrar();
  await base?.cerrar();
  await s3?.detener();
});

const leer = <T>(url: string) => crearCliente(aplicacion.pedir).leer<T>("concesionario", url);
const cuenta = (modulo: string) => conRed.modulos[modulo]?.cuenta;

describe("con la red cargada", () => {
  it("completa la base que se había cargado sin ella, sin repetir los sucesos, y repetirla no escribe nada", async () => {
    const total = generarCasos({ semilla: SEMILLA, referencia: conRed.referencia }).length;
    expect(conRed).toMatchObject({ registrados: total - DE_ANTES, existentes: DE_ANTES });
    expect(despues.filter((p) => p.url === "/sucesos")).toHaveLength(total - DE_ANTES);
    expect(alRepetir).toEqual([]);
    expect(repetida).toEqual({ ...conRed, registrados: 0, existentes: total });
    // Un suceso guarda si pasó dentro de la concesión cuando se registra: los de antes no cambian (README).
    const { sucesos } = await leer<{ sucesos: (Suceso & { fueraDeLaConcesion: boolean })[] }>("/sucesos?limite=200");
    const viejos = generarCasos({ semilla: SEMILLA, referencia: conRed.referencia }).slice(0, DE_ANTES);
    const fuera = sucesos.filter((s) => s.fueraDeLaConcesion).map(claveDe);
    expect(fuera.sort()).toEqual(viejos.map((c) => c.clave).sort());
  });

  it("REQ-RED-001: la red tiene datos de las tres líneas, cada una con ramales, tramos, eje, pasos a nivel y obras de arte", async () => {
    const lineas = ["belgrano", "san-martin", "urquiza"];
    const hoy = fechaCivil(REFERENCIA);
    type Linea = { codigo: string; nombre: string; ramales: { nombre: string }[] };
    const red = await leer<{ lineas: Linea[] }>("/red/ramales");
    expect(red.lineas.map((l) => l.codigo)).toEqual(lineas);
    for (const { nombre, ramales } of red.lineas) {
      for (const n of [nombre, ...ramales.map((r) => r.nombre)]) expect(n).toContain("DATO DE PRUEBA");
    }
    const { tramos } = await leer<{ tramos: { linea: string }[] }>(`/red/tramos?fecha=${hoy}&limite=500`);
    expect([...new Set(tramos.map((t) => t.linea))].sort()).toEqual(lineas);
    type Capa = { features: { properties: { linea: string } }[]; sinGeometria: unknown[] };
    const capa = await leer<Capa>(`/red/capa?fecha=${hoy}`);
    expect([...new Set(capa.features.map((f) => f.properties.linea))].sort()).toEqual(lineas);
    // Todos los tramos se ven en el mapa.
    expect(capa.sinGeometria).toEqual([]);
    expect(capa.features).toHaveLength(tramos.length);

    type Filas = { leidas: number; cargadas: number; rechazadas: number };
    const { importaciones } = await leer<{ importaciones: { linea: string; listado: string; filas: Filas }[] }>(
      "/red/importaciones?limite=200",
    );
    expect(importaciones).toHaveLength(12);
    for (const { linea, listado, filas } of importaciones) {
      expect(filas, `${linea} ${listado}`).toMatchObject({ cargadas: filas.leidas, rechazadas: 0 });
      expect(filas.leidas, `${linea} ${listado}`).toBeGreaterThan(0);
    }
    expect(Object.values(cuenta("Red ferroviaria") ?? {}).every((n) => n > 0)).toBe(true);
  });

  it("REQ-RED-012: una ficha muestra la estación con su nombre limpio y el paso a nivel de los sucesos recurrentes", async () => {
    const ficha = await leer(`/red/ficha?fecha=${fechaCivil(REFERENCIA)}&ramal=uc&km=251.6`);
    expect(ficha).toMatchObject({
      dentro: true,
      estaciones: [expect.objectContaining({ nombre: "Paso de los Libres" })],
      pasosANivel: [expect.objectContaining({ km: 251.6 })],
    });
    // Garupá – Posadas viene en el listado y pasa el límite (13_PBCP_LU.md, I5 e I6).
    expect(await leer(`/red/ficha?fecha=${fechaCivil(REFERENCIA)}&ramal=uc&km=590`)).toMatchObject({ dentro: false });
  });

  it("REQ-RED-006: el subcontratista ve lo del ramal C3, que mantiene, y nada de otro", async () => {
    const suyo = <T>(url: string) => crearCliente(aplicacion.pedir).leer<T>("subcontratista", url);
    const hoy = fechaCivil(REFERENCIA);
    const { lineas } = await suyo<{ lineas: { codigo: string; ramales: { id: string }[] }[] }>("/red/ramales");
    expect(lineas).toEqual([
      expect.objectContaining({ codigo: "belgrano", ramales: [expect.objectContaining({ id: "c3" })] }),
    ]);
    for (const lista of ["tramos", "sucesos"] as const) {
      const url = lista === "tramos" ? `/red/tramos?fecha=${hoy}&limite=500` : "/sucesos?limite=200";
      const pagina = await suyo<Record<string, { ramal: string }[]>>(url);
      const deTodos = await leer<Record<string, { ramal: string }[]>>(url);
      const delC3 = deTodos[lista]?.filter((x) => x.ramal === "c3") ?? [];
      expect(delC3.length, lista).toBeGreaterThan(0);
      expect(delC3.length, lista).toBeLessThan(deTodos[lista]?.length ?? 0);
      expect(pagina[lista], lista).toHaveLength(delC3.length);
      expect(new Set(pagina[lista]?.map((x) => x.ramal)), lista).toEqual(new Set(["c3"]));
    }
    const { estado } = await aplicacion.pedir({
      usuario: "subcontratista",
      metodo: "GET",
      url: `/red/ficha?fecha=${hoy}&ramal=cc&km=550`,
    });
    expect(estado).toBe(404);
    // Contrato 21.1.1: con la autorización del Concedente, anterior a que empiece.
    const ficha = await leer<{ responsables: { mantenimiento: object } }>(`/red/ficha?fecha=${hoy}&ramal=c3&km=970`);
    expect(ficha.responsables.mantenimiento).toMatchObject({ empresa: "via-norte" });
  });

  it("dice lo que sigue sin poder cargarse: la adenda y la licencia del simulador", () => {
    const pendientes = Object.values(conRed.modulos).flatMap((m) => m.pendientes);
    expect(pendientes).toEqual([expect.stringContaining("adenda"), expect.stringContaining("licencia")]);
    expect(conRed.avisos).toEqual([]);
  });

  it("deja 60 bienes o más, de todas las clases y en todos los estados, ubicados en las tres líneas", async () => {
    type Bien = { clase: string; tipo: string; estado: string; linea: string };
    const { bienes } = await leer<{ bienes: Bien[] }>("/bienes/inventario?limite=200");
    expect(bienes.length).toBeGreaterThanOrEqual(60);
    expect(bienes).toHaveLength(3 * BIENES_POR_LINEA);
    const distintos = (campo: keyof Bien) => [...new Set(bienes.map((b) => b[campo]))].sort();
    expect(distintos("clase")).toEqual([
      "incorporado",
      "instrumental",
      "material",
      "resultante_de_obra",
      "transferido",
    ]);
    expect(distintos("estado")).toEqual(["bueno", "fuera_de_servicio", "malo", "regular"]);
    expect(distintos("tipo")).toHaveLength(10);
    expect(distintos("linea")).toEqual(["belgrano", "san-martin", "urquiza"]);
    // El F1 tiene las progresivas al revés: sus bienes caen adentro igual.
    const { bienes: delF1 } = await leer<{ bienes: { km: number }[] }>("/bienes/inventario?ramal=f1");
    expect(delF1.length).toBeGreaterThan(0);
    for (const { km } of delF1) expect(km > 0.211 && km < 11.63, String(km)).toBe(true);
  });

  it("REQ-BIE-003 y REQ-BIE-006: el informe conjunto de Belgrano queda cerrado y el inventario inicial, congelado con su acta", async () => {
    type Informe = { linea: string; cerradoPor: string; bienes: number; enDiscrepancia: number };
    const { informes } = await leer<{ informes: Informe[] }>("/bienes/informes-conjuntos");
    expect(informes).toEqual([
      expect.objectContaining({
        linea: "belgrano",
        cerradoPor: `usuario:${USUARIOS["lector-datos-reservados"].id}`,
        enDiscrepancia: 3,
      }),
    ]);
    const { inventarios } = await leer<{ inventarios: { id: string; bienes: number }[] }>(
      "/bienes/inventarios-iniciales",
    );
    expect(inventarios).toHaveLength(1);
    expect(inventarios[0]?.bienes).toBe(informes[0]?.bienes);
    const inicial = await leer<{
      acta: object;
      comunicaciones: unknown[];
      contenido: { bienes: { existencia: string }[] };
    }>(`/bienes/inventarios-iniciales/${inventarios[0]?.id}`);
    // Lo pide un usuario y lo confirma otro; la ruta de un solo paso no se usa.
    expect(inicial).toMatchObject({
      pedidoPor: `usuario:${USUARIOS.concesionario.id}`,
      congeladoPor: `usuario:${USUARIOS["jefe-via-belgrano"].id}`,
    });
    expect(despues.filter((p) => p.url === "/bienes/inventarios-iniciales")).toEqual([]);
    expect(inicial.acta).toMatchObject({
      constancias: [{ parte: "concesionario" }, { parte: "concedente" }, { parte: "bcyl" }],
    });
    expect(inicial.comunicaciones).toHaveLength(1);
    expect(inicial.contenido.bienes.map((b) => b.existencia)).not.toContain("no_relevada");
  });

  it("deja observaciones con su foto, ocupaciones de cada carácter y Belgrano relevada entera (contrato 6.1)", async () => {
    const { observaciones } = await leer<{ observaciones: { fotos: unknown[] }[] }>("/bienes/observaciones");
    expect(observaciones).toHaveLength(9);
    for (const { fotos } of observaciones) expect(fotos).toHaveLength(1);
    const { ocupaciones } = await leer<{ ocupaciones: { caracter: string }[] }>("/bienes/ocupaciones");
    expect(new Set(ocupaciones.map((o) => o.caracter)).size).toBe(6);
    expect(cuenta("Bienes")).toMatchObject({ "ocupación en curso": 6, "ocupación liberada": 1 });
    const { bienes } = await leer<{ bienes: { existencia: string }[] }>("/bienes/relevamientos?linea=belgrano");
    expect(new Set(bienes.map((b) => b.existencia))).toEqual(new Set(["verificada", "faltante"]));
    expect(cuenta("Bienes")?.["existencia no_relevada"]).toBeGreaterThan(0);
  });

  it("deja reclamos en cada estado que se alcanza, uno con su acta confirmada y comunicada (contrato 9.6.7)", async () => {
    expect(cuenta("Bienes")).toMatchObject({
      "reclamo sin_acta": 2,
      "reclamo acta_sin_confirmar": 1,
      "reclamo acta_confirmada": 1,
    });
    type Reclamo = {
      referencia: string;
      constatacion: { comunicaciones: unknown[] } | null;
      evaluacion: { calificacion: string };
    };
    const { reclamos } = await leer<{ reclamos: Reclamo[] }>("/bienes/reclamos");
    const confirmado = reclamos.find((r) => r.referencia.includes("ACTA-CONFIRMADA"));
    expect(confirmado?.constatacion?.comunicaciones).toHaveLength(1);
    // Con el inventario inicial congelado, los que tienen un estado constatado se califican. El que no lo tiene queda sin
    // comparar: el maestro recién sabe el estado del bien desde el día de la carga.
    const calificaciones = reclamos.map((r) => [/\[([^\]]+)\]/.exec(r.referencia)?.[1], r.evaluacion.calificacion]);
    expect(Object.fromEntries(calificaciones)).toEqual({
      "RECLAMO-SIN-ESTADO": "sin_linea_de_base",
      "RECLAMO-SIN-ACTA": "deterioro_respecto_del_inicio",
      "RECLAMO-ACTA-SIN-CONFIRMAR": "pendiente_de_constatacion",
      "RECLAMO-ACTA-CONFIRMADA": "no_sancionable",
    });
  });

  it("deja la línea de base presentada y un pasivo preexistente comunicado a la AC (contrato 19.4 y 19.5.1)", async () => {
    expect(cuenta("Ambiente")).toEqual({
      "SGAS presentado": 1,
      "SGAS sin presentar": 1,
      "pedido cumplido": 1,
      "pedido en_curso": 1,
      "pedido vencido": 1,
      "línea de base presentada": 1,
      "pasivo comunicado": 1,
    });
    const { versiones } = await leer<{ versiones: object[] }>("/ambiente/linea-de-base/versiones");
    expect(versiones).toEqual([expect.objectContaining({ cantidadDePuntos: 1, cantidadDePasivos: 1 })]);
  });

  it("deja planes de respuesta, un simulacro, la capacitación, contactos y recursos de auxilio (contrato 7.6.2)", async () => {
    expect(cuenta("Plan de respuesta")).toEqual({
      "versión comunicada": 1,
      "versión sin comunicar": 2,
      "cambio atendido": 1,
      "cambio pendiente": 1,
      simulacro: 1,
      "persona del padrón": 4,
      capacitación: 1,
      contacto: 8,
      "recurso disponible": 3,
      "recurso en_uso": 1,
      "recurso fuera_de_servicio": 1,
    });
    type Accion = { estado: string };
    const { simulacros } = await leer<{ simulacros: { acciones: Accion[] }[] }>(
      "/sucesos/plan-de-respuesta/simulacros",
    );
    expect(simulacros[0]?.acciones.map((a) => a.estado).sort()).toEqual(["cumplida", "pendiente"]);
  });

  it("deja avisos, pedidos de informe, daños, demandas y partes diarios en los estados que muestran sus pantallas", async () => {
    expect(cuenta("Seguimiento de sucesos")).toEqual({
      aviso: 3,
      "aviso validado": 2,
      "pedido de informe cumplido": 1,
      "pedido de informe en_curso": 1,
      "pedido de informe vencido": 1,
      "reconstrucción cerrada": 1,
      "reconstrucción pendiente": 1,
      "demanda cumplido": 1,
      "demanda en_curso": 1,
      "demanda vencido": 1,
      "parte diario cumplida": 1,
      "parte diario vencida": 1,
    });
    type Dano = { planilla: { firmadoPor: string | null }; registradoPor: string };
    const { danos } = await leer<{ danos: Dano[] }>("/sucesos/danos");
    // SO-PE-001/04: la planilla la firma el Jefe de UP, no quien la cargó.
    expect(danos.map((d) => d.planilla.firmadoPor).sort()).toEqual(
      [`usuario:${USUARIOS["jefe-up-belgrano"].id}`, null].sort(),
    );
    for (const { registradoPor } of danos) expect(registradoPor).toBe(`usuario:${USUARIOS.concesionario.id}`);
  });

  // SO-PE-001 V.1.12: el parte de un día vence al terminar el siguiente. La hora es la del reloj de la carga, no la real.
  it.each([
    { cuando: "un minuto antes de", corrido: -60_000, estado: "cumplida" },
    { cuando: "un minuto después de", corrido: 60_000, estado: "cumplida_tarde" },
  ])("el parte de la víspera que se envía $cuando la medianoche argentina queda como $estado", async (caso) => {
    const medianoche = new Date(`${diaDeHace(REFERENCIA, -1)}T00:00:00-03:00`);
    const reloj = relojFijo(new Date(medianoche.getTime() + caso.corrido));
    const otra = await crearBaseDePrueba({ plantilla: hastaLosSucesos.nombre });
    let suya: Aplicacion | undefined;
    try {
      suya = await montar(otra, reloj);
      const cliente = crearCliente(suya.pedir);
      // Sin los sucesos de la carga solo quedan los partes.
      const opciones = { referencia: REFERENCIA, tomaDePosesion: new Date(TOMA_DE_POSESION), reloj };
      const { cuenta: partes } = await cargarSeguimiento(cliente, await leerContexto(cliente, opciones));
      expect(partes).toEqual({ [`parte diario ${caso.estado}`]: 1, "parte diario vencida": 1 });
    } finally {
      await suya?.cerrar();
      await otra.cerrar();
    }
  });

  it("deja licencias, inspecciones con su desvío, residuos, gestión social y remediaciones en cada estado (contrato 19)", async () => {
    expect(cuenta("Gestión ambiental")).toEqual({
      "licencia vigente": 1,
      "licencia por_vencer": 1,
      "licencia vencido": 1,
      "inspección conforme": 1,
      "inspección no_conforme": 2,
      "desvío abierto": 1,
      "desvío cerrado": 1,
      "acción correctiva abierta": 1,
      "acción correctiva cerrada": 1,
      "retiro abierto": 1,
      "retiro cerrado": 1,
      "registro social reunion": 1,
      "registro social convenio": 1,
      "registro social permiso_de_paso": 1,
      "reclamo de la comunidad respondido": 1,
      "reclamo de la comunidad vencido": 1,
      "remediación planificada": 1,
      "remediación remediada": 1,
    });
    // Quien verifica la acción no es quien la cargó.
    const { acciones } = await leer<{ acciones: { id: string; estado: string; registradoPor: string }[] }>(
      "/ambiente/acciones-correctivas",
    );
    const cerrada = acciones.find((a) => a.estado === "cerrada");
    const { verificaciones } = await leer<{ verificaciones: { verificadaPor: string }[] }>(
      `/ambiente/acciones-correctivas/${cerrada?.id}`,
    );
    expect(verificaciones).toHaveLength(1);
    expect(verificaciones[0]?.verificadaPor).not.toBe(cerrada?.registradoPor);
  });

  it("deja operadores, solicitudes en cada estado, un convenio, y los valores del peaje por tramo", () => {
    expect(cuenta("Acceso")).toMatchObject({
      "operador confirmado": 3,
      "operador sin confirmar": 1,
      "solicitud aprobada": 2,
      "solicitud rechazada": 1,
      "solicitud recibida": 1,
      "convenio firmado": 1,
    });
    expect(cuenta("Peaje")).toMatchObject({ incremento_temporal_tramo: 1, ramal_c14: 1 });
    expect(despues.map((p) => (p.cuerpo as { tramo?: object }).tramo)).toContainEqual({
      ramal: "c",
      kmDesde: 0,
      kmHasta: 38.5,
    });
  });

  it("quien aprueba no es quien registró: solicitudes, alta de la concesionaria, actas de constatación y el inventario inicial", async () => {
    const { rows } = await base.pool.query<{ que: string; registro: string; aprobo: string }>(
      `select 'solicitud' as que, registrado_por as registro, resuelta_por as aprobo from acceso.solicitudes
        where resuelta_por is not null
        union all
       select 'operador', registrado_por, alta_confirmada_por from acceso.operadores
        where es_la_concesionaria and alta_confirmada_por is not null
        union all
       select 'acta', a.cargada_por, c.confirmada_por from bienes.confirmaciones_de_constatacion c
         join bienes.constataciones_de_reclamo a on a.reclamo_id = c.reclamo_id
        union all
       select 'inventario', pedido_por, respondido_por from bienes.pedidos_de_congelamiento`,
    );
    expect(rows.map((r) => r.que).sort()).toEqual([
      "acta",
      "inventario",
      "operador",
      "solicitud",
      "solicitud",
      "solicitud",
    ]);
    for (const { que, registro, aprobo } of rows) expect(aprobo, que).not.toBe(registro);
  });

  it("la cadena de auditoría queda íntegra y a nombre de usuarios del realm", async () => {
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, primerError: null });
    const { rows } = await base.pool.query<{ actor: string }>("select distinct actor from auditoria.registro");
    const delRealm = Object.values(USUARIOS).map((u) => `usuario:${u.id}`);
    for (const { actor } of rows) expect(delRealm).toContain(actor);
  });

  it("si una persona cambió lo cargado, repetirla no lo duplica ni lo pisa", async () => {
    const hacer = async (metodo: "POST" | "PATCH", url: string, cuerpo: object) => {
      const { estado, cuerpo: error } = await aplicacion.pedir({ usuario: "concesionario", metodo, url, cuerpo });
      expect(estado, `${url}: ${JSON.stringify(error)}`).toBeLessThan(300);
    };
    // Por su clave: la ruta los ordena por un id al azar.
    const { pasivos } = await leer<{ pasivos: { id: string; descripcion: string }[] }>("/ambiente/pasivos-detectados");
    for (const clave of ["PASIVO-PREEXISTENTE", "PASIVO-REMEDIADO", "PASIVO-A-REMEDIAR"]) {
      const url = `/ambiente/pasivos-detectados/${pasivos.find((p) => p.descripcion.includes(`[${clave}]`))?.id}`;
      const { version } = await leer<{ version: number }>(url);
      await hacer("PATCH", url, { version, descripcion: "lo escribió una persona" });
    }
    const RECLAMOS = "/ambiente/gestion-social/reclamos";
    const { reclamos } = await leer<{ reclamos: { id: string; descripcion: string }[] }>(RECLAMOS);
    for (const clave of ["COMUNIDAD-RESPONDIDO", "COMUNIDAD-VENCIDO"]) {
      const url = `${RECLAMOS}/${reclamos.find((r) => r.descripcion.includes(`[${clave}]`))?.id}`;
      const { version } = await leer<{ version: number }>(url);
      await hacer("PATCH", url, { version, descripcion: "lo escribió una persona" });
    }
    // Corrige la línea de base, que ya se presentó, y congela otra versión: presentarla es cosa de ella.
    const { puntos } = await leer<{ puntos: { id: string; version: number }[] }>("/ambiente/linea-de-base/puntos");
    const punto = `/ambiente/linea-de-base/puntos/${puntos[0]?.id}`;
    await hacer("PATCH", punto, { version: puntos[0]?.version, km: 3 });
    await hacer("POST", "/ambiente/linea-de-base/versiones", { linea: "belgrano" });
    type Bien = { id: string; descripcion: string; version: number };
    const { bienes } = await leer<{ bienes: Bien[] }>("/bienes/inventario?limite=200");
    const inmueble = bienes.find((b) => b.descripcion.includes("BIEN-belgrano-02"));
    await hacer("PATCH", `/bienes/inventario/${inmueble?.id}`, {
      version: inmueble?.version,
      tipo: "otro",
      descripcion: "lo escribió una persona",
    });
    const { operadores } = await leer<{ operadores: { id: string; linea: string }[] }>("/acceso/operadores");
    await hacer("POST", `/acceso/operadores/${operadores.find((o) => o.linea === "urquiza")?.id}/vinculacion`, {
      vinculado: false,
      causa: null,
      vigenteDesde: fechaCivil(REFERENCIA),
      fundamento: "lo escribió una persona",
    });
    const escrituras: Pedido[] = [];
    await cargarAnotando(escrituras);
    expect(escrituras).toEqual([]);
  });

  /** Una base aparte cuya carga se corta donde se pida, para meter en el medio lo que haría una persona. */
  async function conOtraBase(
    probar: (otra: {
      cargarla(pedidos?: Pedido[]): Promise<Resumen>;
      cortarla(donde: RegExp | ((pedido: Pedido) => boolean)): Promise<Pedido>;
      hacer<T = unknown>(
        usuario: Pedido["usuario"],
        metodo: Pedido["metodo"],
        url: string,
        cuerpo?: object,
      ): Promise<T>;
    }) => Promise<void>,
    { vacia = false } = {},
  ) {
    const otra = await crearBaseDePrueba(vacia ? {} : { plantilla: hastaLosSucesos.nombre });
    let suya: Aplicacion | undefined;
    const urls = { DATABASE_URL: otra.urlApp, DATABASE_URL_MIGRACION: otra.urlMigrador };
    const correr = (alPedir: (pedido: Pedido) => void) =>
      cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA, reloj: RELOJ, alPedir });
    try {
      await probar({
        cargarla: (pedidos = []) =>
          correr((pedido) => {
            if (pedido.metodo !== "GET") pedidos.push(pedido);
          }),
        async cortarla(donde) {
          let ultimo: Pedido | undefined;
          const carga = correr((pedido) => {
            if (pedido.metodo !== "POST") return;
            if (!(donde instanceof RegExp ? donde.test(pedido.url) : donde(pedido))) return;
            ultimo = pedido;
            throw new Error("se cortó");
          });
          await expect(carga).rejects.toThrow("se cortó");
          return ultimo as unknown as Pedido;
        },
        async hacer<T>(usuario: Pedido["usuario"], metodo: Pedido["metodo"], url: string, cuerpo?: object) {
          suya ??= await montar(otra);
          const respuesta = await suya.pedir({ usuario, metodo, url, ...(cuerpo ? { cuerpo } : {}) });
          expect(respuesta.estado, `${url}: ${JSON.stringify(respuesta.cuerpo)}`).toBeLessThan(300);
          return respuesta.cuerpo as T;
        },
      });
    } finally {
      await suya?.cerrar();
      await otra.cerrar();
    }
  }

  const BASE = "/ambiente/linea-de-base";
  const PEDIDOS = "/bienes/pedidos-de-congelamiento";
  const DEL_INVENTARIO = /inventarios-iniciales|pedidos-de-congelamiento/;
  const DEL_INVENTARIO_O_LA_RED = /^\/red|informes-conjuntos|inventarios-iniciales|pedidos-de-congelamiento/;
  it("no congela ni presenta una línea de base con registros de una persona", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      const { cuerpo, url } = await cortarla(/linea-de-base\/puntos$/);
      await hacer("concesionario", "POST", url, { ...cuerpo, descripcion: "lo escribió una persona" });

      const { modulos } = await cargarla();

      expect(modulos.Ambiente?.pendientes).toEqual([expect.stringContaining("que cargó una persona")]);
      expect(Object.keys(modulos.Ambiente?.cuenta ?? {}).join()).not.toContain("línea de base");
    }));

  it("no toca la línea que cargó una persona, ni cierra el informe conjunto con un bien que ella cambió", () =>
    conOtraBase(
      async ({ cargarla, cortarla, hacer }) => {
        await cortarla(/carga-inicial\/lineas$/);
        await hacer("concesionario", "POST", "/red/carga-inicial/lineas", { codigo: "urquiza", nombre: "Urquiza" });
        const ramal = { id: "uc", linea: "urquiza", nombre: "Ramal UC" };
        await hacer("concesionario", "POST", "/red/carga-inicial/ramales", ramal);
        await cortarla(/informes-conjuntos$/);
        type Bien = { id: string; version: number };
        const { bienes } = await hacer<{ bienes: Bien[] }>("concesionario", "GET", "/bienes/inventario?linea=belgrano");
        const url = `/bienes/inventario/${bienes[0]?.id}`;
        await hacer("concesionario", "PATCH", url, {
          version: bienes[0]?.version,
          descripcion: "lo cambió una persona",
        });

        const escrituras: Pedido[] = [];
        const { modulos } = await cargarla(escrituras);

        expect(escrituras.filter((p) => DEL_INVENTARIO_O_LA_RED.test(p.url))).toEqual([]);
        expect(modulos["Red ferroviaria"]?.pendientes).toEqual([expect.stringContaining("urquiza")]);
        expect(modulos.Bienes?.pendientes).toEqual([
          expect.stringContaining("cierre del informe conjunto"),
          "Bienes de urquiza: la red de la línea no está cargada",
        ]);
        expect(await hacer("concesionario", "GET", "/red/ramales")).toMatchObject({
          lineas: [{ codigo: "belgrano" }, { codigo: "san-martin" }, { nombre: "Urquiza", ramales: [{ id: "uc" }] }],
        });
      },
      { vacia: true },
    ));

  type Congelar = { id: string; estado: string; pedidoPor: string; respondidoPor: string | null };

  // Con el acta de la carga y uno de sus dos usuarios: alcanza con que el otro no sea el suyo.
  it.each<{ pide: Pedido["usuario"]; confirma: Pedido["usuario"] }>([
    { pide: "jefe-transporte-belgrano", confirma: "jefe-via-belgrano" },
    { pide: "concesionario", confirma: "jefe-transporte-belgrano" },
  ])(
    "no carga ni comunica el acta de un inventario inicial que pidió $pide y confirmó $confirma",
    ({ pide, confirma }) =>
      conOtraBase(async ({ cargarla, cortarla, hacer }) => {
        const { cuerpo, url } = await cortarla(/pedidos-de-congelamiento$/);
        const { id } = await hacer<Congelar>(pide, "POST", url, cuerpo);
        const { inventarioId } = await hacer<{ inventarioId: string }>(confirma, "POST", `${url}/${id}/confirmacion`);
        const inventario = `/bienes/inventarios-iniciales/${inventarioId}`;
        const congelado = await hacer("concesionario", "GET", inventario);

        const escrituras: Pedido[] = [];
        const { modulos } = await cargarla(escrituras);

        expect(escrituras.filter((p) => DEL_INVENTARIO.test(p.url))).toEqual([]);
        expect(modulos.Bienes?.pendientes).toEqual([expect.stringContaining("acta del inventario inicial")]);
        expect(await hacer("concesionario", "GET", inventario)).toEqual(congelado);
      }),
  );

  it("REQ-BIE-006: cortada entre el pedido y la confirmación, al repetirla otra persona confirma ese pedido y termina igual", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      const confirmacion = await cortarla(/pedidos-de-congelamiento\/[^/]+\/confirmacion$/);
      expect(confirmacion.usuario).toBe("jefe-via-belgrano");
      const pedidos = () => hacer<{ pedidos: Congelar[] }>("concesionario", "GET", PEDIDOS);
      const [dejado] = (await pedidos()).pedidos;
      expect(dejado).toMatchObject({ estado: "abierto", pedidoPor: `usuario:${USUARIOS.concesionario.id}` });
      const iniciales = "/bienes/inventarios-iniciales";
      expect(await hacer("concesionario", "GET", iniciales)).toMatchObject({ inventarios: [] });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      expect(escrituras.filter((p) => DEL_INVENTARIO.test(p.url)).map((p) => [p.usuario, p.url])).toEqual([
        ["jefe-via-belgrano", `${PEDIDOS}/${dejado?.id}/confirmacion`],
        ["concesionario", expect.stringMatching(/inventarios-iniciales\/[^/]+\/acta$/)],
        ["concesionario", expect.stringMatching(/inventarios-iniciales\/[^/]+\/comunicaciones$/)],
      ]);
      expect(modulos.Bienes).toEqual(conRed.modulos.Bienes);
      expect((await pedidos()).pedidos).toEqual([
        expect.objectContaining({
          id: dejado?.id,
          estado: "confirmado",
          respondidoPor: `usuario:${USUARIOS["jefe-via-belgrano"].id}`,
        }),
      ]);

      const alRepetirla: Pedido[] = [];
      await cargarla(alRepetirla);
      expect(alRepetirla).toEqual([]);
    }));

  it("REQ-BIE-006: el pedido abierto de una persona ajena no lo confirma ni lo rechaza, no congela, avisa y sigue", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      const { cuerpo, url } = await cortarla(/pedidos-de-congelamiento$/);
      const suyo = await hacer<Congelar>("jefe-transporte-belgrano", "POST", url, cuerpo);

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      expect(escrituras.filter((p) => DEL_INVENTARIO.test(p.url))).toEqual([]);
      expect(modulos.Bienes?.pendientes).toEqual([
        expect.stringContaining("el pedido de congelar Belgrano lo hizo o lo respondió una persona"),
      ]);
      expect(await hacer("concesionario", "GET", PEDIDOS)).toMatchObject({ pedidos: [suyo] });
      expect(await hacer("concesionario", "GET", "/bienes/inventarios-iniciales")).toMatchObject({ inventarios: [] });
      // Lo demás se carga igual.
      expect(modulos.Bienes?.cuenta).toMatchObject({ "reclamo acta_confirmada": 1 });
      expect(modulos.Acceso).toEqual(conRed.modulos.Acceso);
    }));

  it("si una persona rechazó el pedido de la carga, no lo vuelve a pedir", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      const confirmacion = await cortarla(/pedidos-de-congelamiento\/[^/]+\/confirmacion$/);
      const rechazo = confirmacion.url.replace(/confirmacion$/, "rechazo");
      await hacer("jefe-transporte-belgrano", "POST", rechazo, { motivo: "la fecha no es la del acta" });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      expect(escrituras.filter((p) => DEL_INVENTARIO.test(p.url))).toEqual([]);
      expect(modulos.Bienes?.pendientes).toEqual([expect.stringContaining("lo respondió una persona")]);
    }));

  it.each<{ caso: string; corte: RegExp; congela: Pedido["usuario"]; corrige?: true; aviso: string }>([
    {
      caso: "corrigió un registro",
      corte: /linea-de-base\/versiones$/,
      congela: "concesionario",
      corrige: true,
      aviso: "o que alguien cambió",
    },
    {
      caso: "la congeló con otro usuario, sin cambiar nada",
      corte: /linea-de-base\/versiones$/,
      congela: "jefe-via-belgrano",
      aviso: "la congeló una persona",
    },
    {
      caso: "la congeló cuando todavía faltaba el pasivo",
      corte: /linea-de-base\/pasivos$/,
      congela: "concesionario",
      aviso: "la congeló una persona",
    },
  ])("no presenta la línea de base de una carga cortada si una persona $caso", ({ corte, congela, corrige, aviso }) =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      await cortarla(corte);
      if (corrige) {
        type Punto = { id: string; version: number };
        const { puntos } = await hacer<{ puntos: Punto[] }>("concesionario", "GET", `${BASE}/puntos`);
        await hacer("concesionario", "PATCH", `${BASE}/puntos/${puntos[0]?.id}`, {
          version: puntos[0]?.version,
          km: 3,
        });
      }
      await hacer(congela, "POST", `${BASE}/versiones`, { linea: "belgrano" });

      const { modulos } = await cargarla();

      expect(modulos.Ambiente?.pendientes).toEqual([expect.stringContaining(aviso)]);
      expect(await hacer("concesionario", "GET", `${BASE}/versiones`)).toMatchObject({
        versiones: [{ presentadaEn: null }],
      });
    }),
  );

  it("lo que una persona cambió o cargó en una carga cortada no se comunica a la AC, a la CNRT ni al concedente", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      /** Cambia el registro sobre el que la carga iba a comunicar. */
      const cambiar = async ({ url }: Pedido, cambios: object) => {
        const registro = url.replace(/\/[a-z]+$/, "");
        const { version } = await hacer<{ version: number }>("concesionario", "GET", registro);
        await hacer("concesionario", "PATCH", registro, { version, ...cambios });
      };
      // La misma acta que iba a cargar, pero de otra persona: la primera es la de RECLAMO-ACTA-SIN-CONFIRMAR.
      const confirmacion = await cortarla(/constatacion\/confirmacion$/);
      const reclamo = confirmacion.url.replace(/\/constatacion\/confirmacion$/, "");
      await cambiar({ ...confirmacion, url: `${reclamo}/constatacion` }, { descripcion: "lo cambió una persona" });
      await cambiar(await cortarla(/pedidos-de-informacion\/[^/]+\/respuesta$/), { asunto: "lo cambió una persona" });
      await cambiar(await cortarla(/pasivos-detectados\/[^/]+\/comunicacion$/), {
        descripcion: "lo cambió una persona",
      });
      const trafico = await cortarla(/decisiones-de-sistema\/[^/]+\/comunicaciones$/);
      const { decididaEl } = await hacer<{ decididaEl: string }>(
        "concesionario",
        "GET",
        trafico.url.replace(/\/comunicaciones$/, ""),
      );
      const unDiaAntes = new Date(Date.parse(decididaEl) - DIA).toISOString().slice(0, 10);
      await cambiar(trafico, { decididaEl: unDiaAntes });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      const comunicadas = escrituras.filter((p) =>
        /respuesta$|decisiones-de-sistema.*comunicaciones$|constatacion|pasivos-detectados/.test(p.url),
      );
      expect(comunicadas).toEqual([]);
      expect(modulos.Ambiente?.pendientes).toEqual([
        expect.stringContaining("respuesta de PEDIDO-RESPONDIDO"),
        expect.stringContaining("aviso del pasivo preexistente"),
      ]);
      expect(modulos.Bienes?.pendientes).toContainEqual(expect.stringContaining("acta de RECLAMO-ACTA-CONFIRMADA"));
      expect(modulos.Tráfico?.pendientes).toEqual([expect.stringContaining("comunicación de la decisión de belgrano")]);
    }));

  it("lo que una persona firmó, clasificó, comunicó o agregó en una carga cortada, la carga no lo firma, no lo cierra ni lo envía", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      // Un desvío con una acción de otra persona: verificar la de la carga lo cerraría.
      const accion = await cortarla(/acciones-correctivas$/);
      await hacer("jefe-via-belgrano", "POST", accion.url, { ...accion.cuerpo, descripcion: "de una persona" });
      const remediacion = await cortarla(/remediaciones$/);
      await hacer("jefe-via-belgrano", "POST", remediacion.url, remediacion.cuerpo);
      const comunicacion = await cortarla(/plan-de-respuesta\/versiones\/[^/]+\/comunicacion$/);
      const coordinaciones = comunicacion.url.replace(/comunicacion$/, "coordinaciones");
      await hacer("concesionario", "POST", coordinaciones, {
        operador: "un operador",
        coordinadaEl: fechaCivil(REFERENCIA),
        constancia: "la cargó una persona",
      });
      const firma = await cortarla(/planilla\/firma$/);
      const dano = firma.url.replace(/\/planilla\/firma$/, "");
      await hacer("jefe-transporte-belgrano", "POST", `${dano}/costos`, {
        area: "personal",
        rubro: "lo agregó una persona",
        cantidad: 1,
        unidad: "HH",
        precioUnitario: "1.00",
      });
      const parte = await cortarla(/documentos-a-la-cnrt$/);
      // Nadie más del realm puede emitirlo: la persona entra con el mismo usuario que la carga.
      await hacer("concesionario", "POST", parte.url, { ...parte.cuerpo, corte: REFERENCIA.toISOString() });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      const suyo = new RegExp(`^${dano}/|/comunicacion$|/envios$|/verificacion$|remediaciones`);
      expect(escrituras.filter((p) => suyo.test(p.url))).toEqual([]);
      expect(modulos["Gestión ambiental"]?.pendientes).toEqual([
        expect.stringContaining("acción correctiva de INSPECCION-CORREGIDA"),
        expect.stringContaining("remediación de PASIVO-REMEDIADO"),
      ]);
      expect(modulos["Plan de respuesta"]?.pendientes).toEqual([
        expect.stringContaining("comunicación de PLAN-VIGENTE"),
      ]);
      expect(modulos["Seguimiento de sucesos"]?.pendientes).toEqual([
        expect.stringContaining("daño de S16"),
        expect.stringContaining("envío del parte diario"),
      ]);

      const alRepetirla: Pedido[] = [];
      await cargarla(alRepetirla);
      expect(alRepetirla).toEqual([]);
    }));

  it("sobre un suceso que cambió una persona no agrega avisos, y no reemplaza el plan que ella cargó", () =>
    conOtraBase(async ({ cargarla, hacer }) => {
      type Lista = { sucesos: { id: string; version: number; otrosDatos: string; km: number }[] };
      const { sucesos } = await hacer<Lista>("concesionario", "GET", "/sucesos?limite=200");
      const suceso = sucesos.find((s) => s.otrosDatos.includes("[HR-A-TIEMPO]"));
      await hacer("concesionario", "PATCH", `/sucesos/${suceso?.id}`, {
        version: suceso?.version,
        km: (suceso?.km ?? 0) + 0.01,
      });
      const hoy = fechaCivil(REFERENCIA);
      await hacer("concesionario", "POST", "/sucesos/plan-de-respuesta/versiones", {
        linea: "belgrano",
        titulo: "el plan de una persona",
        documento: "su documento",
        revisadaEl: hoy,
        motivo: "su motivo",
        responsable: "su responsable",
        vigenteDesde: hoy,
      });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      const alSuceso = new RegExp(`/sucesos/${suceso?.id}/(avisos|validaciones|pedidos)`);
      expect(escrituras.filter((p) => alSuceso.test(p.url))).toEqual([]);
      const { pendientes = [] } = modulos["Seguimiento de sucesos"] ?? {};
      expect(pendientes).toHaveLength(4);
      for (const p of pendientes) expect(p).toContain("de HR-A-TIEMPO: el suceso lo cambió una persona");
      type Versiones = { versiones: { titulo: string }[] };
      const { versiones } = await hacer<Versiones>(
        "concesionario",
        "GET",
        "/sucesos/plan-de-respuesta/versiones?linea=belgrano",
      );
      expect(versiones.map((v) => v.titulo)).toEqual(["el plan de una persona"]);
    }));

  it("sobre un suceso que normalizó una persona no agrega avisos ni un pedido de informe, y lo dice", () =>
    conOtraBase(async ({ cargarla, hacer }) => {
      type Lista = { sucesos: { id: string; version: number; otrosDatos: string }[] };
      const { sucesos } = await hacer<Lista>("concesionario", "GET", "/sucesos?limite=200");
      const suceso = sucesos.find((s) => s.otrosDatos.includes("[HR-A-TIEMPO]"));
      await hacer("concesionario", "POST", `/sucesos/${suceso?.id}/normalizacion`, {
        version: suceso?.version,
        normalizadoEn: REFERENCIA.toISOString(),
      });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      expect(escrituras.filter((p) => p.url.startsWith(`/sucesos/${suceso?.id}/`))).toEqual([]);
      const { pendientes = [] } = modulos["Seguimiento de sucesos"] ?? {};
      expect(pendientes).toHaveLength(4);
      for (const p of pendientes) expect(p).toContain("de HR-A-TIEMPO: el suceso lo cambió una persona");
    }));

  it("cortada mientras cierra, normaliza o avisa, al repetirla sigue sin confundir lo suyo con lo de una persona", () =>
    conOtraBase(
      async ({ cargarla, cortarla }) => {
        await cortarla(/^\/sucesos\/[^/]+\/cierre$/);
        // Entre el inicio de los trabajos y la normalización de HR-TARDE, que después lleva avisos.
        let enCurso = "";
        await cortarla(({ url, cuerpo }) => {
          if (url === "/sucesos") enCurso = String((cuerpo as { otrosDatos: string }).otrosDatos);
          return enCurso.includes("[HR-TARDE]") && url.endsWith("/normalizacion");
        });
        let avisos = 0;
        await cortarla(({ url }) => /^\/sucesos\/[^/]+\/avisos$/.test(url) && ++avisos === 3);
        await cortarla(/pedidos-de-informe\/[^/]+\/descargo$/);
        let costos = 0;
        await cortarla(({ url }) => /danos\/[^/]+\/costos$/.test(url) && ++costos === 2);
        await cortarla(/\/demandas$/);

        const { modulos } = await cargarla();
        expect(modulos["Seguimiento de sucesos"]).toEqual(conRed.modulos["Seguimiento de sucesos"]);

        const alRepetirla: Pedido[] = [];
        await cargarla(alRepetirla);
        expect(alRepetirla).toEqual([]);
      },
      { vacia: true },
    ));

  it("no confirma ni comunica el acta de constatación que cargó otra persona", () =>
    conOtraBase(async ({ cargarla, cortarla, hacer }) => {
      // La primera acta es la de RECLAMO-ACTA-SIN-CONFIRMAR; la segunda, la que la carga confirma y comunica.
      let actas = 0;
      const acta = await cortarla(({ url }) => /\/constatacion$/.test(url) && ++actas === 2);
      await hacer("jefe-via-belgrano", "POST", acta.url, acta.cuerpo);

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      expect(escrituras.filter((p) => p.url.includes("/constatacion"))).toEqual([]);
      expect(modulos.Bienes?.pendientes).toContainEqual(expect.stringContaining("acta de RECLAMO-ACTA-CONFIRMADA"));
    }));

  it("si una persona ya cargó el peaje de Belgrano, el resumen cuenta también lo que agregó en las otras líneas", async () => {
    const otra = await crearBaseDePrueba();
    try {
      const urls = { DATABASE_URL: otra.urlApp, DATABASE_URL_MIGRACION: otra.urlMigrador };
      let valor: object | undefined;
      const cortada = cargar({
        entorno: { ...entorno(), ...urls },
        referencia: REFERENCIA,
        reloj: RELOJ,
        alPedir: ({ metodo, url, cuerpo }) => {
          if (metodo !== "POST" || url !== "/peaje/peaje-maximo") return;
          valor = cuerpo as object;
          throw new Error("se cortó");
        },
      });
      await expect(cortada).rejects.toThrow("se cortó");
      const suya = await montar(otra);
      const { estado } = await suya
        .pedir({
          usuario: "concesionario",
          metodo: "POST",
          url: "/peaje/peaje-maximo",
          cuerpo: {
            ...valor,
            linea: "belgrano",
            acto: { descripcion: "lo escribió una persona", fecha: "2020-01-01" },
          },
        })
        .finally(() => suya.cerrar());
      expect(estado).toBe(201);

      const primera = await cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA, reloj: RELOJ });
      const segunda = await cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA, reloj: RELOJ });

      expect(primera.modulos.Peaje?.cuenta).toMatchObject({ adjudicacion: 3 });
      expect(primera.modulos.Peaje?.cuenta).toEqual(segunda.modulos.Peaje?.cuenta);
    } finally {
      await otra.cerrar();
    }
  });

  describe("nadie es real (Ley 25.326, arts. 2 y 4)", () => {
    const textos = () => textosPorCampo(despues);

    it("todo campo cargado tiene su regla, y toda regla se ejercita", () => {
      expect([...textos().keys()].sort()).toEqual(Object.keys(REGLAS).sort());
    });

    it.each(Object.keys(REGLAS))("%s", (campo) => {
      const valores = [...(textos().get(campo) ?? [])];
      expect(valores.length).toBeGreaterThan(0);
      expect(valores.filter((v) => !REGLAS[campo]?.(v))).toEqual([]);
    });

    it("ningún texto lleva un DNI, un CUIT o CUIL que valide, un correo ni una patente que puedan ser de alguien", () => {
      exigirSinDatosDePersonas(textos());
    });
  });
});

describe("con la toma de posesión por delante, como en desarrollo", () => {
  /** Repite la carga, que se corta donde diga cada intento, hasta que llega al final. */
  async function repetirHastaElFinal<T>(intentar: () => Promise<T>): Promise<{ resultado: T; cortes: number }> {
    for (let cortes = 0; ; cortes += 1) {
      try {
        return { resultado: await intentar(), cortes };
      } catch (error) {
        expect((error as Error).message).toBe("corte");
      }
    }
  }
  const cargarEn = (otra: BaseDePrueba, alPedir: (pedido: Pedido) => void) =>
    cargar({
      entorno: {
        ...entorno(),
        CONCESION_TOMA_DE_POSESION: "",
        DATABASE_URL: otra.urlApp,
        DATABASE_URL_MIGRACION: otra.urlMigrador,
      },
      referencia: REFERENCIA,
      reloj: RELOJ,
      alPedir,
    });

  it("la red que se corta cada pocos pedidos se completa sin repetir nada", async () => {
    const otra = await crearBaseDePrueba();
    let suya: Aplicacion | undefined;
    try {
      // Los dos que no se pueden leer antes de repetirlos: la línea sin ramales y el límite (red.ts).
      const antesDe: ((pedido: Pedido) => boolean)[] = [
        ({ url }) => url.endsWith("/carga-inicial/ramales"),
        ({ url, cuerpo }) =>
          url.endsWith("/listados-de-ramales") && (cuerpo as { linea: string } | undefined)?.linea === "urquiza",
      ];
      const { cortes } = await repetirHastaElFinal(async () => {
        let pedidos = 0;
        const donde = antesDe.shift();
        const carga = cargarEn(otra, (pedido) => {
          if (pedido.metodo === "GET") return;
          if (pedido.url.startsWith("/sucesos")) throw new Error("terminó la red");
          pedidos += 1;
          if (donde ? donde(pedido) : pedidos > 7) throw new Error("corte");
        });
        await carga.catch((error: Error) => {
          if (error.message !== "terminó la red") throw error;
        });
      });
      expect(cortes).toBeGreaterThan(2);
      suya = await montar(otra);
      const deLaOtra = crearCliente(suya.pedir);
      type Red = { lineas: unknown[] };
      type Importaciones = { importaciones: { archivo: string; filas: object }[] };
      const hoy = fechaCivil(REFERENCIA);
      expect(await deLaOtra.leer<Red>("concesionario", "/red/ramales")).toEqual(await leer<Red>("/red/ramales"));
      const importadas = ({ importaciones }: Importaciones) => importaciones.map((i) => [i.archivo, i.filas]);
      const url = "/red/importaciones?limite=200";
      expect(importadas(await deLaOtra.leer("concesionario", url))).toEqual(importadas(await leer(url)));
      type Capa = { features: { geometry: object }[] };
      const trazas = ({ features }: Capa) => features.map((f) => f.geometry);
      const capa = `/red/capa?fecha=${hoy}`;
      expect(trazas(await deLaOtra.leer("concesionario", capa))).toEqual(trazas(await leer(capa)));
    } finally {
      await suya?.cerrar();
      await otra.cerrar();
    }
  });

  it("una carga que se corta cada pocos pedidos se completa sin repetir nada", async () => {
    // Los sucesos ya están: cargar.test.ts corta entre ellos.
    const otra = await crearBaseDePrueba({ plantilla: hastaLosSucesos.nombre });
    try {
      const { resultado: resumen, cortes } = await repetirHastaElFinal(() => {
        let pedidos = 0;
        return cargarEn(otra, ({ metodo }) => {
          if (metodo !== "GET" && ++pedidos > 23) throw new Error("corte");
        });
      });
      expect(cortes).toBeGreaterThan(5);
      const { "pasivo comunicado": _pasivo, ...ambiente } = cuenta("Ambiente") ?? {};
      expect(resumen.modulos.Ambiente).toEqual({
        cuenta: ambiente,
        pendientes: [expect.stringContaining("después de la toma de posesión, que no pasó")],
      });
      for (const modulo of ["Red ferroviaria", "Bienes", "Acceso", "Peaje", "Tráfico", "STC"]) {
        expect(resumen.modulos[modulo], modulo).toEqual(conRed.modulos[modulo]);
      }
      const {
        "Plan de respuesta": plan,
        "Gestión ambiental": gestion,
        "Seguimiento de sucesos": seguimiento,
      } = resumen.modulos;
      expect(plan).toEqual(conRed.modulos["Plan de respuesta"]);
      const antesDeLaToma = (modulo: string, propio: RegExp) =>
        Object.fromEntries(Object.entries(cuenta(modulo) ?? {}).filter(([clave]) => !propio.test(clave)));
      expect(gestion?.cuenta).toEqual(antesDeLaToma("Gestión ambiental", /^remediación/));
      expect(seguimiento?.cuenta).toEqual(antesDeLaToma("Seguimiento de sucesos", /^parte diario/));
      const { rows } = await otra.pool.query(
        `select (select count(*)::int from ambiente.puntos_linea_base) as puntos, (select count(*)::int from ambiente.pasivos_linea_base) as pasivos`,
      );
      expect(rows).toEqual([{ puntos: 1, pasivos: 1 }]);
    } finally {
      await otra.cerrar();
    }
    // Son muchas cargas cortadas: con la máquina ocupada no entra en el minuto de los demás.
  }, 120_000);
});
