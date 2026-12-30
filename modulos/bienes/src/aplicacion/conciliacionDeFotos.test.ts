// Conciliación de las fotos `pendiente` de las observaciones con el almacén (T1-206; REQ-BIE-005; contrato 6.1.5 y
// 6.3.5; ADR 0002) contra PostgreSQL y MinIO reales (ADR 0006). Una foto queda `pendiente` si la subida se cortó entre
// la intención y la versión (T1-135): la conciliación la cierra según lo que encuentra en su clave, recalculando la
// huella del contenido antes de darla por guardada. También la marca del último intento de T1-204, que la conciliación
// respeta y que el reintento adelanta siempre, aun con relojes desfasados.
import { createHash } from "node:crypto";
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { crearDb, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { darDeAltaLinea } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";
import { CONCILIAR_FOTOS, ConfiguracionInvalida, crearTareaDeConciliarFotos } from "../worker.ts";
import {
  ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
  ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS,
  ConciliacionConErrores,
  conciliarFotosPendientes,
  ESPERA_DEL_CANDADO_DE_LA_LINEA_MS,
  REINTENTOS_DE_UNA_FOTO_OCUPADA,
} from "./conciliacionDeFotos.ts";

const INICIO = "2027-03-10T12:00:00-03:00";
const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const INVENTARIO = "/bienes/inventario";
const OBSERVACIONES = "/bienes/observaciones";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
const delReal = (): AlmacenS3 => (real as NonNullable<typeof real>).almacen;

/**
 * Cómo responde la subida de la API: `real`; `caida`, sin llegar al almacén; `cortada`, llega al almacén pero la
 * respuesta no vuelve. `alSubir` corre después de subir y antes de responder (para cruzar la conciliación con un
 * reintento).
 */
let subida: "real" | "caida" | "cortada" = "real";
let alSubir: (() => Promise<void>) | undefined;

const almacenDeLaApi: Almacen = {
  prepararBucket: () => delReal().prepararBucket(),
  async subir(entrada) {
    if (subida === "caida") throw new Error("El S3 no responde");
    const guardado = await delReal().subir(entrada);
    await alSubir?.();
    if (subida === "cortada") throw new Error("Se cortó la conexión");
    return guardado;
  },
  leer: (referencia) => delReal().leer(referencia),
  urlFirmada: (referencia) => delReal().urlFirmada(referencia),
};

/** Las claves que consultó la conciliación y las que tienen que fallar (como un S3 con credenciales vencidas). */
const consultadas: string[] = [];
const fallanAlConsultar = new Set<string>();

const almacenDeLaConciliacion = (): AlmacenS3 => ({
  ...delReal(),
  async consultar(clave) {
    consultadas.push(clave);
    if (fallanAlConsultar.has(clave)) throw new Error("Las credenciales del S3 vencieron");
    return delReal().consultar(clave);
  },
});

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno(INICIO, { almacen: almacenDeLaApi });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

/** Una corrida de la conciliación con su reloj `ms` después de `INICIO` (por omisión, pasada la antigüedad mínima). */
const conciliar = (ms = ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + MINUTO, log?: { warn: (...a: unknown[]) => void }) =>
  conciliarFotosPendientes({
    db: entorno.db,
    almacen: almacenDeLaConciliacion(),
    reloj: relojFijo(new Date(new Date(INICIO).getTime() + ms)),
    ...(log ? { log } : {}),
  });

/** Una foto JPEG (empieza con la firma del formato) distinta para cada letra. */
const jpeg = (letra: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)]);
const huella = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const foto = (letra: string) => ({
  tipo: "image/jpeg",
  contenido: Buffer.from(jpeg(letra)).toString("base64"),
  nombre: `foto-${letra}.jpg`,
  autor: "Ana Pérez (concesionario)",
  capturadaEn: "2027-03-09T10:30:00-03:00",
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function bien(cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", INVENTARIO, {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    ...cambios,
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return (respuesta.json() as { id: string }).id;
}

async function observacion(bienId: string, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", OBSERVACIONES, {
    bienId,
    texto: "El andén tiene el borde desprendido en 40 m",
    datoDelAnexo: { campo: "estado", valor: "Bueno" },
    fotos: [],
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return (respuesta.json() as { id: string }).id;
}

const sumar = (id: string, letra: string, usuario: Usuario = USUARIOS.concesionario) =>
  pedir(usuario, "POST", `${OBSERVACIONES}/${id}/fotos`, { fotos: [foto(letra)] });

async function filaDeFoto(id: string) {
  const fila = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "observacion_id", "estado", "archivo_clave", "archivo_version", "huella", "intentada_en"])
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return { ...fila, clave: String(fila.archivo_clave) };
}

/**
 * Deja pendiente la foto `letra` en una observación nueva: la subida se corta (`cortada`, el archivo llegó) o el almacén
 * no responde (`caida`, no llegó).
 */
async function pendiente(
  letra: string,
  modo: "caida" | "cortada",
  opciones: { bien?: Record<string, unknown>; usuario?: Usuario } = {},
) {
  const usuario = opciones.usuario ?? USUARIOS.concesionario;
  const bienId = await bien(opciones.bien, usuario);
  const observacionId = await observacion(bienId, usuario);
  subida = modo;
  try {
    const cortada = await sumar(observacionId, letra, usuario);
    expect(cortada.statusCode, cortada.body).toBe(502);
  } finally {
    subida = "real";
  }
  const { id } = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select("id")
    .where("observacion_id", "=", observacionId)
    .where("estado", "=", "pendiente")
    .executeTakeFirstOrThrow();
  return { bienId, observacionId, contenido: jpeg(letra), foto: await filaDeFoto(id) };
}

async function auditados(observacionId: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: Record<string, unknown> }>`
    select accion, actor, antes, despues from auditoria.registro where recurso = ${`bienes.observacion/${observacionId}`}
     order by secuencia`.execute(entorno.dbAdmin);
  return rows;
}

const deLaConciliacion = async (observacionId: string) =>
  (await auditados(observacionId)).filter((r) => r.actor === ACTOR_DE_LA_CONCILIACION_DE_FOTOS);

async function ampliaciones(observacionId: string) {
  const { rows } = await sql<{ datos: { autor: string; fotos: { huella: string }[] } }>`
    select datos from eventos.outbox
     where tipo = 'bienes.observacion-ampliada' and datos->>'observacionId' = ${observacionId} order by seq`.execute(
    entorno.dbAdmin,
  );
  return rows.map((r) => r.datos);
}

describe("conciliar las fotos pendientes (T1-206)", () => {
  it("REQ-BIE-005: la antigüedad mínima pasa lo que puede durar una carga y el actor es el del sistema", () => {
    expect(ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS).toBeGreaterThanOrEqual(HORA);
    expect(ACTOR_DE_LA_CONCILIACION_DE_FOTOS).toBe("sistema:bienes.conciliar-fotos");
  });

  it("REQ-BIE-005: el archivo está con la huella recalculada de la intención: pasa a guardada con la versión, se audita y se publica observacion-ampliada", async () => {
    const { observacionId, foto: antes } = await pendiente("guardada", "cortada");
    const resultado = await conciliar();
    expect(resultado.guardadas).toContain(antes.id);

    const consultado = await delReal().consultar(antes.clave);
    const despues = await filaDeFoto(antes.id);
    expect(despues).toMatchObject({ estado: "guardada", archivo_version: consultado?.version });
    const leida = await pedir(USUARIOS.concesionario, "GET", `${OBSERVACIONES}/${observacionId}`);
    expect(leida.json().fotos.map((f: { id: string; huella: string }) => [f.id, f.huella])).toEqual([
      [antes.id, antes.huella],
    ]);
    const [registro, ...otros] = await deLaConciliacion(observacionId);
    expect(otros).toEqual([]);
    expect(registro).toMatchObject({
      accion: "guardar-fotos",
      antes: { id: observacionId, fotos: [] },
      despues: {
        id: observacionId,
        fotos: [{ id: antes.id, huella: antes.huella }],
        versiones: [{ id: antes.id, version: consultado?.version }],
      },
    });
    expect(await ampliaciones(observacionId)).toEqual([
      expect.objectContaining({
        autor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
        fotos: [expect.objectContaining({ huella: antes.huella })],
      }),
    ]);
  });

  it("REQ-BIE-005: el archivo no está (null): pasa a fallida, la huella queda libre y la misma foto se vuelve a cargar", async () => {
    const { observacionId, foto: antes } = await pendiente("ausente", "caida");
    const resultado = await conciliar();
    expect(resultado.fallidas).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    expect(await deLaConciliacion(observacionId)).toEqual([
      expect.objectContaining({
        accion: "marcar-foto-fallida",
        despues: {
          foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
          motivo: "archivo-ausente",
        },
      }),
    ]);
    expect(await ampliaciones(observacionId)).toEqual([]);
    const otraVez = await sumar(observacionId, "ausente");
    expect(otraVez.statusCode, otraVez.body).toBe(200);
    expect(otraVez.json().fotos.map((f: { huella: string }) => f.huella)).toEqual([antes.huella]);
  });

  it("REQ-BIE-005: una marca de borrado sobre la clave de una pendiente la deja fallida, no pendiente ni guardada", async () => {
    const { observacionId, foto: antes } = await pendiente("borrada", "cortada");
    await marcarBorrado((real as NonNullable<typeof real>).directo, antes.clave);
    expect(await delReal().consultar(antes.clave)).toBeNull();
    await conciliar();
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    expect((await deLaConciliacion(observacionId)).map((r) => r.despues.motivo)).toEqual(["archivo-ausente"]);
  });

  it("REQ-BIE-005: un objeto escrito directo en S3 con el metadato sha256 de la intención y otro contenido queda fallida, no guardada (el recálculo lo detecta)", async () => {
    const { observacionId, foto: antes } = await pendiente("falsa", "caida");
    const otro = jpeg("otro contenido");
    const version = await escribirDirecto((real as NonNullable<typeof real>).directo, antes.clave, otro, {
      sha256: antes.huella,
    });
    // `consultar` solo mira el metadato: diría que es la foto.
    expect((await delReal().consultar(antes.clave))?.huella).toBe(antes.huella);
    const resultado = await conciliar();
    expect(resultado.fallidas).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    expect(await deLaConciliacion(observacionId)).toEqual([
      expect.objectContaining({
        accion: "marcar-foto-fallida",
        despues: {
          foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
          motivo: "otra-huella",
          version,
          huellas: { intencion: antes.huella, metadato: antes.huella, recalculada: null },
        },
      }),
    ]);
    expect(await ampliaciones(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005: el archivo está con otra huella en el metadato: pasa a fallida y la auditoría guarda las huellas", async () => {
    const { observacionId, foto: antes } = await pendiente("cambiada", "caida");
    const otro = jpeg("otra foto");
    const version = await escribirDirecto((real as NonNullable<typeof real>).directo, antes.clave, otro, {
      sha256: huella(otro),
    });
    await conciliar();
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    const [registro] = await deLaConciliacion(observacionId);
    expect(registro?.despues).toEqual({
      foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
      motivo: "otra-huella",
      version,
      huellas: { intencion: antes.huella, metadato: huella(otro), recalculada: null },
    });
  });

  it("REQ-BIE-005: un objeto escrito directo sin el metadato sha256, o con uno que no es una huella, deja la foto fallida, no pendiente, y una segunda corrida no la vuelve a consultar", async () => {
    const directo = (real as NonNullable<typeof real>).directo;
    const sinMetadato = await pendiente("sin-metadato", "caida");
    const noEsHuella = await pendiente("no-es-huella", "caida");
    await escribirDirecto(directo, sinMetadato.foto.clave, sinMetadato.contenido);
    await escribirDirecto(directo, noEsHuella.foto.clave, noEsHuella.contenido, { sha256: "no-es-una-huella" });
    const resultado = await conciliar();
    expect(resultado.fallidas).toEqual(expect.arrayContaining([sinMetadato.foto.id, noEsHuella.foto.id]));
    for (const { observacionId, foto: antes } of [sinMetadato, noEsHuella]) {
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
      expect((await deLaConciliacion(observacionId)).map((r) => r.despues)).toEqual([
        {
          foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
          motivo: "archivo-sin-huella",
        },
      ]);
    }
    consultadas.length = 0;
    await conciliar();
    expect(consultadas).not.toContain(sinMetadato.foto.clave);
    expect(consultadas).not.toContain(noEsHuella.foto.clave);
  });

  it("REQ-BIE-005: una pendiente más nueva que la antigüedad mínima (contada desde su último intento) no se toca", async () => {
    const { foto: antes } = await pendiente("nueva", "cortada");
    consultadas.length = 0;
    await conciliar(ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS - MINUTO);
    expect(consultadas).not.toContain(antes.clave);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente" });
    await conciliar();
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada" });
  });

  it("REQ-BIE-005: un error del almacén deja la foto pendiente para la próxima corrida, sigue con las demás y se registra en el log sin el contenido", async () => {
    const conError = await pendiente("error-del-almacen", "cortada");
    const sana = await pendiente("sana", "cortada");
    fallanAlConsultar.add(conError.foto.clave);
    const avisos: unknown[][] = [];
    try {
      const resultado = await conciliar(undefined, { warn: (...a) => avisos.push(a) });
      expect(resultado.pendientes).toContain(conError.foto.id);
      expect(await filaDeFoto(conError.foto.id)).toMatchObject({ estado: "pendiente" });
      expect(await filaDeFoto(sana.foto.id)).toMatchObject({ estado: "guardada" });
      expect(await deLaConciliacion(conError.observacionId)).toEqual([]);
      const aviso = avisos.find((a) => JSON.stringify(a).includes(conError.foto.id));
      // T1-557: al log va el código, no el mensaje, y la clave que pone el módulo.
      const error = { codigo: "Error", estado: null, pedido: null };
      expect(aviso?.[0]).toEqual({ fotoId: conError.foto.id, clave: conError.foto.clave, codigo: "Error", error });
      expect(JSON.stringify(avisos)).not.toContain("credenciales");
      expect(JSON.stringify(avisos)).not.toContain(Buffer.from(conError.contenido).toString("base64"));
    } finally {
      fallanAlConsultar.delete(conError.foto.clave);
    }
    await conciliar();
    expect(await filaDeFoto(conError.foto.id)).toMatchObject({ estado: "guardada" });
  });

  it("REQ-BIE-005: dos corridas en paralelo no concilian dos veces la misma foto", async () => {
    const pendientes = [
      await pendiente("paralela-1", "cortada"),
      await pendiente("paralela-2", "cortada"),
      await pendiente("paralela-3", "caida"),
    ];
    const [una, otra] = await Promise.all([conciliar(), conciliar()]);
    for (const { observacionId, foto: antes } of pendientes) {
      const veces = [...(una?.guardadas ?? []), ...(una?.fallidas ?? []), ...(otra?.guardadas ?? [])]
        .concat(otra?.fallidas ?? [])
        .filter((id) => id === antes.id);
      expect(veces).toHaveLength(1);
      expect(await deLaConciliacion(observacionId)).toHaveLength(1);
    }
    expect(await ampliaciones(String(pendientes[0]?.observacionId))).toHaveLength(1);
  });

  it("REQ-BIE-005: una pendiente vieja cuya fila tiene bloqueada un reintento en curso no se toca", async () => {
    const { foto: antes } = await pendiente("bloqueada", "caida");
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      await trx.selectFrom("bienes.fotos_de_observacion").select("id").where("id", "=", antes.id).forUpdate().execute();
      consultadas.length = 0;
      const resultado = await conciliar();
      expect(consultadas).not.toContain(antes.clave);
      expect([...resultado.guardadas, ...resultado.fallidas, ...resultado.pendientes]).not.toContain(antes.id);
    });
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente" });
  });

  it("REQ-BIE-005: la carrera con el reintento de T1-204: con el registro viejo y el reintento recién empezado, la conciliación no la marca fallida mientras sube", async () => {
    const { observacionId, foto: antes } = await pendiente("carrera", "caida");
    // El reintento llega dos horas después del registro: la intención es vieja, su último intento es de ahora.
    entorno.reloj.avanzar(2 * HORA);
    let durante: Awaited<ReturnType<typeof conciliar>> | undefined;
    alSubir = async () => {
      // Mientras sube (el archivo ya llegó y la carga no se completó), corre la conciliación.
      durante = await conciliar(2 * HORA + 30 * MINUTO);
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente" });
    };
    try {
      const reenviada = await sumar(observacionId, "carrera");
      expect(reenviada.statusCode, reenviada.body).toBe(200);
    } finally {
      alSubir = undefined;
      entorno.reloj.avanzar(-2 * HORA);
    }
    expect([...(durante?.guardadas ?? []), ...(durante?.fallidas ?? [])]).not.toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada" });
    expect(await deLaConciliacion(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005: la marca del reintento avanza aun con el reloj desfasado (su último intento es posterior al ahora del pedido) y la conciliación no la toma mientras sube", async () => {
    const { observacionId, foto: antes } = await pendiente("desfasada", "caida");
    // Otro proceso, con el reloj tres horas adelantado, dejó la marca más adelante que el ahora de este pedido.
    const marcaAjena = new Date(new Date(INICIO).getTime() + 3 * HORA);
    await entorno.dbAdmin
      .updateTable("bienes.fotos_de_observacion")
      .set({ intentada_en: marcaAjena })
      .where("id", "=", antes.id)
      .execute();
    entorno.reloj.avanzar(10 * MINUTO);
    let marcaDurante: Date | undefined;
    alSubir = async () => {
      marcaDurante = new Date((await filaDeFoto(antes.id)).intentada_en);
      // Con el reloj del otro proceso, pasada la antigüedad mínima desde el registro pero no desde el último intento.
      await conciliar(3 * HORA + ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS - MINUTO);
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente" });
    };
    try {
      const reenviada = await sumar(observacionId, "desfasada");
      expect(reenviada.statusCode, reenviada.body).toBe(200);
    } finally {
      alSubir = undefined;
      entorno.reloj.avanzar(-10 * MINUTO);
    }
    expect(marcaDurante?.getTime()).toBeGreaterThan(marcaAjena.getTime());
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada" });
    expect((await auditados(observacionId)).map((r) => r.accion)).toEqual([
      "crear",
      "registrar-carga-de-fotos",
      "reintentar-carga-de-fotos",
      "guardar-fotos",
    ]);
  });
});

describe("la retención COMPLIANCE y el tipo del objeto antes de asentar la foto (T1-285)", () => {
  const DIA = 24 * HORA;
  const directo = () => (real as NonNullable<typeof real>).directo;

  /** Lo que la auditoría guarda de la retención encontrada, con la mínima que exige el almacén que concilia. */
  async function retencionEncontrada(clave: string) {
    const consultado = await delReal().consultar(clave);
    if (!consultado) throw new Error(`${clave} no está en el almacén`);
    return {
      version: consultado.version,
      retencion: {
        modo: consultado.modoBloqueo,
        bloqueadoHasta: consultado.bloqueadoHasta?.toISOString() ?? null,
        modificadoEn: consultado.modificadoEn.toISOString(),
        minimaExigida: delReal().retencionMinimaDesde(consultado.modificadoEn).toISOString(),
      },
    };
  }

  it("REQ-BIE-005: un objeto escrito directo con el contenido y el sha256 de la intención pero sin retención, en GOVERNANCE o en COMPLIANCE más corta que la mínima queda fallida con sin-retencion-compliance, no guardada", async () => {
    const sinRetencion = await pendiente("sin-retencion", "caida");
    const enGovernance = await pendiente("en-governance", "caida");
    const cortaCompliance = await pendiente("compliance-corta", "caida");
    await escribirDirecto(directo(), sinRetencion.foto.clave, sinRetencion.contenido, {
      sha256: sinRetencion.foto.huella,
    });
    // GOVERNANCE se puede saltear y borrar, aunque la fecha pase la mínima.
    await escribirDirecto(directo(), enGovernance.foto.clave, enGovernance.contenido, {
      sha256: enGovernance.foto.huella,
      bloqueo: { modo: "GOVERNANCE", hasta: new Date(Date.now() + 2 * DIA) },
    });
    // El almacén de prueba retiene 1 día (`levantarAlmacenDePrueba`): 1 h es mucho menos que la mínima.
    await escribirDirecto(directo(), cortaCompliance.foto.clave, cortaCompliance.contenido, {
      sha256: cortaCompliance.foto.huella,
      bloqueo: { modo: "COMPLIANCE", hasta: new Date(Date.now() + HORA) },
    });
    const resultado = await conciliar();
    const casos = [
      [sinRetencion, null],
      [enGovernance, "GOVERNANCE"],
      [cortaCompliance, "COMPLIANCE"],
    ] as const;
    for (const [{ observacionId, foto: antes }, modo] of casos) {
      expect(resultado.fallidas).toContain(antes.id);
      expect(resultado.guardadas).not.toContain(antes.id);
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
      const encontrada = await retencionEncontrada(antes.clave);
      expect(encontrada.retencion.modo).toBe(modo);
      expect(await deLaConciliacion(observacionId)).toEqual([
        expect.objectContaining({
          accion: "marcar-foto-fallida",
          despues: {
            foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
            motivo: "sin-retencion-compliance",
            ...encontrada,
          },
        }),
      ]);
      expect(await ampliaciones(observacionId)).toEqual([]);
      // El archivo queda en el almacén como está.
      expect((await delReal().consultar(antes.clave))?.version).toBe(encontrada.version);
    }
  });

  it("REQ-BIE-005: un objeto escrito directo en COMPLIANCE hasta un día menos 5 min (dentro de la tolerancia) queda guardada", async () => {
    const { observacionId, foto: antes, contenido } = await pendiente("compliance-tolerada", "caida");
    const version = await escribirDirecto(directo(), antes.clave, contenido, {
      sha256: antes.huella,
      bloqueo: { modo: "COMPLIANCE", hasta: new Date(Date.now() + DIA - 5 * MINUTO) },
    });
    const resultado = await conciliar();
    expect(resultado.guardadas).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada", archivo_version: version });
    expect((await deLaConciliacion(observacionId)).map((r) => r.accion)).toEqual(["guardar-fotos"]);
  });

  it("REQ-BIE-005: un objeto escrito directo en COMPLIANCE hasta un día menos 15 min (apenas fuera de la tolerancia) queda fallida con sin-retencion-compliance, no guardada", async () => {
    const { observacionId, foto: antes, contenido } = await pendiente("compliance-fuera-de-tolerancia", "caida");
    await escribirDirecto(directo(), antes.clave, contenido, {
      sha256: antes.huella,
      bloqueo: { modo: "COMPLIANCE", hasta: new Date(Date.now() + DIA - 15 * MINUTO) },
    });
    const resultado = await conciliar();
    expect(resultado.fallidas).toContain(antes.id);
    expect(resultado.guardadas).not.toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    expect(await deLaConciliacion(observacionId)).toEqual([
      expect.objectContaining({
        accion: "marcar-foto-fallida",
        despues: {
          foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
          motivo: "sin-retencion-compliance",
          ...(await retencionEncontrada(antes.clave)),
        },
      }),
    ]);
    expect(await ampliaciones(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005: un objeto escrito directo con el contenido correcto, retenido en COMPLIANCE y otro ContentType queda fallida con otro-tipo", async () => {
    const { observacionId, foto: antes, contenido } = await pendiente("otro-tipo", "caida");
    const version = await escribirDirecto(directo(), antes.clave, contenido, {
      sha256: antes.huella,
      tipo: "image/png",
      bloqueo: { modo: "COMPLIANCE", hasta: new Date(Date.now() + 2 * DIA) },
    });
    const resultado = await conciliar();
    expect(resultado.fallidas).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    expect(await deLaConciliacion(observacionId)).toEqual([
      expect.objectContaining({
        accion: "marcar-foto-fallida",
        despues: {
          foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
          motivo: "otro-tipo",
          version,
          tipos: { intencion: "image/jpeg", encontrado: "image/png" },
        },
      }),
    ]);
    expect(await ampliaciones(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005: un error al leer la retención es un error del almacén: la foto sigue pendiente y va al log", async () => {
    const { observacionId, foto: antes } = await pendiente("retencion-ilegible", "cortada");
    const avisos: unknown[][] = [];
    const resultado = await conciliarFotosPendientes({
      db: entorno.db,
      almacen: {
        ...almacenDeLaConciliacion(),
        async consultar(clave) {
          if (clave === antes.clave) {
            throw Object.assign(new Error("Access Denied"), {
              name: "AccessDenied",
              $metadata: { httpStatusCode: 403 },
            });
          }
          return delReal().consultar(clave);
        },
      },
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + MINUTO)),
      log: { warn: (...a: unknown[]) => avisos.push(a) },
    });
    expect(resultado.pendientes).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente" });
    expect(await deLaConciliacion(observacionId)).toEqual([]);
    // T1-557: al log va el código y el estado, no el mensaje.
    const error = { codigo: "AccessDenied", estado: 403, pedido: null };
    expect(avisos.find((a) => JSON.stringify(a).includes(antes.id))?.[0]).toEqual({
      fotoId: antes.id,
      clave: antes.clave,
      codigo: "AccessDenied",
      error,
    });
    expect(JSON.stringify(avisos)).not.toContain("Access Denied");
  });
});

describe("controles de la observación antes de asentar la foto (T1-206)", () => {
  it("REQ-BIE-005: con el archivo en el almacén, una observación cuyo informe se cerró, cuyo bien entró a un informe cerrado, dejó de ser transferido o es de otra empresa no se asienta: la foto queda fallida con la versión encontrada", async () => {
    const otra = USUARIOS.otraEmpresa;
    // Informe de Urquiza de otra empresa, para no tocar a los demás tests.
    const informeCerrado = await pendiente("informe-cerrado", "cortada", {
      usuario: otra,
      bien: { linea: "urquiza", ramal: "u1", km: 10 },
    });
    const enInformeCerrado = await pendiente("en-informe-cerrado", "cortada", { usuario: otra });
    const noTransferido = await pendiente("no-transferido", "cortada");
    const deOtraEmpresa = await pendiente("de-otra-empresa", "cortada");

    await entorno.dbAdmin.transaction().execute(async (trx) => {
      const informe = "inc_00000000-0000-4000-8000-000000000206";
      await trx
        .insertInto("bienes.informes_conjuntos")
        .values({
          id: informe,
          empresa_id: "otra-concesionaria",
          linea: "urquiza",
          contenido: JSON.stringify({ bienes: [] }),
          bienes: 2,
          en_discrepancia: 0,
          cerrado_por: "usuario:u-otra",
          cerrado_en: "2027-03-10T15:00:00Z",
        })
        .execute();
      // El bien de Belgrano entró al informe de Urquiza (cuando era de esa línea) y ya tuvo su oportunidad.
      await trx
        .insertInto("bienes.bienes_de_informe_conjunto")
        .values([
          {
            informe_id: informe,
            bien_id: informeCerrado.bienId,
            empresa_id: "otra-concesionaria",
            linea: "urquiza",
            clase: "transferido",
          },
          {
            informe_id: informe,
            bien_id: enInformeCerrado.bienId,
            empresa_id: "otra-concesionaria",
            linea: "urquiza",
            clase: "transferido",
          },
        ])
        .execute();
    });
    const vigente = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${noTransferido.bienId}`);
    const editado = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${noTransferido.bienId}`, {
      version: vigente.json().version,
      clase: "incorporado",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    // Un bien no cambia de empresa (la base lo impide): se fuerza saltando los controles, como un dato corrupto.
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`update bienes.bienes set empresa_id = 'otra-concesionaria' where id = ${deOtraEmpresa.bienId}`.execute(
        trx,
      );
    });

    const resultado = await conciliar();
    const casos = [
      [informeCerrado, "informe-inicial-cerrado"],
      [enInformeCerrado, "informe-inicial-cerrado"],
      [noTransferido, "bien-no-transferido"],
      [deOtraEmpresa, "bien-de-otra-empresa"],
    ] as const;
    for (const [{ observacionId, foto: antes }, motivo] of casos) {
      expect(resultado.fallidas).toContain(antes.id);
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
      const consultado = await delReal().consultar(antes.clave);
      expect((await deLaConciliacion(observacionId)).map((r) => [r.accion, r.despues])).toEqual([
        [
          "marcar-foto-fallida",
          {
            foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
            motivo,
            version: consultado?.version,
          },
        ],
      ]);
      expect(await ampliaciones(observacionId)).toEqual([]);
    }
  });

  it("REQ-BIE-005: con el archivo en el almacén, un bien transferido que no entró a ningún informe pero cuyo informe inicial de la línea actual se cerró no se asienta: la foto queda fallida con informe-inicial-cerrado y la versión encontrada", async () => {
    // El bien nace en Belgrano (la foto queda pendiente ahí) y después pasa a San Martín con una versión nueva
    // (`editarBien`, REQ-BIE-001). Solo se cierra el informe de San Martín de la concesionaria: el de Belgrano, la línea
    // de origen, sigue abierto, y ninguna otra empresa tiene informe en San Martín. Si el control mirara la línea de
    // origen o el informe de otra empresa, la foto se asentaría (T1-284).
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      await darDeAltaLinea(trx, { codigo: "san-martin", nombre: "San Martín" });
    });
    const {
      bienId,
      observacionId,
      foto: antes,
    } = await pendiente("informe-de-la-linea-actual-cerrado", "cortada", {
      bien: { tipo: "vehiculo", descripcion: "Locomotora 9001", ramal: undefined, km: undefined },
    });
    const movido = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${bienId}`, {
      version: 1,
      linea: "san-martin",
    });
    expect(movido.statusCode, movido.body).toBe(200);
    expect(movido.json()).toMatchObject({ version: 2, linea: "san-martin" });
    const lineas = await entorno.dbAdmin
      .selectFrom("bienes.versiones_bien")
      .select(["numero", "linea"])
      .where("bien_id", "=", bienId)
      .orderBy("numero")
      .execute();
    expect(lineas).toEqual([
      { numero: 1, linea: "belgrano" },
      { numero: 2, linea: "san-martin" },
    ]);
    // Contrato 6.3.5: el informe inicial de la línea actual se cerró sin el bien; el control que corta es el de la
    // línea actual del bien (`exigirInformeAbierto` con lo que leyó `candadoDelInformeSinEsperar`), no el de los bienes
    // que entraron a un informe cerrado.
    await entorno.dbAdmin
      .insertInto("bienes.informes_conjuntos")
      .values({
        id: "inc_00000000-0000-4000-8000-000000000284",
        empresa_id: "concesionaria",
        linea: "san-martin",
        contenido: JSON.stringify({ bienes: [] }),
        // Otro bien de la línea entró; el de la foto no.
        bienes: 1,
        en_discrepancia: 0,
        cerrado_por: "usuario:u-concesionario",
        cerrado_en: "2027-03-10T15:00:00Z",
      })
      .execute();
    const informes = await entorno.dbAdmin
      .selectFrom("bienes.informes_conjuntos")
      .select(["empresa_id", "linea"])
      .where((eb) =>
        eb.or([
          eb.and([eb("empresa_id", "=", "concesionaria"), eb("linea", "=", "belgrano")]),
          eb("linea", "=", "san-martin"),
        ]),
      )
      .execute();
    // Abierto el de la línea de origen; cerrado solo el de la concesionaria en la actual.
    expect(informes).toEqual([{ empresa_id: "concesionaria", linea: "san-martin" }]);
    const enAlgunInforme = await entorno.dbAdmin
      .selectFrom("bienes.bienes_de_informe_conjunto")
      .select("bien_id")
      .where("bien_id", "=", bienId)
      .execute();
    expect(enAlgunInforme).toEqual([]);

    const resultado = await conciliar();
    expect(resultado.fallidas).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "fallida", archivo_version: null });
    const consultado = await delReal().consultar(antes.clave);
    expect(consultado?.version).toEqual(expect.any(String));
    expect((await deLaConciliacion(observacionId)).map((r) => [r.accion, r.despues])).toEqual([
      [
        "marcar-foto-fallida",
        {
          foto: { id: antes.id, clave: antes.clave, huella: antes.huella },
          motivo: "informe-inicial-cerrado",
          version: consultado?.version,
        },
      ],
    ]);
    expect(await ampliaciones(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005: con el candado del informe de la línea tomado por otra transacción, la foto sigue pendiente sin auditoría ni evento, y la corrida siguiente, ya suelto el candado, la concilia", async () => {
    // Belgrano de la otra empresa: su informe sigue abierto; el candado es el de `candadoDelInforme` (contrato 6.3.5).
    const { observacionId, foto: antes } = await pendiente("candado-ocupado", "cortada", {
      usuario: USUARIOS.otraEmpresa,
      bien: { ramal: "c14", km: 240 },
    });
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${"bienes.informe-conjunto/otra-concesionaria/belgrano"}, 0))`.execute(
        trx,
      );
      const resultado = await conciliar();
      expect(resultado.pendientes).toContain(antes.id);
      expect([...resultado.guardadas, ...resultado.fallidas]).not.toContain(antes.id);
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
      expect(await deLaConciliacion(observacionId)).toEqual([]);
      expect(await ampliaciones(observacionId)).toEqual([]);
    });

    const resultado = await conciliar();
    expect(resultado.guardadas).toContain(antes.id);
    const consultado = await delReal().consultar(antes.clave);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada", archivo_version: consultado?.version });
    expect((await deLaConciliacion(observacionId)).map((r) => r.accion)).toEqual(["guardar-fotos"]);
    expect(await ampliaciones(observacionId)).toHaveLength(1);
  });

  it("REQ-BIE-005: una foto que encuentra el candado de la línea tomado se reintenta en la misma corrida: si el candado se suelta enseguida, la corrida la concilia en vez de dejarla para la próxima", async () => {
    const { observacionId, foto: antes } = await pendiente("candado-breve", "cortada", {
      usuario: USUARIOS.otraEmpresa,
      bien: { ramal: "c14", km: 242 },
    });
    let soltar: () => void = () => {};
    const suelto = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    let tomado: () => void = () => {};
    const candadoTomado = new Promise<void>((resolver) => {
      tomado = resolver;
    });
    const otra = entorno.dbAdmin.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${"bienes.informe-conjunto/otra-concesionaria/belgrano"}, 0))`.execute(
        trx,
      );
      tomado();
      await suelto;
    });
    await candadoTomado;
    const corrida = conciliar();
    // Se suelta el candado apenas la corrida consultó el almacén por la foto (ya lo encontró tomado o está por hacerlo).
    while (!consultadas.includes(antes.clave)) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 20));
    soltar();
    await otra;
    const resultado = await corrida;
    expect(resultado.guardadas).toContain(antes.id);
    expect(resultado.pendientes).not.toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada" });
    expect((await deLaConciliacion(observacionId)).map((r) => r.accion)).toEqual(["guardar-fotos"]);
  });

  /** Toma el candado de Belgrano de la otra empresa en una transacción aparte; `soltar` la cierra. */
  async function tomarElCandadoDeBelgrano() {
    let soltar: () => void = () => {};
    const suelto = new Promise<void>((resolver) => {
      soltar = resolver;
    });
    let tomado: () => void = () => {};
    const candadoTomado = new Promise<void>((resolver) => {
      tomado = resolver;
    });
    const transaccion = entorno.dbAdmin.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${"bienes.informe-conjunto/otra-concesionaria/belgrano"}, 0))`.execute(
        trx,
      );
      tomado();
      await suelto;
    });
    await candadoTomado;
    return {
      soltar: async () => {
        soltar();
        await transaccion;
      },
    };
  }

  it("REQ-BIE-005 (T1-300): con el candado de la línea tomado por otra transacción que lo suelta pasado un segundo, la corrida espera el candado en el reintento y deja la foto guardada, no en pendientes", async () => {
    const { observacionId, foto: antes } = await pendiente("candado-un-segundo", "cortada", {
      usuario: USUARIOS.otraEmpresa,
      bien: { ramal: "c14", km: 244 },
    });
    const candado = await tomarElCandadoDeBelgrano();
    const corrida = conciliar();
    // Se suelta pasado un segundo desde que la corrida consultó el almacén por la foto: más que cualquier espera corta
    // entre rondas, menos que `ESPERA_DEL_CANDADO_DE_LA_LINEA_MS`.
    while (!consultadas.includes(antes.clave)) await new Promise((r) => setTimeout(r, 5));
    expect(ESPERA_DEL_CANDADO_DE_LA_LINEA_MS).toBeGreaterThan(1_500);
    await new Promise((r) => setTimeout(r, 1_000));
    await candado.soltar();
    const resultado = await corrida;
    expect(resultado.guardadas).toContain(antes.id);
    expect(resultado.pendientes).not.toContain(antes.id);
    const consultado = await delReal().consultar(antes.clave);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada", archivo_version: consultado?.version });
    expect((await deLaConciliacion(observacionId)).map((r) => r.accion)).toEqual(["guardar-fotos"]);
    expect(await ampliaciones(observacionId)).toHaveLength(1);
  });

  it("REQ-BIE-005 (T1-300): con el candado de la línea retenido más que el lock_timeout, la foto se reintenta una sola vez, queda en pendientes y la corrida sigue con las demás y termina sin error", async () => {
    const { observacionId, foto: antes } = await pendiente("candado-retenido", "cortada", {
      usuario: USUARIOS.otraEmpresa,
      bien: { ramal: "c14", km: 246 },
    });
    // De la concesionaria: otro candado, que nadie tiene.
    const otraLinea = await pendiente("candado-de-otra-empresa", "cortada");
    expect(REINTENTOS_DE_UNA_FOTO_OCUPADA).toBe(1);
    const candado = await tomarElCandadoDeBelgrano();
    const avisos: unknown[][] = [];
    const desde = Date.now();
    let resultado: Awaited<ReturnType<typeof conciliar>>;
    try {
      resultado = await conciliar(undefined, { warn: (...a) => avisos.push(a) });
    } finally {
      await candado.soltar();
    }
    // Esperó el candado (no se rindió en una espera corta) y el reintento vencido es uno solo.
    expect(Date.now() - desde).toBeGreaterThanOrEqual(ESPERA_DEL_CANDADO_DE_LA_LINEA_MS);
    const deLaFoto = avisos.filter((a) => JSON.stringify(a).includes(antes.id));
    expect(deLaFoto).toHaveLength(1);
    expect(JSON.stringify(deLaFoto[0])).toContain('"reintentos":1');
    expect(resultado.pendientes).toContain(antes.id);
    expect([...resultado.guardadas, ...resultado.fallidas]).not.toContain(antes.id);
    expect(resultado.guardadas).toContain(otraLinea.foto.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
    expect(await deLaConciliacion(observacionId)).toEqual([]);
    expect(await ampliaciones(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005 (T1-300): con un almacén que no responde, el candado de la línea queda libre mientras se espera (otra transacción lo consigue) y la foto sigue pendiente", async () => {
    const { observacionId, foto: antes } = await pendiente("almacen-colgado", "cortada", {
      usuario: USUARIOS.otraEmpresa,
      bien: { ramal: "c14", km: 248 },
    });
    let responder: () => void = () => {};
    const respuesta = new Promise<void>((resolver) => {
      responder = resolver;
    });
    let colgado: () => void = () => {};
    const consultando = new Promise<void>((resolver) => {
      colgado = resolver;
    });
    const corrida = conciliarFotosPendientes({
      db: entorno.db,
      almacen: {
        ...almacenDeLaConciliacion(),
        async consultar(clave) {
          if (clave === antes.clave) {
            colgado();
            await respuesta;
            throw new Error("El S3 no respondió");
          }
          return delReal().consultar(clave);
        },
      },
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + MINUTO)),
    });
    try {
      await consultando;
      // Con la consulta al almacén colgada, el candado de la línea de la foto se consigue enseguida.
      await entorno.dbAdmin.transaction().execute(async (trx) => {
        await sql`select set_config('lock_timeout', '200ms', true)`.execute(trx);
        await sql`select pg_advisory_xact_lock(hashtextextended(${"bienes.informe-conjunto/otra-concesionaria/belgrano"}, 0))`.execute(
          trx,
        );
      });
      expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
    } finally {
      responder();
    }
    const resultado = await corrida;
    expect(resultado.pendientes).toContain(antes.id);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
    expect(await deLaConciliacion(observacionId)).toEqual([]);
  });

  it("REQ-BIE-005 (T1-300): un error inesperado en una foto (no del almacén) no corta la corrida: la foto sigue pendiente, va al log y la corrida sigue con las demás y termina con error (no transitorio)", async () => {
    const rota = await pendiente("error-inesperado", "cortada");
    const sana = await pendiente("despues-del-error", "cortada");
    const avisos: unknown[][] = [];
    const almacen = almacenDeLaConciliacion();
    const error = await conciliarFotosPendientes({
      db: entorno.db,
      almacen: {
        ...almacen,
        consultar: async (clave) => {
          const consultado = await almacen.consultar(clave);
          // Un objeto que rompe el cálculo de la retención: el error no es del almacén ni `ErrorDeDominio`.
          return clave === rota.foto.clave && consultado
            ? { ...consultado, modificadoEn: new Date(Number.NaN) }
            : consultado;
        },
      },
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + MINUTO)),
      log: { warn: (...a: unknown[]) => avisos.push(a) },
    }).then(
      () => null,
      (e: unknown) => e,
    );
    // Un `RangeError` no es transitorio: la corrida termina, pero con error (revisión de la PR #402).
    expect(error).toBeInstanceOf(ConciliacionConErrores);
    const { resultado } = error as ConciliacionConErrores;
    expect(resultado.pendientes).toContain(rota.foto.id);
    expect(resultado.guardadas).toContain(sana.foto.id);
    expect(await filaDeFoto(rota.foto.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
    expect(await deLaConciliacion(rota.observacionId)).toEqual([]);
    const aviso = avisos.find((a) => JSON.stringify(a).includes(rota.foto.id));
    expect(aviso).toBeDefined();
    expect(JSON.stringify(avisos)).not.toContain(Buffer.from(rota.contenido).toString("base64"));
  });
});

describe("los errores por foto: transitorios y no transitorios (revisión de la PR #402)", () => {
  /** Un error como los de `pg` (`DatabaseError`): lo que cuenta es su `code` (SQLSTATE). */
  const errorDePostgres = (code: string) => Object.assign(new Error(`error simulado ${code}`), { code });

  /**
   * Una corrida en la que la transacción de la foto `rota` falla con `error` (un error que no es del almacén ni del
   * dominio: sale del cálculo de la retención, después de consultar esa clave), con un log que guarda cada nivel.
   */
  function corridaConUnaFotoRota(rota: { clave: string }, error: Error) {
    const almacen = almacenDeLaConciliacion();
    let laRota = false;
    const log = { warn: [] as unknown[][], error: [] as unknown[][] };
    const corrida = conciliarFotosPendientes({
      db: entorno.db,
      almacen: {
        ...almacen,
        consultar: async (clave) => {
          laRota = clave === rota.clave;
          return almacen.consultar(clave);
        },
        retencionMinimaDesde: (desde) => {
          if (laRota) throw error;
          return almacen.retencionMinimaDesde(desde);
        },
      },
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + MINUTO)),
      log: { warn: (...a: unknown[]) => log.warn.push(a), error: (...a: unknown[]) => log.error.push(a) },
    });
    return { corrida, log };
  }

  it("REQ-BIE-005: con un 42501 (permiso) simulado en una foto, la corrida concilia las demás, termina con error y deja en el log de error el id de la foto y el código, sin el contenido", async () => {
    const rota = await pendiente("permiso-denegado", "cortada");
    const sana = await pendiente("despues-del-permiso", "cortada");
    const { corrida, log } = corridaConUnaFotoRota(rota.foto, errorDePostgres("42501"));
    const error = await corrida.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConciliacionConErrores);
    expect(error).toBeInstanceOf(AggregateError);
    const conErrores = error as ConciliacionConErrores;
    expect(conErrores.errors).toHaveLength(1);
    expect(conErrores.errors[0]).toMatchObject({ code: "42501" });
    expect(conErrores.resultado.pendientes).toContain(rota.foto.id);
    expect(conErrores.resultado.guardadas).toContain(sana.foto.id);
    expect(await filaDeFoto(sana.foto.id)).toMatchObject({ estado: "guardada" });
    expect(await filaDeFoto(rota.foto.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
    expect(await deLaConciliacion(rota.observacionId)).toEqual([]);
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject({ fotoId: rota.foto.id, codigo: "42501" });
    expect(JSON.stringify(log)).not.toContain(Buffer.from(rota.contenido).toString("base64"));
  });

  it("REQ-BIE-005: con un 55P03 (lock_timeout) simulado en una foto, la corrida termina sin error, esa foto queda pendiente y las demás conciliadas", async () => {
    const ocupada = await pendiente("lock-timeout", "cortada");
    const sana = await pendiente("despues-del-lock-timeout", "cortada");
    const { corrida, log } = corridaConUnaFotoRota(ocupada.foto, errorDePostgres("55P03"));
    const resultado = await corrida;
    expect(resultado.pendientes).toContain(ocupada.foto.id);
    expect(resultado.guardadas).toContain(sana.foto.id);
    expect(await filaDeFoto(ocupada.foto.id)).toMatchObject({ estado: "pendiente", archivo_version: null });
    expect(log.error).toEqual([]);
    expect(log.warn.find((a) => JSON.stringify(a).includes(ocupada.foto.id))?.[0]).toMatchObject({
      fotoId: ocupada.foto.id,
      codigo: "55P03",
    });
  });

  /**
   * Lo que guarda pg-boss del error de un trabajo fallido (`serialize-error`): las propiedades propias del agregado y
   * de cada error de `errors`, con `name`, `message` y `stack`.
   */
  const serializado = (error: unknown): string => {
    const propias = (e: unknown): Record<string, unknown> =>
      e instanceof Error
        ? Object.fromEntries(Object.getOwnPropertyNames(e).map((k) => [k, (e as never)[k]]))
        : { valor: e };
    const agregado = error as AggregateError;
    return JSON.stringify({ ...propias(agregado), errors: agregado.errors.map(propias) });
  };

  it("REQ-BIE-005: el error con que termina la corrida no lleva el mensaje ni el detalle del error de la base (pg-boss lo guarda en pgboss.job.output): solo el id de la foto, el código y el nombre", async () => {
    const rota = await pendiente("integridad", "cortada");
    // Un 23502 de `pg` trae en `detail` la fila con sus valores; `where` y `table`, lo interno de la base.
    const integridad = Object.assign(new Error("error simulado 23502"), {
      name: "DatabaseError",
      code: "23502",
      detail: "Failing row contains (autor-con-nombre, foto-privada.jpg)",
      where: "función interna",
      table: "fotos_de_observacion",
    });
    const { corrida } = corridaConUnaFotoRota(rota.foto, integridad);
    const error = await corrida.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConciliacionConErrores);
    const conErrores = error as ConciliacionConErrores;
    expect(conErrores.errors).toHaveLength(1);
    expect(conErrores.errors[0]).toMatchObject({ code: "23502", fotoId: rota.foto.id, name: "DatabaseError" });
    const guardado = serializado(conErrores);
    for (const interno of [
      "error simulado 23502",
      "Failing row",
      "autor-con-nombre",
      "función interna",
      "fotos_de_observacion",
    ]) {
      expect(guardado).not.toContain(interno);
    }
  });

  it("REQ-BIE-005: un error del almacén que no es de red ni de timeout (AccessDenied 403) va al log de error con el id de la foto y el código; uno de red o un 503 va a warn. En los dos la foto sigue pendiente y la corrida termina sin error", async () => {
    const denegada = await pendiente("almacen-denegado", "cortada");
    const caida = await pendiente("almacen-caido", "cortada");
    const sana = await pendiente("almacen-sano", "cortada");
    const almacen = almacenDeLaConciliacion();
    const log = { warn: [] as unknown[][], error: [] as unknown[][] };
    const resultado = await conciliarFotosPendientes({
      db: entorno.db,
      almacen: {
        ...almacen,
        async consultar(clave) {
          if (clave === denegada.foto.clave) {
            throw Object.assign(new Error("Access Denied"), {
              name: "AccessDenied",
              $metadata: { httpStatusCode: 403 },
            });
          }
          if (clave === caida.foto.clave) {
            throw Object.assign(new Error("Service Unavailable"), {
              name: "ServiceUnavailable",
              $metadata: { httpStatusCode: 503 },
            });
          }
          return almacen.consultar(clave);
        },
      },
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + MINUTO)),
      log: { warn: (...a: unknown[]) => log.warn.push(a), error: (...a: unknown[]) => log.error.push(a) },
    });
    expect(resultado.pendientes).toEqual(expect.arrayContaining([denegada.foto.id, caida.foto.id]));
    expect(resultado.guardadas).toContain(sana.foto.id);
    expect(await filaDeFoto(denegada.foto.id)).toMatchObject({ estado: "pendiente" });
    expect(log.error).toHaveLength(1);
    expect(log.error[0]?.[0]).toMatchObject({ fotoId: denegada.foto.id, codigo: "AccessDenied" });
    expect(JSON.stringify(log.error)).not.toContain(caida.foto.id);
    expect(log.warn.find((a) => JSON.stringify(a).includes(caida.foto.id))).toBeDefined();
    expect(JSON.stringify(log)).not.toContain(Buffer.from(denegada.contenido).toString("base64"));
  });
});

describe("la tarea programada bienes.conciliar-fotos (T1-206)", () => {
  it("REQ-BIE-005: un almacén sin consultar hace fallar la fábrica con un error de configuración, al armar la tarea", () => {
    const { consultar: _, ...sinConsultar } = delReal();
    expect(() => crearTareaDeConciliarFotos({ almacen: sinConsultar })).toThrow(ConfiguracionInvalida);
  });

  it("REQ-BIE-005: un almacén con consultar pero sin retencionMinimaDesde hace fallar la fábrica al armar la tarea (T1-285)", () => {
    const { retencionMinimaDesde: _, ...sinRetencionMinima } = delReal();
    expect(() => crearTareaDeConciliarFotos({ almacen: sinRetencionMinima })).toThrow(ConfiguracionInvalida);
  });

  it("REQ-BIE-005: la tarea corre en el minuto 23 en la hora de Buenos Aires y llama al caso de uso con el almacén que recibe", async () => {
    const { observacionId, foto: antes } = await pendiente("tarea", "cortada");
    const recibidas: string[] = [];
    const tarea = crearTareaDeConciliarFotos({
      almacen: {
        ...delReal(),
        consultar: (clave) => {
          recibidas.push(clave);
          return delReal().consultar(clave);
        },
      },
      reloj: relojFijo(new Date(new Date(INICIO).getTime() + 2 * HORA)),
    });
    expect(tarea).toMatchObject({
      nombre: CONCILIAR_FOTOS,
      cron: "23 * * * *",
      zonaHoraria: "America/Argentina/Buenos_Aires",
    });
    expect(CONCILIAR_FOTOS).toBe("bienes.conciliar-fotos");
    await tarea.manejar({
      trabajoId: "trabajo-1",
      db: crearDb<object>(entorno.base.pool),
      senal: new AbortController().signal,
    });
    expect(recibidas).toContain(antes.clave);
    expect(await filaDeFoto(antes.id)).toMatchObject({ estado: "guardada" });
    expect(await deLaConciliacion(observacionId)).toHaveLength(1);
  });
});
