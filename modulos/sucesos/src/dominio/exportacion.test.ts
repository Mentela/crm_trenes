import { describe, expect, it } from "vitest";
import {
  COLUMNAS_RESERVADAS,
  HUELLAS_DE_TEXTOS_RESERVADOS,
  MARCA_DE_RESERVADO,
  reservarContenidoDeDocumento,
  reservarTextosLibres,
  TEXTOS_LIBRES,
} from "./exportacion.ts";

const json = (filas: Record<string, string | null>[]) =>
  filas.length === 0
    ? "[]\n"
    : `[${filas.map((f, i) => `${i === 0 ? "\n" : ",\n"}${JSON.stringify(f)}`).join("")}\n]\n`;

describe("textos libres en las exportaciones del módulo", () => {
  it("REQ-SUC-016: los textos libres de las comunicaciones, los avisos, las evidencias, el suceso, los daños, la investigación, las medidas, la normalización, las demandas, las correcciones de documentos, los textos que la auditoría referencia y los del plan de respuesta son los que se reservan", () => {
    expect(TEXTOS_LIBRES).toEqual({
      comunicaciones_del_suceso: ["asunto", "texto", "destinatario", "constancia"],
      avisos_del_suceso: ["destinatario"],
      evidencias_del_suceso: ["autor", "descripcion", "nombre_de_archivo"],
      sucesos: ["otros_datos", "descarte_de_hecho_relevante", "magnitud.detalle", "no_aplica[].fundamento"],
      relojes_del_suceso: ["fundamento_del_descarte"],
      danos_de_terceros: ["descripcion"],
      bienes_afectados_del_dano: ["descripcion"],
      medidas_del_suceso: ["autoridad", "descripcion", "responsable", "evaluacion_de_eficacia"],
      normalizaciones_del_suceso: ["fundamento_sin_precaucion"],
      informes_de_investigacion: ["causas[]", "conclusiones", "fundamento_sin_medidas"],
      demandas_del_suceso: ["referencia", "copia_nombre", "aviso_destinatario", "constancia_referencia"],
      versiones_de_documento: ["motivo"],
      textos_de_la_auditoria: ["texto"],
      versiones_del_pre: ["motivo", "responsable"],
      coordinaciones_del_pre: ["constancia"],
      cambios_significativos_del_pre: ["descripcion"],
      contactos_de_emergencia: ["telefono", "canal_alternativo"],
      capacitaciones_del_pre: ["instructor", "constancia"],
      simulacros_del_pre: [
        "resultados",
        "participantes[].nombre",
        "acciones[].descripcion",
        "acciones[].responsable",
        "acciones[].evidencia.referencia",
      ],
    });
  });

  it("REQ-SUC-016: las huellas de un texto reservado también se reservan: la de las comunicaciones, la de los avisos, la de la validación de su difusión, la del informe de investigación, la del contenido de los documentos y la de sus firmas", () => {
    expect(HUELLAS_DE_TEXTOS_RESERVADOS).toEqual({
      comunicaciones_del_suceso: ["huella"],
      avisos_del_suceso: ["huella"],
      validaciones_de_difusion: ["huella"],
      informes_de_investigacion: ["huella"],
      versiones_de_documento: ["huella"],
      firmas_de_documento: ["huella"],
    });
  });

  it("REQ-SUC-016: lo que se reserva de cada tabla junta sus textos libres y sus huellas", () => {
    expect(COLUMNAS_RESERVADAS.comunicaciones_del_suceso).toEqual([
      "asunto",
      "texto",
      "destinatario",
      "constancia",
      "huella",
    ]);
    expect(COLUMNAS_RESERVADAS.avisos_del_suceso).toEqual(["destinatario", "huella"]);
    expect(COLUMNAS_RESERVADAS.validaciones_de_difusion).toEqual(["huella"]);
    expect(COLUMNAS_RESERVADAS.evidencias_del_suceso).toEqual(["autor", "descripcion", "nombre_de_archivo"]);
    // La huella de una evidencia es la de su archivo, no la de un texto: sale para verificarlo (REQ-SUC-016).
    expect(COLUMNAS_RESERVADAS.evidencias_del_suceso).not.toContain("huella");
  });

  it("REQ-SUC-016: en JSON, cada texto libre con valor sale como «[reservado]», el nulo queda nulo y lo demás igual", () => {
    const original = json([
      { id: "com_1", asunto: "Hecho relevante", texto: "Juan Pérez, conductor, herido", huella: "a".repeat(64) },
      { id: "com_2", asunto: "Otro", texto: null, huella: "b".repeat(64) },
    ]);
    const reservado = reservarTextosLibres(original, "json", ["asunto", "texto"]);
    expect(reservado).toBe(
      json([
        { id: "com_1", asunto: MARCA_DE_RESERVADO, texto: MARCA_DE_RESERVADO, huella: "a".repeat(64) },
        { id: "com_2", asunto: MARCA_DE_RESERVADO, texto: null, huella: "b".repeat(64) },
      ]),
    );
    expect(MARCA_DE_RESERVADO).toBe("[reservado]");
    expect(reservarTextosLibres("[]\n", "json", ["texto"])).toBe("[]\n");
  });

  it("REQ-SUC-016: en CSV, respeta comillas, comas y saltos de línea dentro de un campo, y el vacío sin comillas (nulo)", () => {
    const original = [
      "id,texto,huella",
      'com_1,"Juan Pérez, conductor ""Juancito""\nherido leve",aaa',
      "com_2,,bbb",
      'com_3,"",ccc',
      "com_4,simple,ddd",
      "",
    ].join("\n");
    expect(reservarTextosLibres(original, "csv", ["texto"])).toBe(
      [
        "id,texto,huella",
        "com_1,[reservado],aaa",
        "com_2,,bbb",
        "com_3,[reservado],ccc",
        "com_4,[reservado],ddd",
        "",
      ].join("\n"),
    );
    expect(reservarTextosLibres("id,texto\n", "csv", ["texto"])).toBe("id,texto\n");
  });

  it("REQ-SUC-017: en un jsonb se reserva solo la ruta, en JSON y en CSV, y el resto del objeto sale igual", () => {
    const magnitud = '{"detalle": "Juan Pérez, \\"Juancito\\"", "vagones": [{"numero": "V-1", "posicion": 3}]}';
    const noAplica = '[{"dato": "clima", "fundamento": "a"}, {"dato": "tren", "fundamento": null}]';
    const campos = ["magnitud.detalle", "no_aplica[].fundamento", "causas[]"];
    const fila = { id: "suc_1", magnitud, no_aplica: noAplica, causas: '["a, b", "c"]' };
    const redactada = {
      id: "suc_1",
      magnitud: '{"detalle":"[reservado]","vagones":[{"numero":"V-1","posicion":3}]}',
      no_aplica: '[{"dato":"clima","fundamento":"[reservado]"},{"dato":"tren","fundamento":null}]',
      causas: '["[reservado]","[reservado]"]',
    };
    const nula = { id: "suc_2", magnitud: null, no_aplica: "[]", causas: null };
    expect(reservarTextosLibres(json([fila, nula]), "json", campos)).toBe(json([redactada, nula]));

    const campo = (v: string) => `"${v.replaceAll('"', '""')}"`;
    const linea = (f: typeof fila) => `${f.id},${campo(f.magnitud)},${campo(f.no_aplica)},${campo(f.causas)}\n`;
    const encabezado = "id,magnitud,no_aplica,causas\n";
    expect(reservarTextosLibres(`${encabezado}${linea(fila)}suc_2,,[],\n`, "csv", campos)).toBe(
      `${encabezado}${linea(redactada)}suc_2,,[],\n`,
    );
  });

  it("REQ-SUC-017: un jsonb que no tiene la forma de la ruta se reserva entero, y un campo mal escrito falla", () => {
    const reservar = (valor: string, campo: string) =>
      JSON.parse(reservarTextosLibres(json([{ id: "x", c: valor }]), "json", [campo]))[0].c;
    expect(reservar('"Juan Pérez"', "c.detalle")).toBe('"[reservado]"');
    expect(reservar('["Juan Pérez"]', "c.detalle")).toBe('"[reservado]"');
    expect(reservar('{"otro": "Juan Pérez"}', "c[]")).toBe('"[reservado]"');
    expect(reservar('["Juan Pérez"]', "c[].fundamento")).toBe('["[reservado]"]');
    expect(reservar('{"detalle": {"texto": "Juan Pérez"}}', "c.detalle")).toBe('{"detalle":"[reservado]"}');
    // Sin la clave no hay nada que reservar.
    expect(reservar('{"vagones": []}', "c.detalle")).toBe('{"vagones":[]}');
    expect(() => reservar("{}", "c.")).toThrow();
    expect(() => reservar("{}", "c[0]")).toThrow();
  });

  it("REQ-SUC-017: del contenido de un documento salen las claves y se reserva cada valor, también uno corto, vacío o que no es un texto; el nulo queda nulo", () => {
    expect(
      reservarContenidoDeDocumento({ conductor: "Juan Pérez", legajo: 1234, tren: "", guardas: ["Ana"], fecha: null }),
    ).toEqual({
      conductor: MARCA_DE_RESERVADO,
      legajo: MARCA_DE_RESERVADO,
      tren: MARCA_DE_RESERVADO,
      guardas: MARCA_DE_RESERVADO,
      fecha: null,
    });
    expect(reservarContenidoDeDocumento({})).toEqual({});
    // La base solo guarda objetos; otra forma se reserva entera: nunca pasa.
    expect(reservarContenidoDeDocumento(["Juan Pérez"])).toBe(MARCA_DE_RESERVADO);
    expect(reservarContenidoDeDocumento("Juan Pérez")).toBe(MARCA_DE_RESERVADO);
  });

  it("REQ-SUC-016: una columna que el archivo no tiene no cambia nada", () => {
    const original = "id,huella\ncom_1,aaa\n";
    expect(reservarTextosLibres(original, "csv", ["texto"])).toBe(original);
  });

  it("REQ-SUC-006: con ids, reserva solo esas filas, en JSON y en CSV", () => {
    const filas = [
      { id: "vdc_1", decision: "rechazada", fundamento: "a, b" },
      { id: "vdc_2", decision: "aprobada", fundamento: "c, d" },
    ];
    const ids = new Set(["vdc_2"]);
    expect(JSON.parse(reservarTextosLibres(json(filas), "json", ["fundamento"], ids))).toEqual([
      filas[0],
      { ...filas[1], fundamento: MARCA_DE_RESERVADO },
    ]);
    const csv = 'id,decision,fundamento\nvdc_1,rechazada,"a, b"\n"vdc_2",aprobada,"c, d"\n';
    expect(reservarTextosLibres(csv, "csv", ["fundamento"], ids)).toBe(
      'id,decision,fundamento\nvdc_1,rechazada,"a, b"\n"vdc_2",aprobada,[reservado]\n',
    );
    // Sin saber qué fila es cuál no se entrega nada.
    expect(() => reservarTextosLibres("fundamento\nx\n", "csv", ["fundamento"], ids)).toThrow();
  });
});
