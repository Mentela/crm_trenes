// El envío de una comunicación lo registra el concesionario, y solo una evidencia del suceso con su huella prueba un
// envío retroactivo (T1-172; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028; contrato 24.3.1), contra PostgreSQL real
// (ADR 0006) y el almacén de prueba, con `fastify.inject`. Cada escenario usa su propia empresa.
import { randomBytes } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asociarConstancia, enviarComunicacion, type NuevaComunicacion } from "../aplicacion/comunicaciones.ts";
import { concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía: la hora del servidor y la del registro de cada envío.
const HOY = "2027-07-08T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

/** Conocido ayer a la mañana: su reloj de 24 h venció hoy a las 06:10, antes del registro. */
const AYER = { horaSuceso: "2027-07-07T06:00:00-03:00", horaConocimiento: "2027-07-07T06:10:00-03:00" };
const VENCE_AYER = iso("2027-07-08T06:10:00-03:00");
/** Conocido hoy a la mañana: su reloj vence mañana. */
const HOY_TEMPRANO = { horaSuceso: "2027-07-08T06:00:00-03:00", horaConocimiento: "2027-07-08T06:10:00-03:00" };

/** Un suceso en Belgrano C3 con un herido leve (hecho relevante). */
const suceso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  ...HOY_TEMPRANO,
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

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = async (usuario: Usuario, datos = suceso()) =>
  (await ok(pedir(usuario, "POST", "/sucesos", datos), 201)) as { id: string; numero: string };

const huellaDe = async (usuario: Usuario, id: string, tipo = "hecho_relevante") => {
  const { comunicaciones } = await ok(pedir(usuario, "GET", `/sucesos/${id}/comunicaciones`));
  const c = comunicaciones.find((x: { tipo: string }) => x.tipo === tipo);
  if (!c) throw new Error(`El suceso no lleva la comunicación ${tipo}`);
  return c.huella as string;
};

const FIRMA_PDF = new TextEncoder().encode("%PDF-1.7\n");

/** Una evidencia del suceso cargada con su huella (T1-29): el acuse del destinatario, en PDF. */
async function evidencia(usuario: Usuario, sucesoId: string): Promise<string> {
  const contenido = new Uint8Array(Buffer.concat([FIRMA_PDF, randomBytes(64)]));
  const cargada = await ok(
    pedir(usuario, "POST", `/sucesos/${sucesoId}/evidencias`, {
      archivo: { tipo: "application/pdf", contenido: Buffer.from(contenido).toString("base64") },
      capturadaEn: "2027-07-08T11:00:00-03:00",
      nombreDeArchivo: "acuse.pdf",
      descripcion: "Acuse de recibo del destinatario",
    }),
    201,
  );
  return cargada.id as string;
}

type Evidencias = { concedente?: string; cnrt?: string };

const enviar = (
  usuario: Usuario,
  id: string,
  huella: string,
  enviadaEn: string,
  evidencias: Evidencias = {},
  cambios: Record<string, unknown> = {},
) =>
  pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
    tipo: "hecho_relevante",
    huella,
    canal: "correo_electronico",
    enviadaEn,
    envios: [
      {
        destino: "concedente",
        destinatario: "mesa-de-entradas@concedente.gob.ar",
        ...(evidencias.concedente ? { evidenciaId: evidencias.concedente } : {}),
      },
      {
        destino: "cnrt",
        destinatario: "seguridad@cnrt.gob.ar",
        ...(evidencias.cnrt ? { evidenciaId: evidencias.cnrt } : {}),
      },
    ],
    ...cambios,
  });

const asociar = (usuario: Usuario, comunicacionId: string, evidenciaId: string) =>
  pedir(usuario, "POST", `/sucesos/comunicaciones/${comunicacionId}/constancias`, { evidenciaId });

const relojDe = async (usuario: Usuario, id: string) => {
  const { relojes } = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
  return relojes.find((r: { clave: string }) => r.clave === "hecho_relevante") as {
    vence: string;
    cumplidoEn: string | null;
  };
};

const estadoEnElTablero = async (usuario: Usuario, id: string) => {
  const { sucesos } = await ok(pedir(usuario, "GET", "/sucesos/tablero"));
  const s = sucesos.find((x: { id: string }) => x.id === id);
  return s?.relojes.find((r: { tipo: string }) => r.tipo === "hecho_relevante") as {
    estado: string;
    cumplidoEn: string | null;
  };
};

const cumplimientos = async (id: string) => {
  const { rows } = await sql<{ cumplido_en: Date; motivo: string; registrado_por: string }>`
    select cumplido_en, motivo, registrado_por from sucesos.cumplimientos_de_reloj
     where suceso_id = ${id} order by secuencia`.execute(entorno.db);
  return rows.map((r) => ({ cumplidoEn: r.cumplido_en.toISOString(), motivo: r.motivo, por: r.registrado_por }));
};

const filasDe = async (tabla: string, id: string) => {
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from ${sql.table(`sucesos.${tabla}`)} where suceso_id = ${id}`.execute(entorno.db);
  return rows[0]?.n ?? 0;
};

describe("solo el concesionario de la empresa del suceso", () => {
  it("REQ-SUC-006: un operador, un subcontratista o un usuario de otra empresa reciben 403 al registrar el envío o asociar la constancia, y no queda nada escrito ni auditado", async () => {
    const empresa = "emp-cdc-403";
    const duena = concesionarioDe(empresa);
    const { id } = await alta(duena);
    const huella = await huellaDe(duena, id);

    const ajenos: Usuario[] = [
      subcontratistaDe(empresa, ["c3"]),
      {
        id: "u-op-misma",
        nombre: "operador de la misma empresa",
        empresa,
        roles: ["operador"],
        alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
      },
      {
        id: "u-op-otra",
        nombre: "operador de otra empresa con el suceso en su alcance",
        empresa: "emp-cdc-403-operadora",
        roles: ["operador"],
        alcance: { empresas: [empresa, "emp-cdc-403-operadora"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
      },
      {
        id: "u-con-otra",
        nombre: "concesionario de otra empresa con el suceso en su alcance",
        empresa: "emp-cdc-403-otra",
        roles: ["concesionario"],
        alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
      },
    ];
    for (const usuario of ajenos) {
      // Lo ven: leer las comunicaciones del suceso les responde 200.
      expect((await pedir(usuario, "GET", `/sucesos/${id}/comunicaciones`)).statusCode, usuario.id).toBe(200);
      const r = await enviar(usuario, id, huella, "2027-07-08T11:55:00-03:00");
      expect(r.statusCode, `${usuario.id}: ${r.body}`).toBe(403);
    }
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);
    expect(await filasDe("cumplimientos_de_reloj", id)).toBe(0);
    expect((await relojDe(duena, id)).cumplidoEn).toBeNull();
    expect(await entorno.eventos("sucesos.comunicacion-enviada", "sucesoId", id)).toEqual([]);
    const { rows: auditados } = await sql<{ n: number }>`
      select count(*)::int as n from auditoria.registro
       where accion = 'enviar' and recurso like 'sucesos.comunicacion/%' and despues->>'sucesoId' = ${id}`.execute(
      entorno.db,
    );
    expect(auditados[0]?.n).toBe(0);

    // La constancia posterior pide lo mismo.
    const enviada = await ok(enviar(duena, id, huella, "2027-07-08T11:55:00-03:00"), 201);
    const acuse = await evidencia(duena, id);
    for (const usuario of ajenos) {
      const r = await asociar(usuario, enviada.envios[0].id, acuse);
      expect(r.statusCode, `${usuario.id}: ${r.body}`).toBe(403);
    }
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(0);
    expect(await entorno.auditados(`sucesos.comunicacion/${enviada.envios[0].id}`)).toEqual([
      { accion: "enviar", actor: `usuario:u-${empresa}` },
    ]);
  });
});

describe("solo el concesionario, sin otro rol", () => {
  it("REQ-SUC-006: un concesionario de la empresa del suceso que combina el rol con operador recibe 403 del caso de uso al registrar el envío y al asociar la constancia", async () => {
    const empresa = "emp-cdc-combinado";
    const duena = concesionarioDe(empresa);
    const { id } = await alta(duena);
    const huella = await huellaDe(duena, id);
    // Por HTTP lo rechaza antes el verificador de tokens (`rol-reservado-no-habilitado`); un usuario armado por otro
    // camino (el worker, una integración) llega directo al caso de uso, y la guarda propia también lo frena.
    const combinado: Usuario = {
      id: "u-con-op",
      nombre: "concesionario y operador",
      empresa,
      roles: ["concesionario", "operador"],
      alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
    };
    const envio: NuevaComunicacion = {
      tipo: "hecho_relevante",
      huella,
      canal: "correo_electronico",
      enviadaEn: "2027-07-08T11:55:00-03:00",
      envios: [
        { destino: "concedente", destinatario: "mesa-de-entradas@concedente.gob.ar" },
        { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar" },
      ],
    };
    await expect(enviarComunicacion(entorno.dependencias, combinado, id, envio)).rejects.toMatchObject({
      codigo: "prohibido",
      estado: 403,
    });
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);
    expect((await relojDe(duena, id)).cumplidoEn).toBeNull();

    const enviada = await ok(enviar(duena, id, huella, "2027-07-08T11:55:00-03:00"), 201);
    const acuse = await evidencia(duena, id);
    await expect(
      asociarConstancia(entorno.dependencias, combinado, enviada.envios[0].id, { evidenciaId: acuse }),
    ).rejects.toMatchObject({ codigo: "prohibido", estado: 403 });
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(0);
  });
});

describe("sin cumplimiento retroactivo sin prueba", () => {
  it("REQ-SUC-006: un envío retroactivo sin evidencia cumple el reloj a la hora del registro y, si ya había vencido, queda vencido", async () => {
    const usuario = concesionarioDe("emp-cdc-sin");
    const { id } = await alta(usuario, suceso(AYER));
    // Declarado ayer a la noche, dentro del plazo; registrado hoy al mediodía, con el plazo vencido.
    const enviadaEn = "2027-07-07T20:00:00-03:00";
    const enviada = await ok(enviar(usuario, id, await huellaDe(usuario, id), enviadaEn), 201);
    expect(enviada).toMatchObject({
      enviadaEn: iso(enviadaEn),
      retroactiva: true,
      vence: VENCE_AYER,
      cumplidoEn: iso(HOY),
      enPlazo: false,
    });
    // Lo declarado se guarda tal cual; el reloj se cumple cuando se registró.
    expect(enviada.envios.map((e: { enviadaEn: string }) => e.enviadaEn)).toEqual([iso(enviadaEn), iso(enviadaEn)]);
    expect(await relojDe(usuario, id)).toMatchObject({ vence: VENCE_AYER, cumplidoEn: iso(HOY) });
    expect(await estadoEnElTablero(usuario, id)).toMatchObject({ estado: "cumplido_tarde", cumplidoEn: iso(HOY) });
    expect(await cumplimientos(id)).toEqual([
      { cumplidoEn: iso(HOY), motivo: "envio_retroactivo_sin_constancia", por: "usuario:u-emp-cdc-sin" },
    ]);
    const [evento] = await entorno.eventos("sucesos.comunicacion-enviada", "sucesoId", id);
    expect(evento).toMatchObject({ enviadaEn: iso(enviadaEn), cumplidoEn: iso(HOY), enPlazo: false });

    // Con el plazo todavía abierto, cumple a la hora del registro y en plazo.
    const abierto = await alta(usuario);
    const enPlazo = await ok(
      enviar(usuario, abierto.id, await huellaDe(usuario, abierto.id), "2027-07-08T10:00:00-03:00"),
      201,
    );
    expect(enPlazo).toMatchObject({ retroactiva: true, cumplidoEn: iso(HOY), enPlazo: true });
  });

  it("REQ-SUC-006: el texto libre de constancia se guarda como nota pero no cambia el cumplimiento", async () => {
    const usuario = concesionarioDe("emp-cdc-texto");
    const { id } = await alta(usuario, suceso(AYER));
    const enviadaEn = "2027-07-07T20:00:00-03:00";
    const r = await pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
      tipo: "hecho_relevante",
      huella: await huellaDe(usuario, id),
      canal: "correo_electronico",
      enviadaEn,
      envios: [
        { destino: "concedente", destinatario: "mesa@concedente.gob.ar", constancia: "Recibido 07/07 20:05" },
        { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar", constancia: "EX-2027-00012345-APN-CNRT" },
      ],
    });
    const enviada = await ok(Promise.resolve(r), 201);
    expect(enviada).toMatchObject({ retroactiva: true, cumplidoEn: iso(HOY), enPlazo: false });
    expect(
      enviada.envios.map((e: { constancia: string; constancias: unknown[] }) => [e.constancia, e.constancias]),
    ).toEqual([
      ["Recibido 07/07 20:05", []],
      ["EX-2027-00012345-APN-CNRT", []],
    ]);
    expect((await relojDe(usuario, id)).cumplidoEn).toBe(iso(HOY));
  });

  // Revisión de la PR #384 (decisión delegada): reemplaza a «un envío retroactivo con la evidencia de cada destino
  // cumple el reloj a la hora del envío». Una evidencia subida hoy no prueba un envío de ayer: el reloj queda a validar.
  // Segunda revisión: solo si el registro ya no cumple el plazo; registrado dentro del plazo, cumple a esa hora.
  it("REQ-SUC-006: un envío retroactivo con la evidencia de cada destino, registrado con el plazo vencido, queda a validar, ni cumplido ni vencido, y se muestra aparte; registrado dentro del plazo, cumple a la hora del registro", async () => {
    const usuario = concesionarioDe("emp-cdc-con");
    const { id, numero } = await alta(usuario, suceso(AYER));
    const acuseConcedente = await evidencia(usuario, id);
    const acuseCnrt = await evidencia(usuario, id);
    const enviadaEn = "2027-07-07T20:00:00-03:00";
    const enviada = await ok(
      enviar(usuario, id, await huellaDe(usuario, id), enviadaEn, { concedente: acuseConcedente, cnrt: acuseCnrt }),
      201,
    );
    expect(enviada).toMatchObject({
      retroactiva: true,
      vence: VENCE_AYER,
      cumplidoEn: null,
      enPlazo: null,
      aValidarEn: iso(enviadaEn),
    });
    expect(
      enviada.envios.map((e: { destino: string; constancias: { evidenciaId: string; momento: string }[] }) => [
        e.destino,
        e.constancias.map((c) => [c.evidenciaId, c.momento]),
      ]),
    ).toEqual([
      ["concedente", [[acuseConcedente, "envio"]]],
      ["cnrt", [[acuseCnrt, "envio"]]],
    ]);
    // El reloj deja de correr con el cumplimiento comprobado (el registro); la hora declarada queda a validar.
    expect(await relojDe(usuario, id)).toMatchObject({ cumplidoEn: iso(HOY) });
    expect(await estadoEnElTablero(usuario, id)).toMatchObject({
      estado: "a_validar",
      cumplidoEn: null,
      aValidarEn: iso(enviadaEn),
      exposicion: null,
    });
    const situacion = await ok(
      pedir(usuario, "GET", `/sucesos/estado-de-situacion?linea=belgrano&corte=${encodeURIComponent(HOY)}`),
    );
    const delSuceso = situacion.sucesos.find((s: { numero: string }) => s.numero === numero);
    expect(delSuceso.relojes.find((r: { clave: string }) => r.clave === "hecho_relevante")).toMatchObject({
      estado: "a_validar",
      cumplidoEn: null,
      aValidarEn: iso(enviadaEn),
    });
    expect(situacion.resumen.relojes.a_validar).toBe(1);
    expect(await cumplimientos(id)).toEqual([
      { cumplidoEn: iso(HOY), motivo: "envio_retroactivo_a_validar", por: "usuario:u-emp-cdc-con" },
    ]);
    const [evento] = await entorno.eventos("sucesos.comunicacion-enviada", "sucesoId", id);
    expect(evento).toMatchObject({ cumplidoEn: null, enPlazo: null, aValidarEn: iso(enviadaEn) });

    // Con el plazo todavía abierto, el registro ya cumple (contrato 24.3.1): a su hora, en plazo y sin validar nada.
    const abierto = await alta(usuario);
    const acuse = await evidencia(usuario, abierto.id);
    const enPlazo = await ok(
      enviar(usuario, abierto.id, await huellaDe(usuario, abierto.id), "2027-07-08T10:00:00-03:00", {
        concedente: acuse,
        cnrt: acuse,
      }),
      201,
    );
    expect(enPlazo).toMatchObject({ retroactiva: true, cumplidoEn: iso(HOY), enPlazo: true, aValidarEn: null });
    expect(await cumplimientos(abierto.id)).toEqual([
      { cumplidoEn: iso(HOY), motivo: "envio", por: "usuario:u-emp-cdc-con" },
    ]);

    // Con la evidencia de un solo destino no alcanza: el Concedente y la CNRT (contrato 24.3.1).
    const otro = await alta(usuario, suceso(AYER));
    const solo = await ok(
      enviar(usuario, otro.id, await huellaDe(usuario, otro.id), enviadaEn, {
        cnrt: await evidencia(usuario, otro.id),
      }),
      201,
    );
    expect(solo).toMatchObject({ cumplidoEn: iso(HOY), enPlazo: false, aValidarEn: null });
  });

  // Revisión de la PR #384 (decisión delegada): reemplaza a «la evidencia asociada después mueve el cumplimiento a la
  // hora del envío y deja la auditoría y la fila del cambio». La constancia posterior deja el reloj a validar.
  it("REQ-SUC-006: la evidencia asociada después no mueve el cumplimiento: completa los destinos y deja el reloj a validar, con la auditoría y la fila del cambio", async () => {
    const usuario = concesionarioDe("emp-cdc-despues");
    const { id } = await alta(usuario, suceso(AYER));
    const enviadaEn = "2027-07-07T20:00:00-03:00";
    const enviada = await ok(enviar(usuario, id, await huellaDe(usuario, id), enviadaEn), 201);
    expect(enviada).toMatchObject({ cumplidoEn: iso(HOY), enPlazo: false, aValidarEn: null });
    const [concedente, cnrt] = enviada.envios as { id: string }[];
    if (!concedente || !cnrt) throw new Error("Faltan los envíos");

    // La del Concedente sola no cambia nada: falta la de la CNRT.
    const acuseConcedente = await evidencia(usuario, id);
    const primera = await ok(asociar(usuario, concedente.id, acuseConcedente), 201);
    expect(primera.comunicacion.constancias).toEqual([
      expect.objectContaining({ evidenciaId: acuseConcedente, momento: "posterior", asociadaEn: iso(HOY) }),
    ]);
    expect(primera.reloj).toEqual({
      vence: VENCE_AYER,
      cumplidoEn: iso(HOY),
      enPlazo: false,
      aValidarEn: null,
      movido: false,
    });
    // La misma evidencia otra vez, 409.
    expect((await asociar(usuario, concedente.id, acuseConcedente)).statusCode).toBe(409);

    const segunda = await ok(asociar(usuario, cnrt.id, await evidencia(usuario, id)), 201);
    expect(segunda.reloj).toEqual({
      vence: VENCE_AYER,
      cumplidoEn: null,
      enPlazo: null,
      aValidarEn: iso(enviadaEn),
      movido: false,
    });
    expect(await relojDe(usuario, id)).toMatchObject({ cumplidoEn: iso(HOY) });
    expect(await estadoEnElTablero(usuario, id)).toMatchObject({
      estado: "a_validar",
      cumplidoEn: null,
      aValidarEn: iso(enviadaEn),
    });

    // Otra constancia más no agrega otro cambio.
    const tercera = await ok(asociar(usuario, concedente.id, await evidencia(usuario, id)), 201);
    expect(tercera.reloj).toMatchObject({ aValidarEn: iso(enviadaEn), movido: false });

    // El cumplimiento comprobado no se borra: queda su fila, la del paso a validar y la auditoría del cambio.
    expect(await cumplimientos(id)).toEqual([
      { cumplidoEn: iso(HOY), motivo: "envio_retroactivo_sin_constancia", por: "usuario:u-emp-cdc-despues" },
      { cumplidoEn: iso(HOY), motivo: "constancia_asociada_a_validar", por: "usuario:u-emp-cdc-despues" },
    ]);
    const { rows } = await sql<{ accion: string; antes: unknown; despues: unknown }>`
      select accion, antes, despues from auditoria.registro
       where recurso like 'sucesos.reloj/%' and despues->>'sucesoId' = ${id} order by secuencia`.execute(entorno.db);
    expect(rows).toEqual([
      expect.objectContaining({
        accion: "a-validar",
        antes: expect.objectContaining({ cumplidoEn: iso(HOY), aValidarEn: null }),
        despues: expect.objectContaining({
          cumplidoEn: iso(HOY),
          aValidarEn: iso(enviadaEn),
          motivo: "constancia_asociada_a_validar",
        }),
      }),
    ]);
    expect(await entorno.auditados(`sucesos.comunicacion/${cnrt.id}`)).toEqual([
      { accion: "enviar", actor: "usuario:u-emp-cdc-despues" },
      { accion: "asociar-constancia", actor: "usuario:u-emp-cdc-despues" },
    ]);
    const eventos = await entorno.eventos("sucesos.constancia-de-comunicacion-asociada", "sucesoId", id);
    expect(eventos).toEqual([
      expect.objectContaining({
        comunicacionId: concedente.id,
        evidenciaId: acuseConcedente,
        cumplidoEn: iso(HOY),
        cumplimientoMovido: false,
        aValidarEn: null,
      }),
      expect.objectContaining({
        comunicacionId: cnrt.id,
        cumplidoEn: null,
        enPlazo: null,
        cumplimientoMovido: false,
        aValidarEn: iso(enviadaEn),
      }),
      expect.objectContaining({ comunicacionId: concedente.id, aValidarEn: iso(enviadaEn) }),
    ]);
    // Se lee con la comunicación.
    const leida = await ok(pedir(usuario, "GET", `/sucesos/comunicaciones/${cnrt.id}`));
    expect(leida.constancias).toHaveLength(1);
  });

  it("REQ-SUC-006: registrado justo al vencimiento (inclusivo), el envío retroactivo con constancia cumple en plazo a la hora del registro, y la constancia asociada después no lo deja a validar", async () => {
    const usuario = concesionarioDe("emp-cdc-limite");
    // Conocido ayer al mediodía: el reloj de 24 h vence hoy a las 12:00, la hora exacta del registro.
    const alLimite = { horaSuceso: "2027-07-07T11:50:00-03:00", horaConocimiento: "2027-07-07T12:00:00-03:00" };
    const enviadaEn = "2027-07-07T20:00:00-03:00";
    const { id } = await alta(usuario, suceso(alLimite));
    const acuse = await evidencia(usuario, id);
    const enviada = await ok(
      enviar(usuario, id, await huellaDe(usuario, id), enviadaEn, { concedente: acuse, cnrt: acuse }),
      201,
    );
    expect(enviada).toMatchObject({
      retroactiva: true,
      vence: iso(HOY),
      cumplidoEn: iso(HOY),
      enPlazo: true,
      aValidarEn: null,
    });
    expect(await cumplimientos(id)).toEqual([
      { cumplidoEn: iso(HOY), motivo: "envio", por: "usuario:u-emp-cdc-limite" },
    ]);
    expect(await estadoEnElTablero(usuario, id)).toMatchObject({ estado: "cumplido", cumplidoEn: iso(HOY) });

    // Sin constancia al registrarlo, la que llega después tampoco lo pasa a validar: ya está cumplido en plazo.
    const otro = await alta(usuario, suceso(alLimite));
    const sinConstancia = await ok(enviar(usuario, otro.id, await huellaDe(usuario, otro.id), enviadaEn), 201);
    expect(sinConstancia).toMatchObject({ cumplidoEn: iso(HOY), enPlazo: true, aValidarEn: null });
    const acuseDespues = await evidencia(usuario, otro.id);
    for (const envio of sinConstancia.envios as { id: string }[]) {
      const asociada = await ok(asociar(usuario, envio.id, acuseDespues), 201);
      expect(asociada.reloj).toEqual({
        vence: iso(HOY),
        cumplidoEn: iso(HOY),
        enPlazo: true,
        aValidarEn: null,
        movido: false,
      });
    }
    expect(await cumplimientos(otro.id)).toEqual([
      { cumplidoEn: iso(HOY), motivo: "envio_retroactivo_sin_constancia", por: "usuario:u-emp-cdc-limite" },
    ]);
  });

  it("REQ-SUC-006: GET /sucesos/:id trae la hora declarada a validar del reloj del hecho relevante, y no en los demás", async () => {
    const usuario = concesionarioDe("emp-cdc-detalle");
    const { id } = await alta(usuario, suceso(AYER));
    const acuse = await evidencia(usuario, id);
    const enviadaEn = "2027-07-07T20:00:00-03:00";
    await ok(enviar(usuario, id, await huellaDe(usuario, id), enviadaEn, { concedente: acuse, cnrt: acuse }), 201);
    const { relojes } = await ok(pedir(usuario, "GET", `/sucesos/${id}`));
    // El cumplimiento comprobado (el registro) y aparte la hora declarada, a validar (contrato 24.3.1).
    expect(relojes.find((r: { clave: string }) => r.clave === "hecho_relevante")).toMatchObject({
      vence: VENCE_AYER,
      cumplidoEn: iso(HOY),
      aValidarEn: iso(enviadaEn),
    });
    const otros = relojes.filter((r: { clave: string }) => r.clave !== "hecho_relevante");
    expect(otros.length).toBeGreaterThan(0);
    for (const r of otros) expect(r).not.toHaveProperty("aValidarEn");
  });

  it("REQ-SUC-006: la evidencia de otro suceso da 422, en el envío y después", async () => {
    const usuario = concesionarioDe("emp-cdc-ajena");
    const { id } = await alta(usuario, suceso(AYER));
    const otro = await alta(usuario, suceso(AYER));
    const ajena = await evidencia(usuario, otro.id);
    const ajenaDeOtraEmpresa = await evidencia(
      concesionarioDe("emp-cdc-ajena-otra"),
      (await alta(concesionarioDe("emp-cdc-ajena-otra"))).id,
    );
    const huella = await huellaDe(usuario, id);
    const enviadaEn = "2027-07-07T20:00:00-03:00";

    for (const evidenciaId of [ajena, ajenaDeOtraEmpresa, "evi_00000000-0000-4000-8000-000000000000"]) {
      const r = await enviar(usuario, id, huella, enviadaEn, { concedente: evidenciaId, cnrt: evidenciaId });
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().errores).toEqual(
        expect.arrayContaining([expect.objectContaining({ campo: "envios.concedente.evidenciaId" })]),
      );
    }
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);

    const enviada = await ok(enviar(usuario, id, huella, enviadaEn), 201);
    for (const evidenciaId of [ajena, ajenaDeOtraEmpresa]) {
      const r = await asociar(usuario, enviada.envios[0].id, evidenciaId);
      expect(r.statusCode, r.body).toBe(422);
      // El 422 no dice de qué suceso es la evidencia.
      expect(r.body).not.toContain(otro.id);
    }
    expect(await filasDe("constancias_de_comunicacion", id)).toBe(0);
    expect((await relojDe(usuario, id)).cumplidoEn).toBe(iso(HOY));
  });

  it("REQ-SUC-006: dentro del margen de 15 minutos el envío no es retroactivo y cumple a su hora", async () => {
    const usuario = concesionarioDe("emp-cdc-margen");
    const { id } = await alta(usuario);
    const enviadaEn = "2027-07-08T11:46:00-03:00";
    const enviada = await ok(enviar(usuario, id, await huellaDe(usuario, id), enviadaEn), 201);
    expect(enviada).toMatchObject({ retroactiva: false, cumplidoEn: iso(enviadaEn), enPlazo: true });
    expect(await cumplimientos(id)).toEqual([
      { cumplidoEn: iso(enviadaEn), motivo: "envio", por: "usuario:u-emp-cdc-margen" },
    ]);
  });

  it("REQ-SUC-006: un envío posterior a la hora del servidor más el margen da 422", async () => {
    const usuario = concesionarioDe("emp-cdc-futuro");
    const { id } = await alta(usuario);
    const huella = await huellaDe(usuario, id);
    const r = await enviar(usuario, id, huella, "2027-07-08T12:16:00-03:00");
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().errores).toEqual([expect.objectContaining({ campo: "enviadaEn" })]);
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);
    // Dentro del margen, sí (diferencia de relojes).
    await ok(enviar(usuario, id, huella, "2027-07-08T12:10:00-03:00"), 201);
  });
});

describe("hora con zona", () => {
  it("REQ-SUC-006: enviadaEn sin zona horaria da 422 con un mensaje que la pide", async () => {
    const usuario = concesionarioDe("emp-cdc-zona");
    const { id } = await alta(usuario);
    const huella = await huellaDe(usuario, id);
    for (const sinZona of ["2027-07-08T11:55:00", "2027-07-08 11:55", "2027-07-08"]) {
      const r = await enviar(usuario, id, huella, sinZona);
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json().errores).toEqual([{ campo: "enviadaEn", mensaje: expect.stringMatching(/zona horaria/) }]);
    }
    expect(await filasDe("comunicaciones_del_suceso", id)).toBe(0);
    await ok(enviar(usuario, id, huella, "2027-07-08T14:55:00Z"), 201);
  });
});

describe("datos reservados por campo", () => {
  it("REQ-SUC-028: un legajo numérico igual a un número de la norma citada no bloquea el informe a pasajeros", async () => {
    const usuario = concesionarioDe("emp-cdc-legajo");
    // «2014» está en la norma y en el texto del informe (Acuerdo Marco SOFSE–BCyL 2014); como subcadena, 422 siempre.
    const { id } = await alta(usuario, suceso({ conductor: { nombre: "Ramiro Sosa", legajo: "2014" } }));
    await ok(
      pedir(usuario, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
        convenio: "acuerdo-marco-sofse-2014",
        tren: "Tren de pasajeros 101",
      }),
      201,
    );
    const r = await pedir(usuario, "POST", `/sucesos/${id}/comunicaciones`, {
      tipo: "informe_pasajeros",
      huella: await huellaDe(usuario, id, "informe_pasajeros"),
      canal: "correo_electronico",
      enviadaEn: "2027-07-08T11:55:00-03:00",
      envios: [
        { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar" },
        { destino: "operador_pasajeros", destinatario: "seguridad@sofse.gob.ar" },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
  });

  it("REQ-SUC-026: un legajo numérico que está dentro del número del suceso no bloquea; un dato reservado real sí (422)", async () => {
    const usuario = concesionarioDe("emp-cdc-numero");
    // El número es BEL-2027-NNNN: «2027» como subcadena daba 422 permanente.
    const { id, numero } = await alta(usuario, suceso({ conductor: { nombre: "Ramiro Sosa", legajo: "2027" } }));
    expect(numero).toContain("2027");
    await ok(enviar(usuario, id, await huellaDe(usuario, id), "2027-07-08T11:55:00-03:00"), 201);

    // El tren se cargó con el legajo del conductor: el texto lo llevaría.
    const real = await alta(
      usuario,
      suceso({ conductor: { nombre: "Ramiro Sosa", legajo: "L-7788" }, tren: "Tren L-7788" }),
    );
    const r = await enviar(usuario, real.id, await huellaDe(usuario, real.id), "2027-07-08T11:55:00-03:00");
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("datos-reservados");
    expect(await filasDe("comunicaciones_del_suceso", real.id)).toBe(0);
  });
});
