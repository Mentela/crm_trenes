// La salida para una foto pendiente cuyo control también se perdió (T1-423; REQ-BIE-005; contrato 6.3.5; ADR 0002), por
// HTTP y contra PostgreSQL y MinIO reales (ADR 0006): si la guardada más cercana a la pedida ya no está, el almacén se
// comprueba con la siguiente que esté bien de cada lado. Cada test con su base: importa qué fotos `guardada` hay.
import { createHash } from "node:crypto";
import type { AlmacenS3 } from "@crm/archivos";
import type { Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ControlesCercanosSinComprobar } from "../aplicacion/comprobacionDelAlmacen.ts";
import { conciliarFotosPendientes } from "../aplicacion/index.ts";
import { MAXIMO_DE_CONTROLES_SALTEADOS } from "../dominio/cierreDeFotos.ts";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { marcarBorrado } from "../s3Directo.test-utils.ts";

const HORA = 60 * 60 * 1000;
const CIERRES = "/bienes/cierres-de-fotos";
const PERDIDAS = "/bienes/fotos-guardadas-perdidas";

let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let entorno: Entorno;
let subida: "real" | "caida" | "cortada" = "real";
/** Reemplaza `consultar` del almacén de la API mientras no es nulo. */
let consultar: AlmacenS3["consultar"] | null = null;
/** El almacén que usa la API: el real o, con la configuración equivocada, el de otro bucket. */
let deLaConfiguracion: AlmacenS3;
const elReal = () => real as NonNullable<typeof real>;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
});
beforeEach(async () => {
  subida = "real";
  consultar = null;
  const { almacen } = elReal();
  deLaConfiguracion = almacen;
  const deLaApi: AlmacenS3 = {
    ...almacen,
    consultar: (clave) => (consultar ?? deLaConfiguracion.consultar)(clave),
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
type Foto = {
  id: string;
  clave: string;
  huella: string;
  observacionId: string;
  bienId: string;
  /** Cuándo se intentó subir, por el reloj del test. */
  subidaEn: string;
};
type Lugar = { usuario?: Usuario; linea?: string; ramal?: string };

const enviada = (letra: string) => ({
  tipo: "image/jpeg",
  contenido: Buffer.from(contenido(letra)).toString("base64"),
  nombre: `foto-${letra}.jpg`,
  autor: "Ana Pérez (concesionario)",
  capturadaEn: "2027-03-09T10:30:00-03:00",
});

/** Fotos en un bien nuevo, un minuto después de las anteriores: `real` las deja guardadas; si no, pendientes. */
async function cargar(modo: typeof subida, letras: string[], lugar: Lugar = {}): Promise<Foto[]> {
  const { usuario = USUARIOS.concesionario, linea = "belgrano", ramal = "c3" } = lugar;
  entorno.reloj.avanzar(60_000);
  const subidaEn = entorno.reloj.ahora().toISOString();
  const bien = await crear(usuario, "/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación de prueba",
    ramal,
    km: 10,
  });
  const observacion = await crear(usuario, "/bienes/observaciones", {
    bienId: bien.id,
    texto: "El andén tiene el borde desprendido",
    datoDelAnexo: { campo: "estado", valor: "Bueno" },
  });
  subida = modo;
  const fotos = letras.map(enviada);
  await crear(usuario, `/bienes/observaciones/${observacion.id}/fotos`, { fotos }, modo === "real" ? 200 : 502);
  subida = "real";
  const filas = await entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "archivo_clave", "huella"])
    .where("observacion_id", "=", observacion.id)
    .execute();
  return letras.map((letra) => {
    const huella = createHash("sha256").update(contenido(letra)).digest("hex");
    const fila = filas.find((f) => f.huella === huella);
    if (!fila) throw new Error(`falta la foto ${letra}`);
    const clave = String(fila.archivo_clave);
    return { id: fila.id, clave, huella, observacionId: observacion.id, bienId: bien.id, subidaEn };
  });
}
async function cargarUna(modo: typeof subida, letra: string, lugar: Lugar = {}): Promise<Foto> {
  return (await cargar(modo, [letra], lugar))[0] as Foto;
}
const perder = (foto: Foto) => marcarBorrado(elReal().directo, foto.clave);
/** Pasa el tiempo para que las pendientes ya no puedan tener la subida en curso. */
const esperar = () => entorno.reloj.avanzar(2 * HORA + 60_000);

/** Una pendiente perdida, con su control más cercano también perdido y una guardada sana de cada lado. */
async function conElControlPerdido({
  delControl = {},
  deLaPedida = {},
}: {
  delControl?: Lugar;
  deLaPedida?: Lugar;
} = {}) {
  const anterior = await cargarUna("real", "anterior");
  const control = await cargarUna("real", "control", delControl);
  const pendiente = await cargarUna("caida", "pendiente", deLaPedida);
  const posterior = await cargarUna("real", "posterior");
  const ultima = await cargarUna("real", "ultima");
  await perder(control);
  esperar();
  return { anterior, control, pendiente, posterior, ultima };
}

type ControlSalteado = {
  fotoId: string | null;
  observacionId: string | null;
  bienId: string | null;
  hallazgo: string;
  subidaEn: string;
  fotos: string[];
};
type Pedido = { id: string; controlesSalteados: ControlSalteado[] };
const pedirCierre = (fotos: Foto[], usuario: Usuario = USUARIOS.concesionario) =>
  pedir(usuario, "POST", CIERRES, { motivo: "Se perdieron con el teléfono", fotos: fotos.map((f) => f.id) });
const responder = (id: string, que: "confirmacion" | "rechazo", usuario: Usuario = USUARIOS.colega) =>
  pedir(usuario, "POST", `${CIERRES}/${id}/${que}`, que === "rechazo" ? { motivo: "Hay que buscarla" } : undefined);
async function pedido(fotos: Foto[], usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedirCierre(fotos, usuario);
  falla(respuesta, 201);
  return respuesta.json<Pedido>();
}
async function estados(...fotos: Foto[]) {
  const filas = await entorno.dbAdmin.selectFrom("bienes.fotos_de_observacion").select(["id", "estado"]).execute();
  return fotos.map((f) => filas.find((fila) => fila.id === f.id)?.estado);
}
async function auditoria() {
  const { rows } = await entorno.base.pool.query<{
    actor: string;
    accion: string;
    recurso: string;
    despues: Record<string, unknown>;
  }>(
    `select actor, accion, recurso, despues from auditoria.registro
      where accion like '%cierre-de-fotos' or accion in ('cerrar-fotos-perdidas', 'registrar-foto-guardada-perdida')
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
const perdidas = async (usuario: Usuario, consulta = "") => {
  const respuesta = await pedir(usuario, "GET", `${PERDIDAS}${consulta}`);
  falla(respuesta, 200);
  return respuesta.json<{ fotos: Record<string, unknown>[]; siguiente: string | null }>();
};
/** Ni un pedido, ni una foto dada por perdida, ni un registro ni un evento. */
async function nadaCambio(...pendientes: Foto[]) {
  expect(await estados(...pendientes)).toEqual(pendientes.map(() => "pendiente"));
  const { rows } = await entorno.base.pool.query(
    `select (select count(*)::int from bienes.pedidos_de_cierre_de_fotos) as pedidos,
            (select count(*)::int from bienes.fotos_guardadas_perdidas) as perdidas`,
  );
  expect(rows).toEqual([{ pedidos: 0, perdidas: 0 }]);
  expect(await auditoria()).toEqual([]);
  expect(await eventos()).toEqual([]);
}
/** El almacén contesta que `foto`, que se borró, está con su versión y sin COMPLIANCE; los demás datos, los de `sana`. */
async function sinRetencion(foto: Foto, sana: Foto): Promise<AlmacenS3["consultar"]> {
  const { rows } = await entorno.base.pool.query<{ version: string }>(
    "select archivo_version as version from bienes.fotos_de_observacion where id = $1",
    [foto.id],
  );
  return async (clave) => {
    const visto = await elReal().almacen.consultar(clave === foto.clave ? sana.clave : clave);
    return visto && clave === foto.clave ? { ...visto, version: String(rows[0]?.version), modoBloqueo: null } : visto;
  };
}
const conciliar = () => conciliarFotosPendientes({ db: entorno.db, almacen: elReal().almacen, reloj: entorno.reloj });

describe("la pendiente cuyo control también se perdió, de punta a punta (T1-423)", () => {
  it("REQ-BIE-005: se cierra con la guardada siguiente de cada lado, el control perdido queda registrado y la conciliación siguiente termina bien", async () => {
    const { anterior, control, pendiente, posterior, ultima } = await conElControlPerdido();
    await expect(conciliar()).rejects.toBeInstanceOf(ControlesCercanosSinComprobar);
    expect(await estados(pendiente)).toEqual(["pendiente"]);

    const creado = await pedido([pendiente]);
    const salteado = {
      fotoId: control.id,
      observacionId: control.observacionId,
      bienId: control.bienId,
      hallazgo: "archivo-ausente",
      subidaEn: control.subidaEn,
      fotos: [pendiente.id],
    };
    expect(creado.controlesSalteados).toEqual([salteado]);
    falla(await responder(creado.id, "confirmacion", USUARIOS.concesionario), 403, "separacion-de-funciones");
    const leido = await pedir(USUARIOS.colega, "GET", `${CIERRES}/${creado.id}`);
    expect(leido.json<Pedido>().controlesSalteados).toEqual([salteado]);
    const listado = (await pedir(USUARIOS.colega, "GET", `${CIERRES}?porResponder=true`)).json<{ cierres: Pedido[] }>();
    expect(listado.cierres.map((c) => c.controlesSalteados)).toEqual([[salteado]]);
    const confirmado = await responder(creado.id, "confirmacion");
    falla(confirmado, 200);
    expect(confirmado.json()).toMatchObject({ estado: "confirmado", controlesSalteados: [salteado] });

    // La perdida que servía de control no se marca sola: sigue guardada, y queda dicho que falta.
    expect(await estados(pendiente, control)).toEqual(["fallida", "guardada"]);
    expect(await perdidas(USUARIOS.concesionario)).toEqual({
      fotos: [
        {
          fotoId: control.id,
          observacionId: control.observacionId,
          bien: { id: control.bienId, tipo: "estacion", descripcion: "Estación de prueba" },
          linea: "belgrano",
          ramal: "c3",
          nombre: "foto-control.jpg",
          huella: control.huella,
          hallazgo: "archivo-ausente",
          registradaEn: entorno.reloj.ahora().toISOString(),
        },
      ],
      siguiente: null,
    });

    const registros = await auditoria();
    expect(registros.map((r) => [r.actor, r.accion, r.recurso])).toEqual([
      ["usuario:u-concesionario", "registrar-foto-guardada-perdida", `bienes.observacion/${control.observacionId}`],
      ["usuario:u-concesionario", "pedir-cierre-de-fotos", `bienes.cierre-de-fotos/${creado.id}`],
      ["usuario:u-colega", "confirmar-cierre-de-fotos", `bienes.cierre-de-fotos/${creado.id}`],
      ["usuario:u-colega", "cerrar-fotos-perdidas", `bienes.observacion/${pendiente.observacionId}`],
    ]);
    expect(registros[0]?.despues).toMatchObject({
      fotoId: control.id,
      clave: control.clave,
      hallazgo: "archivo-ausente",
    });
    for (const registro of registros.slice(1, 3)) {
      expect(registro.despues.controlesSalteados).toEqual([
        {
          id: control.id,
          clave: control.clave,
          version: expect.any(String),
          hallazgo: "archivo-ausente",
          fotos: [pendiente.id],
        },
      ]);
      const usadas = registro.despues.fotosDeControl as { id: string; fotos: string[] }[];
      expect(usadas.map(({ id, fotos }) => [id, fotos])).toEqual([
        [ultima.id, []],
        [anterior.id, [pendiente.id]],
        [posterior.id, [pendiente.id]],
      ]);
    }
    expect((await eventos()).map((e) => e.tipo)).toEqual([
      "bienes.foto-guardada-perdida",
      "bienes.cierre-de-fotos-pedido",
      "bienes.cierre-de-fotos-confirmado",
    ]);
    expect(await conciliar()).toEqual({ guardadas: [], fallidas: [], pendientes: [] });
  });

  it("REQ-BIE-005: se saltean todas las perdidas seguidas de los dos lados, también una sin COMPLIANCE, y un pedido sin ninguna salteada lo dice vacío", async () => {
    await cargarUna("real", "sana-1");
    const sinRetencion = await cargarUna("real", "sin-retencion");
    const ausente = await cargarUna("real", "ausente");
    const pendientes = await cargar("caida", ["p1", "p2"]);
    const despues = await cargarUna("real", "despues");
    await cargarUna("real", "sana-2");
    const otra = await cargarUna("caida", "otra");
    await cargarUna("real", "ultima");
    await perder(ausente);
    await perder(despues);
    esperar();
    consultar = async (clave) => {
      const visto = await elReal().almacen.consultar(clave);
      return visto && clave === sinRetencion.clave ? { ...visto, modoBloqueo: "GOVERNANCE" } : visto;
    };
    const { controlesSalteados } = await pedido(pendientes);
    const fotos = pendientes.map((p) => p.id).sort();
    expect(
      controlesSalteados
        .map((c) => [c.fotoId, c.hallazgo, c.fotos] as const)
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual(
      (
        [
          [sinRetencion.id, "sin-retencion-compliance", fotos],
          [ausente.id, "archivo-ausente", fotos],
          [despues.id, "archivo-ausente", fotos],
        ] as const
      ).toSorted(([a], [b]) => a.localeCompare(b)),
    );
    // De la que se subió antes a la que se subió después: así se ve si son de un mismo período.
    expect(controlesSalteados.map((c) => c.subidaEn)).toEqual(
      [sinRetencion, ausente, despues].map((foto) => foto.subidaEn),
    );
    expect((await pedido([otra])).controlesSalteados).toEqual([]);
  });

  it("REQ-BIE-005: de una salteada que se subió al reenviarla, la fecha es la del reenvío y no la del registro", async () => {
    await cargarUna("real", "anterior");
    const control = await cargarUna("caida", "control");
    entorno.reloj.avanzar(HORA);
    const reenviadaEn = entorno.reloj.ahora().toISOString();
    const reenvio = { fotos: [enviada("control")] };
    await crear(USUARIOS.concesionario, `/bienes/observaciones/${control.observacionId}/fotos`, reenvio, 200);
    const pendiente = await cargarUna("caida", "pendiente");
    await cargarUna("real", "posterior");
    await cargarUna("real", "ultima");
    await perder(control);
    esperar();
    expect((await pedido([pendiente])).controlesSalteados).toMatchObject([
      { fotoId: control.id, subidaEn: reenviadaEn },
    ]);
    expect(reenviadaEn).not.toBe(control.subidaEn);
  });

  it("REQ-BIE-005: el OpenAPI dice, a quien confirma, que una sola salteada ya puede ser de otro almacén", () => {
    const { paths } = entorno.app.swagger() as { paths: Record<string, { post?: { description?: string } }> };
    const descripcion = paths[`${CIERRES}/{id}/confirmacion`]?.post?.description;
    expect(descripcion).toContain("`controlesSalteados`");
    expect(descripcion).toContain("`subidaEn`");
    expect(descripcion).toMatch(/Una sola alcanza.*otro almacén.*buscar.*ahí antes de confirmar/);
    expect(descripcion).toMatch(/lista esté vacía no descarta otro almacén: siempre hay que mirar antes/);
    expect(descripcion).toContain("`pendienteDesde`");
  });

  it("REQ-BIE-005: un segundo pedido con la misma perdida no la registra ni la avisa otra vez", async () => {
    const { control, pendiente } = await conElControlPerdido();
    falla(await responder((await pedido([pendiente])).id, "rechazo"), 200);
    const segundo = await pedido([pendiente]);
    expect(segundo.controlesSalteados.map((c) => c.fotoId)).toEqual([control.id]);
    expect((await eventos()).filter((e) => e.tipo === "bienes.foto-guardada-perdida")).toHaveLength(1);
    expect((await auditoria()).filter((r) => r.accion === "registrar-foto-guardada-perdida")).toHaveLength(1);
    expect((await perdidas(USUARIOS.concesionario)).fotos).toHaveLength(1);
  });
});

describe("cuándo no alcanza (T1-423)", () => {
  it("REQ-BIE-005: con guardadas sanas de un solo lado no se pide", async () => {
    const soloAntes = await cargarUna("real", "primera");
    const primera = await cargarUna("caida", "p1");
    await cargarUna("real", "sana");
    await perder(soloAntes);
    esperar();
    // La anterior se perdió y no hay otra; la posterior está bien.
    falla(await pedirCierre([primera]), 503, "almacen-sin-comprobar");
    // La más reciente se perdió: no hay ninguna posterior.
    const segunda = await cargarUna("caida", "p2");
    const masReciente = await cargarUna("real", "mas-reciente");
    await perder(masReciente);
    esperar();
    falla(await pedirCierre([segunda]), 503, "almacen-sin-comprobar");
    await nadaCambio(primera, segunda);
  });

  it("REQ-BIE-005: sin ninguna anterior y con la posterior perdida, no se pide aunque haya otra posterior", async () => {
    const pendiente = await cargarUna("caida", "pendiente");
    const posterior = await cargarUna("real", "posterior");
    await cargarUna("real", "ultima");
    await perder(posterior);
    esperar();
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    await nadaCambio(pendiente);
  });

  it("REQ-BIE-005: si el almacén no responde por una guardada, o tiene otra versión, no se la saltea", async () => {
    // Con otra sana detrás: si se la salteara, se podría pedir.
    await cargarUna("real", "vieja");
    const { anterior, control, pendiente } = await conElControlPerdido();
    for (const foto of [control, anterior]) {
      consultar = async (clave) => {
        if (clave === foto.clave) throw Object.assign(new Error("Acceso denegado"), { name: "AccessDenied" });
        return elReal().almacen.consultar(clave);
      };
      falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
      consultar = async (clave) => {
        const visto = await elReal().almacen.consultar(clave === foto.clave ? anterior.clave : clave);
        return visto && clave === foto.clave ? { ...visto, version: "otra" } : visto;
      };
      falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    }
    await nadaCambio(pendiente);
  });

  it("REQ-BIE-005: con más perdidas seguidas que el tope no se sigue buscando", async () => {
    await cargarUna("real", "sana");
    const seguidas = [
      ...(await cargar("real", ["extra"])),
      ...(await cargar(
        "real",
        Array.from({ length: MAXIMO_DE_CONTROLES_SALTEADOS }, (_, i) => `seguida-${i}`),
      )),
    ];
    const pendiente = await cargarUna("caida", "pendiente");
    await cargarUna("real", "ultima");
    esperar();
    let ausentes = new Set(seguidas.map((f) => f.clave));
    consultar = async (clave) => (ausentes.has(clave) ? null : elReal().almacen.consultar(clave));
    falla(await pedirCierre([pendiente]), 503, "almacen-sin-comprobar");
    await nadaCambio(pendiente);
    ausentes = new Set(seguidas.slice(1).map((f) => f.clave));
    expect((await pedido([pendiente])).controlesSalteados).toHaveLength(MAXIMO_DE_CONTROLES_SALTEADOS);
  });

  it("REQ-BIE-005: con el almacén equivocado no se pide ni se confirma ninguna, haya las guardadas que haya en los dos buckets", async () => {
    const { control, pendiente } = await conElControlPerdido();
    const existe = await cargarUna("cortada", "existe");
    esperar();
    const { id } = await pedido([pendiente]);

    deLaConfiguracion = await elReal().enOtroBucket("crm-pruebas-bienes-control-perdido");
    await cargarUna("real", "en-el-otro-1");
    await cargarUna("real", "en-el-otro-2");
    esperar();
    falla(await pedirCierre([existe]), 503, "almacen-sin-comprobar");
    falla(await responder(id, "confirmacion"), 503, "almacen-sin-comprobar");
    // De vuelta en el correcto, la más reciente quedó en el otro: tampoco se cierra hasta que haya una nueva.
    deLaConfiguracion = elReal().almacen;
    falla(await responder(id, "confirmacion"), 503, "almacen-sin-comprobar");
    expect(await estados(pendiente, existe, control)).toEqual(["pendiente", "pendiente", "guardada"]);
    expect((await perdidas(USUARIOS.concesionario)).fotos.map((f) => f.fotoId)).toEqual([control.id]);
    await cargarUna("real", "nueva");
    falla(await responder(id, "confirmacion"), 200);
    expect(await estados(pendiente, existe)).toEqual(["fallida", "pendiente"]);
  });

  it("REQ-BIE-005: si al confirmar falta otro control que al pedir, 409 y no se cierra ninguna; si el salteado volvió, se confirma", async () => {
    // Más vieja que todas: queda una sana de cada lado también cuando falta la anterior.
    await cargarUna("real", "vieja");
    const { anterior, control, pendiente } = await conElControlPerdido();
    const { id } = await pedido([pendiente]);
    const ausentes = new Set([anterior.clave, control.clave]);
    consultar = async (clave) => (ausentes.has(clave) ? null : elReal().almacen.consultar(clave));
    const registradas = async () => ({
      perdidas: (await perdidas(USUARIOS.concesionario)).fotos.map((f) => f.fotoId).sort(),
      auditadas: (await auditoria())
        .filter((r) => r.accion === "registrar-foto-guardada-perdida")
        .map((r) => [r.actor, r.recurso, r.despues.fotoId, r.despues.clave]),
      avisadas: (await eventos()).filter((e) => e.tipo === "bienes.foto-guardada-perdida").map((e) => e.datos.fotoId),
    });
    const alPedir = {
      perdidas: [control.id],
      auditadas: [
        ["usuario:u-concesionario", `bienes.observacion/${control.observacionId}`, control.id, control.clave],
      ],
      avisadas: [control.id],
    };
    // Quien pidió y quien no tiene permiso o alcance no hacen que quede registrada.
    falla(await responder(id, "confirmacion", USUARIOS.concesionario), 403, "separacion-de-funciones");
    falla(await responder(id, "confirmacion", USUARIOS.operadorDeLaConcesionaria), 403);
    falla(await responder(id, "confirmacion", USUARIOS.cnrt), 403);
    falla(await responder(id, "confirmacion", USUARIOS.soloUrquiza), 404);
    falla(await responder(id, "confirmacion", USUARIOS.otraEmpresa), 404);
    expect(await registradas()).toEqual(alPedir);
    // Dos a la vez, cuando la otra perdida todavía no está registrada: las dos quieren registrarla.
    const [respuesta, aLaPar] = await Promise.all([responder(id, "confirmacion"), responder(id, "confirmacion")]);
    falla(respuesta, 409, "controles-distintos");
    falla(aLaPar, 409, "controles-distintos");
    expect(respuesta.json<{ errores: { campo: string }[] }>().errores.map((e) => e.campo)).toEqual([
      `fotos/${pendiente.id}`,
    ]);
    expect(respuesta.body).not.toContain(anterior.id);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
    // La otra que se perdió queda registrada aunque no se cierre nada, y una sola vez.
    const conLaOtra = {
      perdidas: [anterior.id, control.id].sort(),
      auditadas: [
        ...alPedir.auditadas,
        ["usuario:u-colega", `bienes.observacion/${anterior.observacionId}`, anterior.id, anterior.clave],
      ],
      avisadas: [control.id, anterior.id],
    };
    expect(await registradas()).toEqual(conLaOtra);
    falla(await responder(id, "confirmacion"), 409, "controles-distintos");
    const aLaVez = await Promise.all([responder(id, "confirmacion"), responder(id, "confirmacion")]);
    for (const otra of aLaVez) falla(otra, 409, "controles-distintos");
    expect(await registradas()).toEqual(conLaOtra);
    expect(await estados(pendiente, anterior)).toEqual(["pendiente", "guardada"]);

    // El control aparece, con su versión: el almacén quedó mejor comprobado que al pedir.
    const { rows } = await entorno.base.pool.query<{ version: string }>(
      "select archivo_version as version from bienes.fotos_de_observacion where id = $1",
      [control.id],
    );
    const versionDelControl = String(rows[0]?.version);
    consultar = async (clave) => {
      const visto = await elReal().almacen.consultar(clave === control.clave ? anterior.clave : clave);
      return visto && clave === control.clave ? { ...visto, version: versionDelControl } : visto;
    };
    falla(await responder(id, "confirmacion"), 200);
    expect(await estados(pendiente)).toEqual(["fallida"]);
  });

  it("REQ-BIE-005: si falla la publicación de la guardada perdida, no queda ni el pedido ni el registro", async () => {
    const { pendiente } = await conElControlPerdido();
    await entorno.base.pool.query(`
      create function public.outbox_roto() returns trigger language plpgsql as
        $$ begin raise exception 'outbox roto a propósito'; end $$;
      create trigger outbox_roto before insert on eventos.outbox
        for each row when (new.tipo = 'bienes.foto-guardada-perdida') execute function public.outbox_roto();`);
    falla(await pedirCierre([pendiente]), 500);
    await nadaCambio(pendiente);
  });

  it("REQ-BIE-005: si al confirmar falla la publicación de otra perdida, tampoco queda el registro ni la auditoría", async () => {
    await cargarUna("real", "vieja");
    const { anterior, control, pendiente } = await conElControlPerdido();
    const { id } = await pedido([pendiente]);
    const antes = { auditoria: await auditoria(), eventos: await eventos() };
    await perder(anterior);
    await entorno.base.pool.query(`
      create function public.outbox_roto() returns trigger language plpgsql as
        $$ begin raise exception 'outbox roto a propósito'; end $$;
      create trigger outbox_roto before insert on eventos.outbox
        for each row when (new.tipo = 'bienes.foto-guardada-perdida') execute function public.outbox_roto();`);
    falla(await responder(id, "confirmacion"), 500);
    expect((await perdidas(USUARIOS.concesionario)).fotos.map((f) => f.fotoId)).toEqual([control.id]);
    expect({ auditoria: await auditoria(), eventos: await eventos() }).toEqual(antes);
    expect(await estados(pendiente)).toEqual(["pendiente"]);
  });

  it("REQ-BIE-005: si al confirmar cambió lo que el almacén dice de la pedida, la otra guardada perdida también queda registrada", async () => {
    await cargarUna("real", "vieja");
    const { anterior, control, pendiente } = await conElControlPerdido();
    const { id } = await pedido([pendiente]);
    await perder(anterior);
    const ultimaSana = (await cargarUna("real", "otra-ultima")).clave;
    consultar = async (clave) => {
      if (clave !== pendiente.clave) return elReal().almacen.consultar(clave);
      const visto = await elReal().almacen.consultar(ultimaSana);
      return visto && { ...visto, modoBloqueo: "GOVERNANCE" };
    };
    falla(await responder(id, "confirmacion"), 409, "foto-con-otro-hallazgo");
    expect((await perdidas(USUARIOS.concesionario)).fotos.map((f) => f.fotoId).sort()).toEqual(
      [anterior.id, control.id].sort(),
    );
  });
});

describe("la guardada perdida de otra empresa o fuera del alcance (T1-423)", () => {
  it("REQ-BIE-005: el pedido dice que se salteó una, sin nombrarla; la ve su empresa, sin saber quién ni por qué pedido se supo", async () => {
    const { otraEmpresa, concesionario, colega } = USUARIOS;
    const { control, pendiente } = await conElControlPerdido({ delControl: { usuario: otraEmpresa } });
    const creado = await pedido([pendiente]);
    const anonimo = {
      fotoId: null,
      observacionId: null,
      bienId: null,
      hallazgo: "archivo-ausente",
      subidaEn: control.subidaEn,
      fotos: [pendiente.id],
    };
    expect(creado.controlesSalteados).toEqual([anonimo]);
    const leido = await pedir(colega, "GET", `${CIERRES}/${creado.id}`);
    expect(leido.json<Pedido>().controlesSalteados).toEqual([anonimo]);
    const confirmado = await responder(creado.id, "confirmacion");
    falla(confirmado, 200);
    const cierres = (await eventos()).filter((e) => e.tipo !== "bienes.foto-guardada-perdida");
    for (const publico of [JSON.stringify(creado), leido.body, confirmado.body, JSON.stringify(cierres)]) {
      for (const dato of [control.id, control.clave, control.observacionId, control.bienId, "otra-concesionaria"]) {
        expect(publico).not.toContain(dato);
      }
    }
    // En la auditoría sí dice cuál fue.
    const registro = (await auditoria()).find((r) => r.accion === "confirmar-cierre-de-fotos");
    expect(registro?.despues.controlesSalteados).toMatchObject([{ id: control.id, clave: control.clave }]);
    // La de la perdida es de la otra empresa: no nombra las fotos ni el pedido por los que se supo (contrato 7.2.10.2).
    const deLaPerdida = (await auditoria()).filter((r) => r.accion === "registrar-foto-guardada-perdida");
    expect(deLaPerdida.map((r) => r.despues.fotoId)).toEqual([control.id]);
    for (const dato of [creado.id, pendiente.id]) expect(JSON.stringify(deLaPerdida)).not.toContain(dato);

    expect((await perdidas(concesionario)).fotos).toEqual([]);
    const deLaOtra = await perdidas(otraEmpresa);
    expect(deLaOtra.fotos.map((f) => f.fotoId)).toEqual([control.id]);
    const evento = (await eventos()).find((e) => e.tipo === "bienes.foto-guardada-perdida");
    expect(evento?.datos).toEqual({
      fotoId: control.id,
      observacionId: control.observacionId,
      bienId: control.bienId,
      empresaId: "otra-concesionaria",
      linea: "belgrano",
      hallazgo: "archivo-ausente",
      en: expect.any(String),
    });
    for (const publico of [JSON.stringify(deLaOtra), JSON.stringify(evento)]) {
      for (const dato of ["u-concesionario", creado.id, pendiente.id]) expect(publico).not.toContain(dato);
    }
  });

  it("REQ-BIE-005: la de otra línea de la empresa la ve solo quien tiene alcance sobre su bien", async () => {
    const { control, pendiente } = await conElControlPerdido({ deLaPedida: { linea: "urquiza", ramal: "u1" } });
    const creado = await pedido([pendiente], USUARIOS.soloUrquiza);
    expect(creado.controlesSalteados.map((c) => c.fotoId)).toEqual([null]);
    const leido = await pedir(USUARIOS.colega, "GET", `${CIERRES}/${creado.id}`);
    expect(leido.json<Pedido>().controlesSalteados.map((c) => c.fotoId)).toEqual([control.id]);
    expect((await perdidas(USUARIOS.soloUrquiza)).fotos).toEqual([]);
    expect((await perdidas(USUARIOS.concesionario, "?linea=urquiza")).fotos).toEqual([]);
    expect((await perdidas(USUARIOS.concesionario, "?linea=belgrano")).fotos).toHaveLength(1);
  });

  it("REQ-BIE-005: las guardadas perdidas las consulta solo el concesionario, paginadas", async () => {
    await cargarUna("real", "sana");
    const seguidas = await cargar("real", ["a", "b"]);
    const pendiente = await cargarUna("caida", "pendiente");
    await cargarUna("real", "ultima");
    for (const foto of seguidas) await perder(foto);
    esperar();
    await pedido([pendiente]);
    for (const usuario of [USUARIOS.subcontratistaC3, USUARIOS.operadorDeLaConcesionaria, USUARIOS.cnrt]) {
      falla(await pedir(usuario, "GET", PERDIDAS), 403);
    }
    const ids = seguidas.map((f) => f.id).sort();
    const primera = await perdidas(USUARIOS.concesionario, "?limite=1");
    expect(primera).toMatchObject({ fotos: [{ fotoId: ids[0] }], siguiente: ids[0] });
    expect(await perdidas(USUARIOS.concesionario, `?limite=1&despuesDe=${ids[0]}`)).toMatchObject({
      fotos: [{ fotoId: ids[1] }],
      siguiente: null,
    });
  });

  it("REQ-BIE-005: si la guardada sin retención después ya no está, queda registrado también eso", async () => {
    const { anterior, control, pendiente } = await conElControlPerdido();
    // La versión borrada sigue ahí: se simula que primero estaba sin COMPLIANCE.
    consultar = await sinRetencion(control, anterior);
    const primero = await pedido([pendiente]);
    consultar = null;
    falla(await responder(primero.id, "confirmacion"), 409, "controles-distintos");
    falla(await responder(primero.id, "rechazo"), 200);
    entorno.reloj.avanzar(60_000);
    await pedido([pendiente]);
    const { rows: registradas } = await entorno.base.pool.query(
      "select hallazgo from bienes.fotos_guardadas_perdidas order by hallazgo",
    );
    expect(registradas).toEqual([{ hallazgo: "archivo-ausente" }, { hallazgo: "sin-retencion-compliance" }]);
    expect((await perdidas(USUARIOS.concesionario)).fotos).toMatchObject([{ hallazgo: "archivo-ausente" }]);
  });

  it("REQ-BIE-005: si la que no estaba aparece sin la retención, la lista muestra ese hallazgo, que es el último nuevo", async () => {
    const { anterior, control, pendiente } = await conElControlPerdido();
    falla(await responder((await pedido([pendiente])).id, "rechazo"), 200);
    entorno.reloj.avanzar(60_000);
    const desde = entorno.reloj.ahora().toISOString();
    consultar = await sinRetencion(control, anterior);
    falla(await responder((await pedido([pendiente])).id, "rechazo"), 200);
    const ultimo = [{ fotoId: control.id, hallazgo: "sin-retencion-compliance", registradaEn: desde }];
    expect((await perdidas(USUARIOS.concesionario)).fotos).toMatchObject(ultimo);
    // Vuelve a no estar: esa respuesta ya estaba registrada, así que se sigue viendo la anterior.
    consultar = null;
    entorno.reloj.avanzar(60_000);
    await pedido([pendiente]);
    expect((await perdidas(USUARIOS.concesionario)).fotos).toMatchObject(ultimo);
  });
});
