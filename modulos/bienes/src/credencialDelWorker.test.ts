// Las tareas programadas del módulo, con la credencial con la que corren en producción (ADR 0018, opción B; ADR 0011;
// T1-304): el worker atiende como crm_worker, miembro de crm_app con `inherit true, set false`, no como crm_app ni como
// la dueña de la base. Cada test arma la tarea con su fábrica de `src/worker.ts`, llama a su `manejar({ db })` con una
// conexión abierta con `base.urlWorker` y comprueba con la credencial dueña (la única que lee `eventos.outbox`) lo que
// la tarea escribe en `bienes`, audita y, si corresponde, publica, todo en la misma transacción (mismo `xmin`;
// REQ-PLA-004, ADR 0003). Un privilegio que falte en `bienes`, `auditoria` o `eventos` solo se ve con esta conexión.
// El almacén es el MinIO real de `@crm/archivos/pruebas` (ADR 0006).
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { crearDb, crearPool, type Kysely, sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACTOR_DE_LA_CONCILIACION_DE_FOTOS } from "./aplicacion/conciliacionDeFotos.ts";
import { ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA } from "./aplicacion/conciliacionDePdfsDelActa.ts";
import { ACTOR_DEL_INFORME_CONJUNTO } from "./aplicacion/informeConjunto.ts";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  USUARIOS,
} from "./entorno.test-utils.ts";
import {
  CONCILIAR_FOTOS,
  CONCILIAR_PDFS_DEL_ACTA,
  crearTareaDeConciliarFotos,
  crearTareaDeConciliarPdfsDelActa,
  crearTareasDeBienes,
  RELOJ_DEL_INFORME_CONJUNTO,
  type TareaDeBienes,
} from "./worker.ts";

const INICIO = "2027-03-12T12:00:00-03:00";
/** Dos horas después del inicio: pasada la antigüedad mínima de las dos conciliaciones. */
const DESPUES = relojFijo(new Date(new Date(INICIO).getTime() + 2 * 60 * 60 * 1000));

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
const delReal = (): AlmacenS3 => (real as NonNullable<typeof real>).almacen;
let poolWorker: ReturnType<typeof crearPool>;
/** La conexión del worker: como `apps/worker`, un Kysely sin tipos de tablas sobre `DATABASE_URL_WORKER`. */
let dbWorker: Kysely<object>;
let inventarioId: string;

/** Cómo responde la subida de la API: `real`; `caida`, sin llegar al almacén; `cortada`, llega pero no responde. */
let subida: "real" | "caida" | "cortada" = "real";

const almacenDeLaApi: Almacen = {
  prepararBucket: () => delReal().prepararBucket(),
  async subir(entrada) {
    if (subida === "caida") throw new Error("El S3 no responde");
    const guardado = await delReal().subir(entrada);
    if (subida === "cortada") throw new Error("Se cortó la conexión");
    return guardado;
  },
  leer: (referencia) => delReal().leer(referencia),
  urlFirmada: (referencia) => delReal().urlFirmada(referencia),
};

async function pedir(usuario: Usuario, url: string, cuerpo: object) {
  return entorno.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    payload: cuerpo,
  });
}

async function crear(url: string, cuerpo: object, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json<{ id: string }>();
}

/** Con `subida` en `modo` mientras dura `trabajo`. */
async function conSubida<T>(modo: typeof subida, trabajo: () => Promise<T>) {
  subida = modo;
  try {
    return await trabajo();
  } finally {
    subida = "real";
  }
}

const correr = (tarea: TareaDeBienes) =>
  tarea.manejar({ trabajoId: `t1-304-${tarea.nombre}`, db: dbWorker, senal: new AbortController().signal });

/** Hasta dónde llegan el outbox y la auditoría, leídos con la credencial dueña. */
async function marcas() {
  const { rows } = await entorno.base.pool.query<{ seq: string; secuencia: string }>(
    `select (select coalesce(max(seq), 0) from eventos.outbox)::text as seq,
            (select coalesce(max(secuencia), 0) from auditoria.registro)::text as secuencia`,
  );
  const [fila] = rows;
  if (!fila) throw new Error("sin marcas");
  return fila;
}

/** Lo que entró al outbox y a la auditoría desde `antes`, con su transacción (`xmin`), leído con la dueña. */
async function nuevosDesde(antes: Awaited<ReturnType<typeof marcas>>) {
  const eventos = await entorno.base.pool.query<{ xmin: string; tipo: string; datos: Record<string, unknown> }>(
    "select xmin::text as xmin, tipo, datos from eventos.outbox where seq > $1 order by seq",
    [antes.seq],
  );
  const auditoria = await entorno.base.pool.query<{ xmin: string; recurso: string; actor: string; accion: string }>(
    "select xmin::text as xmin, recurso, actor, accion from auditoria.registro where secuencia > $1 order by secuencia",
    [antes.secuencia],
  );
  return { eventos: eventos.rows, auditoria: auditoria.rows };
}

/** La transacción (`xmin`) de la fila `id` de `bienes.<tabla>`, leída con la dueña. */
async function transaccionDe(tabla: string, id: string) {
  const { rows } = await entorno.base.pool.query<{ xmin: string }>(
    `select xmin::text as xmin from bienes.${tabla} where id = $1`,
    [id],
  );
  return rows[0]?.xmin;
}

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno(INICIO, { almacen: almacenDeLaApi });
  poolWorker = crearPool({ url: entorno.base.urlWorker, max: 2 });
  dbWorker = crearDb<object>(poolWorker);

  // Belgrano: informe conjunto cerrado e inventario inicial congelado, para el acta y sus comunicaciones (REQ-BIE-006).
  // El reloj y las fotos van en Urquiza, cuyo informe sigue abierto.
  const bien = await crear("/bienes/inventario", {
    clase: "transferido",
    linea: "belgrano",
    tipo: "estacion",
    descripcion: "Estación del km 20",
    ramal: "c3",
    km: 20,
    estado: "bueno",
  });
  await crear("/bienes/relevamientos", {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Bueno",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  await crear(
    "/bienes/informes-conjuntos",
    { linea: "belgrano", motivo: "Cierre del informe inicial de Belgrano (contrato 6.1)" },
    USUARIOS.reservado,
  );
  const inventario = await congelarPorHttp(entorno, {
    linea: "belgrano",
    fechaDelActa: "2027-03-10",
    referenciaDelActa: "Acta de TdP Belgrano N.º 1",
  });
  inventarioId = inventario.id;
  // El acta firmada, que las comunicaciones de la huella necesitan.
  await crear(`/bienes/inventarios-iniciales/${inventarioId}/acta`, {
    archivo: {
      tipo: "application/pdf",
      contenido: Buffer.from("%PDF-1.7\nActa de TdP Belgrano N.º 1, firmada\n%%EOF\n").toString("base64"),
    },
    constancias: [
      { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10" },
      { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
      { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
    ],
  });
});

afterAll(async () => {
  await poolWorker?.end();
  await entorno?.cerrar();
  await real?.detener();
});

describe("la conexión de las tareas del worker", () => {
  it("REQ-PLA-004: las tareas corren como crm_worker, no como crm_app ni como la dueña de la base", async () => {
    const { rows } = await sql<{ usuario: string; sesion: string }>`
      select current_user as usuario, session_user as sesion`.execute(dbWorker);
    expect(rows[0]).toEqual({ usuario: ROLES.worker, sesion: ROLES.worker });
    // Miembro de crm_app sin SET (ADR 0018): hereda su DML pero no puede asumirlo.
    await expect(sql`set role crm_app`.execute(dbWorker)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("las tareas del worker, como crm_worker", () => {
  it("REQ-PLA-004, REQ-BIE-003: la tarea del reloj del informe conjunto escribe el aviso, lo audita y publica en una sola transacción", async () => {
    // Firma del contrato: 15 de enero de 2027. El 20 de abril está dentro de los 30 días previos al día 120.
    await crear("/bienes/inventario", {
      clase: "transferido",
      linea: "urquiza",
      tipo: "estacion",
      descripcion: "Estación del km 10",
      ramal: "u1",
      km: 10,
    });
    const [tarea] = crearTareasDeBienes({
      firmaDelContrato: "2027-01-15",
      reloj: relojFijo("2027-04-20T09:00:00-03:00"),
    });
    expect(tarea?.nombre).toBe(RELOJ_DEL_INFORME_CONJUNTO);
    if (!tarea) throw new Error("falta la tarea del reloj");
    const antes = await marcas();

    await correr(tarea);

    const aviso = await entorno.dbAdmin
      .selectFrom("bienes.avisos_informe_conjunto")
      .select(["id", "empresa_id", "linea", "estado", "sin_relevar"])
      .executeTakeFirstOrThrow();
    // Belgrano tiene el informe cerrado: solo avisa Urquiza.
    expect(aviso).toMatchObject({
      empresa_id: "concesionaria",
      linea: "urquiza",
      estado: "por_vencer",
      sin_relevar: 1,
    });
    const transaccion = await transaccionDe("avisos_informe_conjunto", aviso.id);
    const { eventos, auditoria } = await nuevosDesde(antes);
    expect(eventos).toEqual([
      expect.objectContaining({
        xmin: transaccion,
        tipo: "bienes.informe-conjunto-avisado",
        datos: expect.objectContaining({ empresaId: "concesionaria", linea: "urquiza", estado: "por_vencer" }),
      }),
    ]);
    expect(auditoria).toEqual([
      {
        xmin: transaccion,
        recurso: `bienes.aviso-informe-conjunto/${aviso.id}`,
        actor: ACTOR_DEL_INFORME_CONJUNTO,
        accion: "avisar",
      },
    ]);
  });

  it("REQ-PLA-004, REQ-BIE-005: la tarea de conciliar las fotos guarda la foto pendiente, la audita y publica en una sola transacción", async () => {
    const bien = await crear("/bienes/inventario", {
      clase: "transferido",
      linea: "urquiza",
      tipo: "estacion",
      descripcion: "Estación del km 12",
      ramal: "u1",
      km: 12,
    });
    const observacion = await crear("/bienes/observaciones", {
      bienId: bien.id,
      texto: "El andén tiene el borde desprendido en 40 m",
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
      fotos: [],
    });
    // La subida llega al almacén pero la respuesta no vuelve: la foto queda `pendiente` (T1-135).
    const cortada = await conSubida("cortada", () =>
      pedir(USUARIOS.concesionario, `/bienes/observaciones/${observacion.id}/fotos`, {
        fotos: [
          {
            tipo: "image/jpeg",
            contenido: Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from("foto del worker")]).toString("base64"),
            nombre: "foto-del-worker.jpg",
            autor: "Ana Pérez (concesionario)",
            capturadaEn: "2027-03-09T10:30:00-03:00",
          },
        ],
      }),
    );
    expect(cortada.statusCode, cortada.body).toBe(502);
    const pendiente = await entorno.dbAdmin
      .selectFrom("bienes.fotos_de_observacion")
      .select(["id", "archivo_clave"])
      .where("observacion_id", "=", observacion.id)
      .where("estado", "=", "pendiente")
      .executeTakeFirstOrThrow();
    const tarea = crearTareaDeConciliarFotos({ almacen: delReal(), reloj: DESPUES });
    expect(tarea.nombre).toBe(CONCILIAR_FOTOS);
    const antes = await marcas();

    await correr(tarea);

    const foto = await entorno.dbAdmin
      .selectFrom("bienes.fotos_de_observacion")
      .select(["estado", "archivo_version"])
      .where("id", "=", pendiente.id)
      .executeTakeFirstOrThrow();
    const encontrado = await delReal().consultar(String(pendiente.archivo_clave));
    expect(foto).toEqual({ estado: "guardada", archivo_version: encontrado?.version });
    const transaccion = await transaccionDe("fotos_de_observacion", pendiente.id);
    const { eventos, auditoria } = await nuevosDesde(antes);
    expect(eventos).toEqual([
      expect.objectContaining({
        xmin: transaccion,
        tipo: "bienes.observacion-ampliada",
        datos: expect.objectContaining({ observacionId: observacion.id, autor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS }),
      }),
    ]);
    expect(auditoria).toEqual([
      {
        xmin: transaccion,
        recurso: `bienes.observacion/${observacion.id}`,
        actor: ACTOR_DE_LA_CONCILIACION_DE_FOTOS,
        accion: "guardar-fotos",
      },
    ]);
  });

  it("REQ-PLA-004, REQ-BIE-006: la tarea de conciliar los PDF del acta marca la intención huérfana o fallida, la audita y publica su evento en la misma transacción", async () => {
    const comunicar = (modo: "caida" | "cortada", texto: string) =>
      conSubida(modo, () =>
        pedir(USUARIOS.concesionario, `/bienes/inventarios-iniciales/${inventarioId}/comunicaciones`, {
          medio: "carta_documento",
          destinatarios: ["cnrt"],
          fechaDeEnvio: "2027-03-12",
          constanciaDeEnvio: {
            tipo: "application/pdf",
            contenido: Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`).toString("base64"),
          },
        }),
      );
    // `cortada`: el PDF llegó y nada lo nombra (huérfano); `caida`: no llegó (fallida).
    for (const [modo, texto] of [
      ["cortada", "constancia huérfana"],
      ["caida", "constancia que no llegó"],
    ] as const) {
      const respuesta = await comunicar(modo, texto);
      expect(respuesta.statusCode, respuesta.body).toBe(502);
    }
    const pendientes = await entorno.dbAdmin
      .selectFrom("bienes.intenciones_de_pdf_del_acta")
      .select(["id", "archivo_clave"])
      .where("estado", "=", "pendiente")
      .orderBy("registrada_en")
      .orderBy("id")
      .execute();
    expect(pendientes).toHaveLength(2);
    const tarea = crearTareaDeConciliarPdfsDelActa({ almacen: delReal(), reloj: DESPUES });
    expect(tarea.nombre).toBe(CONCILIAR_PDFS_DEL_ACTA);
    const antes = await marcas();

    await correr(tarea);

    const estados = await entorno.dbAdmin
      .selectFrom("bienes.intenciones_de_pdf_del_acta")
      .select(["id", "estado"])
      .where(
        "id",
        "in",
        pendientes.map((p) => p.id),
      )
      .execute();
    const huerfana = pendientes.find((p) => estados.find((e) => e.id === p.id)?.estado === "huerfana");
    const fallida = pendientes.find((p) => estados.find((e) => e.id === p.id)?.estado === "fallida");
    expect(huerfana, JSON.stringify(estados)).toBeDefined();
    expect(fallida, JSON.stringify(estados)).toBeDefined();
    const { eventos, auditoria } = await nuevosDesde(antes);
    for (const [intencion, accion, estado] of [
      [huerfana, "marcar-pdf-huerfano", "huerfana"],
      [fallida, "marcar-pdf-fallido", "fallida"],
    ] as const) {
      const id = intencion?.id ?? "";
      expect(eventos).toContainEqual({
        xmin: await transaccionDe("intenciones_de_pdf_del_acta", id),
        tipo: "bienes.pdf-del-acta-conciliado",
        datos: expect.objectContaining({
          intencionId: id,
          inventarioId,
          empresaId: "concesionaria",
          linea: "belgrano",
          tipo: "constancia-de-envio",
          estadoAnterior: "pendiente",
          estado,
          autor: ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
        }),
      });
      expect(auditoria).toContainEqual({
        xmin: await transaccionDe("intenciones_de_pdf_del_acta", id),
        recurso: `bienes.pdf-del-acta/${id}`,
        actor: ACTOR_DE_LA_CONCILIACION_DE_PDFS_DEL_ACTA,
        accion,
      });
    }
    expect(eventos).toHaveLength(2);
    expect(auditoria).toHaveLength(2);
  });
});
