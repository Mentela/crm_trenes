import { describe, expect, it } from "vitest";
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
    descarte_de_hecho_relevante: "REQ-SUC-006 pide que el fundamento del descarte quede en la auditoría",
    "magnitud.detalle": ["suceso", "magnitud.detalle"],
    "no_aplica[].fundamento": ["suceso", "noAplica[].fundamento"],
  },
  relojes_del_suceso: { fundamento_del_descarte: "Es el mismo fundamento del descarte (REQ-SUC-006)" },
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

  it("REQ-SUC-016: en un cambio, el valor que se pisa queda en claro en `antes` y el que sigue guardado, no", () => {
    const { antes, despues } = cambioAuditado(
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
      otrosDatos: "Lo vio Ana",
      magnitud: { vagones: [1], detalle: MARCA_DE_RESERVADO },
      noAplica: [
        { dato: "clima", fundamento: "Según Eva" },
        { dato: "tren", fundamento: MARCA_DE_RESERVADO },
      ],
    });
    expect(despues).toEqual({
      version: 2,
      otrosDatos: MARCA_DE_RESERVADO,
      magnitud: { vagones: [1, 2], detalle: MARCA_DE_RESERVADO },
      noAplica: [{ dato: "tren", fundamento: MARCA_DE_RESERVADO }],
    });
  });

  it("REQ-SUC-016: un texto que se borra queda en `antes`, y uno que se agrega no queda en ninguno", () => {
    expect(cambioAuditado("suceso", { otrosDatos: "Lo vio Ana" }, { otrosDatos: null })).toEqual({
      antes: { otrosDatos: "Lo vio Ana" },
      despues: { otrosDatos: null },
    });
    expect(cambioAuditado("suceso", { otrosDatos: null }, { otrosDatos: "Lo vio Ana" })).toEqual({
      antes: { otrosDatos: null },
      despues: { otrosDatos: MARCA_DE_RESERVADO },
    });
  });

  // Cada caso perdía la única copia si «sigue guardado» se buscara en toda la lista y no en el mismo elemento.
  const no = (dato: string, fundamento: string) => ({ dato, fundamento });
  const R = MARCA_DE_RESERVADO;
  it.each([
    [
      "dos fundamentos iguales y uno editado",
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
      [no("clima", "No corresponde"), no("tren", "Lo dijo Ana")],
      [no("clima", R), no("tren", "No corresponde")],
    ],
    [
      "dos fundamentos iguales y editados los dos",
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
      [no("clima", "Según Eva"), no("tren", "Lo dijo Ana")],
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
    ],
    [
      "dos fundamentos intercambiados",
      [no("clima", "Según Eva"), no("tren", "Según Raúl")],
      [no("clima", "Según Raúl"), no("tren", "Según Eva")],
      [no("clima", "Según Eva"), no("tren", "Según Raúl")],
    ],
    [
      "un dato quitado con el mismo fundamento que otro",
      [no("clima", "No corresponde"), no("tren", "No corresponde")],
      [no("tren", "No corresponde")],
      [no("clima", "No corresponde"), no("tren", R)],
    ],
    [
      "los mismos datos en otro orden",
      [no("clima", "Según Eva"), no("tren", "Según Raúl")],
      [no("tren", "Según Raúl"), no("clima", "Según Eva")],
      [no("clima", R), no("tren", R)],
    ],
  ])("REQ-SUC-016: los «no aplica» se comparan por su dato: %s", (_, noAplica, nuevos, esperado) => {
    const { antes, despues } = cambioAuditado("suceso", { noAplica }, { noAplica: nuevos });
    expect(antes).toEqual({ noAplica: esperado });
    expect(despues).toEqual({ noAplica: nuevos.map(({ dato }) => no(dato, R)) });
  });

  it.each([
    ["una agregada al final", ["Eva", "Raúl"], ["Eva", "Raúl", "Ana"], [R, R]],
    ["dos iguales y una editada", ["Eva", "Eva"], ["Eva", "Ana"], [R, "Eva"]],
    ["dos intercambiadas", ["Eva", "Raúl"], ["Raúl", "Eva"], ["Eva", "Raúl"]],
    ["una quitada: la que se corrió queda en claro, ante la duda", ["Eva", "Raúl"], ["Raúl"], ["Eva", "Raúl"]],
  ])("REQ-SUC-016: las causas del informe se comparan por su lugar en la lista: %s", (_, causas, nuevas, esperado) => {
    const { antes, despues } = cambioAuditado("informeDeInvestigacion", { causas }, { causas: nuevas });
    expect(antes).toEqual({ causas: esperado });
    expect(despues).toEqual({ causas: nuevas.map(() => R) });
  });

  it("REQ-SUC-016: las medidas del cronograma se comparan por su id", () => {
    const m = (id: string, descripcion: string, responsable: string) => ({ id, descripcion, responsable });
    const { antes } = cambioAuditado(
      "informeDeInvestigacion",
      { cronograma: [m("a", "Cambiar riel", "Eva"), m("b", "Cambiar riel", "Raúl"), m("c", "Podar", "Eva")] },
      { cronograma: [m("b", "Cambiar riel", "Eva"), m("a", "Cambiar riel", "Eva")] },
    );
    expect(antes).toEqual({ cronograma: [m("a", R, R), m("b", R, "Raúl"), m("c", "Podar", "Eva")] });
  });

  it("REQ-SUC-022: el legajo identifica al asistente: el que se quita queda en `antes` y el que cambia de lugar, no", () => {
    const { antes } = cambioAuditado(
      "capacitacion",
      { asistentes: ["L-1", "L-2", "L-3"] },
      { asistentes: ["L-3", "L-1"] },
    );
    expect(antes).toEqual({ asistentes: [R, "L-2", R] });
  });

  it("REQ-SUC-016: un elemento sin lo que lo identifica queda en claro en `antes`, porque no se sabe si sigue guardado", () => {
    const noAplica = [{ fundamento: "Según Eva" }];
    expect(cambioAuditado("suceso", { noAplica }, { noAplica }).antes).toEqual({ noAplica });
  });
});
