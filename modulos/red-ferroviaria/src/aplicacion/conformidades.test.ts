// Conformidad de BCyL o de la CNRT a las correcciones del informe inicial (T1-210; REQ-RED-022 y REQ-RED-023; contrato
// 6.1.1, 6.1.4 a 6.1.6, 6.3.5, 9.6.7 y 34.3; ADR 0017, A + D) contra PostgreSQL real y el MinIO de
// `@crm/archivos/pruebas` (ADR 0006: sin mocks). El almacén del caso de uso es el real, con un registro de lo que se
// sube para comprobar que un pedido rechazado no sube nada (lo que entra en COMPLIANCE no se borra).
import path from "node:path";
import { type Almacen, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  conformidadesDelInformeInicial,
  huellaDeLasCorrecciones,
  type PedidoDeConformidad,
  registrarConformidadDeCorrecciones,
} from "./conformidades.ts";
import {
  cerrarInformeInicial,
  compararConElInventarioDeInicio,
  discrepanciasDelInformeInicial,
  registrarActaDeTdP,
  registrarDiscrepancia,
} from "./inventarioDeInicio.ts";
import { calificarObraDeArte, importarObrasDeArte, obrasDeArteALaFecha } from "./obrasDeArte.ts";
import { cambiarAtributosDePasoANivel, importarPasosANivel, pasosANivelALaFecha } from "./pasosANivel.ts";
import { registrarTramo } from "./tramos.ts";

const RAIZ = path.resolve(import.meta.dirname, "../../../..");
const TDP = "2027-03-01";
const HUELLA_FOTO = "d".repeat(64);
/** Quien releva y carga las correcciones; la conformidad la carga otra persona. */
const RELEVADOR = { actor: "usuario:relevador" };
const relojDel = (fecha: string) => relojFijo(`${fecha}T18:00:00Z`);

const PASOS = `pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3
25;1;C;974,500;Ruta Nacional 9;Salta;Vehicular;Público;;;;
`;
const OBRAS = `pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones
57;1;C;980,300;Puente metálico;Abierto;;20,00;Acero;Salta;B;B;B;B;
`;

const todo = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
const usuario = (id: string, roles: Usuario["roles"], alcance: Usuario["alcance"] = todo): Usuario => ({
  id,
  nombre: id,
  empresa: "concesionaria",
  roles,
  alcance,
});
const USUARIOS = {
  /** Del concesionario, distinto de quien cargó las correcciones. */
  carga: usuario("carga", ["concesionario"], {
    empresas: ["concesionaria"],
    lineas: SIN_RESTRICCION,
    ramales: SIN_RESTRICCION,
  }),
  /** El que cargó las correcciones. */
  relevador: usuario("relevador", ["concesionario"]),
  cnrt: usuario("cnrt", ["cnrt"]),
  subcontratista: usuario("sub", ["subcontratista"]),
  soloUrquiza: usuario("urq", ["concesionario"], {
    empresas: SIN_RESTRICCION,
    lineas: ["urquiza"],
    ramales: SIN_RESTRICCION,
  }),
};

let base: BaseDePrueba;
let s3: Awaited<ReturnType<typeof levantarS3DePrueba>>;
let real: Almacen;
/** Las claves que recibió `subir`. */
const subidas: string[] = [];
const almacen: Almacen = {
  prepararBucket: () => real.prepararBucket(),
  async subir(entrada) {
    subidas.push(entrada.clave);
    return real.subir(entrada);
  },
  leer: (referencia) => real.leer(referencia),
  urlFirmada: (referencia) => real.urlFirmada(referencia),
};

let pasoANivelId: string;
let obraDeArteId: string;
/** Corrección de la protección del PaN (barrera automática → barrera manual). */
let correccionDelPaso: string;
/** Primera corrección de la calificación de la OdA (bueno → regular). */
let primeraDeLaObra: string;
/** Una observación de estado. */
let observacion: string;
/** Una corrección de Urquiza (la situación del tramo: sin dato → sin-operacion). */
let correccionDeUrquiza: string;
let urquizaTramoId: string;
/** Una corrección de Urquiza que los tests de fallos no dejan conforme. */
let correccionPendiente: string;

async function registrosDeAuditoria() {
  const { rows } = await sql<{ n: string }>`select count(*)::text as n from auditoria.registro`.execute(base.db);
  return Number(rows[0]?.n);
}

const pdf = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));

async function errorDe(promesa: Promise<unknown>) {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return error;
    throw error;
  }
  throw new Error("se esperaba un ErrorDeDominio");
}

const deps = (fecha = "2027-03-20", conAlmacen = true) => ({
  // El rol de producción (ADR 0011): también guarda el documento en `textos_de_la_auditoria` (T1-500).
  db: base.dbApp,
  ...(conAlmacen ? { almacen } : {}),
  reloj: relojDel(fecha),
});

/** El pedido de conformidad de unas correcciones, con la huella que da el sistema para imprimir en el acta. */
async function pedido(
  discrepancias: string[],
  cambios: Partial<PedidoDeConformidad> = {},
  linea = "belgrano",
): Promise<PedidoDeConformidad> {
  const { huella } = await huellaDeLasCorrecciones(base.db, { linea, discrepancias });
  return {
    linea,
    discrepancias,
    huellaDelContenido: huella,
    constancia: {
      parte: "bcyl",
      representante: "Pedro Ruiz",
      documento: "DNI 20333444",
      cargo: "Gerente de BCyL",
      fecha: "2027-03-18",
    },
    comunicacion: { medio: "carta-documento", destinatarios: ["cnrt", "bcyl"], fechaDeEnvio: "2027-03-19" },
    acta: { tipo: "application/pdf", contenido: pdf(`Nota de conformidad ${discrepancias.join(",")}`) },
    constanciaDeEnvio: { tipo: "application/pdf", contenido: pdf(`Carta documento ${discrepancias.join(",")}`) },
    ...cambios,
  };
}

const correccion = async (cambios: Record<string, unknown>, fecha = "2027-03-10", linea = "belgrano") =>
  (
    await registrarDiscrepancia(
      base.db,
      {
        linea,
        tipo: "correccion",
        relevadoEl: fecha,
        fuente: {
          acta: "Acta de relevamiento conjunto BCyL-CNRT 3/2027",
          fotos: [
            {
              huella: HUELLA_FOTO,
              nombre: "foto.jpg",
              tomadaEn: `${fecha}T11:30:00-03:00`,
              ramal: linea === "belgrano" ? "c" : "u1",
              km: "974,5",
            },
          ],
        },
        ...cambios,
      },
      RELEVADOR,
      relojDel(fecha),
    )
  ).discrepanciaId;

beforeAll(async () => {
  s3 = await levantarS3DePrueba();
  real = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: "crm-pruebas-red",
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await real.prepararBucket();
  base = await crearBaseDePrueba();
  await base.migrar(RAIZ);
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaLinea(trx, { codigo: "urquiza", nombre: "Urquiza" });
    await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    await darDeAltaRamal(trx, { id: "c", linea: "belgrano", nombre: "C" });
    await darDeAltaRamal(trx, { id: "u1", linea: "urquiza", nombre: "U1" });
  });
  const tramo = (ramal: string, linea: string) =>
    registrarTramo(
      base.db,
      {
        ramal,
        kmDesde: 970,
        kmHasta: 990,
        origen: { tipo: "anexo-i", linea, pagina: 22, fila: 1 },
        vigenteDesde: "2026-01-01",
      },
      RELEVADOR,
    );
  await tramo("c", "belgrano");
  const urquiza = await tramo("u1", "urquiza");
  urquizaTramoId = urquiza.tramoId;
  await importarPasosANivel(
    base.db,
    { linea: "belgrano", archivo: "belgrano-pan.csv", contenido: PASOS, vigenteDesde: "2026-01-01" },
    RELEVADOR,
    relojDel("2026-01-01"),
  );
  await importarObrasDeArte(
    base.db,
    { linea: "belgrano", archivo: "belgrano-oda.csv", contenido: OBRAS, vigenteDesde: "2026-01-01" },
    RELEVADOR,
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
    { pasoANivelId, proteccion: "barrera-automatica", acto: "Relevamiento de PaN 1/2026", actoFecha: "2026-06-01" },
    RELEVADOR,
    relojDel("2026-06-01"),
  );
  for (const linea of ["belgrano", "urquiza"]) {
    await registrarActaDeTdP(
      base.db,
      { linea, fechaDeTdP: TDP, acta: `Acta de TdP ${linea}` },
      RELEVADOR,
      relojDel(TDP),
    );
  }
  correccionDelPaso = await correccion({
    elemento: { tipo: "paso-a-nivel", id: pasoANivelId },
    atributo: "proteccion",
    valorNuevo: "barrera-manual",
  });
  primeraDeLaObra = await correccion({
    elemento: { tipo: "obra-de-arte", id: obraDeArteId },
    atributo: "calificacion",
    valorNuevo: "regular",
  });
  observacion = (
    await registrarDiscrepancia(
      base.db,
      {
        linea: "belgrano",
        elemento: { tipo: "paso-a-nivel", id: pasoANivelId },
        tipo: "observacion-de-estado",
        observacion: "Barrera con el brazo partido",
        relevadoEl: "2027-03-10",
        fuente: { acta: "Acta de relevamiento conjunto BCyL-CNRT 3/2027" },
      },
      RELEVADOR,
      relojDel("2027-03-10"),
    )
  ).discrepanciaId;
  correccionDeUrquiza = await correccion(
    { elemento: { tipo: "tramo", id: urquiza.tramoId }, atributo: "situacion", valorNuevo: "sin-operacion" },
    "2027-03-10",
    "urquiza",
  );
  // La red se pone al día con lo relevado después de la TdP: sin la conformidad es un empeoramiento.
  await cambiarAtributosDePasoANivel(
    base.db,
    { pasoANivelId, proteccion: "barrera-manual", acto: "Relevamiento de PaN 2/2027", actoFecha: "2027-04-01" },
    RELEVADOR,
    relojDel("2027-04-01"),
  );
});

afterAll(async () => {
  await base?.cerrar();
  await s3?.detener();
});

describe("registrarConformidadDeCorrecciones", () => {
  it("REQ-RED-023: sin almacén responde 503 almacen-no-configurado y no registra nada", async () => {
    const error = await errorDe(
      registrarConformidadDeCorrecciones(deps("2027-03-20", false), USUARIOS.carga, await pedido([correccionDelPaso])),
    );
    expect(error).toMatchObject({ estado: 503, codigo: "almacen-no-configurado" });
    expect(await conformidadesDelInformeInicial(base.db, { linea: "belgrano" })).toEqual([]);
  });

  it("REQ-RED-023: quien cargó la corrección no carga su conformidad (403), ni la CNRT ni un subcontratista; no sube nada", async () => {
    const antes = subidas.length;
    for (const quien of [USUARIOS.relevador, USUARIOS.cnrt, USUARIOS.subcontratista]) {
      const error = await errorDe(registrarConformidadDeCorrecciones(deps(), quien, await pedido([correccionDelPaso])));
      expect(error.estado, quien.id).toBe(403);
    }
    // Fuera del alcance de la línea: 404, como `exigir`.
    const fuera = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.soloUrquiza, await pedido([correccionDelPaso])),
    );
    expect(fuera.estado).toBe(404);
    expect(subidas.length).toBe(antes);
  });

  it("REQ-RED-023: sobre una observación de estado o una corrección de otra línea, 422; sin inventario de inicio, 422 sin-inventario-de-inicio", async () => {
    const sobreObservacion = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, {
        ...(await pedido([correccionDelPaso])),
        discrepancias: [observacion],
      }),
    );
    expect(sobreObservacion).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(sobreObservacion.errores?.[0]?.campo).toBe("discrepancias/0");

    const deOtraLinea = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, {
        ...(await pedido([correccionDelPaso])),
        discrepancias: [correccionDelPaso, correccionDeUrquiza],
      }),
    );
    expect(deOtraLinea).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(deOtraLinea.errores?.[0]?.campo).toBe("discrepancias/1");

    const sinInventario = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, {
        ...(await pedido([correccionDelPaso])),
        linea: "san-martin",
      }),
    );
    expect(sinInventario).toMatchObject({ estado: 422, codigo: "sin-inventario-de-inicio" });
  });

  it("REQ-RED-023: rechaza la entrada incompleta, un archivo que no es PDF, una huella que no es la de las correcciones y una fecha anterior al relevamiento", async () => {
    const antes = subidas.length;
    const incompleta = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, {
        linea: "belgrano",
        discrepancias: [],
        comunicacion: { medio: "telegrama", destinatarios: ["cnrt"], fechaDeEnvio: "2027-03-19" },
      }),
    );
    expect(incompleta).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(incompleta.errores?.map((e) => e.campo)).toEqual(
      expect.arrayContaining([
        "discrepancias",
        "huellaDelContenido",
        "constancia/parte",
        "comunicacion/medio",
        "comunicacion/destinatarios",
        "acta/contenido",
        "constanciaDeEnvio/contenido",
      ]),
    );
    const noPdf = await errorDe(
      registrarConformidadDeCorrecciones(
        deps(),
        USUARIOS.carga,
        await pedido([correccionDelPaso], { acta: { tipo: "image/png", contenido: pdf("x") } }),
      ),
    );
    expect(noPdf.estado).toBe(415);
    const otraHuella = await errorDe(
      registrarConformidadDeCorrecciones(
        deps(),
        USUARIOS.carga,
        await pedido([correccionDelPaso], { huellaDelContenido: "a".repeat(64) }),
      ),
    );
    expect(otraHuella).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(otraHuella.errores?.[0]?.campo).toBe("huellaDelContenido");
    const antesDelRelevamiento = await errorDe(
      registrarConformidadDeCorrecciones(
        deps(),
        USUARIOS.carga,
        await pedido([correccionDelPaso], {
          constancia: { parte: "cnrt", representante: "Ana Pérez", cargo: "Inspectora CNRT", fecha: "2027-03-05" },
        }),
      ),
    );
    expect(antesDelRelevamiento.errores?.[0]?.campo).toBe("constancia/fecha");
    expect(subidas.length).toBe(antes);
  });

  it("REQ-RED-022: la corrección conforme mueve la línea de base y deja de salir en correccionesNoAplicadas; el listado la da conforme", async () => {
    const sinConformidad = await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-05-01" });
    expect(sinConformidad.correccionesNoAplicadas).toContainEqual(
      expect.objectContaining({ discrepanciaId: correccionDelPaso, motivo: "sin-conformidad" }),
    );
    expect(sinConformidad.empeorados).toContainEqual(
      expect.objectContaining({ atributo: "proteccion", inicial: "barrera-automatica", actual: "barrera-manual" }),
    );

    const conformidad = await registrarConformidadDeCorrecciones(
      deps(),
      USUARIOS.carga,
      await pedido([correccionDelPaso]),
    );
    expect(conformidad).toMatchObject({
      conformidadId: expect.stringMatching(/^cdc_/),
      linea: "belgrano",
      discrepancias: [correccionDelPaso],
      constancia: {
        parte: "bcyl",
        representante: "Pedro Ruiz",
        cargo: "Gerente de BCyL",
        fecha: "2027-03-18",
        documentoId: expect.stringMatching(/^trf_/),
      },
      comunicacion: { medio: "carta-documento", destinatarios: ["cnrt", "bcyl"], fechaDeEnvio: "2027-03-19" },
      cargadaPor: "usuario:carga",
    });

    const con = await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-05-01" });
    expect(con.correcciones).toContainEqual(
      expect.objectContaining({
        discrepanciaId: correccionDelPaso,
        valorDelActa: "barrera-automatica",
        valorRelevado: "barrera-manual",
      }),
    );
    expect(con.correccionesNoAplicadas.map((c) => c.discrepanciaId)).not.toContain(correccionDelPaso);
    expect(con.empeorados.filter((e) => e.atributo === "proteccion")).toEqual([]);

    const listado = await discrepanciasDelInformeInicial(base.db, { linea: "belgrano" });
    const estados = new Map(listado.discrepancias.map((d) => [d.discrepanciaId, d.estadoDeLaCorreccion]));
    expect(estados.get(correccionDelPaso)).toBe("conforme");
    expect(estados.get(primeraDeLaObra)).toBe("propuesta");
    expect(estados.get(observacion)).toBeNull();
    expect(await conformidadesDelInformeInicial(base.db, { linea: "belgrano" })).toEqual([conformidad]);
  });

  it("REQ-RED-023: el PDF guardado tiene la huella registrada, la conformidad queda encadenada en la auditoría y se publica el evento", async () => {
    const [conformidad] = await conformidadesDelInformeInicial(base.db, { linea: "belgrano" });
    if (!conformidad) throw new Error("falta la conformidad");
    const leido = await real.leer({ clave: conformidad.acta.clave, version: conformidad.acta.version });
    expect(leido.huella).toBe(conformidad.acta.huella);
    expect(Buffer.from(leido.contenido).toString()).toContain(`Nota de conformidad ${correccionDelPaso}`);
    const constancia = await real.leer({
      clave: conformidad.comunicacion.constancia.clave,
      version: conformidad.comunicacion.constancia.version,
    });
    expect(constancia.huella).toBe(conformidad.comunicacion.constancia.huella);

    const { rows } = await sql<{ accion: string; recurso: string; despues: Record<string, unknown>; huella: string }>`
      select accion, recurso, despues, huella from auditoria.registro
       where secuencia = ${conformidad.registro.secuencia}`.execute(base.db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      accion: "registrar-conformidad-de-correcciones",
      recurso: `red-ferroviaria.conformidad-de-correcciones/${conformidad.conformidadId}`,
      huella: conformidad.registro.huella,
      despues: {
        huellaDelContenido: conformidad.huellaDelContenido,
        acta: { huella: conformidad.acta.huella },
        comunicacion: { constancia: { huella: conformidad.comunicacion.constancia.huella } },
      },
    });
    const { huella, contenido } = await huellaDeLasCorrecciones(base.db, {
      linea: "belgrano",
      discrepancias: [correccionDelPaso],
    });
    expect(huella).toBe(conformidad.huellaDelContenido);
    expect(huellaDeContenido(contenido)).toBe(huella);

    const { rows: eventos } = await sql<{ datos: Record<string, unknown> }>`
      select datos from eventos.outbox where tipo = 'red-ferroviaria.conformidad-de-correcciones-registrada'`.execute(
      base.db,
    );
    expect(eventos.map((e) => e.datos)).toEqual([
      expect.objectContaining({
        conformidadId: conformidad.conformidadId,
        discrepancias: [correccionDelPaso],
        parte: "bcyl",
        huellaDelActa: conformidad.acta.huella,
        registro: conformidad.registro,
      }),
    ]);
    expect(eventos[0]?.datos).not.toHaveProperty("representante");
  });

  it("REQ-RED-023: el documento del representante queda en su tabla, y ni la auditoría, ni el evento, ni la respuesta lo llevan (Ley 25.326)", async () => {
    const [conformidad] = await conformidadesDelInformeInicial(base.db, { linea: "belgrano" });
    const { rows } = await sql`
      select id, recurso, campo, texto, linea, registrado_por from red_ferroviaria.textos_de_la_auditoria
       where campo = 'constancia.documento'`.execute(base.db);
    expect(rows).toEqual([
      {
        id: conformidad?.constancia.documentoId,
        recurso: `red-ferroviaria.conformidad-de-correcciones/${conformidad?.conformidadId}`,
        campo: "constancia.documento",
        texto: "DNI 20333444",
        linea: "belgrano",
        registrado_por: "usuario:carga",
      },
    ]);
    expect(JSON.stringify(conformidad)).not.toContain("20333444");
    const { rows: conElDocumento } = await sql`
      select accion as donde from auditoria.registro where concat(antes, despues) like '%20333444%'
      union all select tipo from eventos.outbox where datos::text like '%20333444%'`.execute(base.db);
    expect(conElDocumento).toEqual([]);
    const { rows: auditada } = await sql<{ constancia: unknown }>`
      select despues -> 'constancia' as constancia from auditoria.registro
       where secuencia = ${conformidad?.registro.secuencia}`.execute(base.db);
    expect(auditada[0]?.constancia).toEqual(conformidad?.constancia);
  });

  it("REQ-RED-023: una segunda conformidad de la misma corrección responde 409 y no sube nada", async () => {
    const antes = subidas.length;
    const error = await errorDe(
      registrarConformidadDeCorrecciones(
        deps(),
        USUARIOS.carga,
        await pedido([correccionDelPaso], {
          constancia: { parte: "cnrt", representante: "Ana Pérez", cargo: "Inspectora CNRT", fecha: "2027-03-18" },
        }),
      ),
    );
    expect(error).toMatchObject({ estado: 409, codigo: "correccion-ya-conforme" });
    expect(subidas.length).toBe(antes);
  });

  it("REQ-RED-022: dos correcciones conformes del mismo atributo encadenan: la segunda parte del valor corregido vigente", async () => {
    await registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, await pedido([primeraDeLaObra]));
    // Con la primera conforme, el valor original de la segunda es el corregido (`valorCorregidoVigente`), no el del acta.
    const segunda = await registrarDiscrepancia(
      base.db,
      {
        linea: "belgrano",
        elemento: { tipo: "obra-de-arte", id: obraDeArteId },
        tipo: "correccion",
        atributo: "calificacion",
        valorNuevo: "malo",
        relevadoEl: "2027-03-21",
        fuente: { acta: "Acta de relevamiento conjunto BCyL-CNRT 5/2027" },
      },
      RELEVADOR,
      relojDel("2027-03-21"),
    );
    expect(segunda).toMatchObject({ valorOriginal: "regular", valorNuevo: "malo", estadoDeLaCorreccion: "propuesta" });
    await registrarConformidadDeCorrecciones(
      deps("2027-03-25"),
      USUARIOS.carga,
      await pedido([segunda.discrepanciaId], {
        constancia: { parte: "cnrt", representante: "Ana Pérez", cargo: "Inspectora CNRT", fecha: "2027-03-22" },
        comunicacion: {
          medio: "correo-electronico",
          destinatarios: ["cnrt", "bcyl", "concedente"],
          fechaDeEnvio: "2027-03-23",
        },
      }),
    );
    await calificarObraDeArte(
      base.db,
      { obraDeArteId, calificacion: "malo", fecha: "2027-04-10", inspector: "Ing. Gómez", observaciones: "Fisuras" },
      RELEVADOR,
      relojDel("2027-04-10"),
    );
    const comparacion = await compararConElInventarioDeInicio(base.db, { linea: "belgrano", fecha: "2027-05-01" });
    expect(comparacion.correcciones).toContainEqual(
      expect.objectContaining({
        discrepanciaId: segunda.discrepanciaId,
        atributo: "calificacion",
        valorDelActa: "bueno",
        valorRelevado: "malo",
      }),
    );
    expect(comparacion.correccionesNoAplicadas.filter((c) => c.atributo === "calificacion")).toEqual([]);
    expect(comparacion.empeorados.filter((e) => e.atributo === "calificacion")).toEqual([]);
  });

  it("REQ-RED-022: no registra una conformidad que quedaría sin efecto ni una que deje sin efecto otra (dos correcciones del mismo atributo cargadas como propuestas); no sube nada", async () => {
    // A (sin dato → sin-operacion) y B (sin dato → clausurado-transitorio), las dos propuestas: B parte del valor del
    // acta (el tramo se dio de alta sin situación) porque A todavía no tiene su conformidad.
    const b = await registrarDiscrepancia(
      base.db,
      {
        linea: "urquiza",
        elemento: { tipo: "tramo", id: urquizaTramoId },
        tipo: "correccion",
        atributo: "situacion",
        valorNuevo: "clausurado-transitorio",
        relevadoEl: "2027-03-12",
        fuente: { acta: "Acta de relevamiento conjunto BCyL-CNRT 4/2027" },
      },
      RELEVADOR,
      relojDel("2027-03-12"),
    );
    expect(b).toMatchObject({ valorOriginal: null, estadoDeLaCorreccion: "propuesta" });
    const antes = subidas.length;

    // Juntas en una acta: A se aplica y B ya no encadena.
    const juntas = await errorDe(
      registrarConformidadDeCorrecciones(
        deps(),
        USUARIOS.carga,
        await pedido([correccionDeUrquiza, b.discrepanciaId], {}, "urquiza"),
      ),
    );
    expect(juntas).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(juntas.errores?.map((e) => e.campo)).toEqual(["discrepancias/1"]);
    expect(juntas.errores?.[0]?.mensaje).toContain(b.discrepanciaId);
    expect(subidas.length).toBe(antes);

    // B sola sí corrige la línea de base; después, la de A la dejaría sin efecto.
    await registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, await pedido([b.discrepanciaId], {}, "urquiza"));
    const despuesDeB = subidas.length;
    const a = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, await pedido([correccionDeUrquiza], {}, "urquiza")),
    );
    expect(a).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(a.errores?.map((e) => e.campo)).toEqual(["discrepancias"]);
    expect(a.errores?.[0]?.mensaje).toContain(b.discrepanciaId);
    expect(subidas.length).toBe(despuesDeB);

    const comparacion = await compararConElInventarioDeInicio(base.db, { linea: "urquiza", fecha: "2027-05-01" });
    expect(comparacion.correcciones).toContainEqual(
      expect.objectContaining({ discrepanciaId: b.discrepanciaId, valorRelevado: "clausurado-transitorio" }),
    );
    expect(comparacion.correccionesNoAplicadas).toEqual([
      expect.objectContaining({ discrepanciaId: correccionDeUrquiza, motivo: "sin-conformidad" }),
    ]);
  });

  it("REQ-RED-023: dos cargas concurrentes de la misma corrección suben un solo juego de PDF; si falla después de subir, el intento queda auditado con lo subido", async () => {
    // Encadena con B, ya conforme (test anterior): parte de clausurado-transitorio.
    const c = await registrarDiscrepancia(
      base.db,
      {
        linea: "urquiza",
        elemento: { tipo: "tramo", id: urquizaTramoId },
        tipo: "correccion",
        atributo: "situacion",
        valorNuevo: "clausurado-definitivo",
        relevadoEl: "2027-03-14",
        fuente: { acta: "Acta de relevamiento conjunto BCyL-CNRT 6/2027" },
      },
      RELEVADOR,
      relojDel("2027-03-14"),
    );
    expect(c).toMatchObject({ valorOriginal: "clausurado-transitorio" });

    // El almacén guarda otro archivo: 502, nada en la base y el intento auditado con la clave y la versión guardadas.
    const otroArchivo: Almacen = {
      ...almacen,
      async subir(entrada) {
        const guardado = await almacen.subir(entrada);
        return { ...guardado, huella: "0".repeat(64) };
      },
    };
    const antesDelIntento = subidas.length;
    const fallido = await errorDe(
      registrarConformidadDeCorrecciones(
        { ...deps(), almacen: otroArchivo },
        USUARIOS.carga,
        await pedido([c.discrepanciaId], {}, "urquiza"),
      ),
    );
    expect(fallido).toMatchObject({ estado: 502, codigo: "huella-del-almacen-no-coincide" });
    expect(subidas.length).toBe(antesDelIntento + 1);
    const { rows: intentos } = await sql<{ actor: string; despues: Record<string, unknown> }>`
      select actor, despues from auditoria.registro
       where accion = 'rechazar-conformidad-de-correcciones'`.execute(base.db);
    expect(intentos).toEqual([
      {
        actor: "usuario:carga",
        despues: expect.objectContaining({
          linea: "urquiza",
          discrepancias: [c.discrepanciaId],
          archivos: [expect.objectContaining({ clave: subidas[antesDelIntento], huella: "0".repeat(64) })],
          error: { codigo: "huella-del-almacen-no-coincide", estado: 502 },
        }),
      },
    ]);
    expect(
      (await conformidadesDelInformeInicial(base.db, { linea: "urquiza" })).flatMap((x) => x.discrepancias),
    ).not.toContain(c.discrepanciaId);

    // Dos pedidos a la vez: el primero queda retenido en `subir` con el candado de la carga de la línea; el segundo no
    // espera el candado (no retiene una conexión del pool): responde 409 `carga-en-curso` sin subir ni auditar nada.
    // Al liberar el primero, se registra.
    let liberar: () => void = () => {};
    const retenido = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    let avisarQueLlego: () => void = () => {};
    const llego = new Promise<void>((resolver) => {
      avisarQueLlego = resolver;
    });
    const lento: Almacen = {
      ...almacen,
      async subir(entrada) {
        avisarQueLlego();
        await retenido;
        return almacen.subir(entrada);
      },
    };
    const antes = subidas.length;
    const primero = registrarConformidadDeCorrecciones(
      { ...deps(), almacen: lento },
      USUARIOS.carga,
      await pedido([c.discrepanciaId], {}, "urquiza"),
    );
    const primeroTermina = primero.then(
      (valor) => ({ valor }),
      (error: unknown) => ({ error }),
    );
    await llego;
    const auditadosAntes = await registrosDeAuditoria();
    const segundo = await errorDe(
      registrarConformidadDeCorrecciones(deps(), USUARIOS.carga, await pedido([c.discrepanciaId], {}, "urquiza")),
    );
    expect(segundo).toMatchObject({ estado: 409, codigo: "carga-en-curso" });
    expect(subidas.length).toBe(antes);
    expect(await registrosDeAuditoria()).toBe(auditadosAntes);
    liberar();
    const resultado = await primeroTermina;
    expect(resultado).toEqual({ valor: expect.objectContaining({ discrepancias: [c.discrepanciaId] }) });
    expect(subidas.length).toBe(antes + 2);
    expect(
      (await conformidadesDelInformeInicial(base.db, { linea: "urquiza" })).flatMap((x) => x.discrepancias),
    ).toContain(c.discrepanciaId);
  });

  it("REQ-RED-023: con una transacción del llamador se rechaza con un error de uso antes de subir o auditar nada", async () => {
    correccionPendiente = await registrarDiscrepancia(
      base.db,
      {
        linea: "urquiza",
        elemento: { tipo: "tramo", id: urquizaTramoId },
        tipo: "correccion",
        atributo: "situacion",
        valorNuevo: "sin-operacion",
        relevadoEl: "2027-03-15",
        fuente: { acta: "Acta de relevamiento conjunto BCyL-CNRT 7/2027" },
      },
      RELEVADOR,
      relojDel("2027-03-15"),
    ).then((d) => d.discrepanciaId);
    const antes = subidas.length;
    const auditadosAntes = await registrosDeAuditoria();
    const datos = await pedido([correccionPendiente], {}, "urquiza");
    await expect(
      base.db
        .transaction()
        .execute((trx) => registrarConformidadDeCorrecciones({ ...deps(), db: trx }, USUARIOS.carga, datos)),
    ).rejects.toThrow(
      "registrarConformidadDeCorrecciones necesita la conexión raíz, no una transacción: el intento rechazado se " +
        "desharía o esperaría la cabeza de la cadena",
    );
    expect(subidas.length).toBe(antes);
    expect(await registrosDeAuditoria()).toBe(auditadosAntes);
  });

  it("REQ-RED-023: si falla después de que `guardar` auditó, la llamada termina con ese error, no guarda la conformidad y el intento rechazado queda auditado", async () => {
    // El fallo se inyecta en la publicación del evento: un trigger de esta base de prueba rechaza el evento.
    await sql`
      create function prueba_rechazar_evento() returns trigger language plpgsql as $$
      begin
        if new.tipo = 'red-ferroviaria.conformidad-de-correcciones-registrada' then
          raise exception 'publicación rechazada en la prueba';
        end if;
        return new;
      end $$`.execute(base.db);
    await sql`
      create trigger rechazar_evento_de_prueba before insert on eventos.outbox
      for each row execute function prueba_rechazar_evento()`.execute(base.db);
    const antes = subidas.length;
    try {
      const llamada = registrarConformidadDeCorrecciones(
        deps(),
        USUARIOS.carga,
        await pedido([correccionPendiente], {}, "urquiza"),
      );
      let plazo: ReturnType<typeof setTimeout> | undefined;
      const colgada = new Promise<"colgada">((resolver) => {
        plazo = setTimeout(() => resolver("colgada"), 10_000);
      });
      const final = await Promise.race([
        llamada.then(
          () => "resuelta",
          (error: unknown) => error,
        ),
        colgada,
      ]);
      clearTimeout(plazo);
      expect(final).toBeInstanceOf(Error);
      expect((final as Error).message).toContain("publicación rechazada en la prueba");
    } finally {
      await sql`drop trigger rechazar_evento_de_prueba on eventos.outbox`.execute(base.db);
      await sql`drop function prueba_rechazar_evento()`.execute(base.db);
    }
    expect(subidas.length).toBe(antes + 2);
    expect(
      (await conformidadesDelInformeInicial(base.db, { linea: "urquiza" })).flatMap((x) => x.discrepancias),
    ).not.toContain(correccionPendiente);
    // Leído con otra conexión, fuera de la del pedido.
    const otra = await base.pool.connect();
    try {
      const { rows } = await otra.query<{ despues: Record<string, unknown> }>(
        `select despues from auditoria.registro
          where accion = 'rechazar-conformidad-de-correcciones' and despues->'discrepancias' ? $1`,
        [correccionPendiente],
      );
      expect(rows).toEqual([
        {
          despues: expect.objectContaining({
            linea: "urquiza",
            archivos: [
              expect.objectContaining({ clave: subidas[antes] }),
              expect.objectContaining({ clave: subidas[antes + 1] }),
            ],
            error: { codigo: "error-interno", estado: 500 },
          }),
        },
      ]);
    } finally {
      otra.release();
    }
  });

  it("REQ-RED-023: si la auditoría del intento rechazado falla, el llamador recibe el error del pedido y el fallo de la auditoría queda encadenado en él", async () => {
    await sql`
      create function prueba_rechazar_intento() returns trigger language plpgsql as $$
      begin
        if new.accion = 'rechazar-conformidad-de-correcciones' then
          raise exception 'auditoría rechazada en la prueba';
        end if;
        return new;
      end $$`.execute(base.db);
    await sql`
      create trigger rechazar_intento_de_prueba before insert on auditoria.registro
      for each row execute function prueba_rechazar_intento()`.execute(base.db);
    const otroArchivo: Almacen = {
      ...almacen,
      async subir(entrada) {
        const guardado = await almacen.subir(entrada);
        return { ...guardado, huella: "0".repeat(64) };
      },
    };
    let error: ErrorDeDominio;
    try {
      error = await errorDe(
        registrarConformidadDeCorrecciones(
          { ...deps(), almacen: otroArchivo },
          USUARIOS.carga,
          await pedido([correccionPendiente], {}, "urquiza"),
        ),
      );
    } finally {
      await sql`drop trigger rechazar_intento_de_prueba on auditoria.registro`.execute(base.db);
      await sql`drop function prueba_rechazar_intento()`.execute(base.db);
    }
    expect(error).toMatchObject({ estado: 502, codigo: "huella-del-almacen-no-coincide" });
    const { falloDeLaAuditoria } = error as ErrorDeDominio & { falloDeLaAuditoria?: unknown };
    expect(falloDeLaAuditoria).toBeInstanceOf(Error);
    expect((falloDeLaAuditoria as Error).message).toContain("auditoría rechazada en la prueba");
  });

  it("REQ-RED-023: pasados 120 días de la TdP o con el cierre registrado, la conformidad está fuera de término; el cierre no puede ser anterior a la última conformidad", async () => {
    // Relevada antes que la segunda de la OdA (2027-03-21): la última relevada sigue siendo esa.
    const tercera = await correccion(
      { elemento: { tipo: "paso-a-nivel", id: pasoANivelId }, atributo: "proteccion", valorNuevo: "fonoluminosa" },
      "2027-03-15",
    );
    const vencida = await errorDe(
      registrarConformidadDeCorrecciones(deps("2027-06-30"), USUARIOS.carga, await pedido([tercera])),
    );
    expect(vencida).toMatchObject({ estado: 422, codigo: "fuera-de-termino" });

    const anterior = await errorDe(
      cerrarInformeInicial(
        base.db,
        // No antes de la última relevada (2027-03-21), pero sí de la última conformidad (2027-03-22).
        { linea: "belgrano", cerradoEl: "2027-03-21", acta: "Cierre del informe inicial" },
        RELEVADOR,
        relojDel("2027-04-01"),
      ),
    );
    expect(anterior).toMatchObject({ estado: 422, codigo: "informe-inicial-invalido" });
    expect(anterior.errores?.[0]?.mensaje).toContain("conformidades");

    await cerrarInformeInicial(
      base.db,
      { linea: "belgrano", cerradoEl: "2027-04-01", acta: "Cierre del informe inicial" },
      RELEVADOR,
      relojDel("2027-04-01"),
    );
    const cerrada = await errorDe(
      registrarConformidadDeCorrecciones(
        deps("2027-04-02"),
        USUARIOS.carga,
        await pedido([tercera], {
          constancia: { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-30" },
          comunicacion: { medio: "nota-con-cargo", destinatarios: ["cnrt", "bcyl"], fechaDeEnvio: "2027-03-31" },
        }),
      ),
    );
    expect(cerrada).toMatchObject({ estado: 422, codigo: "fuera-de-termino" });
  });
});

describe("huellaDeLasCorrecciones", () => {
  it("REQ-RED-023: los errores `discrepancias/<i>` nombran la posición en el pedido, también detrás de un id con ceros a la izquierda", async () => {
    const deOtraLinea = await errorDe(
      huellaDeLasCorrecciones(base.db, {
        linea: "belgrano",
        discrepancias: [`00${correccionDelPaso}`, correccionDeUrquiza],
      }),
    );
    expect(deOtraLinea).toMatchObject({ estado: 422, codigo: "conformidad-invalida" });
    expect(deOtraLinea.errores?.map((e) => e.campo)).toEqual(["discrepancias/1"]);

    // Un repetido (el mismo id con ceros a la izquierda) se rechaza en su posición, como `validarConformidad`.
    const repetido = await errorDe(
      huellaDeLasCorrecciones(base.db, {
        linea: "belgrano",
        discrepancias: [correccionDelPaso, `0${correccionDelPaso}`, correccionDeUrquiza],
      }),
    );
    expect(repetido.errores).toEqual([{ campo: "discrepancias/1", mensaje: "Sin repetir" }]);

    // Con ceros a la izquierda es la misma corrección y la misma huella.
    const conCeros = await huellaDeLasCorrecciones(base.db, {
      linea: "belgrano",
      discrepancias: [`00${correccionDelPaso}`],
    });
    const sinCeros = await huellaDeLasCorrecciones(base.db, { linea: "belgrano", discrepancias: [correccionDelPaso] });
    expect(conCeros.huella).toBe(sinCeros.huella);
  });
});
