// Las altas que el teléfono carga sin conexión (puntos y pasivos de la línea de base) cuando no salen a la primera
// (T1-665; REQ-PLA-003; Ley 25.326, art. 9): lo que se sube se anota antes, y el mismo envío otra vez usa lo ya subido.
// Por ruta, con la API como crm_app, PostgreSQL y el almacén reales y la cabeza de la auditoría tomada de verdad por otra
// conexión. El bucket es propio de la corrida, para contar todo lo que quedó, lo nombre algo o no.
import { randomUUID } from "node:crypto";
import { huellaSha256, validarArchivo } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;
let almacenDeVerdad: Entorno["dependencias"]["almacen"];

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: `crm-pruebas-ambiente-envios-${randomUUID().slice(0, 8)}` });
  almacenDeVerdad = entorno.dependencias.almacen;
});

afterEach(() => {
  entorno.dependencias.almacen = almacenDeVerdad;
  delete entorno.dependencias.tamanoMaximoDeArchivo;
});

afterAll(() => entorno?.cerrar());

const foto = () => ({
  tipo: "image/jpeg",
  contenido: enBase64(
    jpegConExif({
      fechaHora: "2027:01:10 10:30:00",
      desfase: "-03:00",
      posicion: { lat: -26.75, lon: -65.2 },
      relleno: ++semilla,
    }),
  ),
});
/** Los mismos bytes con `demas` ceros al final: otra foto válida, más pesada. */
const agrandar = (f: ReturnType<typeof foto>, demas: number) => ({
  ...f,
  contenido: enBase64(new Uint8Array(Buffer.concat([Buffer.from(f.contenido, "base64"), Buffer.alloc(demas)]))),
});
const pesoDe = (f: { contenido: string }) => Buffer.from(f.contenido, "base64").length;
const huellaDe = (f: { contenido: string }) => huellaSha256(new Uint8Array(Buffer.from(f.contenido, "base64")));

const comun = { linea: "belgrano", ramal: "c3", descripcion: "Residuos junto a la vía", relevadoEl: "2027-01-10" };
const ALTAS = [
  {
    que: "un punto",
    ruta: "/ambiente/linea-de-base/puntos",
    recurso: "ambiente.punto-linea-base",
    evento: { tipo: "ambiente.punto-de-linea-de-base-registrado", id: "puntoId" },
    cuerpo: () => ({ ...comun, km: 5.25, fotos: [foto(), foto()] }),
  },
  {
    que: "un pasivo",
    ruta: "/ambiente/linea-de-base/pasivos",
    recurso: "ambiente.pasivo-linea-base",
    evento: { tipo: "ambiente.pasivo-de-linea-de-base-registrado", id: "pasivoId" },
    cuerpo: () => ({
      ...comun,
      kmInicio: 2,
      kmFin: 2.4,
      tipo: "basural",
      extensionEstimadaM: 400,
      fotos: [foto(), foto()],
    }),
  },
];
const [PUNTO, PASIVO] = ALTAS as [(typeof ALTAS)[0], (typeof ALTAS)[0]];

async function enviar(ruta: string, cuerpo: object, clave?: string, usuario: Usuario = USUARIOS.concesionario) {
  return entorno.app.inject({
    method: "POST",
    url: ruta,
    headers: {
      authorization: `Bearer ${await entorno.token(usuario)}`,
      ...(clave === undefined ? {} : { "idempotency-key": clave }),
    },
    payload: cuerpo,
  });
}

/** Otra conexión con la cabeza de la auditoría tomada mientras dura `hacer`: `auditar()` contesta 503 a los 2 s. */
async function conLaAuditoriaOcupada<T>(hacer: () => Promise<T>): Promise<T> {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("begin");
    await cliente.query("select secuencia from auditoria.tomar_cabeza()");
    return await hacer();
  } finally {
    await cliente.query("rollback");
    cliente.release();
  }
}

/** El almacén de verdad con un máximo de `tamanoMaximo` bytes, que controla al subir, como el de producción. */
const almacenConTope = (tamanoMaximo: number): typeof almacenDeVerdad => ({
  ...almacenDeVerdad,
  subir: async (entrada, opciones) => {
    validarArchivo(entrada, { tamanoMaximo, tiposPermitidos: ["image/jpeg"] });
    return almacenDeVerdad.subir(entrada, opciones);
  },
});

/** Alguien de la concesionaria corrige el ramal de lo que cargó otra persona. */
async function pasarDeRamal(url: string, ramal: string) {
  const editado = await entorno.app.inject({
    method: "PATCH",
    url,
    headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
    payload: { version: 1, ramal, descripcion: "Corregido por la oficina" },
  });
  expect(editado.statusCode, editado.body).toBe(200);
}

/** Lo que agregó `hacer`: objetos en el almacén y filas en cada tabla. */
async function loQueQueda(hacer: () => Promise<unknown>) {
  const mirar = async () => {
    const { rows } = await sql<Record<"registros" | "fotos" | "cargas" | "envios" | "auditados" | "eventos", string[]>>`
      select array(select id from ambiente.puntos_linea_base union all select id from ambiente.pasivos_linea_base) as registros,
             array(select clave from ambiente.fotos_linea_base) as fotos,
             array(select clave from ambiente.cargas_de_archivos) as cargas,
             array(select id from ambiente.envios_con_archivos) as envios,
             array(select secuencia::text from auditoria.registro) as auditados,
             array(select seq::text from eventos.outbox) as eventos`.execute(entorno.dbDuena);
    return { ...(rows[0] as NonNullable<(typeof rows)[0]>), objetos: await entorno.clavesEnElAlmacen() };
  };
  const antes = await mirar();
  await hacer();
  const despues = await mirar();
  const nuevo = (que: keyof typeof antes) => despues[que].filter((x) => !antes[que].includes(x)).sort();
  return {
    registros: nuevo("registros"),
    fotos: nuevo("fotos"),
    cargas: nuevo("cargas"),
    envios: nuevo("envios"),
    auditados: nuevo("auditados"),
    eventos: nuevo("eventos"),
    objetos: nuevo("objetos"),
  };
}

/** La consulta de SPEC.md, «Envíos con archivos»: lo que se anotó y no se usó. */
const sinUsar = async () =>
  (
    await sql<{ clave: string }>`
      select c.clave from ambiente.cargas_de_archivos c
        join ambiente.envios_con_archivos e on e.id = c.envio_id
       where not exists (select 1 from ambiente.fotos_linea_base f where f.id = c.id)`.execute(entorno.dbDuena)
  ).rows.map((f) => f.clave);

describe.each(ALTAS)("$que cargado sin conexión", ({ ruta, recurso, evento, cuerpo }) => {
  it("REQ-PLA-003: el mismo envío tres veces, con la auditoría ocupada en las dos primeras, deja un registro y un archivo por foto", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    const estados: number[] = [];
    let creado: { id: string; fotos: { huella: string; clave: string; version: string }[] } | undefined;
    const queda = await loQueQueda(async () => {
      await conLaAuditoriaOcupada(async () => {
        for (let i = 0; i < 2; i++) {
          const rechazado = await enviar(ruta, envio, clave);
          estados.push(rechazado.statusCode);
          expect(rechazado.json().codigo).toBe("auditoria-ocupada");
        }
      });
      const aceptado = await enviar(ruta, envio, clave);
      estados.push(aceptado.statusCode);
      creado = aceptado.json();
    });
    expect(estados).toEqual([503, 503, 201]);
    expect(queda.registros).toEqual([creado?.id]);
    expect(queda.objetos).toHaveLength(2);
    // Cada archivo lo nombran su carga y su foto, y no hay ninguno de más.
    expect(queda.cargas).toEqual(queda.objetos);
    expect(queda.fotos).toEqual(queda.objetos);
    expect(creado?.fotos.map((f) => f.huella).sort()).toEqual(envio.fotos.map(huellaDe).sort());
    expect(queda.envios).toHaveLength(1);
    expect(queda.auditados).toHaveLength(1);
    expect(queda.eventos).toHaveLength(1);
    // Lo guardado es la versión que está en el almacén, entera.
    for (const f of creado?.fotos ?? []) expect((await almacenDeVerdad.leer(f)).huella).toBe(f.huella);
  });

  it("REQ-PLA-003: con la auditoría ocupada, sin clave y sin reintento, ningún archivo queda sin algo que lo nombre", async () => {
    const queda = await loQueQueda(() =>
      conLaAuditoriaOcupada(async () => expect((await enviar(ruta, cuerpo())).statusCode).toBe(503)),
    );
    expect(queda.registros).toEqual([]);
    expect(queda.objetos).toHaveLength(2);
    expect(queda.cargas).toEqual(queda.objetos);
    expect(await sinUsar()).toEqual(expect.arrayContaining(queda.objetos));
  });

  it("REQ-PLA-003: un envío que ya se guardó, mandado otra vez, contesta lo mismo y no agrega nada", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    const primero = await enviar(ruta, envio, clave);
    expect(primero.statusCode, primero.body).toBe(201);
    let segundo: typeof primero | undefined;
    const queda = await loQueQueda(async () => {
      segundo = await enviar(ruta, envio, clave);
    });
    expect(segundo?.statusCode).toBe(201);
    expect(segundo?.json()).toEqual(primero.json());
    expect(segundo?.headers.location).toBe(primero.headers.location);
    expect(Object.values(queda).flat()).toEqual([]);
    expect(await sinUsar()).not.toEqual(
      expect.arrayContaining(primero.json().fotos.map((f: { clave: string }) => f.clave)),
    );
  });

  it.each([
    ["otra foto", (e: ReturnType<typeof cuerpo>) => ({ ...e, fotos: [e.fotos[0], foto()] })],
    ["una foto menos", (e: ReturnType<typeof cuerpo>) => ({ ...e, fotos: e.fotos.slice(0, 1) })],
    ["las fotos en otro orden", (e: ReturnType<typeof cuerpo>) => ({ ...e, fotos: [...e.fotos].reverse() })],
    ["otra descripción", (e: ReturnType<typeof cuerpo>) => ({ ...e, descripcion: "Otra cosa" })],
    [
      "otra captura del dispositivo",
      (e: ReturnType<typeof cuerpo>) => ({
        ...e,
        fotos: [{ ...e.fotos[0], dispositivo: { tomadaEn: "2027-01-10T10:31:00-03:00" } }, e.fotos[1]],
      }),
    ],
  ])("REQ-PLA-003: la misma clave con %s se rechaza sin contestar lo guardado ni subir nada", async (_, cambiar) => {
    const envio = cuerpo();
    const clave = randomUUID();
    const primero = await enviar(ruta, envio, clave);
    expect(primero.statusCode, primero.body).toBe(201);
    const queda = await loQueQueda(async () => {
      const otro = await enviar(ruta, cambiar(envio), clave);
      expect(otro.statusCode).toBe(422);
      expect(otro.json().codigo).toBe("clave-de-idempotencia-usada");
      expect(otro.headers.location).toBeUndefined();
      expect(otro.body).not.toContain(primero.json().id);
      expect(otro.body).not.toContain(clave);
    });
    expect(Object.values(queda).flat()).toEqual([]);
  });

  it.each([
    ["otra persona de la empresa", { ...USUARIOS.concesionario, id: "u-otra-persona" }],
    // El mismo id en otra empresa: la clave tampoco se cruza.
    ["otra empresa", { ...USUARIOS.otraEmpresa, id: USUARIOS.concesionario.id }],
  ])("REQ-PLA-003: la clave que ya usó alguien le sirve a %s como si fuera nueva", async (_, otra) => {
    for (const cambios of [{}, { descripcion: "Lo que vio otra persona" }]) {
      const envio = cuerpo();
      const clave = randomUUID();
      const primero = await enviar(ruta, envio, clave);
      expect(primero.statusCode, primero.body).toBe(201);
      const suya = await enviar(ruta, { ...envio, ...cambios }, clave, otra);
      expect(suya.statusCode, suya.body).toBe(201);
      expect(suya.json()).toMatchObject({ empresaId: otra.empresa, registradoPor: `usuario:${otra.id}` });
      expect(suya.json().id).not.toBe(primero.json().id);
      const claves = [...primero.json().fotos, ...suya.json().fotos].map((f: { clave: string }) => f.clave);
      expect(new Set(claves).size).toBe(4);
    }
  });

  it("REQ-PLA-003: el mismo envío varias veces a la vez deja un registro y un archivo por foto", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    const queda = await loQueQueda(async () => {
      const respuestas = await Promise.all([1, 2, 3, 4].map(() => enviar(ruta, envio, clave)));
      const guardados = respuestas.filter((r) => r.statusCode === 201);
      expect(guardados.length).toBeGreaterThan(0);
      expect(new Set(guardados.map((r) => r.json().id)).size).toBe(1);
      // El que llega mientras el otro se está guardando reintenta (503): nunca un 4xx, que la cola da por definitivo.
      for (const r of respuestas.filter((x) => x.statusCode !== 201)) {
        expect(r.statusCode, r.body).toBe(503);
        expect(r.json().codigo).toBe("envio-en-curso");
      }
      expect((await enviar(ruta, envio, clave)).json()).toEqual(guardados[0]?.json());
    });
    expect(queda.registros).toHaveLength(1);
    expect(queda.objetos).toHaveLength(2);
    expect(queda.fotos).toEqual(queda.objetos);
    expect(queda.cargas).toEqual(queda.objetos);
    expect(queda.auditados).toHaveLength(1);
    expect(queda.eventos).toHaveLength(1);
  });

  it("REQ-PLA-003: el que llega mientras el otro espera la auditoría no espera también: 503 y se reintenta", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    const queda = await loQueQueda(async () => {
      const respuestas = await conLaAuditoriaOcupada(() => Promise.all([1, 2].map(() => enviar(ruta, envio, clave))));
      expect(respuestas.map((r) => r.statusCode)).toEqual([503, 503]);
      expect(respuestas.map((r) => r.json().codigo).sort()).toEqual(["auditoria-ocupada", "envio-en-curso"]);
      expect((await enviar(ruta, envio, clave)).statusCode).toBe(201);
    });
    expect(queda.registros).toHaveLength(1);
    expect(queda.objetos).toHaveLength(2);
    expect(queda.fotos).toEqual(queda.objetos);
  });

  it("REQ-PLA-003: si el proceso se corta después de anotar, o con una foto subida, el reintento completa lo que falta", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    let subidas = 0;
    // Lo que deja un proceso que muere: lo anotado, confirmado, y las primeras `hasta` fotos en el almacén de verdad.
    const cortarDespuesDe = (hasta: number) => {
      subidas = 0;
      entorno.dependencias.almacen = {
        ...almacenDeVerdad,
        subir: (entrada) =>
          ++subidas > hasta ? Promise.reject(new Error("proceso cortado")) : almacenDeVerdad.subir(entrada),
      };
    };
    const queda = await loQueQueda(async () => {
      const alAnotar = await loQueQueda(async () => {
        cortarDespuesDe(0);
        expect((await enviar(ruta, envio, clave)).statusCode).toBe(500);
      });
      expect(alAnotar.cargas).toHaveLength(2);
      expect(alAnotar.objetos).toEqual([]);
      const conUna = await loQueQueda(async () => {
        cortarDespuesDe(1);
        expect((await enviar(ruta, envio, clave)).statusCode).toBe(500);
      });
      expect(conUna.cargas).toEqual([]);
      expect(conUna.objetos).toHaveLength(1);
      entorno.dependencias.almacen = almacenDeVerdad;
      expect((await enviar(ruta, envio, clave)).statusCode).toBe(201);
    });
    expect(queda.registros).toHaveLength(1);
    expect(queda.objetos).toHaveLength(2);
    expect(queda.fotos).toEqual(queda.objetos);
    expect(queda.cargas).toEqual(queda.objetos);
  });

  it("REQ-PLA-003: ni la clave de idempotencia ni la del envío llegan a la auditoría o al evento, que son los de siempre", async () => {
    const clave = randomUUID();
    const creado = await enviar(ruta, cuerpo(), clave);
    expect(creado.statusCode, creado.body).toBe(201);
    const { id } = creado.json();
    const { rows } = await sql<{ texto: string }>`
      select r::text as texto from auditoria.registro r where recurso = ${`${recurso}/${id}`}
      union all
      select o::text from eventos.outbox o where tipo = ${evento.tipo} and datos ->> ${evento.id} = ${id}`.execute(
      entorno.dbDuena,
    );
    expect(rows).toHaveLength(2);
    for (const { texto } of rows) {
      expect(texto).not.toContain(clave);
      expect(texto).not.toContain("env_");
    }
    // Tampoco queda en lo anotado: con ella se podría probar qué decía la descripción.
    const { rows: anotados } = await sql<{ texto: string }>`
      select e::text as texto from ambiente.envios_con_archivos e where registro_id = ${id}`.execute(entorno.dbDuena);
    expect(anotados).toHaveLength(1);
    expect(anotados[0]?.texto).not.toContain(clave);
  });

  it("REQ-PLA-003: un envío ya guardado que pasó a un ramal que quien lo mandó no ve contesta 204, sin sus datos y sin agregar nada", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    const quien = USUARIOS.subcontratista;
    const primero = await enviar(ruta, envio, clave, quien);
    expect(primero.statusCode, primero.body).toBe(201);
    const { id } = primero.json();
    await pasarDeRamal(`${ruta}/${id}`, "c14");
    const queda = await loQueQueda(async () => {
      const otraVez = await enviar(ruta, envio, clave, quien);
      // Un 2xx: la cola del teléfono lo saca de los pendientes. Con un 404 lo daría por rechazado.
      expect(otraVez.statusCode, otraVez.body).toBe(204);
      expect(otraVez.body).toBe("");
      expect(otraVez.headers.location).toBeUndefined();
      // Con otra cosa adentro, la clave se rechaza igual que siempre.
      const otraCosa = await enviar(ruta, { ...envio, descripcion: "Otra cosa" }, clave, quien);
      expect(otraCosa.statusCode).toBe(422);
      expect(otraCosa.json().codigo).toBe("clave-de-idempotencia-usada");
    });
    expect(Object.values(queda).flat()).toEqual([]);
    // Leerlo sigue siendo 404: el 204 no abre nada.
    const leido = await entorno.app.inject({
      url: `${ruta}/${id}`,
      headers: { authorization: `Bearer ${await entorno.token(quien)}` },
    });
    expect(leido.statusCode).toBe(404);
  });

  it.each([
    ["ya no tiene un rol que escriba", { ...USUARIOS.subcontratista, roles: ["cnrt" as const] }, 403],
    [
      "ya no tiene el ramal que mandó",
      { ...USUARIOS.subcontratista, alcance: { ...USUARIOS.subcontratista.alcance, ramales: ["c14"] } },
      404,
    ],
  ])("REQ-PLA-003: con el envío ya guardado, quien %s recibe el rechazo de siempre", async (_, ahora, estado) => {
    const envio = cuerpo();
    const clave = randomUUID();
    const primero = await enviar(ruta, envio, clave, USUARIOS.subcontratista);
    expect(primero.statusCode, primero.body).toBe(201);
    const queda = await loQueQueda(async () => {
      const guardado = await enviar(ruta, envio, clave, ahora);
      expect(guardado.statusCode).toBe(estado);
      expect(guardado.body).not.toContain(primero.json().id);
      // Lo mismo que con una clave nunca usada: no dice que ya estaba.
      const nuevo = await enviar(ruta, envio, randomUUID(), ahora);
      const { traceId: _g, ...rechazo } = guardado.json();
      const { traceId: _n, ...deSiempre } = nuevo.json();
      expect(rechazo).toEqual(deSiempre);
    });
    expect(Object.values(queda).flat()).toEqual([]);
  });

  it("REQ-PLA-003: con `tamanoMaximoDeArchivo`, una segunda foto demasiado grande se rechaza antes de anotar y de subir la primera", async () => {
    const envio = cuerpo();
    const [chica] = envio.fotos as [ReturnType<typeof foto>];
    const tope = pesoDe(chica);
    entorno.dependencias.almacen = almacenConTope(tope);
    entorno.dependencias.tamanoMaximoDeArchivo = tope;
    const queda = await loQueQueda(async () => {
      const respuesta = await enviar(ruta, { ...envio, fotos: [chica, agrandar(chica, 1)] }, randomUUID());
      expect(respuesta.statusCode, respuesta.body).toBe(413);
      expect(respuesta.json().codigo).toBe("archivo-demasiado-grande");
    });
    expect(Object.values(queda).flat()).toEqual([]);
    // La que pesa justo el máximo entra.
    expect((await enviar(ruta, { ...envio, fotos: [chica] }, randomUUID())).statusCode).toBe(201);
  });

  it("REQ-PLA-003: sin `tamanoMaximoDeArchivo`, el tamaño lo rechaza el almacén: la primera foto queda, pero anotada", async () => {
    const envio = cuerpo();
    const [chica] = envio.fotos as [ReturnType<typeof foto>];
    entorno.dependencias.almacen = almacenConTope(pesoDe(chica));
    const queda = await loQueQueda(async () => {
      const respuesta = await enviar(ruta, { ...envio, fotos: [chica, agrandar(chica, 1)] }, randomUUID());
      expect(respuesta.statusCode, respuesta.body).toBe(413);
    });
    expect(queda.registros).toEqual([]);
    expect(queda.cargas).toHaveLength(2);
    expect(queda.objetos).toHaveLength(1);
    expect(queda.cargas).toContain(queda.objetos[0]);
  });

  it("REQ-PLA-003: si el máximo bajó después de guardar un envío, su reintento contesta lo guardado", async () => {
    const envio = cuerpo();
    const clave = randomUUID();
    const primero = await enviar(ruta, envio, clave);
    expect(primero.statusCode, primero.body).toBe(201);
    entorno.dependencias.tamanoMaximoDeArchivo = 1;
    const otraVez = await enviar(ruta, envio, clave);
    expect(otraVez.statusCode, otraVez.body).toBe(201);
    expect(otraVez.json()).toEqual(primero.json());
  });
});

describe("la clave de idempotencia de las altas con fotos", () => {
  it("REQ-PLA-003: la clave de un punto no sirve para un pasivo", async () => {
    const clave = randomUUID();
    expect((await enviar(PUNTO.ruta, PUNTO.cuerpo(), clave)).statusCode).toBe(201);
    const queda = await loQueQueda(async () => {
      const otro = await enviar(PASIVO.ruta, PASIVO.cuerpo(), clave);
      expect(otro.statusCode).toBe(422);
      expect(otro.json().codigo).toBe("clave-de-idempotencia-usada");
    });
    expect(Object.values(queda).flat()).toEqual([]);
  });

  it("REQ-PLA-003: una clave que no es un UUID se rechaza sin repetirla y sin anotar ni subir nada", async () => {
    const queda = await loQueQueda(async () => {
      for (const clave of ["Zulma Reservada", `${randomUUID()}, ${randomUUID()}`]) {
        const respuesta = await enviar(PUNTO.ruta, PUNTO.cuerpo(), clave);
        expect(respuesta.statusCode).toBe(400);
        expect(respuesta.body).not.toContain(clave);
      }
    });
    expect(Object.values(queda).flat()).toEqual([]);
  });

  it("REQ-PLA-003: una foto que no es una imagen se rechaza antes de anotar y de subir las demás", async () => {
    const falsa = {
      tipo: "image/png",
      contenido: enBase64(new TextEncoder().encode("no es una imagen")),
      dispositivo: { tomadaEn: "2027-01-10T10:30:00-03:00", posicion: { lat: -26.75, lon: -65.2 } },
    };
    const queda = await loQueQueda(async () => {
      const respuesta = await enviar(PUNTO.ruta, { ...PUNTO.cuerpo(), fotos: [foto(), falsa] }, randomUUID());
      expect(respuesta.statusCode, respuesta.body).toBe(415);
    });
    expect(Object.values(queda).flat()).toEqual([]);
  });

  it("REQ-PLA-003: un reintento devuelve el punto como está hoy, si ya lo editaron", async () => {
    const envio = PUNTO.cuerpo();
    const clave = randomUUID();
    const { id } = (await enviar(PUNTO.ruta, envio, clave)).json();
    const editado = await entorno.app.inject({
      method: "PATCH",
      url: `${PUNTO.ruta}/${id}`,
      headers: { authorization: `Bearer ${await entorno.token(USUARIOS.concesionario)}` },
      payload: { version: 1, descripcion: "Ya limpiaron" },
    });
    expect(editado.statusCode, editado.body).toBe(200);
    const otraVez = await enviar(PUNTO.ruta, envio, clave);
    expect(otraVez.statusCode).toBe(201);
    expect(otraVez.json()).toEqual(editado.json());
  });

  it("REQ-PLA-003: si en la clave anotada hay otro archivo, no se da por bueno y el error no la nombra", async () => {
    const envio = PUNTO.cuerpo();
    const clave = randomUUID();
    entorno.dependencias.almacen = { ...almacenDeVerdad, subir: () => Promise.reject(new Error("proceso cortado")) };
    const { cargas } = await loQueQueda(() => enviar(PUNTO.ruta, envio, clave));
    entorno.dependencias.almacen = almacenDeVerdad;
    const [ajena] = cargas as [string];
    await almacenDeVerdad.subir({ clave: ajena, tipo: "image/jpeg", contenido: jpegConExif({ relleno: ++semilla }) });
    const respuesta = await enviar(PUNTO.ruta, envio, clave);
    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.json().codigo).toBe("archivo-del-envio-distinto");
    expect(respuesta.body).not.toContain(ajena);
  });

  it.each([PUNTO.ruta, PASIVO.ruta])(
    "REQ-PLA-003: el OpenAPI de %s dice qué es el 204 y el 503 del reintento",
    (ruta) => {
      const { paths } = entorno.app.swagger() as unknown as {
        paths: Record<string, { post: { responses: Record<string, { description: string; content?: unknown }> } }>;
      };
      const { responses } = paths[ruta]?.post ?? { responses: {} };
      expect(responses[204]?.description).toContain("ya estaba guardado");
      expect(responses[204]?.content).toBeUndefined();
      expect(responses[503]?.description).toContain("envio-en-curso");
    },
  );
});
