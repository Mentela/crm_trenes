// Lo que el expediente para una autoridad y la exportación general dejan reservado (T1-359; REQ-SUC-017 y REQ-SUC-016;
// técnico 8.4.2; contrato 7.6.4.2; Ley 25.326, arts. 2, 4 y 10), contra PostgreSQL y S3 reales (ADR 0006): un suceso con
// un valor conocido en cada campo reservado. Sin `incluirReservados` ninguno aparece en ningún archivo del paquete, con
// el rol `datos_reservados` o sin él; con `incluirReservados` salen todos y queda auditado. Y toda columna de texto que
// sale en la exportación está clasificada: una nueva sin clasificar hace fallar el último bloque.
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql, verificarExportacion } from "@crm/db";
import type { Cargo, Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COLUMNAS_PUBLICAS, QUIEN_LO_HIZO, UBICACION_E_IDS } from "../dominio/columnasDeLaExportacion.ts";
import { COLUMNAS_RESERVADAS } from "../dominio/exportacion.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

const HOY = "2027-07-08T12:00:00-03:00";
const RESERVADO = "[reservado]";
const A = concesionarioDe("exp-tot-a");
const A_RESERVADOS: Usuario = { ...A, id: "u-exp-tot-a-res", roles: ["concesionario", "datos_reservados"] };

const PEDIDO = { autoridad: "Junta de Seguridad en el Transporte", motivo: "Nota JST 2027-359", formato: "json" };

/** Un texto distinto por campo, con coma, comillas y salto de línea: tienen que pasar por el CSV y el JSON. */
const texto = (campo: string) => `Ramón Ortiz "el Tano", DNI 20.111.222\n(${campo})`;

/** Lo que se escribe en cada columna reservada; las huellas quedan como las guardó la API. */
const VALORES: Record<string, Record<string, unknown>> = {
  sucesos: {
    otros_datos: texto("otros_datos"),
    descarte_de_hecho_relevante: texto("descarte"),
    magnitud: {
      vagones: [{ numero: "V-101", posicion: 3, estado: "Volcado" }],
      detalle: texto("magnitud.detalle"),
    },
    no_aplica: [
      { dato: "clima", fundamento: texto("no_aplica 0") },
      { dato: "locomotora", fundamento: texto("no_aplica 1") },
    ],
  },
  relojes_del_suceso: { fundamento_del_descarte: texto("reloj") },
  comunicaciones_del_suceso: {
    asunto: texto("asunto"),
    texto: texto("texto"),
    destinatario: texto("comunicacion.destinatario"),
    constancia: texto("comunicacion.constancia"),
  },
  avisos_del_suceso: { destinatario: texto("aviso.destinatario") },
  evidencias_del_suceso: {
    // Pasa el formato que exige la ruta, y es un nombre.
    autor: "testigo:Ramón_Ortiz_DNI_20111222",
    descripcion: texto("evidencia"),
    nombre_de_archivo: texto("nombre_de_archivo"),
  },
  danos_de_terceros: { descripcion: texto("dano") },
  bienes_afectados_del_dano: { descripcion: texto("bien") },
  medidas_del_suceso: {
    autoridad: texto("autoridad de la medida"),
    descripcion: texto("medida"),
    responsable: texto("responsable"),
    evaluacion_de_eficacia: texto("eficacia"),
  },
  normalizaciones_del_suceso: { fundamento_sin_precaucion: texto("sin precaucion") },
  informes_de_investigacion: {
    causas: [texto("causa 0"), texto("causa 1")],
    conclusiones: texto("conclusiones"),
    fundamento_sin_medidas: texto("sin medidas"),
  },
  demandas_del_suceso: {
    referencia: texto("referencia de la demanda"),
    copia_nombre: texto("copia_nombre"),
    aviso_destinatario: texto("aviso_destinatario"),
    constancia_referencia: texto("constancia_referencia"),
  },
  versiones_de_documento: { motivo: texto("motivo") },
  textos_de_la_auditoria: { texto: texto("valor anterior") },
};

/** Lo mismo en el plan de respuesta (T1-456), que sale en la exportación general y nunca en el expediente de un suceso. */
const VALORES_DEL_PLAN: Record<string, Record<string, unknown>> = {
  versiones_del_pre: { motivo: texto("motivo del plan"), responsable: texto("responsable del plan") },
  coordinaciones_del_pre: { constancia: texto("coordinación") },
  cambios_significativos_del_pre: { descripcion: texto("cambio significativo") },
  contactos_de_emergencia: { telefono: texto("teléfono"), canal_alternativo: texto("canal alternativo") },
  capacitaciones_del_pre: { instructor: texto("instructor"), constancia: texto("constancia de la capacitación") },
  simulacros_del_pre: {
    resultados: texto("resultados"),
    participantes: [{ tipo: "organismo", nombre: texto("participante 0") }],
    acciones: [
      {
        descripcion: texto("acción 0"),
        responsable: texto("responsable 0"),
        vence: null,
        estado: "cumplida",
        evidencia: { referencia: texto("evidencia 0"), huella: null },
      },
      {
        descripcion: texto("acción 1"),
        responsable: texto("responsable 1"),
        vence: "2027-08-01",
        estado: "pendiente",
        evidencia: null,
      },
    ],
  },
};
const VALORES_DE_LA_GENERAL = { ...VALORES, ...VALORES_DEL_PLAN };

/**
 * Las reservadas que además marca la migración (T1-473 y T1-532): sin los reservados no salen ni como «[reservado]», y la exportación
 * general tampoco las lleva con el rol. Solo salen en el expediente con `incluirReservados`.
 */
const MARCADAS_EN_LA_MIGRACION = [
  "sucesos.descarte_de_hecho_relevante",
  "relojes_del_suceso.fundamento_del_descarte",
  "textos_de_la_auditoria.texto",
];
const marcada = (tabla: string, columna: string) => MARCADAS_EN_LA_MIGRACION.includes(`${tabla}.${columna}`);

/** Las huellas de los textos reservados, que tampoco salen (`plan/decisiones.md`, 2026-12-01). */
const HUELLAS = [
  "comunicaciones_del_suceso",
  "avisos_del_suceso",
  "validaciones_de_difusion",
  "informes_de_investigacion",
  // Las del contenido de los documentos no reservados y las de sus firmas (T1-455).
  "versiones_de_documento",
  "firmas_de_documento",
];

/**
 * El contenido de los formularios /02 y /05 y de la constancia de escribano, con los nombres y los legajos del personal
 * (PETG, 06-221 y 06-224; SO-PE-001 V.3.3.4) y un valor corto, que se adivina a partir de su huella (T1-455). Se cargan
 * por la API, con las firmas que pide cada formulario.
 */
const DOCUMENTOS: { tipo: string; firmas: Cargo[]; contenido: Record<string, string> }[] = [
  {
    tipo: "informe_descarrilamiento",
    firmas: ["jefe_via_y_obras", "jefe_mecanica"],
    contenido: {
      conductor: "Zoilo Quiroga, legajo LEG-70221",
      jefe_de_tren: 'Eufemia "la Negra" Barrientos\nlegajo LEG-70222',
      guardas: "Cirilo Ledesma (LEG-70223)",
      inspectores: "Obdulia Farías (LEG-70224)",
    },
  },
  {
    tipo: "informe_incidente",
    firmas: ["referente_so"],
    contenido: { conductor: "Anacleto Maidana", legajo_conductor: "LEG-70551", ayudante: "Hilaria Sosa, LEG-70552" },
  },
  { tipo: "constancia_escribano", firmas: [], contenido: { escribano: "Teófilo Urtubey" } },
];

/** Los nombres y los legajos de `DOCUMENTOS`, sin comillas ni saltos de línea: se buscan tal cual en cada archivo. */
const PERSONAL = [
  ...["Quiroga", "Barrientos", "Ledesma", "Farías", "Maidana", "Hilaria", "Urtubey"],
  ...["LEG-70221", "LEG-70222", "LEG-70223", "LEG-70224", "LEG-70551", "LEG-70552"],
];

/** Todos los textos que hay adentro de un valor, también en un jsonb. */
const textosDe = (valor: unknown): string[] => {
  if (typeof valor === "string") return valor.includes("Ramón") ? [valor] : [];
  return valor && typeof valor === "object" ? Object.values(valor).flatMap(textosDe) : [];
};
const TEXTOS = textosDe(VALORES_DE_LA_GENERAL);

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (dato: string) => createHash("sha256").update(dato).digest("hex");

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** El suceso con una fila en cada tabla que tiene algo reservado, cargado por la API. */
async function cargar(): Promise<string> {
  const crear = (url: string, cuerpo: unknown) => ok(pedir(A, "POST", url, cuerpo), 201);
  const { id } = await crear("/sucesos", {
    linea: "belgrano",
    ramal: "c3",
    km: 210.5,
    horaSuceso: "2027-07-08T06:00:00-03:00",
    horaConocimiento: "2027-07-08T06:10:00-03:00",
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
    conductor: { legajo: "L-1234" },
    jefeTren: { legajo: "L-5678" },
    origen: "Tucumán",
    destino: "Rosario",
    magnitud: { vagones: [], detalle: "Pedrada al parabrisas" },
    danosViaM: 0,
    clima: "Despejado",
    accesoVehicular: true,
    otrosDatos: "Sin pérdida de carga",
  });
  await crear(`/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
  const documento = await crear(`/sucesos/${id}/expediente/documentos`, {
    tipo: "acta_conjunta",
    contenido: { hecho: "Pedrada" },
  });
  await crear(`/sucesos/documentos/${documento.id}/versiones`, { contenido: { hecho: "Apedreo" }, motivo: "Corrige" });
  for (const { tipo, firmas, contenido } of DOCUMENTOS) {
    const cargado = await crear(`/sucesos/${id}/expediente/documentos`, { tipo, contenido });
    for (const cargo of firmas) {
      const quien: Usuario = { ...A, id: `u-exp-tot-${cargo}`, cargos: [{ cargo }] };
      const firma = pedir(quien, "POST", `/sucesos/documentos/${cargado.id}/firmas`, { firmante: cargo, version: 1 });
      await ok(firma, 201);
    }
  }
  await crear(`/sucesos/${id}/evidencias`, {
    archivo: {
      tipo: "application/pdf",
      contenido: Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(64)]).toString("base64"),
    },
    capturadaEn: "2027-07-08T06:30:00-03:00",
    descripcion: "Acta",
  });
  const dano = await crear(`/sucesos/${id}/dano`, { descripcion: "Cerco roto" });
  await crear(`/sucesos/danos/${dano.id}/bienes`, { tipo: "cerco", descripcion: "Cerco", km: 210.5 });
  const { comunicaciones } = await ok(pedir(A, "GET", `/sucesos/${id}/comunicaciones`));
  await crear(`/sucesos/${id}/comunicaciones`, {
    tipo: "hecho_relevante",
    huella: comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante").huella,
    canal: "correo_electronico",
    enviadaEn: "2027-07-08T11:30:00-03:00",
    envios: [
      { destino: "concedente", destinatario: "mesa@concedente.gob.ar" },
      { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar" },
    ],
  });
  await crear(`/sucesos/${id}/avisos`, {
    tipo: "derivacion",
    destino: "policia",
    destinatario: "Comisaría 3ra",
    canal: "telefono",
    enviadoEn: "2027-07-08T06:20:00-03:00",
    texto: "Pedrada al tren",
  });
  await crear(`/sucesos/${id}/validaciones-de-difusion`, { destino: "operadores_ramal", texto: "Pedrada al tren" });
  await crear(`/sucesos/${id}/convenio-de-pasajeros`, { convenio: "salta-2025", tren: "Tren 101" });
  const demanda = await crear(`/sucesos/${id}/demandas`, {
    tipo: "reclamo",
    referencia: "Reclamo 1234/2027",
    recibidaEn: "2027-07-08T09:00:00-03:00",
  });
  await crear(`/sucesos/demandas/${demanda.id}/aviso`, {
    enviadoEn: "2027-07-08T10:00:00-03:00",
    medio: "carta_documento",
    destinatario: "SOFSE",
    copia: { nombre: "reclamo.pdf", huella: "a".repeat(64) },
    constancia: { referencia: "CD 1", huella: "b".repeat(64) },
  });
  const informe = await crear(`/sucesos/${id}/investigacion`, { causas: ["Apedreo"], conclusiones: "Tercero" });
  await crear(`/sucesos/${id}/medidas`, {
    origen: "investigacion",
    descripcion: "Alambrar",
    responsable: "Jefe de Vía y Obras",
    vence: "2027-08-31",
  });
  await ok(pedir(A, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }));
  const editado = await ok(pedir(A, "PATCH", `/sucesos/${id}`, { version: 1, otrosDatos: "Sin otros daños" }));
  const informado = await ok(pedir(A, "POST", `/sucesos/${id}/informar`, { version: editado.version }));
  await crear(`/sucesos/${id}/normalizacion`, {
    normalizadoEn: "2027-07-08T08:00:00-03:00",
    version: informado.version,
  });
  return id;
}

/** Una fila en cada tabla del plan de respuesta que tiene algo reservado, por la API. */
async function cargarPlan() {
  const crear = (url: string, cuerpo: unknown) => ok(pedir(A, "POST", url, cuerpo), 201);
  const plan = "/sucesos/plan-de-respuesta";
  const linea = "belgrano";
  await crear(`${plan}/cambios-significativos`, {
    linea,
    tipo: "operacion",
    descripcion: "Nuevo horario",
    ocurridoEl: "2027-05-02",
  });
  const version = await crear(`${plan}/versiones`, {
    linea,
    titulo: "Plan de respuesta",
    documento: "PRE-1",
    revisadaEl: "2027-06-01",
    motivo: "Revisión anual",
    responsable: "Jefe de UP",
    vigenteDesde: "2027-06-10",
  });
  await crear(`${plan}/versiones/${version.id}/coordinaciones`, {
    operador: "Operador Norte",
    coordinadaEl: "2027-06-05",
    constancia: "Acta 1",
  });
  await crear("/sucesos/contactos-de-emergencia", {
    linea,
    ramal: "c3",
    tipo: "centro_de_control",
    nombre: "Centro de control",
    telefono: "0800-111",
    canalAlternativo: "Canal 5",
  });
  await crear(`${plan}/simulacros`, {
    linea,
    ramal: "c3",
    km: 120.5,
    fecha: "2027-05-10",
    escenario: "Derrame",
    participantes: [{ tipo: "organismo", nombre: "Bomberos" }],
    resultados: "Bien",
    acciones: [],
  });
  await crear(`${plan}/personal`, { linea, legajo: "PRE-1", nombre: "Eva", categoria: "operativo" });
  await crear(`${plan}/capacitaciones`, {
    linea,
    fecha: "2027-05-02",
    contenido: "Roles",
    instructor: "Jefe de UP",
    asistentes: ["PRE-1"],
    constancia: "Acta 2",
  });
}

/** Escribe `VALORES_DE_LA_GENERAL` en todas las filas del escenario, saltando los triggers de inalterabilidad. */
async function escribirValores() {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    // La base solo acepta `autoridad` en una medida que ordenó otra autoridad; el informe necesita una de la investigación.
    await cliente.query(
      "update sucesos.medidas_del_suceso set origen = 'otra_autoridad', autoridad = 'Juzgado', informe_id = null",
    );
    for (const [tabla, columnas] of Object.entries(VALORES_DE_LA_GENERAL)) {
      const nombres = Object.keys(columnas);
      const { rowCount } = await cliente.query(
        `update sucesos.${tabla} set ${nombres.map((c, i) => `${c} = $${i + 1}`).join(", ")}`,
        Object.values(columnas).map((v) => (typeof v === "string" ? v : JSON.stringify(v))),
      );
      expect(rowCount, tabla).toBeGreaterThan(0);
    }
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

type Fila = Record<string, string | null>;
type Archivo = { archivo: string; contenido: string; codificacion: "utf8" | "base64" };
type Exportacion = {
  manifiesto: {
    tablas: { tabla: string; archivo: string; huella: string; columnas: string[] }[];
    archivos: { archivo: string; huella: string }[];
    excluidos: { columnas: string[] };
  };
  archivos: Archivo[];
};

const contenidoDe = (exportacion: Exportacion, archivo: string) => {
  const encontrado = exportacion.archivos.find((a) => a.archivo === archivo);
  if (!encontrado) throw new Error(`La exportación no tiene ${archivo}`);
  return encontrado.contenido;
};
const filas = (exportacion: Exportacion, tabla: string): Fila[] =>
  JSON.parse(contenidoDe(exportacion, `${tabla}.json`));
const expediente = (usuario: Usuario, cambios: Record<string, unknown> = {}): Promise<Exportacion> =>
  ok(pedir(usuario, "POST", `/sucesos/${suceso}/exportacion`, { ...PEDIDO, ...cambios }));

type Contenido = { versionId: string; documentoId: string; numero: number; contenido: Record<string, string> };

/** El contenido de cada versión, por el tipo de su documento. El acta tiene dos versiones: queda la última. */
function contenidosPorTipo(exportacion: Exportacion) {
  const contenidos: Contenido[] = JSON.parse(contenidoDe(exportacion, "contenidos_de_documentos.json"));
  const tipos = new Map(filas(exportacion, "documentos_del_suceso").map((d) => [d.id, d.tipo]));
  return { contenidos, porTipo: new Map(contenidos.map((c) => [tipos.get(c.documentoId), c])) };
}

/** Verifica las tablas del paquete recibido con `verificarExportacion` de @crm/db, en una carpeta temporal. */
async function verificarTablas(exportacion: Exportacion) {
  const carpeta = await mkdtemp(path.join(tmpdir(), "crm-sucesos-reservado-"));
  try {
    for (const { archivo, contenido, codificacion } of exportacion.archivos) {
      await writeFile(path.join(carpeta, archivo), Buffer.from(contenido, codificacion));
    }
    return await verificarExportacion(carpeta);
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}

const auditadas = async () =>
  (
    await sql<{ actor: string; despues: Record<string, unknown> }>`
      select actor, despues from auditoria.registro
      where recurso = ${`sucesos.suceso/${suceso}`} and accion = 'exportar' order by secuencia`.execute(entorno.db)
  ).rows;

let suceso: string;
let huellas: string[];

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true, empresaConcesionaria: A.empresa });
  suceso = await cargar();
  await cargarPlan();
  await escribirValores();
  huellas = [];
  for (const tabla of HUELLAS) {
    const { rows } = await sql<{ huella: string }>`
      select huella from ${sql.table(`sucesos.${tabla}`)} where huella is not null`.execute(entorno.db);
    expect(rows.length, tabla).toBeGreaterThan(0);
    huellas.push(...rows.map((r) => r.huella));
  }
}, 120_000);

afterAll(() => entorno?.cerrar());

/** Ningún archivo del paquete lleva un texto reservado ni su huella, tampoco el manifiesto. */
function nadaReservado(exportacion: Exportacion) {
  for (const { archivo, contenido, codificacion } of exportacion.archivos) {
    const crudo = codificacion === "base64" ? Buffer.from(contenido, "base64").toString("latin1") : contenido;
    // Los tres están en todos los valores y no hace falta escaparlos para buscarlos.
    for (const parte of ["Ramón", "Ortiz", "20.111.222", ...PERSONAL, ...huellas]) {
      expect(crudo, archivo).not.toContain(parte);
    }
  }
}

/** Cada campo reservado salió como «[reservado]», con los jsonb redactados por ruta. */
function todoMarcado(exportacion: Exportacion, valores = VALORES) {
  for (const [tabla, columnas] of Object.entries(valores)) {
    const recibidas = filas(exportacion, tabla);
    expect(recibidas.length, tabla).toBeGreaterThan(0);
    for (const fila of recibidas) {
      for (const [columna, valor] of Object.entries(columnas)) {
        if (marcada(tabla, columna)) expect(Object.keys(fila), tabla).not.toContain(columna);
        else if (typeof valor === "string") expect(fila[columna], `${tabla}.${columna}`).toBe(RESERVADO);
      }
    }
  }
  const [s] = filas(exportacion, "sucesos");
  // El resto del objeto sale igual: solo cambia la ruta reservada.
  expect(JSON.parse(s?.magnitud ?? "")).toEqual({
    vagones: [{ numero: "V-101", posicion: 3, estado: "Volcado" }],
    detalle: RESERVADO,
  });
  expect(JSON.parse(s?.no_aplica ?? "")).toEqual([
    { dato: "clima", fundamento: RESERVADO },
    { dato: "locomotora", fundamento: RESERVADO },
  ]);
  const [informe] = filas(exportacion, "informes_de_investigacion");
  expect(JSON.parse(informe?.causas ?? "")).toEqual([RESERVADO, RESERVADO]);
  for (const tabla of HUELLAS) {
    const conHuella = filas(exportacion, tabla).filter((f) => f.huella !== null);
    expect(conHuella.length, tabla).toBeGreaterThan(0);
    for (const fila of conHuella) expect(fila.huella, tabla).toBe(RESERVADO);
  }
}

/** La integridad se verifica con la huella de cada archivo ya redactado. */
function huellasDelManifiesto(exportacion: Exportacion) {
  for (const { archivo, huella } of [...exportacion.manifiesto.tablas, ...exportacion.manifiesto.archivos]) {
    const recibido = exportacion.archivos.find((a) => a.archivo === archivo);
    if (recibido?.codificacion !== "utf8") continue;
    expect(sha256(recibido.contenido), archivo).toBe(huella);
  }
}

describe("expediente para una autoridad: campos reservados", () => {
  it("REQ-SUC-017: el escenario tiene un valor en cada campo reservado, también en los del plan de respuesta", () => {
    const esperadas = Object.fromEntries(
      Object.entries(COLUMNAS_RESERVADAS).map(([tabla, campos]) => [
        tabla,
        [...new Set(campos.map((c) => c.split(/[.[]/)[0]))].sort(),
      ]),
    );
    const delEscenario: Record<string, string[]> = Object.fromEntries(
      Object.entries(VALORES_DE_LA_GENERAL).map(([tabla, columnas]) => [tabla, Object.keys(columnas)]),
    );
    for (const tabla of HUELLAS) delEscenario[tabla] = [...(delEscenario[tabla] ?? []), "huella"];
    for (const columnas of Object.values(delEscenario)) columnas.sort();
    expect(delEscenario).toEqual(esperadas);
  });

  it("REQ-SUC-017: sin incluirReservados, con el rol de datos reservados o sin él, cada campo sale como «[reservado]», su huella tampoco sale y la del manifiesto verifica", async () => {
    for (const usuario of [A, A_RESERVADOS]) {
      for (const cambios of [{}, { incluirReservados: false }]) {
        const exportacion = await expediente(usuario, cambios);
        todoMarcado(exportacion);
        nadaReservado(exportacion);
        huellasDelManifiesto(exportacion);
      }
      expect((await auditadas()).at(-1)).toMatchObject({
        actor: `usuario:${usuario.id}`,
        despues: { autoridad: RESERVADO, motivo: RESERVADO, incluyeReservados: false },
      });
      const { autoridad, motivo } = PEDIDO;
      expect(await entorno.textosGuardados((await auditadas()).at(-1)?.despues)).toEqual({ autoridad, motivo });
    }
  });

  it("REQ-SUC-017: en CSV, sin incluirReservados, tampoco sale ninguno y las huellas verifican", async () => {
    const exportacion = await expediente(A_RESERVADOS, { formato: "csv" });
    nadaReservado(exportacion);
    huellasDelManifiesto(exportacion);
    const informes = contenidoDe(exportacion, "informes_de_investigacion.csv");
    expect(informes).toContain('"[""[reservado]"",""[reservado]""]"');
    expect(contenidoDe(exportacion, "sucesos.csv")).toContain('""detalle"":""[reservado]""');
  });

  it("REQ-SUC-017: con incluirReservados salen todos completos, sin omisiones, y queda auditado con la autoridad y el motivo", async () => {
    const antes = (await auditadas()).length;
    const exportacion = await expediente(A_RESERVADOS, { incluirReservados: true });
    for (const [tabla, columnas] of Object.entries(VALORES)) {
      const recibidas = filas(exportacion, tabla);
      expect(recibidas.length, tabla).toBeGreaterThan(0);
      for (const fila of recibidas) {
        for (const [columna, valor] of Object.entries(columnas)) {
          const recibido = fila[columna] ?? "";
          expect(typeof valor === "string" ? recibido : JSON.parse(recibido), `${tabla}.${columna}`).toEqual(valor);
        }
      }
    }
    const todo = exportacion.archivos.map((a) => a.contenido).join("\n");
    expect(todo).not.toContain(RESERVADO);
    for (const huella of huellas) expect(todo).toContain(huella);
    // Nada del plan de respuesta es del expediente.
    for (const tabla of Object.keys(VALORES_DEL_PLAN)) expect(filas(exportacion, tabla), tabla).toEqual([]);
    huellasDelManifiesto(exportacion);

    const registros = await auditadas();
    expect(registros).toHaveLength(antes + 1);
    expect(registros.at(-1)).toMatchObject({
      actor: `usuario:${A_RESERVADOS.id}`,
      despues: { autoridad: RESERVADO, motivo: RESERVADO, incluyeReservados: true },
    });
    const { autoridad, motivo } = PEDIDO;
    expect(await entorno.textosGuardados(registros.at(-1)?.despues)).toEqual({ autoridad, motivo });
    // La auditoría dice qué se entregó, nunca los valores (Ley 25.326).
    expect(JSON.stringify(registros.at(-1))).not.toContain("Ramón");
  });

  it("REQ-SUC-017: el expediente lleva el valor anterior de cada texto editado, y la autoridad y el motivo de los accesos no salen ni con los reservados", async () => {
    await expediente(A_RESERVADOS, { autoridad: "Juzgado a cargo de Eufrasia Togado", motivo: "Oficio Togado" });
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.textos_de_la_auditoria
      where suceso_id = ${suceso} and tipo = 'acceso'`.execute(entorno.db);
    expect(rows[0]?.n).toBeGreaterThan(0);
    for (const incluirReservados of [false, true]) {
      const exportacion = await expediente(A_RESERVADOS, { incluirReservados });
      expect(filas(exportacion, "textos_de_la_auditoria")).toEqual([
        expect.objectContaining({ tipo: "valor_anterior", recurso: `sucesos.suceso/${suceso}`, campo: "otrosDatos" }),
      ]);
      expect(JSON.stringify(exportacion)).not.toContain("Togado");
    }
  });

  it("REQ-SUC-017: incluirReservados sin el rol responde 403, y sin el motivo 422, sin paquete", async () => {
    const sinRol = await pedir(A, "POST", `/sucesos/${suceso}/exportacion`, { ...PEDIDO, incluirReservados: true });
    expect(sinRol.statusCode, sinRol.body).toBe(403);
    const sinMotivo = await pedir(A_RESERVADOS, "POST", `/sucesos/${suceso}/exportacion`, {
      ...PEDIDO,
      motivo: "  ",
      incluirReservados: true,
    });
    expect(sinMotivo.statusCode, sinMotivo.body).toBe(422);
    for (const r of [sinRol, sinMotivo]) expect(r.json()).not.toHaveProperty("archivos");
  });
});

describe("exportación general: los mismos campos reservados", () => {
  it("REQ-SUC-016: sin el rol, los mismos campos que en el expediente y los del plan de respuesta salen como «[reservado]»; con el rol, completos, salvo los que marca la migración, que no salen", async () => {
    const sinRol: Exportacion = await ok(pedir(A, "GET", "/sucesos/exportacion?formato=json"));
    todoMarcado(sinRol, VALORES_DE_LA_GENERAL);
    nadaReservado(sinRol);
    huellasDelManifiesto(sinRol);

    const conRol: Exportacion = await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json"));
    const recibidos = Object.entries(VALORES_DE_LA_GENERAL).flatMap(([tabla, columnas]) =>
      filas(conRol, tabla).flatMap((fila) =>
        Object.entries(columnas).flatMap(([columna, valor]) =>
          textosDe(typeof valor === "string" ? fila[columna] : JSON.parse(fila[columna] ?? "null")),
        ),
      ),
    );
    const soloEnElExpediente = MARCADAS_EN_LA_MIGRACION.map((nombre) => {
      const [tabla = "", columna = ""] = nombre.split(".");
      return VALORES[tabla]?.[columna];
    });
    const deLaGeneral = TEXTOS.filter((t) => !soloEnElExpediente.includes(t));
    expect(deLaGeneral).toHaveLength(TEXTOS.length - MARCADAS_EN_LA_MIGRACION.length);
    for (const esperado of deLaGeneral) expect(recibidos).toContain(esperado);
    expect(conRol.manifiesto.excluidos.columnas).toEqual(expect.arrayContaining(MARCADAS_EN_LA_MIGRACION));
    for (const parte of ["valor anterior", "(descarte)", "(reloj)"])
      expect(JSON.stringify(conRol)).not.toContain(parte);
  });
});

describe("contenido de los documentos no reservados", () => {
  /** Los dos caminos sin los datos reservados, en los dos formatos. */
  const sinReservados = async (): Promise<Exportacion[]> => [
    await expediente(A),
    await expediente(A_RESERVADOS),
    await expediente(A_RESERVADOS, { formato: "csv" }),
    await ok(pedir(A, "GET", "/sucesos/exportacion?formato=json")),
    await ok(pedir(A, "GET", "/sucesos/exportacion?formato=csv")),
  ];

  it("REQ-SUC-017: sin los reservados, ningún nombre ni legajo de los formularios /02 y /05 ni el del escribano sale en ningún archivo del paquete, tampoco la huella del contenido ni la de sus firmas, y el manifiesto verifica", async () => {
    // Las huellas que nadie tiene que poder comparar: las de las versiones y las de las firmas, leídas de la base.
    const { rows } = await sql<{ huella: string }>`
      select huella from sucesos.versiones_de_documento where suceso_id = ${suceso}
      union all select huella from sucesos.firmas_de_documento where suceso_id = ${suceso}`.execute(entorno.db);
    // Dos versiones del acta, una de cada documento y tres firmas.
    expect(rows).toHaveLength(2 + DOCUMENTOS.length + 3);
    for (const exportacion of await sinReservados()) {
      nadaReservado(exportacion);
      const todo = JSON.stringify(exportacion);
      for (const secreto of [...PERSONAL, ...rows.map((r) => r.huella), "Apedreo"]) expect(todo).not.toContain(secreto);
      huellasDelManifiesto(exportacion);
      expect(await verificarTablas(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
    }
  });

  it("REQ-SUC-017: sin los reservados siguen saliendo el tipo, la versión, las claves del contenido, las fechas y los firmantes", async () => {
    for (const exportacion of [await expediente(A), await ok(pedir(A, "GET", "/sucesos/exportacion?formato=json"))]) {
      const { contenidos, porTipo } = contenidosPorTipo(exportacion);
      expect(contenidos).toHaveLength(2 + DOCUMENTOS.length);
      expect(porTipo.get("acta_conjunta")).toMatchObject({ numero: 2, contenido: { hecho: RESERVADO } });
      const versiones = filas(exportacion, "versiones_de_documento");
      const firmas = filas(exportacion, "firmas_de_documento");
      for (const { tipo, contenido, firmas: firmantes } of DOCUMENTOS) {
        const exportado = porTipo.get(tipo);
        expect(exportado?.contenido, tipo).toEqual(
          Object.fromEntries(Object.keys(contenido).map((clave) => [clave, RESERVADO])),
        );
        const version = versiones.find((v) => v.id === exportado?.versionId);
        expect(version, tipo).toMatchObject({ numero: "1", huella: RESERVADO });
        expect(Date.parse(version?.registrado_en ?? ""), tipo).not.toBeNaN();
        const suyas = firmas.filter((f) => f.version_id === exportado?.versionId);
        expect(suyas.map((f) => f.firmante).sort(), tipo).toEqual([...firmantes].sort());
        for (const firma of suyas) {
          expect(firma).toMatchObject({ firmado_por: `usuario:u-exp-tot-${firma.firmante}`, huella: RESERVADO });
          expect(Date.parse(firma.firmado_en ?? ""), tipo).not.toBeNaN();
        }
      }
    }
  });

  it("REQ-SUC-017: con incluirReservados, o con el rol en la exportación general, el contenido sale completo con sus huellas y las de sus firmas", async () => {
    for (const exportacion of [
      await expediente(A_RESERVADOS, { incluirReservados: true }),
      await ok(pedir(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json")),
    ]) {
      const { contenidos, porTipo } = contenidosPorTipo(exportacion);
      expect(contenidos).toHaveLength(2 + DOCUMENTOS.length);
      const versiones = filas(exportacion, "versiones_de_documento");
      const firmas = filas(exportacion, "firmas_de_documento");
      for (const { tipo, contenido, firmas: firmantes } of DOCUMENTOS) {
        const exportado = porTipo.get(tipo);
        expect(exportado?.contenido, tipo).toEqual(contenido);
        const claves = Object.keys(contenido).sort();
        const huella = sha256(JSON.stringify(Object.fromEntries(claves.map((c) => [c, contenido[c]]))));
        expect(versiones.find((v) => v.id === exportado?.versionId)?.huella, tipo).toBe(huella);
        const suyas = firmas.filter((f) => f.version_id === exportado?.versionId);
        expect(
          suyas.map((f) => f.huella),
          tipo,
        ).toEqual(firmantes.map(() => huella));
      }
      huellasDelManifiesto(exportacion);
      expect(await verificarTablas(exportacion)).toEqual({ valida: true, alterados: [], faltantes: [] });
    }
  });
});

describe("clasificación de las columnas de texto de la exportación", () => {
  /** Tipos que no pueden llevar un texto escrito a mano; cualquier otro (text, text[], jsonb, un enum…) se clasifica. */
  const SIN_TEXTO = new Set(["timestamptz", "date", "bool", "int2", "int4", "int8", "numeric", "float8"]);

  /** Las columnas de texto que salen de verdad: las del manifiesto con todo, con su tipo en el catálogo. */
  async function columnasDeTexto(exportacion?: Exportacion) {
    const { manifiesto } = exportacion ?? (await expediente(A));
    const { rows } = await sql<{ tabla: string; columna: string; tipo: string }>`
      select c.relname as tabla, a.attname as columna, t.typname as tipo
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_type t on t.oid = a.atttypid
      where c.relnamespace = 'sucesos'::regnamespace and a.attnum > 0 and not a.attisdropped`.execute(entorno.db);
    const tipos = new Map(rows.map((r) => [`${r.tabla}.${r.columna}`, r.tipo]));
    return manifiesto.tablas
      .flatMap((t) => t.columnas.map((c) => `${t.tabla}.${c}`))
      .filter((c) => !SIN_TEXTO.has(tipos.get(c) ?? ""));
  }
  const nombres = (porTabla: Readonly<Record<string, readonly string[]>>) =>
    // Un jsonb con dos rutas reservadas es una sola columna.
    Object.entries(porTabla).flatMap(([tabla, campos]) => [
      ...new Set(campos.map((c) => `${tabla}.${c.split(/[.[]/)[0]}`)),
    ]);
  const comun = (columna: string) => {
    const nombre = columna.split(".")[1] ?? "";
    return UBICACION_E_IDS.includes(nombre) || QUIEN_LO_HIZO.includes(nombre);
  };

  it("REQ-SUC-017: toda columna de texto que sale está clasificada como reservada o pública, en una sola lista: una nueva sin clasificar falla acá", async () => {
    const clasificadas = [COLUMNAS_RESERVADAS, COLUMNAS_PUBLICAS].flatMap(nombres);
    expect(clasificadas.filter((c, i) => clasificadas.indexOf(c) !== i)).toEqual([]);
    expect(clasificadas.filter(comun)).toEqual([]);
    const sinClasificar = (await columnasDeTexto()).filter((c) => !comun(c) && !clasificadas.includes(c));
    expect(sinClasificar).toEqual([]);
  });

  it("REQ-SUC-017: las listas nombran columnas que existen y salen: ninguna quedó vieja ni con un nombre mal escrito", async () => {
    const deTexto = await columnasDeTexto();
    const inexistentes = [COLUMNAS_RESERVADAS, COLUMNAS_PUBLICAS].flatMap(nombres).filter((c) => !deTexto.includes(c));
    // Las que marca la migración no salen sin los reservados; con ellos, sí.
    expect(inexistentes).toEqual(MARCADAS_EN_LA_MIGRACION);
    const conReservados = await columnasDeTexto(await expediente(A_RESERVADOS, { incluirReservados: true }));
    expect(conReservados).toEqual(expect.arrayContaining(MARCADAS_EN_LA_MIGRACION));
  });
});
