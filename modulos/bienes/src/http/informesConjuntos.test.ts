// Cierre del informe conjunto de existencia y estado de los bienes transferidos (REQ-BIE-003; contrato 6.1.1, 6.1.4 a
// 6.1.6) contra PostgreSQL real (ADR 0006), con `fastify.inject`: no se cierra con bienes «no relevados»; la identidad
// de los ocupantes (contrato 6.1.2) entra solo por la lectura auditada de T1-88, con el rol `datos_reservados`, y sin
// el rol el informe no se genera; las discrepancias (REQ-BIE-005) salen asentadas; el cierre cumple el reloj de los 120
// días. Autorización por empresa y línea, auditoría, outbox y OpenAPI.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avisarInformeConjunto } from "../aplicacion/index.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-10T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const INVENTARIO = "/bienes/inventario";
const RELEVAMIENTOS = "/bienes/relevamientos";
const OCUPACIONES = "/bienes/ocupaciones";
const OBSERVACIONES = "/bienes/observaciones";
const INFORMES = "/bienes/informes-conjuntos";

const IDENTIDAD = "María Esther Duarte, DNI 30111222";
const MOTIVO = "Cierre del informe inicial de Belgrano (contrato 6.1)";

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(url: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const bien = (cambios: Record<string, unknown> = {}) =>
  crear(INVENTARIO, {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    ...cambios,
  });

const relevar = (bienId: string, existencia: "verificada" | "faltante" = "verificada") =>
  crear(RELEVAMIENTOS, {
    bienId,
    existencia,
    ...(existencia === "verificada" ? { estadoFisico: "Regular", estadoJuridico: "Dominio del Estado nacional" } : {}),
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });

const cerrar = (usuario: Usuario, linea = "belgrano", motivo = MOTIVO) =>
  pedir(usuario, "POST", INFORMES, { linea, motivo });

async function auditoria(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string; despues: unknown }>`
    select accion, actor, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbAdmin,
  );
  return rows;
}

/** Las lecturas auditadas de la identidad de un ocupante (T1-88), sin el alta de la ocupación. */
const lecturas = async (ocupacionId: string) =>
  (await auditoria(`bienes.ocupante/${ocupacionId}`)).filter((r) => r.accion === "leer");

async function informesGuardados() {
  const { rows } = await sql<{ n: number }>`select count(*)::int as n from bienes.informes_conjuntos`.execute(
    entorno.dbAdmin,
  );
  return rows[0]?.n;
}

type BienDelInforme = {
  bienId: string;
  existencia: string;
  enDiscrepancia: boolean;
  observaciones: { id: string }[];
  ocupaciones: { id: string; identidad?: string | null }[];
};

describe("cierre del informe conjunto de Belgrano", () => {
  let estacion: string;
  let galpon: string;
  let inmueble: string;
  let ocupacion: string;
  let observacion: string;
  let informe: { id: string; contenido: { bienes: BienDelInforme[] } };

  beforeAll(async () => {
    estacion = (await bien()).id;
    galpon = (await bien({ tipo: "instalacion", descripcion: "Galpón de cargas", ramal: "c14", km: 120 })).id;
    inmueble = (await bien({ tipo: "inmueble", descripcion: "Terreno aledaño a la estación", ramal: "c3", km: 25 })).id;
    ocupacion = (
      await crear(OCUPACIONES, {
        bienId: inmueble,
        zona: { tramo: { ramal: "c3", kmDesde: 25, kmHasta: 25.2 } },
        caracter: "usurpacion",
        ocupante: IDENTIDAD,
      })
    ).id;
    observacion = (
      await crear(OBSERVACIONES, {
        bienId: galpon,
        texto: "El techo está caído: no sirve para el servicio",
        datoDelAnexo: { campo: "estado", valor: "Bueno" },
        pideDesafectacion: true,
        fotos: [
          { huella: "f".repeat(64), nombre: "techo.jpg", autor: "Ana Pérez", capturadaEn: "2027-03-08T09:00:00Z" },
        ],
      })
    ).id;
    // Un bien de Urquiza sin relevar no traba el cierre de Belgrano.
    await bien({ linea: "urquiza", ramal: "u1", km: 10 });
  });

  it("REQ-BIE-003: el informe no se cierra con bienes «no relevados»", async () => {
    await relevar(estacion);
    await relevar(galpon, "faltante");
    const respuesta = await cerrar(USUARIOS.reservado);
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({
      codigo: "informe-con-bienes-sin-relevar",
      errores: [{ campo: `bienes/${inmueble}`, mensaje: "No relevado" }],
    });
    expect(respuesta.body).not.toContain("Duarte");
    expect(await informesGuardados()).toBe(0);
    // La lectura de las identidades se deshizo con el cierre: no quedó en la auditoría.
    expect(await lecturas(ocupacion)).toEqual([]);
  });

  it("REQ-BIE-003: sin el rol datos_reservados el informe no se genera", async () => {
    await relevar(inmueble);
    for (const usuario of [USUARIOS.concesionario, USUARIOS.soloReservado, USUARIOS.cnrt, USUARIOS.operador]) {
      const respuesta = await cerrar(usuario);
      expect(respuesta.statusCode, usuario.id).toBe(403);
      expect(respuesta.body).not.toContain("Duarte");
    }
    expect(await informesGuardados()).toBe(0);
    expect(await lecturas(ocupacion)).toEqual([]);
  });

  it("REQ-BIE-003: con todo relevado y el rol, se cierra con cada bien, sus discrepancias y la identidad de los ocupantes leída por T1-88 y auditada", async () => {
    const respuesta = await cerrar(USUARIOS.reservado);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.headers["cache-control"]).toBe("no-store");
    informe = respuesta.json();
    expect(respuesta.headers.location).toBe(`${INFORMES}/${informe.id}`);
    expect(informe).toMatchObject({
      id: expect.stringMatching(/^inc_/),
      empresaId: "concesionaria",
      linea: "belgrano",
      bienes: 3,
      enDiscrepancia: 1,
      cerradoPor: "usuario:u-reservado",
      cerradoEn: "2027-03-10T15:00:00.000Z",
    });
    const bienes = informe.contenido.bienes;
    expect(bienes.map((b) => [b.bienId, b.existencia, b.enDiscrepancia])).toEqual(
      [
        [estacion, "verificada", false],
        [galpon, "faltante", true],
        [inmueble, "verificada", false],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    expect(bienes.find((b) => b.bienId === galpon)?.observaciones.map((o) => o.id)).toEqual([observacion]);
    expect(bienes.find((b) => b.bienId === inmueble)?.ocupaciones).toEqual([
      expect.objectContaining({ id: ocupacion, caracter: "usurpacion", identidad: IDENTIDAD }),
    ]);

    // La identidad entró por la lectura auditada de T1-88: con el usuario, la ocupación y el motivo, sin el valor.
    expect(await lecturas(ocupacion)).toEqual([
      { accion: "leer", actor: "usuario:u-reservado", despues: { ocupacionId: ocupacion, motivo: MOTIVO } },
    ]);
    const cierre = await auditoria(`bienes.informe-conjunto/${informe.id}`);
    expect(cierre.map((r) => [r.accion, r.actor])).toEqual([["cerrar", "usuario:u-reservado"]]);
    const { rows: eventos } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
      select tipo, version, datos from eventos.outbox where tipo = 'bienes.informe-conjunto-cerrado'`.execute(
      entorno.dbAdmin,
    );
    expect(eventos).toEqual([
      {
        tipo: "bienes.informe-conjunto-cerrado",
        version: 1,
        datos: {
          informeId: informe.id,
          empresaId: "concesionaria",
          linea: "belgrano",
          bienes: 3,
          bienesEnDiscrepancia: [galpon],
          cerradoEn: "2027-03-10T15:00:00.000Z",
          autor: "usuario:u-reservado",
        },
      },
    ]);
    // El dato personal no queda guardado fuera de su tabla reservada: ni en el informe, ni en la auditoría del cierre,
    // ni en el outbox.
    const { rows: guardado } = await sql<{ contenido: unknown }>`
      select contenido from bienes.informes_conjuntos where id = ${informe.id}`.execute(entorno.dbAdmin);
    const sha256 = createHash("sha256").update(IDENTIDAD).digest("hex");
    for (const texto of [JSON.stringify(guardado), JSON.stringify(cierre), JSON.stringify(eventos)]) {
      expect(texto).not.toContain("Duarte");
      expect(texto).not.toContain("30111222");
      expect(texto).not.toContain(sha256);
    }
  });

  it("REQ-BIE-003: el informe inicial de la línea se cierra una sola vez", async () => {
    const otra = await cerrar(USUARIOS.reservado);
    expect(otra.statusCode).toBe(409);
    expect(await informesGuardados()).toBe(1);
  });

  it("REQ-BIE-003: leído por id sale sin la identidad; el documento para el Concedente la vuelve a leer por T1-88, solo con el rol", async () => {
    const leido = await pedir(USUARIOS.cnrt, "GET", `${INFORMES}/${informe.id}`);
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.body).not.toContain("Duarte");
    const { contenido, ...resumen } = informe;
    expect(leido.json()).toMatchObject(resumen);
    const sinIdentidad = (leido.json().contenido.bienes as BienDelInforme[]).find((b) => b.bienId === inmueble);
    expect(sinIdentidad?.ocupaciones[0]).not.toHaveProperty("identidad");

    const sinRol = await pedir(USUARIOS.concesionario, "POST", `${INFORMES}/${informe.id}/documento`, {
      motivo: "Envío al Concedente",
    });
    expect(sinRol.statusCode).toBe(403);
    const documento = await pedir(USUARIOS.reservado, "POST", `${INFORMES}/${informe.id}/documento`, {
      motivo: "Envío al Concedente",
    });
    expect(documento.statusCode, documento.body).toBe(200);
    expect(documento.headers["cache-control"]).toBe("no-store");
    expect(documento.json()).toEqual(informe);
    expect((await lecturas(ocupacion)).map((r) => (r.despues as { motivo: string }).motivo)).toEqual([
      MOTIVO,
      "Envío al Concedente",
    ]);
  });

  it("REQ-BIE-003: cerrado el informe, el reloj de los 120 días está cumplido y no avisa por esa línea", async () => {
    // Firma 100 días antes: el reloj está por vencer (avisa desde 30 días antes del día 120).
    const avisos = await avisarInformeConjunto({
      db: entorno.db,
      firmaDelContrato: "2026-11-30",
      reloj: entorno.reloj,
    });
    expect(avisos.map((a) => [a.empresaId, a.linea, a.estado])).toEqual([["concesionaria", "urquiza", "por_vencer"]]);
  });
});

describe("autorización por empresa y línea", () => {
  it("REQ-BIE-003: un usuario de otra empresa no ve nada ajeno en el listado y recibe 404 al leer el informe o su documento", async () => {
    const listado = await pedir(USUARIOS.cnrt, "GET", INFORMES);
    expect(listado.statusCode, listado.body).toBe(200);
    const [informe] = listado.json().informes as { id: string; linea: string }[];
    expect(informe?.linea).toBe("belgrano");
    expect(listado.json().informes[0]).not.toHaveProperty("contenido");

    const ajeno = await pedir(USUARIOS.otraEmpresa, "GET", INFORMES);
    expect(ajeno.json()).toEqual({ informes: [], siguiente: null });
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${INFORMES}/${informe?.id}`)).statusCode).toBe(404);
    // Restringidos a un ramal o a otra línea: el informe es de toda la línea.
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", INFORMES)).json().informes).toEqual([]);
    expect((await pedir(USUARIOS.subcontratistaC3, "GET", `${INFORMES}/${informe?.id}`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.soloUrquiza, "GET", `${INFORMES}/${informe?.id}`)).statusCode).toBe(404);
    const documento = await pedir(USUARIOS.reservadoUrquiza, "POST", `${INFORMES}/${informe?.id}/documento`, {
      motivo: "Consulta",
    });
    expect(documento.statusCode).toBe(404);
  });

  it("REQ-BIE-003: el cierre toma la empresa del usuario y rechaza una línea fuera de su alcance", async () => {
    const fuera = await pedir(USUARIOS.reservadoUrquiza, "POST", INFORMES, { linea: "belgrano", motivo: MOTIVO });
    expect(fuera.statusCode).toBe(404);
    // Otra empresa sin bienes transferidos en la línea: no hay informe que cerrar (y nunca toca el de la concesionaria).
    const { rows } = await sql<{ empresa_id: string }>`select empresa_id from bienes.informes_conjuntos`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([{ empresa_id: "concesionaria" }]);
  });

  it("REQ-BIE-003: las rutas declaran su permiso y salen en el OpenAPI", async () => {
    expect((await pedir(null, "GET", INFORMES)).statusCode).toBe(401);
    const documento = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(documento.paths[INFORMES] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(documento.paths[`${INFORMES}/{id}`] ?? {})).toEqual(["get"]);
    expect(Object.keys(documento.paths[`${INFORMES}/{id}/documento`] ?? {})).toEqual(["post"]);
  });
});
