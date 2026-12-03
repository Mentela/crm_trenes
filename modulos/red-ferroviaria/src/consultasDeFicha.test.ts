// `ConsultasDeRed.ficha` (ADR 0009 §2) contra una base efímera real (ADR 0006), migrada con todo el monorepo: la ficha
// de una ubicación por ramal y km, o por una coordenada que se proyecta al eje, con todo lo que rige ahí a una fecha
// (REQ-RED-035; técnico 9.2.1 inc. 2 y 25.3.7.10), y exactamente lo que regía ese día si la fecha es pasada
// (REQ-RED-033; anexo IV 5). El consumidor solo conoce la interfaz de `contratos.ts` y lee dentro de su transacción.
import path from "node:path";
import type { Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal, darDeBajaEstacion } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cambiarClaseDeVia, registrarSegmentoDeCapa } from "./aplicacion/capas.ts";
import { registrarEjeDeRamal } from "./aplicacion/eje.ts";
import { registrarJurisdiccion } from "./aplicacion/jurisdicciones.ts";
import { registrarLimite } from "./aplicacion/limites.ts";
import { calificarObraDeArte, importarObrasDeArte, obrasDeArteALaFecha } from "./aplicacion/obrasDeArte.ts";
import { cambiarAtributosDePasoANivel, importarPasosANivel, pasosANivelALaFecha } from "./aplicacion/pasosANivel.ts";
import { registrarPunto } from "./aplicacion/puntos.ts";
import { asignarResponsable } from "./aplicacion/responsables.ts";
import { cambiarSituacion } from "./aplicacion/situacion.ts";
import { registrarTramo } from "./aplicacion/tramos.ts";
import { cambiarLimitesDeZona, registrarZona } from "./aplicacion/zonas.ts";
import { crearConsultasDeRed } from "./consultas.ts";
import { type ConsultasDeRed, FUERA_DE_LA_CONCESION, SIN_DATO } from "./contratos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../..");
/** Quien carga los datos: su identificador no tiene que salir nunca por el puerto (ADR 0009 §2). */
const ACTOR = { actor: "usuario:vyo-1" };
const INSPECTOR = "Ing. Paz";
const ENERO = relojFijo("2026-01-01T15:00:00Z");
const SEPTIEMBRE = relojFijo("2026-09-01T15:00:00Z");
const FUENTE = "PBCP Urquiza anexo 1";

/** Eje de la troncal: vértices cada 0,05° de latitud sobre el meridiano 58° O, de 31° S a 31,9° S (km 200 a 300). */
const EJE_TRONCAL: [number, number][] = Array.from({ length: 19 }, (_, i) => [-58, -(31 + i * 0.05)]);
/** Eje de Concordia: sobre el meridiano 59° O, de 31° S a 31,5° S (km 0 a 50). */
const EJE_CONCORDIA: [number, number][] = Array.from({ length: 11 }, (_, i) => [-59, -(31 + i * 0.05)]);

let base: BaseDePrueba;
/** TdP el 1 de enero de 2025: la clase exigida rige desde el 1 de enero de 2027 (técnico 26.2.6). */
const consultas: ConsultasDeRed = crearConsultasDeRed({ tomaDePosesion: "2025-01-01" });
const ids: Record<string, string> = {};

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const ficha = (consulta: Parameters<NonNullable<ConsultasDeRed["ficha"]>>[1]) =>
  consultas.ficha?.(base.db, consulta) ?? Promise.reject(new Error("falta ficha"));

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "u-troncal", linea: "urquiza", nombre: "Troncal" });
    await darDeAltaRamal(trx, { id: "u-concordia", linea: "urquiza", nombre: "Concordia" });
  });
  for (const [ramal, kmDesde, kmHasta, fila] of [
    ["u-troncal", 200, 290, 1],
    ["u-concordia", 0, 50, 2],
  ] as const) {
    ids[ramal] = (
      await registrarTramo(
        base.db,
        {
          ramal,
          kmDesde,
          kmHasta,
          origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila },
          vigenteDesde: "2026-01-01",
        },
        ACTOR,
      )
    ).tramoId;
  }
  await registrarLimite(
    base.db,
    { ramal: "u-troncal", km: 290, tipo: "fin-de-concesion", fuente: FUENTE, vigenteDesde: "2026-01-01" },
    ACTOR,
  );
  for (const [ramal, vertices, kmInicial, kmFinal] of [
    ["u-troncal", EJE_TRONCAL, 200, 300],
    ["u-concordia", EJE_CONCORDIA, 0, 50],
  ] as const) {
    await registrarEjeDeRamal(
      base.db,
      { ramal, vertices, kmInicial, kmFinal, vigenteDesde: "2026-01-01", fundamento: "Relevamiento GPS del eje" },
      ACTOR,
      ENERO,
    );
  }
  ids.situacion = (
    await cambiarSituacion(
      base.db,
      {
        tramoId: ids["u-troncal"] as string,
        situacion: "en-operacion",
        causa: "Anexo III",
        acto: "Acta de toma de posesión",
        actoFecha: "2026-01-01",
      },
      ACTOR,
      ENERO,
    )
  ).situacionId;
  await asignarResponsable(
    base.db,
    {
      ramal: "u-troncal",
      kmDesde: 240,
      kmHasta: 260,
      funcion: "mantenimiento",
      empresa: "via-litoral",
      tipo: "subcontratista",
      acto: "Contrato de subcontratación 3/2026",
      actoFecha: "2026-03-10",
      autorizacion: { acto: "Resolución MT 12/2026", fecha: "2026-03-01" },
    },
    ACTOR,
    relojFijo("2026-03-10T15:00:00Z"),
  );
  const segmento = (capa: "clase" | "velocidad" | "carga-por-eje", valor: object) =>
    registrarSegmentoDeCapa(
      base.db,
      {
        capa,
        ramal: "u-troncal",
        kmDesde: 200,
        kmHasta: 290,
        valor: valor as never,
        vigenteDesde: "2026-01-01",
        acto: "Técnico anexo III",
        actoFecha: "2026-01-01",
      },
      ACTOR,
      ENERO,
    );
  ids.clase = (await segmento("clase", { recibida: "II", actual: "II", exigida: "III" })).segmentoId;
  await segmento("velocidad", { kmPorHora: 60 });
  await segmento("carga-por-eje", { toneladas: 20 });
  await registrarJurisdiccion(
    base.db,
    {
      ramal: "u-troncal",
      kmDesde: 200,
      kmHasta: 290,
      provincia: "AR-E",
      municipio: "Concordia",
      fuente: FUENTE,
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );
  ids.zona = (
    await registrarZona(
      base.db,
      {
        linea: "urquiza",
        codigo: "division-3",
        nombre: "División 3",
        fuente: "PBCP Urquiza, divisiones",
        limites: [{ ramal: "u-troncal", kmDesde: 200, kmHasta: 290 }],
        vigenteDesde: "2026-01-01",
      },
      ACTOR,
      ENERO,
    )
  ).zonaId;
  for (const [nombre, km] of [
    ["Villa Media", 250],
    ["Paso Corrido", 220],
  ] as const) {
    ids[nombre] = (
      await registrarPunto(
        base.db,
        { tipo: "estacion", nombre, ramal: "u-troncal", km, fuente: FUENTE, vigenteDesde: "2026-01-01" },
        ACTOR,
      )
    ).estacionId;
  }
  await importarPasosANivel(
    base.db,
    {
      linea: "urquiza",
      archivo: "pan.csv",
      contenido: [
        "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
        "40;1;U Troncal;251,000;Calle Mitre;;Vehicular;Público;Señalización pasiva;Sí;;",
        "40;2;U Troncal;270,000;Ruta 14;;Vehicular;Público;Barrera manual;No;;",
      ].join("\n"),
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
    ENERO,
  );
  await importarObrasDeArte(
    base.db,
    {
      linea: "urquiza",
      archivo: "oda.csv",
      vigenteDesde: "2026-01-01",
      contenido: [
        "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
        "30;1;U Troncal;248,500;Puente metálico;Abierto;;20,00;Acero;Entre Ríos;B;B;B;B;(prueba)",
        "30;2;U Troncal;280,000;Alcantarilla;;;2,00;Hormigón;Entre Ríos;B;B;B;B;(prueba)",
      ].join("\n"),
    },
    ACTOR,
  );
});

afterAll(() => base?.cerrar());

/** Todo lo que cambia después del 1 de junio, en varias capas a la vez, con vigencia desde el 1 de septiembre. */
async function cambiosDeSeptiembre() {
  const comun = { acto: "Nota AC 9/2026", actoFecha: "2026-09-01" };
  await cambiarSituacion(
    base.db,
    { tramoId: ids["u-troncal"] as string, situacion: "clausurado-transitorio", causa: "Intrusiones", ...comun },
    ACTOR,
    SEPTIEMBRE,
  );
  await asignarResponsable(
    base.db,
    {
      ramal: "u-troncal",
      kmDesde: 240,
      kmHasta: 260,
      funcion: "circulacion",
      empresa: "operadora-del-litoral",
      tipo: "subcontratista",
      acto: "Contrato 7/2026",
      actoFecha: "2026-09-01",
      autorizacion: { acto: "Resolución MT 30/2026", fecha: "2026-08-20" },
    },
    ACTOR,
    SEPTIEMBRE,
  );
  await cambiarClaseDeVia(
    base.db,
    {
      segmentoId: ids.clase as string,
      actual: "III",
      fundamento: "Obra de renovación terminada",
      vigenteDesde: "2026-09-01",
    },
    ACTOR,
    SEPTIEMBRE,
  );
  await cambiarLimitesDeZona(
    base.db,
    { zonaId: ids.zona as string, limites: [{ ramal: "u-troncal", kmDesde: 200, kmHasta: 240 }], ...comun },
    ACTOR,
    SEPTIEMBRE,
  );
  const [mitre] = await pasosANivelALaFecha(base.db, {
    fecha: "2026-06-01",
    ramal: "u-troncal",
    kmDesde: 251,
    kmHasta: 251,
  });
  await cambiarAtributosDePasoANivel(
    base.db,
    {
      pasoANivelId: mitre?.pasoANivelId as string,
      proteccion: "barrera-automatica",
      fundamento: "Obra LGU 1",
      vigenteDesde: "2026-09-01",
    },
    ACTOR,
    SEPTIEMBRE,
  );
  const [puente] = await obrasDeArteALaFecha(base.db, {
    fecha: "2026-06-01",
    ramal: "u-troncal",
    kmDesde: 248.5,
    kmHasta: 248.5,
  });
  await calificarObraDeArte(
    base.db,
    { obraDeArteId: puente?.obraDeArteId as string, calificacion: "malo", fecha: "2026-09-01", inspector: INSPECTOR },
    ACTOR,
    SEPTIEMBRE,
  );
  await base.db.transaction().execute(async (trx) => {
    await darDeBajaEstacion(trx, { estacion: ids["Villa Media"] as string, desde: "2026-09-01" });
  });
}

describe("ConsultasDeRed.ficha", () => {
  it("REQ-RED-035: dados ramal, km y fecha, la ficha devuelve todo lo que hay y rige en ese punto, con sus km", async () => {
    const lugar = await base.db.transaction().execute(
      (trx) =>
        // Un consumidor con sus propias tablas: el puerto lee dentro de su transacción.
        consultas.ficha?.(trx as unknown as Kysely<{ "consumidor.sucesos": { id: string } }>, {
          ramal: "u-troncal",
          km: 250.0004,
          fecha: "2026-06-01",
          distanciaKm: 2,
        }) ?? Promise.reject(new Error("falta ficha")),
    );
    expect(lugar).toEqual({
      ramal: "u-troncal",
      km: 250,
      fecha: "2026-06-01",
      distanciaKm: 2,
      proyeccion: null,
      dentro: true,
      tramo: {
        tramoId: ids["u-troncal"],
        versionId: ids["u-troncal"],
        linea: "urquiza",
        ramal: "u-troncal",
        kmDesde: 200,
        kmHasta: 290,
        origen: { tipo: "anexo-i", linea: "urquiza", pagina: 22, fila: 1 },
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      situacion: {
        situacionId: ids.situacion,
        tramoId: ids["u-troncal"],
        linea: "urquiza",
        ramal: "u-troncal",
        situacion: "en-operacion",
        causa: "Anexo III",
        habilitacion: null,
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      responsables: {
        mantenimiento: expect.objectContaining({ porDefecto: false, empresa: "via-litoral", kmDesde: 240 }),
        circulacion: expect.objectContaining({ porDefecto: true, empresa: "concesionaria", kmDesde: 200 }),
      },
      clase: [
        {
          segmentoId: ids.clase,
          via: "unica",
          kmDesde: 200,
          kmHasta: 290,
          valor: { recibida: "II", actual: "II", exigida: "III" },
          // Antes de la TdP + 2 años la meta es la clase recibida (técnico 26.2.6).
          meta: { meta: "II", criterio: "recibida-hasta-el-plazo", obra: null },
          vigenteDesde: "2026-01-01",
          vigenteHasta: null,
        },
      ],
      velocidad: [expect.objectContaining({ valor: { kmPorHora: 60 }, kmDesde: 200, kmHasta: 290 })],
      cargaPorEje: [expect.objectContaining({ valor: { toneladas: 20 } })],
      jurisdiccion: {
        provincia: { codigo: "AR-E", nombre: "Entre Ríos" },
        departamento: null,
        municipio: "Concordia",
        segmento: { jurisdiccionId: expect.stringMatching(/^\d+$/), kmDesde: 200, kmHasta: 290, fuente: FUENTE },
      },
      zona: {
        zonaId: ids.zona,
        linea: "urquiza",
        codigo: "division-3",
        nombre: "División 3",
        limite: { ramal: "u-troncal", kmDesde: 200, kmHasta: 290 },
        vigenteDesde: "2026-01-01",
        vigenteHasta: null,
      },
      estaciones: [expect.objectContaining({ estacionId: ids["Villa Media"], nombre: "Villa Media", km: 250 })],
      pasosANivel: [
        expect.objectContaining({
          km: 251,
          distanciaKm: 1,
          denominacion: "Calle Mitre",
          proteccion: "senalizacion-pasiva",
        }),
      ],
      obrasDeArte: [
        expect.objectContaining({
          km: 248.5,
          distanciaKm: 1.5,
          calificacion: expect.objectContaining({ calificacion: "bueno" }),
        }),
      ],
    });
    expect(Object.isFrozen(lugar)).toBe(true);
    expect(Object.isFrozen(lugar.pasosANivel)).toBe(true);
    expect(Object.isFrozen(lugar.responsables?.mantenimiento)).toBe(true);
  });

  it("REQ-RED-035: la clase meta pasa a la exigida después del plazo, salvo con una obra comprometida sin habilitar", async () => {
    const despues = await ficha({ ramal: "u-troncal", km: 250, fecha: "2027-06-01", distanciaKm: 0 });
    expect(Array.isArray(despues.clase) && despues.clase[0]?.meta).toEqual({
      meta: "III",
      criterio: "exigida",
      obra: null,
    });
    const conObra = await ficha({
      ramal: "u-troncal",
      km: 250,
      fecha: "2027-06-01",
      distanciaKm: 0,
      obras: [
        {
          obra: "LGU 5",
          tipo: "OO",
          ramal: "u-troncal",
          kmDesde: 245,
          kmHasta: 255,
          comprometidaDesde: "2026-01-01",
          habilitadaEl: null,
        },
      ],
    });
    expect(Array.isArray(conObra.clase) && conObra.clase[0]?.meta).toEqual({
      meta: "II",
      criterio: "recibida-por-obra-pendiente",
      obra: "LGU 5",
    });
    // Sin la TdP configurada ni informada no hay cómo saber la meta: queda en null, sin inventarla.
    const sinTdp = await crearConsultasDeRed().ficha(base.db, {
      ramal: "u-troncal",
      km: 250,
      fecha: "2027-06-01",
      distanciaKm: 0,
    });
    expect(Array.isArray(sinTdp.clase) && sinTdp.clase[0]?.meta).toBeNull();
    const informada = await crearConsultasDeRed().ficha(base.db, {
      ramal: "u-troncal",
      km: 250,
      fecha: "2027-06-01",
      distanciaKm: 0,
      tomaDePosesion: "2025-01-01",
    });
    expect(Array.isArray(informada.clase) && informada.clase[0]?.meta?.criterio).toBe("exigida");
  });

  it("REQ-RED-035: una coordenada se proyecta al eje del ramal más cercano y la ficha es la de ese ramal y km", async () => {
    // Unos 95 m al este del km 250 de la troncal (31,45° S sobre el meridiano 58° O).
    const porCoordenada = await ficha({
      coordenada: { wgs84: { lon: -57.999, lat: -31.45 } },
      fecha: "2026-06-01",
      distanciaKm: 2,
    });
    expect(porCoordenada.ramal).toBe("u-troncal");
    expect(porCoordenada.km).toBeCloseTo(250, 1);
    expect(porCoordenada.proyeccion).toMatchObject({
      coordenada: { wgs84: { lon: -57.999, lat: -31.45 } },
      enEje: { wgs84: { lon: expect.closeTo(-58, 5), lat: expect.closeTo(-31.45, 3) } },
    });
    expect(porCoordenada.proyeccion?.desvioM).toBeGreaterThan(90);
    expect(porCoordenada.proyeccion?.desvioM).toBeLessThan(100);
    const { proyeccion: _p, ...resto } = porCoordenada;
    const { proyeccion: _q, ...porKm } = await ficha({
      ramal: "u-troncal",
      km: porCoordenada.km,
      fecha: "2026-06-01",
      distanciaKm: 2,
    });
    expect(resto).toEqual(porKm);

    // Cerca del eje de Concordia: elige ese ramal; con el ramal pedido, proyecta sobre ese aunque quede lejos.
    const enConcordia = await ficha({
      coordenada: { wgs84: { lon: -58.99, lat: -31.2 } },
      fecha: "2026-06-01",
      distanciaKm: 1,
    });
    expect(enConcordia).toMatchObject({ ramal: "u-concordia", dentro: true, tramo: { tramoId: ids["u-concordia"] } });
    expect(enConcordia.km).toBeCloseTo(20, 0);
    const forzada = await ficha({
      ramal: "u-troncal",
      coordenada: { wgs84: { lon: -58.99, lat: -31.2 } },
      fecha: "2026-06-01",
      distanciaKm: 1,
    });
    expect(forzada.ramal).toBe("u-troncal");
    expect(forzada.proyeccion?.desvioM).toBeGreaterThan(90_000);
  });

  it("REQ-RED-035: fuera de la concesión la ficha lo marca, sin tramo ni responsables, y sigue diciendo lo que hay cerca", async () => {
    const lugar = await ficha({ ramal: "u-troncal", km: 295, fecha: "2026-06-01", distanciaKm: 20 });
    expect(lugar).toMatchObject({
      ramal: "u-troncal",
      km: 295,
      dentro: false,
      tramo: null,
      situacion: FUERA_DE_LA_CONCESION,
      responsables: null,
      clase: SIN_DATO,
      velocidad: SIN_DATO,
      cargaPorEje: SIN_DATO,
      jurisdiccion: null,
      zona: null,
    });
    expect(lugar.obrasDeArte.map((o) => o.km)).toEqual([280]);
    expect(lugar.pasosANivel.map((p) => p.km)).toEqual([]);
  });

  it("REQ-RED-033: la ficha a una fecha pasada devuelve exactamente lo que regía ese día, aunque después cambien varias capas", async () => {
    const consulta = { ramal: "u-troncal", km: 250, fecha: "2026-06-01", distanciaKm: 2 };
    const antes = await ficha(consulta);
    await cambiosDeSeptiembre();
    // El mismo día pasado, después de los cambios: las mismas versiones con los mismos valores. Lo único que se sabe
    // de más es la baja de cada versión que dejó de regir (su `vigenteHasta`), que ahora es el 1 de septiembre.
    const sinBajas = (valor: unknown): unknown =>
      Array.isArray(valor)
        ? valor.map(sinBajas)
        : typeof valor === "object" && valor !== null
          ? Object.fromEntries(
              Object.entries(valor)
                .filter(([clave]) => clave !== "vigenteHasta")
                .map(([clave, hijo]) => [clave, sinBajas(hijo)]),
            )
          : valor;
    const despuesDeLosCambios = await ficha(consulta);
    expect(sinBajas(despuesDeLosCambios)).toEqual(sinBajas(antes));
    expect(despuesDeLosCambios.situacion).toMatchObject({ vigenteHasta: "2026-09-01" });
    expect(despuesDeLosCambios.zona?.vigenteHasta).toBe("2026-09-01");
    expect(despuesDeLosCambios.estaciones[0]?.vigenteHasta).toBe("2026-09-01");

    // Desde septiembre cambió cada capa.
    const despues = await ficha({ ...consulta, fecha: "2026-09-01" });
    expect(despues.situacion).toMatchObject({ situacion: "clausurado-transitorio", vigenteDesde: "2026-09-01" });
    expect(despues.responsables?.circulacion).toMatchObject({ porDefecto: false, empresa: "operadora-del-litoral" });
    expect(Array.isArray(despues.clase) && despues.clase[0]?.valor.actual).toBe("III");
    expect(despues.zona).toBeNull();
    expect(despues.pasosANivel.map((p) => p.proteccion)).toEqual(["barrera-automatica"]);
    // REQ-RED-018: la inspección del 1 de septiembre rige desde el día siguiente.
    expect(despues.obrasDeArte[0]?.calificacion?.calificacion).toBe("bueno");
    const alDiaSiguiente = await ficha({ ...consulta, fecha: "2026-09-02" });
    expect(alDiaSiguiente.obrasDeArte[0]?.calificacion?.calificacion).toBe("malo");
    expect(despues.estaciones).toEqual([]);
    // Y la versión anterior de cada capa quedó con su baja: la ficha pasada la muestra como regía.
    const otraVez = await ficha(consulta);
    expect(otraVez.situacion).toMatchObject({ situacion: "en-operacion" });
    expect(Array.isArray(otraVez.clase) && otraVez.clase[0]?.valor.actual).toBe("II");
  });

  it("REQ-RED-035: la ficha nunca devuelve datos personales ni depende de quién consulta (ADR 0009 §2)", async () => {
    const consulta = { ramal: "u-troncal", km: 250, fecha: "2026-09-01", distanciaKm: 5 };
    const lugar = await ficha(consulta);
    const texto = JSON.stringify(lugar);
    // Ni quién cargó cada cambio ni quién inspeccionó la OdA.
    expect(texto).not.toContain("vyo-1");
    expect(texto).not.toContain(INSPECTOR);
    const claves = new Set<string>();
    const recorrer = (valor: unknown) => {
      if (typeof valor !== "object" || valor === null) return;
      for (const [clave, hijo] of Object.entries(valor)) {
        claves.add(clave);
        recorrer(hijo);
      }
    };
    recorrer(lugar);
    for (const clave of ["autor", "inspector", "cambio", "usuario"]) expect(claves.has(clave)).toBe(false);
    // El puerto no recibe usuario: dos consumidores distintos, con lo que sea que manden de más, ven lo mismo.
    const otro = await ficha({ ...consulta, usuario: "usuario:otro" } as never);
    expect(otro).toEqual(lugar);
  });

  it("REQ-RED-035: la ficha solo lee: no escribe en la base", async () => {
    const contar = async () => {
      const { rows } = await base.pool.query(
        `select (select count(*) from eventos.outbox) + (select count(*) from auditoria.registro)
              + (select count(*) from red_ferroviaria.cambios) as total`,
      );
      return rows[0].total as string;
    };
    const antes = await contar();
    await ficha({ ramal: "u-troncal", km: 250, fecha: "2026-06-01", distanciaKm: 5 });
    await ficha({ coordenada: { wgs84: { lon: -58, lat: -31.3 } }, fecha: "2026-06-01", distanciaKm: 5 });
    expect(await contar()).toBe(antes);
  });

  it("rechaza una fecha, un km, una distancia o una coordenada inválidos, y una coordenada sin eje a la fecha", async () => {
    const valida = { ramal: "u-troncal", km: 250, fecha: "2026-06-01", distanciaKm: 1 };
    expect((await errorDe(ficha({ ...valida, fecha: "ayer" }))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(ficha({ ...valida, km: Number.NaN }))).codigo).toBe("km-invalido");
    expect((await errorDe(ficha({ ...valida, distanciaKm: 5000 }))).codigo).toBe("ubicacion-invalida");
    expect(
      (await errorDe(ficha({ coordenada: { wgs84: { lon: 500, lat: 0 } }, fecha: "2026-06-01", distanciaKm: 1 })))
        .codigo,
    ).toBe("ubicacion-invalida");
    expect((await errorDe(ficha({ fecha: "2026-06-01", distanciaKm: 1 } as never))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(ficha({ ...valida, tomaDePosesion: "1/1/2025" }))).codigo).toBe("ubicacion-invalida");
    expect((await errorDe(ficha({ ...valida, obras: "LGU 5" as never }))).codigo).toBe("ubicacion-invalida");
    // Antes de que rija ningún eje, una coordenada no se puede ubicar: la red sigue por km (ADR 0009 §1).
    const sinEje = await errorDe(
      ficha({ coordenada: { wgs84: { lon: -58, lat: -31.3 } }, fecha: "2025-06-01", distanciaKm: 1 }),
    );
    expect(sinEje).toMatchObject({ codigo: "red-sin-eje", estado: 422 });
  });
});
