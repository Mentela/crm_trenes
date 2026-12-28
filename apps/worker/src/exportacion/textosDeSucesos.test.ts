// Los textos libres de sucesos en la exportación completa (T1-469; REQ-PLA-011; Ley 25.326, arts. 4 y 10; técnico 9.2.6),
// contra PostgreSQL y S3 reales (ADR 0006). Cada texto se carga por la API con un valor único y se busca en todos los
// archivos de dos paquetes: sin los datos reservados no está en ninguno, y con ellos está, así que la búsqueda encuentra.
import { createHash, randomUUID } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { GENESIS, huellaDeRegistro } from "@crm/auditoria";
import { type Kysely, sql, verificarExportacion } from "@crm/db";
import { HUELLAS_DE_TEXTOS_RESERVADOS, TEXTOS_LIBRES } from "@crm/sucesos/worker";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearTrabajoDeExportacionCompleta, type ManifiestoDelPaquete } from "./exportacionCompleta.ts";
import {
  abrirPaquete,
  archivosDe,
  type EntornoDeExportacion,
  filaDelPedido,
  leerCsv,
  leerTexto,
  logDePrueba,
  pedidoAprobado,
  prepararEntornoDeExportacion,
} from "./pruebas.test-utils.ts";
import { cargarTextosDeSucesos, type TextosDeSucesos } from "./sucesosPorLaApi.test-utils.ts";

const RESERVADO = "[reservado]";

type Paquete = { carpeta: string; manifiesto: ManifiestoDelPaquete; archivos: Map<string, Buffer> };

let entorno: EntornoDeExportacion;
let textos: TextosDeSucesos;
/** Por `tabla.columna`: las huellas que guarda la base. */
const huellas = new Map<string, string[]>();
let conReservados: Paquete;
let sinReservados: Paquete;

/** El trabajo lee con `crm_exportacion` y escribe el pedido con `crm_app`, como en el worker. */
async function exportar(incluyeReservados: boolean): Promise<Paquete> {
  const pedidoId = await pedidoAprobado(entorno.base, { incluyeReservados });
  const trabajo = crearTrabajoDeExportacionCompleta({
    databaseUrlExportacion: entorno.base.urlExportacion,
    almacen: entorno.almacen,
    vencimientoDias: 7,
    carpetaTemporal: entorno.temporales,
  });
  await trabajo.manejar(
    { pedidoId },
    {
      trabajoId: randomUUID(),
      db: entorno.base.dbApp as unknown as Kysely<object>,
      log: logDePrueba().log,
      senal: new AbortController().signal,
      intento: 1,
      ultimoIntento: true,
      apagando: () => false,
    },
  );
  const { clave, version } = await filaDelPedido(entorno.base, pedidoId);
  const carpeta = await abrirPaquete(entorno, clave ?? "", version ?? "");
  const archivos = new Map<string, Buffer>();
  for (const archivo of await archivosDe(carpeta)) archivos.set(archivo, await readFile(path.join(carpeta, archivo)));
  return { carpeta, manifiesto: JSON.parse(await leerTexto(carpeta, "manifiesto.json")), archivos };
}

beforeAll(async () => {
  entorno = await prepararEntornoDeExportacion();
  textos = await cargarTextosDeSucesos(entorno);
  for (const [tabla, columnas] of Object.entries(HUELLAS_DE_TEXTOS_RESERVADOS)) {
    for (const columna of columnas) {
      const { rows } = await sql<{ valor: string }>`
        select ${sql.ref(columna)} as valor from ${sql.table(`sucesos.${tabla}`)}
        where ${sql.ref(columna)} is not null`.execute(entorno.base.db);
      huellas.set(`${tabla}.${columna}`, [...new Set(rows.map((r) => r.valor))]);
    }
  }
  conReservados = await exportar(true);
  sinReservados = await exportar(false);
}, 180_000);

afterAll(() => entorno?.cerrar());

/** El valor tal cual, en hexadecimal (como sale un `bytea`) o en base64, empiece donde empiece. */
function lleva(contenido: Buffer, valor: string): boolean {
  const bytes = Buffer.from(valor);
  const enBase64 = [0, 1, 2].map((corrido) => {
    const texto = Buffer.concat([Buffer.alloc(corrido), bytes])
      .toString("base64")
      .replace(/=+$/, "");
    // Sin los caracteres que dependen de lo que hay antes o después del valor.
    return texto.slice(corrido === 0 ? 0 : corrido + 1, -1);
  });
  return [valor, bytes.toString("hex"), ...enBase64].some((forma) => contenido.includes(forma));
}

const archivosCon = ({ archivos }: Paquete, valor: string) =>
  [...archivos].filter(([, contenido]) => lleva(contenido, valor)).map(([archivo]) => archivo);

/** Las filas de una tabla exportada, por el nombre de cada columna. */
function filas({ archivos }: Paquete, archivo: string): Record<string, string>[] {
  const [encabezado = [], ...resto] = leerCsv(archivos.get(archivo)?.toString("utf8") ?? "");
  expect(encabezado.length, archivo).toBeGreaterThan(0);
  return resto.map((fila) => Object.fromEntries(encabezado.map((columna, i) => [columna, fila[i] ?? ""])));
}
/** El compromiso que lleva la auditoría, calculado como lo haría quien recibe, con el formato de modulos/sucesos/SPEC.md. */
function compromisoDe({ sal, huellas }: { sal: string; huellas: Record<string, string> }): string {
  const renglones = Object.keys(huellas)
    .sort()
    .map((nombre) => `${nombre}=${huellas[nombre]}`);
  const texto = ["crm-compromiso-de-huellas-v1", sal, ...renglones].map((renglon) => `${renglon}\n`).join("");
  return createHash("sha256").update(texto).digest("hex");
}
/** La sal y las huellas de una fila de la tabla reservada, que solo sale en el paquete con los reservados. */
function guardadasEn(id: string): { sal: string; huellas: Record<string, string> } {
  const fila = filas(conReservados, "sucesos/huellas_de_la_auditoria.csv").find((f) => f.id === id);
  expect(fila?.sal).toMatch(/^[0-9a-f]{64}$/);
  return { sal: fila?.sal ?? "", huellas: JSON.parse(fila?.huellas ?? "{}") };
}
const columnasDe = ({ manifiesto }: Paquete, esquema: string, tabla: string) =>
  manifiesto.esquemas.find((m) => m.esquema === esquema)?.tablas.find((t) => t.tabla === tabla)?.columnas ?? [];
const excluidas = ({ manifiesto }: Paquete, esquema: string) =>
  manifiesto.esquemas.find((m) => m.esquema === esquema)?.excluidos.columnas ?? [];
const tratadas = ({ manifiesto }: Paquete, esquema: string) =>
  manifiesto.esquemas.find((m) => m.esquema === esquema)?.columnasTratadas ?? [];

const CAMPOS = Object.entries(TEXTOS_LIBRES).flatMap(([tabla, campos]) => campos.map((campo) => ({ tabla, campo })));
const HUELLAS = Object.entries(HUELLAS_DE_TEXTOS_RESERVADOS).flatMap(([tabla, columnas]) =>
  columnas.map((columna) => ({ tabla, columna })),
);
/** Lo que la auditoría lleva del descarte de un hecho relevante: la referencia a su fundamento y el compromiso (T1-532). */
function descarteAuditado(paquete: Paquete) {
  const descartes = filas(paquete, "auditoria/registro.csv").filter((r) => r.accion === "descartar-hecho-relevante");
  expect(descartes).toHaveLength(1);
  return JSON.parse(descartes[0]?.despues || "{}");
}
/** La auditoría, que sale entera también cuando el paquete va sin los reservados. */
const EXCEPCION = ["auditoria/registro.csv"];

describe("cada texto libre de sucesos en el paquete", () => {
  it("REQ-PLA-011: el escenario cargó por la API un valor en cada campo de TEXTOS_LIBRES y hay una huella en cada columna de HUELLAS_DE_TEXTOS_RESERVADOS", () => {
    expect([...textos.porCampo.keys()].sort()).toEqual(CAMPOS.map(({ tabla, campo }) => `${tabla}.${campo}`).sort());
    for (const [columna, valores] of huellas) expect(valores.length, columna).toBeGreaterThan(0);
    expect(textos.personal.length).toBeGreaterThan(10);
  });

  it("REQ-PLA-011: el paquete no tiene comprimidos, PDF ni otros archivos donde un texto no se vería al buscarlo", () => {
    for (const paquete of [conReservados, sinReservados]) {
      expect(paquete.archivos.size).toBeGreaterThan(50);
      for (const [archivo, contenido] of paquete.archivos) {
        expect(archivo).toMatch(/\.csv$|(^|\/)manifiesto\.json$/);
        // UTF-8 válido y sin bytes nulos: ni un ZIP, ni un gzip, ni un PDF con contenido comprimido lo son.
        expect(Buffer.from(contenido.toString("utf8")).equals(contenido), archivo).toBe(true);
        expect(contenido.includes(0), archivo).toBe(false);
        expect(contenido.subarray(0, 4).toString("latin1"), archivo).not.toBe("%PDF");
      }
    }
  });

  it("REQ-PLA-011: la búsqueda encuentra un valor tal cual, en hexadecimal y en base64", () => {
    const valor = "zqabcdefghijklmn";
    for (const relleno of ["", "x", "xy", "xyz"]) {
      for (const forma of ["utf8", "hex", "base64"] as const) {
        const escrito = Buffer.from(`${relleno}${valor}${relleno}`).toString(forma);
        expect(lleva(Buffer.from(`a,${escrito},b`), valor), `${forma} ${relleno}`).toBe(true);
      }
    }
    expect(lleva(Buffer.from("otra cosa"), valor)).toBe(false);
  });

  for (const { tabla, campo } of CAMPOS) {
    const nombre = `${tabla}.${campo}`;
    const columna = campo.split(/[.[]/)[0] ?? "";
    it(`REQ-PLA-011: sin los reservados, ${nombre} no está en ningún archivo y el manifiesto lo dice; con ellos sale`, () => {
      const valores = textos.porCampo.get(nombre) ?? [];
      expect(valores.length).toBeGreaterThan(0);
      for (const valor of valores) {
        expect(archivosCon(conReservados, valor)).toContain(`sucesos/${tabla}.csv`);
        expect(archivosCon(sinReservados, valor)).toEqual([]);
      }
      expect(
        filas(conReservados, `sucesos/${tabla}.csv`).some((f) => valores.some((v) => f[columna]?.includes(v))),
      ).toBe(true);
      if (columna === campo) {
        // Un texto que es la columna entera: la columna no sale.
        expect(columnasDe(sinReservados, "sucesos", tabla)).not.toContain(columna);
        expect(excluidas(sinReservados, "sucesos")).toContain(`${tabla}.${columna}`);
      } else {
        // Una parte de un jsonb: sale el resto, con la marca en su lugar.
        expect(tratadas(sinReservados, "sucesos")).toContain(`${tabla}.${columna}`);
        expect(filas(sinReservados, `sucesos/${tabla}.csv`).some((f) => f[columna]?.includes(RESERVADO))).toBe(true);
      }
      expect(columnasDe(conReservados, "sucesos", tabla)).toContain(columna);
    });
  }

  for (const { tabla, columna } of HUELLAS) {
    it(`REQ-PLA-011: sin los reservados, la huella ${tabla}.${columna} no está en ningún archivo y el manifiesto lo dice; con ellos sale`, () => {
      const valores = huellas.get(`${tabla}.${columna}`) ?? [];
      expect(valores.length).toBeGreaterThan(0);
      for (const valor of valores) {
        expect(archivosCon(conReservados, valor)).toContain(`sucesos/${tabla}.csv`);
        expect(archivosCon(sinReservados, valor)).toEqual([]);
      }
      expect(columnasDe(sinReservados, "sucesos", tabla)).not.toContain(columna);
      expect(excluidas(sinReservados, "sucesos")).toContain(`${tabla}.${columna}`);
      expect(columnasDe(conReservados, "sucesos", tabla)).toContain(columna);
    });
  }

  // Contrato 24.3.1 y Ley 25.326 (T1-532).
  it("REQ-SUC-006 y REQ-PLA-011: sin los reservados, la auditoría dice que hubo un fundamento del descarte y no cuál; con ellos, su referencia lleva al texto y el compromiso se comprueba", () => {
    const { fundamento, textosGuardados, huellasGuardadas } = descarteAuditado(sinReservados);
    expect(fundamento).toBe(RESERVADO);
    expect(textosGuardados).toEqual([{ campo: "fundamento", id: expect.stringMatching(/^tau_/) }]);
    const { id } = textosGuardados[0];
    const texto = filas(conReservados, "sucesos/textos_de_la_auditoria.csv").find((f) => f.id === id)?.texto ?? "";
    expect(texto).toContain(textos.fundamentoDelDescarte);
    // Es el mismo, entero, que está en el suceso.
    expect(filas(conReservados, "sucesos/sucesos.csv").map((s) => s.descarte_de_hecho_relevante)).toContain(texto);
    expect(filas(sinReservados, "sucesos/textos_de_la_auditoria.csv").some((f) => f.id === id && !("texto" in f))).toBe(
      true,
    );
    const { sal, huellas } = guardadasEn(huellasGuardadas.id);
    expect(huellas).toEqual({ fundamento: createHash("sha256").update(texto).digest("hex") });
    expect(compromisoDe({ sal, huellas })).toBe(huellasGuardadas.compromiso);
    expect(archivosCon(sinReservados, huellasGuardadas.compromiso)).toEqual(EXCEPCION);
    for (const oculto of [sal, huellas.fundamento ?? ""]) expect(archivosCon(sinReservados, oculto)).toEqual([]);
  });

  it("REQ-PLA-011: los nombres y los legajos de los formularios /02 y /05, del padrón y de las personas del suceso, tampoco", () => {
    for (const valor of textos.personal) {
      expect(archivosCon(conReservados, valor).length, valor).toBeGreaterThan(0);
      expect(archivosCon(sinReservados, valor), valor).toEqual([]);
    }
  });

  it("REQ-PLA-011: el resto de un jsonb con una parte reservada sale igual, y con los reservados sale entero", () => {
    const de = (paquete: Paquete, tabla: string, columna: string) =>
      filas(paquete, `sucesos/${tabla}.csv`).map((f) => JSON.parse(f[columna] || "null"));
    const noAplica = de(sinReservados, "sucesos", "no_aplica").filter((lista) => lista.length > 0);
    expect(noAplica).toEqual([["clima", "tren"].map((dato) => ({ dato, fundamento: RESERVADO }))]);
    expect(de(sinReservados, "sucesos", "magnitud")).toContainEqual({ vagones: [], detalle: RESERVADO });
    const [acciones] = de(sinReservados, "simulacros_del_pre", "acciones");
    const comun = { descripcion: RESERVADO, responsable: RESERVADO, vence: "2027-08-01" };
    expect(acciones).toEqual([
      { ...comun, estado: "cumplida", evidencia: { referencia: RESERVADO, huella: "c".repeat(64) } },
      { ...comun, estado: "pendiente", evidencia: null },
    ]);
    for (const [tabla, columna] of [
      ["sucesos", "no_aplica"],
      ["sucesos", "magnitud"],
      ["simulacros_del_pre", "acciones"],
    ] as const) {
      expect(JSON.stringify(de(conReservados, tabla, columna))).not.toContain(RESERVADO);
    }
  });
});

describe("las copias fuera de las tablas de sucesos", () => {
  it("REQ-PLA-011: los datos con que se emitió un informe, que llevan causas y medidas, y su huella no salen sin los reservados", () => {
    const [causa = ""] = textos.porCampo.get("informes_de_investigacion.causas[]") ?? [];
    expect(archivosCon(conReservados, causa)).toContain("informes/emitidos.csv");
    expect(excluidas(sinReservados, "informes")).toEqual(["emitidos.datos", "emitidos.huella_datos"]);
    const emitidos = filas(conReservados, "informes/emitidos.csv");
    expect(emitidos).toHaveLength(2);
    const documentos = filas(conReservados, "sucesos/documentos_a_la_cnrt.csv");
    expect(documentos.map((d) => d.tipo).sort()).toEqual(["parte_diario", "registro_semestral"]);
    const emitido = (tipo: string) => {
      const id = documentos.find((d) => d.tipo === tipo)?.id ?? "";
      const huella = emitidos.find((e) => e.id === id)?.huella_datos ?? "";
      expect(huella, tipo).toMatch(/^[0-9a-f]{64}$/);
      return { id, huella };
    };
    // El parte diario no lleva textos escritos a mano: la auditoría de la emisión también lleva su huella, y sale entera
    // para que la cadena se pueda verificar.
    expect(archivosCon(sinReservados, emitido("parte_diario").huella)).toEqual(["auditoria/registro.csv"]);
    // El registro semestral sí: la auditoría lleva un compromiso, que se comprueba con la sal (T1-501).
    const { id, huella } = emitido("registro_semestral");
    expect(archivosCon(conReservados, huella)).toContain("informes/emitidos.csv");
    expect(archivosCon(sinReservados, huella)).toEqual([]);
    const emision = filas(sinReservados, "auditoria/registro.csv").find(
      (r) => r.accion === "emitir" && r.recurso === `sucesos.documento-a-la-cnrt/${id}`,
    );
    const { huellasGuardadas } = JSON.parse(emision?.despues || "{}");
    const { sal, huellas } = guardadasEn(huellasGuardadas.id);
    expect(huellas).toEqual({ datos: huella });
    expect(compromisoDe({ sal, huellas })).toBe(huellasGuardadas.compromiso);
    expect(archivosCon(sinReservados, sal)).toEqual([]);
  });

  it("REQ-PLA-011: el manifiesto que guarda un pedido con los reservados no sale en una exportación sin ellos", () => {
    const pedidos = filas(sinReservados, "exportacion/pedidos.csv");
    const anterior = pedidos.find((p) => p.id === conReservados.manifiesto.pedidoId);
    expect(anterior).toMatchObject({ incluye_reservados: "true", manifiesto: JSON.stringify(RESERVADO) });
    expect(tratadas(sinReservados, "exportacion")).toEqual(["pedidos.manifiesto"]);
    // Con él se va la huella de un archivo que solo estaba ahí: el de los informes, con los datos reservados adentro.
    const { archivos } = conReservados.manifiesto;
    const deInformes = archivos.find((a) => a.ruta === "informes/emitidos.csv")?.sha256 ?? "";
    expect(archivosCon(conReservados, deInformes)).toEqual(["informes/manifiesto.json", "manifiesto.json"]);
    expect(archivosCon(sinReservados, deInformes)).toEqual([]);
  });

  // Tampoco en la auditoría (Ley 25.326, arts. 4, 9 y 10; T1-498): los cuatro valores están en la tabla de textos de
  // ambiente, también los del alta, que se editaron, y esa tabla solo sale con los reservados.
  it("REQ-PLA-011: quien hizo un reclamo de ambiente y su contacto, sin los reservados, no están en ningún archivo, tampoco en la auditoría", () => {
    const { anteriores, vigentes } = textos.reclamo;
    for (const valor of vigentes)
      expect(archivosCon(conReservados, valor)).toContain("ambiente/reclamos_comunidad.csv");
    for (const valor of [...anteriores, ...vigentes]) {
      expect(archivosCon(conReservados, valor)).toContain("ambiente/textos_de_la_auditoria.csv");
      expect(archivosCon(sinReservados, valor)).toEqual([]);
    }
    // Las mismas que fija `modulos/ambiente/src/db/textosDeLaAuditoria.test.ts`.
    expect(excluidas(sinReservados, "ambiente")).toEqual([
      "acciones_correctivas.analisis_de_causa",
      "acciones_correctivas.descripcion",
      "acciones_correctivas.responsable",
      "asignaciones_legajo.objeto",
      "avisos_seguridad_trabajo.constancia",
      "avisos_seguridad_trabajo.destinatario",
      "comunicaciones_pasivo.huella",
      "comunicaciones_pasivo.texto",
      "comunicaciones_pasivo.texto_huella",
      "documentos_legajo.descripcion",
      "documentos_pedido_informacion.descripcion",
      "evidencias_accion_correctiva.descripcion",
      "evidencias_inspeccion.descripcion",
      "evidencias_medida_contencion.descripcion",
      "evidencias_remediacion.descripcion",
      "incidentes_ambientales.impacto_descripcion",
      "inspecciones_ambientales.responsable",
      "inspecciones_ambientales.sitio_nombre",
      "legajos_ambientales.cuit",
      "legajos_ambientales.razon_social",
      "licencias.objeto",
      "licencias.objeto_clave",
      "medidas_contencion.descripcion",
      "medidas_contencion.responsable",
      "pedidos_informacion.asunto",
      "pedidos_informacion.requirente",
      "reclamos_comunidad.contacto",
      "reclamos_comunidad.descripcion",
      "reclamos_comunidad.reclamante",
      "reclamos_comunidad.respuesta",
      "registros_sociales.asunto",
      "registros_sociales.partes",
      "remediaciones_pasivos.acciones",
      "remediaciones_pasivos.responsable",
      "respuestas_pedido_informacion.huella",
      "respuestas_pedido_informacion.texto",
      "respuestas_pedido_informacion.texto_huella",
      "retiros_residuos.destino",
      "retiros_residuos.obra",
      "retiros_residuos.transportista",
      "textos_de_la_auditoria.texto",
      "verificaciones_eficacia.observaciones",
      "versiones_sgas.responsable",
    ]);
  });

  // Ley 25.326, art. 4: con la huella de un archivo que lleva datos de personas se puede probar un nombre (T1-501).
  it("REQ-PLA-011: de una exportación de sucesos hecha con los reservados, la auditoría lleva un compromiso que se comprueba con la sal, y ni la sal ni la huella de un archivo salen sin ellos", () => {
    const exportaciones = filas(sinReservados, "auditoria/registro.csv")
      .filter((r) => r.accion === "exportar" && r.recurso?.startsWith("sucesos."))
      .map((r) => JSON.parse(r.despues ?? "{}"));
    expect(exportaciones.map((e) => [e.incluyeReservados, e.textosLibres])).toEqual([
      [true, undefined],
      [false, "completos"],
    ]);
    const versiones = conReservados.archivos.get("sucesos/versiones_de_documento.csv") ?? "";
    const huella = createHash("sha256").update(versiones).digest("hex");
    expect(exportaciones[0].tablas).toContainEqual({ tabla: "versiones_de_documento", filas: 4 });
    for (const { huellasGuardadas } of exportaciones) {
      const { sal, huellas } = guardadasEn(huellasGuardadas.id);
      expect(compromisoDe({ sal, huellas })).toBe(huellasGuardadas.compromiso);
      const conOtra = { ...huellas, "versiones_de_documento.csv": "0".repeat(64) };
      expect(compromisoDe({ sal, huellas: conOtra })).not.toBe(huellasGuardadas.compromiso);
      expect(archivosCon(conReservados, sal)).toEqual(["sucesos/huellas_de_la_auditoria.csv"]);
      expect(archivosCon(sinReservados, sal)).toEqual([]);
    }
    // La huella sale del archivo exportado, no de la tabla: es la que se comprometió.
    expect(guardadasEn(exportaciones[0].huellasGuardadas.id).huellas["versiones_de_documento.csv"]).toBe(huella);
    expect(archivosCon(conReservados, huella)).toContain("sucesos/huellas_de_la_auditoria.csv");
    expect(archivosCon(sinReservados, huella)).toEqual([]);
  });
});

/** Recalcula la cadena desde el génesis con lo que trae el paquete, como la haría quien lo recibe. */
function recalcularCadena(registros: Record<string, string>[]) {
  let anterior = GENESIS;
  for (const [i, r] of registros.entries()) {
    const huella = huellaDeRegistro({
      secuencia: Number(r.secuencia),
      registradoEn: new Date(`${r.registrado_en?.replace(" ", "T")}:00`),
      actor: r.actor ?? "",
      accion: r.accion ?? "",
      recurso: r.recurso ?? "",
      antes: r.antes ? JSON.parse(r.antes) : null,
      despues: r.despues ? JSON.parse(r.despues) : null,
      huellaAnterior: anterior,
    });
    if (Number(r.secuencia) !== i + 1 || r.huella_anterior !== anterior || r.huella !== huella) {
      return { integra: false, en: i + 1 };
    }
    anterior = huella;
  }
  return { integra: true, cabeza: { secuencia: registros.length, huella: anterior } };
}

describe("lo que sale sin los reservados se sigue pudiendo verificar", () => {
  it("REQ-PLA-011: la cadena de auditoría del paquete verifica desde el génesis hasta la cabeza del manifiesto, y deja de verificar si se altera un registro", () => {
    const registros = filas(sinReservados, "auditoria/registro.csv");
    expect(registros.length).toBeGreaterThan(20);
    expect(recalcularCadena(registros)).toEqual({ integra: true, cabeza: sinReservados.manifiesto.cabeza });

    const delMedio = 10;
    const alterados = registros.map((r, i) => (i === delMedio ? { ...r, actor: "usuario:otro" } : r));
    expect(recalcularCadena(alterados)).toEqual({ integra: false, en: delMedio + 1 });
    const { compromiso } = descarteAuditado(sinReservados).huellasGuardadas;
    const conCompromisoTapado = registros.map((r) => ({
      ...r,
      despues: r.despues?.replace(compromiso, RESERVADO) ?? "",
    }));
    expect(recalcularCadena(conCompromisoTapado)).toMatchObject({ integra: false });
  });

  it("REQ-PLA-011: cada archivo da la huella del manifiesto, y si se altera uno, deja de darla", async () => {
    const { manifiesto, archivos, carpeta } = sinReservados;
    for (const { ruta, sha256, bytes } of manifiesto.archivos) {
      const contenido = archivos.get(ruta) ?? Buffer.alloc(0);
      expect(createHash("sha256").update(contenido).digest("hex"), ruta).toBe(sha256);
      expect(contenido.length, ruta).toBe(bytes);
    }
    for (const { esquema } of manifiesto.esquemas) {
      expect(await verificarExportacion(path.join(carpeta, esquema)), esquema).toEqual({
        valida: true,
        alterados: [],
        faltantes: [],
      });
    }
    await appendFile(path.join(carpeta, "sucesos", "firmas_de_documento.csv"), "x\n");
    expect(await verificarExportacion(path.join(carpeta, "sucesos"))).toEqual({
      valida: false,
      alterados: ["firmas_de_documento.csv"],
      faltantes: [],
    });
  });
});
