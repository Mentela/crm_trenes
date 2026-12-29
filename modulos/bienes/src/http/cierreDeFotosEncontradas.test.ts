// La salida para una foto que está en el almacén y no se puede asentar (T1-536; REQ-BIE-005; contrato 6.1.5 y 6.3.5; ADR
// 0002), por HTTP, con la app conectada como `crm_app` y contra PostgreSQL y MinIO reales, con dos buckets (ADR 0006). La
// conciliación no la marca porque la guardada con la que comprueba el almacén se perdió: la pide cerrar una persona y la
// confirma otra, por el mismo circuito que las perdidas. Cada test con su base: importa qué fotos `guardada` hay.
import { createHash, randomUUID } from "node:crypto";
import type { AlmacenS3 } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlesCercanosSinComprobar } from "../aplicacion/comprobacionDelAlmacen.ts";
import { conciliarFotosPendientes } from "../aplicacion/index.ts";
import {
  cruzarRegistros,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  textosDelRegistro,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { acortarElPlazoAlCerrar, servirSinTerminar } from "../lecturaLenta.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";

const HORA = 60 * 60 * 1000;
const CIERRES = "/bienes/cierres-de-fotos";
/** Un motivo que nombra a una persona: no puede salir de la tabla del pedido ni de la reservada (Ley 25.326). */
const MOTIVO = "La pisó Raúl Reservado con otro archivo";
const MOTIVO_DE_LA_RESPUESTA = "Según Marta Reservada hay que buscarla";

type Modo = "real" | "caida" | "cortada";
type Foto = { id: string; clave: string; huella: string; observacionId: string; bienId: string };
type Pedido = {
  id: string;
  estado: string;
  fotos: { fotoId: string; estado: string; hallazgo: string; encontrado: { version: string; huella: string | null } }[];
  controlesSalteados: { fotoId: string | null; hallazgo: string }[];
};

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
let subida: Modo = "real";
/** Reemplaza funciones del almacén de la API mientras no están vacías. */
let reemplazos: Partial<AlmacenS3> = {};
/** El almacén que usa la API: el real o, con la configuración equivocada, el de otro bucket. */
let deLaConfiguracion: AlmacenS3;
const elReal = () => real as NonNullable<typeof real>;
const otroBucket = async () => {
  const bucket = `crm-t1536-${randomUUID()}`;
  return { almacen: await elReal().enOtroBucket(bucket), directo: { ...elReal().directo, bucket } };
};

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
});
beforeEach(async () => {
  subida = "real";
  reemplazos = {};
  deLaConfiguracion = elReal().almacen;
  const elDeAhora = () => ({ ...deLaConfiguracion, ...reemplazos });
  const deLaApi: AlmacenS3 = {
    ...deLaConfiguracion,
    consultar: (clave) => elDeAhora().consultar(clave),
    versionesDe: (...args) => elDeAhora().versionesDe(...args),
    leer: (referencia) => elDeAhora().leer(referencia),
    urlFirmada: (referencia) => elDeAhora().urlFirmada(referencia),
    async subir(entrada) {
      if (subida === "caida") throw new Error("El S3 no responde");
      const guardado = await deLaConfiguracion.subir(entrada);
      if (subida === "cortada") throw new Error("Se cortó la conexión");
      return guardado;
    },
  };
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", { almacen: deLaApi });
});
afterEach(async () => {
  await entorno?.cerrar();
});
afterAll(async () => {
  await real?.detener();
});

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}
type Respuesta = Awaited<ReturnType<typeof pedir>>;
const falla = (respuesta: Respuesta, estado: number, codigo?: string) => {
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  if (codigo) expect(respuesta.json<{ codigo: string }>().codigo).toBe(codigo);
};
async function crear(usuario: Usuario, url: string, cuerpo: object, esperado = 201) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  falla(respuesta, esperado);
  return respuesta.json<{ id: string }>();
}

const contenido = (letra: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)]);
const huellaDe = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Una foto en un bien nuevo, un minuto después de la anterior: `real` la deja guardada; si no, pendiente. */
async function cargar(modo: Modo, letra: string, linea: "belgrano" | "urquiza" = "belgrano"): Promise<Foto> {
  entorno.reloj.avanzar(60_000);
  const bien = await crear(USUARIOS.concesionario, "/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación de prueba",
    ramal: linea === "belgrano" ? "c3" : "u1",
    km: 10,
  });
  const observacion = await crear(USUARIOS.concesionario, "/bienes/observaciones", {
    bienId: bien.id,
    texto: "El andén tiene el borde desprendido",
    datoDelAnexo: { campo: "estado", valor: "Bueno" },
  });
  const foto = {
    tipo: "image/jpeg",
    contenido: Buffer.from(contenido(letra)).toString("base64"),
    nombre: `foto-${letra}.jpg`,
    autor: "Ana Pérez (concesionario)",
    capturadaEn: "2027-03-09T10:30:00-03:00",
  };
  subida = modo;
  const url = `/bienes/observaciones/${observacion.id}/fotos`;
  await crear(USUARIOS.concesionario, url, { fotos: [foto] }, modo === "real" ? 200 : 502);
  subida = "real";
  const fila = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "archivo_clave", "huella"])
    .where("observacion_id", "=", observacion.id)
    .executeTakeFirstOrThrow();
  expect(fila.huella).toBe(huellaDe(contenido(letra)));
  return {
    id: fila.id,
    clave: String(fila.archivo_clave),
    huella: fila.huella,
    observacionId: observacion.id,
    bienId: bien.id,
  };
}
const perder = (foto: Foto) => marcarBorrado(elReal().directo, foto.clave);
/** Escribe en la clave de la foto sin pasar por la API, retenido como corresponde. */
const escribir = (
  { clave }: Foto,
  bytes: Uint8Array,
  opciones: { tipo?: string; sha256?: string } = { sha256: huellaDe(bytes) },
  directo = elReal().directo,
) =>
  escribirDirecto(directo, clave, bytes, {
    ...opciones,
    bloqueo: { modo: "COMPLIANCE", hasta: new Date(Date.now() + 25 * HORA) },
  });
const esperar = () => entorno.reloj.avanzar(2 * HORA + 60_000);

/** Una pendiente con su control más cercano perdido y una guardada sana de cada lado. */
async function conElControlPerdido(modo: Modo = "caida", linea: "belgrano" | "urquiza" = "belgrano") {
  await cargar("real", "anterior");
  const control = await cargar("real", "control");
  const pendiente = await cargar(modo, "pendiente", linea);
  await cargar("real", "posterior");
  await cargar("real", "ultima");
  await perder(control);
  esperar();
  return { control, pendiente };
}
/** Una pendiente cuyo único control anterior se perdió: solo queda sana la más reciente. */
async function sinNingunaSanaAntes(modo: Modo = "caida") {
  const control = await cargar("real", "control");
  const pendiente = await cargar(modo, "pendiente");
  await cargar("real", "ultima");
  await perder(control);
  esperar();
  return { control, pendiente };
}

const pedirCierre = (fotos: Foto[], usuario: Usuario = USUARIOS.concesionario) =>
  pedir(usuario, "POST", CIERRES, { motivo: MOTIVO, fotos: fotos.map((f) => f.id) });
async function pedido(...fotos: Foto[]) {
  const respuesta = await pedirCierre(fotos);
  falla(respuesta, 201);
  return respuesta.json<Pedido>();
}
const confirmar = (id: string, usuario: Usuario = USUARIOS.colega) =>
  pedir(usuario, "POST", `${CIERRES}/${id}/confirmacion`);
const conciliar = () => conciliarFotosPendientes({ db: entorno.db, almacen: elReal().almacen, reloj: entorno.reloj });
async function estados(...fotos: Foto[]) {
  const filas = await entorno.dbAdmin.selectFrom("bienes.fotos_de_observacion").select(["id", "estado"]).execute();
  return fotos.map((f) => filas.find((fila) => fila.id === f.id)?.estado);
}
async function auditoria() {
  const { rows } = await entorno.base.pool.query<{
    actor: string;
    accion: string;
    recurso: string;
    antes: Record<string, unknown> | null;
    despues: Record<string, unknown>;
  }>(
    `select actor, accion, recurso, antes, despues from auditoria.registro
      where accion like '%cierre-de-fotos'
         or accion in ('cerrar-fotos-perdidas', 'registrar-foto-guardada-perdida', 'marcar-foto-fallida')
      order by secuencia`,
  );
  return rows;
}
async function eventos() {
  const { rows } = await entorno.base.pool.query<{ tipo: string; datos: Record<string, unknown> }>(
    `select tipo, datos from eventos.outbox
      where tipo like 'bienes.cierre-de-fotos%' or tipo = 'bienes.foto-guardada-perdida' order by seq`,
  );
  return rows;
}
const todo = async () => ({ auditoria: await auditoria(), eventos: await eventos() });

describe("una foto que está en el almacén y no se puede asentar (T1-536)", () => {
  it("REQ-BIE-005: con otro contenido, la pide una persona y la confirma otra: queda fallida, el archivo no se toca y la auditoría dice qué se encontró", async () => {
    const { control, pendiente } = await conElControlPerdido();
    const otro = contenido("de otra cosa");
    const version = await escribir(pendiente, otro);
    // Nunca sola: la conciliación la ve y la deja pendiente, porque la guardada más cercana se perdió.
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    expect(await estados(pendiente)).toEqual(["pendiente"]);

    const creado = await pedido(pendiente);
    const encontrado = { version, huella: huellaDe(otro) };
    expect(creado).toMatchObject({
      estado: "abierto",
      motivo: MOTIVO,
      fotos: [{ fotoId: pendiente.id, estado: "pendiente", hallazgo: "otra-huella", encontrado }],
      controlesSalteados: [{ fotoId: control.id, hallazgo: "archivo-ausente" }],
    });
    falla(await confirmar(creado.id, USUARIOS.concesionario), 403, "separacion-de-funciones");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    const confirmado = await confirmar(creado.id);
    falla(confirmado, 200);
    expect(confirmado.json()).toMatchObject({
      estado: "confirmado",
      fotos: [{ fotoId: pendiente.id, estado: "fallida", hallazgo: "otra-huella", encontrado }],
    });
    // Fallida, sin versión: nunca guardada. El archivo sigue en su clave, con la misma versión y retenido.
    const fila = await entorno.dbAdmin
      .selectFrom("bienes.fotos_de_observacion")
      .select(["estado", "archivo_version"])
      .where("id", "=", pendiente.id)
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ estado: "fallida", archivo_version: null });
    expect(await elReal().almacen.consultar(pendiente.clave)).toMatchObject({ version, modoBloqueo: "COMPLIANCE" });
    expect(await elReal().almacen.versionesDe(pendiente.clave)).toHaveLength(1);

    const vista = {
      id: pendiente.id,
      clave: pendiente.clave,
      huella: pendiente.huella,
      respuestaDelAlmacen: {
        motivo: "otra-huella",
        version,
        huellas: { intencion: pendiente.huella, metadato: huellaDe(otro), recalculada: huellaDe(otro) },
      },
    };
    const registros = await auditoria();
    expect(registros.map((r) => [r.actor, r.accion, r.recurso])).toEqual([
      ["usuario:u-concesionario", "registrar-foto-guardada-perdida", `bienes.observacion/${control.observacionId}`],
      ["usuario:u-concesionario", "pedir-cierre-de-fotos", `bienes.cierre-de-fotos/${creado.id}`],
      ["usuario:u-colega", "confirmar-cierre-de-fotos", `bienes.cierre-de-fotos/${creado.id}`],
      ["usuario:u-colega", "cerrar-fotos-perdidas", `bienes.observacion/${pendiente.observacionId}`],
    ]);
    for (const { despues } of registros.slice(1)) {
      expect(despues).toMatchObject({ motivo: "[reservado]", fotos: [vista] });
      expect(await textosDelRegistro(entorno.dbAdmin, despues)).toEqual({ motivo: MOTIVO });
    }
    const publicados = await eventos();
    expect(publicados.map((e) => e.tipo)).toEqual([
      "bienes.foto-guardada-perdida",
      "bienes.cierre-de-fotos-pedido",
      "bienes.cierre-de-fotos-confirmado",
    ]);
    expect(publicados[2]?.datos).toMatchObject({
      estado: "confirmado",
      fotos: [{ fotoId: pendiente.id, hallazgo: "otra-huella" }],
    });
    expect(JSON.stringify([registros, publicados])).not.toMatch(/Raúl|foto-pendiente/);
    expect(await conciliar()).toEqual({ guardadas: [], fallidas: [], pendientes: [] });
  });

  it("REQ-BIE-005: los motivos del rechazo y del retiro van a la tabla reservada, no a la auditoría ni a los eventos", async () => {
    const { pendiente } = await conElControlPerdido();
    await escribir(pendiente, contenido("de otra cosa"));
    for (const [como, usuario, campo, accion] of [
      ["rechazo", USUARIOS.colega, "motivoDelRechazo", "rechazar-cierre-de-fotos"],
      ["retiro", USUARIOS.concesionario, "motivoDelRetiro", "retirar-cierre-de-fotos"],
    ] as const) {
      const { id } = await pedido(pendiente);
      const respuesta = await pedir(usuario, "POST", `${CIERRES}/${id}/${como}`, { motivo: MOTIVO_DE_LA_RESPUESTA });
      falla(respuesta, 200);
      expect(respuesta.json()).toMatchObject({ motivo: MOTIVO, [campo]: MOTIVO_DE_LA_RESPUESTA });
      const registro = (await auditoria()).find((r) => r.accion === accion);
      expect(registro?.despues).toMatchObject({ motivo: "[reservado]", [campo]: "[reservado]" });
      expect(await textosDelRegistro(entorno.dbAdmin, registro?.antes)).toEqual({ motivo: MOTIVO });
      expect(await textosDelRegistro(entorno.dbAdmin, registro?.despues)).toEqual({
        motivo: MOTIVO,
        [campo]: MOTIVO_DE_LA_RESPUESTA,
      });
    }
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(JSON.stringify(await todo())).not.toMatch(/Raúl|Marta/);
  });

  it("REQ-BIE-005: sin huella en el metadato, con otro tipo o con el informe inicial cerrado también sale, y dice cuál es", async () => {
    const { pendiente: sinHuella } = await conElControlPerdido();
    const deSinHuella = await escribir(sinHuella, contenido("pendiente"), {});
    const { pendiente: conOtroTipo } = await conElControlPerdido();
    const deOtroTipo = await escribir(conOtroTipo, contenido("pendiente"), {
      sha256: conOtroTipo.huella,
      tipo: "text/html",
    });
    const delArchivo = { version: deSinHuella, huella: sinHuella.huella };
    const creado = await pedido(sinHuella, conOtroTipo);
    const visto = new Map(creado.fotos.map((f) => [f.fotoId, [f.hallazgo, f.encontrado]]));
    expect(visto.get(sinHuella.id)).toEqual(["archivo-sin-huella", delArchivo]);
    expect(visto.get(conOtroTipo.id)).toEqual(["otro-tipo", { version: deOtroTipo, huella: conOtroTipo.huella }]);
    falla(await confirmar(creado.id), 200);
    expect(await estados(sinHuella, conOtroTipo)).toEqual(["fallida", "fallida"]);

    // Contrato 6.3.5: cerrado el informe de su línea no se asienta nada nuevo, aunque el archivo esté bien.
    const { pendiente: tarde } = await conElControlPerdido("cortada", "urquiza");
    falla(await pedirCierre([tarde]), 422, "foto-en-el-almacen");
    await crear(USUARIOS.concesionario, "/bienes/relevamientos", {
      bienId: tarde.bienId,
      existencia: "verificada",
      estadoFisico: "Bueno",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    });
    const informe = { linea: "urquiza", motivo: "Cierre del informe (contrato 6.1)" };
    await crear(USUARIOS.reservado, "/bienes/informes-conjuntos", informe);
    const deLaTarde = await pedido(tarde);
    expect(deLaTarde.fotos).toMatchObject([
      { hallazgo: "informe-inicial-cerrado", encontrado: { version: expect.any(String), huella: tarde.huella } },
    ]);
    falla(await confirmar(deLaTarde.id), 200);
    expect(await estados(tarde)).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: la que está bien no se cierra a mano aunque se haya perdido su control: la asienta la conciliación", async () => {
    const { pendiente } = await conElControlPerdido("cortada");
    const { pendiente: conOtroContenido } = await conElControlPerdido();
    await escribir(conOtroContenido, contenido("de otra cosa"));
    const respuesta = await pedirCierre([pendiente, conOtroContenido]);
    falla(respuesta, 422, "foto-en-el-almacen");
    expect(respuesta.json()).toMatchObject({ errores: [{ campo: `fotos/${pendiente.id}` }] });
    expect(await todo()).toEqual({ auditoria: [], eventos: [] });
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    expect(await estados(pendiente, conOtroContenido)).toEqual(["guardada", "pendiente"]);
  });

  it("REQ-BIE-005: con su control sano, la que tiene otro contenido la marca la conciliación y no se cierra a mano", async () => {
    await cargar("real", "control");
    const pendiente = await cargar("caida", "pendiente");
    await cargar("real", "ultima");
    await escribir(pendiente, contenido("de otra cosa"));
    esperar();
    falla(await pedirCierre([pendiente]), 422, "foto-en-el-almacen");
    expect((await conciliar()).fallidas).toEqual([pendiente.id]);
  });
});

describe("con qué se comprueba el almacén (T1-536; el criterio de T1-534)", () => {
  it("REQ-BIE-005: con el contenido registrado en su clave alcanza con la guardada más reciente; con otra cosa hace falta una sana de cada lado", async () => {
    const { pendiente } = await sinNingunaSanaAntes();
    await escribir(pendiente, contenido("de otra cosa"));
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    // El metadato dice que es el registrado, pero el contenido es otro: cuenta la huella recalculada.
    await escribir(pendiente, contenido("de otra cosa"), { sha256: pendiente.huella });
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    expect(await todo()).toEqual({ auditoria: [], eventos: [] });

    const version = await escribir(pendiente, contenido("pendiente"), {});
    const { id, fotos } = await pedido(pendiente);
    expect(fotos).toMatchObject([
      { hallazgo: "archivo-sin-huella", encontrado: { version, huella: pendiente.huella } },
    ]);
    falla(await confirmar(id), 200);
    expect(await estados(pendiente)).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: lo mismo sin la retención exigida, y se confirma aunque la perdida haya vuelto", async () => {
    const { control, pendiente } = await sinNingunaSanaAntes();
    const version = await escribirDirecto(elReal().directo, pendiente.clave, contenido("pendiente"), {
      sha256: pendiente.huella,
    });
    const { id, fotos } = await pedido(pendiente);
    const encontrado = { version, huella: pendiente.huella };
    expect(fotos).toMatchObject([{ hallazgo: "sin-retencion-compliance", encontrado }]);
    // Con el control otra vez sano ya no hace falta leer el contenido para comprobar el almacén: se lee para comparar.
    const versionDelControl = await versionGuardada(control);
    reemplazos = {
      consultar: async (clave) => {
        if (clave !== control.clave) return elReal().almacen.consultar(clave);
        const sana = await elReal().almacen.consultar((await laUltima()).clave);
        return sana && { ...sana, version: versionDelControl };
      },
    };
    falla(await confirmar(id), 200);
    expect(await estados(pendiente)).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: con la guardada más reciente perdida no se cierra nada, aunque el archivo sea el registrado", async () => {
    await cargar("real", "control");
    const pendiente = await cargar("caida", "pendiente");
    const ultima = await cargar("real", "ultima");
    await perder(ultima);
    await escribir(pendiente, contenido("pendiente"), {});
    esperar();
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    expect(await todo()).toEqual({ auditoria: [], eventos: [] });
  });

  it("REQ-BIE-005: con el almacén de otro bucket no se pide ni se confirma ninguna, y con el correcto sí", async () => {
    const { pendiente } = await conElControlPerdido();
    const otra = contenido("de otra cosa");
    const version = await escribir(pendiente, otra);
    const equivocado = await otroBucket();
    await escribir(pendiente, contenido("del otro bucket"), undefined, equivocado.directo);
    // El otro bucket tiene algo en esa clave, pero ninguna de las guardadas.
    deLaConfiguracion = equivocado.almacen;
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    // Con la API ya subiendo al equivocado, la más reciente está ahí y las de antes no: falta una sana de un lado.
    await cargar("real", "guardada en el otro");
    esperar();
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    expect(await todo()).toEqual({ auditoria: [], eventos: [] });

    // El que se pidió con el almacén correcto tampoco se confirma con el equivocado.
    deLaConfiguracion = elReal().almacen;
    await cargar("real", "de nuevo en el correcto");
    esperar();
    const { id, fotos } = await pedido(pendiente);
    expect(fotos).toMatchObject([{ encontrado: { version, huella: huellaDe(otra) } }]);
    const antes = await todo();
    deLaConfiguracion = equivocado.almacen;
    falla(await confirmar(id), 503, "almacen-sin-comprobar");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await todo()).toEqual(antes);
    deLaConfiguracion = elReal().almacen;
    falla(await confirmar(id), 200);
    expect(await estados(pendiente)).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: si no se puede leer el contenido, 503 y no se cierra nada", async () => {
    const { pendiente } = await conElControlPerdido();
    await escribir(pendiente, contenido("de otra cosa"));
    reemplazos = {
      urlFirmada: async () => {
        throw new Error("El S3 no responde");
      },
    };
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    expect(await todo()).toEqual({ auditoria: [], eventos: [] });
  });

  async function versionGuardada(foto: Foto): Promise<string> {
    const fila = await entorno.dbAdmin
      .selectFrom("bienes.fotos_de_observacion")
      .select("archivo_version")
      .where("id", "=", foto.id)
      .executeTakeFirstOrThrow();
    return String(fila.archivo_version);
  }
  const laUltima = async () => {
    const fila = await entorno.dbAdmin
      .selectFrom("bienes.fotos_de_observacion")
      .select("archivo_clave")
      .where("estado", "=", "guardada")
      .orderBy("intentada_en", "desc")
      .limit(1)
      .executeTakeFirstOrThrow();
    return { clave: String(fila.archivo_clave) };
  };
});

describe("al confirmar, lo mismo que al pedir (T1-536)", () => {
  it("REQ-BIE-005: con otro hallazgo, otra versión u otro contenido, 409 y no se cierra nada", async () => {
    const { pendiente } = await conElControlPerdido();
    const otro = contenido("de otra cosa");
    await escribir(pendiente, otro);
    const { id } = await pedido(pendiente);
    const antes = await todo();
    for (const [bytes, opciones] of [
      // Los mismos bytes en otra versión: el hallazgo y la huella son iguales.
      [otro, { sha256: huellaDe(otro) }],
      [contenido("de una tercera"), { sha256: huellaDe(contenido("de una tercera")) }],
      [contenido("pendiente"), {}],
    ] as const) {
      await escribir(pendiente, bytes, opciones);
      const respuesta = await confirmar(id);
      falla(respuesta, 409, "foto-con-otro-hallazgo");
      expect(respuesta.json()).toMatchObject({ errores: [{ campo: `fotos/${pendiente.id}` }] });
    }
    await perder(pendiente);
    falla(await confirmar(id), 409, "foto-con-otro-hallazgo");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await todo()).toEqual(antes);
    const rechazo = { motivo: MOTIVO_DE_LA_RESPUESTA };
    falla(await pedir(USUARIOS.colega, "POST", `${CIERRES}/${id}/rechazo`, rechazo), 200);
  });

  it("REQ-BIE-005: si el bien vuelve a admitir la foto mientras se confirma, 409 y no se cierra: la asienta la conciliación", async () => {
    const { pendiente } = await conElControlPerdido("cortada");
    const cambiarLaClase = async (clase: string) => {
      const url = `/bienes/inventario/${pendiente.bienId}`;
      const { version } = (await pedir(USUARIOS.concesionario, "GET", url)).json<{ version: number }>();
      falla(await pedir(USUARIOS.concesionario, "PATCH", url, { version, clase }), 200);
    };
    await cambiarLaClase("incorporado");
    const { id, fotos } = await pedido(pendiente);
    expect(fotos).toMatchObject([{ hallazgo: "bien-no-transferido", encontrado: { huella: pendiente.huella } }]);
    // Cambia después de mirar el almacén y antes de cerrar: la confirmación espera la fila del pedido.
    const cliente = await entorno.base.pool.connect();
    let confirmando: ReturnType<typeof confirmar>;
    try {
      await cliente.query("begin");
      await cliente.query("select 1 from bienes.pedidos_de_cierre_de_fotos where id = $1 for update", [id]);
      confirmando = confirmar(id);
      await expect
        .poll(
          async () =>
            (
              await entorno.base.pool.query(
                `select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
                  where not l.granted and a.datname = current_database()`,
              )
            ).rowCount,
          { interval: 20, timeout: 15_000 },
        )
        .toBeGreaterThan(0);
      await cambiarLaClase("transferido");
    } finally {
      await cliente.query("rollback");
      cliente.release();
    }
    falla(await confirmando, 409, "foto-con-otro-hallazgo");
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    // Pedida de nuevo, está bien: la resuelve la conciliación.
    falla(await confirmar(id), 422, "foto-en-el-almacen");
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    expect(await estados(pendiente)).toEqual(["guardada"]);
  });

  it("REQ-BIE-005: la base tampoco deja que responda quien pidió, ni confirmar con la foto sin cerrar, ni cambiar lo encontrado", async () => {
    const { pendiente } = await conElControlPerdido();
    await escribir(pendiente, contenido("de otra cosa"));
    const { id } = await pedido(pendiente);
    const responder = (quien: string) =>
      entorno.db
        .updateTable("bienes.pedidos_de_cierre_de_fotos")
        .set({ estado: "confirmado", respondido_por: quien, respondido_en: new Date() })
        .where("id", "=", id)
        .execute();
    await expect(responder("usuario:u-colega")).rejects.toMatchObject({ code: "23514" });
    await entorno.dbAdmin
      .updateTable("bienes.fotos_de_observacion")
      .set({ estado: "fallida" })
      .where("id", "=", pendiente.id)
      .execute();
    await expect(responder(" usuario:U-Concesionario")).rejects.toMatchObject({ constraint: "responde_otra_persona" });
    await expect(
      entorno.base.pool.query("update bienes.fotos_de_pedido_de_cierre set version_encontrada = 'otra'"),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("REQ-BIE-005: el cierre, su auditoría y su evento van en la misma transacción: si uno falla, no queda ninguno", async () => {
    const { pendiente } = await conElControlPerdido();
    await escribir(pendiente, contenido("de otra cosa"));
    const { id } = await pedido(pendiente);
    const antes = await todo();
    await entorno.base.pool.query(`
      create schema cruce;
      create function cruce.fallar() returns trigger language plpgsql as $$
      begin raise exception 'El outbox no responde'; end $$;
      create trigger cruce_fallar before insert on eventos.outbox for each row
        when (new.tipo = 'bienes.cierre-de-fotos-confirmado') execute function cruce.fallar()`);
    falla(await confirmar(id), 500);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    expect(await todo()).toEqual(antes);
    await entorno.base.pool.query("drop trigger cruce_fallar on eventos.outbox");
    falla(await confirmar(id), 200);
  });
});

describe("dos pedidos a la vez que saltean las mismas guardadas (T1-536)", () => {
  it("REQ-BIE-005: en orden inverso no se traban entre sí: 201 los dos, y cada perdida se registra una vez", async () => {
    await cargar("real", "primera");
    const laQueLaPrecede = await cargar("real", "perdida 0");
    const deAntes = await cargar("caida", "de antes");
    const perdidas = [laQueLaPrecede, await cargar("real", "perdida 1"), await cargar("real", "perdida 2")];
    // La de antes las encuentra en este orden (su control, y después hacia adelante), y la de después, en el inverso.
    const deDespues = await cargar("caida", "de después");
    await cargar("real", "ultima");
    for (const perdida of perdidas) await perder(perdida);
    esperar();
    await cruzarRegistros(entorno.base.pool, "fotos_guardadas_perdidas");
    const respuestas = await Promise.all([pedirCierre([deAntes]), pedirCierre([deDespues], USUARIOS.colega)]);
    expect(respuestas.map((r) => [r.statusCode, r.statusCode === 201 ? "" : r.body])).toEqual([
      [201, ""],
      [201, ""],
    ]);
    const ids = perdidas.map((p) => p.id).sort();
    for (const respuesta of respuestas) {
      expect(
        respuesta
          .json<Pedido>()
          .controlesSalteados.map((c) => c.fotoId)
          .sort(),
      ).toEqual(ids);
    }
    const registradas = (await auditoria()).filter((r) => r.accion === "registrar-foto-guardada-perdida");
    expect(registradas.map((r) => r.despues.fotoId).sort()).toEqual(ids);
    expect((await eventos()).filter((e) => e.tipo === "bienes.foto-guardada-perdida")).toHaveLength(3);
  });
});

describe("la huella del archivo encontrado y los controles del cierre (T1-565)", () => {
  /** Dos pendientes seguidas que comparten el control perdido, con una guardada sana de cada lado. */
  async function dosConElControlPerdido() {
    await cargar("real", "anterior");
    const control = await cargar("real", "control");
    const [una, otra] = [await cargar("caida", "una"), await cargar("caida", "otra")];
    await cargar("real", "ultima");
    await perder(control);
    esperar();
    return [una, otra] as const;
  }
  /** Lo que la auditoría dice que respondió el almacén por cada foto. */
  async function auditadas(accion: string) {
    const registro = (await auditoria()).find((r) => r.accion === accion);
    const fotos = registro?.despues.fotos as { id: string; respuestaDelAlmacen: object }[];
    return Object.fromEntries(fotos.map((f) => [f.id, f.respuestaDelAlmacen]));
  }

  it("REQ-BIE-005: sin metadato y más larga que la registrada, el pedido y la auditoría llevan la huella y el tamaño del archivo entero; si pasa el máximo, su tamaño y el tope, sin huella", async () => {
    const [cabe, pasa] = await dosConElControlPerdido();
    const MAXIMO = 100;
    const [enElMaximo, grande] = [new Uint8Array(MAXIMO).fill(0x41), new Uint8Array(MAXIMO + 1).fill(0x42)];
    const versiones = [await escribir(cabe, enElMaximo, {}), await escribir(pasa, grande, {})];
    entorno.dependencias.tamanoMaximoDeArchivo = MAXIMO;
    const creado = await pedido(cabe, pasa);
    expect(new Map(creado.fotos.map((f) => [f.fotoId, [f.hallazgo, f.encontrado]]))).toEqual(
      new Map([
        [cabe.id, ["archivo-sin-huella", { version: versiones[0], huella: huellaDe(enElMaximo) }]],
        [pasa.id, ["archivo-sin-huella", { version: versiones[1], huella: null }]],
      ]),
    );
    falla(await confirmar(creado.id), 200);
    expect(await estados(cabe, pasa)).toEqual(["fallida", "fallida"]);
    const motivo = "archivo-sin-huella";
    const esperadas = {
      [cabe.id]: {
        motivo,
        version: versiones[0],
        huellas: { intencion: cabe.huella, metadato: null, recalculada: huellaDe(enElMaximo) },
        tamano: MAXIMO,
      },
      [pasa.id]: {
        motivo,
        version: versiones[1],
        huellas: { intencion: pasa.huella, metadato: null, recalculada: null },
        tamano: MAXIMO + 1,
        topeDeLectura: MAXIMO,
      },
    };
    expect(await auditadas("pedir-cierre-de-fotos")).toEqual(esperadas);
    expect(await auditadas("confirmar-cierre-de-fotos")).toEqual(esperadas);
  });

  it("REQ-BIE-005: es otra huella si no coincide el contenido, aunque el metadato diga que sí, y si no coincide el metadato, aunque el contenido sí", async () => {
    const [porElContenido, porElMetadato] = await dosConElControlPerdido();
    const otro = contenido("de otra cosa");
    await escribir(porElContenido, otro, { sha256: porElContenido.huella });
    await escribir(porElMetadato, contenido("otra"), { sha256: huellaDe(otro) });
    const { fotos } = await pedido(porElContenido, porElMetadato);
    expect(new Map(fotos.map((f) => [f.fotoId, [f.hallazgo, f.encontrado.huella]]))).toEqual(
      new Map([
        [porElContenido.id, ["otra-huella", huellaDe(otro)]],
        [porElMetadato.id, ["otra-huella", porElMetadato.huella]],
      ]),
    );
  });

  it("REQ-BIE-005: si el archivo cambia entre que se mira su retención y se lee, 503 y no se cierra nada", async () => {
    const { pendiente } = await conElControlPerdido();
    await escribir(pendiente, contenido("de otra cosa"));
    let miradas = 0;
    reemplazos = {
      consultar: async (clave) => {
        const consultado = await elReal().almacen.consultar(clave);
        // Lo que se miró ya no es lo que está en la clave cuando se lee.
        if (clave === pendiente.clave && ++miradas === 1) await escribir(pendiente, contenido("de una tercera"));
        return consultado;
      },
    };
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    expect(miradas).toBe(2);
    expect(await todo()).toEqual({ auditoria: [], eventos: [] });
    // Sin cambios en el medio, sale. Con otro contenido y su metadato el historial no se mira: no importa cuántas
    // versiones tenga la clave.
    reemplazos = {
      versionesDe: async () => {
        throw new Error("tiene más de 100 versiones y marcas de borrado");
      },
    };
    const { id } = await pedido(pendiente);
    const rechazo = { motivo: MOTIVO_DE_LA_RESPUESTA };
    falla(await pedir(USUARIOS.colega, "POST", `${CIERRES}/${id}/rechazo`, rechazo), 200);
    // Sin metadato, sí: 503.
    await escribir(pendiente, contenido("de otra cosa"), {});
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
  });

  it("REQ-BIE-005: un motivo que la base no puede guardar da 422 al pedir, al rechazar y al retirar", async () => {
    const { pendiente } = await conElControlPerdido();
    await escribir(pendiente, contenido("de otra cosa"));
    const { id } = await pedido(pendiente);
    const antes = await todo();
    // Un carácter nulo y medio par de un carácter de dos partes.
    for (const motivo of ["con un nulo \u0000 adentro", "cortado \ud83d"]) {
      const cuerpo = { motivo, fotos: [pendiente.id] };
      falla(await pedir(USUARIOS.concesionario, "POST", CIERRES, cuerpo), 422, "cierre-incompleto");
      falla(await pedir(USUARIOS.colega, "POST", `${CIERRES}/${id}/rechazo`, { motivo }), 422, "cierre-incompleto");
      falla(
        await pedir(USUARIOS.concesionario, "POST", `${CIERRES}/${id}/retiro`, { motivo }),
        422,
        "cierre-incompleto",
      );
    }
    expect(await todo()).toEqual(antes);
  });

  it("REQ-BIE-005: el plazo de 30 segundos es del pedido y no de cada foto: vencido con la primera, la segunda ya no se lee", async () => {
    const dos = await dosConElControlPerdido();
    for (const foto of dos) await escribir(foto, contenido("de otra cosa"));
    let ahora = Date.now();
    const reloj = vi.spyOn(Date, "now").mockImplementation(() => ahora);
    try {
      const plazos: number[] = [];
      let tarda = 20_000;
      reemplazos = {
        // La URL dura lo que queda del plazo. El tiempo pasa mientras se lee cada una.
        urlFirmada: async (referencia) => {
          plazos.push(referencia.expiraEnSegundos ?? 0);
          ahora += tarda;
          // Con el plazo vencido queda 1 ms: que pase antes de leer.
          if (plazos.at(-1) === 1) await new Promise((seguir) => setTimeout(seguir, 20));
          return elReal().almacen.urlFirmada({ ...referencia, expiraEnSegundos: 60 });
        },
      };
      await pedido(...dos);
      expect(plazos).toEqual([30, 10]);

      const { rows } = await entorno.base.pool.query("select id from bienes.pedidos_de_cierre_de_fotos");
      plazos.length = 0;
      tarda = 31_000;
      falla(await confirmar(rows[0].id), 503, "almacen-sin-comprobar");
      expect(plazos).toEqual([30, 1]);
      expect(await estados(...dos)).toEqual(["pendiente", "pendiente"]);
    } finally {
      reloj.mockRestore();
    }
  });

  it("REQ-BIE-005: una más larga que la registrada que no se termina de bajar en el plazo se cierra por su tamaño, y se confirma aunque la huella se sepa en una sola de las dos lecturas", async () => {
    const [lentaAlPedir, lentaAlConfirmar] = await dosConElControlPerdido();
    const larga = new Uint8Array(500).fill(0x41);
    const de = new Map<string, string>();
    for (const foto of [lentaAlPedir, lentaAlConfirmar]) de.set(foto.id, await escribir(foto, larga, {}));
    const sinTerminar = await servirSinTerminar();
    const plazo = acortarElPlazoAlCerrar();
    const lenta = (foto: Foto, largo = larga.length) => {
      reemplazos = {
        urlFirmada: async (referencia) =>
          referencia.clave === foto.clave ? sinTerminar.url(largo) : elReal().almacen.urlFirmada(referencia),
      };
    };
    try {
      lenta(lentaAlPedir);
      const creado = await pedido(lentaAlPedir, lentaAlConfirmar);
      expect(new Map(creado.fotos.map((f) => [f.fotoId, [f.hallazgo, f.encontrado]]))).toEqual(
        new Map([
          [lentaAlPedir.id, ["archivo-sin-huella", { version: de.get(lentaAlPedir.id), huella: null }]],
          [
            lentaAlConfirmar.id,
            ["archivo-sin-huella", { version: de.get(lentaAlConfirmar.id), huella: huellaDe(larga) }],
          ],
        ]),
      );
      // Con otro tamaño no es lo que se pidió, aunque no se sepa ninguna de las dos huellas.
      lenta(lentaAlPedir, larga.length + 1);
      falla(await confirmar(creado.id), 409, "foto-con-otro-hallazgo");
      lenta(lentaAlConfirmar);
      falla(await confirmar(creado.id), 200);
      expect(await estados(lentaAlPedir, lentaAlConfirmar)).toEqual(["fallida", "fallida"]);
      const vista = (foto: Foto, entera: boolean) => ({
        motivo: "archivo-sin-huella",
        version: de.get(foto.id),
        huellas: { intencion: foto.huella, metadato: null, recalculada: entera ? huellaDe(larga) : null },
        tamano: larga.length,
        ...(entera ? {} : { lecturaIncompleta: "plazo-vencido" }),
      });
      expect(await auditadas("pedir-cierre-de-fotos")).toEqual({
        [lentaAlPedir.id]: vista(lentaAlPedir, false),
        [lentaAlConfirmar.id]: vista(lentaAlConfirmar, true),
      });
      expect(await auditadas("confirmar-cierre-de-fotos")).toEqual({
        [lentaAlPedir.id]: vista(lentaAlPedir, true),
        [lentaAlConfirmar.id]: vista(lentaAlConfirmar, false),
      });
    } finally {
      plazo.mockRestore();
      await sinTerminar.cerrar();
    }
  });

  it("REQ-BIE-005: una lenta que gasta el plazo del pedido no hace que la siguiente se cierre sin mirarla: 503", async () => {
    const [lenta, siguiente] = await dosConElControlPerdido();
    await escribir(lenta, new Uint8Array(500).fill(0x41), {});
    await escribir(siguiente, contenido("pendiente"), {});
    const sinTerminar = await servirSinTerminar();
    const plazo = acortarElPlazoAlCerrar();
    let ahora = Date.now();
    const reloj = vi.spyOn(Date, "now").mockImplementation(() => ahora);
    const leidas: string[] = [];
    try {
      reemplazos = {
        urlFirmada: async (referencia) => {
          leidas.push(referencia.clave);
          if (referencia.clave === lenta.clave) {
            ahora += 31_000;
            return sinTerminar.url(500);
          }
          await new Promise((seguir) => setTimeout(seguir, 20));
          return elReal().almacen.urlFirmada({ ...referencia, expiraEnSegundos: 60 });
        },
      };
      falla(await pedirCierre([lenta, siguiente]), 503, "almacen-sin-comprobar");
      expect(leidas).toEqual([lenta.clave, siguiente.clave]);
      expect(await todo()).toEqual({ auditoria: [], eventos: [] });
    } finally {
      reloj.mockRestore();
      plazo.mockRestore();
      await sinTerminar.cerrar();
    }
  });
});
