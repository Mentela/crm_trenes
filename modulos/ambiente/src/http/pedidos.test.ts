// Pedidos de información adicional de la AC (REQ-AMB-017): registro con fecha, requirente y plazo, su reloj, y la
// respuesta armada con documentos del repositorio del módulo (o subidos), cada uno con su huella y vinculado al pedido;
// autorización por recurso. Contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con `fastify.inject`. Cada escenario usa
// su propia empresa para no depender de los demás.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: lunes 10 de mayo de 2027, una semana después de los pedidos de los escenarios. */
const HOY = "2027-05-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const PEDIDOS = "/ambiente/pedidos-de-informacion";

const concesionarioDe = (empresa: string, alcance: Partial<Usuario["alcance"]> = {}): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION, ...alcance },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const pdf = () => {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% pedido ${++semilla}\n%%EOF\n`);
  return { bytes, cuerpo: { tipo: "application/pdf", contenido: enBase64(bytes) } };
};

const fotoConExif = () => {
  const bytes = jpegConExif({
    fechaHora: "2027:01:10 10:30:00",
    desfase: "-03:00",
    posicion: { lat: -26.75, lon: -65.2 },
    relleno: ++semilla,
  });
  return { bytes, cuerpo: { tipo: "image/jpeg", contenido: enBase64(bytes) } };
};

async function pedir(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>, estado = 201) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  return respuesta.json();
}

const nuevoPedido = (cambios: Record<string, unknown> = {}) => ({
  recibidoEn: "2027-05-03T10:00:00-03:00",
  requirente: "Gerencia de Medio Ambiente de la AC",
  referencia: "NO-2027-123-APN",
  asunto: "Mapas de la traza y actas de las reuniones con vecinos del ramal C3",
  plazo: { cantidad: 10, unidad: "dias_habiles" },
  linea: "belgrano",
  ramal: "c3",
  ...cambios,
});

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

async function eventos(tipo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>'pedidoId' = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

describe("pedidos de información de la AC", () => {
  it("REQ-AMB-017: cada pedido se registra con fecha, requirente y plazo, y abre un reloj", async () => {
    const usuario = concesionarioDe("pedido-alta");
    const pedido = await crear(usuario, PEDIDOS, nuevoPedido());
    expect(pedido).toMatchObject({
      id: expect.stringMatching(/^pin_/),
      empresaId: "pedido-alta",
      linea: "belgrano",
      ramal: "c3",
      recibidoEn: "2027-05-03T13:00:00.000Z",
      requirente: "Gerencia de Medio Ambiente de la AC",
      referencia: "NO-2027-123-APN",
      plazo: { cantidad: 10, unidad: "dias_habiles" },
      // Diez hábiles desde el lunes 3 de mayo: vence al final del lunes 17, hora argentina.
      reloj: { venceEn: "2027-05-18T02:59:59.999Z", estado: "en_curso" },
      documentos: [],
      conservarHasta: "2087-02-28",
      version: 1,
    });
    expect((await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json()).toEqual(pedido);
    expect(await auditados(`ambiente.pedido-informacion/${pedido.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-pedido-alta" },
    ]);
    const [publicado] = await eventos("ambiente.pedido-de-informacion-registrado", pedido.id);
    expect(publicado).toMatchObject({ empresaId: "pedido-alta", venceEn: "2027-05-18T02:59:59.999Z" });
    expect(publicado).not.toHaveProperty("requirente");

    // Un pedido de toda la empresa no lleva línea ni ramal.
    const deEmpresa = await crear(usuario, PEDIDOS, nuevoPedido({ linea: null, ramal: null }));
    expect(deEmpresa).toMatchObject({ linea: null, ramal: null });
  });

  it("REQ-AMB-017: el reloj pasa a «por vencer» y a «vencido», y el listado filtra los vencidos en SQL", async () => {
    const usuario = concesionarioDe("pedido-reloj");
    const vencido = await crear(
      usuario,
      PEDIDOS,
      nuevoPedido({ recibidoEn: "2027-04-26T09:00:00-03:00", plazo: { cantidad: 5, unidad: "dias_corridos" } }),
    );
    const porVencer = await crear(
      usuario,
      PEDIDOS,
      nuevoPedido({ recibidoEn: "2027-05-03T09:00:00-03:00", plazo: { cantidad: 7, unidad: "dias_corridos" } }),
    );
    const enCurso = await crear(usuario, PEDIDOS, nuevoPedido({ plazo: { cantidad: 30, unidad: "dias_habiles" } }));
    expect([vencido.reloj.estado, porVencer.reloj.estado, enCurso.reloj.estado]).toEqual([
      "vencido",
      "por_vencer",
      "en_curso",
    ]);
    const ids = (url: string) =>
      pedir(usuario, "GET", url).then((r) => r.json().pedidos.map((p: { id: string }) => p.id));
    expect(await ids(`${PEDIDOS}?vencido=true`)).toEqual([vencido.id]);
    expect((await ids(`${PEDIDOS}?vencido=false`)).sort()).toEqual([porVencer.id, enCurso.id].sort());
  });

  it("REQ-AMB-017: un pedido sin requirente, recibido en el futuro o con un plazo inválido no entra", async () => {
    const usuario = concesionarioDe("pedido-invalido");
    const malFormado = await pedir(usuario, "POST", PEDIDOS, nuevoPedido({ plazo: { cantidad: 0, unidad: "meses" } }));
    expect(malFormado.statusCode).toBe(400);
    const invalido = await pedir(
      usuario,
      "POST",
      PEDIDOS,
      nuevoPedido({ requirente: " ", recibidoEn: "2027-05-11T10:00:00-03:00" }),
    );
    expect(invalido.statusCode).toBe(422);
    expect(invalido.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["recibidoEn", "requirente"]);
    const ramalDeOtraLinea = await pedir(usuario, "POST", PEDIDOS, nuevoPedido({ linea: "urquiza" }));
    expect(ramalDeOtraLinea.statusCode).toBe(422);
  });

  it("REQ-AMB-017: la respuesta se arma con documentos del módulo, cada uno con su huella, vinculados al pedido", async () => {
    const usuario = concesionarioDe("pedido-respuesta");
    const pedido = await crear(usuario, PEDIDOS, nuevoPedido());
    const url = `${PEDIDOS}/${pedido.id}/documentos`;

    // Un mapa subido para el pedido.
    const mapa = pdf();
    const conMapa = await crear(usuario, url, {
      origen: "subido",
      clase: "mapa",
      descripcion: "Plano de la traza del ramal C3, km 0 a 11",
      documento: mapa.cuerpo,
    });
    expect(conMapa.documentos).toMatchObject([
      {
        id: expect.stringMatching(/^dpi_/),
        clase: "mapa",
        origen: "subido",
        origenId: null,
        documento: { huella: sha256(mapa.bytes), tipo: "application/pdf", tamano: mapa.bytes.length },
        vinculadoPor: "usuario:u-pedido-respuesta",
      },
    ]);

    // El acta de una reunión, el permiso de una licencia y una foto de la línea de base, tomados del módulo.
    const acta = pdf();
    const reunion = await crear(usuario, "/ambiente/gestion-social/registros", {
      clase: "reunion",
      fecha: "2027-04-10",
      linea: "belgrano",
      ramal: "c3",
      km: 2.5,
      partes: ["Concesionaria", "Vecinos de Las Talitas"],
      asunto: "Presentación de la obra",
      documento: { ...acta.cuerpo, clase: "acta" },
    });
    const permiso = pdf();
    const licencia = await crear(usuario, "/ambiente/licencias", {
      autoridad: "Secretaría de Ambiente de Tucumán",
      numero: "DIA-77/2027",
      alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Renovación de vía km 2 a 5" },
      emitidaEl: "2026-06-01",
      venceEl: "2027-12-31",
      documento: permiso.cuerpo,
    });
    const foto = fotoConExif();
    const punto = await crear(usuario, "/ambiente/linea-de-base/puntos", {
      linea: "belgrano",
      ramal: "c3",
      km: 5.25,
      descripcion: "Alcantarilla con residuos",
      relevadoEl: "2027-01-10",
      fotos: [foto.cuerpo],
    });
    await crear(usuario, url, { origen: "registro_social", origenId: reunion.id, descripcion: "Acta de la reunión" });
    await crear(usuario, url, { origen: "licencia", origenId: licencia.id, descripcion: "DIA de la obra" });
    const completo = await crear(usuario, url, {
      origen: "foto_linea_base",
      origenId: punto.fotos[0].id,
      descripcion: "Foto del punto relevado",
    });
    expect(completo.documentos.map((d: { clase: string; origen: string; origenId: string | null }) => d)).toMatchObject(
      [
        { clase: "mapa", origen: "subido", origenId: null },
        { clase: "acta", origen: "registro_social", origenId: reunion.id, documento: { huella: sha256(acta.bytes) } },
        { clase: "permiso", origen: "licencia", origenId: licencia.id, documento: { huella: sha256(permiso.bytes) } },
        {
          clase: "foto",
          origen: "foto_linea_base",
          origenId: punto.fotos[0].id,
          documento: { huella: sha256(foto.bytes), clave: punto.fotos[0].clave },
        },
      ],
    );
    expect((await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json().documentos).toEqual(completo.documentos);
    expect(await auditados(`ambiente.pedido-informacion/${pedido.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-pedido-respuesta" },
      ...Array(4).fill({ accion: "agregar-documento", actor: "usuario:u-pedido-respuesta" }),
    ]);
    const publicados = await eventos("ambiente.documento-agregado-al-pedido-de-informacion", pedido.id);
    expect(publicados.map((d) => d.huella)).toEqual(
      completo.documentos.map((d: { documento: { huella: string } }) => d.documento.huella),
    );

    // El mismo archivo no se vincula dos veces.
    const repetido = await pedir(usuario, "POST", url, {
      origen: "licencia",
      origenId: licencia.id,
      descripcion: "Otra vez",
    });
    expect(repetido.statusCode).toBe(409);
    // Vinculado, no cambia ni se borra: la base lo rechaza. Con la dueña, para probar el disparador de inalterabilidad
    // y no la falta de privilegio de crm_app (que no tiene DELETE en la tabla: lo prueba `src/db/`).
    await expect(
      sql`update ambiente.documentos_pedido_informacion set descripcion = 'otra' where pedido_id = ${pedido.id}`.execute(
        entorno.dbDuena,
      ),
    ).rejects.toThrow();
    await expect(
      sql`delete from ambiente.documentos_pedido_informacion where pedido_id = ${pedido.id}`.execute(entorno.dbDuena),
    ).rejects.toThrow(/no admite DELETE/);
  });

  it("REQ-AMB-017: un documento mal pedido, inexistente, fuera del alcance o de otra empresa no entra", async () => {
    const usuario = concesionarioDe("pedido-doc-invalido");
    const pedido = await crear(usuario, PEDIDOS, nuevoPedido());
    const url = `${PEDIDOS}/${pedido.id}/documentos`;
    const sinArchivo = await pedir(usuario, "POST", url, { origen: "subido", clase: "mapa", descripcion: "Plano" });
    expect(sinArchivo.statusCode).toBe(422);
    expect(sinArchivo.json().errores).toEqual([{ campo: "documento", mensaje: expect.any(String) }]);
    const inexistente = await pedir(usuario, "POST", url, {
      origen: "licencia",
      origenId: "lic_00000000-0000-0000-0000-000000000000",
      descripcion: "DIA",
    });
    expect(inexistente.statusCode).toBe(404);

    // Una licencia de otra empresa: quien no la ve recibe 404; quien la ve, 422 (la respuesta es de la empresa del pedido).
    const ajena = await crear(USUARIOS.otraEmpresa, "/ambiente/licencias", {
      autoridad: "Secretaría de Ambiente",
      numero: "DIA-1/2027",
      alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Obra ajena" },
      emitidaEl: "2026-06-01",
      venceEl: "2027-12-31",
      documento: pdf().cuerpo,
    });
    const fueraDeAlcance = await pedir(usuario, "POST", url, {
      origen: "licencia",
      origenId: ajena.id,
      descripcion: "DIA",
    });
    expect(fueraDeAlcance.statusCode).toBe(404);
    const delConcesionario = await crear(USUARIOS.concesionario, PEDIDOS, nuevoPedido());
    const deOtraEmpresa = await pedir(USUARIOS.concesionario, "POST", `${PEDIDOS}/${delConcesionario.id}/documentos`, {
      origen: "licencia",
      origenId: ajena.id,
      descripcion: "DIA",
    });
    expect(deOtraEmpresa.statusCode).toBe(422);
    expect((await pedir(usuario, "GET", `${PEDIDOS}/${pedido.id}`)).json().documentos).toEqual([]);
  });
});

describe("edición y alcance", () => {
  it("REQ-AMB-017: corregir la recepción o el plazo recalcula el vencimiento; con una versión vieja, 409", async () => {
    const usuario = concesionarioDe("pedido-edicion");
    const pedido = await crear(usuario, PEDIDOS, nuevoPedido());
    const corregido = await pedir(usuario, "PATCH", `${PEDIDOS}/${pedido.id}`, {
      version: 1,
      plazo: { cantidad: 5, unidad: "dias_habiles" },
    });
    expect(corregido.statusCode, corregido.body).toBe(200);
    // Cinco hábiles desde el lunes 3 de mayo: vence al final del lunes 10.
    expect(corregido.json()).toMatchObject({
      plazo: { cantidad: 5, unidad: "dias_habiles" },
      reloj: { venceEn: "2027-05-11T02:59:59.999Z", estado: "por_vencer" },
      empresaId: "pedido-edicion",
      version: 2,
    });
    const vieja = await pedir(usuario, "PATCH", `${PEDIDOS}/${pedido.id}`, { version: 1, asunto: "Otro" });
    expect(vieja.statusCode).toBe(409);
    expect(await auditados(`ambiente.pedido-informacion/${pedido.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-pedido-edicion" },
      { accion: "modificar", actor: "usuario:u-pedido-edicion" },
    ]);
    const [actualizado] = await eventos("ambiente.pedido-de-informacion-actualizado", pedido.id);
    expect(actualizado).toMatchObject({ cambios: ["plazo"], version: 2 });
    // La base rechaza cambiar la empresa aunque se intente por fuera del caso de uso.
    await expect(
      sql`update ambiente.pedidos_informacion set empresa_id = 'otra' where id = ${pedido.id}`.execute(entorno.db),
    ).rejects.toThrow();
  });

  it("REQ-AMB-017: mover un pedido a un ramal fuera del alcance se rechaza, y el alta también", async () => {
    const subcontratista = USUARIOS.subcontratista;
    const pedido = await crear(subcontratista, PEDIDOS, nuevoPedido());
    expect(pedido).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
    const mover = await pedir(subcontratista, "PATCH", `${PEDIDOS}/${pedido.id}`, { version: 1, ramal: "c14" });
    expect(mover.statusCode).toBe(404);
    expect((await pedir(subcontratista, "GET", `${PEDIDOS}/${pedido.id}`)).json()).toMatchObject({ ramal: "c3" });
    const alta = await pedir(subcontratista, "POST", PEDIDOS, nuevoPedido({ ramal: "c14" }));
    expect(alta.statusCode).toBe(404);
    // Un pedido de toda la empresa (sin ramal) tampoco: el subcontratista solo escribe en su ramal.
    const deEmpresa = await pedir(subcontratista, "POST", PEDIDOS, nuevoPedido({ linea: null, ramal: null }));
    expect(deEmpresa.statusCode).toBe(404);
  });

  it("REQ-AMB-017: un usuario de otra empresa no ve nada ajeno en el listado y recibe 404 al leer o modificar", async () => {
    const duena = concesionarioDe("pedido-ajeno");
    const pedido = await crear(duena, PEDIDOS, nuevoPedido());
    const otra = USUARIOS.otraEmpresa;
    const listado = (await pedir(otra, "GET", PEDIDOS)).json();
    expect(listado.pedidos.every((p: { empresaId: string }) => p.empresaId === "operador-ejemplo")).toBe(true);
    expect((await pedir(otra, "GET", `${PEDIDOS}/${pedido.id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "PATCH", `${PEDIDOS}/${pedido.id}`, { version: 1, asunto: "Otro" })).statusCode).toBe(
      404,
    );
    const documento = await pedir(otra, "POST", `${PEDIDOS}/${pedido.id}/documentos`, {
      origen: "subido",
      clase: "mapa",
      descripcion: "Plano",
      documento: pdf().cuerpo,
    });
    expect(documento.statusCode).toBe(404);
    // La CNRT lee, pero no escribe.
    expect((await pedir(USUARIOS.cnrt, "GET", `${PEDIDOS}/${pedido.id}`)).statusCode).toBe(200);
    expect((await pedir(USUARIOS.cnrt, "POST", PEDIDOS, nuevoPedido())).statusCode).toBe(403);
  });
});
