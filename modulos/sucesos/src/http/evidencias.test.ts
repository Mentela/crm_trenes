// Evidencias del suceso y datos personales reservados (T1-29; REQ-SUC-010 y REQ-SUC-024) contra PostgreSQL y MinIO
// reales (ADR 0006) con `fastify.inject`. Cada evidencia queda en el almacén con bloqueo de objetos y su registro guarda
// la huella SHA-256, el autor, la hora de captura y la de carga; nada se reemplaza ni se borra, y la verificación del
// expediente recalcula las huellas. La denuncia y los datos de testigos, víctimas y lesiones se cargan, pero ninguna
// ruta los devuelve, a ningún rol, y la auditoría guarda solo ids. Cada escenario usa su propia empresa.
import { createHash, randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarEvidencia } from "../aplicacion/index.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";
const CAPTURADA = "2027-07-06T10:40:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (dato: string | Uint8Array) => createHash("sha256").update(dato).digest("hex");
const iso = (fecha: string) => new Date(fecha).toISOString();

const FIRMA_PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FIRMA_PDF = new TextEncoder().encode("%PDF-1.7\n");
/** Un archivo distinto en cada llamada, con la firma de su formato. */
const archivo = (firma: Uint8Array = FIRMA_PNG) => new Uint8Array(Buffer.concat([firma, randomBytes(64)]));
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** Colisión con un vehículo en zona de vía: con terceros, pide el informe /03 y la denuncia. */
const colision = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "accidente",
  categoria: "colision",
  subtipo: "zona_via",
  gravedad: "accidente_leve",
  interrumpe: false,
};

async function suceso(usuario: Usuario, conExpediente = false) {
  const alta = await pedir(usuario, "POST", "/sucesos", colision);
  expect(alta.statusCode, alta.body).toBe(201);
  const id = alta.json().id as string;
  if (conExpediente) {
    const abierto = await pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
      conOperador: false,
      conDanos: false,
      pasoANivel: null,
    });
    expect(abierto.statusCode, abierto.body).toBe(201);
  }
  return id;
}

const cuerpoDeEvidencia = (contenido: Uint8Array, cambios: Record<string, unknown> = {}) => ({
  archivo: { tipo: "image/png", contenido: base64(contenido) },
  capturadaEn: CAPTURADA,
  origenDeCaptura: "dispositivo",
  autor: "dispositivo:camara-12",
  nombreDeArchivo: "frente-del-camion.png",
  descripcion: "Frente del camión contra la locomotora",
  ...cambios,
});

async function evidencia(usuario: Usuario, sucesoId: string, contenido = archivo(), cambios = {}) {
  const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/evidencias`, cuerpoDeEvidencia(contenido, cambios));
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

async function documento(usuario: Usuario, sucesoId: string, tipo: string, contenido: Record<string, string>) {
  const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/expediente/documentos`, { tipo, contenido });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const verificar = async (usuario: Usuario, sucesoId: string) => {
  const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/expediente/verificacion`, {});
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
};

/** Corre `sentencia` como dueño de la base con los triggers apagados: lo que haría quien quiera tapar algo. */
async function saltandoTriggers(sentencia: string, parametros: unknown[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(sentencia, parametros);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

describe("evidencias con huella", () => {
  it("REQ-SUC-010: cada evidencia se guarda en el almacén con su huella SHA-256, autor, hora de carga y hora de captura", async () => {
    const usuario = concesionarioDe("emp-evi-alta");
    const id = await suceso(usuario);
    const contenido = archivo();

    const guardada = await evidencia(usuario, id, contenido);
    expect(guardada).toEqual({
      id: expect.stringMatching(/^evi_/),
      sucesoId: id,
      clave: `sucesos/${id}/evidencias/${guardada.id}.png`,
      version: expect.any(String),
      huella: sha256(contenido),
      tipo: "image/png",
      tamano: contenido.length,
      nombreDeArchivo: "frente-del-camion.png",
      descripcion: "Frente del camión contra la locomotora",
      autor: "dispositivo:camara-12",
      capturadaEn: iso(CAPTURADA),
      origenDeCaptura: "dispositivo",
      cargadaPor: `usuario:${usuario.id}`,
      cargadaEn: iso(HOY),
    });

    // Sin autor ni origen: lo produjo quien la carga y la hora es la que declara.
    const declarada = await evidencia(usuario, id, archivo(FIRMA_PDF), {
      archivo: { tipo: "application/pdf", contenido: base64(archivo(FIRMA_PDF)) },
      capturadaEn: "2027-07-07T09:00:00-03:00",
      autor: undefined,
      origenDeCaptura: undefined,
      nombreDeArchivo: undefined,
      descripcion: undefined,
    });
    expect(declarada).toMatchObject({
      autor: `usuario:${usuario.id}`,
      origenDeCaptura: "declarada",
      tipo: "application/pdf",
      nombreDeArchivo: null,
      descripcion: null,
    });

    const leida = await pedir(usuario, "GET", `/sucesos/evidencias/${guardada.id}`);
    expect(leida.statusCode, leida.body).toBe(200);
    expect(leida.json()).toEqual(guardada);
    const delSuceso = await pedir(usuario, "GET", `/sucesos/${id}/evidencias`);
    expect(delSuceso.json()).toEqual({ sucesoId: id, evidencias: [guardada, declarada] });
    const listado = await pedir(usuario, "GET", "/sucesos/evidencias?linea=belgrano&ramal=c3");
    expect(listado.json().evidencias.map((e: { id: string }) => e.id)).toEqual(
      expect.arrayContaining([guardada.id, declarada.id]),
    );

    // El almacén tiene exactamente el archivo cargado, en la versión que registra la evidencia.
    const enAlmacen = await entorno.almacen?.leer({ clave: guardada.clave, version: guardada.version });
    expect(enAlmacen?.huella).toBe(sha256(contenido));
    expect(Buffer.from(enAlmacen?.contenido ?? []).equals(Buffer.from(contenido))).toBe(true);

    expect(await entorno.auditados(`sucesos.evidencia/${guardada.id}`)).toEqual([
      { accion: "crear", actor: `usuario:${usuario.id}` },
    ]);
    expect(await entorno.eventos("sucesos.evidencia-registrada", "evidenciaId", guardada.id)).toEqual([
      {
        sucesoId: id,
        numero: expect.any(String),
        empresaId: "emp-evi-alta",
        linea: "belgrano",
        ramal: "c3",
        km: 210.5,
        evidenciaId: guardada.id,
        huella: guardada.huella,
        tipo: "image/png",
        capturadaEn: iso(CAPTURADA),
        cargadaEn: iso(HOY),
      },
    ]);
  });

  it("REQ-SUC-010: un intento de reemplazar o borrar una evidencia falla", async () => {
    const usuario = concesionarioDe("emp-evi-inalterable");
    const id = await suceso(usuario);
    const guardada = await evidencia(usuario, id);

    // Ninguna ruta la reemplaza ni la borra.
    for (const metodo of ["PUT", "PATCH", "DELETE"] as const) {
      const r = await pedir(
        usuario,
        metodo,
        `/sucesos/evidencias/${guardada.id}`,
        metodo === "DELETE" ? undefined : {},
      );
      expect(r.statusCode, `${metodo} ${r.body}`).toBe(404);
    }
    // La base no deja cambiarla ni borrarla a la aplicación (crm_app).
    await expect(
      sql`update sucesos.evidencias_del_suceso set huella = ${"0".repeat(64)} where id = ${guardada.id}`.execute(
        entorno.base.dbApp,
      ),
    ).rejects.toThrow(/no se modifica/);
    await expect(
      sql`update sucesos.evidencias_del_suceso set version_archivo = 'otra' where id = ${guardada.id}`.execute(
        entorno.base.dbApp,
      ),
    ).rejects.toThrow(/no se modifica/);
    await expect(
      sql`delete from sucesos.evidencias_del_suceso where id = ${guardada.id}`.execute(entorno.base.dbApp),
    ).rejects.toThrow();
    // El almacén no deja escribir otro archivo con la misma clave.
    await expect(
      entorno.almacen?.subir({ clave: guardada.clave, tipo: "image/png", contenido: archivo() }),
    ).rejects.toMatchObject({ estado: 409 });

    const leida = await pedir(usuario, "GET", `/sucesos/evidencias/${guardada.id}`);
    expect(leida.json()).toEqual(guardada);
    const enAlmacen = await entorno.almacen?.leer({ clave: guardada.clave, version: guardada.version });
    expect(enAlmacen?.huella).toBe(guardada.huella);
  });

  it("REQ-SUC-010: una evidencia capturada a futuro, con un autor que no es un identificador o de un tipo no permitido se rechaza", async () => {
    const usuario = concesionarioDe("emp-evi-invalida");
    const id = await suceso(usuario);
    const futura = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/evidencias`,
      cuerpoDeEvidencia(archivo(), { capturadaEn: "2027-07-08T12:30:00-03:00", autor: "Juan Pérez" }),
    );
    expect(futura.statusCode, futura.body).toBe(422);
    expect(futura.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["autor", "capturadaEn"]);

    const ejecutable = await pedir(
      usuario,
      "POST",
      `/sucesos/${id}/evidencias`,
      cuerpoDeEvidencia(archivo(), { archivo: { tipo: "image/png", contenido: base64(archivo(FIRMA_PDF)) } }),
    );
    expect(ejecutable.statusCode, ejecutable.body).toBe(415);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.evidencias_del_suceso where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("REQ-SUC-010: sin almacén configurado no se carga ninguna evidencia", async () => {
    const usuario = concesionarioDe("emp-evi-sin-almacen");
    const id = await suceso(usuario);
    const { almacen: _almacen, ...sinAlmacen } = entorno.dependencias;
    const intento = registrarEvidencia(sinAlmacen, usuario, id, {
      archivo: { tipo: "image/png", contenido: archivo() },
      capturadaEn: CAPTURADA,
    });
    await expect(intento).rejects.toBeInstanceOf(ErrorDeDominio);
    await expect(intento).rejects.toMatchObject({ estado: 503 });
  });
});

describe("verificación del expediente", () => {
  it("REQ-SUC-010: la verificación recalcula las huellas y detecta una evidencia alterada", async () => {
    const usuario = concesionarioDe("emp-evi-verificacion");
    const id = await suceso(usuario, true);
    const primera = await evidencia(usuario, id, archivo(), { capturadaEn: "2027-07-06T10:30:00-03:00" });
    const segunda = await evidencia(usuario, id, archivo(), { capturadaEn: "2027-07-06T10:31:00-03:00" });
    const tercera = await evidencia(usuario, id, archivo(), { capturadaEn: "2027-07-06T10:32:00-03:00" });
    const informe = await documento(usuario, id, "informe_tercero", { testigos: "Ana Gómez, DNI 30111222" });

    const integro = await verificar(usuario, id);
    expect(integro).toEqual({
      sucesoId: id,
      verificadaEn: iso(HOY),
      integro: true,
      evidencias: [primera, segunda, tercera].map((e) => ({ id: e.id, huella: e.huella, estado: "integra" })),
      documentos: [{ documentoId: informe.id, tipo: "informe_tercero", version: 1, estado: "integra" }],
    });

    // Alguien cambia la huella registrada de la primera, apunta la segunda a otro archivo que subió aparte y cambia el
    // contenido del informe, saltando los triggers.
    await saltandoTriggers("update sucesos.evidencias_del_suceso set huella = $1 where id = $2", [
      "0".repeat(64),
      primera.id,
    ]);
    const otroArchivo = await entorno.almacen?.subir({
      clave: `sucesos/${id}/evidencias/reemplazo.png`,
      tipo: "image/png",
      contenido: archivo(),
    });
    await saltandoTriggers("update sucesos.evidencias_del_suceso set clave = $1, version_archivo = $2 where id = $3", [
      otroArchivo?.clave,
      otroArchivo?.version,
      segunda.id,
    ]);
    await saltandoTriggers("update sucesos.versiones_de_documento set contenido = $1 where documento_id = $2", [
      JSON.stringify({ testigos: "Nadie" }),
      informe.id,
    ]);

    const alterado = await verificar(usuario, id);
    expect(alterado).toMatchObject({ integro: false });
    expect(alterado.evidencias).toEqual([
      { id: primera.id, huella: "0".repeat(64), estado: "alterada" },
      { id: segunda.id, huella: segunda.huella, estado: "alterada" },
      { id: tercera.id, huella: tercera.huella, estado: "integra" },
    ]);
    // El documento es reservado: la verificación no muestra su huella.
    expect(alterado.documentos).toEqual([
      { documentoId: informe.id, tipo: "informe_tercero", version: 1, estado: "alterada" },
    ]);

    // Una evidencia cuyo archivo ya no está en el almacén queda faltante.
    await saltandoTriggers("update sucesos.evidencias_del_suceso set clave = $1 where id = $2", [
      `sucesos/${id}/evidencias/no-existe.png`,
      tercera.id,
    ]);
    expect((await verificar(usuario, id)).evidencias[2]).toEqual({
      id: tercera.id,
      huella: tercera.huella,
      estado: "faltante",
    });

    // Cada verificación queda en la auditoría con ids y estados, nunca el contenido.
    const { rows } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      where recurso = ${`sucesos.suceso/${id}`} and accion = 'verificar-integridad' order by secuencia`.execute(
      entorno.db,
    );
    expect(rows).toHaveLength(3);
    expect(rows[1]?.fila).toContain(primera.id);
    for (const { fila } of rows) expect(fila).not.toContain("30111222");
  });
});

describe("documentos firmados", () => {
  it("REQ-SUC-010: corregir un documento firmado crea una versión nueva, la anterior queda con su firma y la verificación recalcula las dos", async () => {
    const usuario = concesionarioDe("emp-evi-version");
    const id = await suceso(usuario, true);
    const informe = await documento(usuario, id, "informe_tercero", { relato: "Camión detenido sobre la vía" });
    // El informe /03 lo firma quien ocupa el cargo de Jefe de UP (ADR 0013, T1-91).
    const jefeUp = conCargos(usuario, { cargo: "jefe_up" });
    const firmada = await pedir(jefeUp, "POST", `/sucesos/documentos/${informe.id}/firmas`, {
      firmante: "jefe_up",
      version: 1,
    });
    expect(firmada.statusCode, firmada.body).toBe(201);
    const corregido = await pedir(usuario, "POST", `/sucesos/documentos/${informe.id}/versiones`, {
      contenido: { relato: "Camión detenido sobre la vía, con la barrera baja" },
      motivo: "Faltaba el estado de la barrera",
    });
    expect(corregido.statusCode, corregido.body).toBe(201);
    const leido = (await pedir(usuario, "GET", `/sucesos/documentos/${informe.id}`)).json();
    expect(leido.versiones.map((v: { numero: number; firmas: unknown[] }) => [v.numero, v.firmas.length])).toEqual([
      [1, 1],
      [2, 0],
    ]);
    expect((await verificar(usuario, id)).documentos).toEqual([
      { documentoId: informe.id, tipo: "informe_tercero", version: 1, estado: "integra" },
      { documentoId: informe.id, tipo: "informe_tercero", version: 2, estado: "integra" },
    ]);

    // Una firma cuya huella ya no es la de su versión también delata la alteración.
    await saltandoTriggers("update sucesos.firmas_de_documento set huella = $1 where id = $2", [
      "f".repeat(64),
      firmada.json().id,
    ]);
    const verificacion = await verificar(usuario, id);
    expect(verificacion.integro).toBe(false);
    expect(verificacion.documentos.map((d: { estado: string }) => d.estado)).toEqual(["alterada", "integra"]);
  });
});

describe("denuncia y datos personales reservados", () => {
  const NOMBRE = "Marta Liliana Sosa";
  const DOCUMENTO = "27345678";
  const DOMICILIO = "Calle Falsa 742, Tostado";
  const TELEFONO = "+54 9 3491 555-0101";
  const LESIONES = "Fractura expuesta de tibia derecha";
  const COMISARIA = "Comisaría 3ra de Tostado";
  const NUMERO_DE_DENUNCIA = "DEN-2027-4471";
  const PROHIBIDOS = [NOMBRE, DOCUMENTO, DOMICILIO, TELEFONO, LESIONES, COMISARIA, NUMERO_DE_DENUNCIA];
  const prohibidos = [...PROHIBIDOS, ...PROHIBIDOS.map((dato) => sha256(dato))];

  const victima = (cambios: Record<string, unknown> = {}) => ({
    rol: "victima",
    nombre: NOMBRE,
    documento: DOCUMENTO,
    domicilio: DOMICILIO,
    contacto: TELEFONO,
    lesiones: LESIONES,
    ...cambios,
  });

  async function persona(usuario: Usuario, sucesoId: string, cuerpo: Record<string, unknown>) {
    const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/personas`, cuerpo);
    expect(r.statusCode, r.body).toBe(201);
    return r.json();
  }

  async function conReservados(empresa: string) {
    const usuario = concesionarioDe(empresa);
    const id = await suceso(usuario, true);
    const herida = await persona(usuario, id, victima());
    const testigo = await persona(usuario, id, { rol: "testigo", nombre: "Pedro Ibáñez", contacto: TELEFONO });
    const denuncia = await documento(usuario, id, "denuncia", {
      comisaria: COMISARIA,
      fecha: "2027-07-06",
      numero: NUMERO_DE_DENUNCIA,
    });
    const foto = await evidencia(usuario, id);
    return { usuario, id, herida, testigo, denuncia, foto };
  }

  it("REQ-SUC-024: un suceso con terceros no se presenta sin la denuncia o exposición civil", async () => {
    const usuario = concesionarioDe("emp-evi-denuncia");
    const id = await suceso(usuario, true);
    const { version } = (await pedir(usuario, "GET", `/sucesos/${id}/expediente`)).json();
    const sinDenuncia = await pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version });
    expect(sinDenuncia.statusCode, sinDenuncia.body).toBe(422);
    expect(sinDenuncia.json().errores.map((e: { campo: string }) => e.campo)).toContain("denuncia");

    const denuncia = await documento(usuario, id, "denuncia", {
      comisaria: COMISARIA,
      fecha: "2027-07-06",
      numero: NUMERO_DE_DENUNCIA,
    });
    expect(denuncia).toMatchObject({ tipo: "denuncia", reservado: true, contenido: null, huella: null });
    const conDenuncia = await pedir(usuario, "POST", `/sucesos/${id}/expediente/presentar`, { version });
    expect(conDenuncia.json().errores.map((e: { campo: string }) => e.campo)).not.toContain("denuncia");
  });

  it("REQ-SUC-024: testigos, víctimas y lesiones se cargan en una tabla marcada reservado y la respuesta no los devuelve", async () => {
    const usuario = concesionarioDe("emp-evi-personas");
    const id = await suceso(usuario);
    const herida = await persona(usuario, id, victima());
    expect(herida).toEqual({
      id: expect.stringMatching(/^per_/),
      sucesoId: id,
      rol: "victima",
      registradaEn: iso(HOY),
    });
    for (const rol of ["conductor_vehiculo", "socorrista", "personal"]) {
      expect((await persona(usuario, id, { rol, legajo: `L-${rol}` })).rol).toBe(rol);
    }

    const { rows } = await sql<{ nombre: string; documento: string; domicilio: string; contacto: string }>`
      select nombre, documento, domicilio, contacto, lesiones from sucesos.personas_del_suceso
      where id = ${herida.id}`.execute(entorno.db);
    expect(rows).toEqual([
      { nombre: NOMBRE, documento: DOCUMENTO, domicilio: DOMICILIO, contacto: TELEFONO, lesiones: LESIONES },
    ]);
    const { rows: comentarios } = await sql<{ comentario: string }>`
      select obj_description('sucesos.personas_del_suceso'::regclass, 'pg_class') as comentario`.execute(entorno.db);
    expect(comentarios[0]?.comentario).toMatch(/^reservado/);
  });

  it("REQ-SUC-024: una persona sin identificar o con un rol desconocido se rechaza", async () => {
    const usuario = concesionarioDe("emp-evi-personas-invalidas");
    const id = await suceso(usuario);
    const sinIdentificar = await pedir(usuario, "POST", `/sucesos/${id}/personas`, { rol: "testigo", lesiones: "x" });
    expect(sinIdentificar.statusCode, sinIdentificar.body).toBe(422);
    const rolDesconocido = await pedir(usuario, "POST", `/sucesos/${id}/personas`, victima({ rol: "curioso" }));
    expect(rolDesconocido.statusCode).toBe(400);
    // El conductor y el jefe de tren los carga el alta del suceso, uno por rol.
    const conductor = await pedir(usuario, "POST", `/sucesos/${id}/personas`, victima({ rol: "conductor" }));
    expect(conductor.statusCode).toBe(400);
  });

  it("REQ-SUC-024: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta", async () => {
    const empresa = "emp-evi-rutas";
    const { usuario, id, herida, denuncia, foto } = await conReservados(empresa);
    const lectores = [usuario, subcontratistaDe(empresa, ["c3"]), operadorDe(empresa), CNRT];
    const rutas = [
      `/sucesos/${id}`,
      "/sucesos",
      `/sucesos/${id}/expediente`,
      "/sucesos/expedientes",
      `/sucesos/documentos/${denuncia.id}`,
      `/sucesos/${id}/evidencias`,
      `/sucesos/evidencias/${foto.id}`,
      "/sucesos/evidencias",
      `/sucesos/${id}/personas/cantidad`,
      `/sucesos/${id}/pedidos-de-informe`,
    ];
    for (const lector of lectores) {
      for (const ruta of rutas) {
        const r = await pedir(lector, "GET", ruta);
        expect(r.statusCode, `${lector.id} ${ruta} ${r.body}`).toBe(200);
        for (const dato of prohibidos) expect(r.body, `${lector.id} ${ruta}`).not.toContain(dato);
        expect(r.body).not.toContain(herida.id);
      }
      const verificacion = await pedir(lector, "POST", `/sucesos/${id}/expediente/verificacion`, {});
      expect(verificacion.statusCode, verificacion.body).toBe(200);
      for (const dato of prohibidos) expect(verificacion.body).not.toContain(dato);
    }
    // Las respuestas de las escrituras tampoco los devuelven.
    const otra = await pedir(usuario, "POST", `/sucesos/${id}/personas`, victima());
    expect(otra.statusCode, otra.body).toBe(201);
    for (const dato of prohibidos) expect(otra.body).not.toContain(dato);
  });

  it("REQ-SUC-024: la auditoría y los eventos de lo reservado guardan solo el id: ni el dato ni su SHA-256", async () => {
    const { id, herida, testigo } = await conReservados("emp-evi-auditoria");
    const { rows: deLaPersona } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      where recurso in (${`sucesos.persona/${herida.id}`}, ${`sucesos.persona/${testigo.id}`})`.execute(entorno.db);
    expect(deLaPersona).toHaveLength(2);
    expect(deLaPersona[0]?.fila).toContain(herida.id);
    expect(deLaPersona[0]?.fila).toContain('"reservado": true');
    // Ninguna fila de la auditoría ni del outbox tiene el dato ni su huella.
    const { rows: auditoria } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r`.execute(entorno.db);
    for (const { fila } of auditoria) for (const dato of prohibidos) expect(fila).not.toContain(dato);
    const { rows: eventos } = await sql<{ datos: string }>`
      select datos::text from eventos.outbox where datos->>'sucesoId' = ${id}`.execute(entorno.db);
    expect(eventos.length).toBeGreaterThan(2);
    for (const { datos } of eventos) for (const dato of prohibidos) expect(datos).not.toContain(dato);
    expect(await entorno.eventos("sucesos.persona-registrada", "personaId", herida.id)).toEqual([
      expect.objectContaining({ sucesoId: id, personaId: herida.id, rol: "victima" }),
    ]);
  });

  it("REQ-SUC-024: por suceso, una ruta devuelve solo cuántos testigos, víctimas y lesiones hay", async () => {
    const { usuario, id } = await conReservados("emp-evi-cantidad");
    await persona(usuario, id, { rol: "testigo", documento: "11222333" });
    await persona(usuario, id, { rol: "personal", legajo: "L-77", lesiones: "Contusión leve" });
    const r = await pedir(CNRT, "GET", `/sucesos/${id}/personas/cantidad`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ sucesoId: id, testigos: 2, victimas: 1, lesiones: 2 });
  });
});

describe("autorización por recurso", () => {
  it("REQ-SUC-010 y REQ-SUC-024: otra empresa y otro ramal reciben 404 al leer o agregar una evidencia o los datos reservados del suceso, y no ven nada en los listados", async () => {
    const duenio = concesionarioDe("emp-evi-alcance");
    const id = await suceso(duenio, true);
    const foto = await evidencia(duenio, id);
    const ajena = concesionarioDe("emp-evi-ajena");
    const deOtroRamal = subcontratistaDe("emp-evi-alcance", ["c14"]);

    for (const usuario of [ajena, deOtroRamal]) {
      const respuestas = [
        await pedir(usuario, "POST", `/sucesos/${id}/evidencias`, cuerpoDeEvidencia(archivo())),
        await pedir(usuario, "GET", `/sucesos/${id}/evidencias`),
        await pedir(usuario, "POST", `/sucesos/${id}/expediente/verificacion`, {}),
        await pedir(usuario, "POST", `/sucesos/${id}/personas`, { rol: "testigo", nombre: "Otro" }),
        await pedir(usuario, "GET", `/sucesos/${id}/personas/cantidad`),
        await pedir(usuario, "GET", `/sucesos/evidencias/${foto.id}`),
      ];
      for (const r of respuestas) expect(r.statusCode, `${usuario.id} ${r.body}`).toBe(404);
      // El 404 de una evidencia no nombra el suceso del que cuelga.
      expect(respuestas[5]?.body).not.toContain(id);
      for (const listado of ["/sucesos/evidencias", "/sucesos", "/sucesos/expedientes"]) {
        const r = await pedir(usuario, "GET", listado);
        expect(r.statusCode).toBe(200);
        expect(r.body).not.toContain(id);
        expect(r.body).not.toContain(foto.id);
      }
    }
    const { rows } = await sql<{ evidencias: number; personas: number }>`
      select (select count(*)::int from sucesos.evidencias_del_suceso where suceso_id = ${id}) as evidencias,
             (select count(*)::int from sucesos.personas_del_suceso where suceso_id = ${id}) as personas`.execute(
      entorno.db,
    );
    expect(rows).toEqual([{ evidencias: 1, personas: 0 }]);
  });

  it("REQ-SUC-010: la CNRT lee y verifica las evidencias, pero no carga evidencias ni personas", async () => {
    const duenio = concesionarioDe("emp-evi-cnrt");
    const id = await suceso(duenio);
    const foto = await evidencia(duenio, id);
    expect((await pedir(CNRT, "GET", `/sucesos/evidencias/${foto.id}`)).json().huella).toBe(foto.huella);
    const escrituras = [
      await pedir(CNRT, "POST", `/sucesos/${id}/evidencias`, cuerpoDeEvidencia(archivo())),
      await pedir(CNRT, "POST", `/sucesos/${id}/personas`, { rol: "testigo", nombre: "Otro" }),
    ];
    for (const r of escrituras) expect(r.statusCode).toBe(403);
  });

  it("el listado de evidencias pagina por id", async () => {
    const usuario = concesionarioDe("emp-evi-pagina");
    const id = await suceso(usuario);
    const ids = [
      (await evidencia(usuario, id)).id,
      (await evidencia(usuario, id)).id,
      (await evidencia(usuario, id)).id,
    ];
    ids.sort();
    const primera = (await pedir(usuario, "GET", "/sucesos/evidencias?limite=2")).json();
    expect(primera.evidencias.map((e: { id: string }) => e.id)).toEqual(ids.slice(0, 2));
    expect(primera.siguiente).toBe(ids[1]);
    expect(primera.evidencias[0]).toMatchObject({ sucesoId: id, numero: expect.any(String), linea: "belgrano" });
    const segunda = (await pedir(usuario, "GET", `/sucesos/evidencias?limite=2&despuesDe=${primera.siguiente}`)).json();
    expect(segunda).toEqual({ evidencias: [expect.objectContaining({ id: ids[2] })], siguiente: null });
  });
});

describe("contrato publicado", () => {
  it("cada ruta de las evidencias y las personas tiene su esquema, sus errores RFC 9457 y su permiso en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    const rutas = [
      ["/sucesos/evidencias", "get"],
      ["/sucesos/{id}/evidencias", "get"],
      ["/sucesos/{id}/evidencias", "post"],
      ["/sucesos/evidencias/{id}", "get"],
      ["/sucesos/{id}/expediente/verificacion", "post"],
      ["/sucesos/{id}/personas", "post"],
      ["/sucesos/{id}/personas/cantidad", "get"],
    ] as const;
    for (const [ruta, metodo] of rutas) {
      const operacion = documento.paths[ruta]?.[metodo] as { responses: Record<string, unknown>; summary: string };
      expect(operacion, `${metodo} ${ruta}`).toBeDefined();
      expect(operacion.summary).toBeTruthy();
      expect(Object.keys(operacion.responses)).toEqual(expect.arrayContaining(["400", "401", "403", "404"]));
    }
  });
});
