// Ningún dato de una persona queda copiado en la auditoría ni en los eventos de la red (T1-500; Ley 25.326, arts. 4, 9 y 10;
// técnico 9.2.6; ADR 0015), atendido con `crm_app`: por la ruta lo que la tiene, y por el caso de uso lo que no. Se carga un
// valor distinto en cada campo que puede nombrar a una persona y después se busca cada uno en todo lo guardado.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportarEsquemaCompleto, sql } from "@crm/db";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarSenalColocada } from "../aplicacion/autoridadVial.ts";
import { darDeBajaPasoANivel } from "../aplicacion/bajaDePasoANivel.ts";
import { cambiarClaseDeVia } from "../aplicacion/capas.ts";
import { registrarAccionLegalDePaso } from "../aplicacion/condicionLegal.ts";
import { darDeBajaDesvioParticular, registrarDesvioParticular } from "../aplicacion/desvios.ts";
import { registrarActaDeTdP, registrarDiscrepancia } from "../aplicacion/inventarioDeInicio.ts";
import { calificarObraDeArte, obrasDeArteALaFecha } from "../aplicacion/obrasDeArte.ts";
import { cambiarAtributosDePasoANivel, pasosANivelALaFecha } from "../aplicacion/pasosANivel.ts";
import { crearEntorno, type Entorno, estacion, HOY, importacion } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const DESDE = "2026-01-01";
const ACTOR = { actor: "usuario:u-concesionario" };
const reloj = relojFijo(`${HOY}T15:00:00Z`);
const motivo = "La lámina decía otra cosa";

/** Cada valor que nombra a una persona, y a qué campo de la tabla va. */
const ARCHIVOS = {
  ramales: "ramales de Olga Secreta.csv",
  pasos: "pasos de Bruno Secreto.csv",
  obras: "obras de Celia Secreta.csv",
  anexo2: "estaciones de Dante Secreto.csv",
  anexo3: "vias de Elsa Secreta.csv",
  activos: "rieles de Fabio Secreto.csv",
};
const TEXTOS = {
  inspector: "Ing. Gloria Secreta",
  titular: "Hugo Secreto",
  descripcion: "Entrada al campo de Irene Secreta",
  tipo: "Demanda contra Julio Secreto",
  constancia: "Secreta, Karina s/ ocupación",
  "fuente.fotos[].nombre": "Lucas Secreto.jpg",
};
/** También se llama `constancia`, pero es la de una señal colocada en un paso. */
const CONSTANCIA_DE_LA_SENAL = "Orden de trabajo firmada por Marta Secreta";
const TODOS = [...Object.values(ARCHIVOS), ...Object.values(TEXTOS), CONSTANCIA_DE_LA_SENAL];

const planilla = (nombre: string, encabezado: string, ...filas: string[]) =>
  importacion("urquiza", nombre, [encabezado, ...filas, ""].join("\n"));

let e: Entorno;
let pasoANivelId: string;
let obraDeArteId: string;
let desvioId: string;
let accionId: string;
let colocacionId: string;
let discrepanciaId: string;

const segmento = async (capa: string) =>
  (await e.leer(`/red/segmentos-de-capa?ramal=x1&fecha=${HOY}&capa=${capa}`)).segmentos[0];

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  const importar = async (ruta: string, cuerpo: object) => {
    const r = await e.escribir(`${CARGA}/${ruta}`, cuerpo);
    expect(r.nuevos, ruta).toBeGreaterThan(0);
  };
  await importar(
    "listados-de-ramales",
    planilla(
      ARCHIVOS.ramales,
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
      "21;1;X1;A – B;0,000;100,000;100,000;;;en operación",
    ),
  );
  await e.escribir(`${CARGA}/estaciones`, { linea: "urquiza", estaciones: [estacion("Parada", 40, "x1")] });
  await importar(
    "coordenadas-de-estaciones",
    planilla(ARCHIVOS.anexo2, "pagina;fila;nombre;ramal;latitud;longitud", `61;1;Parada;X1;31°23'30" S;58°01'12" O`),
  );
  await importar(
    "pasos-a-nivel",
    planilla(
      ARCHIVOS.pasos,
      "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
      "40;1;X1;10,000;Ruta 14;Entre Ríos;Vehicular;Particular;;;;",
      "40;2;X1;11,000;Ruta 15;Entre Ríos;Vehicular;Particular;;;;",
      "40;3;X1;12,000;Ruta 16;Entre Ríos;Vehicular;Particular;;;;",
    ),
  );
  await importar(
    "obras-de-arte",
    planilla(
      ARCHIVOS.obras,
      "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
      "30;1;X1;20,000;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;",
      "30;2;X1;21,000;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;",
    ),
  );
  await importar(
    "anexo-iii",
    planilla(
      ARCHIVOS.anexo3,
      "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
      "528;1;X1;A – B;;0,000;50,000;50,000;20;30;II;ML;II",
    ),
  );
  await importar(
    "activos-lineales",
    planilla(
      ARCHIVOS.activos,
      "pagina;fila;ramal;via;km_desde;km_hasta;longitud;division;corredor;categoria;nombre;conservacion;balasto;perfil_riel;durmientes_por_km;toneladas_por_eje",
      "70;1;X1;;0,000;50,000;50,000;5;Troncal;U.(B);A – B;Bueno;Piedra;42,18;1.500;20",
    ),
  );

  // Lo que vuelve a escribir en la auditoría lo que se cargó de un listado: baja, corrección, partición y corrimiento.
  const pasos = await pasosANivelALaFecha(e.base.dbApp, { fecha: HOY, ramal: "x1" });
  const obras = await obrasDeArteALaFecha(e.base.dbApp, { fecha: HOY, ramal: "x1" });
  pasoANivelId = pasos[0]?.pasoANivelId as string;
  obraDeArteId = obras[0]?.obraDeArteId as string;
  await e.escribir(`${CARGA}/bajas-de-pasos-a-nivel`, { pasoANivelId: pasos[1]?.pasoANivelId, motivo });
  await e.escribir(`${CARGA}/bajas-de-obras-de-arte`, { obraDeArteId: obras[1]?.obraDeArteId, motivo });
  await e.escribir("/red/correcciones/segmentos-de-capa", {
    versionId: (await segmento("superestructura")).versionId,
    caso: "mal-cargado",
    valor: { balasto: "Ripio" },
    motivo,
  });
  await e.escribir(`${CARGA}/clase-de-via-recibida`, {
    versionId: (await segmento("clase")).versionId,
    recibida: "II",
    fundamento: "Acta de TdP, anexo de vía",
  });
  await e.escribir(`${CARGA}/particiones-de-segmentos-de-clase`, {
    versionId: (await segmento("clase")).versionId,
    km: 25,
    motivo,
  });
  const { importaciones } = await e.leer("/red/importaciones?linea=urquiza&listado=activos-lineales");
  await e.escribir("/red/correcciones/inicio-de-importaciones", {
    importacionId: importaciones[0].importacionId,
    inicioAnterior: DESDE,
    inicio: "2026-02-01",
    motivo,
  });
  await e.escribir(`${CARGA}/bajas-de-segmentos-de-capa`, {
    segmentoId: (await segmento("velocidad")).segmentoId,
    motivo,
  });
  await e.escribir("/red/correcciones/progresivas", {
    tramoId: (await e.leer(`/red/tramos?fecha=${HOY}&ramal=x1`)).tramos[0].tramoId,
    kmDesde: 1,
    kmHasta: 101,
    acto: "Nota AC 8/2026",
    actoFecha: "2026-05-01",
    motivo,
  });

  // Lo que todavía no tiene ruta.
  const db = e.base.dbApp;
  await cambiarClaseDeVia(
    db,
    { segmentoId: (await segmento("clase")).segmentoId, actual: "III", fundamento: "Obra", vigenteDesde: HOY },
    ACTOR,
    reloj,
  );
  const otroPaso = { pasoANivelId: pasos[2]?.pasoANivelId as string, fundamento: "Relevamiento" };
  await cambiarAtributosDePasoANivel(db, { ...otroPaso, senalP1: true, vigenteDesde: "2026-05-01" }, ACTOR, reloj);
  await darDeBajaPasoANivel(db, { ...otroPaso, vigenteDesde: HOY }, ACTOR, reloj);
  await calificarObraDeArte(
    db,
    { obraDeArteId, calificacion: "malo", fecha: "2026-05-02", inspector: TEXTOS.inspector, observaciones: "Fisuras" },
    ACTOR,
    reloj,
  );
  const alta = {
    ramal: "x1",
    km: 30,
    titular: TEXTOS.titular,
    descripcion: TEXTOS.descripcion,
    acto: "Resolución 10/2026",
    actoFecha: "2026-02-01",
    fundamento: "Se cargó tarde",
  };
  desvioId = (await registrarDesvioParticular(db, alta, ACTOR, reloj)).desvioId;
  await darDeBajaDesvioParticular(
    db,
    { desvioId, acto: "Resolución 11/2026", actoFecha: "2026-05-01", fundamento: "Se cargó tarde" },
    ACTOR,
    reloj,
  );
  accionId = (
    await registrarAccionLegalDePaso(
      db,
      { pasoANivelId, fecha: "2026-05-01", tipo: TEXTOS.tipo, constancia: TEXTOS.constancia },
      ACTOR,
      reloj,
    )
  ).accionId;
  colocacionId = (
    await registrarSenalColocada(
      db,
      { pasoANivelId, senal: "p1", fecha: "2026-05-02", constancia: CONSTANCIA_DE_LA_SENAL },
      ACTOR,
      reloj,
    )
  ).colocacionId;
  // Congela el dueño de la base: con `crm_app` hace falta el acta pendiente de otra persona (T1-421).
  await e.base.db
    .transaction()
    .execute((trx) =>
      registrarActaDeTdP(trx as never, { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP 1" }, ACTOR, reloj),
    );
  discrepanciaId = (
    await registrarDiscrepancia(
      db,
      {
        linea: "urquiza",
        elemento: { tipo: "paso-a-nivel", id: pasoANivelId },
        tipo: "observacion-de-estado",
        observacion: "Barrera con el brazo partido",
        relevadoEl: HOY,
        fuente: {
          acta: "Acta de relevamiento 3/2026",
          fotos: [
            {
              huella: "d".repeat(64),
              nombre: TEXTOS["fuente.fotos[].nombre"],
              tomadaEn: `${HOY}T10:00:00-03:00`,
              ramal: "x1",
              km: 10,
            },
          ],
        },
      },
      ACTOR,
      reloj,
    )
  ).discrepanciaId;
});
afterAll(() => e?.cerrar());

type Guardado = { campo: string; id: string };
type Registro = { accion: string; recurso: string; antes: unknown; despues: unknown };
const auditoria = async () =>
  (
    await sql<Registro>`select accion, recurso, antes, despues from auditoria.registro order by secuencia`.execute(
      e.base.db,
    )
  ).rows;
const eventos = async () =>
  (
    await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
    select tipo, version, datos from eventos.outbox order by seq`.execute(e.base.db)
  ).rows;
const filas = async () =>
  (
    await sql<{ id: string; recurso: string; campo: string; texto: string; linea: string; registrado_por: string }>`
    select id, recurso, campo, texto, linea, registrado_por from red_ferroviaria.textos_de_la_auditoria`.execute(
      e.base.dbApp,
    )
  ).rows;

describe("los textos que nombran a una persona (T1-500; Ley 25.326)", () => {
  it("REQ-PLA-003: ninguno queda en la auditoría ni en los eventos, y en su lugar dice «[reservado]»", async () => {
    const auditado = await auditoria();
    const publicado = await eventos();
    for (const valor of TODOS) {
      expect
        .soft(
          auditado.filter((r) => JSON.stringify(r).includes(valor)).map((r) => r.accion),
          `${valor} en la auditoría`,
        )
        .toEqual([]);
      expect
        .soft(
          publicado.filter((r) => JSON.stringify(r).includes(valor)).map((r) => r.tipo),
          `${valor} en los eventos`,
        )
        .toEqual([]);
    }
    // Sin esto, los registros que repiten lo cargado podrían no llevar el origen y el caso no probaría nada.
    const conArchivo = new Set(
      auditado.filter((r) => JSON.stringify(r).includes('"archivo":"[reservado]"')).map((r) => r.accion),
    );
    expect([...conArchivo].sort()).toEqual([
      "cambiar-clase-de-via",
      "cargar-clase-de-via-recibida",
      "corregir-segmento-de-capa",
      "correr-con-su-tramo",
      "crear",
      "dar-de-baja-por-mal-cargado",
      "partir-segmento-de-clase",
    ]);
  });

  it("REQ-PLA-003: cada valor está en la tabla, con la línea y quién lo cargó, y el registro auditado lleva su id", async () => {
    const guardados = await filas();
    const importaciones = Object.values(ARCHIVOS).map((texto) => ({ campo: "archivo", texto }));
    const otros = [...Object.entries(TEXTOS), ["constancia", CONSTANCIA_DE_LA_SENAL] as const].map(
      ([campo, texto]) => ({
        campo,
        texto,
      }),
    );
    const loQueDice = (f: { campo: string; texto: string }) => `${f.campo}: ${f.texto}`;
    expect(guardados.map(loQueDice).sort()).toEqual([...importaciones, ...otros].map(loQueDice).sort());
    for (const fila of guardados) {
      expect(fila).toMatchObject({ linea: "urquiza", registrado_por: ACTOR.actor });
    }
    const nombradas = new Set<string>();
    for (const { recurso, antes, despues } of await auditoria()) {
      for (const lado of [antes, despues] as ({ textosGuardados?: Guardado[] } | null)[]) {
        for (const { campo, id } of lado?.textosGuardados ?? []) {
          const fila = guardados.find((f) => f.id === id);
          expect(fila).toMatchObject({ recurso, campo: campo.replace(/\[\d+\]/, "[]") });
          nombradas.add(id);
        }
      }
    }
    expect([...nombradas].sort()).toEqual(guardados.map((f) => f.id).sort());
  });

  it("REQ-RED-012: la baja del desvío nombra las mismas filas que su alta, sin guardar el titular otra vez", async () => {
    const registros = await e.auditoriaDe(`red-ferroviaria.desvio-particular/${desvioId}`);
    const de = (lado: unknown) => (lado as { textosGuardados: Guardado[] }).textosGuardados;
    expect(registros.map((r) => r.accion)).toEqual(["crear", expect.stringContaining("baja")]);
    const delAlta = de(registros[0]?.despues);
    expect(delAlta.map((t) => t.campo)).toEqual(["titular", "descripcion"]);
    expect(de(registros[1]?.antes)).toEqual(delAlta);
    expect(de(registros[1]?.despues)).toEqual(delAlta);
    expect(registros[1]?.despues).toMatchObject({ titular: "[reservado]", descripcion: "[reservado]" });
  });

  it("REQ-PLA-003: los eventos que llevaban el dato salen en la versión 2, sin el campo, con el id para pedirlo", async () => {
    const publicado = await eventos();
    const de = (tipo: string) => publicado.filter((p) => p.tipo === `red-ferroviaria.${tipo}`);
    const casos: [tipo: string, sin: string[], con: object][] = [
      ["obra-de-arte-calificada", ["inspector"], { obraDeArteId, calificacion: "malo", observaciones: "Fisuras" }],
      ["desvio-particular-registrado", ["titular", "descripcion"], { desvioId, km: 30 }],
      ["desvio-particular-dado-de-baja", ["titular", "descripcion"], { desvioId, vigenteHasta: "2026-05-01" }],
      ["accion-legal-de-paso-registrada", ["tipo", "constancia"], { accionId, pasoANivelId, fecha: "2026-05-01" }],
      ["senal-de-paso-colocada", ["constancia"], { colocacionId, pasoANivelId, senal: "p1", fecha: "2026-05-02" }],
      ["discrepancia-registrada", [], { discrepanciaId, fuente: { fotos: [{ huella: "d".repeat(64), km: 10 }] } }],
    ];
    for (const [tipo, sin, con] of casos) {
      const [evento, ...mas] = de(tipo);
      expect(mas, tipo).toEqual([]);
      expect(evento, tipo).toMatchObject({ version: 2, datos: con });
      for (const campo of sin) expect(evento?.datos, tipo).not.toHaveProperty(campo);
    }
    expect(JSON.stringify(de("discrepancia-registrada"))).not.toContain('"nombre"');
    const clase = de("clase-de-via-cambiada").at(-1)?.datos as { anterior?: { origen?: object } };
    expect(clase.anterior?.origen).toMatchObject({ archivo: "[reservado]", pagina: 528, fila: 1 });
    const importadas = publicado.filter((p) => "archivo" in p.datos);
    expect(importadas).toHaveLength(6);
    for (const { version, datos } of importadas) expect([version, datos.archivo]).toEqual([1, "[reservado]"]);
  });

  it("REQ-RED-004: el módulo sigue dando cada dato: el informe con su archivo, y el origen de cada segmento", async () => {
    const { importaciones } = await e.leer("/red/importaciones?linea=urquiza");
    expect(importaciones.map((i: { archivo: string }) => i.archivo).sort()).toEqual(Object.values(ARCHIVOS).sort());
    expect((await segmento("superestructura")).origen).toMatchObject({ archivo: ARCHIVOS.activos, pagina: 70 });
  });

  it("REQ-PLA-003: el OpenAPI pide no escribir datos de personas en cada texto libre que se puede mandar, salvo los que no van", async () => {
    /** Los que van sin esa ayuda, y por qué. Un texto nuevo tiene que llevarla o sumarse acá con su motivo. */
    const SIN_AYUDA: readonly [cual: RegExp, porque: string][] = [
      [/\/nombre$/, "el nombre de una línea, un ramal o una estación: un lugar"],
      [/\/provincia$/, "una provincia, y si no lo es se rechaza"],
      [/\/estados\/\w+$/, "un código del anexo"],
      [/\/valor\/\*(\/texto)?$/, "los datos de la vía, como los imprime el listado"],
      [/^\/red\/carga-inicial\/[\w-]+\/archivo$/, "queda reservado, y su ayuda lo dice"],
      [/\/archivo\/(tipo|contenido)$/, "el PDF del acta: no se audita"],
      [/\/denominacion$/, "identifica al paso, y lleva una ayuda propia"],
    ];
    type Esquema = Record<string, unknown> & { description?: string };
    const textos = new Map<string, string>();
    const recorrer = (esquema: Esquema, donde: string) => {
      const { properties = {}, items, additionalProperties: otros } = esquema;
      const esTexto = [esquema.type].flat().includes("string");
      if (esTexto && !["enum", "const", "pattern"].some((c) => c in esquema)) {
        textos.set(donde, `${textos.get(donde) ?? ""}${esquema.description ?? ""}`);
      }
      for (const [campo, suyo] of Object.entries(properties as Record<string, Esquema>))
        recorrer(suyo, `${donde}/${campo}`);
      if (items) recorrer(items as Esquema, donde);
      if (typeof otros === "object") recorrer(otros as Esquema, `${donde}/*`);
      for (const c of ["anyOf", "oneOf", "allOf"])
        for (const suyo of (esquema[c] ?? []) as Esquema[]) recorrer(suyo, donde);
    };
    type Cuerpo = { content?: Record<string, { schema?: Esquema }> };
    const { paths } = e.app.swagger() as { paths: Record<string, Record<string, { requestBody?: Cuerpo }>> };
    for (const [url, metodos] of Object.entries(paths)) {
      for (const { requestBody } of Object.values(metodos)) {
        for (const { schema } of Object.values(requestBody?.content ?? {})) if (schema) recorrer(schema, url);
      }
    }
    const conAyuda = [...textos].filter(([, ayuda]) => ayuda.includes("No escribas nombres ni datos de personas"));
    const sin = [...textos.keys()].filter((t) => !conAyuda.some(([c]) => c === t));
    expect(sin.filter((t) => !SIN_AYUDA.some(([cual]) => cual.test(t)))).toEqual([]);
    // Ninguna excepción de más: cada una es de un texto que existe y que no lleva la ayuda.
    expect(SIN_AYUDA.filter(([cual]) => !sin.some((t) => cual.test(t)))).toEqual([]);
    expect(conAyuda.length).toBeGreaterThanOrEqual(40);
    const ultimo = (t: string) => t.slice(t.lastIndexOf("/") + 1);
    const nombrados = ["observaciones", "material", "entre", "motivo", "acto", "antecedente", "referenciaDelActa"];
    expect([...new Set(conAyuda.map(([t]) => ultimo(t)))]).toEqual(expect.arrayContaining(nombrados));
    const denominaciones = [...textos].filter(([t]) => ultimo(t) === "denominacion");
    expect(denominaciones.map(([t]) => t).sort()).toEqual([
      "/red/correcciones/datos-de-pasos-a-nivel/denominacion",
      "/red/correcciones/datos-sin-dato-de-pasos-a-nivel/denominacion",
    ]);
    for (const [, ayuda] of denominaciones) expect(ayuda).toContain("no el nombre del propietario");
  });

  it("REQ-PLA-011: la exportación sin datos reservados no lleva ninguno, y con ellos los lleva todos", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-red-textos-"));
    const exportar = async (carpeta: string, incluirReservados: boolean) => {
      const donde = path.join(destino, carpeta);
      await exportarEsquemaCompleto(e.base.db as never, {
        esquema: "red_ferroviaria",
        destino: donde,
        formato: "json",
        incluirReservados,
      });
      const archivos = await readdir(donde);
      return Promise.all(
        archivos.map(async (a) => ({ archivo: a, contenido: await readFile(path.join(donde, a), "utf8") })),
      );
    };
    try {
      const sin = await exportar("sin", false);
      const con = await exportar("con", true);
      const conElValor = (de: typeof sin, valor: string) =>
        de.filter((a) => a.contenido.includes(valor)).map((a) => a.archivo);
      for (const valor of TODOS) {
        expect.soft(conElValor(sin, valor), valor).toEqual([]);
        expect.soft(conElValor(con, valor), valor).toContain("textos_de_la_auditoria.json");
      }
      // El id y el campo sí salen: así se sabe qué texto falta.
      const tabla = sin.find((a) => a.archivo === "textos_de_la_auditoria.json");
      expect(JSON.parse(tabla?.contenido ?? "[]")).toHaveLength(TODOS.length);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });
});
