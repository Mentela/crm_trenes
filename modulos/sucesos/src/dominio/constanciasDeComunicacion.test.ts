// Reglas puras del cumplimiento del reloj por la comunicación (T1-172; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028;
// contrato 24.3.1): hora con zona, margen de registro, envío retroactivo sin constancia y datos reservados como tokens.
import { describe, expect, it } from "vitest";
import {
  COMUNICACIONES,
  cargadaAntesDelEnvio,
  contieneDatosReservadosEnLaComunicacion,
  cumplimientoDelEnvio,
  type DatosDeLaComunicacion,
  datosPublicosDeLaComunicacion,
  esEnvioRetroactivo,
  instanteConZona,
  MARGEN_DE_REGISTRO_MS,
  redactarComunicacion,
  validarEnvioDeComunicacion,
} from "./comunicaciones.ts";
import { estadoDeSituacionV1 } from "./plantillaDeEstadoDeSituacion.ts";
import { estadoDelRelojGuardado, estadoDeSituacion, type RelojGuardado } from "./tablero.ts";

const REGISTRO = new Date("2027-07-08T12:00:00-03:00");
const minutos = (n: number) => n * 60_000;
const antes = (n: number) => new Date(REGISTRO.getTime() - minutos(n));

const datos: DatosDeLaComunicacion = {
  numero: "BEL-2027-0042",
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: new Date("2027-07-08T06:00:00-03:00"),
  horaConocimiento: new Date("2027-07-08T06:10:00-03:00"),
  clase: "accidente",
  categoria: "colision",
  subtipo: "arrollamiento",
  gravedad: "accidente_grave",
  victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
  interrumpe: false,
  afectaViaPrincipal: null,
  tren: "Tren 2045",
  motivos: ["Víctimas fatales"],
  convenio: { nombre: "Acuerdo Marco SOFSE–BCyL 2014", operador: "SOFSE", tren: "Tren de pasajeros 101" },
};

describe("hora con zona", () => {
  it("REQ-SUC-006: acepta solo un instante ISO 8601 con zona (Z u offset)", () => {
    expect(instanteConZona("2027-07-08T11:30:00-03:00")?.toISOString()).toBe("2027-07-08T14:30:00.000Z");
    expect(instanteConZona("2027-07-08T14:30:00Z")?.toISOString()).toBe("2027-07-08T14:30:00.000Z");
    expect(instanteConZona("2027-07-08T14:30:00.250+00:00")?.toISOString()).toBe("2027-07-08T14:30:00.250Z");
    expect(instanteConZona("2027-07-08T14:30Z")?.toISOString()).toBe("2027-07-08T14:30:00.000Z");
    // Sin zona, la hora depende del reloj del servidor: no se acepta.
    expect(instanteConZona("2027-07-08T11:30:00")).toBeNull();
    expect(instanteConZona("2027-07-08")).toBeNull();
    expect(instanteConZona("2027-07-08 11:30:00-03:00")).toBeNull();
    expect(instanteConZona("2027-02-30T11:30:00-03:00")).toBeNull();
    expect(instanteConZona("ayer")).toBeNull();
  });
});

describe("envío retroactivo", () => {
  it("REQ-SUC-006: el margen de registro es de 15 minutos y dentro de él el envío no es retroactivo", () => {
    expect(MARGEN_DE_REGISTRO_MS).toBe(minutos(15));
    expect(esEnvioRetroactivo(antes(0), REGISTRO)).toBe(false);
    expect(esEnvioRetroactivo(antes(15), REGISTRO)).toBe(false);
    expect(esEnvioRetroactivo(new Date(antes(15).getTime() - 1), REGISTRO)).toBe(true);
    expect(esEnvioRetroactivo(antes(60), REGISTRO)).toBe(true);
  });

  it("REQ-SUC-006: un envío no retroactivo cumple el reloj a su hora; uno retroactivo con constancia queda a validar con la hora del registro", () => {
    expect(cumplimientoDelEnvio({ enviadaEn: antes(10), registradoEn: REGISTRO, conConstancia: false })).toEqual({
      cumplidoEn: antes(10),
      motivo: "envio",
    });
    // Revisión de la PR #384: la evidencia no prueba la hora declarada; la valida otro usuario.
    expect(cumplimientoDelEnvio({ enviadaEn: antes(90), registradoEn: REGISTRO, conConstancia: true })).toEqual({
      cumplidoEn: REGISTRO,
      motivo: "envio_retroactivo_a_validar",
      aValidarEn: antes(90),
    });
    // Sin constancia, lo que se declara no prueba nada: cumple cuando se registró.
    expect(cumplimientoDelEnvio({ enviadaEn: antes(90), registradoEn: REGISTRO, conConstancia: false })).toEqual({
      cumplidoEn: REGISTRO,
      motivo: "envio_retroactivo_sin_constancia",
    });
  });

  it("REQ-SUC-006: un envío retroactivo con constancia registrado dentro del plazo cumple a la hora del registro; a validar solo si la hora declarada cae en plazo y la del registro no", () => {
    const conConstancia = (enviadaEn: Date, vence: Date) =>
      cumplimientoDelEnvio({ enviadaEn, registradoEn: REGISTRO, conConstancia: true, vence });
    // El registro ya cumple el plazo: es verdad sin validar nada.
    expect(conConstancia(antes(90), antes(-60))).toEqual({ cumplidoEn: REGISTRO, motivo: "envio" });
    // Al límite: vencimiento inclusivo, como `enPlazo` (cumplido <= vence) y `estadoDelRelojGuardado`.
    expect(conConstancia(antes(90), REGISTRO)).toEqual({ cumplidoEn: REGISTRO, motivo: "envio" });
    expect(conConstancia(antes(90), new Date(REGISTRO.getTime() - 1))).toEqual({
      cumplidoEn: REGISTRO,
      motivo: "envio_retroactivo_a_validar",
      aValidarEn: antes(90),
    });
    // La hora declarada tampoco daría en plazo: validarla no cambia nada.
    expect(conConstancia(antes(90), antes(120))).toEqual({ cumplidoEn: REGISTRO, motivo: "envio" });
    // Declarada justo al vencimiento: en plazo (inclusivo), queda a validar.
    expect(conConstancia(antes(90), antes(90))).toEqual({
      cumplidoEn: REGISTRO,
      motivo: "envio_retroactivo_a_validar",
      aValidarEn: antes(90),
    });
    // Sin constancia no cambia: a la hora del registro, con su motivo.
    expect(
      cumplimientoDelEnvio({ enviadaEn: antes(90), registradoEn: REGISTRO, conConstancia: false, vence: antes(-60) }),
    ).toEqual({ cumplidoEn: REGISTRO, motivo: "envio_retroactivo_sin_constancia" });
  });

  it("REQ-SUC-006: la evidencia es anterior al envío solo si se cargó más de 15 minutos antes de enviadaEn", () => {
    const enviadaEn = antes(10);
    const cargadaAntes = (min: number) => new Date(enviadaEn.getTime() - minutos(min));
    expect(cargadaAntesDelEnvio(enviadaEn, enviadaEn)).toBe(false);
    // Dentro del margen de carga y de reloj: vale (el comprobante del correo con el reloj del cliente adelantado).
    expect(cargadaAntesDelEnvio(cargadaAntes(3), enviadaEn)).toBe(false);
    expect(cargadaAntesDelEnvio(cargadaAntes(15), enviadaEn)).toBe(false);
    expect(cargadaAntesDelEnvio(new Date(cargadaAntes(15).getTime() - 1), enviadaEn)).toBe(true);
    expect(cargadaAntesDelEnvio(cargadaAntes(60), enviadaEn)).toBe(true);
    expect(cargadaAntesDelEnvio(cargadaAntes(60), null)).toBe(false);
  });

  it("REQ-SUC-006: un reloj a validar no está cumplido ni vencido en el tablero y va aparte en el estado de situación", () => {
    const reloj: RelojGuardado = {
      clave: "hecho_relevante",
      tipo: "hecho_relevante",
      inicio: new Date("2027-07-07T06:10:00-03:00"),
      vence: new Date("2027-07-08T06:10:00-03:00"),
      cumplidoEn: REGISTRO,
      descartadoEn: null,
      aValidarEn: new Date("2027-07-07T20:00:00-03:00"),
    };
    expect(estadoDelRelojGuardado(reloj, REGISTRO)).toEqual({
      estado: "a_validar",
      avisoDesde: expect.any(Date),
      retrasoMs: null,
    });
    // Sin la marca, el mismo reloj está cumplido tarde (a la hora del registro).
    expect(estadoDelRelojGuardado({ ...reloj, aValidarEn: null }, REGISTRO)?.estado).toBe("cumplido_tarde");

    const datos = estadoDeSituacion({
      empresa: "emp",
      linea: "belgrano",
      corte: REGISTRO,
      sucesos: [
        {
          numero: "BEL-2027-0042",
          horaSuceso: new Date("2027-07-07T06:00:00-03:00"),
          ramal: "c3",
          km: 210.5,
          clase: "accidente",
          categoria: "otros",
          subtipo: "vandalismo_hurto",
          gravedad: "accidente_leve",
          relojes: [reloj],
        },
      ],
    });
    expect(datos.resumen.relojes).toEqual({
      en_curso: 0,
      por_vencer: 0,
      vencido: 0,
      cumplido: 0,
      cumplido_tarde: 0,
      a_validar: 1,
    });
    expect(datos.sucesos[0]?.relojes[0]).toMatchObject({
      estado: "a_validar",
      cumplidoEn: null,
      aValidarEn: "2027-07-07T23:00:00.000Z",
    });
    // Sin relojes a validar, el resumen no lleva la clave: los datos (y la huella) de antes no cambian.
    const sinAValidar = estadoDeSituacion({
      empresa: "emp",
      linea: "belgrano",
      corte: REGISTRO,
      sucesos: [],
    });
    expect(Object.keys(sinAValidar.resumen.relojes)).not.toContain("a_validar");

    // El informe lo valida y lo dice aparte; los datos sin la clave (informes anteriores) siguen válidos.
    expect(estadoDeSituacionV1.validar(datos)).toEqual(datos);
    expect(estadoDeSituacionV1.validar(sinAValidar)).toEqual(sinAValidar);
    const texto = JSON.stringify(estadoDeSituacionV1.componer(datos, { corte: REGISTRO }).bloques);
    expect(texto).toContain("Aparte, 1 a validar");
    expect(texto).toContain("Declarado 07/07/2027");
  });

  it("REQ-SUC-006: un envío posterior a la hora del servidor más el margen da 422; dentro del margen, no", () => {
    const contexto = { tipo: "hecho_relevante" as const, horaSuceso: datos.horaSuceso, ahora: REGISTRO };
    const envio = (enviadaEn: Date) => ({
      canal: "correo_electronico",
      enviadaEn,
      envios: [
        { destino: "concedente", destinatario: "mesa@concedente.gob.ar" },
        { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar" },
      ],
    });
    expect(() => validarEnvioDeComunicacion(envio(new Date(REGISTRO.getTime() + minutos(10))), contexto)).not.toThrow();
    expect(() => validarEnvioDeComunicacion(envio(new Date(REGISTRO.getTime() + minutos(15) + 1)), contexto)).toThrow(
      expect.objectContaining({ errores: [expect.objectContaining({ campo: "enviadaEn" })] }),
    );
  });
});

describe("datos reservados como tokens", () => {
  it("REQ-SUC-026: un dato reservado se busca como palabra completa, no como subcadena", () => {
    const texto = "Suceso: BEL-2027-0042\nUbicación: km 210,500\nTren: Tren de Juan Pérez";
    expect(contieneDatosReservadosEnLaComunicacion(texto, ["Juan Pérez"], [])).toBe(true);
    expect(contieneDatosReservadosEnLaComunicacion(texto, ["JUAN  perez"], [])).toBe(true);
    // Un legajo numérico que está dentro de otro dato no es ese dato.
    expect(contieneDatosReservadosEnLaComunicacion(texto, ["2027", "0042", "500", "210"], [])).toBe(false);
    expect(contieneDatosReservadosEnLaComunicacion(texto, ["Juan Pere"], [])).toBe(false);
    expect(contieneDatosReservadosEnLaComunicacion("Legajo L-1234, herido", ["l-1234"], [])).toBe(true);
    expect(contieneDatosReservadosEnLaComunicacion("Legajo L-12345", ["L-1234"], [])).toBe(false);
    // Menos de 3 caracteres no se busca.
    expect(contieneDatosReservadosEnLaComunicacion("art. 34", ["34", null, " "], [])).toBe(false);
  });

  it("REQ-SUC-026: un legajo numérico igual al número del suceso, al km o a un número de la norma citada no la bloquea", () => {
    for (const tipo of ["hecho_relevante", "arrollamiento", "informe_pasajeros"] as const) {
      const { asunto, texto } = redactarComunicacion(tipo, datos);
      const publicos = datosPublicosDeLaComunicacion(tipo, datos);
      expect(publicos).toEqual(expect.arrayContaining([datos.numero, "210,500", COMUNICACIONES[tipo].norma]));
      const completo = `${asunto}\n${texto}`;
      // Cada número que el texto lleva por la norma o por el suceso, como legajo: no es un dato personal.
      const numeros = ["2014", "558/2009", "65/2011", "24.3.1", "4.1.1", "210,500", "BEL-2027-0042"];
      expect(contieneDatosReservadosEnLaComunicacion(completo, numeros, publicos)).toBe(false);
      // El mismo legajo, si el texto lo lleva por otro dato (el tren), sí.
      const conTren = redactarComunicacion(tipo, { ...datos, tren: "Tren 2014 L-1234" });
      expect(contieneDatosReservadosEnLaComunicacion(`${conTren.asunto}\n${conTren.texto}`, ["L-1234"], publicos)).toBe(
        true,
      );
    }
    // Un nombre nunca se exceptúa, aunque coincida con una palabra de la norma.
    expect(contieneDatosReservadosEnLaComunicacion("Copia: SOFSE", ["SOFSE"], ["Acuerdo Marco SOFSE"])).toBe(true);
  });
});
