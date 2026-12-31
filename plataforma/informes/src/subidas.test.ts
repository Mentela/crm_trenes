// La clave de un PDF se anota antes de subirlo (T1-666; REQ-PLA-003; contrato 24). El almacén no deja borrar (ADR 0002): si
// el registro falla después de subir, tiene que quedar algo que nombre al archivo. Con la conexión de crm_app, PostgreSQL y el
// almacén reales, y la cabeza de la auditoría tomada de verdad por otra conexión. El bucket es propio de la corrida, para
// contar todo lo que quedó, lo nombre algo o no.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { type Almacen, configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba } from "@crm/archivos/pruebas";
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AlRegistrarInforme, crearInformes } from "./informes.ts";
import { datosDeEjemplo } from "./plantillas/parte-diario.ejemplo.ts";
import { parteDiarioV1 } from "./plantillas/parte-diario.ts";
import { crearRegistroDePlantillas, definirPlantilla } from "./plantillas.ts";
import type { TablasDeInformes } from "./tablas.ts";

const bucket = `crm-pruebas-informes-subidas-${randomUUID().slice(0, 8)}`;
const s3 = await levantarS3DePrueba();
afterAll(() => s3.detener());
const almacen = crearAlmacen(
  configuracionDesdeEntorno({
    ARCHIVOS_S3_ENDPOINT: s3.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: bucket,
    ARCHIVOS_RETENCION_DIAS: "1",
  }),
);

const reloj = relojFijo("2027-03-02T03:10:00.000Z");
const corte = new Date("2027-03-02T02:59:59.000Z");
/** La huella fija de estos datos y este corte (plantillas/parte-diario.test.ts): un PDF ya emitido la sigue dando. */
const HUELLA_DE_LA_VERSION_1 = "1588ebef4e4c75eb98601862b9cfe20dc883a6e79c1a54b189d29cd8e0b91675";
let base: BaseDePrueba<TablasDeInformes>;
let empresaSeq = 0;
const nuevaEmpresa = () => `emp_subidas_${++empresaSeq}`;

beforeAll(async () => {
  base = await crearBaseDePrueba<TablasDeInformes>();
  await base.migrar(
    ["auditoria", "informes"].map((esquema) => ({
      esquema,
      carpeta: path.resolve(import.meta.dirname, "../..", esquema, "db/migraciones"),
    })),
  );
  await almacen.prepararBucket();
});

afterAll(() => base?.cerrar());

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const firmarCon = (clave: string | Buffer, texto: string) => createHmac("sha256", clave).update(texto).digest();

/**
 * Las claves de todas las versiones del bucket (ListObjectVersions firmado a mano, AWS Signature V4): el puerto del almacén no
 * lista, y el SDK de S3 no es una dependencia del paquete. Falla si no entra en una página, para no contar de menos.
 */
async function clavesEnElAlmacen(): Promise<string[]> {
  const url = new URL(`/${bucket}?versions=`, s3.endpoint);
  const hora = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const dia = hora.slice(0, 8);
  const ambito = `${dia}/us-east-1/s3/aws4_request`;
  const vacio = sha256("");
  const encabezados = `host:${url.host}\nx-amz-content-sha256:${vacio}\nx-amz-date:${hora}\n`;
  const firmados = "host;x-amz-content-sha256;x-amz-date";
  const pedido = sha256(["GET", url.pathname, "versions=", encabezados, firmados, vacio].join("\n"));
  const clave = [dia, "us-east-1", "s3", "aws4_request"].reduce<string | Buffer>(
    firmarCon,
    `AWS4${s3.secretAccessKey}`,
  );
  const firma = firmarCon(clave, ["AWS4-HMAC-SHA256", hora, ambito, pedido].join("\n")).toString("hex");
  const respuesta = await fetch(url, {
    headers: {
      "x-amz-date": hora,
      "x-amz-content-sha256": vacio,
      authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${ambito}, SignedHeaders=${firmados}, Signature=${firma}`,
    },
  });
  const xml = await respuesta.text();
  if (!respuesta.ok || !xml.includes("<IsTruncated>false</IsTruncated>")) {
    throw new Error(`No se pudo listar entero el bucket de prueba (${respuesta.status})`);
  }
  return [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map(([, k]) => k ?? "").sort();
}

/** Los objetos que agregó `hacer` al almacén. */
async function objetosNuevos(hacer: () => Promise<unknown>): Promise<string[]> {
  const antes = await clavesEnElAlmacen();
  await hacer();
  return (await clavesEnElAlmacen()).filter((clave) => !antes.includes(clave));
}

/** Otra conexión con la cabeza de la auditoría tomada mientras dura `hacer`: `auditar()` contesta 503 a los 2 s. */
async function conLaAuditoriaOcupada<T>(hacer: () => Promise<T>): Promise<T> {
  const cliente = await base.pool.connect();
  try {
    await cliente.query("begin");
    await cliente.query("select secuencia from auditoria.tomar_cabeza()");
    return await hacer();
  } finally {
    await cliente.query("rollback");
    cliente.release();
  }
}

/** Lo que hace un módulo con el informe recién registrado, como los documentos a la CNRT de sucesos. */
const auditarLaEmision: AlRegistrarInforme = (trx, informe) =>
  auditar(trx, {
    actor: "sistema:prueba",
    accion: "emitir",
    recurso: `pruebas.informe/${informe.id}`,
    despues: { empresa: informe.empresa },
  }).then(() => undefined);

/**
 * Un parte como los de sucesos: los datos llevan la hora en que se leyeron, que sale en el encabezado. Por eso cada intento da
 * otro PDF y otra huella.
 */
const parteConHoraDeEmision = definirPlantilla<{ dia: string; leidoEn: string }>({
  id: "parte-con-hora",
  version: 1,
  validar: (datos) => datos as { dia: string; leidoEn: string },
  componer: ({ dia, leidoEn }) => ({
    titulo: "Parte diario de novedades",
    subtitulos: ["Línea Belgrano"],
    referencias: [`Corresponde a día: ${dia}`, `Fecha de emisión: ${leidoEn}`],
    bloques: [],
  }),
});

type Cambios = { plantilla?: string; linea?: string; corte?: Date; datos?: unknown };
type Opciones = { alRegistrar?: AlRegistrarInforme; almacen?: Almacen };

const emitir = (empresa: string, { alRegistrar, almacen: otro, ...cambios }: Opciones & Cambios = {}) =>
  crearInformes({
    db: base.dbApp,
    almacen: otro ?? almacen,
    plantillas: crearRegistroDePlantillas([parteDiarioV1, parteConHoraDeEmision]),
    reloj,
  }).emitir({
    empresa,
    linea: "belgrano",
    plantilla: "parte-diario",
    corte,
    datos: datosDeEjemplo,
    alRegistrar,
    ...cambios,
  });

/** El parte de un día, leído a una hora. */
const parteDel = (dia: string, leidoEn: string, cambios: Cambios = {}) => ({
  plantilla: "parte-con-hora",
  datos: { dia, leidoEn },
  alRegistrar: auditarLaEmision,
  ...cambios,
});

const OCUPADA = { codigo: "auditoria-ocupada", estado: 503 };

const subidasDe = async (empresa: string) =>
  (
    await sql<Record<string, unknown>>`select * from informes.subidas_de_pdf
      where empresa = ${empresa} order by clave`.execute(base.db)
  ).rows;

/**
 * El PDF que está en una clave anotada, leído del almacén: la fila no lleva su huella ni su tamaño, y quien los necesita hace
 * esto. `leer` recalcula la huella del contenido.
 */
async function pdfEn(clave: unknown) {
  const { version } = (await almacen.consultar(String(clave))) ?? {};
  if (!version) throw new Error(`En el almacén no hay nada con la clave ${clave}`);
  return almacen.leer({ clave: String(clave), version });
}

const huellasDe = async (subidas: Record<string, unknown>[]) =>
  (await Promise.all(subidas.map((s) => pdfEn(s.clave)))).map((pdf) => pdf.huella);

const emitidosDe = (empresa: string) =>
  base.db.selectFrom("informes.emitidos").selectAll().where("empresa", "=", empresa).execute();

const MIGRACION = readFileSync(path.resolve(import.meta.dirname, "../db/migraciones/0004-subidas-de-pdf.sql"), "utf8");
/** La consulta que la migración 0004 deja escrita, tal cual: lo que se anotó y no se usó, y qué informe vale en su lugar. */
const CONSULTA = (/^-- {3}(select [^;]*);/m.exec(MIGRACION)?.[1] ?? "").replace(/^--/gm, "");

const sinUsar = async (empresa: string) =>
  (await sql.raw<{ empresa: string; clave: string; informe_que_vale: string | null }>(CONSULTA).execute(base.db)).rows
    .filter((fila) => fila.empresa === empresa)
    .map(({ clave, informe_que_vale }) => ({ clave, informe_que_vale }))
    .sort((a, b) => (a.clave < b.clave ? -1 : 1));

describe("la clave de un PDF se anota antes de subirlo", () => {
  it("REQ-PLA-003: con la auditoría ocupada no se emite nada y el PDF que quedó en el almacén está anotado", async () => {
    const empresa = nuevaEmpresa();

    const objetos = await objetosNuevos(() =>
      conLaAuditoriaOcupada(() =>
        expect(emitir(empresa, { alRegistrar: auditarLaEmision })).rejects.toMatchObject(OCUPADA),
      ),
    );

    expect(objetos).toHaveLength(1);
    expect(await emitidosDe(empresa)).toEqual([]);
    const subidas = await subidasDe(empresa);
    expect(subidas).toEqual([
      {
        id: expect.stringMatching(/^inf_[0-9a-f-]{36}$/),
        empresa,
        linea: "belgrano",
        plantilla: "parte-diario",
        version_plantilla: 1,
        corte,
        documento: "Día: lunes 1 de marzo de 2027",
        clave: objetos[0],
        anotada_en: reloj.ahora(),
      },
    ]);
    expect(await huellasDe(subidas)).toEqual([HUELLA_DE_LA_VERSION_1]);
    expect(await sinUsar(empresa)).toEqual([{ clave: objetos[0], informe_que_vale: null }]);
  });

  it("REQ-PLA-003: repetir una emisión que falló dos veces deja un solo informe, y de cada PDF descartado consta cuál vale en su lugar", async () => {
    const empresa = nuevaEmpresa();
    let emitido: Awaited<ReturnType<typeof emitir>> | undefined;

    const objetos = await objetosNuevos(async () => {
      await conLaAuditoriaOcupada(async () => {
        for (let i = 0; i < 2; i++) {
          await expect(emitir(empresa, { alRegistrar: auditarLaEmision })).rejects.toMatchObject(OCUPADA);
        }
      });
      emitido = await emitir(empresa, { alRegistrar: auditarLaEmision });
    });

    expect(emitido).toMatchObject({ nuevo: true, registradoEnTransaccion: true });
    expect((await emitidosDe(empresa)).map((e) => e.id)).toEqual([emitido?.id]);
    // Cada archivo del almacén tiene su fila, y ninguna fila nombra otro.
    expect(objetos).toHaveLength(3);
    const subidas = await subidasDe(empresa);
    expect(subidas.map((s) => s.clave)).toEqual(objetos);
    expect(new Set(await huellasDe(subidas))).toEqual(new Set([emitido?.huella]));
    expect(await sinUsar(empresa)).toEqual(
      objetos
        .filter((clave) => clave !== emitido?.archivo.clave)
        .map((clave) => ({ clave, informe_que_vale: emitido?.id })),
    );
  });

  it("REQ-PLA-003: si el reintento lleva otra hora de emisión, el PDF es otro y consta igual cuál vale en lugar del descartado", async () => {
    const empresa = nuevaEmpresa();
    let emitido: Awaited<ReturnType<typeof emitir>> | undefined;

    const objetos = await objetosNuevos(async () => {
      await conLaAuditoriaOcupada(() =>
        expect(emitir(empresa, parteDel("01/03/2027", "00:10:00"))).rejects.toMatchObject(OCUPADA),
      );
      emitido = await emitir(empresa, parteDel("01/03/2027", "00:10:02"));
    });

    expect(objetos).toHaveLength(2);
    expect(new Set(await huellasDe(await subidasDe(empresa))).size).toBe(2);
    expect(await sinUsar(empresa)).toEqual([
      { clave: objetos.find((clave) => clave !== emitido?.archivo.clave), informe_que_vale: emitido?.id },
    ]);
  });

  it("REQ-PLA-003: el parte de otro día, de otra línea o de otro corte no figura como el que vale en lugar del descartado", async () => {
    const empresa = nuevaEmpresa();
    await conLaAuditoriaOcupada(() =>
      expect(emitir(empresa, parteDel("01/03/2027", "00:10:00"))).rejects.toMatchObject(OCUPADA),
    );
    const [descartado] = await subidasDe(empresa);

    await emitir(empresa, parteDel("28/02/2027", "00:10:02"));
    await emitir(empresa, parteDel("01/03/2027", "00:10:02", { linea: "urquiza" }));
    await emitir(empresa, parteDel("01/03/2027", "00:10:02", { corte: new Date("2027-03-02T03:05:00.000Z") }));
    expect(await sinUsar(empresa)).toEqual([{ clave: descartado?.clave, informe_que_vale: null }]);

    const { id } = await emitir(empresa, parteDel("01/03/2027", "00:10:04"));
    expect(await sinUsar(empresa)).toEqual([{ clave: descartado?.clave, informe_que_vale: id }]);
  });

  it("REQ-PLA-003: una emisión que sale bien da el mismo PDF y la misma huella que antes, un solo archivo y nada sin usar; repetirla no agrega nada", async () => {
    const empresa = nuevaEmpresa();
    let emitido: Awaited<ReturnType<typeof emitir>> | undefined;
    const objetos = await objetosNuevos(async () => {
      emitido = await emitir(empresa, { alRegistrar: auditarLaEmision });
    });

    expect(emitido?.huella).toBe(HUELLA_DE_LA_VERSION_1);
    expect(objetos).toEqual([`informes/parte-diario/v1/${emitido?.id}.pdf`]);
    expect((await almacen.leer(emitido?.archivo as { clave: string; version: string })).huella).toBe(emitido?.huella);
    expect(await subidasDe(empresa)).toEqual([expect.objectContaining({ id: emitido?.id, clave: objetos[0] })]);
    expect(await pdfEn(objetos[0])).toMatchObject({ huella: emitido?.huella, tamano: emitido?.tamano });
    expect(await sinUsar(empresa)).toEqual([]);

    const deMas = await objetosNuevos(async () => {
      expect(await emitir(empresa, { alRegistrar: auditarLaEmision })).toEqual({ ...emitido, nuevo: false });
    });
    expect(deMas).toEqual([]);
    expect(await subidasDe(empresa)).toHaveLength(1);
  });

  it("REQ-PLA-003: dos emisiones iguales a la vez dejan un informe, y el PDF de la que perdió queda anotado como descartado", async () => {
    const empresa = nuevaEmpresa();
    // Las dos suben antes de que ninguna registre: así pierde una de verdad.
    let subidos = 0;
    let soltar = () => {};
    const lasDos = new Promise<void>((listo) => {
      soltar = listo;
    });
    const juntas: Almacen = {
      ...almacen,
      subir: async (archivo) => {
        const guardado = await almacen.subir(archivo);
        if (++subidos === 2) soltar();
        await lasDos;
        return guardado;
      },
    };

    let ids: string[] = [];
    const objetos = await objetosNuevos(async () => {
      const emitidos = await Promise.all([
        emitir(empresa, { alRegistrar: auditarLaEmision, almacen: juntas }),
        emitir(empresa, { alRegistrar: auditarLaEmision, almacen: juntas }),
      ]);
      ids = emitidos.map((e) => e.id);
    });

    expect(new Set(ids).size).toBe(1);
    expect(objetos).toHaveLength(2);
    expect((await subidasDe(empresa)).map((s) => s.clave)).toEqual(objetos);
    expect(await sinUsar(empresa)).toEqual([
      { clave: objetos.find((clave) => !clave.includes(ids[0] ?? "-")), informe_que_vale: ids[0] },
    ]);
  });

  it("REQ-PLA-003: al subir, la anotación ya está confirmada: la ve otra conexión y queda si la subida se corta", async () => {
    const empresa = nuevaEmpresa();
    const corteDelAlmacen = new Error("el almacén no responde");
    let vistas: Record<string, unknown>[] = [];
    let claveSubida = "";
    const cortado: Almacen = {
      ...almacen,
      subir: async ({ clave }) => {
        claveSubida = clave;
        vistas = await subidasDe(empresa);
        throw corteDelAlmacen;
      },
    };

    const objetos = await objetosNuevos(() =>
      expect(emitir(empresa, { almacen: cortado })).rejects.toBe(corteDelAlmacen),
    );

    expect(objetos).toEqual([]);
    expect(vistas).toEqual([expect.objectContaining({ clave: claveSubida })]);
    expect(await subidasDe(empresa)).toEqual(vistas);
    expect(await emitidosDe(empresa)).toEqual([]);
  });

  it("REQ-PLA-003: si no se puede anotar, no se sube nada", async () => {
    const empresa = nuevaEmpresa();
    await sql`revoke insert on informes.subidas_de_pdf from crm_app`.execute(base.db);
    try {
      const objetos = await objetosNuevos(() => expect(emitir(empresa)).rejects.toMatchObject({ code: "42501" }));
      expect(objetos).toEqual([]);
      expect(await emitidosDe(empresa)).toEqual([]);
    } finally {
      await sql`grant insert on informes.subidas_de_pdf to crm_app`.execute(base.db);
    }
  });
});

describe("lo anotado es solo lo que hace falta para encontrar el archivo y saber cuál vale", () => {
  // Ley 25.326, art. 4: el dato, no excesivo para su finalidad. La tabla sale entera en la exportación completa, también en
  // la que no lleva los reservados. El PDF es determinista: con su huella, o su tamaño, se puede probar qué nombre reservado
  // después tenía el descartado. Una columna nueva se agrega acá solo si no permite eso.
  it("REQ-PLA-003, REQ-PLA-011: subidas_de_pdf no tiene la huella, el tamaño ni los datos del PDF: lista cerrada de sus columnas", async () => {
    const { rows } = await sql<{ columna: string }>`select attname::text as columna from pg_attribute
      where attrelid = 'informes.subidas_de_pdf'::regclass and attnum > 0 and not attisdropped
      order by attnum`.execute(base.db);
    expect(rows.map((fila) => fila.columna)).toEqual([
      "id",
      "empresa",
      "linea",
      "plantilla",
      "version_plantilla",
      "corte",
      "documento",
      "clave",
      "anotada_en",
    ]);
  });
});

describe("lo anotado no se cambia ni se borra", () => {
  const SENTENCIAS = [
    ["update", "update informes.subidas_de_pdf set linea = 'mitre'"],
    ["delete", "delete from informes.subidas_de_pdf"],
    ["truncate", "truncate informes.subidas_de_pdf"],
  ] as const;

  it.each(SENTENCIAS)(
    "REQ-PLA-003: %s falla como crm_app por permiso y como dueña por el trigger",
    async (_que, sentencia) => {
      const empresa = nuevaEmpresa();
      await emitir(empresa);
      await expect(base.poolApp.query(sentencia)).rejects.toMatchObject({ code: "42501" });
      await expect(sql.raw(sentencia).execute(base.db)).rejects.toMatchObject({ code: "23001" });
      expect(await subidasDe(empresa)).toHaveLength(1);
    },
  );
});
