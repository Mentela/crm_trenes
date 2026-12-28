// El cierre manual de las fotos perdidas por HTTP (T1-398; REQ-BIE-005; contrato 6.1.5, 6.3.5 y 9.6.7; ADR 0002), contra
// PostgreSQL y MinIO reales (ADR 0006): lo pide un usuario del concesionario, lo confirma otro, y el almacén se comprueba
// las dos veces. Cada test con su base: la comprobación previa depende de qué fotos `guardada` hay.
import { createHash } from "node:crypto";
import type { AlmacenS3 } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FallaSistemicaDelAlmacen } from "../aplicacion/comprobacionDelAlmacen.ts";
import { conciliarFotosPendientes } from "../aplicacion/index.ts";
import { MAXIMO_DE_FOTOS_POR_CIERRE } from "../dominio/cierreDeFotos.ts";
import {
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  textosDelRegistro,
  USUARIOS,
} from "../entorno.test-utils.ts";
import { escribirDirecto, marcarBorrado } from "../s3Directo.test-utils.ts";

const HORA = 60 * 60 * 1000;
const CIERRES = "/bienes/cierres-de-fotos";
const SIN_CONCILIAR = "/bienes/fotos-sin-conciliar";
const MOTIVO = "El teléfono con las fotos se rompió y no hay copia";
/** Lo que lleva la auditoría en lugar de un motivo: su texto está en la tabla reservada (T1-536; Ley 25.326). */
const RESERVADO = "[reservado]";

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
let subida: "real" | "caida" | "cortada" = "real";
/** Reemplaza `consultar` del almacén de la API mientras no es nulo. */
let consultar: AlmacenS3["consultar"] | null = null;
/** El almacén que usa la API: el real o, con la configuración equivocada, el de otro bucket. */
let deLaConfiguracion: AlmacenS3;
/** `ARCHIVOS_RETENCION_DIAS` de la API, si no es la de siempre (T1-400). */
let diasDeRetencion: number | null = null;
const elReal = () => real as NonNullable<typeof real>;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
});
beforeEach(async () => {
  subida = "real";
  consultar = null;
  diasDeRetencion = null;
  const { almacen } = elReal();
  deLaConfiguracion = almacen;
  const deLaApi: AlmacenS3 = {
    ...almacen,
    consultar: (clave) => (consultar ?? deLaConfiguracion.consultar)(clave),
    retencionMinimaDesde: (desde) =>
      diasDeRetencion === null
        ? almacen.retencionMinimaDesde(desde)
        : new Date(desde.getTime() + diasDeRetencion * 24 * HORA),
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

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: object, esperado = 201) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(esperado);
  return respuesta.json<{ id: string }>();
}

const contenido = (letra: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)]);
const huella = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const comoFoto = (letra: string) => ({
  tipo: "image/jpeg",
  contenido: Buffer.from(contenido(letra)).toString("base64"),
  nombre: `foto-${letra}.jpg`,
  autor: "Ana Pérez (concesionario)",
  capturadaEn: "2027-03-09T10:30:00-03:00",
});

type Lugar = { usuario?: Usuario; linea?: string; ramal?: string };
type Foto = { id: string; clave: string; contenido: Uint8Array; huella: string; observacionId: string; bienId: string };
let kilometro = 0;

/** Un pedido con esas fotos en un bien nuevo: `real` las deja guardadas; los otros modos, pendientes. */
async function cargar(modo: typeof subida, letras: string[], lugar: Lugar = {}): Promise<Foto[]> {
  const { usuario = USUARIOS.concesionario, linea = "belgrano", ramal = "c3" } = lugar;
  kilometro++;
  const bien = await crear(usuario, "/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación de prueba",
    ramal,
    km: 10 + kilometro / 10,
  });
  const observacion = await crear(usuario, "/bienes/observaciones", {
    bienId: bien.id,
    texto: "El andén tiene el borde desprendido",
    datoDelAnexo: { campo: "estado", valor: "Bueno" },
  });
  subida = modo;
  const url = `/bienes/observaciones/${observacion.id}/fotos`;
  await crear(usuario, url, { fotos: letras.map(comoFoto) }, modo === "real" ? 200 : 502);
  subida = "real";
  const filas = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "archivo_clave", "huella"])
    .where("observacion_id", "=", observacion.id)
    .execute();
  return letras.map((letra) => {
    const fila = filas.find((f) => f.huella === huella(contenido(letra)));
    if (!fila) throw new Error(`falta la foto ${letra}`);
    return {
      id: fila.id,
      clave: String(fila.archivo_clave),
      contenido: contenido(letra),
      huella: fila.huella,
      observacionId: observacion.id,
      bienId: bien.id,
    };
  });
}

async function cargarUna(modo: typeof subida, letra: string, lugar: Lugar = {}): Promise<Foto> {
  const [foto] = await cargar(modo, [letra], lugar);
  if (!foto) throw new Error("falta la foto");
  return foto;
}

/** Una foto guardada (con qué comprobar el almacén) y una perdida hace dos horas y un minuto. */
async function conUnaPerdida(lugar: Lugar = {}) {
  await cargarUna("real", "guardada");
  const perdida = await cargarUna("caida", "perdida", lugar);
  entorno.reloj.avanzar(2 * HORA + 60_000);
  return perdida;
}

async function estados(fotos: { id: string }[]) {
  const filas = await entorno.dbAdmin.selectFrom("bienes.fotos_de_observacion").select(["id", "estado"]).execute();
  return fotos.map((f) => filas.find((fila) => fila.id === f.id)?.estado);
}

const pedirCierre = (
  fotos: { id: string }[],
  usuario: Usuario = USUARIOS.concesionario,
  motivo: string | null = MOTIVO,
) => pedir(usuario, "POST", CIERRES, { motivo, fotos: fotos.map((f) => f.id) });
const confirmar = (id: string, usuario: Usuario = USUARIOS.colega) =>
  pedir(usuario, "POST", `${CIERRES}/${id}/confirmacion`);
const rechazar = (
  id: string,
  usuario: Usuario = USUARIOS.colega,
  motivo: string | null = "Falta buscarla en la copia",
) => pedir(usuario, "POST", `${CIERRES}/${id}/rechazo`, { motivo });
const retirar = (
  id: string,
  usuario: Usuario = USUARIOS.concesionario,
  motivo: string | null = "Aparecieron en la copia del teléfono",
) => pedir(usuario, "POST", `${CIERRES}/${id}/retiro`, { motivo });

async function pedido(fotos: { id: string }[], usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedirCierre(fotos, usuario);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json<{ id: string } & Record<string, unknown>>();
}

type Respuesta = Awaited<ReturnType<typeof pedir>>;
const falla = (respuesta: Respuesta, estado: number, codigo?: string) => {
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  if (codigo) expect(respuesta.json<{ codigo: string }>().codigo).toBe(codigo);
};

/** Los registros de la auditoría del cierre y del worker sobre las fotos, en orden. */
async function auditoria() {
  const { rows } = await entorno.base.pool.query<{ actor: string; accion: string; recurso: string; despues: unknown }>(
    `select actor, accion, recurso, despues from auditoria.registro
      where accion like '%cierre-de-fotos' or accion in ('cerrar-fotos-perdidas', 'marcar-foto-fallida')
      order by secuencia`,
  );
  return rows;
}
async function eventos() {
  const { rows } = await entorno.base.pool.query<{ tipo: string; datos: Record<string, unknown> }>(
    "select tipo, datos from eventos.outbox where tipo like 'bienes.cierre-de-fotos%' order by seq",
  );
  return rows;
}
const cuantosPedidos = async () =>
  (await entorno.dbAdmin.selectFrom("bienes.pedidos_de_cierre_de_fotos").select("id").execute()).length;

const conciliar = () => conciliarFotosPendientes({ db: entorno.db, almacen: elReal().almacen, reloj: entorno.reloj });

describe("el cierre manual de fotos perdidas, de punta a punta (T1-398)", () => {
  it("REQ-BIE-005: con la línea frenada por 11 perdidas, el cierre confirmado las deja fallidas y la corrida siguiente asienta la sana", async () => {
    await cargarUna("real", "guardada");
    const letras = Array.from({ length: 11 }, (_, i) => `perdida-${i}`);
    const perdidas = [...(await cargar("caida", letras.slice(0, 10))), ...(await cargar("caida", letras.slice(10)))];
    const sana = await cargarUna("cortada", "sana");
    entorno.reloj.avanzar(2 * HORA + 60_000);
    await expect(conciliar()).rejects.toBeInstanceOf(FallaSistemicaDelAlmacen);
    expect(new Set(await estados([...perdidas, sana]))).toEqual(new Set(["pendiente"]));

    const { id } = await pedido(perdidas);
    expect(new Set(await estados(perdidas))).toEqual(new Set(["pendiente"]));
    const confirmado = await confirmar(id);
    falla(confirmado, 200);
    expect(confirmado.json()).toMatchObject({ estado: "confirmado", respondidoPor: "usuario:u-colega" });
    expect(new Set(await estados(perdidas))).toEqual(new Set(["fallida"]));
    expect(await estados([sana])).toEqual(["pendiente"]);

    expect(await conciliar()).toEqual({ guardadas: [sana.id], fallidas: [], pendientes: [] });
  });

  it("REQ-BIE-005: con el informe inicial cerrado, la perdida que no se puede reenviar se cierra a mano", async () => {
    const perdida = await conUnaPerdida();
    await entorno.base.pool.query(
      `insert into bienes.informes_conjuntos (id, empresa_id, linea, contenido, bienes, en_discrepancia, cerrado_por,
         cerrado_en)
       values ('inc_00000000-0000-4000-8000-000000000001', 'concesionaria', 'belgrano', '{"bienes":[]}', 1, 0,
         'usuario:u', now())`,
    );
    const url = `/bienes/observaciones/${perdida.observacionId}/fotos`;
    falla(
      await pedir(USUARIOS.concesionario, "POST", url, { fotos: [comoFoto("perdida")] }),
      422,
      "informe-inicial-cerrado",
    );
    falla(await confirmar((await pedido([perdida])).id), 200);
    expect(await estados([perdida])).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: el pedido y la confirmación quedan en la auditoría y en el outbox, con las dos personas, el motivo y lo que respondió el almacén, distintos de lo que marca el worker", async () => {
    const ausente = await conUnaPerdida();
    const { id } = await pedido([ausente]);
    falla(await confirmar(id), 200);
    const registros = await auditoria();
    expect(registros.map(({ actor, accion, recurso }) => [actor, accion, recurso])).toEqual([
      ["usuario:u-concesionario", "pedir-cierre-de-fotos", `bienes.cierre-de-fotos/${id}`],
      ["usuario:u-colega", "confirmar-cierre-de-fotos", `bienes.cierre-de-fotos/${id}`],
      ["usuario:u-colega", "cerrar-fotos-perdidas", `bienes.observacion/${ausente.observacionId}`],
    ]);
    const foto = { id: ausente.id, clave: ausente.clave, respuestaDelAlmacen: { motivo: "archivo-ausente" } };
    expect(registros[0]?.despues).toMatchObject({ motivo: RESERVADO, pedidoEn: expect.any(String), fotos: [foto] });
    expect(registros[1]?.despues).toMatchObject({
      motivo: RESERVADO,
      pedidoPor: "usuario:u-concesionario",
      respondidoPor: "usuario:u-colega",
      respondidoEn: expect.any(String),
      fotos: [foto],
    });
    expect(registros[2]?.despues).toMatchObject({ cierreId: id, motivo: RESERVADO, fotos: [foto] });
    // El motivo de cada registro se lee en la tabla reservada, por el id que lleva la auditoría.
    for (const { despues } of registros) {
      expect(await textosDelRegistro(entorno.dbAdmin, despues)).toEqual({ motivo: MOTIVO });
    }
    expect(JSON.stringify(registros)).not.toContain(MOTIVO);
    const publicados = await eventos();
    expect(publicados.map((e) => e.tipo)).toEqual([
      "bienes.cierre-de-fotos-pedido",
      "bienes.cierre-de-fotos-confirmado",
    ]);
    expect(publicados[1]?.datos).toMatchObject({
      cierreId: id,
      estado: "confirmado",
      pedidoPor: "usuario:u-concesionario",
      autor: "usuario:u-colega",
      fotos: [{ fotoId: ausente.id, hallazgo: "archivo-ausente" }],
    });
    // Los motivos no salen del módulo: están en el pedido y en la tabla reservada.
    expect(JSON.stringify(publicados)).not.toContain(MOTIVO);
  });

  it("REQ-BIE-005: el rechazo lleva su motivo, queda auditado y publicado, no cambia la foto y la deja para otro pedido", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    falla(await rechazar(id, USUARIOS.colega, "  "), 422, "cierre-incompleto");
    const rechazado = await rechazar(id);
    falla(rechazado, 200);
    expect(rechazado.json()).toMatchObject({ estado: "rechazado", motivoDelRechazo: "Falta buscarla en la copia" });
    expect(await estados([perdida])).toEqual(["pendiente"]);
    const registro = (await auditoria()).at(-1);
    expect(registro).toMatchObject({
      actor: "usuario:u-colega",
      accion: "rechazar-cierre-de-fotos",
      despues: {
        motivo: RESERVADO,
        motivoDelRechazo: RESERVADO,
        pedidoPor: "usuario:u-concesionario",
        respondidoPor: "usuario:u-colega",
        fotos: [{ fotoId: perdida.id, hallazgo: "archivo-ausente" }],
      },
    });
    expect(await textosDelRegistro(entorno.dbAdmin, registro?.despues)).toEqual({
      motivo: MOTIVO,
      motivoDelRechazo: "Falta buscarla en la copia",
    });
    expect((await eventos()).at(-1)?.tipo).toBe("bienes.cierre-de-fotos-rechazado");
    falla(await confirmar(id), 409, "cierre-ya-respondido");
    falla(await rechazar(id), 409, "cierre-ya-respondido");
    await pedido([perdida]);
  });
});

describe("quién pide y quién confirma (T1-398)", () => {
  it("REQ-BIE-005: quien pidió no puede confirmar ni rechazar: 403, y la foto sigue pendiente; otro lee el motivo y confirma", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    falla(await confirmar(id, USUARIOS.concesionario), 403, "separacion-de-funciones");
    falla(await rechazar(id, USUARIOS.concesionario), 403, "separacion-de-funciones");
    expect(await estados([perdida])).toEqual(["pendiente"]);
    const leido = await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`);
    expect(leido.json()).toEqual({
      id,
      empresaId: "concesionaria",
      linea: "belgrano",
      estado: "abierto",
      motivo: MOTIVO,
      fotos: [
        {
          fotoId: perdida.id,
          observacionId: perdida.observacionId,
          bienId: perdida.bienId,
          nombre: "foto-perdida.jpg",
          estado: "pendiente",
          hallazgo: "archivo-ausente",
          encontrado: null,
        },
      ],
      controlesSalteados: [],
      pedidoPor: "usuario:u-concesionario",
      pedidoEn: entorno.reloj.ahora().toISOString(),
      respondidoPor: null,
      respondidoEn: null,
      motivoDelRechazo: null,
      retiradoEn: null,
      motivoDelRetiro: null,
    });
    falla(await confirmar(id), 200);
  });

  it("REQ-BIE-005: otro rol recibe 403; las fotos y los pedidos de otra empresa o fuera de su línea, 404", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    const rutas = [
      ["GET", SIN_CONCILIAR],
      ["GET", CIERRES],
      ["GET", `${CIERRES}/${id}`],
      ["POST", CIERRES, { motivo: MOTIVO, fotos: [perdida.id] }],
      ["POST", `${CIERRES}/${id}/confirmacion`],
      ["POST", `${CIERRES}/${id}/rechazo`, { motivo: "No" }],
    ] as const;
    for (const usuario of [USUARIOS.subcontratistaC3, USUARIOS.operadorDeLaConcesionaria, USUARIOS.cnrt]) {
      for (const [metodo, url, cuerpo] of rutas) falla(await pedir(usuario, metodo, url, cuerpo), 403);
    }
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.soloUrquiza]) {
      for (const [metodo, url, cuerpo] of rutas.slice(2)) falla(await pedir(usuario, metodo, url, cuerpo), 404);
      expect((await pedir(usuario, "GET", CIERRES)).json()).toEqual({ cierres: [], siguiente: null });
      expect((await pedir(usuario, "GET", SIN_CONCILIAR)).json()).toEqual({ fotos: [], siguiente: null });
    }
    falla(await pedirCierre([{ id: "fob_no-existe" }]), 404);
    falla(await confirmar("cdf_no-existe"), 404);
    expect(await estados([perdida])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: una foto de otra empresa entre las propias da 404 y no deja ningún pedido", async () => {
    const perdida = await conUnaPerdida();
    const ajena = await cargarUna("caida", "ajena", { usuario: USUARIOS.otraEmpresa });
    entorno.reloj.avanzar(2 * HORA);
    falla(await pedirCierre([perdida, ajena]), 404);
    expect(await cuantosPedidos()).toBe(0);
  });
});

describe("quien pidió retira su pedido (T1-417)", () => {
  it("REQ-BIE-005: el retiro lleva su motivo, queda auditado y publicado, no cambia la foto y la deja para otro pedido", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    falla(await pedirCierre([perdida]), 409, "foto-con-pedido-abierto");
    entorno.reloj.avanzar(60_000);
    const retiradoEn = entorno.reloj.ahora().toISOString();
    const respuesta = await retirar(id, USUARIOS.concesionario, "  Apareció la copia  ");
    falla(respuesta, 200);
    expect(respuesta.json()).toMatchObject({
      id,
      estado: "retirado",
      motivo: MOTIVO,
      pedidoPor: "usuario:u-concesionario",
      respondidoPor: null,
      respondidoEn: null,
      motivoDelRechazo: null,
      retiradoEn,
      motivoDelRetiro: "Apareció la copia",
    });
    expect(await estados([perdida])).toEqual(["pendiente"]);
    const registro = (await auditoria()).at(-1);
    expect(registro).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "retirar-cierre-de-fotos",
      recurso: `bienes.cierre-de-fotos/${id}`,
      despues: {
        estado: "retirado",
        motivo: RESERVADO,
        motivoDelRetiro: RESERVADO,
        fotos: [{ fotoId: perdida.id, estado: "pendiente", hallazgo: "archivo-ausente" }],
      },
    });
    expect(await textosDelRegistro(entorno.dbAdmin, registro?.despues)).toEqual({
      motivo: MOTIVO,
      motivoDelRetiro: "Apareció la copia",
    });
    const { id: fotoId, observacionId, bienId } = perdida;
    // Sin ninguno de los dos motivos: están en el pedido y en la tabla reservada.
    expect((await eventos()).at(-1)).toEqual({
      tipo: "bienes.cierre-de-fotos-retirado",
      datos: {
        cierreId: id,
        empresaId: "concesionaria",
        linea: "belgrano",
        estado: "retirado",
        fotos: [{ fotoId, observacionId, bienId, hallazgo: "archivo-ausente" }],
        pedidoPor: "usuario:u-concesionario",
        en: retiradoEn,
        autor: "usuario:u-concesionario",
      },
    });
    falla(await confirmar(id), 409, "cierre-retirado");
    falla(await rechazar(id), 409, "cierre-retirado");
    falla(await retirar(id), 409, "cierre-retirado");
    falla(await confirmar((await pedido([perdida])).id), 200);
    expect(await estados([perdida])).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: sin motivo, con un null, vacío, solo con espacios o demasiado largo, 422 y sigue abierto", async () => {
    const { id } = await pedido([await conUnaPerdida()]);
    for (const motivo of [null, "", "  ", "\n\t", "x".repeat(1001)]) {
      falla(await retirar(id, USUARIOS.concesionario, motivo), 422, "cierre-incompleto");
    }
    falla(await pedir(USUARIOS.concesionario, "POST", `${CIERRES}/${id}/retiro`, {}), 422, "cierre-incompleto");
    expect((await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`)).json()).toMatchObject({ estado: "abierto" });
    expect(await eventos()).toHaveLength(1);
  });

  it("REQ-BIE-005: otra persona que ve el pedido recibe 403; quien no lo ve, el mismo 404 que si no existiera", async () => {
    const { id } = await pedido([await conUnaPerdida()]);
    falla(await retirar(id, USUARIOS.colega), 403, "no-es-quien-pidio");
    falla(await retirar(id, USUARIOS.colega, null), 403, "no-es-quien-pidio");
    const inexistente = "cdf_no-existe";
    for (const usuario of [USUARIOS.subcontratistaC3, USUARIOS.operadorDeLaConcesionaria, USUARIOS.cnrt]) {
      falla(await retirar(id, usuario), 403);
      falla(await retirar(inexistente, usuario), 403);
    }
    for (const usuario of [USUARIOS.otraEmpresa, USUARIOS.soloUrquiza]) {
      const ajeno = await retirar(id, usuario);
      const noExiste = await retirar(inexistente, usuario);
      falla(ajeno, 404);
      falla(noExiste, 404);
      expect(ajeno.body.replaceAll(id, "<id>")).toBe(noExiste.body.replaceAll(inexistente, "<id>"));
    }
    expect((await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`)).json()).toMatchObject({ estado: "abierto" });
  });

  it("REQ-BIE-005: un pedido ya confirmado o rechazado no se retira: 409", async () => {
    const perdida = await conUnaPerdida();
    const rechazado = await pedido([perdida]);
    falla(await rechazar(rechazado.id), 200);
    falla(await retirar(rechazado.id), 409, "cierre-ya-respondido");
    const confirmado = await pedido([perdida]);
    falla(await confirmar(confirmado.id), 200);
    falla(await retirar(confirmado.id), 409, "cierre-ya-respondido");
    expect(await estados([perdida])).toEqual(["fallida"]);
  });
});

describe("qué fotos se pueden pedir (T1-398)", () => {
  it("REQ-BIE-005: sin motivo, sin fotos, con más que el tope o de dos líneas, 422", async () => {
    const perdida = await conUnaPerdida();
    falla(await pedirCierre([perdida], USUARIOS.concesionario, "  "), 422, "cierre-incompleto");
    falla(await pedirCierre([]), 422, "cierre-incompleto");
    const demasiadas = Array.from({ length: MAXIMO_DE_FOTOS_POR_CIERRE + 1 }, (_, i) => ({ id: `fob_${i}` }));
    const respuesta = await pedirCierre(demasiadas);
    falla(respuesta, 422, "cierre-incompleto");
    expect(respuesta.json()).toMatchObject({ errores: [{ campo: "fotos", mensaje: "Hasta 20 fotos por pedido" }] });
    const deUrquiza = await cargarUna("caida", "urquiza", { linea: "urquiza", ramal: "u1" });
    entorno.reloj.avanzar(2 * HORA);
    falla(await pedirCierre([perdida, deUrquiza]), 422, "cierre-de-varias-lineas");
    expect(await cuantosPedidos()).toBe(0);
  });

  it("REQ-BIE-005: con un reintento de subida que puede estar en curso no se pide ni se confirma", async () => {
    await cargarUna("real", "guardada");
    const perdida = await cargarUna("caida", "perdida");
    entorno.reloj.avanzar(HORA);
    falla(await pedirCierre([perdida]), 409, "foto-con-carga-en-curso");
    entorno.reloj.avanzar(1);
    const { id } = await pedido([perdida]);
    // El pedido abierto no impide reenviarla.
    subida = "caida";
    const url = `/bienes/observaciones/${perdida.observacionId}/fotos`;
    falla(await pedir(USUARIOS.concesionario, "POST", url, { fotos: [comoFoto("perdida")] }), 502);
    falla(await confirmar(id), 409, "foto-con-carga-en-curso");
    expect(await estados([perdida])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: si la foto se reenvió y quedó guardada, el pedido ya no se puede confirmar, y se puede rechazar", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    const url = `/bienes/observaciones/${perdida.observacionId}/fotos`;
    falla(await pedir(USUARIOS.concesionario, "POST", url, { fotos: [comoFoto("perdida")] }), 200);
    falla(await confirmar(id), 409, "foto-no-pendiente");
    falla(await pedirCierre([perdida]), 409, "foto-no-pendiente");
    expect(await estados([perdida])).toEqual(["guardada"]);
    falla(await rechazar(id), 200);
  });

  it("REQ-BIE-005: con un pedido abierto, la conciliación puede asentar la foto que apareció en el almacén", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    await elReal().almacen.subir({ clave: perdida.clave, tipo: "image/jpeg", contenido: perdida.contenido });
    falla(await confirmar(id), 422, "foto-en-el-almacen");
    expect((await conciliar()).guardadas).toEqual([perdida.id]);
    falla(await confirmar(id), 409, "foto-no-pendiente");
  });
});

describe("lo que dice el almacén al pedir y al confirmar (T1-398)", () => {
  it("REQ-BIE-005: una foto que está bien se rechaza y sigue pendiente, y con ella no se pide ninguna", async () => {
    const perdida = await conUnaPerdida();
    const sana = await cargarUna("cortada", "sana");
    entorno.reloj.avanzar(2 * HORA);
    const respuesta = await pedirCierre([perdida, sana]);
    falla(respuesta, 422, "foto-en-el-almacen");
    expect(respuesta.json<{ errores: { campo: string }[] }>().errores.map((e) => e.campo)).toEqual([
      `fotos/${sana.id}`,
    ]);
    expect(await estados([perdida, sana])).toEqual(["pendiente", "pendiente"]);
    expect(await cuantosPedidos()).toBe(0);
  });

  it("REQ-BIE-005: se cierra la que está sin la retención exigida, con lo que respondió el almacén en la auditoría; un archivo sin huella no se cierra a mano", async () => {
    const perdida = await conUnaPerdida();
    const version = await escribirDirecto(elReal().directo, perdida.clave, perdida.contenido, {
      sha256: perdida.huella,
    });
    const { id } = await pedido([perdida]);
    falla(await confirmar(id), 200);
    expect(await estados([perdida])).toEqual(["fallida"]);
    expect((await auditoria())[1]?.despues).toMatchObject({
      fotos: [
        {
          id: perdida.id,
          respuestaDelAlmacen: { motivo: "sin-retencion-compliance", version, retencion: { modo: null } },
        },
      ],
    });
    const sinHuella = await cargarUna("caida", "sin-huella");
    entorno.reloj.avanzar(2 * HORA);
    await escribirDirecto(elReal().directo, sinHuella.clave, sinHuella.contenido, {});
    falla(await pedirCierre([sinHuella]), 422, "foto-en-el-almacen");
  });

  it("REQ-BIE-005: si la última guardada no está en el almacén, si el almacén no responde o si no hay ninguna guardada, no se cierra ninguna", async () => {
    const guardada = await cargarUna("real", "guardada");
    const perdida = await cargarUna("caida", "perdida");
    entorno.reloj.avanzar(2 * HORA);
    const { id } = await pedido([perdida]);

    const consultadas: string[] = [];
    consultar = async (clave) => {
      consultadas.push(clave);
      return null;
    };
    const otroAlmacen = await confirmar(id);
    falla(otroAlmacen, 503, "almacen-sin-comprobar");
    // Primero el almacén: si no es el correcto, no llega a mirar la foto. Y la respuesta no nombra la guardada.
    expect(consultadas).toEqual([guardada.clave]);
    expect(otroAlmacen.body).not.toContain(guardada.id);

    consultar = async (clave) => {
      if (clave === perdida.clave) throw Object.assign(new Error("Acceso denegado"), { name: "AccessDenied" });
      return elReal().almacen.consultar(clave);
    };
    const sinRespuesta = await confirmar(id);
    falla(sinRespuesta, 503, "almacen-sin-comprobar");
    expect(sinRespuesta.body).not.toContain("Acceso denegado");
    falla(await rechazar(id), 200);
    falla(await pedirCierre([perdida]), 503, "almacen-sin-comprobar");
    expect(await estados([perdida])).toEqual(["pendiente"]);
    expect((await auditoria()).map((r) => r.accion)).toEqual(["pedir-cierre-de-fotos", "rechazar-cierre-de-fotos"]);
  });

  it("REQ-BIE-005: si se suben los días de retención, la foto de control de antes sigue sirviendo y a la pedida se le exigen los nuevos (T1-400)", async () => {
    await cargarUna("real", "guardada");
    const cortada = await cargarUna("cortada", "cortada");
    const perdida = await cargarUna("caida", "perdida");
    entorno.reloj.avanzar(2 * HORA);
    falla(await pedirCierre([cortada]), 422, "foto-en-el-almacen");
    diasDeRetencion = 30;
    const creado = await pedido([cortada, perdida]);
    expect(creado.fotos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fotoId: cortada.id, hallazgo: "sin-retencion-compliance" }),
        expect.objectContaining({ fotoId: perdida.id, hallazgo: "archivo-ausente" }),
      ]),
    );
    falla(await confirmar(creado.id), 200);
    expect(await estados([cortada, perdida])).toEqual(["fallida", "fallida"]);
  });

  it("REQ-BIE-005: una foto de control que está pero sin COMPLIANCE no sirve para comprobar el almacén (T1-400)", async () => {
    const guardada = await cargarUna("real", "guardada");
    const perdida = await cargarUna("caida", "perdida");
    entorno.reloj.avanzar(2 * HORA);
    consultar = async (clave) => {
      const visto = await elReal().almacen.consultar(clave);
      return visto && clave === guardada.clave ? { ...visto, modoBloqueo: "GOVERNANCE" } : visto;
    };
    falla(await pedirCierre([perdida]), 503, "almacen-sin-comprobar");
    expect(await cuantosPedidos()).toBe(0);
  });

  it("REQ-BIE-005: sin ninguna foto guardada con la que comprobar el almacén, no se pide", async () => {
    const perdida = await cargarUna("caida", "perdida");
    entorno.reloj.avanzar(2 * HORA);
    falla(await pedirCierre([perdida]), 503, "almacen-sin-comprobar");
    expect(await cuantosPedidos()).toBe(0);
  });

  it("REQ-BIE-005: un archivo que tiene una marca de borrado cuenta como que no está", async () => {
    await cargarUna("real", "guardada");
    const cortada = await cargarUna("cortada", "cortada");
    entorno.reloj.avanzar(2 * HORA);
    falla(await pedirCierre([cortada]), 422, "foto-en-el-almacen");
    await marcarBorrado(elReal().directo, cortada.clave);
    falla(await confirmar((await pedido([cortada])).id), 200);
    expect(await estados([cortada])).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: un reintento de subida que empieza mientras se consulta el almacén impide el cierre", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    consultar = async (clave) => {
      const visto = await elReal().almacen.consultar(clave);
      if (clave === perdida.clave) {
        consultar = null;
        subida = "caida";
        const url = `/bienes/observaciones/${perdida.observacionId}/fotos`;
        falla(await pedir(USUARIOS.concesionario, "POST", url, { fotos: [comoFoto("perdida")] }), 502);
      }
      return visto;
    };
    falla(await confirmar(id), 409, "foto-con-carga-en-curso");
    expect(await estados([perdida])).toEqual(["pendiente"]);
  });
});

describe("el almacén equivocado al subir otra foto (T1-398)", () => {
  /** Los ids de las fotos de control que quedaron en la auditoría de esa acción. */
  const deControl = async (accion: string) => {
    const registro = (await auditoria()).find((r) => r.accion === accion);
    return (registro?.despues as { fotosDeControl?: unknown } | undefined)?.fotosDeControl;
  };
  const otroBucket = async () => {
    deLaConfiguracion = await elReal().enOtroBucket("crm-pruebas-bienes-equivocado");
  };

  it("REQ-BIE-005: una foto que quedó en el bucket anterior no se pide ni se confirma aunque la última guardada esté en el de ahora, y no se dice de qué foto ajena se supo", async () => {
    const { otraEmpresa, concesionario } = USUARIOS;
    const anterior = await cargarUna("real", "anterior", { usuario: otraEmpresa });
    entorno.reloj.avanzar(60_000);
    const existe = await cargarUna("cortada", "existe");
    const perdida = await cargarUna("caida", "perdida");
    entorno.reloj.avanzar(2 * HORA);
    // Con el almacén correcto se puede pedir la perdida: queda para confirmar con el equivocado.
    const { id } = await pedido([perdida]);

    await otroBucket();
    const posterior = await cargarUna("real", "posterior", { usuario: otraEmpresa });
    const alPedir = await pedirCierre([existe], concesionario);
    falla(alPedir, 503, "almacen-sin-comprobar");
    const alConfirmar = await confirmar(id);
    falla(alConfirmar, 503, "almacen-sin-comprobar");
    for (const { body } of [alPedir, alConfirmar]) {
      for (const dato of [anterior.id, anterior.clave, posterior.id, "otra-concesionaria", "archivo-ausente"]) {
        expect(body).not.toContain(dato);
      }
    }
    expect(await estados([existe, perdida])).toEqual(["pendiente", "pendiente"]);
    expect(await cuantosPedidos()).toBe(1);

    // El archivo sigue en su bucket: con la configuración corregida, lo resuelve la conciliación.
    deLaConfiguracion = elReal().almacen;
    expect(await elReal().almacen.consultar(existe.clave)).not.toBeNull();
  });

  it("REQ-BIE-005: sin ninguna guardada anterior a la foto, se comprueba con la más cercana posterior", async () => {
    const existe = await cargarUna("cortada", "existe");
    entorno.reloj.avanzar(60_000);
    await cargarUna("real", "enseguida");
    entorno.reloj.avanzar(2 * HORA);
    await otroBucket();
    await cargarUna("real", "ultima");
    falla(await pedirCierre([existe]), 503, "almacen-sin-comprobar");
    expect(await estados([existe])).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: cada foto de control se consulta una sola vez, y la auditoría del pedido y de la confirmación dice cuáles se usaron", async () => {
    const lejana = await cargarUna("real", "lejana");
    entorno.reloj.avanzar(60_000);
    const anterior = await cargarUna("real", "anterior", { usuario: USUARIOS.otraEmpresa });
    entorno.reloj.avanzar(60_000);
    const perdidas = await cargar("caida", ["a", "b", "c"]);
    entorno.reloj.avanzar(60_000);
    const ultima = await cargarUna("real", "ultima");
    entorno.reloj.avanzar(2 * HORA);
    const consultadas: string[] = [];
    consultar = (clave) => {
      consultadas.push(clave);
      return elReal().almacen.consultar(clave);
    };
    const creado = await pedido(perdidas);
    expect([...consultadas].sort()).toEqual([ultima, anterior, ...perdidas].map((f) => f.clave).sort());
    expect(consultadas).not.toContain(lejana.clave);
    const confirmado = await confirmar(creado.id);
    falla(confirmado, 200);
    const esperadas = [
      { id: ultima.id, clave: ultima.clave, ultimaGuardada: true, fotos: [] },
      { id: anterior.id, clave: anterior.clave, ultimaGuardada: false, fotos: perdidas.map((f) => f.id).sort() },
    ].map((c) => ({ ...c, version: expect.any(String) }));
    expect(await deControl("pedir-cierre-de-fotos")).toEqual(esperadas);
    expect(await deControl("confirmar-cierre-de-fotos")).toEqual(esperadas);
    // La anterior es de otra empresa: no sale en las respuestas ni en los eventos.
    for (const publico of [creado, confirmado.json(), await eventos()]) {
      expect(JSON.stringify(publico)).not.toContain(anterior.id);
    }
  });
});

describe("el almacén responde otra cosa al confirmar (T1-398)", () => {
  it("REQ-BIE-005: si un archivo ausente al pedir aparece sin la retención exigida, 409 que nombra esa foto y no se cierra ninguna", async () => {
    await cargarUna("real", "guardada");
    const [cambia, igual] = await cargar("caida", ["cambia", "igual"]);
    if (!cambia || !igual) throw new Error("faltan fotos");
    entorno.reloj.avanzar(2 * HORA);
    const { id } = await pedido([cambia, igual]);
    await escribirDirecto(elReal().directo, cambia.clave, cambia.contenido, { sha256: cambia.huella });
    const respuesta = await confirmar(id);
    falla(respuesta, 409, "foto-con-otro-hallazgo");
    expect(respuesta.json<{ errores: { campo: string }[] }>().errores.map((e) => e.campo)).toEqual([
      `fotos/${cambia.id}`,
    ]);
    expect(await estados([cambia, igual])).toEqual(["pendiente", "pendiente"]);
    // Se rechaza y se pide de nuevo: el pedido nuevo ya dice lo que hay.
    falla(await rechazar(id), 200);
    const nuevo = await pedido([cambia, igual]);
    falla(await confirmar(nuevo.id), 200);
    expect((await eventos()).at(-1)?.datos).toMatchObject({
      fotos: expect.arrayContaining([
        expect.objectContaining({ fotoId: cambia.id, hallazgo: "sin-retencion-compliance" }),
      ]),
    });
  });
});

describe("dos pedidos o dos confirmaciones a la vez (T1-398)", () => {
  /** La barrera: consulta la base (sin temporizadores) hasta que `cuantas` sesiones esperan un candado. */
  async function esperarBloqueadas(cuantas: number) {
    const tope = Date.now() + 10_000;
    for (;;) {
      const { rows } = await entorno.base.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
      );
      if (rows[0]?.n === cuantas) return;
      if (Date.now() > tope) throw new Error(`Esperan un candado ${rows[0]?.n} sesiones, no ${cuantas}`);
    }
  }

  // Los dos órdenes: cada uno queda en rojo si la segunda respuesta no toma el pedido antes de leerlo.
  it.each([
    { primera: "confirmar", segunda: "rechazar", final: "confirmado", foto: "fallida" },
    { primera: "rechazar", segunda: "confirmar", final: "rechazado", foto: "pendiente" },
  ] as const)(
    "REQ-BIE-005: $primera y $segunda a la vez: gana la primera y la otra da 409",
    async ({ primera, segunda, final, foto }) => {
      entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 30_000 };
      const perdida = await conUnaPerdida();
      const { id } = await pedido([perdida]);
      const responder = { confirmar: () => confirmar(id), rechazar: () => rechazar(id, USUARIOS.reservado) };
      const enCurso: Promise<Respuesta>[] = [];
      await entorno.dbAdmin.transaction().execute(async (trx) => {
        await trx
          .selectFrom("bienes.pedidos_de_cierre_de_fotos")
          .select("id")
          .where("id", "=", id)
          .forUpdate()
          .execute();
        enCurso.push(responder[primera]());
        await esperarBloqueadas(1);
        enCurso.push(responder[segunda]());
        await esperarBloqueadas(2);
      });
      const [gana, pierde] = await Promise.all(enCurso);
      falla(gana as Respuesta, 200);
      falla(pierde as Respuesta, 409, "cierre-ya-respondido");
      expect((await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`)).json()).toMatchObject({ estado: final });
      expect(await estados([perdida])).toEqual([foto]);
      expect(await eventos()).toHaveLength(2);
    },
  );

  // T1-417: retirar no es una respuesta, pero compite con ella por el mismo pedido abierto.
  it.each([
    { primera: "confirmar", segunda: "retirar", final: "confirmado", foto: "fallida", codigo: "cierre-ya-respondido" },
    { primera: "rechazar", segunda: "retirar", final: "rechazado", foto: "pendiente", codigo: "cierre-ya-respondido" },
    { primera: "retirar", segunda: "confirmar", final: "retirado", foto: "pendiente", codigo: "cierre-retirado" },
    { primera: "retirar", segunda: "rechazar", final: "retirado", foto: "pendiente", codigo: "cierre-retirado" },
  ] as const)(
    "REQ-BIE-005: $primera y $segunda a la vez: gana la primera y la otra da 409 (T1-417)",
    async ({ primera, segunda, final, foto, codigo }) => {
      entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 30_000 };
      const perdida = await conUnaPerdida();
      const { id } = await pedido([perdida]);
      const acciones = { confirmar: () => confirmar(id), rechazar: () => rechazar(id), retirar: () => retirar(id) };
      const enCurso: Promise<Respuesta>[] = [];
      await entorno.dbAdmin.transaction().execute(async (trx) => {
        await trx
          .selectFrom("bienes.pedidos_de_cierre_de_fotos")
          .select("id")
          .where("id", "=", id)
          .forUpdate()
          .execute();
        enCurso.push(acciones[primera]());
        await esperarBloqueadas(1);
        enCurso.push(acciones[segunda]());
        await esperarBloqueadas(2);
      });
      const [gana, pierde] = await Promise.all(enCurso);
      falla(gana as Respuesta, 200);
      falla(pierde as Respuesta, 409, codigo);
      expect((await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`)).json()).toMatchObject({ estado: final });
      expect(await estados([perdida])).toEqual([foto]);
      expect((await eventos()).map((e) => e.tipo)).toEqual([
        "bienes.cierre-de-fotos-pedido",
        `bienes.cierre-de-fotos-${final}`,
      ]);
      // El pedido y la que ganó: la que perdió no deja registro.
      const delPedido = (await auditoria()).filter((r) => r.recurso === `bienes.cierre-de-fotos/${id}`);
      expect(delPedido.map((r) => r.accion)).toEqual(["pedir-cierre-de-fotos", `${primera}-cierre-de-fotos`]);
    },
  );

  it("REQ-BIE-005: si falla la publicación del evento al retirar, el pedido sigue abierto y no queda auditado (T1-417)", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    await entorno.base.pool.query(`
      create function public.outbox_roto() returns trigger language plpgsql as
        $$ begin raise exception 'outbox roto a propósito'; end $$;
      create trigger outbox_roto before insert on eventos.outbox
        for each row when (new.tipo = 'bienes.cierre-de-fotos-retirado') execute function public.outbox_roto();`);
    falla(await retirar(id), 500);
    expect((await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`)).json()).toMatchObject({
      estado: "abierto",
      retiradoEn: null,
      motivoDelRetiro: null,
    });
    expect((await auditoria()).map((r) => r.accion)).toEqual(["pedir-cierre-de-fotos"]);
  });

  it("REQ-BIE-005: si falla la publicación del evento al confirmar, no se cierra ninguna foto y el pedido sigue abierto", async () => {
    const perdida = await conUnaPerdida();
    const otra = await cargarUna("caida", "otra");
    entorno.reloj.avanzar(2 * HORA);
    const { id } = await pedido([perdida, otra]);
    await entorno.base.pool.query(`
      create function public.outbox_roto() returns trigger language plpgsql as
        $$ begin raise exception 'outbox roto a propósito'; end $$;
      create trigger outbox_roto before insert on eventos.outbox
        for each row when (new.tipo = 'bienes.cierre-de-fotos-confirmado') execute function public.outbox_roto();`);
    falla(await confirmar(id), 500);
    expect(await estados([perdida, otra])).toEqual(["pendiente", "pendiente"]);
    expect((await pedir(USUARIOS.colega, "GET", `${CIERRES}/${id}`)).json()).toMatchObject({
      estado: "abierto",
      respondidoPor: null,
    });
    expect((await auditoria()).map((r) => r.accion)).toEqual(["pedir-cierre-de-fotos"]);
    await entorno.base.pool.query("drop trigger outbox_roto on eventos.outbox");
    falla(await confirmar(id), 200);
  });

  it("REQ-BIE-005: dos pedidos a la vez sobre la misma foto dejan uno solo abierto", async () => {
    const perdida = await conUnaPerdida();
    const respuestas = await Promise.all([pedirCierre([perdida]), pedirCierre([perdida], USUARIOS.colega)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(respuestas.find((r) => r.statusCode === 409)?.json()).toMatchObject({ codigo: "foto-con-pedido-abierto" });
    expect(await cuantosPedidos()).toBe(1);
    expect((await auditoria()).map((r) => r.accion)).toEqual(["pedir-cierre-de-fotos"]);
  });

  it("REQ-BIE-005: dos confirmaciones a la vez dejan un solo cierre", async () => {
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    const respuestas = await Promise.all([confirmar(id), confirmar(id, USUARIOS.reservado)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(respuestas.find((r) => r.statusCode === 409)?.json()).toMatchObject({ codigo: "cierre-ya-respondido" });
    expect((await auditoria()).filter((r) => r.accion === "confirmar-cierre-de-fotos")).toHaveLength(1);
    expect(await eventos()).toHaveLength(2);
  });

  /**
   * Corre `paso` una sola vez, apenas la API leyó el pedido todavía abierto y antes de que lea sus fotos: el orden queda
   * forzado, sin depender de la carga de la máquina.
   */
  function trasLeerElPedido(paso: () => Promise<unknown>) {
    let corrio = false;
    entorno.dependencias.db = entorno.db.withPlugin({
      transformQuery: ({ node }) => node,
      async transformResult({ result }) {
        if (!corrio && result.rows.some((fila) => fila.estado === "abierto" && "pedido_por" in fila)) {
          corrio = true;
          await paso();
        }
        return result;
      },
    });
    return () => corrio;
  }
  const reenviar = async (foto: Foto) => {
    const url = `/bienes/observaciones/${foto.observacionId}/fotos`;
    falla(await pedir(USUARIOS.concesionario, "POST", url, { fotos: [comoFoto("perdida")] }), 200);
  };

  // T1-463: el control previo a la transacción lee primero el pedido y después las fotos.
  it.each([
    {
      caso: "otra persona ya lo confirmó",
      paso: async (id: string) => falla(await confirmar(id), 200),
      codigo: "cierre-ya-respondido",
      foto: "fallida",
    },
    {
      caso: "se rechazó y la foto ya está en otro pedido abierto",
      paso: async (id: string, foto: Foto) => {
        falla(await rechazar(id), 200);
        await pedido([foto]);
      },
      codigo: "cierre-ya-respondido",
      foto: "pendiente",
    },
    {
      caso: "se retiró y la foto se volvió a subir",
      paso: async (id: string, foto: Foto) => {
        falla(await retirar(id), 200);
        await reenviar(foto);
      },
      codigo: "cierre-retirado",
      foto: "guardada",
    },
    {
      caso: "sigue abierto y la foto se volvió a subir",
      paso: async (_id: string, foto: Foto) => reenviar(foto),
      codigo: "foto-no-pendiente",
      foto: "guardada",
    },
  ])(
    "REQ-BIE-005: si después de leer el pedido $caso, la confirmación responde $codigo (T1-463)",
    async ({ paso, codigo, foto }) => {
      const perdida = await conUnaPerdida();
      const { id } = await pedido([perdida]);
      const corrio = trasLeerElPedido(() => paso(id, perdida));
      falla(await confirmar(id, USUARIOS.reservado), 409, codigo);
      expect(corrio()).toBe(true);
      expect(await estados([perdida])).toEqual([foto]);
    },
  );

  it("REQ-BIE-005: con la foto tomada por la conciliación, la confirmación no espera sin tope: 409 y sigue abierto", async () => {
    entorno.dependencias.plazosDeLasCargas = { esperaDelCandadoMs: 100 };
    const perdida = await conUnaPerdida();
    const { id } = await pedido([perdida]);
    await entorno.dbAdmin.transaction().execute(async (trx) => {
      await trx
        .selectFrom("bienes.fotos_de_observacion")
        .select("id")
        .where("id", "=", perdida.id)
        .forUpdate()
        .execute();
      falla(await confirmar(id), 409, "foto-ocupada");
    });
    falla(await confirmar(id), 200);
  });
});

describe("los listados del cierre manual (T1-398)", () => {
  it("REQ-BIE-005: las pendientes que la conciliación ya no resuelve sola salen paginadas, con su línea, el bien y desde cuándo", async () => {
    await cargarUna("real", "guardada");
    const desde = entorno.reloj.ahora().toISOString();
    const perdidas = await cargar("caida", ["a", "b", "c"]);
    const deUrquiza = await cargarUna("caida", "urquiza", { linea: "urquiza", ramal: "u1" });
    await cargarUna("caida", "ajena", { usuario: USUARIOS.otraEmpresa });
    entorno.reloj.avanzar(2 * HORA);
    const listar = async (consulta = "", usuario: Usuario = USUARIOS.concesionario) =>
      (await pedir(usuario, "GET", `${SIN_CONCILIAR}${consulta}`)).json<{
        fotos: { fotoId: string; pedidoDeCierreId: string | null }[];
        siguiente: string | null;
      }>();
    // A las dos horas justas todavía puede tomarla la corrida de esa hora.
    expect((await listar()).fotos).toEqual([]);
    entorno.reloj.avanzar(1);
    const reciente = await cargarUna("caida", "reciente");
    const { id } = await pedido([deUrquiza]);

    const ordenadas = [...perdidas, deUrquiza].map((f) => f.id).sort();
    const primera = await listar("?limite=3");
    expect(primera.fotos.map((f) => f.fotoId)).toEqual(ordenadas.slice(0, 3));
    expect(primera.siguiente).toBe(ordenadas[2]);
    const segunda = await listar(`?limite=3&despuesDe=${primera.siguiente}`);
    expect(segunda).toMatchObject({ fotos: [{ fotoId: ordenadas[3] }], siguiente: null });
    expect(JSON.stringify([primera, segunda])).not.toContain(reciente.id);

    expect((await listar("?linea=urquiza")).fotos).toEqual([
      {
        fotoId: deUrquiza.id,
        observacionId: deUrquiza.observacionId,
        bien: { id: deUrquiza.bienId, tipo: "estacion", descripcion: "Estación de prueba" },
        linea: "urquiza",
        ramal: "u1",
        nombre: "foto-urquiza.jpg",
        huella: deUrquiza.huella,
        registradaEn: desde,
        pendienteDesde: desde,
        pedidoDeCierreId: id,
      },
    ]);
    expect((await listar(`?bienId=${perdidas[0]?.bienId}`)).fotos).toHaveLength(3);
    // El alcance se filtra en la consulta.
    expect((await listar("", USUARIOS.soloUrquiza)).fotos.map((f) => f.fotoId)).toEqual([deUrquiza.id]);
  });

  it("REQ-BIE-005: los pedidos salen paginados, por estado y línea, y solo con el alcance sobre sus fotos", async () => {
    await cargarUna("real", "guardada");
    const [a, b] = await cargar("caida", ["a", "b"]);
    const deUrquiza = await cargarUna("caida", "urquiza", { linea: "urquiza", ramal: "u1" });
    entorno.reloj.avanzar(2 * HORA);
    if (!a || !b) throw new Error("faltan fotos");
    const ids = [(await pedido([a])).id, (await pedido([b])).id, (await pedido([deUrquiza])).id];
    falla(await rechazar(String(ids[0])), 200);
    const listar = async (consulta: string, usuario: Usuario = USUARIOS.colega) => {
      const pagina = (await pedir(usuario, "GET", `${CIERRES}${consulta}`)).json<{
        cierres: { id: string }[];
        siguiente: string | null;
      }>();
      return { ids: pagina.cierres.map((c) => c.id), siguiente: pagina.siguiente };
    };
    const ordenados = [...ids].sort();
    expect(await listar("?limite=2")).toEqual({ ids: ordenados.slice(0, 2), siguiente: ordenados[1] });
    expect(await listar(`?limite=2&despuesDe=${ordenados[1]}`)).toEqual({ ids: [ordenados[2]], siguiente: null });
    expect((await listar("?estado=rechazado")).ids).toEqual([ids[0]]);
    expect((await listar("?estado=abierto&linea=belgrano")).ids).toEqual([ids[1]]);
    expect((await listar("", USUARIOS.soloUrquiza)).ids).toEqual([ids[2]]);
  });

  it("REQ-BIE-005: por responder salen solo los abiertos de su empresa y su alcance que pidió otra persona, con quién, cuándo y el motivo (T1-417)", async () => {
    await cargarUna("real", "guardada");
    await cargarUna("real", "guardada-ajena", { usuario: USUARIOS.otraEmpresa });
    const [a, b, c, d] = await cargar("caida", ["a", "b", "c", "d"]);
    const deUrquiza = await cargarUna("caida", "urquiza", { linea: "urquiza", ramal: "u1" });
    const ajena = await cargarUna("caida", "ajena", { usuario: USUARIOS.otraEmpresa });
    entorno.reloj.avanzar(2 * HORA);
    if (!a || !b || !c || !d) throw new Error("faltan fotos");
    const pedidoEn = entorno.reloj.ahora().toISOString();
    const abierto = (await pedido([a])).id;
    const enUrquiza = (await pedido([deUrquiza])).id;
    falla(await rechazar((await pedido([b])).id), 200);
    falla(await retirar((await pedido([c])).id), 200);
    const delColega = (await pedido([d], USUARIOS.colega)).id;
    const deOtraEmpresa = (await pedido([ajena], USUARIOS.otraEmpresa)).id;

    const porResponder = async (usuario: Usuario, consulta = "") => {
      const respuesta = await pedir(usuario, "GET", `${CIERRES}?porResponder=true${consulta}`);
      falla(respuesta, 200);
      return respuesta.json<{ cierres: Record<string, unknown>[]; siguiente: string | null }>();
    };
    const ids = async (usuario: Usuario, consulta = "") =>
      (await porResponder(usuario, consulta)).cierres.map((p) => p.id);

    const delConcesionario = [abierto, enUrquiza].sort();
    expect(await ids(USUARIOS.colega)).toEqual(delConcesionario);
    expect(await ids(USUARIOS.concesionario)).toEqual([delColega]);
    expect(await ids(USUARIOS.reservado)).toEqual([abierto, enUrquiza, delColega].sort());
    // Fuera del alcance no sale: ni el de otra línea ni el de otra empresa.
    expect(await ids(USUARIOS.soloUrquiza)).toEqual([enUrquiza]);
    expect(await ids(USUARIOS.otraEmpresa)).toEqual([]);
    expect(await ids(USUARIOS.colega, "&linea=belgrano")).toEqual([abierto]);
    expect(await ids(USUARIOS.colega, "&estado=rechazado")).toEqual([]);
    for (const usuario of [USUARIOS.subcontratistaC3, USUARIOS.operadorDeLaConcesionaria, USUARIOS.cnrt]) {
      falla(await pedir(usuario, "GET", `${CIERRES}?porResponder=true`), 403);
    }

    const [visto] = (await porResponder(USUARIOS.colega, "&linea=belgrano")).cierres;
    expect(visto).toMatchObject({
      estado: "abierto",
      pedidoPor: "usuario:u-concesionario",
      pedidoEn,
      motivo: MOTIVO,
      fotos: [{ fotoId: a.id, hallazgo: "archivo-ausente" }],
    });

    const primera = await porResponder(USUARIOS.colega, "&limite=1");
    expect(primera).toMatchObject({ cierres: [{ id: delConcesionario[0] }], siguiente: delConcesionario[0] });
    const segunda = await porResponder(USUARIOS.colega, `&limite=1&despuesDe=${primera.siguiente}`);
    expect(segunda).toMatchObject({ cierres: [{ id: delConcesionario[1] }], siguiente: null });
    // Si el del cursor se responde entre dos páginas, la siguiente es la misma.
    falla(await rechazar(String(primera.siguiente)), 200);
    expect(await porResponder(USUARIOS.colega, `&limite=1&despuesDe=${primera.siguiente}`)).toEqual(segunda);
    // El cursor es una cota: uno de otra empresa y uno inventado, contiguos, dan la misma página.
    const inventado = `${deOtraEmpresa.slice(0, -1)}${deOtraEmpresa.endsWith("0") ? "1" : "0"}`;
    expect(await porResponder(USUARIOS.colega, `&despuesDe=${deOtraEmpresa}`)).toEqual(
      await porResponder(USUARIOS.colega, `&despuesDe=${inventado}`),
    );
  });

  it("REQ-BIE-005: el OpenAPI publica las ocho rutas del cierre manual", () => {
    const { paths } = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(
      Object.entries(paths).flatMap(([ruta, metodos]) =>
        /cierres-de-fotos|fotos-sin-conciliar|fotos-guardadas-perdidas/.test(ruta)
          ? Object.keys(metodos).map((m) => `${m} ${ruta}`)
          : [],
      ),
    ).toEqual([
      `get ${SIN_CONCILIAR}`,
      "get /bienes/fotos-guardadas-perdidas",
      `get ${CIERRES}`,
      `post ${CIERRES}`,
      `get ${CIERRES}/{id}`,
      `post ${CIERRES}/{id}/confirmacion`,
      `post ${CIERRES}/{id}/rechazo`,
      `post ${CIERRES}/{id}/retiro`,
    ]);
  });
});
