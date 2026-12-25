// Comunicaciones con constancia del hecho relevante, del arrollamiento y del informe a pasajeros (T1-73; REQ-SUC-006,
// REQ-SUC-026 y REQ-SUC-028) contra PostgreSQL real (ADR 0006), con `fastify.inject`. Cada escenario usa su propia
// empresa.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-08T06:00:00-03:00";
const CONOCIMIENTO = "2027-07-08T06:10:00-03:00";
// Dentro del margen de registro de 15 min (T1-172): un envío declarado 30 min antes de registrarlo es retroactivo y,
// sin evidencia, ya no cumple el reloj a su hora (contrato 24.3.1). Los retroactivos los cubre
// `constanciasDeComunicacion.test.ts`.
const ENVIO = "2027-07-08T11:50:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();
const sha256 = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

/** Un suceso en Belgrano C3 con los once datos del aviso; por omisión, con un herido leve (hecho relevante). */
const suceso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: CONOCIMIENTO,
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { nombre: "Juan Pérez", legajo: "L-1234" },
  jefeTren: { nombre: "Ana Gómez", legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

/** Una colisión con una persona (arrollamiento) con el conductor identificado por su legajo. */
const arrollamiento = () =>
  suceso({
    categoria: "colision",
    subtipo: "arrollamiento",
    gravedad: "accidente_grave",
    victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
    conductor: { nombre: "Ramiro Sosa", legajo: "L-9911" },
  });

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = async (usuario: Usuario, datos = suceso()) =>
  (await ok(pedir(usuario, "POST", "/sucesos", datos), 201)) as { id: string; version: number; numero: string };

type QueCorresponde = {
  tipo: string;
  huella: string;
  texto: string;
  asunto: string;
  enviada: boolean;
  destinos: { destino: string }[];
};

const corresponden = async (usuario: Usuario, id: string) =>
  (await ok(pedir(usuario, "GET", `/sucesos/${id}/comunicaciones`))).comunicaciones as QueCorresponde[];

const deTipo = async (usuario: Usuario, id: string, tipo: string) => {
  const c = (await corresponden(usuario, id)).find((x) => x.tipo === tipo);
  if (!c) throw new Error(`El suceso no lleva la comunicación ${tipo}`);
  return c;
};

const envios = {
  hecho_relevante: [
    { destino: "concedente", destinatario: "mesa-de-entradas@concedente.gob.ar" },
    { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar", constancia: "EX-2027-00012345-APN-CNRT" },
  ],
  arrollamiento: [
    { destino: "registro_arrollamientos_cnrt", destinatario: "registro.arrollamientos@cnrt.gob.ar" },
    { destino: "art", destinatario: "denuncias@art.com.ar", constancia: "Denuncia 2027-778" },
  ],
  informe_pasajeros: [
    { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar", constancia: "EX-2027-00012399-APN-CNRT" },
    { destino: "operador_pasajeros", destinatario: "seguridad@sofse.gob.ar", constancia: "Acuse SOFSE 4411" },
  ],
} as const;

const enviar = (usuario: Usuario, id: string, tipo: keyof typeof envios, huella: string, cambios = {}) =>
  pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
    tipo,
    huella,
    canal: "correo_electronico",
    enviadaEn: ENVIO,
    envios: envios[tipo],
    ...cambios,
  });

describe("hecho relevante", () => {
  it("REQ-SUC-006: la comunicación al Concedente y a la CNRT sale con hora y constancia (huella del texto enviado) y cumple su reloj", async () => {
    const usuario = concesionarioDe("emp-com-hr");
    const { id, numero } = await alta(usuario);

    const hr = await deTipo(usuario, id, "hecho_relevante");
    expect(hr).toMatchObject({
      tipo: "hecho_relevante",
      norma: "Contrato 24.3.1 y 4.1.1 inc. 20",
      destinos: [
        { destino: "concedente", nombre: "Concedente · Ministerio de Economía", papel: "destinatario" },
        { destino: "cnrt", nombre: "CNRT · Autoridad de Contralor", papel: "destinatario" },
      ],
      asunto: `Hecho relevante · suceso ${numero} · belgrano, ramal c3, km 210,500`,
      enviada: false,
      vence: iso("2027-07-09T06:10:00-03:00"),
    });
    expect(hr.texto).toContain("Motivos: Personas heridas");
    expect(hr.huella).toBe(sha256(hr.texto));

    // El texto que sale es el que se leyó: con otra huella, 409.
    const otraHuella = await enviar(usuario, id, "hecho_relevante", "0".repeat(64));
    expect(otraHuella.statusCode, otraHuella.body).toBe(409);
    // Va a los dos destinos, por un canal escrito.
    const sinCnrt = await enviar(usuario, id, "hecho_relevante", hr.huella, {
      envios: [envios.hecho_relevante[0]],
    });
    expect(sinCnrt.statusCode, sinCnrt.body).toBe(422);
    const porTelefono = await enviar(usuario, id, "hecho_relevante", hr.huella, { canal: "telefono" });
    expect(porTelefono.statusCode, porTelefono.body).toBe(400);

    const enviada = await ok(enviar(usuario, id, "hecho_relevante", hr.huella), 201);
    expect(enviada).toMatchObject({
      sucesoId: id,
      tipo: "hecho_relevante",
      asunto: hr.asunto,
      texto: hr.texto,
      huella: hr.huella,
      canal: "correo_electronico",
      enviadaEn: iso(ENVIO),
      vence: iso("2027-07-09T06:10:00-03:00"),
      enPlazo: true,
    });
    expect(enviada.envios).toEqual([
      expect.objectContaining({
        destino: "concedente",
        papel: "destinatario",
        destinatario: "mesa-de-entradas@concedente.gob.ar",
        enviadaEn: iso(ENVIO),
        huella: hr.huella,
        constancia: null,
      }),
      expect.objectContaining({
        destino: "cnrt",
        destinatario: "seguridad@cnrt.gob.ar",
        enviadaEn: iso(ENVIO),
        huella: hr.huella,
        constancia: "EX-2027-00012345-APN-CNRT",
      }),
    ]);

    // Contrato 24.3.1: el reloj de 24 h queda cumplido a la hora del envío.
    const leido = (await ok(pedir(usuario, "GET", `/sucesos/${id}`))).relojes;
    expect(leido.find((r: { clave: string }) => r.clave === "hecho_relevante")).toMatchObject({
      cumplidoEn: iso(ENVIO),
      descartadoEn: null,
    });
    // Editar el suceso no reabre el reloj cumplido ni cambia lo enviado.
    const version = (await ok(pedir(usuario, "GET", `/sucesos/${id}`))).version;
    await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { version, tren: "Tren 2046" }));
    const despues = (await ok(pedir(usuario, "GET", `/sucesos/${id}`))).relojes;
    expect(despues.find((r: { clave: string }) => r.clave === "hecho_relevante")).toMatchObject({
      cumplidoEn: iso(ENVIO),
    });

    const una = await ok(pedir(usuario, "GET", `/sucesos/comunicaciones/${enviada.envios[1].id}`));
    expect(una).toMatchObject({ texto: hr.texto, huella: sha256(una.texto), destino: "cnrt" });
    expect((await deTipo(usuario, id, "hecho_relevante")).enviada).toBe(true);

    // Sale una sola vez; ya comunicado, no se descarta.
    const otra = await enviar(usuario, id, "hecho_relevante", hr.huella);
    expect(otra.statusCode, otra.body).toBe(409);
    const descarte = await pedir(usuario, "POST", `/sucesos/${id}/hecho-relevante/descarte`, {
      fundamento: "El herido es un tercero con lesión leve atendida en el lugar.",
      version: version + 1,
    });
    expect(descarte.statusCode, descarte.body).toBe(409);

    // El evento y la auditoría: sin destinatarios, texto ni huella, que está en cada comunicación (T1-471).
    const [evento] = await entorno.eventos("sucesos.comunicacion-enviada", "sucesoId", id);
    expect(evento).toMatchObject({
      sucesoId: id,
      numero,
      tipo: "hecho_relevante",
      comunicaciones: [
        { comunicacionId: enviada.envios[0].id, destino: "concedente", papel: "destinatario" },
        { comunicacionId: enviada.envios[1].id, destino: "cnrt", papel: "destinatario" },
      ],
      canal: "correo_electronico",
      enviadaEn: iso(ENVIO),
      enPlazo: true,
    });
    expect(evento).not.toHaveProperty("huella");
    expect(JSON.stringify(evento)).not.toContain(hr.huella);
    expect(JSON.stringify(evento)).not.toContain("gob.ar");
    const { rows: guardadas } = await sql<{ id: string; huella: string }>`
      select id, huella from sucesos.comunicaciones_del_suceso where suceso_id = ${id}`.execute(entorno.db);
    for (const { id: comunicacionId } of enviada.envios) {
      expect(guardadas).toContainEqual({ id: comunicacionId, huella: hr.huella });
    }
    expect(await entorno.auditados(`sucesos.comunicacion/${enviada.envios[0].id}`)).toEqual([
      { accion: "enviar", actor: "usuario:u-emp-com-hr" },
    ]);
  });

  it("REQ-SUC-006: un suceso sin motivos, o con el hecho relevante descartado, no lleva la comunicación (422)", async () => {
    const usuario = concesionarioDe("emp-com-hr-no");
    const sinMotivo = await alta(usuario, suceso({ victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 } }));
    expect((await corresponden(usuario, sinMotivo.id)).map((c) => c.tipo)).toEqual([]);
    const r = await enviar(usuario, sinMotivo.id, "hecho_relevante", "a".repeat(64));
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("comunicacion-no-corresponde");

    const descartado = await alta(usuario);
    await ok(
      pedir(usuario, "POST", `/sucesos/${descartado.id}/hecho-relevante/descarte`, {
        fundamento: "El herido es un tercero con lesión leve atendida en el lugar.",
        version: descartado.version,
      }),
    );
    expect((await corresponden(usuario, descartado.id)).map((c) => c.tipo)).toEqual([]);
    const tarde = await enviar(usuario, descartado.id, "hecho_relevante", "a".repeat(64));
    expect(tarde.statusCode, tarde.body).toBe(422);
  });
});

describe("arrollamiento", () => {
  it("REQ-SUC-026: una colisión con persona con conductor identificado genera las comunicaciones al registro de la CNRT y a la ART con hora y constancia", async () => {
    const usuario = concesionarioDe("emp-com-arr");
    const { id } = await alta(usuario, arrollamiento());

    const tipos = (await corresponden(usuario, id)).map((c) => c.tipo);
    expect(tipos).toEqual(["hecho_relevante", "arrollamiento"]);
    const arr = await deTipo(usuario, id, "arrollamiento");
    expect(arr.destinos).toEqual([
      {
        destino: "registro_arrollamientos_cnrt",
        nombre: "Registro de arrollamientos de la CNRT",
        papel: "destinatario",
      },
      { destino: "art", nombre: "ART · denuncia del arrollamiento", papel: "destinatario" },
    ]);
    expect(arr.texto).toContain("CCT LF art. 34");

    const enviada = await ok(enviar(usuario, id, "arrollamiento", arr.huella), 201);
    expect(enviada).toMatchObject({ tipo: "arrollamiento", huella: arr.huella, vence: null, enPlazo: null });
    expect(
      enviada.envios.map((e: { destino: string; enviadaEn: string; huella: string; constancia: string | null }) => [
        e.destino,
        e.enviadaEn,
        e.huella,
        e.constancia,
      ]),
    ).toEqual([
      ["registro_arrollamientos_cnrt", iso(ENVIO), arr.huella, null],
      ["art", iso(ENVIO), arr.huella, "Denuncia 2027-778"],
    ]);
    const [evento] = await entorno.eventos("sucesos.comunicacion-enviada", "sucesoId", id);
    expect(evento).toMatchObject({
      tipo: "arrollamiento",
      comunicaciones: enviada.envios.map((e: { id: string }) => expect.objectContaining({ comunicacionId: e.id })),
    });
    // La huella está en cada comunicación (arriba), no en el evento (T1-471).
    expect(JSON.stringify(evento)).not.toContain(arr.huella);

    // REQ-SUC-026: ni el texto, ni la respuesta, ni el evento identifican al conductor.
    for (const dato of ["Ramiro Sosa", "L-9911"]) {
      expect(JSON.stringify(enviada)).not.toContain(dato);
      expect(JSON.stringify(evento)).not.toContain(dato);
    }
  });

  it("REQ-SUC-026: sin el arrollamiento registrado (conductor sin legajo) no hay comunicación al registro ni a la ART", async () => {
    const usuario = concesionarioDe("emp-com-arr-no");
    const { id } = await alta(usuario, suceso({ ...arrollamiento(), conductor: { nombre: "Ramiro Sosa" } }));
    expect((await corresponden(usuario, id)).map((c) => c.tipo)).not.toContain("arrollamiento");
    const r = await enviar(usuario, id, "arrollamiento", "a".repeat(64));
    expect(r.statusCode, r.body).toBe(422);
  });
});

describe("informe del suceso con tren de pasajeros", () => {
  it("REQ-SUC-028: el informe sale a la CNRT con copia al operador y constancia de ambos envíos", async () => {
    const usuario = concesionarioDe("emp-com-pas");
    const { id } = await alta(usuario, suceso({ victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 } }));
    expect((await corresponden(usuario, id)).map((c) => c.tipo)).toEqual([]);
    const sinConvenio = await enviar(usuario, id, "informe_pasajeros", "a".repeat(64));
    expect(sinConvenio.statusCode, sinConvenio.body).toBe(422);

    await ok(
      pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
        convenio: "acuerdo-marco-sofse-2014",
        tren: "Tren de pasajeros 101",
      }),
      201,
    );
    const informe = await deTipo(usuario, id, "informe_pasajeros");
    expect(informe.destinos).toEqual([
      { destino: "cnrt", nombre: "CNRT · Autoridad de Contralor", papel: "destinatario" },
      { destino: "operador_pasajeros", nombre: "Operador de pasajeros del convenio", papel: "copia" },
    ]);
    expect(informe.texto).toContain("Tren de pasajeros: Tren de pasajeros 101");
    expect(informe.texto).toContain("Copia: SOFSE");

    const enviada = await ok(enviar(usuario, id, "informe_pasajeros", informe.huella), 201);
    expect(
      enviada.envios.map(
        (e: { destino: string; papel: string; enviadaEn: string; huella: string; constancia: string }) => ({
          destino: e.destino,
          papel: e.papel,
          enviadaEn: e.enviadaEn,
          huella: e.huella,
          constancia: e.constancia,
        }),
      ),
    ).toEqual([
      {
        destino: "cnrt",
        papel: "destinatario",
        enviadaEn: iso(ENVIO),
        huella: informe.huella,
        constancia: "EX-2027-00012399-APN-CNRT",
      },
      {
        destino: "operador_pasajeros",
        papel: "copia",
        enviadaEn: iso(ENVIO),
        huella: informe.huella,
        constancia: "Acuse SOFSE 4411",
      },
    ]);
    const listado = await ok(pedir(usuario, "GET", "/sucesos/comunicaciones?tipo=informe_pasajeros"));
    // El listado va por id (aleatorio): se compara sin orden.
    expect(listado.comunicaciones.map((c: { destino: string }) => c.destino).sort()).toEqual([
      "cnrt",
      "operador_pasajeros",
    ]);
  });
});

describe("datos personales reservados", () => {
  it("REQ-SUC-026: ningún texto enviado lleva datos personales reservados del suceso", async () => {
    const usuario = concesionarioDe("emp-com-res");
    const { id } = await alta(usuario, arrollamiento());
    const reservados = ["Ramiro Sosa", "L-9911", "Ana Gómez", "L-5678"];
    for (const c of await corresponden(usuario, id)) {
      for (const dato of reservados) {
        expect(`${c.asunto}\n${c.texto}`).not.toContain(dato);
      }
      await ok(enviar(usuario, id, c.tipo as keyof typeof envios, c.huella), 201);
    }
    const { rows } = await sql<{ texto: string; asunto: string }>`
      select asunto, texto from sucesos.comunicaciones_del_suceso where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toHaveLength(4);
    for (const { asunto, texto } of rows) {
      for (const dato of reservados) expect(`${asunto}\n${texto}`).not.toContain(dato);
    }
  });

  it("REQ-SUC-006: si un dato del suceso que va en el texto repite uno reservado, el envío se rechaza (422)", async () => {
    const usuario = concesionarioDe("emp-com-res-tren");
    // El número del tren se cargó con el nombre del conductor: el texto lo llevaría.
    const { id } = await alta(usuario, suceso({ tren: "Tren de Juan Pérez" }));
    const hr = await deTipo(usuario, id, "hecho_relevante");
    const r = await enviar(usuario, id, "hecho_relevante", hr.huella);
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("datos-reservados");
    const { rows } = await sql`select id from sucesos.comunicaciones_del_suceso where suceso_id = ${id}`.execute(
      entorno.db,
    );
    expect(rows).toEqual([]);
  });
});

describe("autorización por recurso", () => {
  it("REQ-SUC-006: un usuario de otra empresa recibe 404 al leer o enviar las comunicaciones de un suceso y no las ve en el listado", async () => {
    const duena = concesionarioDe("emp-com-alc");
    const otra = concesionarioDe("emp-com-alc-otra");
    const { id } = await alta(duena);
    const hr = await deTipo(duena, id, "hecho_relevante");

    expect((await pedir(otra, "GET", `/sucesos/${id}/comunicaciones`)).statusCode).toBe(404);
    const ajena = await enviar(otra, id, "hecho_relevante", hr.huella);
    expect(ajena.statusCode, ajena.body).toBe(404);

    const enviada = await ok(enviar(duena, id, "hecho_relevante", hr.huella), 201);
    const comunicacionId = enviada.envios[0].id;
    const leida = await pedir(otra, "GET", `/sucesos/comunicaciones/${comunicacionId}`);
    expect(leida.statusCode).toBe(404);
    expect(leida.body).not.toContain(id);
    const listado = await ok(pedir(otra, "GET", "/sucesos/comunicaciones"));
    expect(listado.comunicaciones.map((c: { sucesoId: string }) => c.sucesoId)).not.toContain(id);

    // Un subcontratista de la misma empresa en otro ramal tampoco la ve.
    const deOtroRamal = subcontratistaDe("emp-com-alc", ["c14"]);
    expect((await pedir(deOtroRamal, "GET", `/sucesos/comunicaciones/${comunicacionId}`)).statusCode).toBe(404);
    expect(
      (await ok(pedir(deOtroRamal, "GET", "/sucesos/comunicaciones"))).comunicaciones.map(
        (c: { sucesoId: string }) => c.sucesoId,
      ),
    ).not.toContain(id);

    // La dueña la ve en el listado; la CNRT lee pero no envía.
    const propio = await ok(pedir(duena, "GET", "/sucesos/comunicaciones"));
    expect(propio.comunicaciones.map((c: { id: string }) => c.id)).toContain(comunicacionId);
    expect((await pedir(CNRT, "GET", `/sucesos/${id}/comunicaciones`)).statusCode).toBe(200);
    const cnrt = await enviar(CNRT, id, "arrollamiento", hr.huella);
    expect(cnrt.statusCode, cnrt.body).toBe(403);
  });
});
