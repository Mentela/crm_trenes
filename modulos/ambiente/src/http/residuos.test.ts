// Retiros de residuos y materiales hasta su disposición final (REQ-AMB-011): alta con tipo del catálogo (con su marca de
// peligroso), cantidad y unidad, origen, transportista y destino; cierre con certificado de disposición final con
// huella si es peligroso; totales por tipo, origen y período; autorización por recurso. Contra PostgreSQL + PostGIS y
// S3 reales (ADR 0006) con `fastify.inject`. Cada escenario usa su propia empresa para no depender de los demás.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64 } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de los retiros de los escenarios. */
const HOY = "2027-05-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const RETIROS = "/ambiente/residuos/retiros";
const TOTALES = "/ambiente/residuos/totales";

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const certificado = () => {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% certificado ${++semilla}\n%%EOF\n`);
  return { bytes, cuerpo: { tipo: "application/pdf", contenido: enBase64(bytes) } };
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

const nuevoRetiro = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 2.5,
  obra: "Renovación de vía km 2 a 4",
  tipo: "chatarra",
  cantidad: 1.5,
  unidad: "t",
  retiradoEl: "2027-04-10",
  transportista: "Transportes del Norte SA",
  destino: "Planta de reciclado San Miguel",
  ...cambios,
});

const retirar = (usuario: Usuario, cambios: Record<string, unknown> = {}) =>
  crear(usuario, RETIROS, nuevoRetiro(cambios));

async function eventos(tipo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>'retiroId' = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${`ambiente.retiro-residuo/${id}`} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

describe("retiros de residuos", () => {
  it.each([1e-10, 1.2345, 100_000_000_000])(
    "REQ-AMB-011: una cantidad de %s, que no entra en su columna, responde 422 en el alta y en la corrección (T1-683)",
    async (cantidad) => {
      const usuario = concesionarioDe("residuos-numeros");
      const alta = await pedir(usuario, "POST", RETIROS, nuevoRetiro({ cantidad }));
      expect(alta.statusCode, alta.body).toBe(422);
      const retiro = await retirar(usuario);
      const correccion = await pedir(usuario, "PATCH", `${RETIROS}/${retiro.id}`, { version: 1, cantidad });
      expect(correccion.statusCode, correccion.body).toBe(422);
      for (const r of [alta, correccion]) {
        expect(r.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["cantidad"]);
      }
    },
  );

  it("REQ-AMB-011: cada retiro registra tipo del catálogo con su marca de peligroso, cantidad y unidad, origen, transportista y destino", async () => {
    const usuario = concesionarioDe("residuos-alta");
    const catalogo = (await pedir(usuario, "GET", "/ambiente/residuos/tipos")).json();
    expect(catalogo.tipos).toContainEqual({ codigo: "chatarra", nombre: "Chatarra", peligroso: false });
    expect(catalogo.tipos).toContainEqual(
      expect.objectContaining({ codigo: "derivados_del_petroleo", peligroso: true }),
    );

    const respuesta = await pedir(usuario, "POST", RETIROS, nuevoRetiro({ manifiesto: "M-0001" }));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const retiro = respuesta.json();
    expect(respuesta.headers.location).toBe(`${RETIROS}/${retiro.id}`);
    expect(retiro).toMatchObject({
      empresaId: "residuos-alta",
      linea: "belgrano",
      ramal: "c3",
      km: 2.5,
      obra: "Renovación de vía km 2 a 4",
      tipo: "chatarra",
      tipoNombre: "Chatarra",
      peligroso: false,
      cantidad: 1.5,
      unidad: "t",
      retiradoEl: "2027-04-10",
      transportista: "Transportes del Norte SA",
      destino: "Planta de reciclado San Miguel",
      manifiesto: "M-0001",
      estado: "abierto",
      dispuestoEl: null,
      certificado: null,
      conservarHasta: "2087-02-28",
      version: 1,
    });
    expect((await pedir(usuario, "GET", `${RETIROS}/${retiro.id}`)).json()).toEqual(retiro);
    expect(await auditados(retiro.id)).toEqual([{ accion: "crear", actor: "usuario:u-residuos-alta" }]);
    expect(await eventos("ambiente.retiro-de-residuo-registrado", retiro.id)).toEqual([
      expect.objectContaining({ retiroId: retiro.id, tipo: "chatarra", peligroso: false, cantidad: 1.5, unidad: "t" }),
    ]);

    const peligroso = await retirar(usuario, { tipo: "derivados_del_petroleo", cantidad: 200, unidad: "l" });
    expect(peligroso).toMatchObject({ peligroso: true, tipoNombre: expect.stringContaining("petróleo") });
  });

  it("REQ-AMB-011: sin los datos del retiro, o con un tipo fuera del catálogo, no entra y dice todas las faltas", async () => {
    const usuario = concesionarioDe("residuos-faltas");
    const respuesta = await pedir(
      usuario,
      "POST",
      RETIROS,
      nuevoRetiro({ tipo: "uranio", obra: " ", transportista: " ", destino: "", retiradoEl: "2027-05-11" }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "retiro-invalido" });
    expect(respuesta.json().errores.map((e: { campo: string }) => e.campo)).toEqual([
      "retiradoEl",
      "obra",
      "transportista",
      "destino",
      "tipo",
    ]);
    // La empresa sale del usuario, nunca del cuerpo: la que venga ahí se descarta.
    expect(await crear(usuario, RETIROS, nuevoRetiro({ empresaId: "otra" }))).toMatchObject({
      empresaId: "residuos-faltas",
    });
    // El km tiene que caer en el eje del ramal.
    expect((await pedir(usuario, "POST", RETIROS, nuevoRetiro({ km: 50 }))).statusCode).toBe(422);
  });

  it("REQ-AMB-011: un retiro de residuo peligroso no se cierra sin el certificado de disposición final con huella", async () => {
    const usuario = concesionarioDe("residuos-peligrosos");
    const retiro = await retirar(usuario, { tipo: "suelo_contaminado", cantidad: 3, unidad: "m3" });
    const url = `${RETIROS}/${retiro.id}/cierre`;

    const sinCertificado = await pedir(usuario, "POST", url, { version: 1, dispuestoEl: "2027-04-20" });
    expect(sinCertificado.statusCode).toBe(422);
    expect(sinCertificado.json().errores).toEqual([
      { campo: "certificado", mensaje: "Un residuo peligroso no se cierra sin el certificado de disposición final" },
    ]);
    expect((await pedir(usuario, "GET", `${RETIROS}/${retiro.id}`)).json()).toMatchObject({ estado: "abierto" });

    const { bytes, cuerpo } = certificado();
    const cerrado = await pedir(usuario, "POST", url, { version: 1, dispuestoEl: "2027-04-20", certificado: cuerpo });
    expect(cerrado.statusCode, cerrado.body).toBe(200);
    expect(cerrado.json()).toMatchObject({
      estado: "cerrado",
      dispuestoEl: "2027-04-20",
      cerradoPor: "usuario:u-residuos-peligrosos",
      certificado: { huella: sha256(bytes), tipo: "application/pdf", tamano: bytes.length },
      version: 2,
    });
    expect(await eventos("ambiente.retiro-de-residuo-cerrado", retiro.id)).toEqual([
      expect.objectContaining({ retiroId: retiro.id, dispuestoEl: "2027-04-20", certificadoHuella: sha256(bytes) }),
    ]);
    expect((await auditados(retiro.id)).map((a) => a.accion)).toEqual(["crear", "cerrar"]);

    // Lo dispuesto no cambia: ni se edita ni se vuelve a cerrar.
    const editar = await pedir(usuario, "PATCH", `${RETIROS}/${retiro.id}`, { version: 2, cantidad: 4 });
    expect(editar.statusCode).toBe(409);
    expect(editar.json()).toMatchObject({ codigo: "retiro-cerrado" });
    const otraVez = await pedir(usuario, "POST", url, { version: 2, dispuestoEl: "2027-04-21", certificado: cuerpo });
    expect(otraVez.json()).toMatchObject({ codigo: "retiro-cerrado" });
  });

  it("REQ-AMB-011: uno no peligroso se cierra sin certificado; la disposición no es anterior al retiro", async () => {
    const usuario = concesionarioDe("residuos-comunes");
    const retiro = await retirar(usuario);
    const url = `${RETIROS}/${retiro.id}/cierre`;
    const antes = await pedir(usuario, "POST", url, { version: 1, dispuestoEl: "2027-04-09" });
    expect(antes.statusCode).toBe(422);
    expect(antes.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["dispuestoEl"]);
    const cerrado = await pedir(usuario, "POST", url, { version: 1, dispuestoEl: "2027-04-10" });
    expect(cerrado.statusCode, cerrado.body).toBe(200);
    expect(cerrado.json()).toMatchObject({ estado: "cerrado", certificado: null });
  });

  it("REQ-AMB-011: un cambio de tipo trae su marca de peligroso y con una versión vieja da 409", async () => {
    const usuario = concesionarioDe("residuos-edicion");
    const retiro = await retirar(usuario);
    const editado = await pedir(usuario, "PATCH", `${RETIROS}/${retiro.id}`, {
      version: 1,
      tipo: "durmientes_de_madera_tratada",
      cantidad: 120,
      unidad: "unidad",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({ tipo: "durmientes_de_madera_tratada", peligroso: true, version: 2 });
    expect(await eventos("ambiente.retiro-de-residuo-actualizado", retiro.id)).toEqual([
      expect.objectContaining({ cambios: ["tipo", "cantidad", "unidad"], version: 2, peligroso: true }),
    ]);
    const vieja = await pedir(usuario, "PATCH", `${RETIROS}/${retiro.id}`, { version: 1, cantidad: 3 });
    expect(vieja.statusCode).toBe(409);
    // Ahora es peligroso: sin certificado no se cierra.
    const cierre = await pedir(usuario, "POST", `${RETIROS}/${retiro.id}/cierre`, {
      version: 2,
      dispuestoEl: "2027-04-20",
    });
    expect(cierre.statusCode).toBe(422);
  });

  it("REQ-AMB-011: el sistema totaliza por tipo, origen y período, siempre por unidad", async () => {
    const usuario = concesionarioDe("residuos-totales");
    await retirar(usuario, { cantidad: 1.5, retiradoEl: "2027-03-10" });
    await retirar(usuario, { cantidad: 2.25, retiradoEl: "2027-03-20" });
    await retirar(usuario, { cantidad: 4, retiradoEl: "2027-04-02" });
    await retirar(usuario, { ramal: "c14", obra: "Puente km 3", cantidad: 1, retiradoEl: "2027-04-05" });
    await retirar(usuario, { tipo: "derivados_del_petroleo", cantidad: 200, unidad: "l", retiradoEl: "2027-04-05" });

    const todo = (await pedir(usuario, "GET", TOTALES)).json();
    expect(todo).toMatchObject({ por: ["tipo", "origen", "periodo"], periodo: "mes", completo: true });
    expect(todo.totales).toEqual([
      {
        tipo: "chatarra",
        tipoNombre: "Chatarra",
        peligroso: false,
        linea: "belgrano",
        ramal: "c14",
        obra: "Puente km 3",
        periodo: "2027-04",
        unidad: "t",
        cantidad: 1,
        retiros: 1,
      },
      expect.objectContaining({ ramal: "c3", periodo: "2027-03", unidad: "t", cantidad: 3.75, retiros: 2 }),
      expect.objectContaining({ ramal: "c3", periodo: "2027-04", unidad: "t", cantidad: 4, retiros: 1 }),
      expect.objectContaining({ tipo: "derivados_del_petroleo", peligroso: true, unidad: "l", cantidad: 200 }),
    ]);

    const porTipo = (await pedir(usuario, "GET", `${TOTALES}?por=tipo`)).json();
    expect(porTipo.totales).toEqual([
      expect.objectContaining({
        tipo: "chatarra",
        linea: null,
        periodo: null,
        unidad: "t",
        cantidad: 8.75,
        retiros: 4,
      }),
      expect.objectContaining({ tipo: "derivados_del_petroleo", unidad: "l", cantidad: 200, retiros: 1 }),
    ]);

    const porOrigen = (await pedir(usuario, "GET", `${TOTALES}?por=origen&peligroso=false`)).json();
    expect(porOrigen.totales.map((t: { ramal: string; cantidad: number }) => [t.ramal, t.cantidad])).toEqual([
      ["c14", 1],
      ["c3", 7.75],
    ]);

    const porAnio = (await pedir(usuario, "GET", `${TOTALES}?por=periodo&periodo=anio&desde=2027-04-01`)).json();
    expect(porAnio.totales).toEqual([
      expect.objectContaining({ periodo: "2027", tipo: null, unidad: "l", cantidad: 200 }),
      expect.objectContaining({ periodo: "2027", tipo: null, unidad: "t", cantidad: 5, retiros: 2 }),
    ]);
  });

  it("REQ-AMB-011: un usuario de otra empresa no ve nada ajeno en los listados ni en los totales y recibe 404 al leer o modificar el retiro", async () => {
    const duena = concesionarioDe("residuos-duena");
    const ajeno = await retirar(duena);
    const otra = USUARIOS.otraEmpresa;
    await retirar(otra);

    const lista = (await pedir(otra, "GET", `${RETIROS}?limite=200`)).json();
    expect(lista.retiros.every((r: { empresaId: string }) => r.empresaId === "operador-ejemplo")).toBe(true);
    expect(lista.retiros.map((r: { id: string }) => r.id)).not.toContain(ajeno.id);
    const totales = (await pedir(otra, "GET", `${TOTALES}?por=tipo`)).json();
    expect(totales.totales).toEqual([expect.objectContaining({ tipo: "chatarra", cantidad: 1.5, retiros: 1 })]);

    const url = `${RETIROS}/${ajeno.id}`;
    expect((await pedir(otra, "GET", url)).statusCode).toBe(404);
    expect((await pedir(otra, "PATCH", url, { version: 1, cantidad: 9 })).statusCode).toBe(404);
    expect((await pedir(otra, "POST", `${url}/cierre`, { version: 1, dispuestoEl: "2027-04-20" })).statusCode).toBe(
      404,
    );
    expect((await pedir(duena, "GET", url)).json()).toMatchObject({ cantidad: 1.5, estado: "abierto" });
  });

  it("REQ-AMB-011: el alta rechaza un ramal fuera del alcance y mover un retiro a un ramal fuera del alcance se rechaza", async () => {
    const sub = USUARIOS.subcontratista;
    expect((await pedir(sub, "POST", RETIROS, nuevoRetiro({ ramal: "c14" }))).statusCode).toBe(404);
    const retiro = await retirar(sub);
    expect(retiro).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
    const mover = await pedir(sub, "PATCH", `${RETIROS}/${retiro.id}`, { version: 1, ramal: "c14" });
    expect(mover.statusCode).toBe(404);
    expect((await pedir(sub, "GET", `${RETIROS}/${retiro.id}`)).json()).toMatchObject({ ramal: "c3", version: 1 });
    // Ni ve lo de otros ramales de su empresa.
    const vecino = concesionarioDe("via-norte");
    const enC14 = await retirar(vecino, { ramal: "c14" });
    expect((await pedir(sub, "GET", `${RETIROS}/${enC14.id}`)).statusCode).toBe(404);
  });

  it("REQ-AMB-011: un rol de solo lectura no registra retiros", async () => {
    expect((await pedir(USUARIOS.cnrt, "POST", RETIROS, nuevoRetiro())).statusCode).toBe(403);
  });
});
