import { describe, expect, it } from "vitest";
import { huellaDelTexto } from "./avisos.ts";
import {
  COMUNICACIONES,
  type DatosDeLaComunicacion,
  redactarComunicacion,
  validarEnvioDeComunicacion,
} from "./comunicaciones.ts";

const datos: DatosDeLaComunicacion = {
  numero: "BEL-2027-0042",
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: new Date("2027-07-06T10:00:00-03:00"),
  horaConocimiento: new Date("2027-07-06T10:10:00-03:00"),
  clase: "accidente",
  categoria: "colision",
  subtipo: "arrollamiento",
  gravedad: "accidente_grave",
  victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 2 },
  interrumpe: true,
  afectaViaPrincipal: true,
  tren: "Tren 2045",
  motivos: ["Víctimas fatales", "Accidente grave"],
  convenio: null,
};

const conConvenio: DatosDeLaComunicacion = {
  ...datos,
  convenio: {
    nombre: "Acuerdo Marco para la circulación de trenes de pasajeros SOFSE–BCyL (23/5/2014)",
    operador: "SOFSE",
    tren: "Tren de pasajeros 101",
  },
};

describe("destinos de las comunicaciones con constancia", () => {
  it("REQ-SUC-006: el hecho relevante va al Concedente y a la CNRT (contrato 24.3.1)", () => {
    expect(COMUNICACIONES.hecho_relevante.destinos).toEqual([
      { destino: "concedente", papel: "destinatario" },
      { destino: "cnrt", papel: "destinatario" },
    ]);
  });

  it("REQ-SUC-026: el arrollamiento va al registro de la CNRT y a la ART (CCT LF art. 34)", () => {
    expect(COMUNICACIONES.arrollamiento.destinos).toEqual([
      { destino: "registro_arrollamientos_cnrt", papel: "destinatario" },
      { destino: "art", papel: "destinatario" },
    ]);
  });

  it("REQ-SUC-028: el informe del suceso con tren de pasajeros va a la CNRT con copia al operador", () => {
    expect(COMUNICACIONES.informe_pasajeros.destinos).toEqual([
      { destino: "cnrt", papel: "destinatario" },
      { destino: "operador_pasajeros", papel: "copia" },
    ]);
  });
});

describe("redacción", () => {
  it("REQ-SUC-006: el texto del hecho relevante cita la cláusula 24.3.1, el suceso por ramal y km y sus motivos", () => {
    const { asunto, texto } = redactarComunicacion("hecho_relevante", datos);
    expect(asunto).toBe("Hecho relevante · suceso BEL-2027-0042 · belgrano, ramal c3, km 210,500");
    expect(texto).toContain("cláusula 24.3.1");
    expect(texto).toContain("Ubicación: línea belgrano, ramal c3, km 210,500");
    expect(texto).toContain("Fecha y hora del suceso: 06/07/2027 10:00");
    expect(texto).toContain("Toma de conocimiento: 06/07/2027 10:10");
    expect(texto).toContain("Víctimas: 1 fatal, 0 heridos graves, 2 heridos leves");
    expect(texto).toContain("Interrupción de la circulación: sí, en la vía principal");
    expect(texto).toContain("Motivos: Víctimas fatales; Accidente grave");
  });

  it("REQ-SUC-026: el texto del arrollamiento cita el convenio colectivo y no identifica al conductor", () => {
    const { asunto, texto } = redactarComunicacion("arrollamiento", datos);
    expect(asunto).toBe("Arrollamiento · suceso BEL-2027-0042 · belgrano, ramal c3, km 210,500");
    expect(texto).toContain("CCT LF art. 34");
    expect(texto).toContain("Tren: Tren 2045");
    expect(texto).toContain("Ley 25.326");
  });

  it("REQ-SUC-028: el informe a la CNRT nombra el convenio, el tren de pasajeros y la copia al operador", () => {
    const { texto } = redactarComunicacion("informe_pasajeros", conConvenio);
    expect(texto).toContain(
      "Convenio: Acuerdo Marco para la circulación de trenes de pasajeros SOFSE–BCyL (23/5/2014)",
    );
    expect(texto).toContain("Tren de pasajeros: Tren de pasajeros 101");
    expect(texto).toContain("Copia: SOFSE");
  });

  it("el informe a pasajeros sin convenio no se redacta: primero se vincula el suceso", () => {
    expect(() => redactarComunicacion("informe_pasajeros", datos)).toThrow(/convenio/);
  });

  it("la redacción es determinista: los mismos datos dan la misma huella", () => {
    const a = redactarComunicacion("hecho_relevante", datos);
    const b = redactarComunicacion("hecho_relevante", { ...datos });
    expect(huellaDelTexto(a.texto)).toBe(huellaDelTexto(b.texto));
    const otra = redactarComunicacion("hecho_relevante", { ...datos, km: 211 });
    expect(huellaDelTexto(otra.texto)).not.toBe(huellaDelTexto(a.texto));
  });
});

describe("validación del envío", () => {
  const contexto = {
    tipo: "hecho_relevante" as const,
    horaSuceso: datos.horaSuceso,
    ahora: new Date("2027-07-06T18:00:00-03:00"),
  };
  const envio = {
    canal: "correo_electronico",
    enviadaEn: new Date("2027-07-06T12:00:00-03:00"),
    envios: [
      { destino: "concedente", destinatario: "mesa@concedente.gob.ar" },
      { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar", constancia: "GDE EX-2027-1" },
    ],
  };

  it("REQ-SUC-006: un envío a todos los destinos, con canal escrito y hora entre el suceso y ahora, es válido", () => {
    expect(validarEnvioDeComunicacion(envio, contexto)).toEqual([
      { destino: "concedente", papel: "destinatario", destinatario: "mesa@concedente.gob.ar", constancia: null },
      { destino: "cnrt", papel: "destinatario", destinatario: "seguridad@cnrt.gob.ar", constancia: "GDE EX-2027-1" },
    ]);
  });

  it("REQ-SUC-006: rechaza el envío sin uno de los destinos, a un destino ajeno, por teléfono o a futuro", () => {
    const campos = (cambios: Partial<typeof envio>) => {
      try {
        validarEnvioDeComunicacion({ ...envio, ...cambios }, contexto);
        return [];
      } catch (error) {
        return (error as { errores: { campo: string }[] }).errores.map((e) => e.campo);
      }
    };
    expect(campos({ envios: [envio.envios[0] as (typeof envio.envios)[number]] })).toEqual(["envios"]);
    expect(campos({ envios: [...envio.envios, { destino: "art", destinatario: "art" }] })).toEqual(["envios"]);
    expect(
      campos({ envios: [envio.envios[0], { destino: "cnrt", destinatario: " " }] as typeof envio.envios }),
    ).toEqual(["envios.cnrt.destinatario"]);
    expect(campos({ canal: "telefono" })).toEqual(["canal"]);
    expect(campos({ enviadaEn: new Date("2027-07-07T10:00:00-03:00") })).toEqual(["enviadaEn"]);
    expect(campos({ enviadaEn: new Date("2027-07-06T09:00:00-03:00") })).toEqual(["enviadaEn"]);
  });
});
