// Conciliación de las cargas de evidencia sin evidencia con el almacén (T1-334; REQ-SUC-010; técnico 8.3.4; ADR 0015 y
// 0017) contra PostgreSQL y MinIO reales (ADR 0006). La carga registra la intención antes de subir (T1-129): si la base
// falla después de subir, el archivo queda en el almacén COMPLIANCE sin evidencia que lo nombre. La conciliación lo
// marca huérfano (o la carga fallida, si el archivo no llegó), sin borrar ni pisar nada en el almacén.
import { randomBytes } from "node:crypto";
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { crearDb, crearPool, type Kysely, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import {
  CONCILIAR_CARGAS_DE_EVIDENCIA,
  ConfiguracionInvalida,
  crearTareaDeConciliarCargasDeEvidencia,
} from "../worker.ts";
import {
  ACTOR_DE_LA_CONCILIACION_DE_CARGAS,
  ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS,
  conciliarCargasDeEvidencia,
  type ResultadoDeLaConciliacionDeCargas,
} from "./conciliacionDeCargasDeEvidencia.ts";
import { registrarEvidencia } from "./evidencias.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const desde = (ms: number) => new Date(new Date(HOY).getTime() + ms);

let entorno: Entorno;
const real = () => entorno.almacen as AlmacenS3;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
});

afterAll(() => entorno?.cerrar());

const FIRMA_PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const archivo = () => new Uint8Array(Buffer.concat([FIRMA_PNG, randomBytes(64)]));

/** Las claves que consultó la conciliación y las que fallan al consultar (como un S3 con credenciales vencidas). */
const consultadas: string[] = [];
const fallanAlConsultar = new Set<string>();
/** Lo que hace `consultar` antes de responder (por ejemplo, registrar la evidencia de esa carga). */
let antesDeResponder: ((clave: string) => Promise<void>) | undefined;

const almacenDeLaConciliacion = (): AlmacenS3 => ({
  ...real(),
  async consultar(clave) {
    consultadas.push(clave);
    if (fallanAlConsultar.has(clave)) throw new Error("Las credenciales del S3 vencieron");
    await antesDeResponder?.(clave);
    return real().consultar(clave);
  },
});

/** Una corrida con su reloj `ms` después de `HOY` (por omisión, pasada la antigüedad mínima). */
const conciliar = (
  ms = ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS + MINUTO,
  extra: { log?: { warn: (...a: unknown[]) => void }; db?: Kysely<TablasDeSucesos>; lote?: number } = {},
) =>
  conciliarCargasDeEvidencia({
    db: extra.db ?? entorno.db,
    almacen: almacenDeLaConciliacion(),
    reloj: relojFijo(desde(ms)),
    ...(extra.log ? { log: extra.log } : {}),
    ...(extra.lote ? { lote: extra.lote } : {}),
  });

async function suceso(usuario: Usuario) {
  const alta = await entorno.pedir(usuario, "POST", "/sucesos", {
    linea: "belgrano",
    ramal: "c3",
    km: 210.5,
    horaSuceso: "2027-07-06T10:00:00-03:00",
    horaConocimiento: "2027-07-06T10:10:00-03:00",
    clase: "accidente",
    categoria: "colision",
    subtipo: "zona_via",
    gravedad: "accidente_leve",
    interrumpe: false,
  });
  expect(alta.statusCode, alta.body).toBe(201);
  return alta.json().id as string;
}

type Carga = { id: string; suceso_id: string; clave: string; huella: string };

const cargasDe = (sucesoId: string): Promise<Carga[]> =>
  entorno.db
    .selectFrom("sucesos.cargas_de_evidencia")
    .select(["id", "suceso_id", "clave", "huella"])
    .where("suceso_id", "=", sucesoId)
    .execute();

/** La carga que dejó `intento` en el suceso: la única que no estaba antes. */
async function cargaNueva(sucesoId: string, intento: () => Promise<unknown>): Promise<Carga> {
  const antes = new Set((await cargasDe(sucesoId)).map((c) => c.id));
  await intento();
  const nuevas = (await cargasDe(sucesoId)).filter((c) => !antes.has(c.id));
  expect(nuevas).toHaveLength(1);
  return nuevas[0] as Carga;
}

/**
 * Carga una evidencia con la subida en el modo dado y devuelve su carga: `real`, completa; `caida`, sin llegar al
 * almacén; `cortada`, llega pero la respuesta no vuelve. `iniciadaEn`, la hora de la carga (por omisión, `HOY`).
 */
async function cargarCon(
  usuario: Usuario,
  sucesoId: string,
  modo: "real" | "caida" | "cortada",
  iniciadaEn: Date = new Date(HOY),
): Promise<Carga> {
  const almacen: Almacen = {
    ...real(),
    async subir(entrada) {
      if (modo === "caida") throw new Error("El S3 no responde");
      const guardado = await real().subir(entrada);
      if (modo === "cortada") throw new Error("Se cortó la conexión");
      return guardado;
    },
  };
  return cargaNueva(sucesoId, async () => {
    const intento = registrarEvidencia(
      { ...entorno.dependencias, almacen, reloj: relojFijo(iniciadaEn) },
      usuario,
      sucesoId,
      {
        archivo: { tipo: "image/png", contenido: archivo() },
        capturadaEn: "2027-07-06T10:40:00-03:00",
      },
    );
    if (modo === "real") await intento;
    else await expect(intento).rejects.toThrow();
  });
}

type Marca = {
  carga_id: string;
  estado: string;
  motivo: string;
  version_encontrada: string | null;
  huella_encontrada: string | null;
};

async function marcas(cargaId: string): Promise<Marca[]> {
  return entorno.db
    .selectFrom("sucesos.conciliaciones_de_cargas_de_evidencia")
    .select(["carga_id", "estado", "motivo", "version_encontrada", "huella_encontrada"])
    .where("carga_id", "=", cargaId)
    .execute();
}

async function auditados(cargaId: string) {
  const { rows } = await sql<{ accion: string; actor: string; despues: Record<string, unknown> }>`
    select accion, actor, despues from auditoria.registro where recurso = ${`sucesos.carga-de-evidencia/${cargaId}`}
     order by secuencia`.execute(entorno.db);
  return rows;
}

const todas = (r: ResultadoDeLaConciliacionDeCargas) => [
  ...r.asentadas,
  ...r.huerfanas,
  ...r.fallidas,
  ...r.pendientes,
];

describe("conciliación de las cargas de evidencia sin evidencia (T1-334)", () => {
  it("REQ-SUC-010: la antigüedad mínima pasa lo que puede durar una carga y el actor es el del sistema", () => {
    expect(ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS).toBeGreaterThanOrEqual(HORA);
    expect(ACTOR_DE_LA_CONCILIACION_DE_CARGAS).toBe("sistema:sucesos.conciliar-cargas-de-evidencia");
  });

  it("REQ-SUC-010: una carga cuyo archivo subió y la base falló queda huérfana con la versión y la huella encontradas, y el archivo sigue en el almacén", async () => {
    const usuario = concesionarioDe("emp-con-huerfana");
    const id = await suceso(usuario);
    // Una conexión propia que se cae apenas el archivo llegó al almacén (como el test de T1-129).
    const dbQueSeCae = crearDb<TablasDeSucesos>(crearPool({ url: entorno.base.url, max: 2 }));
    const deps: DependenciasDeSucesos = {
      ...entorno.dependencias,
      db: dbQueSeCae,
      almacen: {
        ...real(),
        async subir(entrada) {
          const guardado = await real().subir(entrada);
          await dbQueSeCae.destroy();
          return guardado;
        },
      },
    };
    const carga = await cargaNueva(id, () =>
      expect(
        registrarEvidencia(deps, usuario, id, {
          archivo: { tipo: "image/png", contenido: archivo() },
          capturadaEn: "2027-07-06T10:40:00-03:00",
        }),
      ).rejects.toThrow(),
    );
    const enElAlmacen = await real().consultar(carga.clave);
    expect(enElAlmacen?.huella).toBe(carga.huella);

    const resultado = await conciliar();
    expect(resultado.huerfanas).toContain(carga.id);
    expect(await marcas(carga.id)).toEqual([
      {
        carga_id: carga.id,
        estado: "huerfana",
        motivo: "sin-evidencia",
        version_encontrada: enElAlmacen?.version,
        huella_encontrada: carga.huella,
      },
    ]);
    // El archivo queda en el almacén como estaba (ADR 0015 y 0017) y la marca queda auditada.
    expect(await real().consultar(carga.clave)).toMatchObject({ version: enElAlmacen?.version, huella: carga.huella });
    expect(await auditados(carga.id)).toMatchObject([
      {
        accion: "marcar-carga-huerfana",
        actor: ACTOR_DE_LA_CONCILIACION_DE_CARGAS,
        despues: {
          carga: { id: carga.id, sucesoId: id, clave: carga.clave, huella: carga.huella },
          estado: "huerfana",
          encontrado: { version: enElAlmacen?.version, huella: carga.huella },
        },
      },
    ]);
    // Una corrida siguiente no la vuelve a tocar.
    consultadas.length = 0;
    const otra = await conciliar(2 * HORA);
    expect(todas(otra)).not.toContain(carga.id);
    expect(consultadas).not.toContain(carga.clave);
  });

  it("REQ-SUC-010: una carga más nueva que la antigüedad mínima no se toca; una con evidencia queda fuera de la lista", async () => {
    const usuario = concesionarioDe("emp-con-nueva");
    const id = await suceso(usuario);
    const completa = await cargarCon(usuario, id, "real");
    const nueva = await cargarCon(usuario, id, "cortada", desde(30 * MINUTO));
    consultadas.length = 0;
    const resultado = await conciliar();
    expect(todas(resultado)).not.toContain(nueva.id);
    expect(todas(resultado)).not.toContain(completa.id);
    expect(consultadas).not.toContain(nueva.clave);
    expect(consultadas).not.toContain(completa.clave);
    expect(await marcas(nueva.id)).toEqual([]);
    expect(await marcas(completa.id)).toEqual([]);
    // Pasada su antigüedad, se concilia.
    const despues = await conciliar(30 * MINUTO + ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS + MINUTO);
    expect(despues.huerfanas).toEqual([nueva.id]);
  });

  it("REQ-SUC-010: una carga sin archivo en el almacén queda fallida", async () => {
    const usuario = concesionarioDe("emp-con-fallida");
    const id = await suceso(usuario);
    const caida = await cargarCon(usuario, id, "caida");
    expect(await real().consultar(caida.clave)).toBeNull();
    const resultado = await conciliar();
    expect(resultado.fallidas).toEqual([caida.id]);
    expect(await marcas(caida.id)).toEqual([
      {
        carga_id: caida.id,
        estado: "fallida",
        motivo: "archivo-ausente",
        version_encontrada: null,
        huella_encontrada: null,
      },
    ]);
    expect(await auditados(caida.id)).toMatchObject([
      { accion: "marcar-carga-fallida", actor: ACTOR_DE_LA_CONCILIACION_DE_CARGAS, despues: { estado: "fallida" } },
    ]);
  });

  it("REQ-SUC-010: si la evidencia aparece mientras se consulta el almacén, la carga queda asentada", async () => {
    const usuario = concesionarioDe("emp-con-asentada");
    const id = await suceso(usuario);
    const cortada = await cargarCon(usuario, id, "cortada");
    const enElAlmacen = await real().consultar(cortada.clave);
    // Como si la transacción de la evidencia se confirmara mientras la conciliación mira el almacén.
    antesDeResponder = async (clave) => {
      if (clave !== cortada.clave) return;
      await entorno.db
        .insertInto("sucesos.evidencias_del_suceso")
        .values({
          id: cortada.id,
          suceso_id: id,
          clave: cortada.clave,
          version_archivo: String(enElAlmacen?.version),
          huella: cortada.huella,
          tipo: "image/png",
          tamano: 72,
          autor: `usuario:${usuario.id}`,
          capturada_en: "2027-07-06T10:40:00-03:00",
          origen_de_captura: "declarada",
          cargada_por: `usuario:${usuario.id}`,
          cargada_en: HOY,
          conservar_hasta: "2087-02-28",
        })
        .execute();
    };
    let resultado: ResultadoDeLaConciliacionDeCargas;
    try {
      resultado = await conciliar();
    } finally {
      antesDeResponder = undefined;
    }
    expect(resultado.asentadas).toEqual([cortada.id]);
    expect(await marcas(cortada.id)).toMatchObject([{ estado: "asentada", motivo: "evidencia-registrada" }]);
    expect(await auditados(cortada.id)).toMatchObject([{ accion: "asentar-carga" }]);
  });

  it("REQ-SUC-010: una evidencia que llega después de que la carga se concilió se rechaza (409): la marca no se contradice", async () => {
    const usuario = concesionarioDe("emp-con-tardia");
    const id = await suceso(usuario);
    let conciliada: ResultadoDeLaConciliacionDeCargas | undefined;
    const almacen: Almacen = {
      ...real(),
      async subir(entrada) {
        const guardado = await real().subir(entrada);
        // La subida tarda más que la antigüedad mínima: la conciliación la encuentra antes de que vuelva.
        conciliada = await conciliar();
        return guardado;
      },
    };
    const carga = await cargaNueva(id, () =>
      expect(
        registrarEvidencia({ ...entorno.dependencias, almacen }, usuario, id, {
          archivo: { tipo: "image/png", contenido: archivo() },
          capturadaEn: "2027-07-06T10:40:00-03:00",
        }),
      ).rejects.toMatchObject({ codigo: "carga-conciliada", estado: 409 }),
    );
    expect(conciliada?.huerfanas).toContain(carga.id);
    expect(await marcas(carga.id)).toMatchObject([{ estado: "huerfana" }]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.evidencias_del_suceso where id = ${carga.id}`.execute(entorno.db);
    expect(rows[0]?.n).toBe(0);
  });

  it("REQ-SUC-010: una subida que llega después de que la conciliación marcó la carga fallida la corrige a huérfana (subida tardía) con su versión y su huella, auditada, y responde 409", async () => {
    const usuario = concesionarioDe("emp-con-tardia-fallida");
    const id = await suceso(usuario);
    let conciliada: ResultadoDeLaConciliacionDeCargas | undefined;
    let guardadoEnElAlmacen: { version: string; huella: string } | undefined;
    const almacen: Almacen = {
      ...real(),
      async subir(entrada) {
        // La subida tarda más que la antigüedad mínima: la conciliación mira el almacén antes de que el PUT confirme.
        conciliada = await conciliar();
        const guardado = await real().subir(entrada);
        guardadoEnElAlmacen = { version: guardado.version, huella: guardado.huella };
        return guardado;
      },
    };
    const carga = await cargaNueva(id, () =>
      expect(
        registrarEvidencia({ ...entorno.dependencias, almacen }, usuario, id, {
          archivo: { tipo: "image/png", contenido: archivo() },
          capturadaEn: "2027-07-06T10:40:00-03:00",
        }),
      ).rejects.toMatchObject({ codigo: "carga-conciliada", estado: 409 }),
    );
    expect(conciliada?.fallidas).toContain(carga.id);
    expect(guardadoEnElAlmacen?.huella).toBe(carga.huella);
    // La marca ya no niega el archivo que quedó en el almacén COMPLIANCE.
    expect(await marcas(carga.id)).toEqual([
      {
        carga_id: carga.id,
        estado: "huerfana",
        motivo: "subida-tardia",
        version_encontrada: guardadoEnElAlmacen?.version,
        huella_encontrada: carga.huella,
      },
    ]);
    expect(await auditados(carga.id)).toMatchObject([
      { accion: "marcar-carga-fallida", actor: ACTOR_DE_LA_CONCILIACION_DE_CARGAS },
      {
        accion: "marcar-carga-huerfana",
        actor: `usuario:${usuario.id}`,
        despues: {
          estado: "huerfana",
          motivo: "subida-tardia",
          encontrado: { version: guardadoEnElAlmacen?.version, huella: carga.huella },
        },
      },
    ]);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.evidencias_del_suceso where id = ${carga.id}`.execute(entorno.db);
    expect(rows[0]?.n).toBe(0);
  });

  it("REQ-SUC-010: una carga bloqueada por la transacción de su evidencia se saltea sin esperarla (skip locked)", async () => {
    const usuario = concesionarioDe("emp-con-bloqueada");
    const id = await suceso(usuario);
    const bloqueada = await cargarCon(usuario, id, "cortada");
    // Como `registrarEvidencia`, que bloquea la carga antes de insertar su evidencia.
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query("select 1 from sucesos.cargas_de_evidencia where id = $1 for update", [bloqueada.id]);
      consultadas.length = 0;
      const resultado = await Promise.race([
        conciliar(),
        new Promise<"esperando">((r) => setTimeout(() => r("esperando"), 5000)),
      ]);
      expect(resultado).not.toBe("esperando");
      expect(todas(resultado as ResultadoDeLaConciliacionDeCargas)).not.toContain(bloqueada.id);
      expect(consultadas).not.toContain(bloqueada.clave);
    } finally {
      await cliente.query("rollback");
      cliente.release();
    }
    expect(await marcas(bloqueada.id)).toEqual([]);
    expect(await auditados(bloqueada.id)).toEqual([]);
  });

  it("REQ-SUC-010: una carga listada que se resuelve antes de tomarla (otra corrida la marcó o llegó su evidencia) no se consulta ni se marca", async () => {
    const usuario = concesionarioDe("emp-con-resuelta");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "cortada", desde(-2 * MINUTO));
    const marcadaPorOtra = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    const conEvidencia = await cargarCon(usuario, id, "cortada");
    const version = (await real().consultar(conEvidencia.clave))?.version;
    // Mientras se consulta la primera, otra corrida marca la segunda y se confirma la evidencia de la tercera.
    antesDeResponder = async (clave) => {
      if (clave !== primera.clave) return;
      await entorno.db
        .insertInto("sucesos.conciliaciones_de_cargas_de_evidencia")
        .values({
          carga_id: marcadaPorOtra.id,
          suceso_id: id,
          estado: "fallida",
          motivo: "archivo-ausente",
          conciliada_en: HOY,
          conservar_hasta: "2087-02-28",
        })
        .execute();
      await entorno.db
        .insertInto("sucesos.evidencias_del_suceso")
        .values({
          id: conEvidencia.id,
          suceso_id: id,
          clave: conEvidencia.clave,
          version_archivo: String(version),
          huella: conEvidencia.huella,
          tipo: "image/png",
          tamano: 72,
          autor: `usuario:${usuario.id}`,
          capturada_en: "2027-07-06T10:40:00-03:00",
          origen_de_captura: "declarada",
          cargada_por: `usuario:${usuario.id}`,
          cargada_en: HOY,
          conservar_hasta: "2087-02-28",
        })
        .execute();
    };
    consultadas.length = 0;
    let resultado: ResultadoDeLaConciliacionDeCargas;
    try {
      resultado = await conciliar();
    } finally {
      antesDeResponder = undefined;
    }
    expect(resultado.huerfanas).toContain(primera.id);
    expect(todas(resultado)).not.toContain(marcadaPorOtra.id);
    expect(todas(resultado)).not.toContain(conEvidencia.id);
    expect(consultadas).not.toContain(marcadaPorOtra.clave);
    expect(consultadas).not.toContain(conEvidencia.clave);
    expect(await marcas(conEvidencia.id)).toEqual([]);
    expect(await auditados(marcadaPorOtra.id)).toEqual([]);
    expect(await auditados(conEvidencia.id)).toEqual([]);
  });

  it("REQ-SUC-010: si la marca aparece después de tomar la carga, la corrida no falla ni la audita otra vez", async () => {
    const usuario = concesionarioDe("emp-con-marca-tardia");
    const id = await suceso(usuario);
    const carga = await cargarCon(usuario, id, "cortada");
    // Una marca que entra sin esperar el bloqueo de la carga (sin la clave foránea, que lo pediría): solo la clave
    // primaria de la marca y la condición de auditar solo lo insertado la sostienen.
    antesDeResponder = async (clave) => {
      if (clave !== carga.clave) return;
      const cliente = await entorno.base.pool.connect();
      try {
        await cliente.query("set session_replication_role = replica");
        await cliente.query(
          `insert into sucesos.conciliaciones_de_cargas_de_evidencia
             (carga_id, suceso_id, estado, motivo, conciliada_en, conservar_hasta)
           values ($1, $2, 'fallida', 'archivo-ausente', $3, '2087-02-28')`,
          [carga.id, id, HOY],
        );
      } finally {
        await cliente.query("reset session_replication_role");
        cliente.release();
      }
    };
    let resultado: ResultadoDeLaConciliacionDeCargas;
    try {
      resultado = await conciliar();
    } finally {
      antesDeResponder = undefined;
    }
    expect(todas(resultado)).not.toContain(carga.id);
    expect(await marcas(carga.id)).toMatchObject([{ estado: "fallida", motivo: "archivo-ausente" }]);
    expect(await auditados(carga.id)).toEqual([]);
  });

  it("REQ-SUC-010: un error del almacén deja la carga pendiente para la próxima corrida y sigue con las demás, con un log sin contenido", async () => {
    const usuario = concesionarioDe("emp-con-error");
    const id = await suceso(usuario);
    const conError = await cargarCon(usuario, id, "cortada");
    const otra = await cargarCon(usuario, id, "caida");
    fallanAlConsultar.add(conError.clave);
    const avisos: unknown[][] = [];
    try {
      const resultado = await conciliar(undefined, { log: { warn: (...a) => avisos.push(a) } });
      expect(resultado.pendientes).toEqual([conError.id]);
      expect(resultado.fallidas).toEqual([otra.id]);
    } finally {
      fallanAlConsultar.clear();
    }
    expect(await marcas(conError.id)).toEqual([]);
    expect(await auditados(conError.id)).toEqual([]);
    expect(avisos).toHaveLength(1);
    const texto = JSON.stringify(avisos);
    expect(texto).toContain(conError.id);
    // La clave la pone el módulo; del error, que acá no trae código, estado ni pedido, no queda el mensaje (T1-558).
    expect(avisos).toEqual([
      [
        { cargaId: conError.id, clave: conError.clave, error: { codigo: "Error", estado: null, pedido: null } },
        "No se pudo conciliar la carga de evidencia con el almacén: sigue pendiente",
      ],
    ]);
    expect(texto).not.toContain("credenciales");
    // La próxima corrida la concilia.
    expect((await conciliar()).huerfanas).toEqual([conError.id]);
  });

  it("REQ-SUC-010: dos corridas en paralelo no marcan dos veces la misma carga", async () => {
    const usuario = concesionarioDe("emp-con-paralelo");
    const id = await suceso(usuario);
    const esperadas: { id: string; estado: string }[] = [];
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const modo = n % 2 ? "caida" : "cortada";
      const { id: cargaId } = await cargarCon(usuario, id, modo);
      esperadas.push({ id: cargaId, estado: modo === "caida" ? "fallida" : "huerfana" });
    }
    const otraDb = crearDb<TablasDeSucesos>(crearPool({ url: entorno.base.url, max: 2 }));
    try {
      const [a, b] = await Promise.all([conciliar(), conciliar(undefined, { db: otraDb })]);
      const ids = [...todas(a), ...todas(b)].sort();
      expect(ids).toEqual(esperadas.map((e) => e.id).sort());
    } finally {
      await otraDb.destroy();
    }
    for (const e of esperadas) {
      expect(await marcas(e.id)).toMatchObject([{ estado: e.estado }]);
      expect(await auditados(e.id)).toHaveLength(1);
    }
  });

  it("REQ-SUC-010: una excepción al conciliar una carga (fuera de la consulta al almacén) no corta la corrida: esa carga vuelve atrás sin marca, figura como error y las demás se concilian", async () => {
    const usuario = concesionarioDe("emp-con-excepcion");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-3 * MINUTO));
    const segunda = await cargarCon(usuario, id, "cortada", desde(-2 * MINUTO));
    const tercera = await cargarCon(usuario, id, "cortada", desde(-MINUTO));
    // La marca de la segunda no entra: el insert lanza después de consultar el almacén, dentro de su transacción.
    await entorno.base.pool.query(`
      create function sucesos.falla_de_prueba_t1_346() returns trigger language plpgsql as $$
      begin
        if new.carga_id = '${segunda.id}' then raise exception 'falla de prueba al marcar'; end if;
        return new;
      end $$;
      create trigger falla_de_prueba_t1_346 before insert on sucesos.conciliaciones_de_cargas_de_evidencia
        for each row execute function sucesos.falla_de_prueba_t1_346();`);
    const avisos: unknown[][] = [];
    let resultado: ResultadoDeLaConciliacionDeCargas;
    try {
      resultado = await conciliar(undefined, { log: { warn: (...a) => avisos.push(a) } });
    } finally {
      await entorno.base.pool.query(`
        drop trigger falla_de_prueba_t1_346 on sucesos.conciliaciones_de_cargas_de_evidencia;
        drop function sucesos.falla_de_prueba_t1_346();`);
    }
    expect(resultado.fallidas).toContain(primera.id);
    expect(resultado.huerfanas).toContain(tercera.id);
    expect(resultado.conError).toEqual([segunda.id]);
    expect(todas(resultado)).not.toContain(segunda.id);
    expect(await marcas(primera.id)).toMatchObject([{ estado: "fallida" }]);
    expect(await marcas(tercera.id)).toMatchObject([{ estado: "huerfana" }]);
    expect(await marcas(segunda.id)).toEqual([]);
    expect(await auditados(segunda.id)).toEqual([]);
    // Un aviso en el log con el id de la carga, sin su clave ni el contenido.
    const texto = JSON.stringify(avisos);
    expect(texto).toContain(segunda.id);
    expect(texto).not.toContain(segunda.clave);
    // Sin la falla, la próxima corrida la concilia.
    expect((await conciliar()).huerfanas).toEqual([segunda.id]);
  });

  it("REQ-SUC-010: una carga que queda siempre pendiente no frena a las de atrás: la corrida avanza con un cursor y la pendiente se vuelve a mirar en la vuelta siguiente", async () => {
    // Sin cargas de los tests anteriores por conciliar: el cursor vuelve al principio.
    const previa = await conciliar();
    expect(previa.pendientes).toEqual([]);
    expect(previa.conError).toEqual([]);
    const usuario = concesionarioDe("emp-con-inanicion");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "cortada", desde(-2 * MINUTO));
    const ultima = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    // Con lote = 1 hay 2 cargas; el almacén falla siempre para la clave de la primera.
    fallanAlConsultar.add(primera.clave);
    consultadas.length = 0;
    const corridas: ResultadoDeLaConciliacionDeCargas[] = [];
    try {
      for (let n = 0; n < 4; n++) corridas.push(await conciliar(undefined, { lote: 1 }));
    } finally {
      fallanAlConsultar.clear();
    }
    // La última igual se concilia, aunque la primera ocupa el lote cada vez que se la mira.
    expect(corridas.flatMap((r) => r.fallidas)).toEqual([ultima.id]);
    expect(await marcas(ultima.id)).toMatchObject([{ estado: "fallida", motivo: "archivo-ausente" }]);
    // La primera sigue sin marca y se vuelve a mirar en la vuelta siguiente.
    expect(await marcas(primera.id)).toEqual([]);
    expect(corridas.flatMap((r) => r.pendientes)).toEqual([primera.id, primera.id]);
    expect(consultadas.filter((c) => c === primera.clave)).toHaveLength(2);
    // Cuando el almacén responde, se concilia en la vuelta siguiente (la cuarta corrida dejó el cursor en ella).
    const despues = [await conciliar(), await conciliar()];
    expect(despues.flatMap((r) => r.huerfanas)).toEqual([primera.id]);
  });

  it("REQ-SUC-010: la cota del cursor es escalar y entra en el índice por hora como condición de índice: la corrida no recorre las cargas anteriores al cursor", async () => {
    // Sin cargas de los tests anteriores por conciliar: el cursor vuelve al principio.
    await conciliar();
    const usuario = concesionarioDe("emp-con-cota");
    const id = await suceso(usuario);
    await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    await cargarCon(usuario, id, "caida", desde(-MINUTO));
    // Con lote = 1 la corrida deja el cursor en la primera.
    await conciliar(undefined, { lote: 1 });
    // La corrida siguiente, con un db que anota cada consulta compilada.
    const consultas: { sql: string; parameters: readonly unknown[] }[] = [];
    const ejecutor = entorno.db.getExecutor();
    const anotador: Parameters<Kysely<TablasDeSucesos>["withPlugin"]>[0] = {
      transformQuery(args) {
        consultas.push(ejecutor.compileQuery(args.node, args.queryId));
        return args.node;
      },
      transformResult: async (args) => args.result,
    };
    await conciliar(undefined, { lote: 1, db: entorno.db.withPlugin(anotador) });
    const lista = consultas.find((q) => q.sql.includes('order by "c"."iniciada_en"'));
    expect(lista, "la consulta de las candidatas").toBeDefined();
    // El plan, sin seq scan ni sort (con pocas filas el planificador elegiría cualquiera), para que recorra el índice
    // por hora y se vea si puede arrancar en el cursor.
    const cliente = await entorno.base.pool.connect();
    let plan: unknown;
    try {
      await cliente.query("begin");
      await cliente.query("set local enable_seqscan = off");
      await cliente.query("set local enable_bitmapscan = off");
      await cliente.query("set local enable_sort = off");
      const { rows } = await cliente.query(`explain (format json) ${lista?.sql}`, [...(lista?.parameters ?? [])]);
      plan = rows[0]["QUERY PLAN"];
    } finally {
      await cliente.query("rollback");
      cliente.release();
    }
    type Nodo = { "Relation Name"?: string; Alias?: string; "Index Name"?: string; "Index Cond"?: string };
    const nodos: Nodo[] = [];
    const recorrer = (n: unknown): void => {
      if (Array.isArray(n)) n.forEach(recorrer);
      else if (n && typeof n === "object") {
        nodos.push(n as Nodo);
        Object.values(n).forEach(recorrer);
      }
    };
    recorrer(plan);
    const delRecorrido = nodos.find((n) => n["Relation Name"] === "cargas_de_evidencia" && n.Alias === "c");
    expect(delRecorrido?.["Index Name"]).toBe("cargas_de_evidencia_por_hora");
    expect(delRecorrido?.["Index Cond"]).toMatch(/ROW\((c\.)?iniciada_en, (c\.)?id\) >/);
  });

  it("REQ-SUC-010: la tarea programada exige un almacén con consultar y corre fuera de la hora en punto en la hora de Buenos Aires", async () => {
    const { consultar: _, ...sinConsultar } = real();
    expect(() => crearTareaDeConciliarCargasDeEvidencia({ almacen: sinConsultar })).toThrow(ConfiguracionInvalida);
    const tarea = crearTareaDeConciliarCargasDeEvidencia({
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(desde(2 * HORA)),
    });
    expect(tarea.nombre).toBe(CONCILIAR_CARGAS_DE_EVIDENCIA);
    expect(CONCILIAR_CARGAS_DE_EVIDENCIA).toBe("sucesos.conciliar-cargas-de-evidencia");
    expect(tarea.cron.split(" ")[0]).not.toBe("0");
    expect(tarea.zonaHoraria).toBe("America/Argentina/Buenos_Aires");
    const usuario = concesionarioDe("emp-con-tarea");
    const id = await suceso(usuario);
    const caida = await cargarCon(usuario, id, "caida");
    await tarea.manejar({
      trabajoId: "t-1",
      db: crearDb<object>(entorno.base.pool),
      senal: new AbortController().signal,
    });
    expect(await marcas(caida.id)).toMatchObject([{ estado: "fallida" }]);
  });
});

/** La carga donde quedó el cursor de la conciliación (`null`: el principio). */
async function cursor(): Promise<string | null> {
  const fila = await entorno.db
    .selectFrom("sucesos.cursor_de_la_conciliacion_de_cargas")
    .select("carga_id")
    .executeTakeFirstOrThrow();
  return fila.carga_id;
}

/** Corre `cuerpo` con un trigger de prueba que hace fallar `operacion` sobre `tabla` (para `carga`, o siempre). */
async function conFalla<T>(
  nombre: string,
  tabla: string,
  operacion: "insert" | "update" | "insert or update",
  carga: string | null,
  cuerpo: () => Promise<T>,
): Promise<T> {
  const condicion = carga === null ? "true" : `new.carga_id = '${carga}'`;
  await entorno.base.pool.query(`
    create function sucesos.${nombre}() returns trigger language plpgsql as $$
    begin
      if ${condicion} then raise exception 'falla de prueba'; end if;
      return new;
    end $$;
    create trigger ${nombre} before ${operacion} on sucesos.${tabla}
      for each row execute function sucesos.${nombre}();`);
  try {
    return await cuerpo();
  } finally {
    await entorno.base.pool.query(`
      drop trigger ${nombre} on sucesos.${tabla};
      drop function sucesos.${nombre}();`);
  }
}

describe("el cursor de la conciliación se mueve una vez por corrida y sin cortarla (T1-352)", () => {
  it("REQ-SUC-010: el cursor avanza después de una carga que va a conError, y la corrida siguiente sigue con la de atrás", async () => {
    // Sin cargas de los tests anteriores por conciliar: el cursor vuelve al principio.
    await conciliar();
    expect(await cursor()).toBeNull();
    const usuario = concesionarioDe("emp-cur-error");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    const segunda = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    const resultado = await conFalla(
      "falla_de_prueba_t1_352_marca",
      "conciliaciones_de_cargas_de_evidencia",
      "insert",
      primera.id,
      () => conciliar(undefined, { lote: 1, log: { warn: () => {} } }),
    );
    expect(resultado.conError).toEqual([primera.id]);
    expect(await cursor()).toBe(primera.id);
    // La siguiente sigue después de la que falló, sin volver a mirarla en esta vuelta.
    const siguiente = await conciliar(undefined, { lote: 1 });
    expect(siguiente.fallidas).toEqual([segunda.id]);
    expect(await cursor()).toBe(segunda.id);
    // La corrida que sigue no encuentra nada después del cursor y lo vuelve al principio; en la vuelta siguiente se
    // concilia la que falló.
    expect(todas(await conciliar())).toEqual([]);
    expect(await cursor()).toBeNull();
    expect((await conciliar()).fallidas).toEqual([primera.id]);
    expect(await cursor()).toBeNull();
  });

  it("REQ-SUC-010: el corte por la señal entre cargas deja el cursor en la última carga mirada y la corrida siguiente sigue desde ahí", async () => {
    await conciliar();
    const usuario = concesionarioDe("emp-cur-senal");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-3 * MINUTO));
    const segunda = await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    const tercera = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    // La señal se aborta mientras se consulta la primera: la corrida la concilia y no toma más.
    const control = new AbortController();
    antesDeResponder = async (clave) => {
      if (clave === primera.clave) control.abort();
    };
    let cortada: ResultadoDeLaConciliacionDeCargas;
    try {
      cortada = await conciliarCargasDeEvidencia({
        db: entorno.db,
        almacen: almacenDeLaConciliacion(),
        reloj: relojFijo(desde(ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS + MINUTO)),
        senal: control.signal,
      });
    } finally {
      antesDeResponder = undefined;
    }
    expect(cortada.fallidas).toEqual([primera.id]);
    expect(await cursor()).toBe(primera.id);
    consultadas.length = 0;
    const siguiente = await conciliar(undefined, { lote: 1 });
    expect(siguiente.fallidas).toEqual([segunda.id]);
    expect(consultadas).toEqual([segunda.clave]);
    expect(await cursor()).toBe(segunda.id);
    expect((await conciliar()).fallidas).toEqual([tercera.id]);
  });

  it("REQ-SUC-010: una corrida con lote mayor que las candidatas vuelve el cursor al principio, y una corrida vacía también", async () => {
    await conciliar();
    const usuario = concesionarioDe("emp-cur-principio");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-3 * MINUTO));
    const segunda = await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    const tercera = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    await conciliar(undefined, { lote: 1 });
    expect(await cursor()).toBe(primera.id);
    // Quedan 2 candidatas y el lote es 3: llega al final sin llenarlo.
    const resto = await conciliar(undefined, { lote: 3 });
    expect(resto.fallidas).toEqual([segunda.id, tercera.id]);
    expect(await cursor()).toBeNull();
    // Con el cursor en la última carga (lote lleno) la corrida siguiente no encuentra nada y vuelve al principio.
    const cuarta = await cargarCon(usuario, id, "caida", desde(-30 * 1000));
    await conciliar(undefined, { lote: 1 });
    expect(await cursor()).toBe(cuarta.id);
    const vacia = await conciliar(undefined, { lote: 1 });
    expect(todas(vacia)).toEqual([]);
    expect(await cursor()).toBeNull();
  });

  it("REQ-SUC-010: una falla al mover el cursor no corta la corrida ni pierde su resultado: va al log sin datos de la carga y el cursor queda donde estaba", async () => {
    await conciliar();
    const usuario = concesionarioDe("emp-cur-falla");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    const segunda = await cargarCon(usuario, id, "cortada", desde(-MINUTO));
    const avisos: unknown[][] = [];
    const resultado = await conFalla(
      "falla_de_prueba_t1_352_cursor",
      "cursor_de_la_conciliacion_de_cargas",
      "insert or update",
      null,
      () => conciliar(undefined, { lote: 1, log: { warn: (...a) => avisos.push(a) } }),
    );
    expect(resultado.fallidas).toEqual([primera.id]);
    expect(resultado.conError).toEqual([]);
    expect(await marcas(primera.id)).toMatchObject([{ estado: "fallida" }]);
    expect(await cursor()).toBeNull();
    expect(avisos).toHaveLength(1);
    const texto = JSON.stringify(avisos);
    expect(texto).toContain("cursor");
    expect(texto).not.toContain(primera.clave);
    expect(texto).not.toContain(usuario.id);
    // Sin la falla, la corrida siguiente concilia lo que quedó.
    expect((await conciliar()).huerfanas).toEqual([segunda.id]);
  });

  it("REQ-SUC-010: el aviso de la falla al mover el cursor no lleva el id de la carga donde iba a quedar", async () => {
    await conciliar();
    const usuario = concesionarioDe("emp-cur-falla-id");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    const segunda = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    const avisos: unknown[][] = [];
    const resultado = await conFalla(
      "falla_de_prueba_t1_352_cursor_id",
      "cursor_de_la_conciliacion_de_cargas",
      "insert or update",
      null,
      () => conciliar(undefined, { lote: 1, log: { warn: (...a) => avisos.push(a) } }),
    );
    // El cursor iba a quedar en la primera (lote lleno): el aviso no la nombra.
    expect(resultado.fallidas).toEqual([primera.id]);
    expect(avisos).toHaveLength(1);
    const texto = JSON.stringify(avisos);
    expect(texto).toContain("cursor");
    expect(texto).not.toContain(primera.id);
    expect(texto).not.toContain(primera.clave);
    expect((await conciliar()).fallidas).toEqual([segunda.id]);
  });

  it("REQ-SUC-010: una señal abortada antes de mirar la primera carga no consulta ninguna clave y deja el cursor donde estaba", async () => {
    await conciliar();
    const usuario = concesionarioDe("emp-cur-abortada");
    const id = await suceso(usuario);
    const primera = await cargarCon(usuario, id, "caida", desde(-3 * MINUTO));
    const segunda = await cargarCon(usuario, id, "caida", desde(-2 * MINUTO));
    const tercera = await cargarCon(usuario, id, "caida", desde(-MINUTO));
    await conciliar(undefined, { lote: 1 });
    expect(await cursor()).toBe(primera.id);
    // Lote lleno de candidatas (segunda y tercera) y la señal ya abortada al empezar.
    const control = new AbortController();
    control.abort();
    consultadas.length = 0;
    const cortada = await conciliarCargasDeEvidencia({
      db: entorno.db,
      almacen: almacenDeLaConciliacion(),
      reloj: relojFijo(desde(ANTIGUEDAD_MINIMA_DE_UNA_CARGA_MS + MINUTO)),
      lote: 2,
      senal: control.signal,
    });
    expect(todas(cortada)).toEqual([]);
    expect(consultadas).toEqual([]);
    expect(await cursor()).toBe(primera.id);
    // La corrida siguiente sigue desde el cursor, no desde el principio.
    expect((await conciliar()).fallidas).toEqual([segunda.id, tercera.id]);
  });
});
