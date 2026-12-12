// Exportación de los antecedentes ambientales en formato abierto con sus huellas verificables (REQ-AMB-021; contrato
// 24.3.3), con la exportación de @crm/db (T1-56): solo lo que está en el alcance de quien la pide, también en las tablas
// hijas, sin datos personales reservados y auditada. Contra PostgreSQL + PostGIS y S3 reales (ADR 0006) con
// `fastify.inject`. Datos de dos empresas y dos ramales.
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql, verificarExportacion } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;

const HOY = "2027-05-10T12:00:00-03:00";
const EXPORTACION = "/ambiente/exportacion";

const usuarioDe = (empresa: string, id: string, alcance: Partial<Usuario["alcance"]> = {}): Usuario => ({
  id,
  nombre: id,
  empresa,
  roles: ["concesionario"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION, ...alcance },
});

/** Carga lo de la empresa A en los ramales c3 y c14, y lo de la empresa B en c3. */
const A = usuarioDe("exp-a", "u-exp-a");
const B = usuarioDe("exp-b", "u-exp-b");
/** De la empresa A, solo el ramal c3: quien exporta en el escenario principal. */
const A_C3 = usuarioDe("exp-a", "u-exp-a-c3", { lineas: ["belgrano"], ramales: ["c3"] });

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const pdf = () => ({
  tipo: "application/pdf",
  contenido: enBase64(new TextEncoder().encode(`%PDF-1.4\n% exportacion ${++semilla}\n%%EOF\n`)),
});
const foto = (fechaHora: string, lon: number) => {
  const bytes = jpegConExif({ fechaHora, desfase: "-03:00", posicion: { lat: -26.75, lon }, relleno: ++semilla });
  return { bytes, cuerpo: { tipo: "image/jpeg", contenido: enBase64(bytes) } };
};

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(usuario: Usuario, url: string, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

type Cargado = { punto: string; fotoBytes: Uint8Array; inspeccion: string; pedido: string; reclamo: string };

/** Un punto con su foto, una inspección «no conforme» con su evidencia, un reclamo y un pedido con su documento. */
async function cargar(usuario: Usuario, ramal: "c3" | "c14"): Promise<Cargado> {
  const lon = ramal === "c3" ? -65.2 : -64.9;
  const imagen = foto("2027:01:10 10:30:00", lon);
  const punto = await crear(usuario, "/ambiente/linea-de-base/puntos", {
    linea: "belgrano",
    ramal,
    km: 5,
    descripcion: `Punto de ${usuario.empresa} en ${ramal}`,
    relevadoEl: "2027-01-10",
    fotos: [imagen.cuerpo],
  });
  const inspeccion = await crear(usuario, "/ambiente/inspecciones", {
    linea: "belgrano",
    ramal,
    km: 2.5,
    sitio: "traza",
    realizadaEl: "2027-04-10",
    responsable: "Inspección ambiental",
    ambito: "obra",
    aspecto: "residuos",
    resultado: "no_conforme",
    observaciones: "Residuos fuera del contenedor",
    evidencias: [foto("2027:04:10 10:30:00", lon).cuerpo],
  });
  const reclamo = await crear(usuario, "/ambiente/gestion-social/reclamos", {
    recibidoEl: "2027-04-10",
    linea: "belgrano",
    ramal,
    km: 2.5,
    reclamante: "Juana Vecina",
    contacto: "juana@example.com",
    canal: "nota",
    descripcion: "Ruido nocturno",
  });
  const pedido = await crear(usuario, "/ambiente/pedidos-de-informacion", {
    recibidoEn: "2027-05-03T10:00:00-03:00",
    requirente: "Gerencia de Medio Ambiente de la AC",
    asunto: "Mapas de la traza",
    plazo: { cantidad: 10, unidad: "dias_habiles" },
    linea: "belgrano",
    ramal,
  });
  await crear(usuario, `/ambiente/pedidos-de-informacion/${pedido.id}/documentos`, {
    origen: "subido",
    clase: "mapa",
    descripcion: "Plano de la traza",
    documento: pdf(),
  });
  return {
    punto: punto.id,
    fotoBytes: imagen.bytes,
    inspeccion: inspeccion.id,
    pedido: pedido.id,
    reclamo: reclamo.id,
  };
}

let aC3: Cargado;
let aC14: Cargado;
let bC3: Cargado;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
  aC3 = await cargar(A, "c3");
  aC14 = await cargar(A, "c14");
  bC3 = await cargar(B, "c3");
  await crear(A, "/ambiente/sgas/versiones", {
    vigenteDesde: "2027-01-15",
    responsable: "Ing. Ana Pérez",
    normasDeReferencia: ["Ley 25.675"],
    documento: pdf(),
  });
  await crear(A, "/ambiente/licencias", {
    autoridad: "Secretaría de Ambiente de Tucumán",
    numero: "DIA-9/2027",
    alcance: { tipo: "obra", linea: "belgrano", ramal: "c3", objeto: "Renovación de vía" },
    emitidaEl: "2026-06-01",
    venceEl: "2027-12-31",
    documento: pdf(),
  });
});

afterAll(() => entorno?.cerrar());

type Exportacion = {
  manifiesto: {
    formato: string;
    incluyeReservados: boolean;
    tablas: { tabla: string; archivo: string; filas: number; huella: string; columnas: string[] }[];
    excluidos: { tablas: string[]; columnas: string[] };
  };
  archivos: { archivo: string; contenido: string }[];
};

async function exportar(usuario: Usuario, formato: "csv" | "json" = "json"): Promise<Exportacion> {
  const respuesta = await pedir(usuario, "GET", `${EXPORTACION}?formato=${formato}`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

/** Las filas de una tabla de una exportación en JSON. */
const filas = (exportacion: Exportacion, tabla: string): Record<string, string | null>[] => {
  const archivo = exportacion.archivos.find((a) => a.archivo === `${tabla}.json`);
  if (!archivo) throw new Error(`falta ${tabla}.json`);
  return JSON.parse(archivo.contenido);
};

describe("exportación de los antecedentes ambientales", () => {
  it("REQ-AMB-021: incluye línea de base con fotos, SGAS, licencias, inspecciones, incidentes, pasivos y pedidos, con huellas", async () => {
    const exportacion = await exportar(A);
    const tablas = exportacion.manifiesto.tablas.map((t) => t.tabla);
    expect(tablas).toEqual(
      expect.arrayContaining([
        "puntos_linea_base",
        "pasivos_linea_base",
        "fotos_linea_base",
        "versiones_linea_base",
        "actos_ac_linea_base",
        "presentaciones_ac",
        "versiones_sgas",
        "licencias",
        "legajos_ambientales",
        "documentos_legajo",
        "pasivos_detectados",
        "remediaciones_pasivos",
        "evidencias_remediacion",
        "inspecciones_ambientales",
        "evidencias_inspeccion",
        "desvios_ambientales",
        "acciones_correctivas",
        "incidentes_ambientales",
        "medidas_contencion",
        "evidencias_medida_contencion",
        "retiros_residuos",
        "registros_sociales",
        "reclamos_comunidad",
        "pedidos_informacion",
        "documentos_pedido_informacion",
      ]),
    );
    // Cada foto sale con la huella de su archivo en el almacén: se verifica contra el archivo original.
    const fotos = filas(exportacion, "fotos_linea_base");
    expect(fotos.find((f) => f.punto_id === aC3.punto)).toMatchObject({
      huella: sha256(aC3.fotoBytes),
      clave: expect.any(String),
      version_archivo: expect.any(String),
    });
    expect(filas(exportacion, "versiones_sgas")).toHaveLength(1);
    expect(filas(exportacion, "licencias")).toHaveLength(1);
    // Cada archivo tiene la huella que dice el manifiesto.
    for (const { archivo, huella } of exportacion.manifiesto.tablas) {
      expect(sha256(exportacion.archivos.find((a) => a.archivo === archivo)?.contenido ?? "")).toBe(huella);
    }
  });

  it("REQ-AMB-021: las huellas son verificables: un archivo alterado hace fallar la verificación", async () => {
    const exportacion = await exportar(A, "csv");
    const carpeta = await mkdtemp(path.join(tmpdir(), "crm-ambiente-prueba-"));
    try {
      for (const { archivo, contenido } of exportacion.archivos)
        await writeFile(path.join(carpeta, archivo), contenido);
      expect(await verificarExportacion(carpeta)).toEqual({ valida: true, alterados: [], faltantes: [] });
      const puntos = exportacion.archivos.find((a) => a.archivo === "puntos_linea_base.csv");
      await writeFile(
        path.join(carpeta, "puntos_linea_base.csv"),
        (puntos?.contenido ?? "").replace("Punto de exp-a", "Punto cambiado"),
      );
      expect(await verificarExportacion(carpeta)).toEqual({
        valida: false,
        alterados: ["puntos_linea_base.csv"],
        faltantes: [],
      });
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  });

  it("REQ-AMB-021: solo sale lo del alcance de quien la pide, también en las tablas hijas", async () => {
    const exportacion = await exportar(A_C3);
    for (const { tabla, columnas } of exportacion.manifiesto.tablas) {
      if (!columnas.includes("empresa_id")) continue;
      for (const fila of filas(exportacion, tabla)) {
        expect(fila.empresa_id, `${tabla}`).toBe("exp-a");
        if (columnas.includes("ramal")) expect(fila.ramal, `${tabla}`).toBe("c3");
      }
    }
    // Raíces: solo lo de A en c3.
    expect(filas(exportacion, "puntos_linea_base").map((f) => f.id)).toEqual([aC3.punto]);
    expect(filas(exportacion, "inspecciones_ambientales").map((f) => f.id)).toEqual([aC3.inspeccion]);
    expect(filas(exportacion, "pedidos_informacion").map((f) => f.id)).toEqual([aC3.pedido]);
    // Hijas, por su camino hasta la raíz: ni lo de c14 ni lo de la empresa B.
    expect(filas(exportacion, "fotos_linea_base").map((f) => f.punto_id)).toEqual([aC3.punto]);
    expect(filas(exportacion, "evidencias_inspeccion").map((f) => f.inspeccion_id)).toEqual([aC3.inspeccion]);
    expect(filas(exportacion, "documentos_pedido_informacion").map((f) => f.pedido_id)).toEqual([aC3.pedido]);
    // Lo de toda la empresa (el SGAS) no lo ve quien está restringido a un ramal.
    expect(filas(exportacion, "versiones_sgas")).toEqual([]);
    const todo = JSON.stringify(exportacion.archivos);
    for (const ajeno of [aC14.punto, aC14.inspeccion, aC14.pedido, bC3.punto, bC3.inspeccion, bC3.pedido]) {
      expect(todo).not.toContain(ajeno);
    }

    // La empresa B no recibe nada de la A.
    const deB = await exportar(B);
    expect(filas(deB, "pedidos_informacion").map((f) => f.id)).toEqual([bC3.pedido]);
    expect(JSON.stringify(deB.archivos)).not.toContain("exp-a");
  });

  it("REQ-AMB-021: no incluye datos personales reservados y queda auditada", async () => {
    const exportacion = await exportar(A_C3);
    expect(exportacion.manifiesto.incluyeReservados).toBe(false);
    expect(exportacion.manifiesto.excluidos.columnas).toEqual(
      expect.arrayContaining(["reclamos_comunidad.contacto", "reclamos_comunidad.reclamante"]),
    );
    const [reclamo] = filas(exportacion, "reclamos_comunidad");
    expect(reclamo).toMatchObject({ id: aC3.reclamo });
    expect(reclamo).not.toHaveProperty("reclamante");
    expect(reclamo).not.toHaveProperty("contacto");
    expect(JSON.stringify(exportacion.archivos)).not.toContain("Juana Vecina");

    const { rows } = await sql<{ actor: string; despues: { formato: string; tablas: { huella: string }[] } }>`
      select actor, despues from auditoria.registro
      where recurso = 'ambiente.exportacion' and actor = 'usuario:u-exp-a-c3' order by secuencia`.execute(
      entorno.dbDuena,
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.at(-1)?.despues).toMatchObject({
      formato: "json",
      tablas: expect.arrayContaining([
        expect.objectContaining({
          huella: exportacion.manifiesto.tablas.find((t) => t.tabla === "puntos_linea_base")?.huella,
        }),
      ]),
    });
  });

  it("REQ-AMB-021: sin autenticarse no se exporta nada", async () => {
    const sinToken = await entorno.app.inject({ method: "GET", url: EXPORTACION });
    expect(sinToken.statusCode).toBe(401);
  });
});
