// El tamaño máximo de una foto en las altas de ambiente que el teléfono carga sin conexión, con la aplicación armada
// (T1-677; REQ-PLA-003; Ley 25.326, art. 9). La app se arma como en el arranque (`crearApp` + `componerModulos`) y
// atiende como `crm_app`, contra una base efímera y un S3 reales. El almacén no deja borrar, así que con una foto que
// pasa del máximo no se sube ninguna. El bucket es propio de la corrida y se lista entero. Las reglas del envío se
// prueban en `modulos/ambiente/src/http/enviosRepetidos.test.ts`: acá, que la API le pase el máximo del almacén.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { sql } from "@crm/db";
import type { BaseDePrueba } from "@crm/db/pruebas";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { darDeAltaLinea, darDeAltaRamal, registrarEje, registrarPuntoFijo } from "@crm/red";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";

const MEBIBYTE = 1024 * 1024;
/** El día de la foto y del relevamiento. La app usa el reloj del sistema: tiene que ser un día pasado. */
const DIA = "2026-06-15";
const VIGENTE_DESDE = "2026-01-01";

let base: BaseDePrueba;
let s3: S3DePrueba;
let bucket: string;
let app: FastifyInstance;
let token: string;
let semilla = 0;

/** Una foto PNG distinta en cada llamada, de `bytes` bytes. La captura la da el teléfono: el PNG no trae EXIF. */
function foto(bytes = 64) {
  const contenido = Buffer.alloc(bytes);
  contenido.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  contenido.writeUInt32BE(++semilla, 8);
  return {
    tipo: "image/png",
    contenido: contenido.toString("base64"),
    dispositivo: { tomadaEn: `${DIA}T10:30:00-03:00`, posicion: { lat: -26.75, lon: -65.2 } },
  };
}

const comun = { linea: "belgrano", ramal: "c3", descripcion: "Residuos junto a la vía", relevadoEl: DIA };
const ALTAS = [
  { que: "un punto", ruta: "/ambiente/linea-de-base/puntos", cuerpo: { ...comun, km: 5.25 } },
  {
    que: "un pasivo",
    ruta: "/ambiente/linea-de-base/pasivos",
    cuerpo: { ...comun, kmInicio: 2, kmFin: 2.4, tipo: "basural", extensionEstimadaM: 400 },
  },
];

/** Como lo manda la cola del teléfono: con su `Idempotency-Key`. */
const enviar = (ruta: string, cuerpo: object) =>
  app.inject({
    method: "POST",
    url: ruta,
    headers: { authorization: `Bearer ${token}`, "idempotency-key": randomUUID() },
    payload: cuerpo,
  });

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const firmarCon = (clave: string | Buffer, texto: string) => createHmac("sha256", clave).update(texto).digest();

/**
 * Las claves de todas las versiones del bucket (ListObjectVersions firmado a mano, AWS Signature V4): el puerto del
 * almacén no lista, y el SDK de S3 no es una dependencia de la API. Falla si no entra en una página, para no contar de
 * menos.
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

/** Lo que hay en el almacén y lo que anotó ambiente. */
async function loQueHay() {
  const { rows } = await sql<{ registros: number; envios: number; cargas: number }>`
    select (select count(*)::int from ambiente.puntos_linea_base)
             + (select count(*)::int from ambiente.pasivos_linea_base) as registros,
           (select count(*)::int from ambiente.envios_con_archivos) as envios,
           (select count(*)::int from ambiente.cargas_de_archivos) as cargas`.execute(base.db);
  return { ...rows[0], objetos: await clavesEnElAlmacen() };
}

beforeAll(async () => {
  [base, s3] = await Promise.all([baseMigrada(), levantarS3DePrueba()]);
  bucket = `crm-t1-677-${randomUUID().slice(0, 8)}`;
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
    // Un eje recto de unos 11 km hacia el norte.
    const sur: [number, number] = [-65.2, -26.8];
    const norte: [number, number] = [-65.2, -26.7];
    await registrarEje(trx, { ramal: "c3", vertices: [sur, norte], vigenteDesde: VIGENTE_DESDE });
    for (const [km, [lon, lat]] of [
      [0, sur],
      [11, norte],
    ] as const) {
      await registrarPuntoFijo(trx, {
        ramal: "c3",
        km,
        ubicacion: { wgs84: { lon, lat } },
        vigenteDesde: VIGENTE_DESDE,
      });
    }
  });
  const configuracion = leerConfiguracionDeLosModulos({
    ARCHIVOS_S3_ENDPOINT: s3.endpoint,
    ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
    ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
    ARCHIVOS_S3_BUCKET: bucket,
    ARCHIVOS_RETENCION_DIAS: "1",
    ARCHIVOS_TAMANO_MAXIMO_MB: "1",
  });
  const { verificar, emisor } = await identidadDePrueba();
  token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
  app = crearApp({ db: base.dbApp, verificar, modulos: componerModulos({ pool: base.poolApp, configuracion }) });
  await app.ready();
  // Paso del despliegue, no del arranque.
  await crearAlmacen(configuracion.archivos).prepararBucket();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await Promise.all([base?.cerrar(), s3?.detener()]);
});

describe.each(ALTAS)("$que con una foto que pasa del tamaño máximo de la API (T1-677)", ({ ruta, cuerpo }) => {
  it("REQ-PLA-003: con una foto chica y otra demasiado grande responde 413, sin ningún archivo en el almacén", async () => {
    const antes = await loQueHay();
    const respuesta = await enviar(ruta, { ...cuerpo, fotos: [foto(), foto(MEBIBYTE + 1)] });
    // La cola del teléfono muestra `detail` junto al registro, y un 413 no detiene lo que sigue.
    expect(respuesta.statusCode, respuesta.body).toBe(413);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
    expect(respuesta.json()).toMatchObject({
      codigo: "archivo-demasiado-grande",
      title: "El archivo supera el tamaño máximo",
      detail: `Pesa ${MEBIBYTE + 1} bytes; el máximo es ${MEBIBYTE}`,
    });
    expect(await loQueHay()).toEqual(antes);
  });

  it("REQ-PLA-003: con una foto chica y otra del tamaño máximo justo se guarda, y quedan las dos en el almacén", async () => {
    const antes = await loQueHay();
    const respuesta = await enviar(ruta, { ...cuerpo, fotos: [foto(), foto(MEBIBYTE)] });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const despues = await loQueHay();
    expect(despues.registros).toBe((antes.registros ?? 0) + 1);
    const nuevas = despues.objetos.filter((k) => !antes.objetos.includes(k));
    const suyas = respuesta.json().fotos.map((f: { clave: string }) => f.clave);
    expect(nuevas).toEqual(suyas.sort());
    expect(nuevas).toHaveLength(2);
  });
});
