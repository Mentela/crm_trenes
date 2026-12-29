import { describe, expect, it } from "vitest";
import { CON_VALORES_RESERVADOS } from "./cambiosDelSuceso.ts";
import { COLUMNAS_RESERVADAS, MARCA_DE_RESERVADO } from "./exportacion.ts";
import { auditado, cambioAuditado, RESERVADOS_EN_LA_AUDITORIA, type RegistroAuditado } from "./textosEnLaAuditoria.ts";

/**
 * Dónde queda en la auditoría cada columna que las exportaciones reservan: el registro y la ruta que la llevan, o por qué
 * no está en `RESERVADOS_EN_LA_AUDITORIA`. Una columna reservada nueva se clasifica acá.
 */
const DONDE: Record<string, Record<string, [RegistroAuditado, string] | string>> = {
  comunicaciones_del_suceso: {
    asunto: ["comunicacion", "asunto"],
    texto: ["comunicacion", "texto"],
    destinatario: ["comunicacion", "destinatario"],
    constancia: ["comunicacion", "constancia"],
    huella: ["comunicacion", "huella"],
  },
  avisos_del_suceso: { destinatario: ["aviso", "destinatario"], huella: ["aviso", "huella"] },
  validaciones_de_difusion: { huella: ["validacionDeDifusion", "huella"] },
  evidencias_del_suceso: {
    autor: ["evidencia", "autor"],
    descripcion: "`registrarEvidencia` audita solo su largo",
    nombre_de_archivo: "`registrarEvidencia` audita solo su largo",
  },
  sucesos: {
    otros_datos: ["suceso", "otrosDatos"],
    descarte_de_hecho_relevante: "`auditarDescarte` lleva el id de la fila (REQ-SUC-006, T1-532)",
    "magnitud.detalle": ["suceso", "magnitud.detalle"],
    "no_aplica[].fundamento": ["suceso", "noAplica[].fundamento"],
  },
  relojes_del_suceso: { fundamento_del_descarte: "Es el mismo fundamento del descarte (T1-532)" },
  danos_de_terceros: { descripcion: ["dano", "descripcion"] },
  bienes_afectados_del_dano: { descripcion: ["bienAfectado", "descripcion"] },
  medidas_del_suceso: {
    autoridad: ["medida", "autoridad"],
    descripcion: ["medida", "descripcion"],
    responsable: ["medida", "responsable"],
    evaluacion_de_eficacia: ["medida", "evaluacionDeEficacia"],
  },
  normalizaciones_del_suceso: { fundamento_sin_precaucion: ["normalizacion", "fundamentoSinPrecaucion"] },
  informes_de_investigacion: {
    "causas[]": ["informeDeInvestigacion", "causas[]"],
    conclusiones: ["informeDeInvestigacion", "conclusiones"],
    fundamento_sin_medidas: ["informeDeInvestigacion", "fundamentoSinMedidas"],
    huella: ["informeDeInvestigacion", "huella"],
  },
  demandas_del_suceso: {
    referencia: ["demanda", "referencia"],
    copia_nombre: ["demanda", "aviso.copia.nombre"],
    aviso_destinatario: ["demanda", "aviso.destinatario"],
    constancia_referencia: ["demanda", "aviso.constancia.referencia"],
  },
  versiones_de_documento: {
    motivo: "`documentoAuditado` lleva solo ids y claves",
    huella: "`documentoAuditado` lleva solo ids y claves",
  },
  firmas_de_documento: { huella: "`firmarDocumento` no la audita" },
  textos_de_la_auditoria: { texto: "La auditoría lleva el id de la fila (`textosGuardados`), nunca el texto (T1-473)" },
  versiones_del_pre: { motivo: ["versionDelPre", "motivo"], responsable: ["versionDelPre", "responsable"] },
  coordinaciones_del_pre: { constancia: ["coordinacionDelPre", "constancia"] },
  cambios_significativos_del_pre: { descripcion: ["cambioSignificativoDelPre", "descripcion"] },
  contactos_de_emergencia: {
    telefono: ["contactoDeEmergencia", "telefono"],
    canal_alternativo: ["contactoDeEmergencia", "canalAlternativo"],
  },
  capacitaciones_del_pre: { instructor: ["capacitacion", "instructor"], constancia: ["capacitacion", "constancia"] },
  simulacros_del_pre: {
    resultados: ["simulacro", "resultados"],
    "participantes[].nombre": ["simulacro", "participantes[].nombre"],
    "acciones[].descripcion": ["simulacro", "acciones[].descripcion"],
    "acciones[].responsable": ["simulacro", "acciones[].responsable"],
    "acciones[].evidencia.referencia": ["simulacro", "acciones[].evidencia.referencia"],
  },
};

describe("textos que la auditoría no copia", () => {
  it("REQ-SUC-016: cada columna que las exportaciones reservan está clasificada también para la auditoría", () => {
    const clasificadas = Object.fromEntries(Object.entries(DONDE).map(([tabla, c]) => [tabla, Object.keys(c).sort()]));
    const reservadas = Object.fromEntries(Object.entries(COLUMNAS_RESERVADAS).map(([t, c]) => [t, [...c].sort()]));
    expect(clasificadas).toEqual(reservadas);
    for (const donde of Object.values(DONDE).flatMap((c) => Object.values(c))) {
      if (typeof donde !== "string") expect(RESERVADOS_EN_LA_AUDITORIA[donde[0]], donde[0]).toContain(donde[1]);
    }
  });

  it("REQ-PLA-003: los campos del suceso cuyos valores van a las columnas reservadas de `cambios_del_suceso` también se reservan en la auditoría", () => {
    expect(RESERVADOS_EN_LA_AUDITORIA.suceso).toEqual(expect.arrayContaining([...CON_VALORES_RESERVADOS]));
  });

  it("REQ-PLA-003: los vagones se reservan enteros; una lista vacía y una magnitud nula quedan como están y no se pisan", () => {
    const vagones = [{ numero: "V-1", posicion: 1, estado: "Lo vio Ana" }];
    const magnitudes = [null, { vagones: [], detalle: "" }, { vagones, detalle: "" }];
    expect(magnitudes.map((magnitud) => auditado("suceso", { magnitud }).magnitud)).toEqual([
      null,
      { vagones: [], detalle: MARCA_DE_RESERVADO },
      { vagones: MARCA_DE_RESERVADO, detalle: MARCA_DE_RESERVADO },
    ]);
    const pisados = (antes: unknown, magnitud: unknown) =>
      cambioAuditado("suceso", { magnitud: antes }, { magnitud })
        .pisados.filter(({ campo }) => campo === "magnitud.vagones")
        .map(({ texto }) => texto);
    const [nula, vacia, con] = magnitudes;
    expect([pisados(vacia, nula), pisados(vacia, con), pisados(con, con)]).toEqual([[], [], []]);
    expect([pisados(con, vacia), pisados(con, nula)]).toEqual([[JSON.stringify(vagones)], [JSON.stringify(vagones)]]);
  });

  it("REQ-SUC-016: un alta lleva «[reservado]» en cada texto, el nulo queda nulo y lo demás igual, sin tocar el original", () => {
    const demanda = {
      id: "dem_1",
      referencia: "Pérez, Juan c/ X",
      aviso: {
        medio: "carta_documento",
        destinatario: "Dra. Ruiz",
        copia: { nombre: "perez.pdf", huella: "a" },
        constancia: { referencia: "CD Pérez", huella: "b" },
      },
    };
    const copia = structuredClone(demanda);
    expect(auditado("demanda", demanda)).toEqual({
      id: "dem_1",
      referencia: MARCA_DE_RESERVADO,
      aviso: {
        medio: "carta_documento",
        destinatario: MARCA_DE_RESERVADO,
        copia: { nombre: MARCA_DE_RESERVADO, huella: "a" },
        constancia: { referencia: MARCA_DE_RESERVADO, huella: "b" },
      },
    });
    expect(demanda).toEqual(copia);
    expect(auditado("demanda", { ...demanda, aviso: null })).toMatchObject({ aviso: null });
    // Un campo que el registro no tiene no se inventa.
    expect(auditado("demanda", { id: "dem_1" })).toEqual({ id: "dem_1" });
  });

  it("REQ-SUC-016: en un cambio, `antes` y `despues` no llevan ningún texto, y el valor que se pisa sale aparte con su ruta; el que sigue guardado, no", () => {
    const { antes, despues, pisados } = cambioAuditado(
      "suceso",
      {
        version: 1,
        otrosDatos: "Lo vio Ana",
        magnitud: { vagones: [1], detalle: "Lo dijo Luis" },
        noAplica: [
          { dato: "clima", fundamento: "Según Eva" },
          { dato: "tren", fundamento: "Según Raúl" },
        ],
      },
      {
        version: 2,
        otrosDatos: "Lo vio Mirta",
        magnitud: { vagones: [1, 2], detalle: "Lo dijo Luis" },
        noAplica: [{ dato: "tren", fundamento: "Según Raúl" }],
      },
    );
    expect(antes).toEqual({
      version: 1,
      otrosDatos: MARCA_DE_RESERVADO,
      magnitud: { vagones: MARCA_DE_RESERVADO, detalle: MARCA_DE_RESERVADO },
      noAplica: [
        { dato: "clima", fundamento: MARCA_DE_RESERVADO },
        { dato: "tren", fundamento: MARCA_DE_RESERVADO },
      ],
    });
    expect(pisados).toEqual([
      { campo: "magnitud.vagones", texto: "[1]" },
      { campo: "otrosDatos", texto: "Lo vio Ana" },
      { campo: "noAplica[0].fundamento", texto: "Según Eva" },
    ]);
    expect(despues).toEqual({
      version: 2,
      otrosDatos: MARCA_DE_RESERVADO,
      magnitud: { vagones: MARCA_DE_RESERVADO, detalle: MARCA_DE_RESERVADO },
      noAplica: [{ dato: "tren", fundamento: MARCA_DE_RESERVADO }],
    });
  });

  it("REQ-SUC-016: un texto que se borra sale como pisado, y uno que se agrega no", () => {
    expect(cambioAuditado("suceso", { otrosDatos: "Lo vio Ana" }, { otrosDatos: null })).toEqual({
      antes: { otrosDatos: MARCA_DE_RESERVADO },
      despues: { otrosDatos: null },
      pisados: [{ campo: "otrosDatos", texto: "Lo vio Ana" }],
    });
    expect(cambioAuditado("suceso", { otrosDatos: null }, { otrosDatos: "Lo vio Ana" })).toEqual({
      antes: { otrosDatos: null },
      despues: { otrosDatos: MARCA_DE_RESERVADO },
      pisados: [],
    });
  });

  // Cada caso perdía la única copia si «sigue guardado» se buscara en toda la lista y no en el mismo elemento.
  const no = (dato: string, fundamento: string) => ({ dato, fundamento });
  const R = MARCA_DE_RESERVADO;
  const pisado = (campo: string, texto: string) => ({ campo, texto });
  it.each([
    [
      "dos fundamentos iguales y uno editado",
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
      [no("clima", "No corresponde"), no("tren", "Lo dijo Ana")],
      [pisado("noAplica[1].fundamento", "No corresponde")],
    ],
    [
      "dos fundamentos iguales y editados los dos",
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
      [no("clima", "Según Eva"), no("tren", "Lo dijo Ana")],
      [pisado("noAplica[0].fundamento", "No corresponde"), pisado("noAplica[1].fundamento", "No corresponde")],
    ],
    [
      "dos fundamentos intercambiados",
      [no("clima", "Según Eva"), no("tren", "Según Raúl")],
      [no("clima", "Según Raúl"), no("tren", "Según Eva")],
      [pisado("noAplica[0].fundamento", "Según Eva"), pisado("noAplica[1].fundamento", "Según Raúl")],
    ],
    [
      "un dato quitado con el mismo fundamento que otro",
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
      [no("tren", "No corresponde")],
      [pisado("noAplica[0].fundamento", "No corresponde")],
    ],
    [
      "los mismos datos en otro orden",
      [no("clima", "Según Eva"), no("tren", "Según Raúl")],
      [no("tren", "Según Raúl"), no("clima", "Según Eva")],
      [],
    ],
  ])("REQ-SUC-016: los «no aplica» se comparan por su dato: %s", (_, noAplica, nuevos, esperado) => {
    const { antes, despues, pisados } = cambioAuditado("suceso", { noAplica }, { noAplica: nuevos });
    expect(pisados).toEqual(esperado);
    expect(antes).toEqual({ noAplica: noAplica.map(({ dato }) => no(dato, R)) });
    expect(despues).toEqual({ noAplica: nuevos.map(({ dato }) => no(dato, R)) });
  });

  it.each([
    ["una agregada al final", ["Eva", "Raúl"], ["Eva", "Raúl", "Ana"], []],
    ["dos iguales y una editada", ["Eva", "Eva"], ["Eva", "Ana"], [pisado("causas[1]", "Eva")]],
    ["dos intercambiadas", ["Eva", "Raúl"], ["Raúl", "Eva"], [pisado("causas[0]", "Eva"), pisado("causas[1]", "Raúl")]],
    [
      "una quitada: la que se corrió también se guarda, ante la duda",
      ["Eva", "Raúl"],
      ["Raúl"],
      [pisado("causas[0]", "Eva"), pisado("causas[1]", "Raúl")],
    ],
  ])("REQ-SUC-016: las causas del informe se comparan por su lugar en la lista: %s", (_, causas, nuevas, esperado) => {
    const { antes, despues, pisados } = cambioAuditado("informeDeInvestigacion", { causas }, { causas: nuevas });
    expect(pisados).toEqual(esperado);
    expect(antes).toEqual({ causas: causas.map(() => R) });
    expect(despues).toEqual({ causas: nuevas.map(() => R) });
  });

  it("REQ-SUC-016: las medidas del cronograma se comparan por su id", () => {
    const m = (id: string, descripcion: string, responsable: string) => ({ id, descripcion, responsable });
    const { antes, pisados } = cambioAuditado(
      "informeDeInvestigacion",
      { cronograma: [m("a", "Cambiar riel", "Eva"), m("b", "Cambiar riel", "Raúl"), m("c", "Podar", "Eva")] },
      { cronograma: [m("b", "Cambiar riel", "Eva"), m("a", "Cambiar riel", "Eva")] },
    );
    expect(antes).toEqual({ cronograma: [m("a", R, R), m("b", R, R), m("c", R, R)] });
    expect(pisados).toEqual([
      pisado("cronograma[2].descripcion", "Podar"),
      pisado("cronograma[1].responsable", "Raúl"),
      pisado("cronograma[2].responsable", "Eva"),
    ]);
  });

  it("REQ-SUC-022: el legajo identifica al asistente: el que se quita sale como pisado y el que cambia de lugar, no", () => {
    const { antes, pisados } = cambioAuditado(
      "capacitacion",
      { asistentes: ["L-1", "L-2", "L-3"] },
      { asistentes: ["L-3", "L-1"] },
    );
    expect(antes).toEqual({ asistentes: [R, R, R] });
    expect(pisados).toEqual([pisado("asistentes[1]", "L-2")]);
  });

  it("REQ-SUC-021: los participantes y las acciones de un simulacro se comparan por su lugar, también con el mismo nombre dos veces", () => {
    const p = (tipo: string, nombre: string) => ({ tipo, nombre });
    const a = (descripcion: string, responsable: string, referencia?: string) => ({
      descripcion,
      responsable,
      evidencia: referencia === undefined ? null : { referencia, huella: null },
    });
    const { antes, despues, pisados } = cambioAuditado(
      "simulacro",
      {
        escenario: "Derrame",
        participantes: [p("operador", "Eva"), p("propio", "Eva")],
        acciones: [a("Radio", "Raúl"), a("Radio", "Raúl", "Nota de Ana")],
      },
      {
        escenario: "Derrame",
        participantes: [p("operador", "Eva"), p("propio", "Luis")],
        acciones: [a("Radio", "Raúl", "Nota de Ana"), a("Radio", "Mirta", "Nota de Zoe")],
      },
    );
    expect(antes).toEqual({
      escenario: R,
      participantes: [p("operador", R), p("propio", R)],
      acciones: [a(R, R), a(R, R, R)],
    });
    expect(despues).toMatchObject({ acciones: [a(R, R, R), a(R, R, R)] });
    expect(pisados).toEqual([
      pisado("participantes[1].nombre", "Eva"),
      pisado("acciones[1].responsable", "Raúl"),
      pisado("acciones[1].evidencia.referencia", "Nota de Ana"),
    ]);
  });

  it("REQ-SUC-019: las coordinaciones de una versión se comparan por su id", () => {
    const c = (id: string, constancia: string) => ({ id, constancia });
    const { pisados } = cambioAuditado(
      "versionDelPre",
      { coordinaciones: [c("a", "Acta de Eva"), c("b", "Acta de Raúl")] },
      { coordinaciones: [c("b", "Acta de Raúl"), c("a", "Acta de Ana")] },
    );
    expect(pisados).toEqual([pisado("coordinaciones[0].constancia", "Acta de Eva")]);
  });

  it("REQ-SUC-016: un elemento sin lo que lo identifica se guarda como pisado, porque no se sabe si sigue en su tabla", () => {
    const noAplica = [{ fundamento: "Según Eva" }];
    const { antes, pisados } = cambioAuditado("suceso", { noAplica }, { noAplica });
    expect(antes).toEqual({ noAplica: [{ fundamento: R }] });
    expect(pisados).toEqual([pisado("noAplica[0].fundamento", "Según Eva")]);
  });
});
