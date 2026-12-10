// Incidentes ambientales a partir de los eventos de sucesos (REQ-AMB-010): el suscriptor abre un incidente vinculado al
// suceso (idempotente), con empresa, línea y ramal del evento; después se evalúa el impacto, se registran las medidas de
// contención con evidencia, el aviso del derrame a Seguridad del Trabajo con hora y constancia, y el cierre con evidencia
// o fundamento. Autorización por recurso (contrato 7.2.10.2). Contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con
// `fastify.inject`; el handler corre como lo corre el worker, en una transacción sobre un Kysely sin tipos de tablas.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import type { Evento } from "@crm/eventos";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearSuscriptoresDeAmbiente, INCIDENTES_DESDE_SUCESOS } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de la TdP (1/3/2027) y de los sucesos de los escenarios. */
const HOY = "2027-04-10T15:00:00-03:00";
const HORA_DEL_SUCESO = "2027-04-10T10:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const INCIDENTES = "/ambiente/incidentes";

const concesionarioDe = (empresa: string, alcance: Partial<Usuario["alcance"]> = {}): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION, ...alcance },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const foto = () => {
  const bytes = jpegConExif({ fechaHora: "2027:04:10 11:00:00", relleno: ++semilla });
  return { bytes, cuerpo: { tipo: "image/jpeg", descripcion: "Barrera colocada", contenido: enBase64(bytes) } };
};

const sinMarcas = { incendio: false, derrame: false, danoAmbiental: false };

/** La foto del suceso como la publica sucesos (`modulos/sucesos/SPEC.md`), con campos que ambiente no usa. */
const datosDelSuceso = (empresa: string, cambios: Record<string, unknown> = {}) => ({
  sucesoId: `suc_${empresa}`,
  numero: "BEL-2027-0007",
  empresaId: empresa,
  linea: "belgrano",
  ramal: "c3",
  km: 4.25,
  fueraDeLaConcesion: false,
  estado: "registrado",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: null,
  gravedad: "accidente_grave",
  registro: "accidentes",
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: HORA_DEL_SUCESO,
  conTerceros: false,
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  interrumpe: true,
  afectaViaPrincipal: true,
  marcas: { ...sinMarcas, derrame: true },
  datosFaltantes: [],
  motivosDeHechoRelevante: [],
  ...cambios,
});

const evento = (
  tipo: string,
  datos: Record<string, unknown>,
  opciones: { ocurrido?: string; version?: number } = {},
): Evento => ({
  id: nuevoId("evt"),
  tipo,
  version: opciones.version ?? 1,
  ocurrido: new Date(opciones.ocurrido ?? HORA_DEL_SUCESO),
  datos,
  reservados: [],
});

const registrado = (empresa: string, cambios: Record<string, unknown> = {}, opciones = {}) =>
  evento("sucesos.suceso-registrado", datosDelSuceso(empresa, cambios), opciones);

const actualizado = (empresa: string, cambios: Record<string, unknown> = {}, opciones = {}) =>
  evento("sucesos.suceso-actualizado", { ...datosDelSuceso(empresa, cambios), cambios: ["marcas"] }, opciones);

const suscriptor = () => {
  const encontrado = crearSuscriptoresDeAmbiente({ concesion: CONCESION }).find(
    (s) => s.nombre === INCIDENTES_DESDE_SUCESOS,
  );
  if (!encontrado) throw new Error(`falta el suscriptor ${INCIDENTES_DESDE_SUCESOS}`);
  return encontrado;
};

/** Corre el handler como el worker: en una transacción sobre un Kysely sin tipos de tablas, sobre el mismo pool. */
async function recibir(...eventos: Evento[]) {
  const db = crearDb<object>(entorno.base.pool);
  const s = suscriptor();
  for (const e of eventos) await db.transaction().execute((trx) => s.manejar(e, trx));
}

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function enviar(usuario: Usuario, url: string, cuerpo: Record<string, unknown>, estado = 200) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(estado);
  return respuesta.json();
}

/** El incidente del suceso de la empresa, leído por la API. */
async function incidenteDe(usuario: Usuario) {
  const respuesta = await pedir(usuario, "GET", `${INCIDENTES}?sucesoId=suc_${usuario.empresa}`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  const [resumen] = respuesta.json().incidentes;
  if (!resumen) return undefined;
  return (await pedir(usuario, "GET", `${INCIDENTES}/${resumen.id}`)).json();
}

async function eventos(tipo: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>'incidenteId' = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${`ambiente.incidente/${id}`} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

const evaluacion = (version: number) => ({
  version,
  magnitud: "media",
  componentes: ["suelo"],
  descripcion: "Gasoil en el balasto, unos 20 m²",
});

const medida = (version: number) => ({
  version,
  descripcion: "Barrera absorbente y retiro del balasto contaminado",
  responsable: "Cuadrilla de vía",
  aplicadaEl: "2027-04-10",
  evidencias: [foto().cuerpo],
});

const aviso = (version: number) => ({
  version,
  avisadoEn: "2027-04-10T10:20:00-03:00",
  destinatario: "Guardia de Seguridad del Trabajo",
  medio: "telefono",
  constancia: "Llamada registrada en el libro de guardia, folio 12",
});

describe("el suscriptor abre el incidente desde el evento del suceso", () => {
  it("REQ-AMB-010: un suceso con derrame abre un incidente vinculado, con empresa, línea y ramal del evento", async () => {
    const usuario = concesionarioDe("derrama-sa");
    await recibir(registrado("derrama-sa"));
    const incidente = await incidenteDe(usuario);
    expect(incidente).toMatchObject({
      id: expect.stringMatching(/^iam_/),
      empresaId: "derrama-sa",
      linea: "belgrano",
      ramal: "c3",
      km: 4.25,
      sucesoId: "suc_derrama-sa",
      sucesoNumero: "BEL-2027-0007",
      horaSuceso: "2027-04-10T13:00:00.000Z",
      origenes: ["derrame"],
      estado: "abierto",
      requiereAvisoASeguridad: true,
      avisoPendiente: true,
      evaluacion: null,
      cierre: null,
      medidas: [],
      avisoASeguridad: null,
      conservarHasta: "2087-02-28",
      version: 1,
    });
    expect(await eventos("ambiente.incidente-ambiental-abierto", incidente.id)).toEqual([
      expect.objectContaining({
        incidenteId: incidente.id,
        sucesoId: "suc_derrama-sa",
        empresaId: "derrama-sa",
        linea: "belgrano",
        ramal: "c3",
        origenes: ["derrame"],
        requiereAvisoASeguridad: true,
      }),
    ]);
    expect(await auditados(incidente.id)).toEqual([
      { accion: "crear", actor: "sistema:ambiente.incidentes-desde-sucesos" },
    ]);
  });

  it("REQ-AMB-010: es idempotente: el mismo evento dos veces, o el alta y sus cambios, dejan un solo incidente", async () => {
    const usuario = concesionarioDe("repite-sa");
    const alta = registrado("repite-sa", { categoria: "incendio_derrame", marcas: sinMarcas });
    await recibir(alta, alta, actualizado("repite-sa", { categoria: "incendio_derrame", marcas: sinMarcas }));
    const lista = (await pedir(usuario, "GET", INCIDENTES)).json();
    expect(lista.incidentes).toHaveLength(1);
    expect(lista.incidentes[0]).toMatchObject({ origenes: ["incendio_o_derrame"], version: 1 });
    expect(await eventos("ambiente.incidente-ambiental-abierto", lista.incidentes[0].id)).toHaveLength(1);
  });

  it("REQ-AMB-010: una actualización que marca el daño ambiental abre el incidente; otra que suma el derrame lo exige avisar", async () => {
    const usuario = concesionarioDe("cambia-sa");
    await recibir(registrado("cambia-sa", { marcas: sinMarcas }));
    expect(await incidenteDe(usuario)).toBeUndefined();

    await recibir(
      actualizado(
        "cambia-sa",
        { marcas: { ...sinMarcas, danoAmbiental: true } },
        { ocurrido: "2027-04-10T11:00:00-03:00" },
      ),
    );
    const abierto = await incidenteDe(usuario);
    expect(abierto).toMatchObject({ origenes: ["dano_ambiental"], requiereAvisoASeguridad: false, version: 1 });

    await recibir(
      actualizado(
        "cambia-sa",
        { ramal: "c14", km: 1.5, marcas: { ...sinMarcas, derrame: true } },
        { ocurrido: "2027-04-10T12:00:00-03:00" },
      ),
    );
    // Un evento más viejo que llega tarde no pisa la ubicación, y ningún origen se pierde.
    await recibir(actualizado("cambia-sa", { ramal: "c3", km: 9 }, { ocurrido: "2027-04-10T11:30:00-03:00" }));
    const cambiado = await incidenteDe(usuario);
    expect(cambiado).toMatchObject({
      id: abierto.id,
      ramal: "c14",
      km: 1.5,
      origenes: ["derrame", "dano_ambiental"],
      requiereAvisoASeguridad: true,
      version: 2,
    });
    expect(await eventos("ambiente.incidente-ambiental-actualizado", abierto.id)).toEqual([
      expect.objectContaining({ cambios: ["ramal", "km", "origenes"], version: 2, ramal: "c14" }),
    ]);
  });

  it("un suceso sin nada ambiental, o con otra versión del evento, no abre nada", async () => {
    const usuario = concesionarioDe("nada-sa");
    await recibir(
      registrado("nada-sa", { marcas: sinMarcas, categoria: "colision" }),
      registrado("nada-sa", {}, { version: 2 }),
    );
    expect(await incidenteDe(usuario)).toBeUndefined();
  });

  it("un evento ambiental con la forma rota falla para que la cola lo reintente y lo muestre", async () => {
    await expect(recibir(registrado("rota-sa", { empresaId: "" }))).rejects.toThrow(/empresaId/);
  });

  it("el suscriptor escucha el alta y los cambios del suceso, con un nombre del módulo", () => {
    expect(suscriptor().tipos).toEqual(["sucesos.suceso-registrado", "sucesos.suceso-actualizado"]);
    expect(INCIDENTES_DESDE_SUCESOS).toBe("ambiente.incidentes-desde-sucesos");
  });
});

describe("evaluación, contención, aviso y cierre", () => {
  it("REQ-AMB-010: un derrame se evalúa, se contiene con evidencia con huella, se avisa a Seguridad del Trabajo con hora y constancia, y se cierra", async () => {
    const usuario = concesionarioDe("ciclo-sa");
    await recibir(registrado("ciclo-sa"));
    const { id } = await incidenteDe(usuario);
    const url = `${INCIDENTES}/${id}`;

    const evaluado = await enviar(usuario, `${url}/evaluacion`, evaluacion(1));
    expect(evaluado.evaluacion).toMatchObject({
      magnitud: "media",
      componentes: ["suelo"],
      descripcion: "Gasoil en el balasto, unos 20 m²",
      evaluadoPor: "usuario:u-ciclo-sa",
    });

    // Sin el aviso del derrame no cierra.
    const contenido = medida(evaluado.version);
    const conMedida = await enviar(usuario, `${url}/medidas`, contenido);
    expect(conMedida.medidas).toEqual([
      expect.objectContaining({
        id: expect.stringMatching(/^mco_/),
        descripcion: contenido.descripcion,
        responsable: "Cuadrilla de vía",
        aplicadaEl: "2027-04-10",
        evidencias: [
          expect.objectContaining({
            huella: sha256(Buffer.from(contenido.evidencias[0]?.contenido ?? "", "base64")),
            tipo: "image/jpeg",
          }),
        ],
      }),
    ]);
    const sinAviso = await pedir(usuario, "POST", `${url}/cierre`, { version: conMedida.version });
    expect(sinAviso.statusCode).toBe(422);
    expect(sinAviso.json().errores).toEqual([expect.objectContaining({ campo: "avisoASeguridad" })]);

    const documento = new TextEncoder().encode("%PDF-1.4\n% constancia\n%%EOF\n");
    const avisado = await enviar(usuario, `${url}/aviso-a-seguridad`, {
      ...aviso(conMedida.version),
      documento: { tipo: "application/pdf", contenido: enBase64(documento) },
    });
    expect(avisado).toMatchObject({ avisoPendiente: false });
    expect(avisado.avisoASeguridad).toMatchObject({
      avisadoEn: "2027-04-10T13:20:00.000Z",
      destinatario: "Guardia de Seguridad del Trabajo",
      medio: "telefono",
      constancia: "Llamada registrada en el libro de guardia, folio 12",
      documento: expect.objectContaining({ huella: sha256(documento), tipo: "application/pdf" }),
      registradoPor: "usuario:u-ciclo-sa",
    });

    const cerrado = await enviar(usuario, `${url}/cierre`, { version: avisado.version });
    expect(cerrado).toMatchObject({
      estado: "cerrado",
      cierre: { cerradoPor: "usuario:u-ciclo-sa", fundamento: null },
    });

    expect((await eventos("ambiente.medida-de-contencion-registrada", id))[0]).toMatchObject({
      evidencias: [expect.objectContaining({ huella: conMedida.medidas[0].evidencias[0].huella })],
    });
    expect(await eventos("ambiente.derrame-avisado-a-seguridad-del-trabajo", id)).toEqual([
      expect.objectContaining({ avisadoEn: "2027-04-10T13:20:00.000Z", medio: "telefono" }),
    ]);
    expect(await eventos("ambiente.incidente-ambiental-cerrado", id)).toEqual([
      expect.objectContaining({ estado: "cerrado", conFundamento: false, medidas: 1 }),
    ]);
    expect((await auditados(id)).map((a) => a.accion)).toEqual([
      "crear",
      "evaluar",
      "registrar-medida",
      "registrar-aviso",
      "cerrar",
    ]);

    // Cerrado, no cambia.
    const tarde = await pedir(usuario, "POST", `${url}/evaluacion`, evaluacion(cerrado.version));
    expect(tarde.statusCode).toBe(409);
    expect(tarde.json().codigo).toBe("incidente-cerrado");
  });

  it("REQ-AMB-010: sin medidas solo se cierra con el fundamento de que no hacían falta, y nunca sin evaluar", async () => {
    const usuario = concesionarioDe("fundamenta-sa");
    await recibir(registrado("fundamenta-sa", { marcas: { ...sinMarcas, incendio: true } }));
    const { id, version } = await incidenteDe(usuario);
    const url = `${INCIDENTES}/${id}`;

    const sinEvaluar = await pedir(usuario, "POST", `${url}/cierre`, { version, fundamento: "Se apagó solo" });
    expect(sinEvaluar.statusCode).toBe(422);
    expect(sinEvaluar.json().errores).toEqual([expect.objectContaining({ campo: "evaluacion" })]);

    const evaluado = await enviar(usuario, `${url}/evaluacion`, { ...evaluacion(version), magnitud: "baja" });
    const sinFundamento = await pedir(usuario, "POST", `${url}/cierre`, { version: evaluado.version });
    expect(sinFundamento.statusCode).toBe(422);
    expect(sinFundamento.json().errores).toEqual([expect.objectContaining({ campo: "fundamento" })]);

    const cerrado = await enviar(usuario, `${url}/cierre`, {
      version: evaluado.version,
      fundamento: "Pastizal quemado sin afectar suelo ni agua: no hacía falta contener",
    });
    expect(cerrado.cierre).toMatchObject({
      fundamento: "Pastizal quemado sin afectar suelo ni agua: no hacía falta contener",
    });
    expect(await eventos("ambiente.incidente-ambiental-cerrado", id)).toEqual([
      expect.objectContaining({ conFundamento: true, medidas: 0 }),
    ]);
  });

  it("una medida sin evidencia, un aviso futuro o una versión vieja se rechazan", async () => {
    const usuario = concesionarioDe("rechaza-sa");
    await recibir(registrado("rechaza-sa"));
    const { id, version } = await incidenteDe(usuario);
    const url = `${INCIDENTES}/${id}`;

    const sinEvidencia = await pedir(usuario, "POST", `${url}/medidas`, { ...medida(version), evidencias: [] });
    expect(sinEvidencia.statusCode).toBe(422);
    expect(sinEvidencia.json().errores).toEqual([expect.objectContaining({ campo: "evidencias" })]);

    const futuro = await pedir(usuario, "POST", `${url}/aviso-a-seguridad`, {
      ...aviso(version),
      avisadoEn: "2027-04-10T16:00:00-03:00",
    });
    expect(futuro.statusCode).toBe(422);
    expect(futuro.json().errores).toEqual([expect.objectContaining({ campo: "avisadoEn" })]);

    const evaluado = await enviar(usuario, `${url}/evaluacion`, evaluacion(version));
    const vieja = await pedir(usuario, "POST", `${url}/evaluacion`, evaluacion(version));
    expect(vieja.statusCode).toBe(409);
    expect(vieja.json().codigo).toBe("conflicto");

    await enviar(usuario, `${url}/aviso-a-seguridad`, aviso(evaluado.version));
    const otro = await pedir(usuario, "POST", `${url}/aviso-a-seguridad`, aviso(evaluado.version + 1));
    expect(otro.statusCode).toBe(409);
    expect(otro.json().codigo).toBe("aviso-ya-registrado");
  });
});

describe("autorización por recurso", () => {
  it("REQ-AMB-010: un usuario de otra empresa no ve el incidente: ni en el listado ni por id, ni lo puede tocar", async () => {
    const duena = concesionarioDe("duena-sa");
    await recibir(registrado("duena-sa"));
    const { id, version } = await incidenteDe(duena);

    const otra = concesionarioDe("ajena-sa");
    const lista = (await pedir(otra, "GET", INCIDENTES)).json();
    // La otra empresa no tiene incidentes propios: el listado viene vacío.
    expect(lista.incidentes).toEqual([]);
    expect((await pedir(otra, "GET", `${INCIDENTES}/${id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "POST", `${INCIDENTES}/${id}/evaluacion`, evaluacion(version))).statusCode).toBe(404);
    expect((await pedir(otra, "POST", `${INCIDENTES}/${id}/cierre`, { version, fundamento: "x" })).statusCode).toBe(
      404,
    );
  });

  it("REQ-AMB-010: quien está restringido a otro ramal de la empresa tampoco lo ve", async () => {
    await recibir(registrado("ramales-sa"));
    const deOtroRamal = concesionarioDe("ramales-sa", { lineas: ["belgrano"], ramales: ["c14"] });
    const lista = (await pedir(deOtroRamal, "GET", INCIDENTES)).json();
    expect(lista.incidentes).toEqual([]);
    const delRamal = concesionarioDe("ramales-sa", { lineas: ["belgrano"], ramales: ["c3"] });
    const visibles = (await pedir(delRamal, "GET", INCIDENTES)).json().incidentes;
    expect(visibles).toHaveLength(1);
    expect((await pedir(deOtroRamal, "GET", `${INCIDENTES}/${visibles[0].id}`)).statusCode).toBe(404);
  });

  it("el listado filtra por estado, origen y aviso pendiente en la consulta", async () => {
    const usuario = concesionarioDe("filtra-sa");
    await recibir(registrado("filtra-sa"));
    const pendientes = (
      await pedir(usuario, "GET", `${INCIDENTES}?avisoPendiente=true&origen=derrame&estado=abierto`)
    ).json().incidentes;
    expect(pendientes).toHaveLength(1);
    expect((await pedir(usuario, "GET", `${INCIDENTES}?origen=incendio`)).json().incidentes).toEqual([]);
    expect((await pedir(usuario, "GET", `${INCIDENTES}?estado=cerrado`)).json().incidentes).toEqual([]);
  });
});
