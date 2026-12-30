// Escenario de los tests de la exportación completa (T1-509): el informe conjunto y el inventario inicial de tres líneas,
// cargados por las rutas de bienes con la credencial `crm_app`, como en producción (ADR 0006 y 0011), con un valor único y
// reconocible en cada campo que nombra a una persona. La red ferroviaria es un puerto en memoria (ADR 0009 §2).
//
// Lo de antes de T1-564 (un pedido o un inventario sin el valor al azar) no se puede cargar por ninguna ruta: se carga por
// ellas y la dueña de la base le saca el valor, sin los triggers. Lo mismo con un contenido de otra forma.
import { createHash, randomBytes } from "node:crypto";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { crearPluginDeBienes } from "@crm/bienes/http";
import { type Kysely, sql } from "@crm/db";
import { crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio, nuevoId, relojFijo } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import Fastify from "fastify";
import { EMPRESA, type EntornoDeExportacion } from "./pruebas.test-utils.ts";
import { palabra } from "./sucesosPorLaApi.test-utils.ts";

type Dependencias = Parameters<typeof crearPluginDeBienes>[0];
type Objeto = Record<string, unknown>;

const RAMALES = { belgrano: "c3", urquiza: "u1", "san-martin": "sm1" } as const;
export type Linea = keyof typeof RAMALES;

const PIDE: Usuario = {
  id: "u-exportacion-bienes",
  nombre: "Concesionario",
  empresa: EMPRESA,
  roles: ["concesionario", "datos_reservados"],
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};
const CONFIRMA: Usuario = { ...PIDE, id: "u-exportacion-bienes-confirma" };

const consultasDeRed = {
  tramo: async (_: unknown, { ramal, km, fecha }: { ramal: string; km: number; fecha: string }) => ({
    ramal,
    km,
    fecha,
    dentro: true,
    tramo: {
      tramoId: `trm-${ramal}`,
      versionId: `trm-${ramal}-v1`,
      linea: Object.entries(RAMALES).find(([, r]) => r === ramal)?.[0] ?? "",
      ramal,
      kmDesde: 0,
      kmHasta: 600,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 1, fila: 1 },
      vigenteDesde: "2027-01-01",
      vigenteHasta: null,
    },
  }),
  jurisdiccion: async () => null,
} as unknown as Dependencias["consultasDeRed"];

/** El JSON con las claves ordenadas y su SHA-256: la huella del ADR 0017, calculada como lo haría quien recibe. */
export function huellaDelContenido(contenido: unknown): string {
  const ordenado = (valor: unknown): unknown => {
    if (Array.isArray(valor)) return valor.map(ordenado);
    if (typeof valor !== "object" || valor === null) return valor;
    return Object.fromEntries(
      Object.entries(valor)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([clave, v]) => [clave, ordenado(v)]),
    );
  };
  return createHash("sha256")
    .update(JSON.stringify(ordenado(contenido)))
    .digest("hex");
}

export type LineaCargada = { informeId: string; inventarioId: string; pedidoId: string };

export type BienesCargados = {
  /**
   * - `belgrano`: todo con el valor al azar.
   * - `urquiza`: el inventario se congeló sin él y en un solo paso, sin pedido, como antes de T1-478.
   * - `san-martin`: el inventario lo lleva, pero antes hubo un pedido sin él, que se retiró.
   */
  lineas: Record<Linea, LineaCargada>;
  /** Un informe de otra empresa con claves que la exportación no conoce y con otros tipos en las que conoce. */
  informeRaro: string;
  /** Un informe al que nadie le pidió el congelamiento. */
  informeSinPedido: string;
  /** Por campo del contenido, los valores que nombran a personas. */
  porCampo: Map<string, string[]>;
  /** Otros textos reservados que no están en el contenido: el ocupante, los motivos y lo que se corrigió. */
  otros: string[];
  /** Los valores al azar de los pedidos que los tienen, también el de uno rechazado. */
  sales: string[];
  /** Los esquemas de respuesta de las dos rutas que devuelven un contenido. */
  esquemas: { informe: Objeto; inventario: Objeto };
};

export async function cargarBienes({ base, s3 }: EntornoDeExportacion): Promise<BienesCargados> {
  await base.db.transaction().execute(async (trx) => {
    for (const [linea, ramal] of Object.entries(RAMALES)) {
      await darDeAltaLinea(trx, { codigo: linea, nombre: linea });
      await darDeAltaRamal(trx, { id: ramal, linea, nombre: ramal });
    }
  });
  const almacen = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: `crm-bienes-${randomBytes(4).toString("hex")}`,
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await almacen.prepararBucket();
  const emisor = await crearEmisorDePrueba();
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    // Un pedido mal armado en el escenario o un error del código: que se vea la causa.
    if (!(error instanceof ErrorDeDominio)) console.error(request.method, request.url, error);
    const problema = aProblema(error, { instance: request.url });
    reply.status(problema.status).send(problema);
  });
  const respuestas = new Map<string, Objeto>();
  app.addHook("onRoute", ({ method, url, schema }) => {
    const respuesta = (schema?.response as Objeto | undefined)?.[200];
    if (method === "GET" && respuesta) respuestas.set(url, respuesta as Objeto);
  });
  await app.register(identidad, {
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: EMPRESA,
    }),
    auditarConsulta: async () => {},
  });
  await app.register(
    crearPluginDeBienes({
      db: base.dbApp as unknown as Dependencias["db"],
      consultasDeRed,
      actaDeLaRed: async () => null,
      almacen,
      reloj: relojFijo(new Date("2027-03-12T12:00:00-03:00")),
    }),
  );
  await app.ready();
  const esquemaDe = (url: string) => {
    const { properties } = (respuestas.get(url) ?? {}) as { properties?: { contenido?: Objeto } };
    if (!properties?.contenido) throw new Error(`${url} no declara el contenido`);
    return properties.contenido;
  };

  const pedir = async (method: "POST" | "PATCH", url: string, cuerpo?: object, quien = PIDE) => {
    const respuesta = await app.inject({
      method,
      url: `/bienes/${url}`,
      headers: { authorization: `Bearer ${await emisor.tokenDe(quien)}` },
      ...(cuerpo ? { payload: cuerpo } : {}),
    });
    if (respuesta.statusCode >= 300) throw new Error(`${method} ${url}: ${respuesta.statusCode} ${respuesta.body}`);
    return respuesta.json();
  };
  const crear = (url: string, cuerpo?: object, quien?: Usuario) => pedir("POST", url, cuerpo, quien);

  const porCampo = new Map<string, string[]>();
  const personal = (campo: string) => {
    const valor = palabra();
    porCampo.set(campo, [...(porCampo.get(campo) ?? []), valor]);
    return `Señor ${valor}, según consta`;
  };
  const otros: string[] = [];
  const otro = () => {
    const valor = palabra();
    otros.push(valor);
    return `Señora ${valor}, según consta`;
  };

  /** Dos bienes, uno con cada campo cargado y otro con lo mínimo, y el informe conjunto cerrado. */
  async function informeDe(linea: Linea): Promise<string> {
    const ramal = RAMALES[linea];
    const alta = { clase: "transferido", linea, ramal, tipo: "inmueble" };
    const bien = await crear("inventario", {
      ...alta,
      descripcion: `Terreno de ${linea}`,
      km: 20.25,
      estado: "bueno",
    });
    const relevamiento = await crear("relevamientos", {
      bienId: bien.id,
      existencia: "verificada",
      estadoFisico: "Alambrado caído",
      estadoJuridico: personal("bienes[].relevamiento.estadoJuridico"),
      contratosYGravamenes: [
        {
          tipo: "contrato",
          descripcion: personal("bienes[].relevamiento.contratosYGravamenes[].descripcion"),
          referencia: personal("bienes[].relevamiento.contratosYGravamenes[].referencia"),
        },
        {
          tipo: "gravamen",
          descripcion: personal("bienes[].relevamiento.contratosYGravamenes[].descripcion"),
          referencia: null,
        },
      ],
      fecha: "2027-03-05",
      responsable: otro(),
    });
    await pedir("PATCH", `relevamientos/${relevamiento.id}`, {
      version: relevamiento.version,
      responsable: personal("bienes[].relevamiento.responsable"),
    });
    await crear("observaciones", {
      bienId: bien.id,
      texto: "El alambrado no está en 40 m",
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
      pideDesafectacion: true,
      fotos: [
        {
          tipo: "image/jpeg",
          contenido: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(32)]).toString("base64"),
          nombre: `${personal("bienes[].observaciones[].fotos[].nombre")}.jpg`,
          autor: personal("bienes[].observaciones[].fotos[].autor"),
          capturadaEn: "2027-03-09T10:30:00-03:00",
        },
      ],
    });
    await crear("ocupaciones", {
      bienId: bien.id,
      zona: {
        poligono: [
          { lat: -26.8, lon: -65.2 },
          { lat: -26.81, lon: -65.2 },
          { lat: -26.81, lon: -65.21 },
        ],
        tramo: { ramal, kmDesde: 20, kmHasta: 20.5 },
      },
      caracter: "otra",
      detalle: personal("bienes[].ocupaciones[].detalle"),
      desde: "2020-01-01",
      liberadaEl: "2027-03-01",
      ocupante: otro(),
    });
    const minimo = await crear("inventario", { ...alta, descripcion: "Galpón", km: 21 });
    await crear("relevamientos", {
      bienId: minimo.id,
      existencia: "faltante",
      fecha: "2027-03-05",
      responsable: personal("bienes[].relevamiento.responsable"),
    });
    return (await crear("informes-conjuntos", { linea, motivo: otro() })).id;
  }

  const acta = (linea: Linea) => ({ linea, fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" });
  const pedirCongelar = async (linea: Linea): Promise<string> =>
    (await crear("pedidos-de-congelamiento", acta(linea))).id;
  async function congelar(linea: Linea, informeId: string): Promise<LineaCargada> {
    const pedidoId = await pedirCongelar(linea);
    const { inventarioId } = await crear(`pedidos-de-congelamiento/${pedidoId}/confirmacion`, undefined, CONFIRMA);
    return { informeId, pedidoId, inventarioId };
  }

  /** Corre como la dueña de la base y sin los triggers, que no dejan cambiar nada de esto. */
  const sinTriggers = (hacer: (trx: Kysely<unknown>) => Promise<unknown>) =>
    base.db.transaction().execute(async (trx) => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await hacer(trx as unknown as Kysely<unknown>);
    });
  /** Deja el pedido como antes de T1-564: sin el valor y con la huella del contenido que no lo lleva. */
  const pedidoDeAntes = (pedidoId: string, huella: string) =>
    sinTriggers((trx) =>
      sql`update bienes.pedidos_de_congelamiento set sal = null, huella = ${huella} where id = ${pedidoId}`.execute(
        trx,
      ),
    );
  const contenidoSinSal = async (inventarioId: string) => {
    const { rows } = await sql<{ contenido: Objeto }>`
      select contenido - 'sal' as contenido from bienes.inventarios_iniciales where id = ${inventarioId}`.execute(
      base.db,
    );
    return rows[0]?.contenido ?? {};
  };

  try {
    const informeDeBelgrano = await informeDe("belgrano");
    const rechazado = await pedirCongelar("belgrano");
    await crear(`pedidos-de-congelamiento/${rechazado}/rechazo`, { motivo: otro() }, CONFIRMA);
    const belgrano = await congelar("belgrano", informeDeBelgrano);

    const urquiza = await congelar("urquiza", await informeDe("urquiza"));
    const deUrquiza = await contenidoSinSal(urquiza.inventarioId);
    await sinTriggers(async (trx) => {
      // La base exige el pedido solo en las filas nuevas: se saca y se vuelve a poner, igual que quedó en la 0020.
      await sql`alter table bienes.inventarios_iniciales drop constraint congela_con_pedido`.execute(trx);
      await sql`update bienes.inventarios_iniciales
                   set contenido = contenido - 'sal', huella = ${huellaDelContenido(deUrquiza)}, pedido_id = null, pedido_por = null
                 where id = ${urquiza.inventarioId}`.execute(trx);
      await sql`delete from bienes.pedidos_de_congelamiento where id = ${urquiza.pedidoId}`.execute(trx);
      await sql`alter table bienes.inventarios_iniciales
                  add constraint congela_con_pedido check (pedido_id is not null) not valid`.execute(trx);
    });

    const informeDeSanMartin = await informeDe("san-martin");
    const deAntes = await pedirCongelar("san-martin");
    await crear(`pedidos-de-congelamiento/${deAntes}/retiro`, { motivo: otro() });
    const sanMartin = await congelar("san-martin", informeDeSanMartin);
    await pedidoDeAntes(deAntes, huellaDelContenido(await contenidoSinSal(sanMartin.inventarioId)));

    const informeRaro = nuevoId("inc");
    const informeSinPedido = nuevoId("inc");
    const raro = {
      bienes: [
        { bienId: "bie-raro", apoderado: otro(), relevamiento: otro(), ocupaciones: { detalle: otro() } },
        { bienId: { nombre: otro() }, enDiscrepancia: otro(), observaciones: [otro(), { texto: [otro()] }] },
        otro(),
      ],
      firmantes: [otro()],
      nulo: null,
    };
    const deOtraEmpresa = { bienes: [{ bienId: "bie-otro", relevamiento: { responsable: otro() } }] };
    for (const [id, empresa, contenido] of [
      [informeRaro, "otra-rara", raro],
      [informeSinPedido, "otra-sin-pedido", deOtraEmpresa],
    ] as const) {
      await sql`
        insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por, cerrado_en)
        values (${id}, ${empresa}, 'belgrano', ${JSON.stringify(contenido)}, 1, 0, 'usuario:prueba', now())`.execute(
        base.db,
      );
    }

    const { rows } = await sql<{ sal: string }>`
      select sal from bienes.pedidos_de_congelamiento where sal is not null`.execute(base.db);
    return {
      lineas: { belgrano, urquiza, "san-martin": sanMartin },
      informeRaro,
      informeSinPedido,
      porCampo,
      otros,
      sales: rows.map((r) => r.sal),
      esquemas: {
        informe: esquemaDe("/bienes/informes-conjuntos/:id"),
        inventario: esquemaDe("/bienes/inventarios-iniciales/:id"),
      },
    };
  } finally {
    await app.close();
  }
}
