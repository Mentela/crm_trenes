// Límite de frecuencia de las cargas de fotos de las observaciones por usuario (T1-273; REQ-BIE-005; ADR 0002: el
// almacén es COMPLIANCE y lo subido no se borra) contra PostgreSQL real (ADR 0006) y MinIO, con `fastify.inject`. Con
// un tope chico (3 fotos cada 10 minutos) y el reloj inyectado: las dos rutas que cargan fotos y el reintento de una
// pendiente (T1-204) cuentan; pasado el tope, 429 problem+json con `Retry-After`, nada se registra ni se sube, y el
// rechazo queda auditado una vez por ventana; la autorización va antes que el tope; dos pedidos a la vez no lo pasan.
import { createHash, randomUUID } from "node:crypto";
import type { Almacen } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

/** Las claves que recibió `subir`, y si tiene que fallar (como un S3 caído). */
const almacenDePrueba = { subidas: [] as string[], fallar: false };

const almacen: Almacen = {
  prepararBucket: () => (real as NonNullable<typeof real>).almacen.prepararBucket(),
  async subir(entrada) {
    almacenDePrueba.subidas.push(entrada.clave);
    if (almacenDePrueba.fallar) throw new Error("El S3 no responde");
    return (real as NonNullable<typeof real>).almacen.subir(entrada);
  },
  leer: (referencia) => (real as NonNullable<typeof real>).almacen.leer(referencia),
  urlFirmada: (referencia) => (real as NonNullable<typeof real>).almacen.urlFirmada(referencia),
};

const VENTANA_MS = 10 * 60 * 1000;

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", {
    almacen,
    limiteDeCargasDeFotos: { fotos: 3, ventanaMs: VENTANA_MS },
  });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

const INVENTARIO = "/bienes/inventario";
const OBSERVACIONES = "/bienes/observaciones";

/** Un usuario de la concesionaria con permiso de escribir observaciones, distinto en cada test: cada uno su cupo. */
let usuarios = 0;
const otroUsuario = (): Usuario => ({ ...USUARIOS.colega, id: `u-limite-${++usuarios}`, nombre: "Inspector" });

/** Una foto JPEG (empieza con la firma del formato) distinta para cada texto. */
const jpeg = (texto: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${texto}`)]);
const huella = (texto: string) => createHash("sha256").update(jpeg(texto)).digest("hex");
let fotos = 0;
/** Una foto distinta en cada llamada (o la de `texto`, para reenviarla). */
const foto = (texto = `n${++fotos}`) => ({
  tipo: "image/jpeg",
  contenido: Buffer.from(jpeg(texto)).toString("base64"),
  nombre: `foto-${texto}.jpg`,
  autor: "Ana Pérez (concesionario)",
  capturadaEn: "2027-03-09T10:30:00-03:00",
});
const variasFotos = (n: number) => Array.from({ length: n }, () => foto());

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

let kms = 0;
/** Un bien transferido de la concesionaria, en Belgrano (C-3) o en Urquiza (U-1). */
async function bien(linea: "belgrano" | "urquiza" = "belgrano") {
  const respuesta = await pedir(USUARIOS.concesionario, "POST", INVENTARIO, {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: "Estación",
    ramal: linea === "belgrano" ? "c3" : "u1",
    km: 1 + (++kms % 45),
  });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return (respuesta.json() as { id: string }).id;
}

const pedido = (bienId: string, conFotos: unknown[]) => ({
  bienId,
  texto: "El andén tiene el borde desprendido",
  datoDelAnexo: { campo: "estado", valor: "Bueno" },
  fotos: conFotos,
});

const observar = (usuario: Usuario, bienId: string, conFotos: unknown[]) =>
  pedir(usuario, "POST", OBSERVACIONES, pedido(bienId, conFotos));
const sumar = (usuario: Usuario, observacionId: string, conFotos: unknown[]) =>
  pedir(usuario, "POST", `${OBSERVACIONES}/${observacionId}/fotos`, { fotos: conFotos });

/** Las fotos que registró el usuario, en cualquier estado. */
async function fotosDe(usuario: Usuario) {
  return entorno.dbAdmin
    .selectFrom("bienes.fotos_de_observacion")
    .select(["id", "estado", "observacion_id"])
    .where("registrada_por", "=", `usuario:${usuario.id}`)
    .execute();
}

async function observacionesDelBien(bienId: string) {
  return entorno.dbAdmin.selectFrom("bienes.observaciones").select("id").where("bien_id", "=", bienId).execute();
}

async function rechazosAuditados(usuario: Usuario) {
  const { rows } = await sql<{ recurso: string; despues: Record<string, unknown> }>`
    select recurso, despues from auditoria.registro
     where accion = 'rechazar-carga-de-fotos' and actor = ${`usuario:${usuario.id}`} order by secuencia`.execute(
    entorno.dbAdmin,
  );
  return rows;
}

/** Siembra `n` fotos pendientes registradas ahora a nombre de `actor`, en una observación de la concesionaria. */
async function sembrarFotos(actor: string, observacionId: string, n: number) {
  const ahora = entorno.reloj.ahora();
  for (let i = 0; i < n; i++) {
    const id = `fob_${randomUUID()}`;
    await entorno.dbAdmin
      .insertInto("bienes.fotos_de_observacion")
      .values({
        id,
        observacion_id: observacionId,
        empresa_id: "concesionaria",
        huella: huella(id),
        nombre: "sembrada.jpg",
        autor: "Otra persona",
        capturada_en: ahora,
        registrada_por: actor,
        registrada_en: ahora,
        archivo_clave: `sembradas/${id}.jpg`,
        tipo: "image/jpeg",
        tamano: 10,
      })
      .execute();
  }
}

describe("límite de frecuencia de las cargas de fotos por usuario (T1-273)", () => {
  it("REQ-BIE-005: por debajo y justo en el tope pasa; una foto más da 429 problem+json con Retry-After, sin registrar ni subir nada", async () => {
    const usuario = otroUsuario();
    const alta = await observar(usuario, await bien(), variasFotos(2));
    expect(alta.statusCode, alta.body).toBe(201);
    const observacionId = alta.json().id as string;
    const justo = await sumar(usuario, observacionId, variasFotos(1));
    expect(justo.statusCode, justo.body).toBe(200);
    expect(await fotosDe(usuario)).toHaveLength(3);

    const subidasAntes = almacenDePrueba.subidas.length;
    const demas = await sumar(usuario, observacionId, variasFotos(1));
    expect(demas.statusCode, demas.body).toBe(429);
    expect(demas.headers["content-type"]).toContain("application/problem+json");
    expect(demas.headers["retry-after"]).toBe("600");
    expect(demas.json()).toMatchObject({
      type: "https://crm-ferroviario.ar/problemas/demasiadas-cargas-de-fotos",
      status: 429,
      codigo: "demasiadas-cargas-de-fotos",
    });

    // En el alta: tampoco se registra la observación.
    const otroBien = await bien();
    const altaDemas = await observar(usuario, otroBien, variasFotos(1));
    expect(altaDemas.statusCode, altaDemas.body).toBe(429);
    expect(altaDemas.headers["retry-after"]).toBe("600");
    expect(altaDemas.json()).toMatchObject({ codigo: "demasiadas-cargas-de-fotos" });
    expect(await observacionesDelBien(otroBien)).toEqual([]);

    expect(await fotosDe(usuario)).toHaveLength(3);
    expect(almacenDePrueba.subidas).toHaveLength(subidasAntes);
    // Otro usuario de la misma empresa tiene su propio cupo.
    expect((await sumar(otroUsuario(), observacionId, variasFotos(1))).statusCode).toBe(200);
  });

  it("REQ-BIE-005: el rechazo queda auditado una vez por ventana, con el actor, la observación o el bien y las cantidades, sin el contenido", async () => {
    const usuario = otroUsuario();
    const bienId = await bien();
    const alta = await observar(usuario, bienId, variasFotos(3));
    expect(alta.statusCode, alta.body).toBe(201);
    const observacionId = alta.json().id as string;

    const fotoRechazada = foto();
    expect((await sumar(usuario, observacionId, [fotoRechazada, foto()])).statusCode).toBe(429);
    entorno.reloj.avanzar(4 * 60 * 1000);
    const segundo = await sumar(usuario, observacionId, variasFotos(1));
    expect(segundo.statusCode).toBe(429);
    expect(segundo.headers["retry-after"]).toBe("360");
    expect((await observar(usuario, await bien(), variasFotos(1))).statusCode).toBe(429);

    const auditados = await rechazosAuditados(usuario);
    expect(auditados).toEqual([
      {
        recurso: `bienes.observacion/${observacionId}`,
        despues: {
          observacionId,
          pedidas: 2,
          contadas: 3,
          limite: { fotos: 3, ventanaMs: VENTANA_MS },
          reintentarEnSegundos: 600,
        },
      },
    ]);
    expect(JSON.stringify(auditados)).not.toContain(fotoRechazada.contenido);

    // Vencida la ventana, admite de nuevo; y el próximo rechazo es de otra ventana: se audita otra vez, sobre el bien.
    entorno.reloj.avanzar(VENTANA_MS);
    expect((await sumar(usuario, observacionId, variasFotos(3))).statusCode).toBe(200);
    const otroBien = await bien();
    expect((await observar(usuario, otroBien, variasFotos(1))).statusCode).toBe(429);
    const despues = await rechazosAuditados(usuario);
    expect(despues).toHaveLength(2);
    expect(despues[1]).toEqual({
      recurso: `bienes.bien/${otroBien}`,
      despues: {
        bienId: otroBien,
        pedidas: 1,
        contadas: 3,
        limite: { fotos: 3, ventanaMs: VENTANA_MS },
        reintentarEnSegundos: 600,
      },
    });
  });

  it("REQ-BIE-005: la ventana vencida vuelve a admitir, con el reloj inyectado", async () => {
    const usuario = otroUsuario();
    const alta = await observar(usuario, await bien(), variasFotos(3));
    expect(alta.statusCode, alta.body).toBe(201);
    const observacionId = alta.json().id as string;
    entorno.reloj.avanzar(VENTANA_MS - 1000);
    const antes = await sumar(usuario, observacionId, variasFotos(1));
    expect(antes.statusCode).toBe(429);
    expect(antes.headers["retry-after"]).toBe("1");
    entorno.reloj.avanzar(1000);
    const despues = await sumar(usuario, observacionId, variasFotos(3));
    expect(despues.statusCode, despues.body).toBe(200);
    expect(await fotosDe(usuario)).toHaveLength(6);
  });

  it("REQ-BIE-005: el reintento de una foto pendiente (T1-204) también cuenta para el tope", async () => {
    const usuario = otroUsuario();
    const alta = await observar(usuario, await bien(), variasFotos(2));
    expect(alta.statusCode, alta.body).toBe(201);
    const observacionId = alta.json().id as string;
    const pendiente = foto();
    almacenDePrueba.fallar = true;
    try {
      expect((await sumar(usuario, observacionId, [pendiente])).statusCode).toBe(502);
    } finally {
      almacenDePrueba.fallar = false;
    }
    const subidasAntes = almacenDePrueba.subidas.length;
    const reintento = await sumar(usuario, observacionId, [pendiente]);
    expect(reintento.statusCode, reintento.body).toBe(429);
    expect(almacenDePrueba.subidas).toHaveLength(subidasAntes);
    expect((await fotosDe(usuario)).map((f) => f.estado).sort()).toEqual(["guardada", "guardada", "pendiente"]);
  });

  it("REQ-BIE-005: primero la autorización y después el tope: sin permiso da 403 y fuera del alcance 404, sin contar ni auditar un rechazo", async () => {
    const alta = await observar(otroUsuario(), await bien(), variasFotos(1));
    expect(alta.statusCode, alta.body).toBe(201);
    const observacionId = alta.json().id as string;
    await sembrarFotos(`usuario:${USUARIOS.cnrt.id}`, observacionId, 3);
    await sembrarFotos(`usuario:${USUARIOS.otraEmpresa.id}`, observacionId, 3);

    expect((await sumar(USUARIOS.cnrt, observacionId, variasFotos(1))).statusCode).toBe(403);
    expect((await observar(USUARIOS.cnrt, await bien(), variasFotos(1))).statusCode).toBe(403);
    expect((await sumar(USUARIOS.otraEmpresa, observacionId, variasFotos(1))).statusCode).toBe(404);
    expect((await observar(USUARIOS.otraEmpresa, await bien(), variasFotos(1))).statusCode).toBe(404);
    expect(await rechazosAuditados(USUARIOS.cnrt)).toEqual([]);
    expect(await rechazosAuditados(USUARIOS.otraEmpresa)).toEqual([]);
  });

  it("REQ-BIE-005: dos pedidos simultáneos del mismo usuario que juntos pasan el tope: uno pasa y el otro da 429; de dos usuarios, pasan los dos", async () => {
    const usuario = otroUsuario();
    // En líneas distintas: no los serializa el candado del informe de la línea, solo el del usuario.
    const [bienA, bienB] = [await bien("belgrano"), await bien("urquiza")];
    const mismo = await Promise.all([
      observar(usuario, bienA, variasFotos(2)),
      observar(usuario, bienB, variasFotos(2)),
    ]);
    expect(mismo.map((r) => r.statusCode).sort()).toEqual([201, 429]);
    expect(await fotosDe(usuario)).toHaveLength(2);
    expect([...(await observacionesDelBien(bienA)), ...(await observacionesDelBien(bienB))]).toHaveLength(1);

    const [uno, otro] = [otroUsuario(), otroUsuario()];
    const distintos = await Promise.all([
      observar(uno, await bien(), variasFotos(2)),
      observar(otro, await bien(), variasFotos(2)),
    ]);
    expect(distintos.map((r) => r.statusCode)).toEqual([201, 201]);

    // Sumando fotos a la misma observación, en paralelo.
    const observacionId = distintos[0]?.json().id as string;
    const sumas = await Promise.all([
      sumar(uno, observacionId, variasFotos(1)),
      sumar(uno, observacionId, variasFotos(1)),
    ]);
    expect(sumas.map((r) => r.statusCode).sort()).toEqual([200, 429]);
    expect(await fotosDe(uno)).toHaveLength(3);
  });

  it("REQ-BIE-005: las dos rutas que cargan fotos documentan el 429 en el OpenAPI", () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, { description: string }> }>>;
    };
    for (const ruta of [OBSERVACIONES, `${OBSERVACIONES}/{id}/fotos`]) {
      expect(documento.paths[ruta]?.post?.responses["429"]?.description).toContain("demasiadas-cargas-de-fotos");
      expect(documento.paths[ruta]?.post?.responses["429"]?.description).toContain("Retry-After");
    }
  });
});
