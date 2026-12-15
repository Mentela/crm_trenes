// Remediación de los pasivos a cargo del concesionario (REQ-AMB-008): plan con responsable, fecha comprometida y
// estado; cierre solo con evidencia; alerta de la fecha comprometida vencida (tarea programada) y listado de pasivos
// abiertos por línea con fecha de corte. Contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con `fastify.inject`.
// Cada escenario usa su propia empresa para no depender de lo que cargan los demás.
import { createHash } from "node:crypto";
import { crearDb, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif, pngMinimo } from "../pruebas.test-utils.ts";
import { crearTareasDeAmbiente, REMEDIACION_VENCIDA } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: después de la TdP (1/3/2027) y de las detecciones de los escenarios. */
const HOY = "2027-05-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const DETECTADOS = "/ambiente/pasivos-detectados";
const REMEDIACIONES = "/ambiente/remediaciones";
const ABIERTOS = `${REMEDIACIONES}/pasivos-abiertos`;

const concesionarioDe = (empresa: string): Usuario => ({
  id: `u-${empresa}`,
  nombre: empresa,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Foto del cierre con su EXIF: fecha de captura posterior a la detección y posición. */
const fotoDelCierre = (fechaHora = "2027:05:08 10:30:00") => {
  const contenido = jpegConExif({
    fechaHora,
    desfase: "-03:00",
    posicion: { lat: -26.75, lon: -65.2 },
    relleno: ++semilla,
  });
  return { bytes: contenido, cuerpo: { tipo: "image/jpeg", contenido: enBase64(contenido) } };
};

const pdf = () => new TextEncoder().encode(`%PDF-1.4\n% informe ${++semilla}\n%%EOF\n`);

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

/** Un pasivo detectado y, si se pide, clasificado (por omisión, a cargo del concesionario). */
async function pasivo(
  usuario: Usuario,
  cambios: Record<string, unknown> = {},
  clasificacion: string | null = "generado_por_obras_o_servicios",
) {
  const detectado = await crear(usuario, DETECTADOS, {
    linea: "belgrano",
    ramal: "c3",
    kmInicio: 2.1,
    kmFin: 2.3,
    tipo: "derrame",
    descripcion: "Derrame de gasoil en el obrador",
    detectadoEn: "2027-03-15T10:00:00-03:00",
    ...cambios,
  });
  if (clasificacion === null) return detectado;
  return crear(
    usuario,
    `${DETECTADOS}/${detectado.id}/clasificacion`,
    { clasificacion, fundamento: "Lo generó la obra del obrador", version: detectado.version },
    200,
  );
}

const nuevoPlan = (pasivoDetectadoId: string, cambios: Record<string, unknown> = {}) => ({
  pasivoDetectadoId,
  responsable: "Jefatura de Medio Ambiente",
  acciones: "Retiro del suelo contaminado y disposición final como residuo peligroso",
  fechaComprometida: "2027-06-30",
  ...cambios,
});

const planificar = (usuario: Usuario, pasivoDetectadoId: string, cambios: Record<string, unknown> = {}) =>
  crear(usuario, REMEDIACIONES, nuevoPlan(pasivoDetectadoId, cambios));

async function eventos(tipo: string, remediacionId: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>'remediacionId' = ${remediacionId}
     order by seq`.execute(entorno.dbDuena);
  return rows.map((r) => r.datos);
}

async function auditados(id: string) {
  const { rows } = await sql<{ accion: string; actor: string; antes: unknown; despues: Record<string, unknown> }>`
    select accion, actor, antes, despues from auditoria.registro
     where recurso = ${`ambiente.remediacion/${id}`} order by secuencia`.execute(entorno.dbDuena);
  return rows;
}

/** Corre la tarea programada como el worker: un Kysely sin tipos de tablas sobre el mismo pool, a la hora dada. */
async function correrAlerta(ahora: string) {
  const tarea = crearTareasDeAmbiente({ concesion: CONCESION, reloj: relojFijo(ahora) }).find(
    (t) => t.nombre === REMEDIACION_VENCIDA,
  );
  if (!tarea) throw new Error(`falta la tarea ${REMEDIACION_VENCIDA}`);
  const db = crearDb<object>(entorno.base.pool);
  await tarea.manejar({ trabajoId: "prueba", db, senal: new AbortController().signal });
}

describe("plan de remediación", () => {
  it("REQ-AMB-008: un pasivo a cargo del concesionario tiene responsable, plan con fecha comprometida y estado", async () => {
    const usuario = concesionarioDe("plan-sa");
    const detectado = await pasivo(usuario);
    const respuesta = await pedir(usuario, "POST", REMEDIACIONES, nuevoPlan(detectado.id, { empresaId: "otra" }));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const plan = respuesta.json();
    expect(respuesta.headers.location).toBe(`${REMEDIACIONES}/${plan.id}`);
    expect(plan).toMatchObject({
      id: expect.stringMatching(/^rem_/),
      empresaId: "plan-sa",
      linea: "belgrano",
      ramal: "c3",
      pasivoDetectadoId: detectado.id,
      pasivo: { kmInicio: 2.1, kmFin: 2.3, tipo: "derrame", clasificacion: "generado_por_obras_o_servicios" },
      responsable: "Jefatura de Medio Ambiente",
      fechaComprometida: "2027-06-30",
      requiereInforme: false,
      estado: "planificada",
      vencida: false,
      remediadoEl: null,
      evidencias: [],
      conservarHasta: "2087-02-28",
      version: 1,
    });
    expect((await pedir(usuario, "GET", `${REMEDIACIONES}/${plan.id}`)).json()).toEqual(plan);

    const [auditado] = await auditados(plan.id);
    expect(auditado).toMatchObject({ accion: "crear", actor: "usuario:u-plan-sa" });
    // El responsable puede ser una persona: no viaja en el evento.
    expect(await eventos("ambiente.remediacion-de-pasivo-planificada", plan.id)).toEqual([
      {
        remediacionId: plan.id,
        pasivoDetectadoId: detectado.id,
        empresaId: "plan-sa",
        linea: "belgrano",
        ramal: "c3",
        fechaComprometida: "2027-06-30",
        requiereInforme: false,
        estado: "planificada",
        conservarHasta: "2087-02-28",
      },
    ]);
  });

  it("REQ-AMB-008: solo un pasivo a cargo del concesionario tiene plan, y uno solo", async () => {
    const usuario = concesionarioDe("solo-a-cargo-sa");
    const sinClasificar = await pasivo(usuario, {}, null);
    const preexistente = await pasivo(usuario, {}, "preexistente_no_conocido");
    for (const ajeno of [sinClasificar, preexistente]) {
      const respuesta = await pedir(usuario, "POST", REMEDIACIONES, nuevoPlan(ajeno.id));
      expect(respuesta.statusCode).toBe(422);
      expect(respuesta.json()).toMatchObject({
        codigo: "pasivo-no-a-cargo",
        errores: [{ campo: "pasivoDetectadoId" }],
      });
    }
    const aCargo = await pasivo(usuario);
    await planificar(usuario, aCargo.id);
    const repetido = await pedir(usuario, "POST", REMEDIACIONES, nuevoPlan(aCargo.id));
    expect(repetido.statusCode).toBe(409);
    expect(repetido.json()).toMatchObject({ codigo: "remediacion-existente" });
  });

  it("REQ-AMB-008: sin responsable o con una fecha comprometida anterior a la detección o posterior a la reversión no hay plan", async () => {
    const usuario = concesionarioDe("plan-invalido-sa");
    const detectado = await pasivo(usuario);
    const respuesta = await pedir(
      usuario,
      "POST",
      REMEDIACIONES,
      nuevoPlan(detectado.id, { responsable: " ", fechaComprometida: "2027-03-14" }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({
      codigo: "remediacion-invalida",
      errores: [{ campo: "responsable" }, { campo: "fechaComprometida" }],
    });
    const despues = await pedir(
      usuario,
      "POST",
      REMEDIACIONES,
      nuevoPlan(detectado.id, { fechaComprometida: "2077-03-01" }),
    );
    expect(despues.statusCode).toBe(422);
    const sinFecha = await pedir(usuario, "POST", REMEDIACIONES, { pasivoDetectadoId: detectado.id, responsable: "X" });
    expect(sinFecha.statusCode).toBe(400);
  });

  it("REQ-AMB-008: el plan se edita con su versión y el estado avanza a «en curso», pero no a «remediada» sin el cierre", async () => {
    const usuario = concesionarioDe("edicion-sa");
    const plan = await planificar(usuario, (await pasivo(usuario)).id);
    const editado = await pedir(usuario, "PATCH", `${REMEDIACIONES}/${plan.id}`, {
      version: 1,
      estado: "en_curso",
      fechaComprometida: "2027-07-15",
      requiereInforme: true,
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({
      estado: "en_curso",
      fechaComprometida: "2027-07-15",
      requiereInforme: true,
      version: 2,
    });
    const [, actualizado] = await auditados(plan.id);
    expect(actualizado).toMatchObject({
      accion: "modificar",
      antes: { estado: "planificada", fechaComprometida: "2027-06-30" },
      despues: { estado: "en_curso", fechaComprometida: "2027-07-15" },
    });
    expect(await eventos("ambiente.remediacion-de-pasivo-actualizada", plan.id)).toEqual([
      expect.objectContaining({ cambios: ["fechaComprometida", "requiereInforme", "estado"], version: 2 }),
    ]);

    const remediada = await pedir(usuario, "PATCH", `${REMEDIACIONES}/${plan.id}`, {
      version: 2,
      estado: "remediada",
    });
    expect(remediada.statusCode).toBe(400);
    const vieja = await pedir(usuario, "PATCH", `${REMEDIACIONES}/${plan.id}`, { version: 1, acciones: "Otra" });
    expect(vieja.statusCode).toBe(409);
    const sinCambios = await pedir(usuario, "PATCH", `${REMEDIACIONES}/${plan.id}`, {
      version: 2,
      responsable: " Jefatura de Medio Ambiente ",
    });
    expect(sinCambios.json()).toMatchObject({ version: 2 });
  });

  it("REQ-AMB-008: un pasivo con plan no se reclasifica fuera de «a cargo del concesionario»", async () => {
    const usuario = concesionarioDe("reclasifica-sa");
    const detectado = await pasivo(usuario);
    await planificar(usuario, detectado.id);
    const respuesta = await pedir(usuario, "POST", `${DETECTADOS}/${detectado.id}/clasificacion`, {
      clasificacion: "preexistente_no_conocido",
      fundamento: "Era anterior",
      version: detectado.version,
    });
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ errores: [{ campo: "clasificacion" }] });
  });
});

describe("cierre con evidencia", () => {
  it("REQ-AMB-008: no pasa a «remediado» sin fotos, con una foto anterior a la detección ni sin el informe que pide el plan", async () => {
    const usuario = concesionarioDe("cierre-invalido-sa");
    const plan = await planificar(usuario, (await pasivo(usuario)).id, { requiereInforme: true });
    const cerrar = (cuerpo: Record<string, unknown>) =>
      pedir(usuario, "POST", `${REMEDIACIONES}/${plan.id}/cierre`, {
        version: 1,
        remediadoEl: "2027-05-08",
        ...cuerpo,
      });

    const sinFotos = await cerrar({ fotos: [] });
    expect(sinFotos.statusCode).toBe(422);
    expect(sinFotos.json()).toMatchObject({
      codigo: "remediacion-invalida",
      errores: [{ campo: "fotos" }, { campo: "documentos" }],
    });
    const anterior = await cerrar({
      fotos: [fotoDelCierre("2027:03:01 10:00:00").cuerpo],
      documentos: [{ clase: "informe", tipo: "application/pdf", contenido: enBase64(pdf()) }],
    });
    expect(anterior.statusCode).toBe(422);
    expect(anterior.json()).toMatchObject({ errores: [{ campo: "fotos[0].tomadaEn" }] });
    const sinCaptura = await cerrar({
      fotos: [{ tipo: "image/png", contenido: enBase64(pngMinimo(++semilla)) }],
      documentos: [{ clase: "analisis", tipo: "application/pdf", contenido: enBase64(pdf()) }],
    });
    expect(sinCaptura.statusCode).toBe(422);

    const sigue = (await pedir(usuario, "GET", `${REMEDIACIONES}/${plan.id}`)).json();
    expect(sigue).toMatchObject({ estado: "planificada", evidencias: [], version: 1 });
  });

  it("REQ-AMB-008: con fotos con huella y el informe pasa a «remediado», auditado y publicado, y ya no cambia", async () => {
    const usuario = concesionarioDe("cierre-sa");
    const detectado = await pasivo(usuario);
    const plan = await planificar(usuario, detectado.id, { requiereInforme: true });
    const foto = fotoDelCierre();
    const informe = pdf();
    const respuesta = await pedir(usuario, "POST", `${REMEDIACIONES}/${plan.id}/cierre`, {
      version: 1,
      remediadoEl: "2027-05-08",
      observaciones: "Suelo retirado y analizado",
      fotos: [foto.cuerpo],
      documentos: [
        { clase: "analisis", descripcion: "Análisis de suelo", tipo: "application/pdf", contenido: enBase64(informe) },
      ],
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const cerrada = respuesta.json();
    expect(cerrada).toMatchObject({
      estado: "remediada",
      vencida: false,
      remediadoEl: "2027-05-08",
      observacionesDelCierre: "Suelo retirado y analizado",
      cerradoPor: "usuario:u-cierre-sa",
      cerradoEn: new Date(HOY).toISOString(),
      version: 2,
      evidencias: [
        {
          id: expect.stringMatching(/^evr_/),
          clase: "foto",
          huella: sha256(foto.bytes),
          clave: expect.stringMatching(new RegExp(`^ambiente/remediaciones/${plan.id}/evr_.*\\.jpg$`)),
          tomadaEn: new Date("2027-05-08T10:30:00-03:00").toISOString(),
          posicion: { lat: expect.closeTo(-26.75, 5), lon: expect.closeTo(-65.2, 5) },
          origenFecha: "archivo",
          origenPosicion: "archivo",
        },
        {
          clase: "analisis",
          descripcion: "Análisis de suelo",
          huella: sha256(informe),
          tipo: "application/pdf",
          tamano: informe.length,
          tomadaEn: null,
          posicion: null,
        },
      ],
    });
    // El archivo guardado es exactamente el que se subió.
    const guardado = await entorno.dependencias.almacen.leer({
      clave: cerrada.evidencias[0].clave,
      version: cerrada.evidencias[0].version,
    });
    expect(sha256(guardado.contenido)).toBe(sha256(foto.bytes));

    const auditado = (await auditados(plan.id)).at(-1);
    expect(auditado).toMatchObject({
      accion: "cerrar",
      antes: { estado: "planificada" },
      despues: { estado: "remediada", remediadoEl: "2027-05-08" },
    });
    expect(await eventos("ambiente.pasivo-remediado", plan.id)).toEqual([
      expect.objectContaining({
        estado: "remediada",
        remediadoEl: "2027-05-08",
        version: 2,
        evidencias: [
          {
            evidenciaId: cerrada.evidencias[0].id,
            clase: "foto",
            huella: sha256(foto.bytes),
            tomadaEn: cerrada.evidencias[0].tomadaEn,
          },
          { evidenciaId: cerrada.evidencias[1].id, clase: "analisis", huella: sha256(informe), tomadaEn: null },
        ],
      }),
    ]);

    const editar = await pedir(usuario, "PATCH", `${REMEDIACIONES}/${plan.id}`, { version: 2, acciones: "Otra" });
    expect(editar.statusCode).toBe(409);
    expect(editar.json()).toMatchObject({ codigo: "remediacion-cerrada" });
    const otraVez = await pedir(usuario, "POST", `${REMEDIACIONES}/${plan.id}/cierre`, {
      version: 2,
      remediadoEl: "2027-05-09",
      fotos: [fotoDelCierre().cuerpo],
    });
    expect(otraVez.statusCode).toBe(409);
    const vieja = await pedir(usuario, "POST", `${REMEDIACIONES}/${plan.id}/cierre`, {
      version: 1,
      remediadoEl: "2027-05-09",
      fotos: [fotoDelCierre().cuerpo],
    });
    expect(vieja.statusCode).toBe(409);
  });
});

describe("alerta de la fecha comprometida vencida", () => {
  it("REQ-AMB-008: una fecha comprometida vencida sin remediar genera una alerta, una sola vez por fecha", async () => {
    const usuario = concesionarioDe("alerta-sa");
    const vencida = await planificar(usuario, (await pasivo(usuario)).id, { fechaComprometida: "2027-05-05" });
    const alDia = await planificar(usuario, (await pasivo(usuario)).id, { fechaComprometida: "2027-05-10" });
    const remediada = await planificar(usuario, (await pasivo(usuario)).id, { fechaComprometida: "2027-05-08" });
    await crear(
      usuario,
      `${REMEDIACIONES}/${remediada.id}/cierre`,
      { version: 1, remediadoEl: "2027-05-08", fotos: [fotoDelCierre().cuerpo] },
      200,
    );

    expect((await pedir(usuario, "GET", `${REMEDIACIONES}/${vencida.id}`)).json()).toMatchObject({ vencida: true });
    const listado = (await pedir(usuario, "GET", `${REMEDIACIONES}?vencida=true`)).json();
    expect(listado.remediaciones.map((r: { id: string }) => r.id)).toEqual([vencida.id]);
    const noVencidas = (await pedir(usuario, "GET", `${REMEDIACIONES}?vencida=false`)).json();
    expect(noVencidas.remediaciones.map((r: { id: string }) => r.id).sort()).toEqual([alDia.id, remediada.id].sort());

    await correrAlerta(HOY);
    await correrAlerta(HOY);
    const alertas = await eventos("ambiente.remediacion-de-pasivo-vencida", vencida.id);
    expect(alertas).toEqual([
      {
        remediacionId: vencida.id,
        pasivoDetectadoId: vencida.pasivoDetectadoId,
        empresaId: "alerta-sa",
        linea: "belgrano",
        ramal: "c3",
        fechaComprometida: "2027-05-05",
      },
    ]);
    expect(await eventos("ambiente.remediacion-de-pasivo-vencida", alDia.id)).toEqual([]);
    expect(await eventos("ambiente.remediacion-de-pasivo-vencida", remediada.id)).toEqual([]);
    const { rows } = await sql<{ accion: string; actor: string }>`
      select r.accion, r.actor from auditoria.registro r
       where r.recurso like 'ambiente.aviso-remediacion/%' and r.despues->>'remediacionId' = ${vencida.id}`.execute(
      entorno.dbDuena,
    );
    expect(rows).toEqual([{ accion: "avisar", actor: "sistema:ambiente.remediacion-vencida" }]);

    // Al día siguiente vence también la del 10; una fecha comprometida nueva que vence vuelve a avisar.
    const reprogramada = await pedir(usuario, "PATCH", `${REMEDIACIONES}/${vencida.id}`, {
      version: 1,
      fechaComprometida: "2027-05-07",
    });
    expect(reprogramada.statusCode, reprogramada.body).toBe(200);
    await correrAlerta("2027-05-11T09:00:00-03:00");
    expect(
      (await eventos("ambiente.remediacion-de-pasivo-vencida", vencida.id)).map((a) => a.fechaComprometida),
    ).toEqual(["2027-05-05", "2027-05-07"]);
    expect((await eventos("ambiente.remediacion-de-pasivo-vencida", alDia.id)).map((a) => a.fechaComprometida)).toEqual(
      ["2027-05-10"],
    );
  });

  it("REQ-AMB-008: la tarea de la alerta corre cada hora en hora argentina", () => {
    const tarea = crearTareasDeAmbiente({ concesion: CONCESION }).find((t) => t.nombre === REMEDIACION_VENCIDA);
    expect(tarea).toMatchObject({ cron: "37 * * * *", zonaHoraria: "America/Argentina/Buenos_Aires" });
  });
});

describe("listado de pasivos abiertos a cargo del concesionario", () => {
  it("REQ-AMB-008: se emite por línea con fecha de corte: los detectados hasta el corte y no remediados a esa fecha", async () => {
    const usuario = concesionarioDe("abiertos-sa");
    const sinPlan = await pasivo(usuario, { kmInicio: 1, kmFin: 1.2 });
    const conPlan = await pasivo(usuario, { kmInicio: 3, kmFin: 3.5 });
    const planVencido = await planificar(usuario, conPlan.id, { fechaComprometida: "2027-04-30" });
    const remediado = await pasivo(usuario, { kmInicio: 4, kmFin: 4.1 });
    const planRemediado = await planificar(usuario, remediado.id);
    await crear(
      usuario,
      `${REMEDIACIONES}/${planRemediado.id}/cierre`,
      { version: 1, remediadoEl: "2027-05-10", fotos: [fotoDelCierre("2027:05:10 09:00:00").cuerpo] },
      200,
    );
    const posterior = await pasivo(usuario, { ramal: "c14", detectadoEn: "2027-04-20T10:00:00-03:00" });
    await pasivo(usuario, { linea: "urquiza", ramal: "u1" });
    await pasivo(usuario, { kmInicio: 6, kmFin: 6.1 }, "preexistente_no_conocido");
    await pasivo(usuario, { kmInicio: 7, kmFin: 7.1 }, null);

    const respuesta = await pedir(usuario, "GET", `${ABIERTOS}?linea=belgrano&corte=2027-05-09`);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const listado = respuesta.json();
    expect(listado).toMatchObject({ linea: "belgrano", corte: "2027-05-09", cantidad: 4 });
    // Por ramal (código) y km: c14 antes que c3.
    expect(listado.pasivos.map((p: { pasivoDetectadoId: string }) => p.pasivoDetectadoId)).toEqual([
      posterior.id,
      sinPlan.id,
      conPlan.id,
      remediado.id,
    ]);
    expect(listado.pasivos[1]).toMatchObject({ ramal: "c3", kmInicio: 1, remediacion: null });
    expect(listado.pasivos[2]).toMatchObject({
      remediacion: {
        id: planVencido.id,
        responsable: "Jefatura de Medio Ambiente",
        fechaComprometida: "2027-04-30",
        vencidaAlCorte: true,
        estadoActual: "planificada",
      },
    });
    // Remediado el 10: al corte del 9 seguía abierto.
    expect(listado.pasivos[3]).toMatchObject({ remediacion: { estadoActual: "remediada", vencidaAlCorte: false } });

    const hoy = (await pedir(usuario, "GET", `${ABIERTOS}?linea=belgrano`)).json();
    expect(hoy).toMatchObject({ corte: "2027-05-10", cantidad: 3 });
    // Remediado el 10: al corte de hoy ya no está abierto.
    expect(hoy.pasivos.map((p: { pasivoDetectadoId: string }) => p.pasivoDetectadoId)).toEqual([
      posterior.id,
      sinPlan.id,
      conPlan.id,
    ]);
    const antes = (await pedir(usuario, "GET", `${ABIERTOS}?linea=belgrano&corte=2027-04-01`)).json();
    expect(antes.pasivos.map((p: { pasivoDetectadoId: string }) => p.pasivoDetectadoId)).toEqual([
      sinPlan.id,
      conPlan.id,
      remediado.id,
    ]);

    const csv = await pedir(usuario, "GET", `${ABIERTOS}?linea=belgrano&corte=2027-05-09&formato=csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(csv.headers["content-disposition"]).toBe('attachment; filename="pasivos-abiertos-belgrano-2027-05-09.csv"');
    const filas = csv.body.trimEnd().split("\r\n");
    expect(filas).toHaveLength(5);
    expect(filas[0]).toMatch(/^corte,pasivo_detectado_id,linea,ramal/);
    expect(filas[2]).toMatch(new RegExp(`^2027-05-09,${sinPlan.id},belgrano,c3,.*,sin_plan$`));
  });

  it("REQ-AMB-008: la fecha de corte no es futura y la línea es obligatoria", async () => {
    const usuario = concesionarioDe("corte-sa");
    const futura = await pedir(usuario, "GET", `${ABIERTOS}?linea=belgrano&corte=2027-05-11`);
    expect(futura.statusCode).toBe(422);
    expect(futura.json()).toMatchObject({ errores: [{ campo: "corte" }] });
    expect((await pedir(usuario, "GET", ABIERTOS)).statusCode).toBe(400);
  });
});

describe("autorización por recurso (contrato 7.2.10.2)", () => {
  it("REQ-AMB-008: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar el pasivo o su plan", async () => {
    const detectado = await pasivo(USUARIOS.concesionario);
    const ajeno = await planificar(USUARIOS.concesionario, detectado.id);
    const propio = await planificar(
      USUARIOS.otraEmpresa,
      (await pasivo(USUARIOS.otraEmpresa, { linea: "urquiza", ramal: "u1" })).id,
    );

    const listado = (await pedir(USUARIOS.otraEmpresa, "GET", `${REMEDIACIONES}?limite=200`)).json();
    expect(listado.remediaciones.map((r: { id: string }) => r.id)).toContain(propio.id);
    expect(listado.remediaciones.every((r: { empresaId: string }) => r.empresaId === "operador-ejemplo")).toBe(true);
    const abiertos = (await pedir(USUARIOS.otraEmpresa, "GET", `${ABIERTOS}?linea=belgrano`)).json();
    expect(abiertos.pasivos).toEqual([]);

    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${REMEDIACIONES}/${ajeno.id}`)).statusCode).toBe(404);
    const editar = await pedir(USUARIOS.otraEmpresa, "PATCH", `${REMEDIACIONES}/${ajeno.id}`, {
      version: 1,
      responsable: "Intruso",
    });
    expect(editar.statusCode).toBe(404);
    const cerrar = await pedir(USUARIOS.otraEmpresa, "POST", `${REMEDIACIONES}/${ajeno.id}/cierre`, {
      version: 1,
      remediadoEl: "2027-05-08",
      fotos: [fotoDelCierre().cuerpo],
    });
    expect(cerrar.statusCode).toBe(404);
    // El pasivo ajeno tampoco existe para él: ni para leerlo ni para abrirle un plan.
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${DETECTADOS}/${detectado.id}`)).statusCode).toBe(404);
    const plan = await pedir(USUARIOS.otraEmpresa, "POST", REMEDIACIONES, nuevoPlan(detectado.id));
    expect(plan.statusCode).toBe(404);
    const inexistente = `${REMEDIACIONES}/rem_00000000-0000-0000-0000-000000000000`;
    expect((await pedir(USUARIOS.otraEmpresa, "GET", inexistente)).statusCode).toBe(404);

    expect((await pedir(USUARIOS.concesionario, "GET", `${REMEDIACIONES}/${ajeno.id}`)).json()).toMatchObject({
      responsable: "Jefatura de Medio Ambiente",
      estado: "planificada",
      version: 1,
    });
  });

  it("REQ-AMB-008: el plan es de la empresa del usuario: no abre el de un pasivo de otra empresa aunque lo vea", async () => {
    const delSubcontratista = await pasivo(USUARIOS.subcontratista);
    const respuesta = await pedir(USUARIOS.concesionario, "POST", REMEDIACIONES, nuevoPlan(delSubcontratista.id));
    expect(respuesta.statusCode).toBe(404);
    const propio = await planificar(USUARIOS.subcontratista, delSubcontratista.id);
    expect(propio).toMatchObject({ empresaId: "via-norte", ramal: "c3" });
  });

  it("REQ-AMB-008: mover el pasivo con su plan a un ramal fuera del alcance se rechaza; dentro del alcance, el plan lo sigue", async () => {
    const detectado = await pasivo(USUARIOS.subcontratista);
    const plan = await planificar(USUARIOS.subcontratista, detectado.id);
    const mover = await pedir(USUARIOS.subcontratista, "PATCH", `${DETECTADOS}/${detectado.id}`, {
      version: detectado.version,
      ramal: "c14",
    });
    expect(mover.statusCode).toBe(404);
    expect((await pedir(USUARIOS.subcontratista, "GET", `${REMEDIACIONES}/${plan.id}`)).json()).toMatchObject({
      ramal: "c3",
      version: 1,
    });

    const usuario = concesionarioDe("mueve-plan-sa");
    const suyo = await pasivo(usuario);
    const suPlan = await planificar(usuario, suyo.id);
    const movido = await pedir(usuario, "PATCH", `${DETECTADOS}/${suyo.id}`, { version: suyo.version, ramal: "c14" });
    expect(movido.statusCode, movido.body).toBe(200);
    expect((await pedir(usuario, "GET", `${REMEDIACIONES}/${suPlan.id}`)).json()).toMatchObject({
      empresaId: "mueve-plan-sa",
      ramal: "c14",
      version: 2,
    });
    expect(await eventos("ambiente.remediacion-de-pasivo-actualizada", suPlan.id)).toEqual([
      expect.objectContaining({ ramal: "c14", cambios: ["ramal"], version: 2 }),
    ]);
    const listado = (await pedir(usuario, "GET", `${REMEDIACIONES}?ramal=c14`)).json();
    expect(listado.remediaciones.map((r: { id: string }) => r.id)).toEqual([suPlan.id]);
  });

  it("REQ-AMB-008: la CNRT lee los planes pero no los escribe", async () => {
    const usuario = concesionarioDe("cnrt-lee-sa");
    const plan = await planificar(usuario, (await pasivo(usuario)).id);
    expect((await pedir(USUARIOS.cnrt, "GET", `${REMEDIACIONES}/${plan.id}`)).statusCode).toBe(200);
    const editar = await pedir(USUARIOS.cnrt, "PATCH", `${REMEDIACIONES}/${plan.id}`, { version: 1, acciones: "X" });
    expect(editar.statusCode).toBe(403);
  });
});
