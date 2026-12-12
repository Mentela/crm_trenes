// Las rutas que escriben, de punta a punta con la credencial de la aplicación (ADR 0011, T1-233): la API atiende como
// crm_app, no como la dueña de la base, así que un privilegio que falte (en `ambiente`, `red`, `auditoria` o `eventos`)
// solo se ve si el plugin corre con esa conexión. Cada test pide por HTTP y, con la credencial dueña (la única que lee
// `eventos.outbox`), comprueba que el caso de uso escribió en la tabla del módulo, auditó y publicó en una sola
// transacción: todo lo nuevo en la auditoría y el outbox lleva el mismo `xmin`, y la tabla tiene una fila con ese `xmin`
// (REQ-PLA-004, ADR 0003). Los tests van en orden y se apoyan en lo que escribió el anterior, como un recorrido.
import { crearDb, sql } from "@crm/db";
import { ROLES } from "@crm/db/pruebas";
import type { Evento } from "@crm/eventos";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearSuscriptoresDeAmbiente, INCIDENTES_DESDE_SUCESOS } from "../worker.ts";

let entorno: Entorno;
let semilla = 0;

/** Hoy: jueves 20 de mayo de 2027, después de la TdP (1/3/2027) y de todo lo que se carga. */
const HOY = "2027-05-20T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const usuario = USUARIOS.concesionario;

const PUNTOS = "/ambiente/linea-de-base/puntos";
const PASIVOS = "/ambiente/linea-de-base/pasivos";
const VERSIONES = "/ambiente/linea-de-base/versiones";
const SGAS = "/ambiente/sgas/versiones";
const LICENCIAS = "/ambiente/licencias";
const LEGAJOS = "/ambiente/legajos";
const DETECTADOS = "/ambiente/pasivos-detectados";
const REMEDIACIONES = "/ambiente/remediaciones";
const INSPECCIONES = "/ambiente/inspecciones";
const ACCIONES = "/ambiente/acciones-correctivas";
const INCIDENTES = "/ambiente/incidentes";
const RETIROS = "/ambiente/residuos/retiros";
const REGISTROS = "/ambiente/gestion-social/registros";
const RECLAMOS = "/ambiente/gestion-social/reclamos";
const PEDIDOS = "/ambiente/pedidos-de-informacion";

/** Una foto JPEG con EXIF (fecha, desfase y posición en el ramal c3) y huella única. */
const foto = (fechaHora: string) => ({
  tipo: "image/jpeg",
  contenido: enBase64(
    jpegConExif({ fechaHora, desfase: "-03:00", posicion: { lat: -26.75, lon: -65.2 }, relleno: ++semilla }),
  ),
});

/** Un PDF mínimo distinto en cada llamada. */
const pdf = () => ({
  tipo: "application/pdf",
  contenido: enBase64(new TextEncoder().encode(`%PDF-1.4\n% credencial ${++semilla}\n%%EOF\n`)),
});

async function pedir(metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo }),
  });
}

type Cuerpo = { id: string; version: number } & Record<string, unknown>;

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

type Esperado = {
  estado: 200 | 201;
  /** Tabla de `ambiente` en la que la ruta escribe. */
  tabla: string;
  /** Recurso auditado; si depende de lo que devuelve la ruta, una función de la respuesta. */
  recurso: string | ((cuerpo: Cuerpo) => string);
  evento: string;
};

/**
 * Pide por HTTP como el concesionario y comprueba con la credencial dueña la escritura del caso de uso: la fila del
 * módulo, el registro de auditoría con su actor y el evento en `eventos.outbox`, todos con el mismo `xmin`.
 */
async function escribir(metodo: "POST" | "PATCH", url: string, cuerpo: object, esperado: Esperado): Promise<Cuerpo> {
  const antes = await marcas();
  const respuesta = await pedir(metodo, url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(esperado.estado);
  const escrito = respuesta.json<Cuerpo>();
  const recurso = typeof esperado.recurso === "function" ? esperado.recurso(escrito) : esperado.recurso;

  const eventos = await entorno.base.pool.query<{ xmin: string; tipo: string }>(
    "select xmin::text as xmin, tipo from eventos.outbox where seq > $1 order by seq",
    [antes.seq],
  );
  const auditoria = await entorno.base.pool.query<{ xmin: string; recurso: string; actor: string }>(
    "select xmin::text as xmin, recurso, actor from auditoria.registro where secuencia > $1 order by secuencia",
    [antes.secuencia],
  );
  expect(eventos.rows.map((e) => e.tipo)).toContain(esperado.evento);
  expect(auditoria.rows).toContainEqual(expect.objectContaining({ recurso, actor: `usuario:${usuario.id}` }));
  const transacciones = [...new Set([...eventos.rows, ...auditoria.rows].map((f) => f.xmin))];
  expect(transacciones).toHaveLength(1);
  const { rows } = await entorno.base.pool.query<{ filas: number }>(
    `select count(*)::int as filas from ambiente.${esperado.tabla} where xmin::text = $1`,
    [transacciones[0]],
  );
  expect(rows[0]?.filas).toBeGreaterThan(0);
  return escrito;
}

describe("la conexión de los tests", () => {
  it("REQ-PLA-004: el plugin y los casos de uso atienden como crm_app, no como la dueña de la base", async () => {
    const { rows } = await sql<{ usuario: string }>`select current_user as usuario`.execute(entorno.dependencias.db);
    expect(rows[0]?.usuario).toBe(ROLES.app);
    // Y crm_app no lee el outbox: por eso las inspecciones van con la credencial dueña.
    await expect(sql`select 1 from eventos.outbox`.execute(entorno.dependencias.db)).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("línea de base, versiones y presentación a la AC como crm_app", () => {
  let punto: Cuerpo;
  let pasivo: Cuerpo;
  let version: Cuerpo;

  it("REQ-PLA-004, REQ-AMB-001: POST /ambiente/linea-de-base/puntos escribe el punto, lo audita y publica en una sola transacción", async () => {
    punto = await escribir(
      "POST",
      PUNTOS,
      {
        linea: "belgrano",
        ramal: "c3",
        km: 5.25,
        descripcion: "Alcantarilla con residuos acumulados",
        relevadoEl: "2027-01-10",
        fotos: [foto("2027:01:10 10:30:00")],
      },
      {
        estado: 201,
        tabla: "puntos_linea_base",
        recurso: (p) => `ambiente.punto-linea-base/${p.id}`,
        evento: "ambiente.punto-de-linea-de-base-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-001: PATCH /ambiente/linea-de-base/puntos/:id cambia el punto, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${PUNTOS}/${punto.id}`,
      { version: punto.version, descripcion: "Alcantarilla con residuos y agua estancada" },
      {
        estado: 200,
        tabla: "puntos_linea_base",
        recurso: `ambiente.punto-linea-base/${punto.id}`,
        evento: "ambiente.punto-de-linea-de-base-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-002: POST /ambiente/linea-de-base/pasivos escribe el pasivo, lo audita y publica en una sola transacción", async () => {
    pasivo = await escribir(
      "POST",
      PASIVOS,
      {
        linea: "belgrano",
        ramal: "c3",
        kmInicio: 2,
        kmFin: 2.4,
        tipo: "basural",
        extensionEstimadaM: 400,
        relevadoEl: "2027-01-12",
        fotos: [foto("2027:01:12 10:30:00")],
      },
      {
        estado: 201,
        tabla: "pasivos_linea_base",
        recurso: (p) => `ambiente.pasivo-linea-base/${p.id}`,
        evento: "ambiente.pasivo-de-linea-de-base-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-002: PATCH /ambiente/linea-de-base/pasivos/:id cambia el pasivo, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${PASIVOS}/${pasivo.id}`,
      { version: pasivo.version, extensionEstimadaM: 450 },
      {
        estado: 200,
        tabla: "pasivos_linea_base",
        recurso: `ambiente.pasivo-linea-base/${pasivo.id}`,
        evento: "ambiente.pasivo-de-linea-de-base-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-003: POST /ambiente/linea-de-base/versiones congela la versión, la audita y publica en una sola transacción", async () => {
    version = await escribir(
      "POST",
      VERSIONES,
      { linea: "belgrano" },
      {
        estado: 201,
        tabla: "versiones_linea_base",
        recurso: (v) => `ambiente.version-linea-base/${v.id}`,
        evento: "ambiente.linea-de-base-congelada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-003: POST /ambiente/linea-de-base/versiones/:id/presentacion la presenta a la AC, la audita y publica en una sola transacción", async () => {
    version = await escribir(
      "POST",
      `${VERSIONES}/${version.id}/presentacion`,
      {
        presentadaEn: HOY,
        medio: "mesa_de_entradas",
        referencia: "Nota 1/2027",
        version: version.version,
        constancia: pdf(),
      },
      {
        estado: 200,
        tabla: "presentaciones_ac",
        recurso: `ambiente.version-linea-base/${version.id}`,
        evento: "ambiente.linea-de-base-presentada-a-la-ac",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-003: POST /ambiente/linea-de-base/versiones/:id/acto-de-la-ac registra el acto, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${VERSIONES}/${version.id}/acto-de-la-ac`,
      { resultado: "aprobada", fecha: "2027-05-20", referencia: "Nota CNRT 77/2027", version: version.version },
      {
        estado: 200,
        tabla: "actos_ac_linea_base",
        recurso: `ambiente.version-linea-base/${version.id}`,
        evento: "ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado",
      },
    );
  });
});

describe("SGAS, licencias y legajos como crm_app", () => {
  let sgas: Cuerpo;
  let licencia: Cuerpo;
  let legajo: Cuerpo;

  it("REQ-PLA-004, REQ-AMB-004: POST /ambiente/sgas/versiones registra la versión del SGAS, la audita y publica en una sola transacción", async () => {
    sgas = await escribir(
      "POST",
      SGAS,
      {
        vigenteDesde: "2027-01-15",
        responsable: "Ing. Ana Pérez",
        normasDeReferencia: ["Ley 25.675", "IFC ND1"],
        documento: pdf(),
      },
      {
        estado: 201,
        tabla: "versiones_sgas",
        recurso: (v) => `ambiente.version-sgas/${v.id}`,
        evento: "ambiente.version-del-sgas-registrada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-004: POST /ambiente/sgas/versiones/:id/presentacion la presenta a la AC, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${SGAS}/${sgas.id}/presentacion`,
      {
        presentadaEn: "2027-02-08T10:30:00-03:00",
        medio: "expediente_electronico",
        referencia: "EX-2027-00012345-APN-CNRT",
        version: sgas.version,
      },
      {
        estado: 200,
        tabla: "presentaciones_ac",
        recurso: `ambiente.version-sgas/${sgas.id}`,
        evento: "ambiente.sgas-presentado-a-la-ac",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-005: POST /ambiente/licencias registra la licencia, la audita y publica en una sola transacción", async () => {
    licencia = await escribir(
      "POST",
      LICENCIAS,
      {
        autoridad: "Secretaría de Ambiente de Tucumán",
        numero: "DIA-123/2027",
        alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Renovación de vía km 2 a 5" },
        emitidaEl: "2026-06-01",
        venceEl: "2027-12-31",
        documento: pdf(),
      },
      {
        estado: 201,
        tabla: "licencias",
        recurso: (l) => `ambiente.licencia/${l.id}`,
        evento: "ambiente.licencia-ambiental-registrada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-005: PATCH /ambiente/licencias/:id cambia la licencia, la audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${LICENCIAS}/${licencia.id}`,
      { version: licencia.version, numero: "DIA-124/2027" },
      {
        estado: 200,
        tabla: "licencias",
        recurso: `ambiente.licencia/${licencia.id}`,
        evento: "ambiente.licencia-ambiental-actualizada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-014: POST /ambiente/legajos registra el legajo, lo audita y publica en una sola transacción", async () => {
    legajo = await escribir(
      "POST",
      LEGAJOS,
      { razonSocial: "Vía Norte SA", cuit: "30-71234567-1", tipo: "contratista", linea: "belgrano", ramal: "c3" },
      {
        estado: 201,
        tabla: "legajos_ambientales",
        recurso: (l) => `ambiente.legajo/${l.id}`,
        evento: "ambiente.legajo-ambiental-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-014: PATCH /ambiente/legajos/:id cambia el legajo, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${LEGAJOS}/${legajo.id}`,
      { version: legajo.version, razonSocial: "Vía Norte SAU" },
      {
        estado: 200,
        tabla: "legajos_ambientales",
        recurso: `ambiente.legajo/${legajo.id}`,
        evento: "ambiente.legajo-ambiental-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-014: POST /ambiente/legajos/:id/documentos agrega el documento, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${LEGAJOS}/${legajo.id}/documentos`,
      {
        tipo: "seguro",
        descripcion: "Póliza de caución",
        emitidoEl: "2027-01-01",
        venceEl: "2027-12-31",
        documento: pdf(),
      },
      {
        estado: 201,
        tabla: "documentos_legajo",
        recurso: `ambiente.legajo/${legajo.id}`,
        evento: "ambiente.documento-de-legajo-agregado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-014: POST /ambiente/legajos/:id/asignaciones asigna el legajo, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${LEGAJOS}/${legajo.id}/asignaciones`,
      { destino: "obra", objeto: "Puente km 3", linea: "belgrano", ramal: "c3" },
      {
        estado: 201,
        tabla: "asignaciones_legajo",
        recurso: `ambiente.legajo/${legajo.id}`,
        evento: "ambiente.legajo-ambiental-asignado",
      },
    );
  });
});

describe("pasivos detectados y su remediación como crm_app", () => {
  let aCargo: Cuerpo;
  let preexistente: Cuerpo;
  let plan: Cuerpo;

  const detectado = {
    linea: "belgrano",
    ramal: "c3",
    kmInicio: 2.1,
    kmFin: 2.3,
    tipo: "derrame",
    descripcion: "Derrame de gasoil en el obrador",
    detectadoEn: "2027-03-15T10:00:00-03:00",
  };

  it("REQ-PLA-004, REQ-AMB-006: POST /ambiente/pasivos-detectados registra el pasivo, lo audita y publica en una sola transacción", async () => {
    aCargo = await escribir("POST", DETECTADOS, detectado, {
      estado: 201,
      tabla: "pasivos_detectados",
      recurso: (p) => `ambiente.pasivo-detectado/${p.id}`,
      evento: "ambiente.pasivo-detectado-registrado",
    });
  });

  it("REQ-PLA-004, REQ-AMB-006: PATCH /ambiente/pasivos-detectados/:id cambia el pasivo, lo audita y publica en una sola transacción", async () => {
    aCargo = await escribir(
      "PATCH",
      `${DETECTADOS}/${aCargo.id}`,
      { version: aCargo.version, descripcion: "Derrame de gasoil en el obrador del km 2" },
      {
        estado: 200,
        tabla: "pasivos_detectados",
        recurso: `ambiente.pasivo-detectado/${aCargo.id}`,
        evento: "ambiente.pasivo-detectado-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-006: POST /ambiente/pasivos-detectados/:id/clasificacion lo clasifica, lo audita y publica en una sola transacción", async () => {
    aCargo = await escribir(
      "POST",
      `${DETECTADOS}/${aCargo.id}/clasificacion`,
      {
        clasificacion: "generado_por_obras_o_servicios",
        fundamento: "Lo generó la obra del obrador",
        version: aCargo.version,
      },
      {
        estado: 200,
        tabla: "pasivos_detectados",
        recurso: `ambiente.pasivo-detectado/${aCargo.id}`,
        evento: "ambiente.pasivo-detectado-clasificado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-007: POST /ambiente/pasivos-detectados/:id/comunicacion lo comunica a la AC, lo audita y publica en una sola transacción", async () => {
    const respuesta = await pedir("POST", DETECTADOS, { ...detectado, tipo: "basural", descripcion: "Residuos" });
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const clasificado = await pedir("POST", `${DETECTADOS}/${respuesta.json().id}/clasificacion`, {
      clasificacion: "preexistente_no_conocido",
      fundamento: "No estaba en la línea de base",
      version: 1,
    });
    expect(clasificado.statusCode, clasificado.body).toBe(200);
    preexistente = clasificado.json();
    await escribir(
      "POST",
      `${DETECTADOS}/${preexistente.id}/comunicacion`,
      {
        texto: "Se informa a la AC el pasivo preexistente no conocido del ramal C3, km 2,1 a 2,3.",
        enviadaEn: "2027-05-10T10:00:00-03:00",
        medio: "expediente_electronico",
        referencia: "EX-2027-00045678-APN-CNRT",
        version: preexistente.version,
      },
      {
        estado: 200,
        tabla: "comunicaciones_pasivo",
        recurso: `ambiente.pasivo-detectado/${preexistente.id}`,
        evento: "ambiente.pasivo-preexistente-comunicado-a-la-ac",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-008: POST /ambiente/remediaciones abre el plan, lo audita y publica en una sola transacción", async () => {
    plan = await escribir(
      "POST",
      REMEDIACIONES,
      {
        pasivoDetectadoId: aCargo.id,
        responsable: "Jefatura de Medio Ambiente",
        acciones: "Retiro del suelo contaminado y disposición final como residuo peligroso",
        fechaComprometida: "2027-06-30",
      },
      {
        estado: 201,
        tabla: "remediaciones_pasivos",
        recurso: (r) => `ambiente.remediacion/${r.id}`,
        evento: "ambiente.remediacion-de-pasivo-planificada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-008: PATCH /ambiente/remediaciones/:id cambia el plan, lo audita y publica en una sola transacción", async () => {
    plan = await escribir(
      "PATCH",
      `${REMEDIACIONES}/${plan.id}`,
      { version: plan.version, estado: "en_curso" },
      {
        estado: 200,
        tabla: "remediaciones_pasivos",
        recurso: `ambiente.remediacion/${plan.id}`,
        evento: "ambiente.remediacion-de-pasivo-actualizada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-008: POST /ambiente/remediaciones/:id/cierre la cierra con evidencia, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${REMEDIACIONES}/${plan.id}/cierre`,
      { version: plan.version, remediadoEl: "2027-05-08", fotos: [foto("2027:05:08 10:30:00")] },
      {
        estado: 200,
        tabla: "evidencias_remediacion",
        recurso: `ambiente.remediacion/${plan.id}`,
        evento: "ambiente.pasivo-remediado",
      },
    );
  });
});

describe("inspecciones y acciones correctivas como crm_app", () => {
  let inspeccion: Cuerpo;
  let accion: Cuerpo;

  it("REQ-PLA-004, REQ-AMB-009: POST /ambiente/inspecciones registra la inspección, la audita y publica en una sola transacción", async () => {
    inspeccion = await escribir(
      "POST",
      INSPECCIONES,
      {
        linea: "belgrano",
        ramal: "c3",
        km: 2.5,
        sitio: "traza",
        realizadaEl: "2027-04-10",
        responsable: "Inspección ambiental de la línea",
        ambito: "obra",
        aspecto: "residuos",
        resultado: "no_conforme",
        observaciones: "Residuos fuera del contenedor",
        evidencias: [foto("2027:04:10 10:30:00")],
      },
      {
        estado: 201,
        tabla: "inspecciones_ambientales",
        recurso: (i) => `ambiente.inspeccion/${i.id}`,
        evento: "ambiente.inspeccion-ambiental-registrada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-009: PATCH /ambiente/inspecciones/:id cambia la inspección, la audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${INSPECCIONES}/${inspeccion.id}`,
      { version: inspeccion.version, responsable: "Inspección ambiental de Belgrano" },
      {
        estado: 200,
        tabla: "inspecciones_ambientales",
        recurso: `ambiente.inspeccion/${inspeccion.id}`,
        evento: "ambiente.inspeccion-ambiental-actualizada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-013: POST /ambiente/acciones-correctivas crea la acción, la audita y publica en una sola transacción", async () => {
    accion = await escribir(
      "POST",
      ACCIONES,
      {
        desvioId: inspeccion.desvioId,
        analisisDeCausa: "Faltan contenedores en el frente de obra",
        descripcion: "Sumar contenedores y capacitar a la cuadrilla",
        responsable: "Jefatura de obra",
        fechaImplementacion: "2027-05-25",
      },
      {
        estado: 201,
        tabla: "acciones_correctivas",
        recurso: (a) => `ambiente.accion-correctiva/${a.id}`,
        evento: "ambiente.accion-correctiva-creada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-013: PATCH /ambiente/acciones-correctivas/:id cambia la acción, la audita y publica en una sola transacción", async () => {
    accion = await escribir(
      "PATCH",
      `${ACCIONES}/${accion.id}`,
      { version: accion.version, fechaImplementacion: "2027-06-15" },
      {
        estado: 200,
        tabla: "acciones_correctivas",
        recurso: `ambiente.accion-correctiva/${accion.id}`,
        evento: "ambiente.accion-correctiva-actualizada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-013: POST /ambiente/acciones-correctivas/:id/implementacion la implementa con evidencia, la audita y publica en una sola transacción", async () => {
    accion = await escribir(
      "POST",
      `${ACCIONES}/${accion.id}/implementacion`,
      {
        version: accion.version,
        implementadaEl: "2027-05-01",
        evidencias: [{ ...pdf(), descripcion: "Acta de implementación" }],
      },
      {
        estado: 200,
        tabla: "evidencias_accion_correctiva",
        recurso: `ambiente.accion-correctiva/${accion.id}`,
        evento: "ambiente.accion-correctiva-implementada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-013: POST /ambiente/acciones-correctivas/:id/verificacion verifica la eficacia, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${ACCIONES}/${accion.id}/verificacion`,
      { version: accion.version, verificadaEl: "2027-05-05", resultado: "eficaz" },
      {
        estado: 200,
        tabla: "verificaciones_eficacia",
        recurso: `ambiente.accion-correctiva/${accion.id}`,
        evento: "ambiente.eficacia-de-accion-correctiva-verificada",
      },
    );
  });
});

describe("incidentes ambientales como crm_app", () => {
  let incidente: Cuerpo;

  it("REQ-PLA-004, REQ-AMB-010: POST /ambiente/incidentes/:id/evaluacion evalúa el impacto, lo audita y publica en una sola transacción", async () => {
    // El incidente lo abre el suscriptor de sucesos, que corre en el worker (todavía no como crm_app: T0-41).
    const suscriptor = crearSuscriptoresDeAmbiente({ concesion: CONCESION }).find(
      (s) => s.nombre === INCIDENTES_DESDE_SUCESOS,
    );
    if (!suscriptor) throw new Error(`falta el suscriptor ${INCIDENTES_DESDE_SUCESOS}`);
    const suceso: Evento = {
      id: nuevoId("evt"),
      tipo: "sucesos.suceso-registrado",
      version: 1,
      ocurrido: new Date("2027-04-10T10:00:00-03:00"),
      datos: {
        sucesoId: "suc_credencial",
        numero: "BEL-2027-0007",
        empresaId: usuario.empresa,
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
        horaSuceso: "2027-04-10T10:00:00-03:00",
        horaConocimiento: "2027-04-10T10:00:00-03:00",
        conTerceros: false,
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
        interrumpe: true,
        afectaViaPrincipal: true,
        marcas: { incendio: false, derrame: true, danoAmbiental: false },
        datosFaltantes: [],
        motivosDeHechoRelevante: [],
      },
      reservados: [],
    };
    await crearDb<object>(entorno.base.pool)
      .transaction()
      .execute((trx) => suscriptor.manejar(suceso, trx));
    const lista = await pedir("GET", `${INCIDENTES}?sucesoId=suc_credencial`);
    expect(lista.statusCode, lista.body).toBe(200);
    const [abierto] = lista.json().incidentes;

    incidente = await escribir(
      "POST",
      `${INCIDENTES}/${abierto.id}/evaluacion`,
      { version: abierto.version, magnitud: "media", componentes: ["suelo"], descripcion: "Gasoil en el balasto" },
      {
        estado: 200,
        tabla: "incidentes_ambientales",
        recurso: `ambiente.incidente/${abierto.id}`,
        evento: "ambiente.impacto-de-incidente-evaluado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-010: POST /ambiente/incidentes/:id/medidas registra la medida de contención, la audita y publica en una sola transacción", async () => {
    incidente = await escribir(
      "POST",
      `${INCIDENTES}/${incidente.id}/medidas`,
      {
        version: incidente.version,
        descripcion: "Barrera absorbente y retiro del balasto contaminado",
        responsable: "Cuadrilla de vía",
        aplicadaEl: "2027-04-10",
        evidencias: [{ ...foto("2027:04:10 11:00:00"), descripcion: "Barrera colocada" }],
      },
      {
        estado: 200,
        tabla: "medidas_contencion",
        recurso: `ambiente.incidente/${incidente.id}`,
        evento: "ambiente.medida-de-contencion-registrada",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-010: POST /ambiente/incidentes/:id/aviso-a-seguridad registra el aviso del derrame, lo audita y publica en una sola transacción", async () => {
    incidente = await escribir(
      "POST",
      `${INCIDENTES}/${incidente.id}/aviso-a-seguridad`,
      {
        version: incidente.version,
        avisadoEn: "2027-04-10T10:20:00-03:00",
        destinatario: "Guardia de Seguridad del Trabajo",
        medio: "telefono",
        constancia: "Llamada registrada en el libro de guardia, folio 12",
      },
      {
        estado: 200,
        tabla: "avisos_seguridad_trabajo",
        recurso: `ambiente.incidente/${incidente.id}`,
        evento: "ambiente.derrame-avisado-a-seguridad-del-trabajo",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-010: POST /ambiente/incidentes/:id/cierre cierra el incidente, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${INCIDENTES}/${incidente.id}/cierre`,
      { version: incidente.version },
      {
        estado: 200,
        tabla: "incidentes_ambientales",
        recurso: `ambiente.incidente/${incidente.id}`,
        evento: "ambiente.incidente-ambiental-cerrado",
      },
    );
  });
});

describe("residuos y gestión social como crm_app", () => {
  let retiro: Cuerpo;
  let registro: Cuerpo;
  let reclamo: Cuerpo;

  it("REQ-PLA-004, REQ-AMB-011: POST /ambiente/residuos/retiros registra el retiro, lo audita y publica en una sola transacción", async () => {
    retiro = await escribir(
      "POST",
      RETIROS,
      {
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
      },
      {
        estado: 201,
        tabla: "retiros_residuos",
        recurso: (r) => `ambiente.retiro-residuo/${r.id}`,
        evento: "ambiente.retiro-de-residuo-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-011: PATCH /ambiente/residuos/retiros/:id cambia el retiro, lo audita y publica en una sola transacción", async () => {
    retiro = await escribir(
      "PATCH",
      `${RETIROS}/${retiro.id}`,
      { version: retiro.version, cantidad: 2 },
      {
        estado: 200,
        tabla: "retiros_residuos",
        recurso: `ambiente.retiro-residuo/${retiro.id}`,
        evento: "ambiente.retiro-de-residuo-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-011: POST /ambiente/residuos/retiros/:id/cierre cierra el retiro, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${RETIROS}/${retiro.id}/cierre`,
      { version: retiro.version, dispuestoEl: "2027-04-12" },
      {
        estado: 200,
        tabla: "retiros_residuos",
        recurso: `ambiente.retiro-residuo/${retiro.id}`,
        evento: "ambiente.retiro-de-residuo-cerrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-012: POST /ambiente/gestion-social/registros registra el convenio, lo audita y publica en una sola transacción", async () => {
    registro = await escribir(
      "POST",
      REGISTROS,
      {
        clase: "convenio",
        fecha: "2027-04-10",
        linea: "belgrano",
        ramal: "c3",
        km: 2.5,
        partes: ["Concesionaria", "Municipalidad de Tafí Viejo"],
        asunto: "Uso del cruce peatonal del km 2,5",
        venceEl: "2028-04-10",
        avisoDiasAntes: 30,
        documento: { ...pdf(), clase: "convenio" },
      },
      {
        estado: 201,
        tabla: "registros_sociales",
        recurso: (r) => `ambiente.registro-social/${r.id}`,
        evento: "ambiente.registro-social-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-012: PATCH /ambiente/gestion-social/registros/:id cambia el convenio, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "PATCH",
      `${REGISTROS}/${registro.id}`,
      { version: registro.version, venceEl: "2029-04-10" },
      {
        estado: 200,
        tabla: "registros_sociales",
        recurso: `ambiente.registro-social/${registro.id}`,
        evento: "ambiente.registro-social-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-012: POST /ambiente/gestion-social/reclamos recibe el reclamo, lo audita y publica en una sola transacción", async () => {
    reclamo = await escribir(
      "POST",
      RECLAMOS,
      {
        recibidoEl: "2027-04-10",
        linea: "belgrano",
        ramal: "c3",
        km: 2.5,
        reclamante: "Vecinos del barrio Las Talitas",
        canal: "nota",
        descripcion: "Ruido nocturno de las cuadrillas",
      },
      {
        estado: 201,
        tabla: "reclamos_comunidad",
        recurso: (r) => `ambiente.reclamo/${r.id}`,
        evento: "ambiente.reclamo-de-la-comunidad-recibido",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-012: PATCH /ambiente/gestion-social/reclamos/:id cambia el reclamo, lo audita y publica en una sola transacción", async () => {
    reclamo = await escribir(
      "PATCH",
      `${RECLAMOS}/${reclamo.id}`,
      { version: reclamo.version, estado: "en_tratamiento" },
      {
        estado: 200,
        tabla: "reclamos_comunidad",
        recurso: `ambiente.reclamo/${reclamo.id}`,
        evento: "ambiente.reclamo-de-la-comunidad-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-012: POST /ambiente/gestion-social/reclamos/:id/respuesta responde el reclamo, lo audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${RECLAMOS}/${reclamo.id}/respuesta`,
      {
        version: reclamo.version,
        respuesta: "Se pasó el horario de las cuadrillas a diurno",
        respondidoEl: "2027-04-20",
      },
      {
        estado: 200,
        tabla: "reclamos_comunidad",
        recurso: `ambiente.reclamo/${reclamo.id}`,
        evento: "ambiente.reclamo-de-la-comunidad-respondido",
      },
    );
  });
});

describe("pedidos de información de la AC como crm_app", () => {
  let pedido: Cuerpo;

  it("REQ-PLA-004, REQ-AMB-017: POST /ambiente/pedidos-de-informacion registra el pedido, lo audita y publica en una sola transacción", async () => {
    pedido = await escribir(
      "POST",
      PEDIDOS,
      {
        recibidoEn: "2027-05-03T10:00:00-03:00",
        requirente: "Gerencia de Medio Ambiente de la AC",
        referencia: "NO-2027-123-APN",
        asunto: "Mapas de la traza del ramal C3",
        plazo: { cantidad: 10, unidad: "dias_habiles" },
        linea: "belgrano",
        ramal: "c3",
      },
      {
        estado: 201,
        tabla: "pedidos_informacion",
        recurso: (p) => `ambiente.pedido-informacion/${p.id}`,
        evento: "ambiente.pedido-de-informacion-registrado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-017: PATCH /ambiente/pedidos-de-informacion/:id cambia el pedido, lo audita y publica en una sola transacción", async () => {
    pedido = await escribir(
      "PATCH",
      `${PEDIDOS}/${pedido.id}`,
      { version: pedido.version, asunto: "Mapas de la traza y actas del ramal C3" },
      {
        estado: 200,
        tabla: "pedidos_informacion",
        recurso: `ambiente.pedido-informacion/${pedido.id}`,
        evento: "ambiente.pedido-de-informacion-actualizado",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-017: POST /ambiente/pedidos-de-informacion/:id/documentos vincula el documento, lo audita y publica en una sola transacción", async () => {
    pedido = await escribir(
      "POST",
      `${PEDIDOS}/${pedido.id}/documentos`,
      { origen: "subido", clase: "mapa", descripcion: "Plano de la traza", documento: pdf() },
      {
        estado: 201,
        tabla: "documentos_pedido_informacion",
        recurso: `ambiente.pedido-informacion/${pedido.id}`,
        evento: "ambiente.documento-agregado-al-pedido-de-informacion",
      },
    );
  });

  it("REQ-PLA-004, REQ-AMB-017: POST /ambiente/pedidos-de-informacion/:id/respuesta envía la respuesta, la audita y publica en una sola transacción", async () => {
    await escribir(
      "POST",
      `${PEDIDOS}/${pedido.id}/respuesta`,
      {
        texto: "Se acompaña el plano de la traza.",
        enviadaEn: "2027-05-19T11:00:00-03:00",
        medio: "mesa_de_entradas",
        referencia: "Nota GA 123/2027",
        version: pedido.version,
      },
      {
        estado: 200,
        tabla: "respuestas_pedido_informacion",
        recurso: `ambiente.pedido-informacion/${pedido.id}`,
        evento: "ambiente.respuesta-a-pedido-de-informacion-enviada",
      },
    );
  });
});
