// Trabajo `exportacion.completa` (REQ-PLA-011; técnico 9.2.6; ADR 0015 y 0016; T1-126) contra PostgreSQL y S3 reales
// (ADR 0006): lee con `crm_exportacion` y escribe el pedido y la auditoría con `crm_app`, por la capa de aplicación de
// `modulos/exportacion`. Acá se llama a `manejar` directo; la cola (suscriptor, política, vencimiento y reintentos)
// está en cola.test.ts.
import { createHash, randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import { crearDb, crearPool, descubrirFuentes, type Kysely, sql, verificarExportacion } from "@crm/db";
import { publicar, type TablasDeEventos } from "@crm/eventos";
import { EVENTOS_DE_SUCESOS, RESERVADOS_DE_SUCESOS } from "@crm/sucesos/contratos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ContextoDeTrabajo } from "../trabajos.ts";
import { RAIZ_DEL_MONOREPO } from "../worker.ts";
import {
  COLUMNAS_PERMITIDAS,
  CREDENCIALES_POR_ESQUEMA,
  crearTrabajoDeExportacionCompleta,
  type DependenciasDeExportacionCompleta,
  type ManifiestoDelPaquete,
  type ManifiestoDelPedido,
  MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO,
  MOTIVO_CARGA_FALLIDA,
  VENCIMIENTO_DEL_TRABAJO_SEGUNDOS,
} from "./exportacionCompleta.ts";
import {
  abrirPaquete,
  archivosDe,
  auditoriaDelPedido,
  carpetasTemporales,
  clavesDelPedido,
  type EntornoDeExportacion,
  filaDelPedido,
  leerCsv,
  leerTexto,
  logDePrueba,
  pedidoAprobado,
  pedidoFallido,
  pedidoListo,
  pedidoPendiente,
  pedidoRechazado,
  pedidoVencido,
  prepararEntornoDeExportacion,
} from "./pruebas.test-utils.ts";

let entorno: EntornoDeExportacion;

beforeAll(async () => {
  entorno = await prepararEntornoDeExportacion();
});

afterAll(() => entorno?.cerrar());

const DIA_MS = 24 * 60 * 60 * 1000;

function trabajo(cambios: Partial<DependenciasDeExportacionCompleta> = {}) {
  return crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: entorno.base.urlExportacion,
    almacen: entorno.almacen,
    vencimientoDias: 7,
    carpetaTemporal: entorno.temporales,
    ...cambios,
  });
}

/** El contexto que arma el worker, con la base de la aplicación (`crm_app`). */
function contexto(cambios: Partial<ContextoDeTrabajo> = {}) {
  const { log, lineas } = logDePrueba();
  const ctx: ContextoDeTrabajo = {
    trabajoId: randomUUID(),
    db: entorno.base.dbApp as unknown as Kysely<object>,
    log,
    senal: new AbortController().signal,
    intento: 1,
    ultimoIntento: false,
    apagando: () => false,
    ...cambios,
  };
  return { ctx, lineas };
}

async function correr(pedidoId: string, cambios: Partial<DependenciasDeExportacionCompleta> = {}) {
  const { ctx, lineas } = contexto();
  await trabajo(cambios).manejar({ pedidoId }, ctx);
  return lineas;
}

/** Una suscripción a webhooks con su secreto HMAC (ADR 0003). */
async function suscripcionConSecreto(): Promise<string> {
  const secreto = `secreto-hmac-${randomUUID()}`;
  await sql`insert into eventos.suscripciones (id, nombre, url, secreto, tipos)
            values (${randomUUID()}, 'CNRT', 'https://cnrt.example/webhook', ${secreto}, ${["sucesos.*"]})`.execute(
    entorno.base.db,
  );
  return secreto;
}

/** Un reclamo de la comunidad: `reclamante` y `contacto` son datos personales reservados (Ley 25.326). */
async function reclamoConDatosReservados(): Promise<string> {
  const reclamante = `Vecina ${randomUUID()}`;
  await sql`insert into ambiente.reclamos_comunidad
              (id, empresa_id, linea, ramal, km, recibido_el, reclamante, contacto, canal, descripcion, plazo_dias,
               responder_antes_del, conservar_hasta, registrado_por)
            values (${`rcl_${randomUUID()}`}, 'concesionaria', 'belgrano', 'c3', 12.5, '2027-03-02', ${reclamante},
                    'vecina@example.com', 'correo', 'Ruido de noche', 10, '2027-03-12', '2087-03-12', 'u-ana')`.execute(
    entorno.base.db,
  );
  return reclamante;
}

async function exportado(pedidoId: string) {
  const fila = await filaDelPedido(entorno.base, pedidoId);
  expect(fila.estado).toBe("listo");
  if (!fila.clave || !fila.version) throw new Error("el pedido listo no tiene clave ni versión");
  const carpeta = await abrirPaquete(entorno, fila.clave, fila.version);
  const manifiesto = JSON.parse(await leerTexto(carpeta, "manifiesto.json")) as ManifiestoDelPaquete;
  return { fila, carpeta, manifiesto };
}

/** El último registro de `auditoria.registro` del paquete. */
async function ultimoRegistroExportado(carpeta: string) {
  const [encabezado, ...filas] = leerCsv(await leerTexto(carpeta, "auditoria/registro.csv"));
  const ultima = filas.at(-1);
  if (!encabezado || !ultima) throw new Error("registro.csv vacío");
  const valor = (columna: string) => ultima[encabezado.indexOf(columna)];
  return { secuencia: Number(valor("secuencia")), huella: valor("huella") };
}

describe("exportación completa de punta a punta", () => {
  it("REQ-PLA-011: exporta todos los esquemas con los reservados, lo sube y deja el pedido listo y auditado", async () => {
    const reclamante = await reclamoConDatosReservados();
    const pedidoId = await pedidoAprobado(entorno.base);

    const antes = Date.now();
    await correr(pedidoId);

    const { fila, carpeta, manifiesto } = await exportado(pedidoId);
    expect(fila.intentos).toBe(1);
    expect(fila.clave).toBe(`exportaciones/pedidos/${pedidoId}/intento-1.tar`);
    // `venceEl` con el vencimiento del almacén de exportaciones (7 días en la prueba).
    expect(fila.vence_el?.getTime()).toBeGreaterThanOrEqual(antes + 7 * DIA_MS - 1000);
    expect(fila.vence_el?.getTime()).toBeLessThanOrEqual(Date.now() + 7 * DIA_MS);

    // Todos los esquemas del monorepo, con el manifiesto de cada uno y la huella de cada archivo.
    const esquemas = (await descubrirFuentes(RAIZ_DEL_MONOREPO)).map((f) => f.esquema);
    expect(manifiesto.esquemas.map((m) => m.esquema)).toEqual(esquemas);
    expect(manifiesto).toMatchObject({ pedidoId, incluyeReservados: true, pedidoPor: "u-ana", aprobadoPor: "u-beto" });
    expect(manifiesto.foto.snapshot).toMatch(/^\d+:\d+:/);
    const archivos = await archivosDe(carpeta);
    expect(archivos).toEqual(["manifiesto.json", ...manifiesto.archivos.map((a) => a.ruta)].sort());
    for (const { ruta, bytes, sha256 } of manifiesto.archivos) {
      const contenido = await leerTexto(carpeta, ruta);
      expect(createHash("sha256").update(contenido).digest("hex"), ruta).toBe(sha256);
      expect((await stat(path.join(carpeta, ruta))).size, ruta).toBe(bytes);
    }
    // El pedido guarda el mismo manifiesto, más la huella del tar subido.
    const delPedido = fila.manifiesto as ManifiestoDelPedido;
    expect(delPedido.cabeza).toEqual(manifiesto.cabeza);
    expect(delPedido.paquete.sha256).toMatch(/^[0-9a-f]{64}$/);

    // La tabla con datos reservados sale con ellos: el pedido los pidió.
    expect(await leerTexto(carpeta, "ambiente/reclamos_comunidad.csv")).toContain(reclamante);
    const deAmbiente = manifiesto.esquemas.find((m) => m.esquema === "ambiente");
    expect(deAmbiente?.incluyeReservados).toBe(true);
    // Tablas salteadas: siempre presentes, aunque vacías.
    for (const m of manifiesto.esquemas) expect(m.excluidos.tablasSinPermiso, m.esquema).toBeDefined();

    // La auditoría: el inicio con los reservados antes de la foto (ya está en el archivo) y la entrega.
    const acciones = await auditoriaDelPedido(entorno.base, pedidoId);
    expect(acciones.map((a) => a.accion)).toEqual(["cargar-para-exportar", "iniciar", "exportar", "entregar"]);
    expect(acciones[2]?.despues).toMatchObject({ pedidoId, incluyeReservados: true, intento: 1 });
    const registro = await leerTexto(carpeta, "auditoria/registro.csv");
    expect(registro).toContain(`exportacion.pedido/${pedidoId}`);
    expect(registro).toContain("exportar");
    expect(registro).not.toContain('"entregar"');

    // La carpeta temporal del intento ya no existe.
    expect(await carpetasTemporales(entorno)).toEqual([]);
  });

  it("REQ-PLA-011: un pedido sin los reservados no los exporta", async () => {
    const reclamante = await reclamoConDatosReservados();
    const pedidoId = await pedidoAprobado(entorno.base, { incluyeReservados: false });

    await correr(pedidoId);

    const { carpeta, manifiesto } = await exportado(pedidoId);
    expect(manifiesto.incluyeReservados).toBe(false);
    expect(await leerTexto(carpeta, "ambiente/reclamos_comunidad.csv")).not.toContain(reclamante);
    const deAmbiente = manifiesto.esquemas.find((m) => m.esquema === "ambiente");
    expect(deAmbiente?.excluidos.columnas).toContain("reclamos_comunidad.reclamante");
  });

  it("REQ-PLA-011: el secreto de una suscripción no aparece en ningún archivo y figura en excluidos.credenciales", async () => {
    const secreto = await suscripcionConSecreto();
    const pedidoId = await pedidoAprobado(entorno.base);

    await correr(pedidoId);

    const { carpeta, manifiesto } = await exportado(pedidoId);
    // La dirección sale solo hasta el puerto (T1-562): antes salía entera, con «/webhook».
    const suscripciones = await leerTexto(carpeta, "eventos/suscripciones.csv");
    expect(suscripciones).toContain("https://cnrt.example,");
    expect(suscripciones).not.toContain("/webhook");
    for (const archivo of await archivosDe(carpeta)) {
      expect(await leerTexto(carpeta, archivo), archivo).not.toContain(secreto);
    }
    const deEventos = manifiesto.esquemas.find((m) => m.esquema === "eventos");
    expect(deEventos?.excluidos.credenciales).toContain("suscripciones.secreto");
    expect(CREDENCIALES_POR_ESQUEMA.eventos).toEqual(["suscripciones.secreto"]);
  });

  it("REQ-PLA-011: la cabeza del manifiesto es el último registro exportado aunque otra conexión audite mientras corre", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    let escritas = 0;
    await correr(pedidoId, {
      observar: {
        // Con la foto ya abierta, otra conexión (la de la aplicación) sigue auditando.
        async alAbrirFoto() {
          for (let i = 0; i < 3; i++) {
            await auditar(entorno.base.db, { actor: "u-otro", accion: "editar", recurso: `prueba/${i}` });
            escritas++;
          }
        },
      },
    });

    expect(escritas).toBe(3);
    const { carpeta, manifiesto } = await exportado(pedidoId);
    const ultimo = await ultimoRegistroExportado(carpeta);
    expect(manifiesto.cabeza).toEqual(ultimo);
    // La base siguió: su cabeza ya está más adelante que la de la foto.
    const { rows } = await sql<{ secuencia: string }>`select secuencia from auditoria.cabeza`.execute(entorno.base.db);
    expect(Number(rows[0]?.secuencia)).toBeGreaterThanOrEqual(ultimo.secuencia + 3);
  });

  it("REQ-PLA-011: una tabla que crm_exportacion no puede leer no hace fallar y figura en excluidos.tablasSinPermiso", async () => {
    // Una tabla de otro dueño (el administrador de la base), creada después de migrar: sin lectura para la exportación.
    await sql`create table sucesos.ajena_t1_126 (id int primary key, dato text);
              insert into sucesos.ajena_t1_126 values (1, 'no-se-exporta')`.execute(entorno.base.db);
    try {
      const pedidoId = await pedidoAprobado(entorno.base);

      await correr(pedidoId);

      const { carpeta, manifiesto } = await exportado(pedidoId);
      const deSucesos = manifiesto.esquemas.find((m) => m.esquema === "sucesos");
      expect(deSucesos?.excluidos.tablasSinPermiso).toEqual([{ tabla: "ajena_t1_126", dueno: "crm" }]);
      expect(await archivosDe(carpeta)).not.toContain("sucesos/ajena_t1_126.csv");
    } finally {
      await sql`drop table sucesos.ajena_t1_126`.execute(entorno.base.db);
    }
  });
});

describe("lo que cada evento declara reservado (T1-480)", () => {
  type EventoDePrueba = { tipo: string; version: number; datos: Record<string, unknown>; reservados?: string[] };

  const publicarEvento = (evento: EventoDePrueba) =>
    entorno.base.db
      .transaction()
      .execute(async (trx) => (await publicar(trx as unknown as Kysely<TablasDeEventos>, evento)).id);

  /** El arrollamiento como lo publica sucesos (CCT LF art. 34), con un legajo que no se repite. */
  async function arrollamiento() {
    const legajo = `LEG-${randomUUID()}`;
    const datos = {
      sucesoId: `suc_${randomUUID()}`,
      linea: "belgrano",
      ramal: "c3",
      km: 12.5,
      horaSuceso: "2027-03-02T10:00:00.000Z",
      conductor: { legajo },
    };
    const id = await publicarEvento({
      ...EVENTOS_DE_SUCESOS.arrollamientoRegistrado,
      datos,
      reservados: [...RESERVADOS_DE_SUCESOS.arrollamientoRegistrado],
    });
    return { id, datos, legajo };
  }

  /** `datos` de cada evento en `eventos/outbox.csv`, por id, como texto. */
  async function datosExportados(carpeta: string) {
    const [encabezado = [], ...filas] = leerCsv(await leerTexto(carpeta, "eventos/outbox.csv"));
    const [id, datos] = [encabezado.indexOf("id"), encabezado.indexOf("datos")];
    return new Map(filas.map((fila) => [fila[id], fila[datos] ?? ""]));
  }

  async function archivosCon(carpeta: string, valor: string) {
    const con: string[] = [];
    for (const archivo of await archivosDe(carpeta)) {
      if ((await leerTexto(carpeta, archivo)).includes(valor)) con.push(archivo);
    }
    return con;
  }

  it("REQ-PLA-011: sin los reservados, el legajo de un arrollamiento no está en ningún archivo y se ve que había uno", async () => {
    const { id, datos, legajo } = await arrollamiento();
    const dni = `DNI-${randomUUID()}`;
    const deOtroModulo = await publicarEvento({
      tipo: "personal.entrevista-de-prueba",
      version: 1,
      datos: { testigos: [{ dni, orden: 1 }], lugar: "Retiro" },
      reservados: ["testigos.dni"],
    });
    const comun = { nota: "sin reservados", km: 3 };
    const sinReservados = await publicarEvento({ tipo: "red.prueba", version: 1, datos: comun });
    const pedidoId = await pedidoAprobado(entorno.base, { incluyeReservados: false });

    await correr(pedidoId);

    const { carpeta, manifiesto } = await exportado(pedidoId);
    expect(await archivosCon(carpeta, legajo)).toEqual([]);
    expect(await archivosCon(carpeta, dni)).toEqual([]);
    const exportados = await datosExportados(carpeta);
    expect(JSON.parse(exportados.get(id) ?? "")).toEqual({ ...datos, conductor: "[reservado]" });
    expect(JSON.parse(exportados.get(deOtroModulo) ?? "")).toEqual({
      testigos: [{ dni: "[reservado]", orden: 1 }],
      lugar: "Retiro",
    });
    expect(JSON.parse(exportados.get(sinReservados) ?? "")).toEqual(comun);

    // El manifiesto dice qué columnas se trataron, en eventos y en los demás esquemas (T1-469); las huellas son las de lo que sale.
    const tratadas = manifiesto.esquemas.filter((m) => m.columnasTratadas).map((m) => [m.esquema, m.columnasTratadas]);
    expect(tratadas).toEqual([
      ["eventos", ["outbox.datos"]],
      ["bienes", ["informes_conjuntos.contenido", "inventarios_iniciales.contenido"]],
      ["exportacion", ["pedidos.manifiesto"]],
      [
        "sucesos",
        [
          "informes_de_investigacion.causas",
          "simulacros_del_pre.acciones",
          "simulacros_del_pre.participantes",
          "sucesos.magnitud",
          "sucesos.no_aplica",
        ],
      ],
    ]);
    expect(await verificarExportacion(path.join(carpeta, "eventos"))).toEqual({
      valida: true,
      alterados: [],
      faltantes: [],
    });
    const outbox = manifiesto.archivos.find((a) => a.ruta === "eventos/outbox.csv");
    const contenido = await leerTexto(carpeta, "eventos/outbox.csv");
    expect(outbox?.sha256).toBe(createHash("sha256").update(contenido).digest("hex"));
  });

  it("REQ-PLA-011: con los reservados, el arrollamiento sale completo y el manifiesto no nombra columnas tratadas", async () => {
    const { id, datos, legajo } = await arrollamiento();
    const pedidoId = await pedidoAprobado(entorno.base);

    await correr(pedidoId);

    const { carpeta, manifiesto } = await exportado(pedidoId);
    expect(await archivosCon(carpeta, legajo)).toEqual(["eventos/outbox.csv"]);
    expect(JSON.parse((await datosExportados(carpeta)).get(id) ?? "")).toEqual(datos);
    expect(manifiesto.esquemas.filter((m) => m.columnasTratadas)).toEqual([]);
  });

  it("REQ-PLA-011: con una ruta que el evento no trae o una forma inesperada, el pedido termina y sale «[reservado]» entero", async () => {
    // `publicar` no deja guardar un evento así: se inserta directo en la base.
    const valor = `LEG-${randomUUID()}`;
    const filas = [
      { id: `evt_${randomUUID()}`, datos: { conductor: { legajo: valor } }, reservados: ["conductor.dni"] },
      { id: `evt_${randomUUID()}`, datos: { conductor: { legajo: valor } }, reservados: ["conductor legajo"] },
      { id: `evt_${randomUUID()}`, datos: { conductor: { legajo: valor } }, reservados: [null] },
      { id: `evt_${randomUUID()}`, datos: [{ conductor: valor }], reservados: ["conductor"] },
    ];
    for (const { id, datos, reservados } of filas) {
      await sql`insert into eventos.outbox (id, tipo, version, ocurrido, datos, reservados)
                values (${id}, 'sucesos.arrollamiento-registrado', 1, now(), ${JSON.stringify(datos)}::jsonb,
                        ${reservados}::text[])`.execute(entorno.base.db);
    }
    const pedidoId = await pedidoAprobado(entorno.base, { incluyeReservados: false });

    await correr(pedidoId);

    const { carpeta, manifiesto } = await exportado(pedidoId);
    expect(await archivosCon(carpeta, valor)).toEqual([]);
    const exportados = await datosExportados(carpeta);
    for (const { id, reservados } of filas) expect(exportados.get(id), String(reservados)).toBe('"[reservado]"');
    expect(manifiesto.esquemas.find((m) => m.esquema === "eventos")?.columnasTratadas).toEqual(["outbox.datos"]);
  });
});

describe("credenciales fuera siempre (test guardián)", () => {
  it("REQ-PLA-011: toda columna con nombre de credencial está en CREDENCIALES_POR_ESQUEMA, marcada o permitida", async () => {
    const esquemas = (await descubrirFuentes(RAIZ_DEL_MONOREPO)).map((f) => f.esquema);
    const { rows } = await sql<{ esquema: string; tabla: string; columna: string; comentario: string | null }>`
      select n.nspname as esquema, c.relname as tabla, a.attname as columna,
             col_description(c.oid, a.attnum) as comentario
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid and c.relkind in ('r', 'p') and not c.relispartition
        join pg_namespace n on n.oid = c.relnamespace
       where a.attnum > 0 and not a.attisdropped
         and n.nspname = any(${esquemas})
         and a.attname ~ '(secreto|token|contrasena|password|clave_privada)'
       order by 1, 2, 3`.execute(entorno.base.db);

    expect(rows.length).toBeGreaterThan(0);
    const sinCubrir = rows.filter(
      ({ esquema, tabla, columna, comentario }) =>
        !CREDENCIALES_POR_ESQUEMA[esquema]?.includes(`${tabla}.${columna}`) &&
        !/^\s*credencial(es)?\b/i.test(comentario ?? "") &&
        !COLUMNAS_PERMITIDAS[`${esquema}.${tabla}.${columna}`],
    );
    expect(sinCubrir).toEqual([]);
    for (const motivo of Object.values(COLUMNAS_PERMITIDAS)) expect(motivo.trim()).not.toBe("");
  });
});

describe("cuatro ojos y estados del pedido", () => {
  const casos: [string, () => Promise<string>, string][] = [
    ["pendiente", () => pedidoPendiente(entorno.base), "pedido"],
    ["rechazado", () => pedidoRechazado(entorno.base), "rechazado"],
    ["ya listo", () => pedidoListo(entorno.base), "listo"],
    ["vencido", () => pedidoVencido(entorno.base), "vencido"],
    ["ya fallido (el reintento de un trabajo que falló)", () => pedidoFallido(entorno.base), "fallido"],
    ["aprobado por quien lo pidió", () => pedidoAprobado(entorno.base, { aprobadoPor: "u-ana" }), "aprobado"],
  ];

  for (const [caso, armar, estado] of casos) {
    it(`REQ-PLA-011: un pedido ${caso} no se exporta y no cambia; queda en el log y en la auditoría`, async () => {
      const pedidoId = await armar();
      const antes = await filaDelPedido(entorno.base, pedidoId);

      const lineas = await correr(pedidoId);

      expect(await filaDelPedido(entorno.base, pedidoId)).toEqual(antes);
      expect(antes.estado).toBe(estado);
      expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
      expect((await auditoriaDelPedido(entorno.base, pedidoId)).at(-1)?.accion).toBe("no-exportar");
      expect(lineas).toContainEqual(expect.objectContaining({ msg: "pedido no exportable: no se exporta", pedidoId }));
      expect(await carpetasTemporales(entorno)).toEqual([]);
    });
  }
});

describe("fallas del trabajo", () => {
  it("REQ-PLA-011: la cadena rota hace fallar el trabajo, deja el motivo en el pedido aprobado y no sube nada", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    // Alguien con permisos de dueño altera un registro saltando los triggers (lo que la verificación detecta).
    const { rows } = await sql<{ secuencia: string; accion: string }>`
      select secuencia, accion from auditoria.registro order by secuencia limit 1`.execute(entorno.base.db);
    const primero = rows[0];
    if (!primero) throw new Error("sin registros de auditoría");
    const alterar = (accion: string) =>
      entorno.base.db.transaction().execute(async (trx) => {
        await sql`set local session_replication_role = replica`.execute(trx);
        await sql`update auditoria.registro set accion = ${accion} where secuencia = ${primero.secuencia}`.execute(trx);
      });
    await alterar("alterada");
    try {
      await correr(pedidoId);
    } finally {
      await alterar(primero.accion);
    }

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toMatch(/^la cadena de auditoría no verifica: registro 1, /);
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
    expect(await carpetasTemporales(entorno)).toEqual([]);
  });

  it("REQ-PLA-011: la carpeta temporal es 0700 mientras corre y no queda cuando el trabajo falla al subir", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const vistas: { carpeta: string; modo: number }[] = [];
    const almacen = {
      ...entorno.almacen,
      async subir() {
        throw new Error("el almacén no responde");
      },
    };
    const { ctx } = contexto();

    await expect(
      trabajo({
        almacen,
        observar: {
          async alCrearCarpeta(carpeta) {
            vistas.push({ carpeta, modo: (await stat(carpeta)).mode & 0o777 });
          },
        },
      }).manejar({ pedidoId }, ctx),
    ).rejects.toThrow("el almacén no responde");

    expect(vistas).toHaveLength(1);
    expect(vistas[0]?.modo).toBe(0o700);
    await expect(stat(vistas[0]?.carpeta ?? "")).rejects.toMatchObject({ code: "ENOENT" });
    // No era el último intento: el pedido sigue en curso para el reintento.
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");
  });

  it("REQ-PLA-011: si falla en el último intento, el pedido queda fallido con el motivo", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const almacen = {
      ...entorno.almacen,
      async subir() {
        throw new Error("el almacén no responde");
      },
    };
    const { ctx } = contexto({ intento: 3, ultimoIntento: true });

    await expect(trabajo({ almacen }).manejar({ pedidoId }, ctx)).rejects.toThrow("el almacén no responde");

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toBe(
      "reintentos agotados: Error. En el log del worker quedó dónde falló, sin el mensaje del error",
    );
    expect(await carpetasTemporales(entorno)).toEqual([]);
  });

  it("REQ-PLA-011: un reintento después de un corte retoma el pedido en curso con una clave nueva", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const control = new AbortController();
    const corte = contexto({ senal: control.signal, apagando: () => true });
    // El worker se apaga en medio de la exportación: pg-boss devuelve el trabajo a la cola.
    await expect(
      trabajo({
        observar: {
          async alAbrirFoto() {
            control.abort(new Error("pg-boss shut down while active"));
          },
        },
      }).manejar({ pedidoId }, corte.ctx),
    ).rejects.toThrow("pg-boss shut down while active");
    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("en-curso");

    const { ctx } = contexto({ intento: 2 });
    await trabajo().manejar({ pedidoId }, ctx);

    const { fila } = await exportado(pedidoId);
    expect(fila.intentos).toBe(2);
    expect(fila.clave).toBe(`exportaciones/pedidos/${pedidoId}/intento-2.tar`);
    expect(await carpetasTemporales(entorno)).toEqual([]);
  });

  it("REQ-PLA-011: si el trabajo vence, el pedido queda fallido con «venció el trabajo» y la carpeta se borra", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const control = new AbortController();
    const { ctx } = contexto({ senal: control.signal });
    let carpeta = "";

    await trabajo({
      observar: {
        async alCrearCarpeta(creada) {
          carpeta = creada;
        },
        // pg-boss aborta la señal cuando el trabajo pasa su `expireInSeconds` (no es un apagado).
        async alAbrirFoto() {
          control.abort(new Error(`handler execution exceeded ${VENCIMIENTO_DEL_TRABAJO_SEGUNDOS}s`));
        },
      },
    }).manejar({ pedidoId }, ctx);

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toBe("venció el trabajo");
    await expect(stat(carpeta)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
  });
});

describe("último intento: el pedido no queda colgado (T1-221)", () => {
  /** Corre el trabajo y apaga el worker con la foto abierta; devuelve la promesa de `manejar`. */
  function correrYApagar(pedidoId: string, cambios: Partial<ContextoDeTrabajo>) {
    const control = new AbortController();
    const { ctx } = contexto({ senal: control.signal, apagando: () => true, ...cambios });
    return trabajo({
      observar: {
        async alAbrirFoto() {
          control.abort(new Error("pg-boss shut down while active"));
        },
      },
    }).manejar({ pedidoId }, ctx);
  }

  it("REQ-PLA-011: si el worker se apaga en el último intento, el pedido queda fallido con su motivo y relanza", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);

    await expect(correrYApagar(pedidoId, { intento: 3, ultimoIntento: true })).rejects.toThrow(
      "pg-boss shut down while active",
    );

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toBe(MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO);
    expect(MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO).toBe("el worker se apagó en el último intento");
    expect((await auditoriaDelPedido(entorno.base, pedidoId)).at(-1)?.accion).toBe("fallar");
    expect(await clavesDelPedido(entorno, pedidoId)).toEqual([]);
    expect(await carpetasTemporales(entorno)).toEqual([]);
  });

  it("REQ-PLA-011: si el worker se apaga y queda un reintento, el pedido sigue en curso y relanza", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);

    await expect(correrYApagar(pedidoId, { intento: 2, ultimoIntento: false })).rejects.toThrow(
      "pg-boss shut down while active",
    );

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("en-curso");
    expect(fila.motivo_de_falla).toBeNull();
  });

  /** La base rechaza la carga del pedido (el registro de auditoría de `cargarPedidoParaExportar`) mientras corre. */
  async function conLaCargaRota(correrlo: () => Promise<void>) {
    await sql`create function auditoria.romper_carga_t1_221() returns trigger language plpgsql as $$
              begin raise exception 'corte de la base al cargar el pedido de u-ana'; end $$`.execute(entorno.base.db);
    await sql`create trigger romper_carga_t1_221 before insert on auditoria.registro for each row
              when (new.accion = 'cargar-para-exportar') execute function auditoria.romper_carga_t1_221()`.execute(
      entorno.base.db,
    );
    try {
      await correrlo();
    } finally {
      await sql`drop trigger romper_carga_t1_221 on auditoria.registro`.execute(entorno.base.db);
      await sql`drop function auditoria.romper_carga_t1_221()`.execute(entorno.base.db);
    }
  }

  it("REQ-PLA-011: si la base no deja cargar el pedido en el último intento, queda fallido sin el texto del error", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { ctx } = contexto({ intento: 3, ultimoIntento: true });

    await conLaCargaRota(() =>
      expect(trabajo().manejar({ pedidoId }, ctx)).rejects.toThrow("corte de la base al cargar el pedido"),
    );

    const fila = await filaDelPedido(entorno.base, pedidoId);
    expect(fila.estado).toBe("fallido");
    expect(fila.motivo_de_falla).toBe(MOTIVO_CARGA_FALLIDA);
    expect(MOTIVO_CARGA_FALLIDA).toBe("reintentos agotados: no se pudo cargar el pedido");
    expect(fila.intentos).toBe(0);
  });

  it("REQ-PLA-011: si la base no deja cargar el pedido y queda un reintento, sigue aprobado y relanza", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const { ctx } = contexto();

    await conLaCargaRota(() =>
      expect(trabajo().manejar({ pedidoId }, ctx)).rejects.toThrow("corte de la base al cargar el pedido"),
    );

    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("aprobado");
  });

  it("REQ-PLA-011: si la base sigue caída en el último intento, relanza el error de la carga y lo deja en el log", async () => {
    const pedidoId = await pedidoAprobado(entorno.base);
    const pool = crearPool({ url: entorno.base.urlApp, max: 1 });
    await pool.end();
    const { ctx, lineas } = contexto({ db: crearDb<object>(pool), intento: 3, ultimoIntento: true });

    await expect(trabajo().manejar({ pedidoId }, ctx)).rejects.toThrow(/pool/);

    expect((await filaDelPedido(entorno.base, pedidoId)).estado).toBe("aprobado");
    expect(lineas).toContainEqual(
      expect.objectContaining({ msg: "la exportación falló y el pedido no se pudo pasar a fallido", pedidoId }),
    );
  });
});

describe("rol de exportación", () => {
  it("REQ-PLA-011: con crm_exportacion un insert falla: el rol solo lee", async () => {
    const pool = crearPool({ url: entorno.base.urlExportacion, max: 1 });
    const db = crearDb<object>(pool);
    try {
      await expect(
        sql`insert into exportacion.pedidos (id, empresa_id, pedido_por, incluye_reservados, motivo)
            values (${randomUUID()}, 'concesionaria', 'u-ana', true, 'Intento de escritura')`.execute(db),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(sql`select count(*) from exportacion.pedidos`.execute(db)).resolves.toBeTruthy();
    } finally {
      await pool.end();
    }
  });
});
