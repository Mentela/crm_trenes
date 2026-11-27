// Reglas puras de la remediación de los pasivos a cargo del concesionario (REQ-AMB-008; contrato 19.5.2 a 19.5.4).
import { describe, expect, it } from "vitest";
import {
  aCargoDelConcesionario,
  type CierrePropuesto,
  erroresDeCierre,
  erroresDePlan,
  exigirRemediacionValida,
  pasivosAbiertosEnCsv,
  remediacionVencida,
} from "./remediacion.ts";

const plan = (cambios: Record<string, unknown> = {}) => ({
  responsable: "Jefa de Medio Ambiente",
  acciones: "Retiro de residuos y disposición final en relleno habilitado",
  fechaComprometida: "2027-06-30",
  requiereInforme: false,
  ...cambios,
});

const contextoDelPlan = { detectadoEl: "2027-03-15", finDeConcesion: "2077-02-28" };

const DETECTADO = new Date("2027-03-15T10:00:00-03:00");
const AHORA = new Date("2027-05-10T12:00:00-03:00");

const fotoDelDispositivo = (tomadaEn: string) => ({
  tipo: "image/png",
  exif: {},
  dispositivo: { tomadaEn, posicion: { lat: -26.75, lon: -65.2 } },
});

const cierre = (cambios: Partial<CierrePropuesto> = {}): CierrePropuesto => ({
  remediadoEl: "2027-05-08",
  fotos: [fotoDelDispositivo("2027-05-08T11:00:00-03:00")],
  documentos: [],
  ...cambios,
});

const contextoDelCierre = (requiereInforme = false) => ({ detectadoEn: DETECTADO, ahora: AHORA, requiereInforme });

describe("qué pasivo detectado es a cargo del concesionario", () => {
  it("REQ-AMB-008: el generado por sus obras o servicios es siempre suyo (contrato 19.5.2 y 19.5.3)", () => {
    expect(aCargoDelConcesionario("generado_por_obras_o_servicios")).toBe(true);
  });

  it("REQ-AMB-008: el incluido en la línea de base, el preexistente no conocido o sin clasificar no lo es todavía", () => {
    expect(aCargoDelConcesionario("incluido_en_linea_de_base")).toBe(false);
    expect(aCargoDelConcesionario("preexistente_no_conocido")).toBe(false);
    expect(aCargoDelConcesionario(null)).toBe(false);
  });
});

describe("plan de remediación", () => {
  it("REQ-AMB-008: con responsable, acciones y fecha comprometida, el plan es válido", () => {
    expect(erroresDePlan(plan(), contextoDelPlan)).toEqual([]);
  });

  it("REQ-AMB-008: sin responsable, sin acciones o sin fecha comprometida no hay plan", () => {
    const errores = erroresDePlan(
      plan({ responsable: "  ", acciones: "", fechaComprometida: "30/06/2027" }),
      contextoDelPlan,
    );
    expect(errores.map((e) => e.campo)).toEqual(["responsable", "acciones", "fechaComprometida"]);
  });

  it("la fecha comprometida no es anterior a la detección ni posterior al fin de la concesión (contrato 19.5.4)", () => {
    expect(erroresDePlan(plan({ fechaComprometida: "2027-03-14" }), contextoDelPlan)).toEqual([
      { campo: "fechaComprometida", mensaje: expect.stringContaining("detección") },
    ]);
    expect(erroresDePlan(plan({ fechaComprometida: "2077-03-01" }), contextoDelPlan)).toEqual([
      { campo: "fechaComprometida", mensaje: expect.stringContaining("reversión") },
    ]);
    expect(erroresDePlan(plan({ fechaComprometida: "2027-02-30" }), contextoDelPlan)).toHaveLength(1);
    expect(erroresDePlan(plan({ fechaComprometida: "2027-03-15" }), contextoDelPlan)).toEqual([]);
  });

  it("textos demasiado largos se rechazan", () => {
    const errores = erroresDePlan(plan({ responsable: "x".repeat(201), acciones: "y".repeat(4001) }), contextoDelPlan);
    expect(errores.map((e) => e.campo)).toEqual(["responsable", "acciones"]);
  });
});

describe("cierre con evidencia", () => {
  it("REQ-AMB-008: con al menos una foto con fecha y posición de captura posterior a la detección, cierra", () => {
    const { capturas, errores } = erroresDeCierre(cierre(), contextoDelCierre());
    expect(errores).toEqual([]);
    expect(capturas).toEqual([
      {
        tomadaEn: new Date("2027-05-08T11:00:00-03:00"),
        posicion: { lat: -26.75, lon: -65.2 },
        origenFecha: "dispositivo",
        origenPosicion: "dispositivo",
      },
    ]);
  });

  it("REQ-AMB-008: sin fotos no pasa a «remediado»", () => {
    const { errores } = erroresDeCierre(cierre({ fotos: [] }), contextoDelCierre());
    expect(errores).toEqual([{ campo: "fotos", mensaje: expect.stringContaining("Al menos una foto") }]);
  });

  it("REQ-AMB-008: una foto sin fecha o posición de captura, o tomada antes de la detección, no prueba el cierre", () => {
    const { errores } = erroresDeCierre(
      cierre({
        fotos: [
          { tipo: "image/png", exif: {} },
          fotoDelDispositivo("2027-03-14T10:00:00-03:00"),
          fotoDelDispositivo("2027-05-11T10:00:00-03:00"),
          {
            tipo: "image/gif",
            exif: {},
            dispositivo: { tomadaEn: "2027-05-08T11:00:00-03:00", posicion: { lat: 0, lon: 0 } },
          },
        ],
      }),
      contextoDelCierre(),
    );
    expect(errores.map((e) => e.campo)).toEqual([
      "fotos[0].tomadaEn",
      "fotos[0].posicion",
      "fotos[1].tomadaEn",
      "fotos[2].tomadaEn",
      "fotos[3].tipo",
    ]);
  });

  it("REQ-AMB-008: si el plan pide informe o análisis, no cierra sin uno", () => {
    expect(erroresDeCierre(cierre(), contextoDelCierre(true)).errores).toEqual([
      { campo: "documentos", mensaje: expect.stringContaining("informe o análisis") },
    ]);
    const conInforme = cierre({ documentos: [{ clase: "analisis", tipo: "application/pdf" }] });
    expect(erroresDeCierre(conInforme, contextoDelCierre(true)).errores).toEqual([]);
  });

  it("los documentos son informes o análisis en PDF o imagen", () => {
    const { errores } = erroresDeCierre(
      cierre({
        documentos: [
          { clase: "nota", tipo: "application/pdf" },
          { clase: "informe", tipo: "text/plain" },
        ],
      }),
      contextoDelCierre(),
    );
    expect(errores.map((e) => e.campo)).toEqual(["documentos[0].clase", "documentos[1].tipo"]);
  });

  it("la fecha de remediación es real, no anterior a la detección ni futura", () => {
    const campos = (remediadoEl: string) =>
      erroresDeCierre(cierre({ remediadoEl }), contextoDelCierre()).errores.map((e) => e.campo);
    expect(campos("2027-03-14")).toEqual(["remediadoEl"]);
    expect(campos("2027-05-11")).toEqual(["remediadoEl"]);
    expect(campos("2027-13-01")).toEqual(["remediadoEl"]);
    expect(campos("2027-03-15")).toEqual([]);
    expect(campos("2027-05-10")).toEqual([]);
  });

  it("las faltas salen todas juntas en un 422", () => {
    expect(() => exigirRemediacionValida([{ campo: "fotos", mensaje: "Al menos una foto" }])).toThrow(
      expect.objectContaining({ estado: 422, codigo: "remediacion-invalida" }),
    );
    expect(exigirRemediacionValida([])).toBeUndefined();
  });
});

describe("vencimiento de la fecha comprometida", () => {
  it("REQ-AMB-008: vencida desde el día siguiente a la fecha comprometida, si no está remediada", () => {
    const abierta = { estado: "en_curso" as const, fechaComprometida: "2027-06-30" };
    expect(remediacionVencida(abierta, "2027-06-30")).toBe(false);
    expect(remediacionVencida(abierta, "2027-07-01")).toBe(true);
    expect(remediacionVencida({ ...abierta, estado: "remediada" }, "2027-07-01")).toBe(false);
  });
});

describe("listado de pasivos abiertos en CSV", () => {
  it("REQ-AMB-008: una fila por pasivo abierto con la fecha de corte, su plan si lo tiene, y fórmulas neutralizadas", () => {
    const csv = pasivosAbiertosEnCsv("2027-07-01", [
      {
        pasivoDetectadoId: "pdt_1",
        linea: "belgrano",
        ramal: "c3",
        kmInicio: 2.1,
        kmFin: 2.3,
        tipo: "derrame",
        descripcion: "=Derrame, de gasoil",
        detectadoEn: "2027-03-15T13:00:00.000Z",
        remediacion: {
          id: "rem_1",
          responsable: "Área ambiental",
          fechaComprometida: "2027-06-30",
          vencidaAlCorte: true,
          estadoActual: "en_curso",
        },
      },
      {
        pasivoDetectadoId: "pdt_2",
        linea: "belgrano",
        ramal: "c14",
        kmInicio: 5,
        kmFin: 5,
        tipo: "basural",
        descripcion: "Basural",
        detectadoEn: "2027-04-01T13:00:00.000Z",
        remediacion: null,
      },
    ]);
    expect(csv.split("\r\n")).toEqual([
      "corte,pasivo_detectado_id,linea,ramal,km_inicio,km_fin,tipo,descripcion,detectado_en,remediacion_id,responsable,fecha_comprometida,vencida_al_corte,estado_actual",
      `2027-07-01,pdt_1,belgrano,c3,2.1,2.3,derrame,"'=Derrame, de gasoil",2027-03-15T13:00:00.000Z,rem_1,Área ambiental,2027-06-30,si,en_curso`,
      "2027-07-01,pdt_2,belgrano,c14,5,5,basural,Basural,2027-04-01T13:00:00.000Z,,,,,sin_plan",
      "",
    ]);
  });
});
