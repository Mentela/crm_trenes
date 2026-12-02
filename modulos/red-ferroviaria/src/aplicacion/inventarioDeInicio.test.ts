// Inventario de inicio de la red y discrepancias del informe inicial contra una base efímera real (ADR 0006), migrada
// con todo el monorepo (REQ-RED-022 y REQ-RED-023; contrato 6.1.1 a 6.1.6, 6.3.5 y 9.6.7; circular 5, C125): el acta
// de TdP congela la red con su huella, la comparación lista qué empeoró y desde cuándo, y las discrepancias se asientan
// con su fuente hasta el cierre del informe inicial.
import path from "node:path";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { huellaDeContenido } from "../dominio/huella.ts";
import { cambiarClaseDeVia, registrarSegmentoDeCapa } from "./capas.ts";
import { desafectarTramo } from "./desafectacion.ts";
import {
  cerrarInformeInicial,
  compararConElInventarioDeInicio,
  discrepanciasDelInformeInicial,
  inventarioDeInicio,
  registrarActaDeTdP,
  registrarDiscrepancia,
} from "./inventarioDeInicio.ts";
import { calificarObraDeArte, importarObrasDeArte, obrasDeArteALaFecha } from "./obrasDeArte.ts";
import { cambiarAtributosDePasoANivel, importarPasosANivel, pasosANivelALaFecha } from "./pasosANivel.ts";
import { cambiarSituacion } from "./situacion.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const ACTOR = { actor: "usuario:vyo-1" };
const TDP = "2027-03-01";
const HUELLA_FOTO = "d".repeat(64);
/** El reloj de ese día, a media tarde de Argentina: los cambios de ese día no son retroactivos. */
const relojDel = (fecha: string) => relojFijo(`${fecha}T18:00:00Z`);

const PASOS = `pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3
25;1;C;974,500;Ruta Nacional 9;Salta;Vehicular;Público;;;;
`;
const OBRAS = `pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones
57;1;C;980,300;Puente metálico;Abierto;;20,00;Acero;Salta;B;B;B;B;
`;

let base: BaseDePrueba;
let tramoEnOperacion: string;
let tramoADesafectar: string;
let segmentoDeClase: string;
let pasoANivelId: string;
let obraDeArteId: string;

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

async function contar(tipo: string, recurso: string) {
  const { rows } = await sql<{ eventos: number; auditorias: number }>`
    select (select count(*)::int from eventos.outbox where tipo = ${tipo}) as eventos,
           (select count(*)::int from auditoria.registro where recurso = ${recurso}) as auditorias`.execute(base.db);
  return rows[0];
}

const tramo = (kmDesde: number, kmHasta: number, fila: number) =>
  registrarTramo(
    base.db,
    {
      ramal: "c",
      kmDesde,
      kmHasta,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 22, fila },
      vigenteDesde: "2026-01-01",
    },
    ACTOR,
  );

const situacion = (tramoId: string, valor: string, fecha: string) =>
  cambiarSituacion(
    base.db,
    { tramoId, situacion: valor as never, causa: "Relevamiento", acto: `Acta ${fecha}`, actoFecha: fecha },
    ACTOR,
    relojDel(fecha),
  );

const discrepancia = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  elemento: { tipo: "paso-a-nivel", id: pasoANivelId },
  tipo: "correccion",
  atributo: "proteccion",
  valorNuevo: "senalizacion-pasiva",
  relevadoEl: "2027-02-10",
  fuente: {
    acta: "Acta de relevamiento conjunto BCyL-CNRT 3/2027",
    fotos: [
      { huella: HUELLA_FOTO, nombre: "pan-974.jpg", tomadaEn: "2027-02-10T11:30:00-03:00", ramal: "c", km: "974,5" },
    ],
  },
  ...cambios,
});

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaRamal(trx, { id: "c", linea: "belgrano", nombre: "C" });
    await darDeAltaRamal(trx, { id: "u1", linea: "urquiza", nombre: "U1" });
  });
  // La red de Belgrano antes de la TdP: dos tramos, la clase y la velocidad, un PaN y una OdA del anexo 1.
  tramoEnOperacion = (await tramo(970, 990, 1)).tramoId;
  tramoADesafectar = (await tramo(990, 1000, 2)).tramoId;
  await situacion(tramoEnOperacion, "en-operacion", "2026-01-01");
  await situacion(tramoADesafectar, "sin-operacion", "2026-01-01");
  const segmento = (capa: string, valor: unknown) =>
    registrarSegmentoDeCapa(
      base.db,
      {
        capa: capa as never,
        ramal: "c",
        kmDesde: 970,
        kmHasta: 990,
        valor: valor as never,
        vigenteDesde: "2026-01-01",
        acto: "Técnico anexo III",
        actoFecha: "2026-01-01",
      },
      ACTOR,
      relojDel("2026-01-01"),
    );
  segmentoDeClase = (await segmento("clase", { recibida: "III", actual: "III", exigida: "IV" })).segmentoId;
  await segmento("velocidad", { kmPorHora: 60 });
  await importarPasosANivel(
    base.db,
    { linea: "belgrano", archivo: "belgrano-pan.csv", contenido: PASOS, vigenteDesde: "2026-01-01" },
    ACTOR,
    relojDel("2026-01-01"),
  );
  await importarObrasDeArte(
    base.db,
    { linea: "belgrano", archivo: "belgrano-oda.csv", contenido: OBRAS, vigenteDesde: "2026-01-01" },
    ACTOR,
  );
  pasoANivelId = (
    (await pasosANivelALaFecha(base.db, { fecha: "2026-01-01", linea: "belgrano" }))[0] as {
      pasoANivelId: string;
    }
  ).pasoANivelId;
  obraDeArteId = (
    (await obrasDeArteALaFecha(base.db, { fecha: "2026-01-01", linea: "belgrano" }))[0] as {
      obraDeArteId: string;
    }
  ).obraDeArteId;
  await cambiarAtributosDePasoANivel(
    base.db,
    {
      pasoANivelId,
      proteccion: "barrera-automatica",
      senalP3: true,
      acto: "Relevamiento de PaN 1/2026",
      actoFecha: "2026-06-01",
    },
    ACTOR,
    relojDel("2026-06-01"),
  );
});

afterAll(() => base?.cerrar());

describe("registrarActaDeTdP", () => {
  it("REQ-RED-022: al registrar el acta de TdP se congela toda la red de la línea con su huella; se audita y publica", async () => {
    const inventario = await registrarActaDeTdP(
      base.db,
      { linea: "belgrano", fechaDeTdP: TDP, acta: "Acta de Toma de Posesión Belgrano" },
      ACTOR,
      relojDel(TDP),
    );
    expect(inventario).toEqual({
      inventarioId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      fechaDeTdP: TDP,
      acta: "Acta de Toma de Posesión Belgrano",
      huella: expect.stringMatching(/^[0-9a-f]{64}$/),
      cantidades: { tramo: 2, "segmento-de-capa": 2, "paso-a-nivel": 1, "obra-de-arte": 1 },
      autor: "usuario:vyo-1",
      registradoEn: expect.any(String),
    });
    expect(
      await contar(
        "red-ferroviaria.inventario-de-inicio-congelado",
        `red-ferroviaria.inventario-de-inicio/${inventario.inventarioId}`,
      ),
    ).toEqual({ eventos: 1, auditorias: 1 });

    const completo = await inventarioDeInicio(base.db, { linea: "belgrano" });
    expect(completo?.verificacion).toEqual({ huellaRecalculada: inventario.huella, coincide: true });
    expect(huellaDeContenido(completo?.contenido)).toBe(inventario.huella);
    const porClave = new Map(completo?.contenido.elementos.map((e) => [e.clave, e]));
    expect(porClave.get(`tramo/${tramoEnOperacion}`)).toMatchObject({
      ramal: "c",
      kmDesde: 970,
      kmHasta: 990,
      atributos: { situacion: "en-operacion", origen: { tipo: "anexo-i", pagina: 22, fila: 1 } },
    });
    expect(porClave.get(`segmento-de-capa/${segmentoDeClase}`)?.atributos).toMatchObject({
      capa: "clase",
      clase: { recibida: "III", actual: "III", exigida: "IV" },
    });
    expect(porClave.get(`paso-a-nivel/${pasoANivelId}`)?.atributos).toMatchObject({
      km: 974.5,
      proteccion: "barrera-automatica",
      senalP3: true,
    });
    expect(porClave.get(`obra-de-arte/${obraDeArteId}`)?.atributos).toMatchObject({ km: 980.3, calificacion: "bueno" });
  });

  it("REQ-RED-022: ningún cambio posterior modifica el inventario; editarlo falla y no se registra otro para la línea", async () => {
    const antes = await inventarioDeInicio(base.db, { linea: "belgrano" });
    // Cambios de la red después de la TdP, que usa también la comparación.
    await cambiarAtributosDePasoANivel(
      base.db,
      { pasoANivelId, proteccion: "senalizacion-pasiva", acto: "Retiro de barreras 4/2027", actoFecha: "2027-04-01" },
      ACTOR,
      relojDel("2027-04-01"),
    );
    await cambiarClaseDeVia(
      base.db,
      { segmentoId: segmentoDeClase, actual: "II", acto: "Medición de vía 5/2027", actoFecha: "2027-05-01" },
      ACTOR,
      relojDel("2027-05-01"),
    );
    await situacion(tramoEnOperacion, "a-la-demanda", "2027-06-01");
    await situacion(tramoEnOperacion, "sin-circulacion", "2027-09-01");
    await calificarObraDeArte(
      base.db,
      { obraDeArteId, calificacion: "malo", fecha: "2027-07-10", inspector: "Ing. Gómez", observaciones: "Fisuras" },
      ACTOR,
      relojDel("2027-07-10"),
    );
    await desafectarTramo(
      base.db,
      { tramoId: tramoADesafectar, acto: "Resolución MT 80/2027", actoFecha: "2027-08-01" },
      ACTOR,
      relojDel("2027-08-01"),
    );

    const despues = await inventarioDeInicio(base.db, { linea: "belgrano" });
    expect(despues).toEqual(antes);
    expect(despues?.verificacion.coincide).toBe(true);

    await expect(
      base.poolApp.query(
        `update red_ferroviaria.inventarios_de_inicio set contenido = '{"elementos": []}' where linea = 'belgrano'`,
      ),
    ).rejects.toBeTruthy();
    await expect(
      base.pool.query("update red_ferroviaria.inventarios_de_inicio set acta = 'Otra' where linea = 'belgrano'"),
    ).rejects.toMatchObject({ code: "23001" });
    const otro = await errorDe(
      registrarActaDeTdP(
        base.db,
        { linea: "belgrano", fechaDeTdP: "2027-12-01", acta: "Otra" },
        ACTOR,
        relojDel("2027-12-01"),
      ),
    );
    expect(otro).toMatchObject({ codigo: "inventario-de-inicio-registrado", estado: 409 });
    expect(await inventarioDeInicio(base.db, { linea: "belgrano" })).toEqual(antes);
  });

  it("REQ-RED-022: rechaza una TdP futura, una línea que no existe y una línea sin red ese día", async () => {
    const reloj = relojDel(TDP);
    expect(
      await errorDe(
        registrarActaDeTdP(base.db, { linea: "urquiza", fechaDeTdP: "2027-03-02", acta: "Acta" }, ACTOR, reloj),
      ),
    ).toMatchObject({ codigo: "inventario-de-inicio-invalido", estado: 422 });
    expect(
      (await errorDe(registrarActaDeTdP(base.db, { linea: "mitre", fechaDeTdP: TDP, acta: "Acta" }, ACTOR, reloj)))
        .estado,
    ).toBe(404);
    expect(
      await errorDe(registrarActaDeTdP(base.db, { linea: "urquiza", fechaDeTdP: TDP, acta: "Acta" }, ACTOR, reloj)),
    ).toMatchObject({ codigo: "inventario-de-inicio-vacio", estado: 422 });
    expect(await inventarioDeInicio(base.db, { linea: "urquiza" })).toBeNull();
  });
});

describe("compararConElInventarioDeInicio", () => {
  it("REQ-RED-022: lista por elemento qué atributo empeoró respecto del inventario de inicio y desde cuándo", async () => {
    const comparacion = await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-12-31" });
    expect(comparacion.inventario).toMatchObject({ fechaDeTdP: TDP, acta: "Acta de Toma de Posesión Belgrano" });
    expect(comparacion.empeorados).toEqual([
      {
        clave: `tramo/${tramoEnOperacion}`,
        tipo: "tramo",
        id: tramoEnOperacion,
        ramal: "c",
        kmDesde: 970,
        kmHasta: 990,
        atributo: "situacion",
        inicial: "en-operacion",
        actual: "sin-circulacion",
        // Empeoró primero a «a la demanda» y después a «sin circulación»: rige peor desde el primer cambio.
        desde: "2027-06-01",
      },
      expect.objectContaining({
        clave: `segmento-de-capa/${segmentoDeClase}`,
        atributo: "clase",
        inicial: { recibida: "III", actual: "III", exigida: "IV" },
        actual: { recibida: "III", actual: "II", exigida: "IV" },
        desde: "2027-05-01",
      }),
      expect.objectContaining({
        clave: `paso-a-nivel/${pasoANivelId}`,
        kmDesde: 974.5,
        atributo: "proteccion",
        inicial: "barrera-automatica",
        actual: "senalizacion-pasiva",
        desde: "2027-04-01",
      }),
      expect.objectContaining({
        clave: `obra-de-arte/${obraDeArteId}`,
        atributo: "calificacion",
        inicial: "bueno",
        actual: "malo",
        // REQ-RED-018: la calificación rige desde el día siguiente al de la inspección.
        desde: "2027-07-11",
      }),
    ]);
    expect(comparacion.sinVigencia).toEqual([
      {
        clave: `tramo/${tramoADesafectar}`,
        tipo: "tramo",
        id: tramoADesafectar,
        ramal: "c",
        kmDesde: 990,
        kmHasta: 1000,
      },
    ]);

    // A una fecha anterior, solo lo que ya había empeorado ese día.
    const abril = await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-04-15" });
    expect(abril.empeorados.map((e) => [e.clave, e.atributo, e.desde])).toEqual([
      [`paso-a-nivel/${pasoANivelId}`, "proteccion", "2027-04-01"],
    ]);
    expect(abril.sinVigencia).toEqual([]);
    // El día de la TdP no hay nada peor que el inventario.
    expect((await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: TDP })).empeorados).toEqual([]);
  });

  it("REQ-RED-022: rechaza una fecha anterior a la TdP, una fecha inválida y una línea sin inventario de inicio", async () => {
    expect(
      await errorDe(compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-02-28" })),
    ).toMatchObject({ codigo: "comparacion-invalida", estado: 422 });
    expect(
      (await errorDe(compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-02-30" }))).estado,
    ).toBe(400);
    expect((await errorDe(compararConElInventarioDeInicio(base.db, { linea: "urquiza", fecha: TDP }))).estado).toBe(
      404,
    );
  });
});

describe("discrepancias del informe inicial", () => {
  it("REQ-RED-023: corregir un dato del pliego deja el valor original, el nuevo, la fuente del relevamiento y quién lo cargó", async () => {
    const corregida = await registrarDiscrepancia(base.db, discrepancia(), ACTOR, relojDel("2027-02-12"));
    expect(corregida).toEqual({
      discrepanciaId: expect.stringMatching(/^\d+$/),
      linea: "belgrano",
      clave: `paso-a-nivel/${pasoANivelId}`,
      tipo: "paso-a-nivel",
      id: pasoANivelId,
      ramal: "c",
      kmDesde: 974.5,
      kmHasta: 974.5,
      tipoDeDiscrepancia: "correccion",
      atributo: "proteccion",
      // El valor original lo lee la red el día del relevamiento, no lo informa quien carga.
      valorOriginal: "barrera-automatica",
      valorNuevo: "senalizacion-pasiva",
      observacion: null,
      relevadoEl: "2027-02-10",
      fuente: {
        acta: "Acta de relevamiento conjunto BCyL-CNRT 3/2027",
        fotos: [
          { huella: HUELLA_FOTO, nombre: "pan-974.jpg", tomadaEn: "2027-02-10T11:30:00-03:00", ramal: "c", km: 974.5 },
        ],
      },
      autor: "usuario:vyo-1",
      registradoEn: expect.any(String),
    });
    expect(
      await contar(
        "red-ferroviaria.discrepancia-registrada",
        `red-ferroviaria.discrepancia/${corregida.discrepanciaId}`,
      ),
    ).toEqual({ eventos: 1, auditorias: 1 });
  });

  it("REQ-RED-023: el listado de discrepancias por línea sale para el informe inicial, con correcciones y observaciones", async () => {
    await registrarDiscrepancia(
      base.db,
      discrepancia({
        elemento: { tipo: "tramo", id: tramoEnOperacion },
        tipo: "correccion",
        atributo: "situacion",
        valorNuevo: "sin-circulacion",
        fuente: { acta: "Acta de relevamiento conjunto BCyL-CNRT 4/2027", fotos: [] },
      }),
      { actor: "usuario:vyo-2" },
      relojDel("2027-02-12"),
    );
    await registrarDiscrepancia(
      base.db,
      discrepancia({
        elemento: { tipo: "obra-de-arte", id: obraDeArteId },
        tipo: "observacion-de-estado",
        atributo: undefined,
        valorNuevo: undefined,
        observacion: "Corrosión en los cajones longitudinales",
      }),
      ACTOR,
      relojDel("2027-02-12"),
    );
    const listado = await discrepanciasDelInformeInicial(base.db, { linea: "belgrano" });
    expect(listado.cierre).toBeNull();
    expect(
      listado.discrepancias.map((d) => [
        d.clave,
        d.tipoDeDiscrepancia,
        d.atributo,
        d.valorOriginal,
        d.valorNuevo,
        d.autor,
      ]),
    ).toEqual([
      [`tramo/${tramoEnOperacion}`, "correccion", "situacion", "en-operacion", "sin-circulacion", "usuario:vyo-2"],
      [
        `paso-a-nivel/${pasoANivelId}`,
        "correccion",
        "proteccion",
        "barrera-automatica",
        "senalizacion-pasiva",
        "usuario:vyo-1",
      ],
      [`obra-de-arte/${obraDeArteId}`, "observacion-de-estado", null, null, null, "usuario:vyo-1"],
    ]);
    expect(listado.discrepancias[2]?.observacion).toBe("Corrosión en los cajones longitudinales");
    expect(await discrepanciasDelInformeInicial(base.db, { linea: "urquiza" })).toEqual({
      linea: "urquiza",
      cierre: null,
      discrepancias: [],
    });
  });

  it("REQ-RED-023: rechaza un atributo que el elemento no tiene, el mismo valor del pliego, un elemento que no rige y una foto de otra línea", async () => {
    const reloj = relojDel("2027-02-12");
    expect(
      await errorDe(registrarDiscrepancia(base.db, discrepancia({ atributo: "color" }), ACTOR, reloj)),
    ).toMatchObject({ codigo: "discrepancia-invalida", estado: 422 });
    expect(
      await errorDe(registrarDiscrepancia(base.db, discrepancia({ valorNuevo: "barrera-automatica" }), ACTOR, reloj)),
    ).toMatchObject({ codigo: "discrepancia-invalida", estado: 422 });
    expect(
      (
        await errorDe(
          registrarDiscrepancia(
            base.db,
            discrepancia({ elemento: { tipo: "paso-a-nivel", id: "999999" } }),
            ACTOR,
            reloj,
          ),
        )
      ).estado,
    ).toBe(404);
    const foto = { huella: HUELLA_FOTO, nombre: "u.jpg", tomadaEn: "2027-02-10T11:30:00-03:00", ramal: "u1", km: 1 };
    expect(
      await errorDe(
        registrarDiscrepancia(base.db, discrepancia({ fuente: { acta: "Acta 9", fotos: [foto] } }), ACTOR, reloj),
      ),
    ).toMatchObject({ codigo: "discrepancia-invalida", errores: [{ campo: "fuente/fotos/0/ramal" }] });
    expect((await discrepanciasDelInformeInicial(base.db, { linea: "belgrano" })).discrepancias).toHaveLength(3);
  });

  it("REQ-RED-023: el cierre exige el inventario de inicio de la línea y no puede ser anterior a una discrepancia ya relevada", async () => {
    const sinActa = await errorDe(
      cerrarInformeInicial(
        base.db,
        { linea: "urquiza", cerradoEl: "2027-02-12", acta: "Cierre por error" },
        ACTOR,
        relojDel("2027-02-12"),
      ),
    );
    expect(sinActa).toMatchObject({ codigo: "informe-inicial-invalido", estado: 422, errores: [{ campo: "linea" }] });
    expect((await discrepanciasDelInformeInicial(base.db, { linea: "urquiza" })).cierre).toBeNull();

    // Las discrepancias de Belgrano se relevaron el 2027-02-10: un cierre del día anterior las dejaría fuera de término.
    const retroactivo = await errorDe(
      cerrarInformeInicial(
        base.db,
        { linea: "belgrano", cerradoEl: "2027-02-09", acta: "Cierre retroactivo" },
        ACTOR,
        relojDel("2027-02-12"),
      ),
    );
    expect(retroactivo).toMatchObject({
      codigo: "informe-inicial-invalido",
      estado: 422,
      errores: [{ campo: "cerradoEl" }],
    });
    expect((await discrepanciasDelInformeInicial(base.db, { linea: "belgrano" })).cierre).toBeNull();
  });

  it("REQ-RED-023: cerrado el informe inicial, una observación de estado nueva sobre un elemento del inventario inicial se rechaza como fuera de término", async () => {
    const cierre = await cerrarInformeInicial(
      base.db,
      { linea: "belgrano", cerradoEl: "2027-02-27", acta: "Acta de cierre del informe inicial" },
      ACTOR,
      relojDel("2027-02-27"),
    );
    expect(cierre).toMatchObject({ linea: "belgrano", cerradoEl: "2027-02-27", autor: "usuario:vyo-1" });
    expect(
      await contar("red-ferroviaria.informe-inicial-cerrado", `red-ferroviaria.informe-inicial/${cierre.cierreId}`),
    ).toEqual({ eventos: 1, auditorias: 1 });

    const tarde = await errorDe(
      registrarDiscrepancia(
        base.db,
        discrepancia({
          elemento: { tipo: "obra-de-arte", id: obraDeArteId },
          tipo: "observacion-de-estado",
          atributo: undefined,
          valorNuevo: undefined,
          observacion: "Pilares fisurados",
          relevadoEl: "2027-03-05",
        }),
        ACTOR,
        relojDel("2027-03-05"),
      ),
    );
    expect(tarde).toMatchObject({ codigo: "fuera-de-termino", estado: 422 });
    expect(tarde.message).toContain("6.3.5");
    expect(
      await errorDe(
        cerrarInformeInicial(
          base.db,
          { linea: "belgrano", cerradoEl: "2027-03-05", acta: "Otro" },
          ACTOR,
          relojDel("2027-03-05"),
        ),
      ),
    ).toMatchObject({ codigo: "informe-inicial-cerrado", estado: 409 });
    const listado = await discrepanciasDelInformeInicial(base.db, { linea: "belgrano" });
    expect(listado.cierre).toEqual(cierre);
    expect(listado.discrepancias).toHaveLength(3);
  });
});

describe("comparación con el informe inicial", () => {
  it("REQ-RED-022: la línea de base suma las correcciones del informe inicial: poner la red al día con lo relevado no es un empeoramiento", async () => {
    // Asentadas arriba: el PaN relevado con señalización pasiva y el tramo sin circulación (relevamiento del 2027-02-10).
    // La red se puso al día después de la TdP (el PaN el 2027-04-01, el tramo el 2027-09-01).
    const comparacion = await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-12-31" });
    expect(comparacion.empeorados.map((e) => [e.clave, e.atributo, e.inicial, e.actual, e.desde])).toEqual([
      [
        `segmento-de-capa/${segmentoDeClase}`,
        "clase",
        { recibida: "III", actual: "III", exigida: "IV" },
        { recibida: "III", actual: "II", exigida: "IV" },
        "2027-05-01",
      ],
      [`obra-de-arte/${obraDeArteId}`, "calificacion", "bueno", "malo", "2027-07-11"],
    ]);
    const { discrepancias } = await discrepanciasDelInformeInicial(base.db, { linea: "belgrano" });
    const idDe = (clave: string) => discrepancias.find((d) => d.clave === clave)?.discrepanciaId;
    expect(comparacion.correcciones).toEqual([
      {
        clave: `tramo/${tramoEnOperacion}`,
        tipo: "tramo",
        id: tramoEnOperacion,
        ramal: "c",
        kmDesde: 970,
        kmHasta: 990,
        atributo: "situacion",
        discrepanciaId: idDe(`tramo/${tramoEnOperacion}`),
        valorDelActa: "en-operacion",
        valorRelevado: "sin-circulacion",
        relevadoEl: "2027-02-10",
      },
      expect.objectContaining({
        clave: `paso-a-nivel/${pasoANivelId}`,
        atributo: "proteccion",
        discrepanciaId: idDe(`paso-a-nivel/${pasoANivelId}`),
        valorDelActa: "barrera-automatica",
        valorRelevado: "senalizacion-pasiva",
      }),
    ]);
    // El inventario congelado con su huella no cambia: la corrección se suma al comparar.
    expect((await inventarioDeInicio(base.db, { linea: "belgrano" }))?.verificacion.coincide).toBe(true);
    expect(
      (await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-04-15" })).empeorados,
    ).toEqual([]);
  });
});

describe("línea de base acotada al informe inicial", () => {
  it("REQ-RED-022: solo entran en la línea de base las correcciones del valor que congeló el acta y con un valor comparable; pasados 120 días de la TdP no se asienta ninguna", async () => {
    // Urquiza: un tramo en operación que pasa a la demanda antes de la TdP; el acta congela «a-la-demanda».
    const tramoId = (
      await registrarTramo(
        base.db,
        {
          ramal: "u1",
          kmDesde: 0,
          kmHasta: 10,
          origen: { tipo: "anexo-i", linea: "urquiza", pagina: 30, fila: 1 },
          vigenteDesde: "2026-01-01",
        },
        ACTOR,
      )
    ).tramoId;
    await situacion(tramoId, "en-operacion", "2026-01-01");
    await situacion(tramoId, "a-la-demanda", "2027-01-15");
    const correccion = (cambios: Record<string, unknown>) =>
      discrepancia({
        linea: "urquiza",
        elemento: { tipo: "tramo", id: tramoId },
        atributo: "situacion",
        fuente: { acta: "Acta de relevamiento conjunto Urquiza 1/2027", fotos: [] },
        ...cambios,
      });
    // Relevada sobre «en-operacion»: la red cambió antes de la TdP y el acta congeló otro valor.
    const sobreOtroValor = await registrarDiscrepancia(
      base.db,
      correccion({ valorNuevo: "sin-operacion", relevadoEl: "2027-01-10" }),
      ACTOR,
      relojDel("2027-02-12"),
    );
    await registrarActaDeTdP(
      base.db,
      { linea: "urquiza", fechaDeTdP: TDP, acta: "Acta TdP Urquiza" },
      ACTOR,
      relojDel(TDP),
    );

    // Un valor que no se puede ordenar apagaría el control del escudo de los 2 primeros años sobre el tramo.
    for (const valorNuevo of ["Sin-Operacion", { situacion: "sin-operacion" }]) {
      expect(
        await errorDe(
          registrarDiscrepancia(
            base.db,
            correccion({ valorNuevo, relevadoEl: "2027-03-10" }),
            ACTOR,
            relojDel("2027-03-10"),
          ),
        ),
      ).toMatchObject({ codigo: "discrepancia-invalida", estado: 422, errores: [{ campo: "valorNuevo" }] });
    }
    const valida = await registrarDiscrepancia(
      base.db,
      correccion({ valorNuevo: "sin-operacion", relevadoEl: "2027-03-10" }),
      ACTOR,
      relojDel("2027-03-10"),
    );

    // El tramo se clausura después de la TdP. Una «corrección» cargada tarde, con la fecha de la TdP, borraría el
    // deterioro: pasados 120 días de la TdP está fuera de término aunque el cierre no se haya registrado.
    await situacion(tramoId, "clausurado-definitivo", "2027-08-01");
    const tarde = await errorDe(
      registrarDiscrepancia(
        base.db,
        correccion({ valorNuevo: "clausurado-definitivo", relevadoEl: TDP }),
        ACTOR,
        relojDel("2027-06-30"),
      ),
    );
    expect(tarde).toMatchObject({ codigo: "fuera-de-termino", estado: 422 });
    expect(tarde.message).toContain("2027-06-29");

    const comparacion = await compararConElInventarioDeInicio(base.db, { linea: "urquiza", fecha: "2027-12-31" });
    expect(comparacion.empeorados.map((e) => [e.clave, e.atributo, e.inicial, e.actual, e.desde])).toEqual([
      [`tramo/${tramoId}`, "situacion", "sin-operacion", "clausurado-definitivo", "2027-08-01"],
    ]);
    expect(comparacion.correcciones.map((c) => [c.discrepanciaId, c.valorDelActa, c.valorRelevado])).toEqual([
      [valida.discrepanciaId, "a-la-demanda", "sin-operacion"],
    ]);
    expect(comparacion.correccionesNoAplicadas).toEqual([
      {
        clave: `tramo/${tramoId}`,
        tipo: "tramo",
        id: tramoId,
        ramal: "u1",
        kmDesde: 0,
        kmHasta: 10,
        atributo: "situacion",
        discrepanciaId: sobreOtroValor.discrepanciaId,
        valorDelActa: "a-la-demanda",
        valorRelevado: "sin-operacion",
        relevadoEl: "2027-01-10",
        motivo: "otro-valor-del-acta",
      },
    ]);
  });
});
