import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  ANEXO_1,
  capacitacionesEnCsv,
  erroresDeCambioSignificativo,
  erroresDeCapacitacion,
  erroresDeComunicacion,
  erroresDeCoordinacion,
  erroresDePersonal,
  erroresDeSimulacro,
  erroresDeVersion,
  exigirSinErrores,
  faltantesDeCapacitacion,
  planVigente,
  relojAnual,
  sumarMeses,
} from "./planDeRespuesta.ts";

const HOY = "2027-06-15";
const TDP = new Date("2027-03-01T00:00:00-03:00");

const version = {
  titulo: "Plan de respuesta ante emergencias de Belgrano",
  documento: "PRE-BEL rev. 1",
  revisadaEl: "2027-04-01",
  motivo: "Primera versión propia",
  responsable: "Gerencia de Seguridad Operacional",
  vigenteDesde: "2027-04-10",
};

const campos = (errores: readonly { campo: string }[]) => errores.map((e) => e.campo);

describe("versión del PRE", () => {
  it("REQ-SUC-020: cada revisión es una versión con fecha, motivo y responsable", () => {
    expect(erroresDeVersion(version, HOY)).toEqual([]);
    expect(campos(erroresDeVersion({ ...version, motivo: " ", responsable: "" }, HOY))).toEqual([
      "motivo",
      "responsable",
    ]);
    expect(campos(erroresDeVersion({ ...version, revisadaEl: "2027-07-01", vigenteDesde: "2027-07-01" }, HOY))).toEqual(
      ["revisadaEl"],
    );
  });

  it("no rige antes de revisarse y las fechas van como AAAA-MM-DD válidas", () => {
    expect(campos(erroresDeVersion({ ...version, vigenteDesde: "2027-03-31" }, HOY))).toEqual(["vigenteDesde"]);
    expect(campos(erroresDeVersion({ ...version, revisadaEl: "2027-02-30" }, HOY))).toContain("revisadaEl");
  });

  it("REQ-SUC-019: la comunicación a la CNRT lleva fecha y constancia, nunca antes de la revisión ni futura", () => {
    expect(erroresDeComunicacion({ comunicadaEl: "2027-04-05", constancia: "Nota CNRT 123/27" }, version, HOY)).toEqual(
      [],
    );
    expect(campos(erroresDeComunicacion({ comunicadaEl: "2027-03-30", constancia: " " }, version, HOY))).toEqual([
      "comunicadaEl",
      "constancia",
    ]);
    expect(campos(erroresDeComunicacion({ comunicadaEl: "2027-06-16", constancia: "x" }, version, HOY))).toEqual([
      "comunicadaEl",
    ]);
  });

  it("REQ-SUC-019: la coordinación con un operador lleva operador, fecha y constancia", () => {
    expect(
      erroresDeCoordinacion(
        { operador: "Operador Norte", coordinadaEl: "2027-04-08", constancia: "Acta 4" },
        version,
        HOY,
      ),
    ).toEqual([]);
    expect(
      campos(erroresDeCoordinacion({ operador: "", coordinadaEl: "2027-01-01", constancia: "" }, version, HOY)),
    ).toEqual(["operador", "coordinadaEl", "constancia"]);
  });

  it("todas las faltas salen juntas en un 422", () => {
    try {
      exigirSinErrores(erroresDeVersion({ ...version, motivo: "", responsable: "" }, HOY), "La versión del PRE");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).estado).toBe(422);
      expect((error as ErrorDeDominio).errores?.map((e) => e.campo)).toEqual(["motivo", "responsable"]);
    }
    expect(() => exigirSinErrores([], "x")).not.toThrow();
  });
});

describe("plan vigente", () => {
  const propia = (numero: number, vigenteDesde: string, comunicadaEl: string | null) => ({
    numero,
    vigenteDesde,
    comunicadaEl,
  });

  it("REQ-SUC-019: sin versión propia comunicada, rige el del anexo 1 (SO-001 y SO-PE-001)", () => {
    expect(planVigente([], HOY)).toEqual({ origen: "anexo_1", version: null, documentos: ANEXO_1 });
    expect(planVigente([propia(1, "2027-04-10", null)], HOY).origen).toBe("anexo_1");
    expect(ANEXO_1).toEqual(["SO-001", "SO-PE-001"]);
  });

  it("REQ-SUC-019: rige la última versión comunicada cuya vigencia ya empezó", () => {
    const versiones = [
      propia(1, "2027-04-10", "2027-04-05"),
      propia(2, "2027-05-20", "2027-05-18"),
      propia(3, "2027-07-01", "2027-06-10"),
      propia(4, "2027-06-01", null),
    ];
    expect(planVigente(versiones, HOY)).toMatchObject({ origen: "propio", version: { numero: 2 } });
    expect(planVigente(versiones, "2027-07-01")).toMatchObject({ origen: "propio", version: { numero: 3 } });
    // Una comunicada después de la fecha consultada todavía no regía.
    expect(planVigente(versiones, "2027-05-19")).toMatchObject({ origen: "propio", version: { numero: 1 } });
  });

  it("con dos versiones que rigen desde el mismo día, rige la de número mayor", () => {
    const versiones = [propia(1, "2027-04-10", "2027-04-05"), propia(2, "2027-04-10", "2027-04-06")];
    expect(planVigente(versiones, HOY).version?.numero).toBe(2);
  });
});

describe("reloj anual", () => {
  it("12 meses son el mismo día del año siguiente; un 29 de febrero pasa al 28", () => {
    expect(sumarMeses("2027-04-01", 12)).toBe("2028-04-01");
    expect(sumarMeses("2028-02-29", 12)).toBe("2029-02-28");
    expect(sumarMeses("2027-01-31", 1)).toBe("2027-02-28");
  });

  it("REQ-SUC-020: el reloj vence a los 12 meses de la última revisión y avisa antes", () => {
    const ultima = "2027-04-01";
    const enCurso = relojAnual(
      { ultima, tomaDePosesion: TDP, avisoDiasAntes: 30 },
      new Date("2028-02-01T12:00:00-03:00"),
    );
    expect(enCurso.estado).toBe("en_curso");
    expect(enCurso.base).toBe(ultima);
    expect(enCurso.vence.toISOString()).toBe(new Date("2028-04-01T23:59:59.999-03:00").toISOString());
    const porVencer = relojAnual(
      { ultima, tomaDePosesion: TDP, avisoDiasAntes: 30 },
      new Date("2028-03-05T12:00:00-03:00"),
    );
    expect(porVencer.estado).toBe("por_vencer");
    const vencido = relojAnual(
      { ultima, tomaDePosesion: TDP, avisoDiasAntes: 30 },
      new Date("2028-04-02T00:00:00-03:00"),
    );
    expect(vencido.estado).toBe("vencido");
  });

  it("REQ-SUC-021: sin ningún registro propio, los 12 meses corren desde la toma de posesión", () => {
    const reloj = relojAnual({ ultima: null, tomaDePosesion: TDP }, new Date("2028-03-02T00:00:00-03:00"));
    expect(reloj.base).toBe("2027-03-01");
    expect(reloj.estado).toBe("vencido");
  });
});

describe("cambio significativo", () => {
  it("REQ-SUC-020: es de la infraestructura o de la operación, con descripción y fecha no futura", () => {
    expect(
      erroresDeCambioSignificativo({ tipo: "infraestructura", descripcion: "Nuevo puente", ocurridoEl: HOY }, HOY),
    ).toEqual([]);
    expect(
      campos(erroresDeCambioSignificativo({ tipo: "otro" as never, descripcion: "", ocurridoEl: "2027-06-16" }, HOY)),
    ).toEqual(["tipo", "descripcion", "ocurridoEl"]);
  });
});

describe("simulacro", () => {
  const simulacro = {
    linea: "belgrano",
    ramal: "c3",
    km: 120.5,
    fecha: "2027-05-10",
    escenario: "Descarrilamiento con derrame en paso a nivel",
    participantes: [
      { tipo: "operador" as const, nombre: "Operador Norte" },
      { tipo: "organismo" as const, nombre: "Bomberos voluntarios de Metán" },
    ],
    resultados: "Respuesta en 18 minutos; falló la radio de la base",
    acciones: [
      {
        descripcion: "Reemplazar la radio",
        responsable: "Comunicaciones",
        vence: "2027-07-01",
        estado: "cumplida" as const,
        evidencia: { referencia: "Remito 445", huella: "a".repeat(64) },
      },
      {
        descripcion: "Repetir la prueba",
        responsable: "Seguridad",
        vence: null,
        estado: "pendiente" as const,
        evidencia: null,
      },
    ],
  };

  it("REQ-SUC-021: registra fecha, escenario, participantes, resultados y acciones con evidencia", () => {
    expect(erroresDeSimulacro(simulacro, HOY)).toEqual([]);
  });

  it("REQ-SUC-021: una acción cumplida exige su evidencia, y hace falta un operador u organismo", () => {
    const sinEvidencia = {
      ...simulacro,
      participantes: [{ tipo: "propio" as const, nombre: "Personal de la base" }],
      acciones: [{ ...simulacro.acciones[0], evidencia: null }],
    } as unknown as typeof simulacro;
    expect(campos(erroresDeSimulacro(sinEvidencia, HOY))).toEqual(["participantes", "acciones/0/evidencia"]);
  });

  it("valida fecha, escenario, resultados, ubicación y huella", () => {
    const malo = {
      ...simulacro,
      ramal: "C 3",
      km: -1,
      fecha: "2027-06-16",
      escenario: "",
      resultados: " ",
      acciones: [{ ...simulacro.acciones[0], evidencia: { referencia: "", huella: "xyz" } }],
    } as unknown as typeof simulacro;
    expect(campos(erroresDeSimulacro(malo, HOY))).toEqual([
      "ramal",
      "km",
      "fecha",
      "escenario",
      "resultados",
      "acciones/0/evidencia/referencia",
      "acciones/0/evidencia/huella",
    ]);
  });
});

describe("personal alcanzado y capacitaciones", () => {
  it("el personal es operativo o jerárquico, con legajo y nombre", () => {
    expect(erroresDePersonal({ linea: "belgrano", legajo: "L-1", nombre: "Ana", categoria: "operativo" })).toEqual([]);
    expect(
      campos(erroresDePersonal({ linea: "Belgrano", legajo: "", nombre: "", categoria: "otro" as never })),
    ).toEqual(["linea", "legajo", "nombre", "categoria"]);
  });

  const capacitacion = {
    linea: "belgrano",
    fecha: "2027-05-02",
    contenido: "PRE: roles, avisos y derivación",
    instructor: "Ing. Gómez",
    asistentes: ["L-1", "L-2"],
    constancia: "Acta de capacitación 12/27",
  };

  it("REQ-SUC-022: registra fecha, contenido, instructor, asistentes y constancia", () => {
    expect(erroresDeCapacitacion(capacitacion, HOY)).toEqual([]);
    expect(
      campos(
        erroresDeCapacitacion(
          { ...capacitacion, fecha: "2027-06-16", contenido: "", instructor: "", asistentes: [], constancia: "" },
          HOY,
        ),
      ),
    ).toEqual(["fecha", "contenido", "instructor", "asistentes", "constancia"]);
    expect(campos(erroresDeCapacitacion({ ...capacitacion, asistentes: ["L-1", "L-1"] }, HOY))).toEqual(["asistentes"]);
  });

  it("REQ-SUC-022: al cierre del año, lista al personal operativo y jerárquico activo sin capacitación ese año", () => {
    const personal = [
      { legajo: "L-1", nombre: "Ana", categoria: "operativo" as const, activo: true, linea: "belgrano" },
      { legajo: "L-2", nombre: "Bruno", categoria: "jerarquico" as const, activo: true, linea: "belgrano" },
      { legajo: "L-3", nombre: "Carla", categoria: "operativo" as const, activo: true, linea: "belgrano" },
      { legajo: "L-4", nombre: "Dario", categoria: "operativo" as const, activo: false, linea: "belgrano" },
    ];
    const capacitaciones = [
      { fecha: "2027-05-02", asistentes: ["L-1"] },
      { fecha: "2026-12-30", asistentes: ["L-2"] },
      { fecha: "2028-01-01", asistentes: ["L-3"] },
    ];
    expect(faltantesDeCapacitacion(personal, capacitaciones, 2027).map((p) => p.legajo)).toEqual(["L-2", "L-3"]);
  });

  it("REQ-SUC-022: el registro de un año se exporta en CSV, con una fila por asistente", () => {
    const csv = capacitacionesEnCsv([
      {
        id: "cap_1",
        empresaId: "concesionaria",
        linea: "belgrano",
        fecha: "2027-05-02",
        contenido: 'PRE "completo"; roles',
        instructor: "Ing. Gómez",
        constancia: "Acta 12/27",
        asistentes: [
          { legajo: "L-1", nombre: "Ana", categoria: "operativo" },
          { legajo: "L-9", nombre: null, categoria: null },
        ],
      },
    ]);
    expect(csv.split("\r\n")).toEqual([
      "capacitacion_id,empresa_id,linea,fecha,contenido,instructor,constancia,legajo,nombre,categoria",
      'cap_1,concesionaria,belgrano,2027-05-02,"PRE ""completo""; roles",Ing. Gómez,Acta 12/27,L-1,Ana,operativo',
      'cap_1,concesionaria,belgrano,2027-05-02,"PRE ""completo""; roles",Ing. Gómez,Acta 12/27,L-9,,',
      "",
    ]);
  });

  it("el CSV neutraliza las celdas que una planilla tomaría como fórmula", () => {
    const csv = capacitacionesEnCsv([
      {
        id: "cap_1",
        empresaId: "e",
        linea: "belgrano",
        fecha: "2027-05-02",
        contenido: "=HYPERLINK(1)",
        instructor: "+x",
        constancia: "-1",
        asistentes: [{ legajo: "@L", nombre: "Ana", categoria: "operativo" }],
      },
    ]);
    expect(csv.split("\r\n")[1]).toBe("cap_1,e,belgrano,2027-05-02,'=HYPERLINK(1),'+x,'-1,'@L,Ana,operativo");
  });
});
