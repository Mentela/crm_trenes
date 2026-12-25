// Cierre del informe conjunto de existencia y estado de los bienes transferidos (REQ-BIE-003; contrato 6.1.1, 6.1.4 a
// 6.1.6) contra PostgreSQL real (ADR 0006), con `fastify.inject`: no se cierra con bienes «no relevados»; la identidad
// de los ocupantes (contrato 6.1.2) entra solo por la lectura auditada de T1-88, con el rol `datos_reservados`, y sin
// el rol el informe no se genera; las discrepancias (REQ-BIE-005) salen asentadas; el cierre cumple el reloj de los 120
// días. Autorización por empresa y línea, auditoría, outbox y OpenAPI.
import { createHash } from "node:crypto";
import type { Almacen } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  avisarInformeConjunto,
  cerrarInformeConjunto,
  documentoDelInformeConjunto,
  identidadesDeOcupantes,
} from "../aplicacion/index.ts";
import {
  type Entorno,
  idDeTexto,
  levantarAlmacenDePrueba,
  prepararEntorno,
  textosDelRegistro,
  USUARIOS,
} from "../entorno.test-utils.ts";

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

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST", url: string, cuerpo?: unknown, en = entorno) {
  return en.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await en.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(
  url: string,
  cuerpo: Record<string, unknown>,
  usuario: Usuario = USUARIOS.concesionario,
  en = entorno,
) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo, en);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const bien = (cambios: Record<string, unknown> = {}, usuario: Usuario = USUARIOS.concesionario, en = entorno) =>
  crear(
    INVENTARIO,
    {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación del km 20",
      ramal: "c3",
      km: 20,
      ...cambios,
    },
    usuario,
    en,
  );

const relevar = (
  bienId: string,
  existencia: "verificada" | "faltante" = "verificada",
  usuario: Usuario = USUARIOS.concesionario,
  en = entorno,
) =>
  crear(
    RELEVAMIENTOS,
    {
      bienId,
      existencia,
      ...(existencia === "verificada"
        ? { estadoFisico: "Regular", estadoJuridico: "Dominio del Estado nacional" }
        : {}),
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    },
    usuario,
    en,
  );

/** Un inmueble con una ocupación cuyo ocupante se guarda reservado. */
async function inmuebleOcupado(cambios: Record<string, unknown>, usuario: Usuario, en = entorno) {
  const { id: bienId } = await bien(
    { tipo: "inmueble", descripcion: "Terreno aledaño a la vía", km: 30, ...cambios },
    usuario,
    en,
  );
  const ocupada = await crear(
    OCUPACIONES,
    {
      bienId,
      zona: { tramo: { ramal: "c3", kmDesde: 30, kmHasta: 30.1 } },
      caracter: "usurpacion",
      ocupante: `${IDENTIDAD} (${usuario.id})`,
    },
    usuario,
    en,
  );
  return { bienId, ocupacionId: ocupada.id as string };
}

const cerrar = (usuario: Usuario, linea = "belgrano", motivo = MOTIVO) =>
  pedir(usuario, "POST", INFORMES, { linea, motivo });

async function auditoria(recurso: string, en = entorno) {
  const { rows } = await sql<{ accion: string; actor: string; despues: unknown }>`
    select accion, actor, despues from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    en.dbAdmin,
  );
  return rows;
}

/** Las lecturas auditadas de la identidad de un ocupante (T1-88), sin el alta de la ocupación. */
const lecturas = async (ocupacionId: string, en = entorno) =>
  (await auditoria(`bienes.ocupante/${ocupacionId}`, en)).filter((r) => r.accion === "leer");

/** El motivo de cada una de esas lecturas, leído de la tabla reservada con el id que lleva la auditoría (T1-499). */
const motivosDe = async (ocupacionId: string, en = entorno) =>
  Promise.all(
    (await lecturas(ocupacionId, en)).map(async (r) => (await textosDelRegistro(en.dbAdmin, r.despues)).motivo),
  );

/** Las lecturas auditadas de identidades de ocupantes que hizo un usuario. */
async function lecturasDe(usuario: Usuario, en = entorno) {
  const { rows } = await sql<{ recurso: string }>`
    select recurso from auditoria.registro
     where accion = 'leer' and recurso like 'bienes.ocupante/%' and actor = ${`usuario:${usuario.id}`}`.execute(
    en.dbAdmin,
  );
  return rows.map((r) => r.recurso);
}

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
        // Sin fotos: desde T1-135 van al almacén, que este entorno no tiene (las prueba `observaciones.test.ts`).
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
    // T1-499: el motivo está en la tabla reservada y la auditoría lleva su id.
    const leidas = await lecturas(ocupacion);
    expect(leidas).toEqual([
      {
        accion: "leer",
        actor: "usuario:u-reservado",
        despues: {
          ocupacionId: ocupacion,
          motivo: "[reservado]",
          textosGuardados: [{ campo: "motivo", id: idDeTexto() }],
        },
      },
    ]);
    expect(await textosDelRegistro(entorno.dbAdmin, leidas[0]?.despues)).toEqual({ motivo: MOTIVO });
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
    expect(await motivosDe(ocupacion)).toEqual([MOTIVO, "Envío al Concedente"]);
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
    // Su documento: por la ruta le falta el rol reservado (403); con el rol, el caso de uso responde 404 sin leer nada.
    expect(
      (await pedir(USUARIOS.otraEmpresa, "POST", `${INFORMES}/${informe?.id}/documento`, { motivo: "Consulta" }))
        .statusCode,
    ).toBe(403);
    const otraConRol: Usuario = { ...USUARIOS.otraEmpresa, roles: ["concesionario", "datos_reservados"] };
    await expect(
      documentoDelInformeConjunto(entorno.dependencias, otraConRol, informe?.id ?? "", "Consulta"),
    ).rejects.toMatchObject({ estado: 404 });
    expect(await lecturasDe(otraConRol)).toEqual([]);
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

    // Un usuario de otra empresa con el rol reservado y alcance también sobre la concesionaria. Por la API su token no
    // pasa (T1-86: los roles reservados son de la concesionaria); el caso de uso igual cierra solo lo de su empresa.
    const usuario = USUARIOS.reservadoOtraEmpresa;
    const porRuta = await pedir(usuario, "POST", INFORMES, { linea: "belgrano", motivo: MOTIVO });
    expect(porRuta.statusCode).toBe(403);
    const deLaConcesionaria = async () =>
      (
        await sql<{ id: string; contenido: unknown }>`
          select id, contenido from bienes.informes_conjuntos where empresa_id = 'concesionaria'`.execute(
          entorno.dbAdmin,
        )
      ).rows;
    const antes = await deLaConcesionaria();

    // Sin bienes transferidos propios en la línea: no hay informe que cerrar, aunque la concesionaria tenga los suyos.
    await expect(
      cerrarInformeConjunto(entorno.dependencias, usuario, { linea: "belgrano", motivo: MOTIVO }),
    ).rejects.toMatchObject({ estado: 422, codigo: "informe-sin-bienes" });

    const { id: propio } = await bien({ descripcion: "Estación de otra concesionaria" }, USUARIOS.otraEmpresa);
    await relevar(propio, "verificada", USUARIOS.otraEmpresa);
    const cerrado = await cerrarInformeConjunto(entorno.dependencias, usuario, { linea: "belgrano", motivo: MOTIVO });
    expect(cerrado).toMatchObject({ empresaId: "otra-concesionaria", linea: "belgrano", bienes: 1, enDiscrepancia: 0 });
    expect(cerrado.contenido.bienes.map((b) => [b.bienId, b.ocupaciones])).toEqual([[propio, []]]);
    // Ninguna lectura de identidades de la concesionaria, y su informe sigue como estaba.
    expect(await lecturasDe(usuario)).toEqual([]);
    expect(await deLaConcesionaria()).toEqual(antes);
  });

  it("REQ-BIE-003: las rutas declaran su permiso y salen en el OpenAPI", async () => {
    expect((await pedir(null, "GET", INFORMES)).statusCode).toBe(401);
    const documento = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(documento.paths[INFORMES] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(documento.paths[`${INFORMES}/{id}`] ?? {})).toEqual(["get"]);
    expect(Object.keys(documento.paths[`${INFORMES}/{id}/documento`] ?? {})).toEqual(["post"]);
  });
});

describe("ocupantes que no son del informe (Ley 25.326, art. 4; contrato 6.1.2 iii)", () => {
  // Una base propia: el informe de Belgrano de la concesionaria ya se cerró en la compartida.
  let propio: Entorno;
  let ocupacionPropia: string;
  let ocupacionAjena: string;
  let ocupacionFueraDelInforme: string;
  let informe: { id: string; contenido: { bienes: BienDelInforme[] } };

  beforeAll(async () => {
    propio = await prepararEntorno("2027-03-10T12:00:00-03:00");
    const { id: estacion } = await bien({}, USUARIOS.concesionario, propio);
    await relevar(estacion, "verificada", USUARIOS.concesionario, propio);
    const enElInforme = await inmuebleOcupado({}, USUARIOS.concesionario, propio);
    await relevar(enElInforme.bienId, "verificada", USUARIOS.concesionario, propio);
    ocupacionPropia = enElInforme.ocupacionId;
    // Un inmueble de la misma empresa y línea que no es transferido: no entra al informe.
    ocupacionFueraDelInforme = (await inmuebleOcupado({ clase: "incorporado" }, USUARIOS.concesionario, propio))
      .ocupacionId;
    // Un inmueble de otra empresa en Belgrano.
    ocupacionAjena = (await inmuebleOcupado({}, USUARIOS.otraEmpresa, propio)).ocupacionId;
  });

  afterAll(() => propio?.cerrar());

  const ocupacionesDe = (bienes: BienDelInforme[]) => bienes.flatMap((b) => b.ocupaciones.map((o) => o.id));

  it("REQ-BIE-003: el cierre lee y audita solo los ocupantes de los bienes del informe, aunque el usuario alcance otra empresa", async () => {
    const respuesta = await pedir(
      USUARIOS.reservadoDosEmpresas,
      "POST",
      INFORMES,
      { linea: "belgrano", motivo: MOTIVO },
      propio,
    );
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    informe = respuesta.json();
    expect(informe).toMatchObject({ empresaId: "concesionaria", bienes: 2 });
    expect(ocupacionesDe(informe.contenido.bienes)).toEqual([ocupacionPropia]);
    expect(respuesta.body).not.toContain(ocupacionAjena);
    expect(respuesta.body).not.toContain(ocupacionFueraDelInforme);
    expect(respuesta.body).not.toContain("u-otra");

    expect((await lecturas(ocupacionPropia, propio)).map((r) => r.actor)).toEqual(["usuario:u-reservado-dos"]);
    expect(await lecturas(ocupacionAjena, propio)).toEqual([]);
    expect(await lecturas(ocupacionFueraDelInforme, propio)).toEqual([]);
  });

  it("REQ-BIE-003: el documento para el Concedente vuelve a leer solo los ocupantes de los bienes del informe", async () => {
    const documento = await pedir(
      USUARIOS.reservadoDosEmpresas,
      "POST",
      `${INFORMES}/${informe.id}/documento`,
      { motivo: "Envío al Concedente" },
      propio,
    );
    expect(documento.statusCode, documento.body).toBe(200);
    expect(ocupacionesDe(documento.json().contenido.bienes)).toEqual([ocupacionPropia]);
    expect(documento.body).not.toContain(ocupacionAjena);
    expect(documento.body).not.toContain(ocupacionFueraDelInforme);

    expect(await motivosDe(ocupacionPropia, propio)).toEqual([MOTIVO, "Envío al Concedente"]);
    expect(await lecturas(ocupacionAjena, propio)).toEqual([]);
    expect(await lecturas(ocupacionFueraDelInforme, propio)).toEqual([]);
  });
});

describe("ocupantes de un bien que cambió de línea antes del cierre (T1-199; contrato 6.1.2 iii)", () => {
  // Una base propia: el informe de Urquiza lo cierra un usuario con alcance solo en Urquiza.
  let propio: Entorno;
  let mudado: { bienId: string; ocupacionId: string };
  let quedoEnBelgrano: { bienId: string; ocupacionId: string };
  let informe: { id: string; contenido: { bienes: BienDelInforme[] } };
  const usuario = USUARIOS.reservadoUrquiza;
  const MOTIVO_URQUIZA = "Cierre del informe inicial de Urquiza (contrato 6.1)";

  async function editar(id: string, cambios: Record<string, unknown>) {
    const vigente = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${id}`, undefined, propio);
    expect(vigente.statusCode, vigente.body).toBe(200);
    const respuesta = await propio.app.inject({
      method: "PATCH",
      url: `${INVENTARIO}/${id}`,
      headers: { authorization: `Bearer ${await propio.token(USUARIOS.concesionario)}` },
      payload: { version: vigente.json().version, ...cambios },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
  }

  beforeAll(async () => {
    propio = await prepararEntorno("2027-03-10T12:00:00-03:00");
    // La ocupación se carga con el bien en Belgrano (ramal C-3): queda con esa línea y ese ramal.
    mudado = await inmuebleOcupado({}, USUARIOS.concesionario, propio);
    // Antes del cierre, el bien pasa a Urquiza: entra al informe de Urquiza y su ocupación sigue en Belgrano.
    await editar(mudado.bienId, { linea: "urquiza", ramal: "u1", km: 12 });
    await relevar(mudado.bienId, "verificada", USUARIOS.concesionario, propio);
    // Un inmueble ocupado que sigue en Belgrano: no es del informe de Urquiza.
    quedoEnBelgrano = await inmuebleOcupado({}, USUARIOS.concesionario, propio);
    await relevar(quedoEnBelgrano.bienId, "verificada", USUARIOS.concesionario, propio);
  });

  afterAll(() => propio?.cerrar());

  it("REQ-BIE-004: el cierre lee y audita la identidad del ocupante del bien que llegó a la línea, con alcance solo en la línea nueva", async () => {
    // La ocupación quedó con la línea y el ramal viejos, fuera del alcance del usuario que cierra.
    const { rows } = await sql<{ linea: string; ramal: string | null }>`
      select linea, ramal from bienes.ocupaciones where id = ${mudado.ocupacionId}`.execute(propio.dbAdmin);
    expect(rows).toEqual([{ linea: "belgrano", ramal: "c3" }]);

    const respuesta = await pedir(usuario, "POST", INFORMES, { linea: "urquiza", motivo: MOTIVO_URQUIZA }, propio);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    informe = respuesta.json();
    expect(informe.contenido.bienes.map((b) => b.bienId)).toEqual([mudado.bienId]);
    expect(informe.contenido.bienes[0]?.ocupaciones).toEqual([
      expect.objectContaining({ id: mudado.ocupacionId, identidad: `${IDENTIDAD} (u-concesionario)` }),
    ]);
    const leidas = await lecturas(mudado.ocupacionId, propio);
    expect(leidas).toEqual([
      {
        accion: "leer",
        actor: "usuario:u-reservado-urquiza",
        despues: {
          ocupacionId: mudado.ocupacionId,
          motivo: "[reservado]",
          textosGuardados: [{ campo: "motivo", id: idDeTexto() }],
        },
      },
    ]);
    expect(await motivosDe(mudado.ocupacionId, propio)).toEqual([MOTIVO_URQUIZA]);
    expect(respuesta.body).not.toContain(quedoEnBelgrano.ocupacionId);
    expect(await lecturas(quedoEnBelgrano.ocupacionId, propio)).toEqual([]);
  });

  it("REQ-BIE-004: el documento del informe cerrado vuelve a leer esa identidad y la audita, con alcance solo en la línea nueva", async () => {
    const documento = await pedir(
      usuario,
      "POST",
      `${INFORMES}/${informe.id}/documento`,
      { motivo: "Envío al Concedente" },
      propio,
    );
    expect(documento.statusCode, documento.body).toBe(200);
    expect(documento.json()).toEqual(informe);
    expect((await lecturas(mudado.ocupacionId, propio)).map((r) => r.actor)).toEqual([
      "usuario:u-reservado-urquiza",
      "usuario:u-reservado-urquiza",
    ]);
    expect(await motivosDe(mudado.ocupacionId, propio)).toEqual([MOTIVO_URQUIZA, "Envío al Concedente"]);
    expect(documento.body).not.toContain(quedoEnBelgrano.ocupacionId);
    expect(await lecturas(quedoEnBelgrano.ocupacionId, propio)).toEqual([]);
  });

  it("REQ-BIE-004: un bien de otra línea que no está en el informe no se lee ni se audita, aunque se lo pida", async () => {
    // Al cierre: entran los bienes que hoy están en la línea del informe.
    const alCierre = await identidadesDeOcupantes(propio.dependencias, USUARIOS.reservado, {
      empresa: "concesionaria",
      linea: "urquiza",
      bienIds: [mudado.bienId, quedoEnBelgrano.bienId],
      motivo: "Consulta",
    });
    expect(alCierre.map((i) => i.ocupacionId)).toEqual([mudado.ocupacionId]);
    expect(await lecturas(quedoEnBelgrano.ocupacionId, propio)).toEqual([]);

    // De un informe cerrado: solo los bienes que ese informe llevó (T1-133), aunque se pidan otros.
    const delCerrado = await identidadesDeOcupantes(propio.dependencias, USUARIOS.reservado, {
      empresa: "concesionaria",
      linea: "urquiza",
      informeId: informe.id,
      bienIds: [mudado.bienId, quedoEnBelgrano.bienId],
      motivo: "Consulta",
    });
    expect(delCerrado.map((i) => i.ocupacionId)).toEqual([mudado.ocupacionId]);
    expect(await lecturas(quedoEnBelgrano.ocupacionId, propio)).toEqual([]);
  });
});

describe("fotos pendientes al cierre (T1-204; contrato 6.1.5 y 6.3.5)", () => {
  // Una base propia con almacén: el MinIO real, con un doble que falla en la segunda carga (hereda lo demás del real).
  let propio: Entorno;
  let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
  let cargas = 0;

  const jpeg = (letra: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(`foto ${letra}`)]);
  const huella = (letra: string) => createHash("sha256").update(jpeg(letra)).digest("hex");
  const foto = (letra: string) => ({
    tipo: "image/jpeg",
    contenido: Buffer.from(jpeg(letra)).toString("base64"),
    nombre: `foto-${letra}.jpg`,
    autor: "Ana Pérez (concesionario)",
    capturadaEn: "2027-03-09T10:30:00-03:00",
  });

  beforeAll(async () => {
    real = await levantarAlmacenDePrueba();
    const delReal = real.almacen;
    const almacen: Almacen = {
      ...delReal,
      async subir(entrada) {
        cargas += 1;
        if (cargas === 2) throw new Error("El S3 no responde");
        return delReal.subir(entrada);
      },
    };
    propio = await prepararEntorno("2027-03-10T12:00:00-03:00", { almacen });
  });

  afterAll(async () => {
    await propio?.cerrar();
    await real?.detener();
  });

  it("REQ-BIE-005: el informe cerrado asienta la observación solo con sus fotos guardadas, no con las pendientes", async () => {
    const { id: bienId } = await bien({}, USUARIOS.concesionario, propio);
    const observacion = await crear(
      OBSERVACIONES,
      {
        bienId,
        texto: "El andén tiene el borde desprendido en 40 m",
        datoDelAnexo: { campo: "estado", valor: "Bueno" },
        fotos: [foto("guardada")],
      },
      USUARIOS.concesionario,
      propio,
    );
    const pendiente = await pedir(
      USUARIOS.concesionario,
      "POST",
      `${OBSERVACIONES}/${observacion.id}/fotos`,
      { fotos: [foto("pendiente")] },
      propio,
    );
    expect(pendiente.statusCode, pendiente.body).toBe(502);
    const { rows } = await sql<{ huella: string; estado: string }>`
      select huella, estado from bienes.fotos_de_observacion where observacion_id = ${observacion.id}
       order by secuencia`.execute(propio.dbAdmin);
    expect(rows).toEqual([
      { huella: huella("guardada"), estado: "guardada" },
      { huella: huella("pendiente"), estado: "pendiente" },
    ]);
    await relevar(bienId, "faltante", USUARIOS.concesionario, propio);

    const cierre = await pedir(USUARIOS.reservado, "POST", INFORMES, { linea: "belgrano", motivo: MOTIVO }, propio);
    expect(cierre.statusCode, cierre.body).toBe(201);
    type ConFotos = Omit<BienDelInforme, "observaciones"> & {
      observaciones: { id: string; fotos: { huella: string }[] }[];
    };
    const delInforme = (cierre.json().contenido.bienes as ConFotos[]).find((b) => b.bienId === bienId);
    expect(delInforme?.enDiscrepancia).toBe(true);
    expect((delInforme?.observaciones ?? []).map((o) => [o.id, o.fotos.map((f) => f.huella)])).toEqual([
      [observacion.id, [huella("guardada")]],
    ]);
  });
});
