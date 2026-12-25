// El Acta de Toma de Posesión de la red con la aplicación armada (T1-440; REQ-RED-022; PBCG 2.1.1.1; contrato 5.4.2,
// 6.1.4 a 6.1.6 y 9.6.7): composicion.ts le da a la red la lectura del acta con que bienes congeló su inventario inicial
// (ADR 0009 §2). La app se arma como en el arranque (`crearApp` + `componerModulos`) y atiende como `crm_app`, contra una
// base efímera y un S3 reales; la red y los bienes se cargan y se congelan por sus rutas. Las reglas de cada módulo se
// prueban en el suyo: acá, que juntos congelen la red una sola vez y solo con la misma acta.
import { randomUUID } from "node:crypto";
import { crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const EMPRESA = "concesionaria";
const OTRA_EMPRESA = "otra-concesionaria";
const ACTAS = "/red/actas-de-tdp";
const CARGA = "/red/carga-inicial";
const INVENTARIOS_DE_BIENES = "/bienes/inventarios-iniciales";
/** El día del acta. La app usa el reloj del sistema: tiene que ser un día pasado. */
const FECHA = "2026-06-15";
const MEBIBYTE = 1024 * 1024;
const TAMANO_MAXIMO = 3 * MEBIBYTE;

const usuario = (id: string, empresa: string = EMPRESA): Usuario => ({
  id,
  nombre: id,
  empresa,
  // Cerrar el informe conjunto de bienes lee la identidad de los ocupantes: pide el rol reservado (Ley 25.326).
  roles: ["concesionario", "datos_reservados"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const ANA = usuario("u-ana");
const BETO = usuario("u-beto");
const CARLA = usuario("u-carla");
const DE_LA_OTRA = usuario("u-otra", OTRA_EMPRESA);

const LINEAS = [
  { linea: "belgrano", ramal: "c3", listado: "C3" },
  { linea: "san-martin", ramal: "sm1", listado: "SM1" },
  { linea: "urquiza", ramal: "u1", listado: "U1" },
] as const;

const referencia = (linea: string) => `Acta de TdP ${linea} N.º 1`;
const importacion = (linea: string, nombre: string, renglones: string[]) => ({
  linea,
  archivo: `${linea}-${nombre}.csv`,
  contenido: [...renglones, ""].join("\n"),
  vigenteDesde: "2026-01-01",
});

const CABEZA_DEL_PDF = "%PDF-1.7\nActa de Toma de Posesión\n%%EOF\n";
/** Un PDF de `bytes`, o el mínimo. */
const pdf = (bytes = Buffer.byteLength(CABEZA_DEL_PDF)) => {
  const contenido = Buffer.alloc(bytes, " ");
  contenido.write(CABEZA_DEL_PDF);
  return { tipo: "application/pdf", contenido: contenido.toString("base64") };
};

let base: BaseDePrueba;
let s3: S3DePrueba;
let bucket: string;
let app: FastifyInstance;
/** La API de otra concesión sobre la misma base: congela los bienes de su empresa. */
let deLaOtraEmpresa: FastifyInstance;
const abiertas: { app: FastifyInstance; tokenDe: (quien: Usuario) => Promise<string> }[] = [];

/** La app como la arma el arranque, para una empresa concesionaria y un almacén. */
async function armar(empresa: string, endpoint: string = s3.endpoint) {
  const configuracion = leerConfiguracionDeLosModulos({
    CONCESION_EMPRESA: empresa,
    CONCESION_TOMA_DE_POSESION: `${FECHA}T00:00:00-03:00`,
    ARCHIVOS_S3_ENDPOINT: endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: bucket,
    ARCHIVOS_RETENCION_DIAS: "1",
    ARCHIVOS_TAMANO_MAXIMO_MB: String(TAMANO_MAXIMO / MEBIBYTE),
  });
  const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria: empresa });
  const armada = crearApp({
    db: base.dbApp,
    verificar,
    modulos: componerModulos({ pool: base.poolApp, configuracion }),
  });
  abiertas.push({ app: armada, tokenDe: (quien) => emisor.tokenDe(quien) });
  await armada.ready();
  return { armada, configuracion };
}

async function pedir(quien: Usuario, method: "GET" | "POST", url: string, cuerpo?: object, en = app) {
  const tokenDe = abiertas.find((a) => a.app === en)?.tokenDe;
  if (!tokenDe) throw new Error("la app no se armó con `armar`");
  return en.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await tokenDe(quien)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

async function crear(quien: Usuario, url: string, cuerpo: object, en = app) {
  const respuesta = await pedir(quien, "POST", url, cuerpo, en);
  expect(respuesta.statusCode, `${url}: ${respuesta.body}`).toBe(201);
  return respuesta.json();
}

const actaDe = (linea: string, mas: object = {}) => ({
  linea,
  fechaDelActa: FECHA,
  referenciaDelActa: referencia(linea),
  archivo: pdf(),
  ...mas,
});
const confirmar = (quien: Usuario, actaId: string, en = app) =>
  pedir(quien, "POST", `${ACTAS}/${actaId}/confirmacion`, undefined, en);
const descartar = (actaId: string) => crear(BETO, `${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" });

async function acta(actaId: string) {
  const respuesta = await pedir(CARLA, "GET", `${ACTAS}/${actaId}`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

/** Congela el inventario inicial de bienes de la línea por sus rutas, con un bien relevado y el informe cerrado. */
async function congelarBienes(linea: string, delActa: object = {}, quien: Usuario = ANA, en = app): Promise<string> {
  const { ramal } = LINEAS.find((l) => l.linea === linea) as (typeof LINEAS)[number];
  const bien = await crear(
    quien,
    "/bienes/inventario",
    { clase: "transferido", linea, tipo: "estacion", descripcion: `Estación de ${linea}`, ramal, km: 20 },
    en,
  );
  await crear(
    quien,
    "/bienes/relevamientos",
    {
      bienId: bien.id,
      existencia: "verificada",
      estadoFisico: "Regular",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2026-05-20",
      responsable: "Inspección de la CNRT",
    },
    en,
  );
  await crear(quien, "/bienes/informes-conjuntos", { linea, motivo: "Cierre del informe inicial" }, en);
  const { archivo: _, ...datos } = actaDe(linea, delActa);
  return (await crear(quien, INVENTARIOS_DE_BIENES, datos, en)).id;
}

/** Lo que quedó congelado de la red de una línea, y cuántas veces se auditó y se publicó. */
async function congelado(linea: string) {
  const { rows: inventarios } = await sql<{
    id: string;
    fecha: string;
    acta: string;
    huella: string;
    autor: string;
    contenido: { elementos: { tipo: string; id: string; atributos: Record<string, unknown> }[] };
  }>`
    select id::text as id, fecha_de_tdp::text as fecha, acta, huella, autor, contenido
      from red_ferroviaria.inventarios_de_inicio where linea = ${linea}`.execute(base.db);
  const { rows } = await sql<{ auditorias: number; eventos: number }>`
    select (select count(*)::int from auditoria.registro
             where accion = 'congelar-inventario-de-inicio' and despues->>'linea' = ${linea}) as auditorias,
           (select count(*)::int from eventos.outbox
             where tipo = 'red-ferroviaria.inventario-de-inicio-congelado' and datos->>'linea' = ${linea}) as eventos
    `.execute(base.db);
  return { inventarios, ...rows[0] };
}
const NADA = { inventarios: [], auditorias: 0, eventos: 0 };

/** Un segmento de clase de vía de Belgrano, puesto en la base: todavía no hay ruta que cargue las capas. */
async function cargarCapa() {
  const { rows } = await sql<{ id: string }>`
    insert into red_ferroviaria.cambios (recurso, tipo, vigente_desde, acto, acto_fecha, autor, retroactivo)
    values ('segmento-de-capa/nuevo', 'alta', '2026-01-01', 'Técnico anexo III', '2026-01-01', 'usuario:prueba', false)
    returning id::text as id`.execute(base.db);
  await sql`
    insert into red_ferroviaria.segmentos_de_capa (linea, ramal, capa, km_desde, km_hasta, valor, cambio_id, vigente_desde)
    values ('belgrano', 'c3', 'clase', 0, 100, ${JSON.stringify({ recibida: "II", actual: "II", exigida: "III" })}::jsonb,
            ${rows[0]?.id}::bigint, '2026-01-01')`.execute(base.db);
}

beforeAll(async () => {
  [base, s3] = await Promise.all([baseMigrada(), levantarS3DePrueba()]);
  bucket = `crm-t1-440-${randomUUID().slice(0, 8)}`;
  const { armada, configuracion } = await armar(EMPRESA);
  app = armada;
  // Paso del despliegue, no del arranque.
  await crearAlmacen(configuracion.archivos).prepararBucket();
  deLaOtraEmpresa = (await armar(OTRA_EMPRESA)).armada;

  for (const { linea, listado } of LINEAS) {
    await crear(ANA, `${CARGA}/lineas`, { codigo: linea, nombre: linea });
    await crear(
      ANA,
      `${CARGA}/listados-de-ramales`,
      importacion(linea, "ramales", [
        "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
        `21;1;${listado};Cabecera – Punta;0,000;100,000;100,000;;;en operación`,
      ]),
    );
  }
  await crear(
    ANA,
    `${CARGA}/pasos-a-nivel`,
    importacion("belgrano", "pasos", [
      "pagina;fila;ramal;km;denominacion;provincia;tipo;caracter;proteccion;zona_urbana;p1;p3",
      "40;1;C3;40,500;Ruta Nacional 34;Salta;Vehicular;Público;;;;",
      "40;2;C3;41,500;;Salta;Vehicular;Público;;;;",
    ]),
  );
  await crear(
    ANA,
    `${CARGA}/obras-de-arte`,
    importacion("belgrano", "obras", [
      "pagina;fila;ramal;km;tipo;tablero;longitud;luz;material;provincia;estado_tramo;estado_pilares;estado_alas;estado_general;observaciones",
      "30;1;C3;50,300;Puente metálico;Abierto;;20,00;Acero;Salta;B;B;B;B;",
    ]),
  );
  await cargarCapa();
}, 120_000);

afterAll(async () => {
  for (const abierta of abiertas) await abierta.app.close();
  await Promise.all([base?.cerrar(), s3?.detener()]);
});

describe("el Acta de TdP de la red contra el inventario inicial de bienes, con la aplicación armada (T1-440)", () => {
  // Un inventario se congela una sola vez por línea, así que los tests siguen un orden: primero San Martín y Belgrano
  // chocan con la de bienes y después se congelan con la misma; Urquiza queda sin congelar hasta el último.
  /** El acta con que se congela bienes en cada línea, distinta de la que `actaDe` da por omisión. */
  const deBienes: Record<string, { fechaDelActa: string; referenciaDelActa: string }> = {
    "san-martin": { fechaDelActa: "2026-06-14", referenciaDelActa: referencia("san-martin") },
    belgrano: { fechaDelActa: FECHA, referenciaDelActa: "Acta de TdP belgrano N.º 2" },
  };

  const inventariosDeBienes: Record<string, string> = {};

  it.each([
    ["otra fecha", "san-martin"],
    ["otra referencia", "belgrano"],
  ])(
    "REQ-RED-022: si bienes se congeló con %s, confirmar el acta de %s responde 409 y no congela nada",
    async (_caso, linea) => {
      const { actaId } = await crear(ANA, ACTAS, actaDe(linea));
      expect((await acta(actaId)).seCongela.actaDeBienes).toBe("sin-congelar");

      inventariosDeBienes[linea] = await congelarBienes(linea, deBienes[linea]);
      expect((await acta(actaId)).seCongela.actaDeBienes).toBe("no-coincide");
      const respuesta = await confirmar(BETO, actaId);
      expect(respuesta.statusCode, respuesta.body).toBe(409);
      expect(respuesta.json().codigo).toBe("acta-distinta-de-la-de-bienes");
      expect(await congelado(linea)).toEqual(NADA);
      expect(await acta(actaId)).toMatchObject({ estado: "pendiente", inventarioId: null });
      // La carga inicial sigue abierta: nada se cerró.
      await crear(ANA, `${CARGA}/ramales`, { id: `${linea}-sigue`, linea, nombre: "Ramal que todavía entra" });
      await descartar(actaId);
    },
  );

  it("REQ-RED-022: entra un PDF del tamaño máximo de archivo de la API y uno más grande responde 413", async () => {
    const grande = await pedir(ANA, "POST", ACTAS, actaDe("urquiza", { archivo: pdf(TAMANO_MAXIMO + 1) }));
    expect(grande.statusCode, grande.body).toBe(413);
    const { actaId, pdf: guardado } = await crear(ANA, ACTAS, actaDe("urquiza", { archivo: pdf(TAMANO_MAXIMO) }));
    expect(guardado.tamano).toBe(TAMANO_MAXIMO);
    await descartar(actaId);
  });

  it("REQ-RED-022: con el almacén caído responde 502 como la carga del acta de bienes, y no registra ni congela nada", async () => {
    const { actaId } = await crear(ANA, ACTAS, actaDe("urquiza"));
    // Nadie escucha en el puerto 1.
    const { armada: sinAlmacen } = await armar(EMPRESA, "http://127.0.0.1:1");
    const confirmacion = await confirmar(BETO, actaId, sinAlmacen);
    expect(confirmacion.statusCode, confirmacion.body).toBe(502);
    expect(await congelado("urquiza")).toEqual(NADA);
    await descartar(actaId);

    const registro = await pedir(ANA, "POST", ACTAS, actaDe("urquiza"), sinAlmacen);
    const cargaDeBienes = await pedir(
      ANA,
      "POST",
      `${INVENTARIOS_DE_BIENES}/${inventariosDeBienes.belgrano}/acta`,
      {
        archivo: pdf(),
        constancias: ["concesionario", "concedente", "bcyl"].map((parte) => ({
          parte,
          representante: `Firmante del ${parte}`,
          cargo: "Apoderado",
          fecha: FECHA,
        })),
      },
      sinAlmacen,
    );
    for (const respuesta of [registro, cargaDeBienes]) {
      expect(respuesta.statusCode, respuesta.body).toBe(502);
      expect(respuesta.json().codigo).toBe("archivo-no-subido");
    }
    const pendientes = await pedir(ANA, "GET", `${ACTAS}?linea=urquiza&estado=pendiente`);
    expect(pendientes.json().actas).toEqual([]);
  });

  it("REQ-RED-022: con la misma acta en bienes, de dos confirmaciones a la vez una sola congela, con las capas, los pasos y las obras", async () => {
    const { actaId, huellaDelInventario } = await crear(ANA, ACTAS, actaDe("belgrano", deBienes.belgrano));
    const { seCongela } = await acta(actaId);
    const cantidades = { tramo: 1, "segmento-de-capa": 1, "paso-a-nivel": 2, "obra-de-arte": 1 };
    expect(seCongela).toMatchObject({ cantidades, cambioLaRed: false, actaDeBienes: "coincide" });

    const respuestas = await Promise.all([confirmar(BETO, actaId), confirmar(CARLA, actaId)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const { inventarios, auditorias, eventos } = await congelado("belgrano");
    expect({ auditorias, eventos }).toEqual({ auditorias: 1, eventos: 1 });
    expect(inventarios).toHaveLength(1);
    expect(inventarios[0]).toMatchObject({
      fecha: deBienes.belgrano?.fechaDelActa,
      acta: deBienes.belgrano?.referenciaDelActa,
      huella: huellaDelInventario,
    });
    const elementos = inventarios[0]?.contenido.elementos ?? [];
    for (const [tipo, cuantos] of Object.entries(cantidades)) {
      expect(
        elementos.filter((e) => e.tipo === tipo),
        tipo,
      ).toHaveLength(cuantos);
    }
    expect(elementos.find((e) => e.tipo === "segmento-de-capa")?.atributos).toMatchObject({
      capa: "clase",
      clase: { recibida: "II", exigida: "III" },
    });
    expect(await acta(actaId)).toMatchObject({ estado: "confirmada", inventarioId: inventarios[0]?.id });

    // Lo congelado no cambia con lo que se corrige después, la carga queda cerrada y no se congela otra vez.
    const paso = elementos.find((e) => e.tipo === "paso-a-nivel");
    await crear(ANA, "/red/correcciones/pasos-a-nivel", {
      pasoANivelId: paso?.id,
      proteccion: "barrera-manual",
      vigenteDesde: "2026-05-01",
      motivo: "Mal cargado",
    });
    const cargaTardia = await pedir(ANA, "POST", `${CARGA}/ramales`, {
      id: "c-tarde",
      linea: "belgrano",
      nombre: "Ramal que llega tarde",
    });
    expect(cargaTardia.statusCode, cargaTardia.body).toBe(409);
    expect(cargaTardia.json().codigo).toBe("carga-inicial-cerrada");
    expect((await confirmar(CARLA, actaId)).statusCode).toBe(409);
    expect((await pedir(ANA, "POST", ACTAS, actaDe("belgrano", deBienes.belgrano))).statusCode).toBe(409);
    expect(await congelado("belgrano")).toEqual({ inventarios, auditorias, eventos });
  });

  it("REQ-RED-022: si no se puede leer el acta de bienes, la confirmación falla y no congela; cuando se puede, congela", async () => {
    const { actaId } = await crear(ANA, ACTAS, actaDe("san-martin", deBienes["san-martin"]));
    await base.pool.query("revoke select on bienes.inventarios_iniciales from crm_app");
    try {
      const respuesta = await confirmar(BETO, actaId);
      expect(respuesta.statusCode, respuesta.body).toBe(500);
    } finally {
      await base.pool.query("grant select on bienes.inventarios_iniciales to crm_app");
    }
    expect(await congelado("san-martin")).toEqual(NADA);
    expect(await acta(actaId)).toMatchObject({ estado: "pendiente", seCongela: { actaDeBienes: "coincide" } });

    const respuesta = await confirmar(BETO, actaId);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect((await congelado("san-martin")).inventarios).toMatchObject([
      { fecha: deBienes["san-martin"]?.fechaDelActa, autor: "usuario:u-beto" },
    ]);
  });

  it("REQ-RED-022: el acta de otra línea o de otra empresa en bienes no cuenta: sin la propia congelada, confirma", async () => {
    // Belgrano ya tiene la suya, distinta. La otra empresa congela Urquiza, la misma línea, con otra acta.
    const { inventarios: deBelgrano } = await congelado("belgrano");
    expect(deBelgrano).toHaveLength(1);
    const ajena = { fechaDelActa: "2026-06-10", referenciaDelActa: "Acta de otra concesión" };
    await congelarBienes("urquiza", ajena, DE_LA_OTRA, deLaOtraEmpresa);

    const { actaId } = await crear(ANA, ACTAS, actaDe("urquiza"));
    expect((await acta(actaId)).seCongela.actaDeBienes).toBe("sin-congelar");
    const respuesta = await confirmar(BETO, actaId);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect((await congelado("urquiza")).inventarios).toMatchObject([{ fecha: FECHA, acta: referencia("urquiza") }]);
    expect((await congelado("belgrano")).inventarios).toEqual(deBelgrano);
  });
});
